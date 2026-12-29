"""Announcement modals honor the announcement_modals flag (default on, so nothing
currently shown is hidden by this change)."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.features.models import FeatureFlag
from apps.features.registry import get_spec
from apps.users.models import User
from .models import Announcement, AnnouncementView
from .views import ActiveAnnouncementsView, RecordViewView, DismissView


@pytest.fixture
def learner():
    tag = uuid.uuid4().hex[:8]
    user = User(email=f'ann-{tag}@example.com', username=f'ann{tag}', password_hash='x')
    user.save()
    yield user
    AnnouncementView.objects(user=user).delete()
    user.delete()


@pytest.fixture
def live_announcement():
    a = Announcement(
        title='Ramadan schedule', is_active=True,
        starts_at=datetime.now(timezone.utc) - timedelta(days=1),
        ends_at=datetime.now(timezone.utc) + timedelta(days=1),
    )
    a.save()
    yield a
    AnnouncementView.objects(announcement=a).delete()
    a.delete()


@pytest.fixture
def flag():
    FeatureFlag.objects(key='announcement_modals').delete()
    yield lambda enabled: FeatureFlag(key='announcement_modals', enabled=enabled, audience='all').save()
    FeatureFlag.objects(key='announcement_modals').delete()


def _get(user):
    request = APIRequestFactory().get('/announcements/active/')
    force_authenticate(request, user=user)
    return ActiveAnnouncementsView.as_view()(request)


def _post(view, user, announcement):
    request = APIRequestFactory().post('/x/', {}, format='json')
    force_authenticate(request, user=user)
    return view.as_view()(request, announcement_id=str(announcement.id))


def test_default_is_enabled():
    assert get_spec('announcement_modals')['default_enabled'] is True


def test_active_list_returned_with_no_flag_row(learner, live_announcement):
    FeatureFlag.objects(key='announcement_modals').delete()
    response = _get(learner)
    assert [row['title'] for row in response.data] == ['Ramadan schedule']


def test_active_list_empty_when_flag_off(learner, live_announcement, flag):
    flag(False)
    assert _get(learner).data == []


def test_record_view_and_dismiss_blocked_when_flag_off(learner, live_announcement, flag):
    flag(False)
    assert _post(RecordViewView, learner, live_announcement).status_code == 403
    assert _post(DismissView, learner, live_announcement).status_code == 403
    assert AnnouncementView.objects(user=learner).count() == 0


def test_record_view_works_when_flag_on(learner, live_announcement, flag):
    flag(True)
    assert _post(RecordViewView, learner, live_announcement).status_code == 200
    assert AnnouncementView.objects(user=learner, announcement=live_announcement).count() == 1
