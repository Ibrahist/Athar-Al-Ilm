"""Verification and password-reset mail must still reach unsubscribed addresses:
opting out of marketing never blocks account-critical transactional email."""
import pytest

from .models import Unsubscribe
from .system_templates import send_system_email
from .transactional import send_transactional_email

ADDRESS = 'transactional-optout@example.com'


@pytest.fixture
def delivered(monkeypatch):
    from . import tasks
    sent = []
    monkeypatch.setattr(tasks, 'deliver_message', lambda subject, html, to: sent.append((subject, to)))
    # Run the queued Celery task inline; no broker is involved.
    monkeypatch.setattr(send_transactional_email, 'delay', lambda *a, **k: send_transactional_email.run(*a, **k))
    return sent


@pytest.fixture
def opted_out():
    Unsubscribe.objects(email=ADDRESS).delete()
    Unsubscribe(email=ADDRESS).save()
    yield
    Unsubscribe.objects(email=ADDRESS).delete()


@pytest.mark.parametrize('slug', ['verification', 'password_reset'])
def test_account_mail_delivered_to_unsubscribed_address(slug, delivered, opted_out):
    send_system_email(slug, ADDRESS, {'verify_url': 'https://x', 'reset_url': 'https://x'}, 'Fallback subject', '<p>link</p>')
    assert delivered == [('Fallback subject', ADDRESS)]


def test_direct_transactional_send_ignores_unsubscribe(delivered, opted_out):
    send_transactional_email('Subject', '<p>hi</p>', ADDRESS)
    assert delivered == [('Subject', ADDRESS)]
