from datetime import datetime

import pytest
from rest_framework.test import APIClient

from apps.curriculum.models import Track, Subject
from apps.lessons.models import Lesson, ContentBlock
from apps.progress.models import LessonProgress, UserProgress, QuizAttempt
from apps.translations.models import TranslationSettings, Language
from apps.users.models import User
from apps.users.utils import generate_tokens


LESSON_SLUGS = ('ls-lesson', 'ls-beta-lesson')
SUBJECT_SLUGS = ('ls-subject', 'ls-beta-subject')
TRACK_SLUGS = ('ls-track', 'ls-beta-track')


def _wipe():
    Lesson.objects(slug__startswith='ls-').delete()
    Subject.objects(slug__startswith='ls-').delete()
    Track.objects(slug__startswith='ls-').delete()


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


AUDIO = {
    'url': 'https://cdn.example.org/lesson-1.mp3',
    'caption': 'Lesson 1',
    'speaker': 'Sheikh Example',
    'duration': 120,
}


@pytest.fixture
def admin_user():
    User.objects(email='lsadmin@example.com').delete()
    u = User(email='lsadmin@example.com', username='lsadmin', is_verified=True, role='admin')
    u.set_password('strongpass123')
    u.save()
    yield u
    u.delete()


@pytest.fixture
def admin_subject(admin_user):
    _wipe()
    track = Track(title='LS Track', slug='ls-track', is_published=True).save()
    subject = Subject(title='LS Subject', slug='ls-subject', track=track, order=0, is_published=True).save()
    yield subject
    _wipe()


@pytest.fixture
def hinglish():
    settings_doc = TranslationSettings.get_solo()
    settings_doc.languages = [Language(code='hinglish', name='Hinglish', enabled=True)]
    settings_doc.save()
    yield
    settings_doc.languages = []
    settings_doc.save()


def _block(block_type, body):
    return {'type': block_type, 'body': body}


def _create(client, blocks, slug='ls-new'):
    return client.post(
        '/api/v1/lessons/admin/',
        {'subject_slug': 'ls-subject', 'title': slug, 'slug': slug, 'content_blocks': blocks},
        format='json',
    )


@pytest.mark.django_db
class TestAdminBlockValidation:

    def test_audio_block_saves_publishes_and_round_trips(self, client, admin_user, admin_subject):
        _auth(client, admin_user)
        r = _create(client, [_block('audio', AUDIO)])
        assert r.status_code == 201
        assert r.data['content_blocks'][0]['body'] == AUDIO

        r = client.patch('/api/v1/lessons/admin/ls-new/', {'status': 'published'}, format='json')
        assert r.status_code == 200
        assert r.data['status'] == 'published'

        r = client.get('/api/v1/lessons/admin/ls-new/')
        assert r.data['content_blocks'][0]['type'] == 'audio'
        assert r.data['content_blocks'][0]['body'] == AUDIO

    def test_audio_block_translates_unchanged(self, client, admin_user, admin_subject, hinglish):
        _auth(client, admin_user)
        _create(client, [_block('audio', AUDIO)])
        r = client.put(
            '/api/v1/lessons/admin/ls-new/translations/hinglish/',
            {'content_blocks': [_block('audio', AUDIO)], 'title': 'Somo'},
            format='json',
        )
        assert r.status_code == 200
        assert r.data['translation']['content_blocks'][0]['body'] == AUDIO

    def test_block_body_must_be_object(self, client, admin_user, admin_subject):
        _auth(client, admin_user)
        r = _create(client, [_block('text', 'hello')])
        assert r.status_code == 400
        assert 'content_blocks' in r.data

    def test_block_item_must_be_object(self, client, admin_user, admin_subject):
        _auth(client, admin_user)
        r = _create(client, ['text'])
        assert r.status_code == 400
        assert 'content_blocks' in r.data

    def test_content_blocks_must_be_list(self, client, admin_user, admin_subject):
        _auth(client, admin_user)
        r = _create(client, 'text')
        assert r.status_code == 400

    def test_quiz_options_must_be_list(self, client, admin_user, admin_subject):
        _auth(client, admin_user)
        r = _create(client, [_block('quiz', {'question': 'q', 'options': 'abc', 'correct': 0})])
        assert r.status_code == 400
        r = _create(client, [_block('quiz', {'question': 'q', 'correct': 0})])
        assert r.status_code == 400

    def test_quiz_correct_must_be_in_range_integer(self, client, admin_user, admin_subject):
        _auth(client, admin_user)
        for correct in (2, -1, '1', True, None, 1.0):
            r = _create(client, [_block('quiz', {'question': 'q', 'options': ['a', 'b'], 'correct': correct})])
            assert r.status_code == 400, correct

    def test_valid_quiz_accepted(self, client, admin_user, admin_subject):
        _auth(client, admin_user)
        r = _create(client, [_block('quiz', {'question': 'q', 'options': ['a', 'b'], 'correct': 1})])
        assert r.status_code == 201

    def test_invalid_block_on_patch_is_400(self, client, admin_user, admin_subject):
        _auth(client, admin_user)
        _create(client, [_block('text', {'text': 'x'})])
        r = client.patch('/api/v1/lessons/admin/ls-new/', {'content_blocks': [_block('text', 'x')]}, format='json')
        assert r.status_code == 400


@pytest.mark.django_db
class TestAdminLessonFieldValidation:

    @pytest.mark.parametrize('payload', [
        {'title': ''},
        {'title': ['x']},
        {'slug': 'Bad Slug'},
        {'slug': 5},
        {'order': 'first'},
        {'estimated_minutes': 'long'},
        {'estimated_minutes': None},
    ])
    def test_create_rejects_invalid_fields(self, client, admin_user, admin_subject, payload):
        _auth(client, admin_user)
        data = {'subject_slug': 'ls-subject', 'title': 'LS New', 'slug': 'ls-new', **payload}
        r = client.post('/api/v1/lessons/admin/', data, format='json')
        assert r.status_code == 400
        assert Lesson.objects(slug='ls-new').first() is None

    @pytest.mark.parametrize('payload', [
        {'title': ''},
        {'slug': 'Bad Slug'},
        {'slug': ''},
        {'order': 'x'},
        {'estimated_minutes': 'long'},
    ])
    def test_patch_rejects_invalid_fields(self, client, admin_user, admin_subject, payload):
        _lesson(admin_subject, 'ls-lesson')
        _auth(client, admin_user)
        r = client.patch('/api/v1/lessons/admin/ls-lesson/', payload, format='json')
        assert r.status_code == 400
        assert Lesson.objects(slug='ls-lesson').first() is not None


@pytest.mark.django_db
class TestPrevNextWithSharedOrder:

    def test_lessons_sharing_an_order_are_all_reachable(self, client, admin_subject):
        a = _lesson(admin_subject, 'ls-a')
        b = _lesson(admin_subject, 'ls-b')
        c = _lesson(admin_subject, 'ls-c')
        assert a.order == b.order == c.order

        chain = {}
        for slug in ('ls-a', 'ls-b', 'ls-c'):
            chain[slug] = client.get(f'/api/v1/lessons/{slug}/').data
        assert chain['ls-a']['prev_lesson'] is None
        assert chain['ls-a']['next_lesson']['slug'] == 'ls-b'
        assert chain['ls-b']['prev_lesson']['slug'] == 'ls-a'
        assert chain['ls-b']['next_lesson']['slug'] == 'ls-c'
        assert chain['ls-c']['prev_lesson']['slug'] == 'ls-b'
        assert chain['ls-c']['next_lesson'] is None


@pytest.mark.django_db
class TestUpdatedAtOnlyOnTranslatableChange:

    def _age(self, slug):
        old = datetime(2020, 1, 1)
        Lesson.objects(slug=slug).update(set__updated_at=old)
        return old

    def _patch(self, client, admin_user, slug, payload):
        _auth(client, admin_user)
        return client.patch(f'/api/v1/lessons/admin/{slug}/', payload, format='json')

    def test_status_order_and_slug_changes_keep_updated_at(self, client, admin_user, admin_subject):
        _lesson(admin_subject, 'ls-lesson')
        old = self._age('ls-lesson')
        r = self._patch(client, admin_user, 'ls-lesson', {'status': 'draft', 'order': 3, 'estimated_minutes': 9})
        assert r.status_code == 200
        assert Lesson.objects(slug='ls-lesson').get().updated_at == old

    def test_unchanged_content_keeps_updated_at(self, client, admin_user, admin_subject):
        lesson = _lesson(admin_subject, 'ls-lesson')
        lesson.content_blocks = [ContentBlock(type='audio', order=0, body=AUDIO)]
        lesson.save()
        old = self._age('ls-lesson')
        r = self._patch(client, admin_user, 'ls-lesson', {
            'title': 'ls-lesson',
            'content_blocks': [{'type': 'audio', 'body': AUDIO}],
        })
        assert r.status_code == 200
        assert Lesson.objects(slug='ls-lesson').get().updated_at == old

    def test_title_change_bumps_updated_at(self, client, admin_user, admin_subject):
        _lesson(admin_subject, 'ls-lesson')
        old = self._age('ls-lesson')
        self._patch(client, admin_user, 'ls-lesson', {'title': 'New title'})
        assert Lesson.objects(slug='ls-lesson').get().updated_at > old

    def test_block_text_change_bumps_updated_at(self, client, admin_user, admin_subject):
        _lesson(admin_subject, 'ls-lesson')
        old = self._age('ls-lesson')
        self._patch(client, admin_user, 'ls-lesson', {
            'content_blocks': [{'type': 'text', 'body': {'text': 'changed'}}],
        })
        assert Lesson.objects(slug='ls-lesson').get().updated_at > old
