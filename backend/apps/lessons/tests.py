import pytest
from rest_framework.test import APIClient

from apps.curriculum.models import Track, Subject
from apps.lessons.models import Lesson, ContentBlock
from apps.progress.models import LessonProgress, UserProgress, QuizAttempt
from apps.users.models import User
from apps.users.utils import generate_tokens


LESSON_SLUGS = ('ls-lesson', 'ls-beta-lesson')
SUBJECT_SLUGS = ('ls-subject', 'ls-beta-subject')
TRACK_SLUGS = ('ls-track', 'ls-beta-track')


def _wipe():
    Lesson.objects(slug__in=list(LESSON_SLUGS)).delete()
    Subject.objects(slug__in=list(SUBJECT_SLUGS)).delete()
    Track.objects(slug__in=list(TRACK_SLUGS)).delete()


def _lesson(subject, slug):
    return Lesson(
        subject=subject,
        title=slug,
        slug=slug,
        status='published',
        order=0,
        content_blocks=[ContentBlock(type='text', order=0, body={'text': 'x'})],
    ).save()


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture
def learner():
    User.objects(email='ls@example.com').delete()
    u = User(email='ls@example.com', username='lsuser', is_verified=True)
    u.set_password('strongpass123')
    u.save()
    yield u
    LessonProgress.objects(user=u).delete()
    UserProgress.objects(user=u).delete()
    QuizAttempt.objects(user=u).delete()
    u.delete()


@pytest.fixture
def draft_subject_lesson():
    _wipe()
    track = Track(title='LS Track', slug='ls-track', is_published=True).save()
    subject = Subject(title='LS Subject', slug='ls-subject', track=track, order=0, is_published=False).save()
    _lesson(subject, 'ls-lesson')
    yield
    _wipe()


@pytest.fixture
def beta_lesson():
    _wipe()
    track = Track(
        title='LS Beta', slug='ls-beta-track', is_published=True,
        audience='selected', allowed_user_ids=[],
    ).save()
    subject = Subject(title='LS Beta Subject', slug='ls-beta-subject', track=track, order=0, is_published=True).save()
    _lesson(subject, 'ls-beta-lesson')
    yield track
    _wipe()


@pytest.fixture
def live_lesson():
    _wipe()
    track = Track(title='LS Track', slug='ls-track', is_published=True).save()
    subject = Subject(title='LS Subject', slug='ls-subject', track=track, order=0, is_published=True).save()
    _lesson(subject, 'ls-lesson')
    yield
    _wipe()


def _auth(client, user):
    tokens = generate_tokens(user)
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")


@pytest.mark.django_db
class TestLessonDetailVisibility:

    def test_draft_subject_is_404_for_anonymous(self, client, draft_subject_lesson):
        for _ in range(2):
            r = client.get('/api/v1/lessons/ls-lesson/')
            assert r.status_code == 404

    def test_draft_subject_is_404_for_authenticated(self, client, learner, draft_subject_lesson):
        _auth(client, learner)
        r = client.get('/api/v1/lessons/ls-lesson/')
        assert r.status_code == 404

    def test_beta_track_is_404_for_non_allowed_user(self, client, learner, beta_lesson):
        _auth(client, learner)
        r = client.get('/api/v1/lessons/ls-beta-lesson/')
        assert r.status_code == 404

    def test_beta_track_is_404_for_anonymous(self, client, beta_lesson):
        r = client.get('/api/v1/lessons/ls-beta-lesson/')
        assert r.status_code == 404

    def test_beta_track_visible_to_allowed_user(self, client, learner, beta_lesson):
        beta_lesson.allowed_user_ids = [str(learner.id)]
        beta_lesson.save()
        _auth(client, learner)
        r = client.get('/api/v1/lessons/ls-beta-lesson/')
        assert r.status_code == 200
        assert r.data['is_beta'] is True

    def test_live_lesson_still_200_anonymous(self, client, live_lesson):
        r = client.get('/api/v1/lessons/ls-lesson/')
        assert r.status_code == 200

    def test_missing_track_is_404(self, client, live_lesson):
        Track.objects(slug='ls-track').delete()
        r = client.get('/api/v1/lessons/ls-lesson/')
        assert r.status_code == 404
