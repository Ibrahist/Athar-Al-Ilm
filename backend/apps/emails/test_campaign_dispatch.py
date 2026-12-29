"""Campaign dispatch: atomic claim, retryable failure states, pause/resume safety,
and the email_marketing flag. Celery and SMTP are mocked; nothing is sent."""
import pytest
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.events.models import EventRegistration
from apps.features.models import FeatureFlag
from apps.features.registry import get_spec
from .models import EmailCampaign, Unsubscribe
from .segments import resolve_segment
from .tasks import send_campaign
from .views import SendCampaignView, PauseCampaignView

RECIPIENTS = ['dispatch-a@example.com', 'dispatch-b@example.com']


class _Admin:
    is_authenticated = True

    def get_sections(self):
        return ['email']


@pytest.fixture
def smtp(monkeypatch):
    """Record every message instead of talking to an SMTP server."""
    from django.core.mail import EmailMultiAlternatives
    sent = []
    monkeypatch.setattr(EmailMultiAlternatives, 'send', lambda self, *a, **k: sent.append(self.to[0]))
    return sent


@pytest.fixture
def queue(monkeypatch):
    """Record Celery enqueues instead of publishing to the broker."""
    calls = {'delay': [], 'apply_async': []}
    monkeypatch.setattr(send_campaign, 'delay', lambda *a, **k: calls['delay'].append(a))
    monkeypatch.setattr(send_campaign, 'apply_async', lambda args=None, eta=None, **k: calls['apply_async'].append((args, eta)))
    return calls


@pytest.fixture
def marketing_on():
    FeatureFlag.objects(key='email_marketing').delete()
    FeatureFlag(key='email_marketing', enabled=True, audience='all').save()
    yield
    FeatureFlag.objects(key='email_marketing').delete()


@pytest.fixture
def recipients():
    EventRegistration.objects(email__in=RECIPIENTS).delete()
    Unsubscribe.objects(email__icontains='dispatch-').delete()
    for addr in RECIPIENTS:
        EventRegistration(full_name='Dispatch', email=addr, event='launch').save()
    yield RECIPIENTS
    EventRegistration.objects(email__in=RECIPIENTS).delete()
    Unsubscribe.objects(email__icontains='dispatch-').delete()


@pytest.fixture
def campaign(recipients):
    c = EmailCampaign(
        name='Dispatch test', subject='Hello', html_body='<p>Hi</p>',
        segment='event_registrations', status='draft',
    )
    c.save()
    yield c
    c.delete()


def _send(campaign, data=None):
    request = APIRequestFactory().post(f'/x/{campaign.id}/send/', data or {}, format='json')
    force_authenticate(request, user=_Admin())
    return SendCampaignView.as_view()(request, campaign_id=str(campaign.id))


def _pause(campaign):
    request = APIRequestFactory().post(f'/x/{campaign.id}/pause/', {}, format='json')
    force_authenticate(request, user=_Admin())
    return PauseCampaignView.as_view()(request, campaign_id=str(campaign.id))


def _status(campaign):
    return EmailCampaign.objects(id=campaign.id).first().status


def _token(campaign):
    return EmailCampaign.objects(id=campaign.id).first().dispatch_token


class TestImmediateSendClaim:

    def test_send_claims_and_enqueues_once(self, campaign, queue, marketing_on):
        assert _send(campaign).status_code == 200
        assert _status(campaign) == 'sending'
        assert len(queue['delay']) == 1
        assert queue['delay'][0][1] == _token(campaign)

    def test_second_send_while_sending_is_rejected(self, campaign, queue, marketing_on):
        _send(campaign)
        response = _send(campaign)
        assert response.status_code == 400  # already sending: rejected before any claim
        assert len(queue['delay']) == 1

    def test_claim_race_loser_gets_conflict(self, campaign, queue, marketing_on, monkeypatch):
        from . import views
        monkeypatch.setattr(views, '_claim_dispatch', lambda *a, **k: False)
        response = _send(campaign)
        assert response.status_code == 409
        assert queue['delay'] == []

    def test_enqueue_failure_leaves_retryable_failed(self, campaign, queue, marketing_on, monkeypatch):
        def boom(*a, **k):
            raise ConnectionError('broker down')
        monkeypatch.setattr(send_campaign, 'delay', boom)
        response = _send(campaign)
        assert response.status_code == 503
        assert _status(campaign) == 'failed'
        assert _token(campaign) == ''

        monkeypatch.setattr(send_campaign, 'delay', lambda *a, **k: queue['delay'].append(a))
        assert _send(campaign).status_code == 200  # 'failed' is retryable
        assert _status(campaign) == 'sending'


class TestTaskExecution:

    def test_current_token_sends_each_recipient_once(self, campaign, smtp, queue, marketing_on):
        _send(campaign)
        _, token = queue['delay'][0]
        send_campaign(str(campaign.id), token)
        assert sorted(smtp) == sorted(RECIPIENTS)
        c = EmailCampaign.objects(id=campaign.id).first()
        assert c.status == 'sent'
        assert c.stats == {'sent': 2, 'failed': 0, 'total': 2}
        assert c.dispatch_token == ''

    def test_redelivered_task_does_not_resend(self, campaign, smtp, queue, marketing_on):
        _send(campaign)
        _, token = queue['delay'][0]
        send_campaign(str(campaign.id), token)
        send_campaign(str(campaign.id), token)
        assert len(smtp) == len(RECIPIENTS)

    def test_missing_or_empty_token_is_noop(self, campaign, smtp, queue, marketing_on):
        _send(campaign)
        send_campaign(str(campaign.id), '')
        send_campaign(str(campaign.id))
        assert smtp == []
        assert _status(campaign) == 'sending'

    def test_setup_failure_marks_failed_not_stuck(self, campaign, smtp, queue, marketing_on, monkeypatch):
        from . import tasks
        _send(campaign)
        _, token = queue['delay'][0]

        def boom():
            raise RuntimeError('smtp settings broken')
        monkeypatch.setattr(tasks, 'build_connection', boom)
        send_campaign(str(campaign.id), token)
        assert smtp == []
        assert _status(campaign) == 'failed'

    def test_marketing_flag_off_at_execution_pauses_instead_of_sending(self, campaign, smtp, queue, marketing_on):
        _send(campaign)
        _, token = queue['delay'][0]
        FeatureFlag.objects(key='email_marketing').update_one(set__enabled=False)
        send_campaign(str(campaign.id), token)
        assert smtp == []
        assert _status(campaign) == 'paused'


class TestPauseResume:

    def test_pause_then_resume_yields_exactly_one_execution(self, campaign, smtp, queue, marketing_on):
        from datetime import datetime, timedelta, timezone
        eta = datetime.now(timezone.utc) + timedelta(hours=2)
        request = APIRequestFactory().post(f'/x/{campaign.id}/send/', {'scheduled_at': eta.isoformat()}, format='json')
        force_authenticate(request, user=_Admin())
        assert SendCampaignView.as_view()(request, campaign_id=str(campaign.id)).status_code == 200
        first_args, _ = queue['apply_async'][0]
        assert _status(campaign) == 'scheduled'

        assert _pause(campaign).status_code == 200
        assert _status(campaign) == 'paused'
        assert _token(campaign) == ''

        assert _pause(campaign).status_code == 200  # resume
        assert _status(campaign) == 'scheduled'
        second_args, _ = queue['apply_async'][1]
        assert second_args[1] != first_args[1]

        # Both queued tasks fire: only the current token may run.
        send_campaign(*first_args)
        send_campaign(*second_args)
        send_campaign(*second_args)
        assert sorted(smtp) == sorted(RECIPIENTS)

    def test_pause_invalidates_queued_task(self, campaign, smtp, queue, marketing_on):
        from datetime import datetime, timedelta, timezone
        eta = datetime.now(timezone.utc) + timedelta(hours=2)
        request = APIRequestFactory().post(f'/x/{campaign.id}/send/', {'scheduled_at': eta.isoformat()}, format='json')
        force_authenticate(request, user=_Admin())
        SendCampaignView.as_view()(request, campaign_id=str(campaign.id))
        args, _ = queue['apply_async'][0]
        _pause(campaign)
        send_campaign(*args)
        assert smtp == []
        assert _status(campaign) == 'paused'

    def test_resume_enqueue_failure_marks_failed(self, campaign, queue, marketing_on, monkeypatch):
        from datetime import datetime, timedelta, timezone
        eta = datetime.now(timezone.utc) + timedelta(hours=2)
        EmailCampaign.objects(id=campaign.id).update_one(set__status='paused', set__scheduled_at=eta)

        def boom(*a, **k):
            raise ConnectionError('broker down')
        monkeypatch.setattr(send_campaign, 'apply_async', boom)
        assert _pause(campaign).status_code == 503
        assert _status(campaign) == 'failed'


class TestMarketingFlag:

    def test_default_is_off(self):
        assert get_spec('email_marketing')['default_enabled'] is False

    def test_send_blocked_when_flag_off(self, campaign, queue):
        response = _send(campaign)
        assert response.status_code == 403
        assert queue['delay'] == []
        assert _status(campaign) == 'draft'


class TestUnsubscribedRecipients:

    def test_unsubscribed_address_is_excluded_case_insensitively(self, recipients):
        Unsubscribe(email='DISPATCH-A@example.com').save()
        assert resolve_segment('event_registrations') == ['dispatch-b@example.com']

    def test_unsubscribed_excluded_from_campaign_send(self, campaign, smtp, queue, marketing_on):
        Unsubscribe(email=RECIPIENTS[0]).save()
        _send(campaign)
        _, token = queue['delay'][0]
        send_campaign(str(campaign.id), token)
        assert smtp == [RECIPIENTS[1]]
