import pytest
from rest_framework.test import APIClient

from apps.curriculum.models import Track, Subject
from apps.lessons.models import Lesson, ContentBlock
from apps.progress.models import LessonProgress, UserProgress, QuizAttempt
from apps.users.models import User
from apps.users.utils import generate_tokens


AUDIO_URL = 'https://cdn.example.org/sa-lesson-1.mp3'
SUBJECT_URL = '/api/v1/curriculum/subjects/sa-subject/'


def _wipe():
    Lesson.objects(slug__startswith='sa-').delete()
    Subject.objects(slug__startswith='sa-').delete()
    Track.objects(slug__startswith='sa-').delete()


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture
def learner():
    User.objects(email='sa@example.com').delete()
    u = User(email='sa@example.com', username='sauser', is_verified=True)
    u.set_password('strongpass123')
    u.save()
    yield u
    LessonProgress.objects(user=u).delete()
    UserProgress.objects(user=u).delete()
    QuizAttempt.objects(user=u).delete()
    u.delete()


@pytest.fixture
def subject():
    _wipe()
    track = Track(title='SA Track', slug='sa-track', is_published=True).save()
    subj = Subject(title='SA Subject', slug='sa-subject', track=track, order=0, is_published=True).save()
    Lesson(
        subject=subj, title='SA Lesson 1', slug='sa-lesson-1', status='published', order=0,
        content_blocks=[
            ContentBlock(type='text', order=0, body={'text': 'x'}),
            ContentBlock(type='audio', order=1, body={
                'url': AUDIO_URL, 'speaker': 'Sheikh A', 'caption': 'Lesson 1', 'source': 'IslamHouse',
            }),
        ],
    ).save()
    Lesson(
        subject=subj, title='SA Lesson 2', slug='sa-lesson-2', status='published', order=1,
        content_blocks=[ContentBlock(type='text', order=0, body={'text': 'no audio here'})],
    ).save()
    yield subj
    _wipe()


def _auth(client, user):
    tokens = generate_tokens(user)
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")


def _enroll(user, track_slug='sa-track', languages=None):
    up = UserProgress.objects(user=user).first() or UserProgress(user=user)
    up.enrolled_tracks = [track_slug]
    up.track_languages = languages or {}
    up.save()


def _lessons(data):
    return {row['slug']: row for row in data['lessons']}


@pytest.mark.django_db
class TestSubjectLessonAudio:

    def test_anonymous_gets_login_and_no_audio(self, client, subject):
        data = client.get(SUBJECT_URL).data
        assert data['audio_access'] == 'login'
        assert _lessons(data)['sa-lesson-1']['audio'] is None
        assert AUDIO_URL not in str(data)

    def test_signed_in_not_enrolled_gets_enroll_and_no_audio(self, client, learner, subject):
        _auth(client, learner)
        data = client.get(SUBJECT_URL).data
        assert data['audio_access'] == 'enroll'
        assert _lessons(data)['sa-lesson-1']['audio'] is None
        assert AUDIO_URL not in str(data)

    def test_enrolled_gets_first_audio_block(self, client, learner, subject):
        _enroll(learner)
        _auth(client, learner)
        data = client.get(SUBJECT_URL).data
        assert data['audio_access'] == 'ok'
        rows = _lessons(data)
        assert rows['sa-lesson-1']['audio'] == {
            'url': AUDIO_URL, 'speaker': 'Sheikh A', 'caption': 'Lesson 1',
        }

    def test_lesson_without_audio_is_null(self, client, learner, subject):
        _enroll(learner)
        _auth(client, learner)
        assert _lessons(client.get(SUBJECT_URL).data)['sa-lesson-2']['audio'] is None

    def test_enrolled_uses_preferred_translation_audio(self, client, learner, subject):
        lesson = Lesson.objects(slug='sa-lesson-1').first()
        lesson.translations = {
            'hinglish': {
                'title': 'SA Lesson 1 (hi)',
                'content_blocks': [
                    {'type': 'audio', 'order': 0, 'body': {'url': 'https://cdn.example.org/hi.mp3', 'speaker': 'Hi'}},
                ],
            },
        }
        lesson.save()
        _enroll(learner, languages={'sa-track': 'hinglish'})
        _auth(client, learner)
        audio = _lessons(client.get(SUBJECT_URL).data)['sa-lesson-1']['audio']
        assert audio == {'url': 'https://cdn.example.org/hi.mp3', 'speaker': 'Hi', 'caption': ''}

    def test_authenticated_response_does_not_leak_into_anonymous_cache(self, client, learner, subject):
        _enroll(learner)
        _auth(client, learner)
        assert AUDIO_URL in str(client.get(SUBJECT_URL).data)

        anon = APIClient()
        for _ in range(2):
            data = anon.get(SUBJECT_URL).data
            assert data['audio_access'] == 'login'
            assert AUDIO_URL not in str(data)

    def test_anonymous_cache_does_not_serve_audio_to_authenticated(self, client, learner, subject):
        assert client.get(SUBJECT_URL).data['audio_access'] == 'login'
        _enroll(learner)
        _auth(client, learner)
        response = client.get(SUBJECT_URL)
        assert response.data['audio_access'] == 'ok'
        assert _lessons(response.data)['sa-lesson-1']['audio']['url'] == AUDIO_URL
