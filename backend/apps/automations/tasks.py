"""Celery tasks that deliver automation emails. Auto-discovered via
app.autodiscover_tasks() (see backend/celery_app.py).

A WorkflowSend is marked 'sent' only after SMTP accepts the message. Any failure
is recorded on the row ('failed' + reason) and retried a bounded number of times;
a 'failed' row can be claimed again by a later attempt."""
import logging
from datetime import datetime, timezone

from celery import shared_task

from apps.features.service import feature_enabled
from apps.progress.completion import track_is_complete
from apps.emails.segments import is_unsubscribed
from apps.emails.tasks import deliver_message
from .models import EmailWorkflow, WorkflowSend

logger = logging.getLogger(__name__)

MAX_RETRIES = 3
RETRY_BASE_SECONDS = 300
CLAIMABLE_STATUSES = ('scheduled', 'failed')


def _resolve_content(rule):
    subject = rule.subject or (rule.template.subject if rule.template else '')
    html_body = rule.html_body or (rule.template.html_body if rule.template else '')
    return subject, html_body


def _skip_reason(rule, user, send, recheck):
    if not rule.is_active:
        return 'inactive'
    if not feature_enabled('email_automation', user):
        return 'feature_disabled'
    if is_unsubscribed(user.email):
        return 'unsubscribed'
    if recheck and rule.recheck_condition and rule.trigger_event == 'track_started':
        # A learner who finished in the meantime shouldn't get a stale "keep going" reminder.
        if track_is_complete(user, send.track_slug):
            return 'completed'
    return None


def deliver_send(send_id, recheck=False):
    """Claim one WorkflowSend and deliver it. Returns the final status, or None when
    the row was not claimable (already sent, skipped, claimed by another worker, or
    deleted). Re-raises SMTP errors after recording the row as 'failed'."""
    claimed = WorkflowSend.objects(id=send_id, status__in=list(CLAIMABLE_STATUSES)).update_one(
        set__status='sending', set__reason='',
    )
    if not claimed:
        return None

    send = WorkflowSend.objects(id=send_id).first()
    if not send:
        return None
    rule, user = send.workflow, send.user

    reason = _skip_reason(rule, user, send, recheck)
    if reason:
        WorkflowSend.objects(id=send_id).update_one(set__status='skipped', set__reason=reason)
        return 'skipped'

    try:
        subject, html_body = _resolve_content(rule)
        deliver_message(subject, html_body, user.email)
    except Exception as exc:
        WorkflowSend.objects(id=send_id).update_one(set__status='failed', set__reason=str(exc)[:500])
        raise

    WorkflowSend.objects(id=send_id).update_one(
        set__status='sent', set__sent_at=datetime.now(timezone.utc), set__reason='',
    )
    return 'sent'


def _run(task, send_id, recheck):
    try:
        deliver_send(send_id, recheck=recheck)
    except Exception as exc:
        if task.request.retries < MAX_RETRIES:
            logger.warning('workflow send %s failed, retrying', send_id)
            raise task.retry(exc=exc, countdown=RETRY_BASE_SECONDS * (2 ** task.request.retries))
        logger.error('workflow send %s gave up after %s attempts', send_id, task.request.retries + 1)


@shared_task(bind=True, ignore_result=True, max_retries=MAX_RETRIES)
def deliver_workflow_send(self, workflow_send_id):
    """Immediate (delay_hours=0) sends, queued by the engine from the request path."""
    _run(self, workflow_send_id, recheck=False)


@shared_task(bind=True, ignore_result=True, max_retries=MAX_RETRIES)
def send_workflow_reminder(self, rule_id, user_id, track_slug, workflow_send_id):
    """Fires at the rule's `eta`. Re-fetches everything fresh so edits made to
    the rule between scheduling and firing are honored automatically, and
    updates the existing (already-'scheduled') WorkflowSend row rather than
    creating a new one. The rule/user/track arguments are kept for tasks queued
    before the row became the source of truth."""
    _run(self, workflow_send_id, recheck=True)
