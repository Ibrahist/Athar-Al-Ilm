"""Workflow email delivery: 'sent' only after SMTP succeeds, failures recorded and
retryable, unsubscribed and flag-off recipients skipped. SMTP and Celery are mocked."""
import uuid

import pytest

from apps.emails.models import Unsubscribe
from apps.features.models import FeatureFlag
from apps.users.models import User
from . import tasks as automation_tasks
from .engine import handle_trigger
from .models import EmailWorkflow, WorkflowSend
from .tasks import deliver_send, deliver_workflow_send, send_workflow_reminder


@pytest.fixture
def delivered(monkeypatch):
    calls = []

    def fake_deliver(subject, html_body, to_email):
        calls.append(to_email)

    monkeypatch.setattr(automation_tasks, 'deliver_message', fake_deliver)
    return calls


@pytest.fixture
def queued(monkeypatch):
    calls = []
    monkeypatch.setattr(deliver_workflow_send, 'delay', lambda *a, **k: calls.append(a))
    monkeypatch.setattr(send_workflow_reminder, 'apply_async', lambda args=None, eta=None, **k: calls.append(args))
    return calls


@pytest.fixture
def automation_on():
    FeatureFlag.objects(key='email_automation').delete()
    FeatureFlag(key='email_automation', enabled=True, audience='all').save()
    yield
    FeatureFlag.objects(key='email_automation').delete()


@pytest.fixture
def learner():
    tag = uuid.uuid4().hex[:8]
    user = User(email=f'wf-{tag}@example.com', username=f'wf{tag}', password_hash='x')
    user.save()
    yield user
    WorkflowSend.objects(user=user).delete()
    user.delete()
    Unsubscribe.objects(email__icontains=f'wf-{tag}').delete()


@pytest.fixture
def rule():
    w = EmailWorkflow(
        name='Welcome', trigger_event='lesson_completed', delay_hours=0,
        subject='Keep going', html_body='<p>Well done</p>', is_active=True,
    )
    w.save()
    yield w
    w.delete()


def _send_row(rule, user, status='scheduled', track=''):
    return WorkflowSend(workflow=rule, user=user, track_slug=track, status=status).save()


def _row(send):
    return WorkflowSend.objects(id=send.id).first()


class TestImmediateSend:

    def test_trigger_queues_and_does_not_mark_sent_before_delivery(self, rule, learner, automation_on, queued, delivered):
        handle_trigger(learner, 'lesson_completed', 'fiqh')
        assert len(queued) == 1
        row = WorkflowSend.objects(workflow=rule, user=learner).first()
        assert row.status == 'scheduled'
        assert row.sent_at is None
        assert delivered == []

    def test_successful_delivery_marks_sent(self, rule, learner, automation_on, queued, delivered):
        handle_trigger(learner, 'lesson_completed', 'fiqh')
        send_id = str(WorkflowSend.objects(workflow=rule, user=learner).first().id)
        assert deliver_send(send_id) == 'sent'
        row = WorkflowSend.objects(id=send_id).first()
        assert row.status == 'sent'
        assert row.sent_at is not None
        assert delivered == [learner.email]

    def test_smtp_failure_is_recorded_and_retryable(self, rule, learner, automation_on, queued, monkeypatch):
        handle_trigger(learner, 'lesson_completed', 'fiqh')
        send = WorkflowSend.objects(workflow=rule, user=learner).first()

        def smtp_down(*a, **k):
            raise ConnectionError('smtp 421 try later')
        monkeypatch.setattr(automation_tasks, 'deliver_message', smtp_down)
        with pytest.raises(ConnectionError):
            deliver_send(str(send.id))
        row = _row(send)
        assert row.status == 'failed'
        assert 'smtp 421' in row.reason
        assert row.sent_at is None

        delivered = []
        monkeypatch.setattr(automation_tasks, 'deliver_message', lambda s, h, to: delivered.append(to))
        assert deliver_send(str(send.id)) == 'sent'
        assert _row(send).status == 'sent'
        assert delivered == [learner.email]

    def test_celery_retries_are_bounded_then_row_stays_failed(self, rule, learner, automation_on, queued, monkeypatch):
        handle_trigger(learner, 'lesson_completed', 'fiqh')
        send = WorkflowSend.objects(workflow=rule, user=learner).first()
        attempts = []

        def smtp_down(*a, **k):
            attempts.append(1)
            raise ConnectionError('down')
        monkeypatch.setattr(automation_tasks, 'deliver_message', smtp_down)
        deliver_workflow_send.apply(args=[str(send.id)], throw=False)
        assert len(attempts) == automation_tasks.MAX_RETRIES + 1
        assert _row(send).status == 'failed'

    def test_second_trigger_does_not_requeue_in_flight_or_sent(self, rule, learner, automation_on, queued, delivered):
        handle_trigger(learner, 'lesson_completed', 'fiqh')
        handle_trigger(learner, 'lesson_completed', 'fiqh')
        assert len(queued) == 1
        deliver_send(str(WorkflowSend.objects(workflow=rule, user=learner).first().id))
        handle_trigger(learner, 'lesson_completed', 'fiqh')
        assert len(queued) == 1


class TestReminder:

    def test_reminder_sends_and_marks_sent_only_after_success(self, rule, learner, automation_on, delivered):
        rule.delay_hours = 24
        rule.save()
        send = _send_row(rule, learner)
        send_workflow_reminder(str(rule.id), str(learner.id), '', str(send.id))
        assert _row(send).status == 'sent'
        assert delivered == [learner.email]

    def test_reminder_failure_recorded_then_retryable(self, rule, learner, automation_on, monkeypatch):
        send = _send_row(rule, learner)

        def smtp_down(*a, **k):
            raise ConnectionError('down')
        monkeypatch.setattr(automation_tasks, 'deliver_message', smtp_down)
        with pytest.raises(ConnectionError):
            deliver_send(str(send.id))
        assert _row(send).status == 'failed'

        delivered = []
        monkeypatch.setattr(automation_tasks, 'deliver_message', lambda s, h, to: delivered.append(to))
        send_workflow_reminder(str(rule.id), str(learner.id), '', str(send.id))
        assert _row(send).status == 'sent'

    def test_already_sent_row_is_not_resent(self, rule, learner, automation_on, delivered):
        send = _send_row(rule, learner, status='sent')
        send_workflow_reminder(str(rule.id), str(learner.id), '', str(send.id))
        assert delivered == []


class TestSkipRules:

    def test_unsubscribed_learner_is_skipped_without_sending(self, rule, learner, automation_on, delivered):
        Unsubscribe(email=learner.email.upper()).save()
        send = _send_row(rule, learner)
        assert deliver_send(str(send.id)) == 'skipped'
        row = _row(send)
        assert row.status == 'skipped'
        assert row.reason == 'unsubscribed'
        assert delivered == []

    def test_unsubscribed_learner_skipped_for_reminder(self, rule, learner, automation_on, delivered):
        Unsubscribe(email=learner.email).save()
        send = _send_row(rule, learner)
        send_workflow_reminder(str(rule.id), str(learner.id), '', str(send.id))
        assert _row(send).status == 'skipped'
        assert delivered == []

    def test_flag_turned_off_before_firing_skips(self, rule, learner, automation_on, delivered):
        send = _send_row(rule, learner)
        FeatureFlag.objects(key='email_automation').update_one(set__enabled=False)
        assert deliver_send(str(send.id)) == 'skipped'
        assert _row(send).reason == 'feature_disabled'
        assert delivered == []

    def test_flag_off_blocks_trigger_entirely(self, rule, learner, queued, delivered):
        FeatureFlag.objects(key='email_automation').delete()
        handle_trigger(learner, 'lesson_completed', 'fiqh')
        assert queued == []
        assert WorkflowSend.objects(workflow=rule).count() == 0

    def test_email_automation_defaults_off(self):
        from apps.features.registry import get_spec
        assert get_spec('email_automation')['default_enabled'] is False

    def test_deactivated_rule_is_skipped(self, rule, learner, automation_on, delivered):
        rule.is_active = False
        rule.save()
        send = _send_row(rule, learner)
        assert deliver_send(str(send.id)) == 'skipped'
        assert _row(send).reason == 'inactive'
        assert delivered == []

    def test_claim_is_exclusive(self, rule, learner, automation_on, delivered):
        send = _send_row(rule, learner)
        assert deliver_send(str(send.id)) == 'sent'
        assert deliver_send(str(send.id)) is None
        assert delivered == [learner.email]
