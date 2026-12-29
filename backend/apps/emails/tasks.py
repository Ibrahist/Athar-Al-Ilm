"""Celery tasks that actually send email. Auto-discovered via app.autodiscover_tasks()."""
import logging
from datetime import datetime, timezone

from celery import shared_task
from django.core.mail import EmailMultiAlternatives
from django.utils.html import strip_tags

from apps.features.service import feature_enabled
from .models import EmailCampaign
from .connection import build_connection, effective_from_email
from .segments import resolve_segment, unsubscribe_url

logger = logging.getLogger(__name__)

UNSUB_FOOTER = (
    '<hr style="margin-top:32px;border:none;border-top:1px solid #eee">'
    '<p style="font-size:12px;color:#888;text-align:center;margin-top:12px">'
    'You received this because you have an account or registered with Athar Al Ilm.<br>'
    '<a href="{url}" style="color:#888">Unsubscribe</a></p>'
)


def _send_one(email, subject, html_body, connection, from_email):
    """Send one HTML email (with a plaintext fallback + unsubscribe footer)."""
    html = (html_body or '') + UNSUB_FOOTER.format(url=unsubscribe_url(email))
    text = strip_tags(html_body or '')
    msg = EmailMultiAlternatives(
        subject=subject or '',
        body=text,
        from_email=from_email,
        to=[email],
        connection=connection,
    )
    msg.attach_alternative(html, 'text/html')
    msg.send(fail_silently=False)


def deliver_message(subject, html_body, to_email):
    """Send a single message synchronously through the admin-configured SMTP.
    Raises on failure so the caller can surface the real error (used by the
    test-send endpoint). Builds its own connection + from-address."""
    _send_one(to_email, subject, html_body, build_connection(), effective_from_email())


def mark_failed(campaign_id, token=None):
    """Leave a campaign in the retryable 'failed' state (never stuck 'sending').
    With a token, only the dispatch that owns it may flip the status."""
    query = {'id': campaign_id}
    if token is not None:
        query['dispatch_token'] = token
    EmailCampaign.objects(**query).update_one(
        set__status='failed', set__dispatch_token='', set__updated_at=datetime.now(timezone.utc),
    )


@shared_task(ignore_result=True)
def send_campaign(campaign_id, token=''):
    """Run one queued dispatch. The atomic claim below is the only thing that lets a
    send proceed: it requires the caller's token to still be the campaign's current
    dispatch token, and clears it. A paused, rescheduled, cancelled or redelivered
    task therefore finds nothing to claim and does nothing."""
    if not token:
        return
    now = datetime.now(timezone.utc)
    claimed = EmailCampaign.objects(
        id=campaign_id, dispatch_token=token, status__in=['scheduled', 'sending'],
    ).update_one(set__status='sending', set__dispatch_token='', set__updated_at=now)
    if not claimed:
        return

    campaign = EmailCampaign.objects(id=campaign_id).first()
    if not campaign:
        return

    if not feature_enabled('email_marketing', None):
        EmailCampaign.objects(id=campaign_id).update_one(set__status='paused', set__updated_at=now)
        return

    try:
        # One SMTP connection (from the admin-managed settings) reused for the batch.
        connection = build_connection()
        from_email = effective_from_email()
        recipients = resolve_segment(campaign.segment)
    except Exception:
        logger.exception('campaign %s setup failed', campaign_id)
        mark_failed(campaign_id)
        return

    sent = 0
    failed = 0
    for email in recipients:
        try:
            _send_one(email, campaign.subject, campaign.html_body, connection, from_email)
            sent += 1
        except Exception:
            failed += 1

    EmailCampaign.objects(id=campaign_id).update_one(
        set__stats={'sent': sent, 'failed': failed, 'total': len(recipients)},
        set__status='failed' if (failed and sent == 0) else 'sent',
        set__sent_at=datetime.now(timezone.utc),
        set__updated_at=datetime.now(timezone.utc),
    )
