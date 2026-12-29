import pytest
from datetime import datetime, timezone
from rest_framework.test import APIClient

from apps.curriculum.models import Track, Subject
from apps.lessons.models import Lesson, ContentBlock
from apps.users.models import User
from apps.users.utils import generate_tokens
from apps.progress.models import LessonProgress


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture
def admin():
    User.objects(email='an-admin@example.com').delete()
    u = User(email='an-admin@example.com', username='anadmin', role='admin', is_verified=True)
    u.set_password('strongpass123')
    u.save()
    yield u
    u.delete()


@pytest.fixture
def an_track():
    slugs = ['an-a1', 'an-a2', 'an-b1']
    Lesson.objects(slug__in=slugs).delete()
    Subject.objects(slug__in=['an-a', 'an-b']).delete()
    Track.objects(slug='an-track').delete()
    track = Track(title='AN Track', slug='an-track', is_published=True).save()
    a = Subject(title='A', slug='an-a', track=track, order=0, is_published=True).save()
    b = Subject(title='B', slug='an-b', track=track, order=1, is_published=True).save()

    def make(subject, slug, order):
        return Lesson(
            subject=subject, title=slug, slug=slug, status='published', order=order,
            content_blocks=[ContentBlock(type='text', order=0, body={'text': 'x'})],
        ).save()

    lessons = {'a1': make(a, 'an-a1', 0), 'a2': make(a, 'an-a2', 1), 'b1': make(b, 'an-b1', 0)}
    yield lessons
    LessonProgress.objects(track_slug='an-track').delete()
    Lesson.objects(slug__in=slugs).delete()
    Subject.objects(slug__in=['an-a', 'an-b']).delete()
    Track.objects(slug='an-track').delete()


def _done(user, lesson):
    LessonProgress(
        user=user, lesson=lesson, lesson_slug=lesson.slug,
        subject_slug=lesson.subject.slug, track_slug='an-track',
        completed=True, completed_at=datetime.now(timezone.utc),
    ).save()


def _learner(email, username):
    User.objects(email=email).delete()
    u = User(email=email, username=username, is_verified=True)
    u.set_password('strongpass123')
    u.save()
    return u


def _as(client, user):
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {generate_tokens(user)['access']}")


@pytest.mark.django_db
class TestAdminAnalyticsPublishedOnly:

    def test_overview_total_lessons_completed_excludes_unpublished(self, client, admin, an_track):
        learner = _learner('an-learner@example.com', 'anlearner')
        try:
            _done(learner, an_track['a1'])
            _done(learner, an_track['b1'])
            an_track['a1'].status = 'draft'
            an_track['a1'].save()
            _as(client, admin)
            r = client.get('/api/v1/analytics/admin/overview/')
            assert r.status_code == 200
            assert r.data['total_lessons_completed'] == 1
            assert [t for t in r.data['top_tracks'] if t['track_slug'] == 'an-track'] == [
                {'track_slug': 'an-track', 'completions': 1},
            ]
        finally:
            LessonProgress.objects(user=learner).delete()
            learner.delete()

    def test_track_funnel_counts_only_published_lessons(self, client, admin, an_track):
        learner = _learner('an-learner2@example.com', 'anlearner2')
        try:
            _done(learner, an_track['a1'])
            _done(learner, an_track['a2'])
            # a2 is unpublished: the track now has 2 published lessons, and the learner has 1 of them.
            an_track['a2'].status = 'draft'
            an_track['a2'].save()
            _as(client, admin)
            r = client.get('/api/v1/analytics/admin/tracks/an-track/')
            assert r.status_code == 200
            assert r.data['total_lessons'] == 2
            assert r.data['completed_count'] == 0
            assert r.data['in_progress_count'] == 1
        finally:
            LessonProgress.objects(user=learner).delete()
            learner.delete()
