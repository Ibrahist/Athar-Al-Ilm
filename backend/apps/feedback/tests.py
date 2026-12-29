import pytest
from datetime import datetime, timezone
from rest_framework.test import APIClient

from apps.curriculum.models import Track, Subject
from apps.lessons.models import Lesson, ContentBlock
from apps.features.models import FeatureFlag
from apps.progress.models import LessonProgress
from apps.users.models import User
from apps.users.utils import generate_tokens
from .models import TrackFeedback


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture
def learner():
    User.objects(email='fb-learner@example.com').delete()
    u = User(email='fb-learner@example.com', username='fblearner', is_verified=True)
    u.set_password('strongpass123')
    u.save()
    yield u
    LessonProgress.objects(user=u).delete()
    TrackFeedback.objects(user=u).delete()
    u.delete()


@pytest.fixture(autouse=True)
def feedback_enabled():
    FeatureFlag.objects(key='track_feedback').delete()
    FeatureFlag(key='track_feedback', enabled=True, audience='all').save()
    yield
    FeatureFlag.objects(key='track_feedback').delete()


def _wipe():
    Lesson.objects(slug__in=['fb-lesson']).delete()
    Subject.objects(slug__in=['fb-subject']).delete()
    Track.objects(slug__in=['fb-track', 'fb-beta']).delete()


@pytest.fixture
def fb_track():
    _wipe()
    track = Track(title='FB Track', slug='fb-track', is_published=True).save()
    subject = Subject(title='FB Subject', slug='fb-subject', track=track, order=0, is_published=True).save()
    lesson = Lesson(
        subject=subject, title='FB Lesson', slug='fb-lesson', status='published', order=0,
        content_blocks=[ContentBlock(type='text', order=0, body={'text': 'x'})],
    ).save()
    yield {'track': track, 'subject': subject, 'lesson': lesson}
    _wipe()


def _complete(learner, lesson):
    LessonProgress(
        user=learner, lesson=lesson, lesson_slug=lesson.slug,
        subject_slug=lesson.subject.slug, track_slug=lesson.subject.track.slug,
        completed=True, completed_at=datetime.now(timezone.utc),
    ).save()


def _auth(client, user):
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {generate_tokens(user)['access']}")


@pytest.mark.django_db
class TestSubmitFeedbackGating:

    def _post(self, client, slug, rating=5):
        return client.post(f'/api/v1/feedback/track/{slug}/', {'rating': rating}, format='json')

    def test_incomplete_track_forbidden(self, client, learner, fb_track):
        _auth(client, learner)
        r = self._post(client, 'fb-track')
        assert r.status_code == 403
        assert TrackFeedback.objects(user=learner).count() == 0

    def test_completed_track_accepted(self, client, learner, fb_track):
        _complete(learner, fb_track['lesson'])
        _auth(client, learner)
        r = self._post(client, 'fb-track', rating=4)
        assert r.status_code == 200
        assert r.data == {'submitted': True, 'track_slug': 'fb-track', 'rating': 4}
        assert TrackFeedback.objects(user=learner, track_slug='fb-track').count() == 1

    def test_unpublished_track_404_even_with_progress(self, client, learner, fb_track):
        _complete(learner, fb_track['lesson'])
        fb_track['track'].is_published = False
        fb_track['track'].save()
        _auth(client, learner)
        r = self._post(client, 'fb-track')
        assert r.status_code == 404
        assert TrackFeedback.objects(user=learner).count() == 0

    def test_beta_track_404_for_non_allowed_user(self, client, learner, fb_track):
        beta = Track(
            title='FB Beta', slug='fb-beta', is_published=True,
            audience='selected', allowed_user_ids=[],
        ).save()
        Subject(title='FB Beta S', slug='fb-beta-subject', track=beta, order=0, is_published=True).save()
        try:
            _auth(client, learner)
            r = self._post(client, 'fb-beta')
            assert r.status_code == 404
        finally:
            Subject.objects(slug='fb-beta-subject').delete()
            beta.delete()

    def test_unknown_track_404(self, client, learner, fb_track):
        _auth(client, learner)
        r = self._post(client, 'no-such-track')
        assert r.status_code == 404

    def test_rating_validated_before_lookup(self, client, learner, fb_track):
        _auth(client, learner)
        r = self._post(client, 'fb-track', rating=9)
        assert r.status_code == 400


@pytest.mark.django_db
class TestAdminFeedbackList:

    def test_admin_list_recent_comments_capped_and_newest_first(self, client, fb_track):
        from datetime import timedelta
        admin = User(email='fb-admin@example.com', username='fbadmin', role='admin', is_verified=True)
        admin.set_password('strongpass123')
        admin.save()
        users = []
        try:
            base = datetime.now(timezone.utc)
            for i in range(12):
                u = User(email=f'fb-commenter{i}@example.com', username=f'fbcommenter{i}', is_verified=True)
                u.set_password('strongpass123')
                u.save()
                users.append(u)
                TrackFeedback(
                    user=u, track_slug='fb-track', rating=3, comment=f'comment {i}',
                    updated_at=base + timedelta(seconds=i),
                ).save()
            _auth(client, admin)
            r = client.get('/api/v1/feedback/admin/')
            assert r.status_code == 200
            row = next(x for x in r.data if x['track_slug'] == 'fb-track')
            assert row['count'] == 12
            assert len(row['recent_comments']) == 10
            assert row['recent_comments'][0]['comment'] == 'comment 11'
            assert row['recent_comments'][0]['user']['email'] == 'fb-commenter11@example.com'
        finally:
            TrackFeedback.objects(track_slug='fb-track').delete()
            for u in users:
                u.delete()
            admin.delete()
