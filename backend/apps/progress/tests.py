import pytest
from datetime import datetime, timezone
from rest_framework.test import APIClient

from apps.curriculum.models import Track, Subject
from apps.lessons.models import Lesson, ContentBlock
from apps.lessons.serializers import ContentBlockSerializer
from apps.users.models import User
from apps.users.utils import generate_tokens
from .models import LessonProgress, UserProgress, QuizAttempt


def _auth(client, user):
    tokens = generate_tokens(user)
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture
def learner():
    User.objects(email='prog@example.com').delete()
    u = User(email='prog@example.com', username='proguser', is_verified=True)
    u.set_password('strongpass123')
    u.save()
    yield u
    LessonProgress.objects(user=u).delete()
    UserProgress.objects(user=u).delete()
    QuizAttempt.objects(user=u).delete()
    u.delete()


@pytest.fixture
def published_lesson():
    Track.objects(slug='prog-track').delete()
    Subject.objects(slug='prog-subject').delete()
    Lesson.objects(slug='prog-lesson').delete()

    track = Track(title='Prog Track', slug='prog-track', is_published=True).save()
    subject = Subject(title='Prog Subject', slug='prog-subject', track=track, order=0, is_published=True).save()
    lesson = Lesson(
        subject=subject,
        title='Prog Lesson',
        slug='prog-lesson',
        status='published',
        order=0,
        content_blocks=[
            ContentBlock(type='quiz', order=0, body={
                'question': 'How many?',
                'options': ['1', '2', '3'],
                'correct': 2,
            }),
        ],
    ).save()
    yield lesson
    Lesson.objects(slug='prog-lesson').delete()
    Subject.objects(slug='prog-subject').delete()
    Track.objects(slug='prog-track').delete()


@pytest.mark.django_db
class TestMarkComplete:

    def test_complete_twice_streak_once(self, client, learner, published_lesson, monkeypatch):
        monkeypatch.setattr('apps.badges.awards.evaluate_awards', lambda *a, **k: None)
        monkeypatch.setattr('apps.automations.engine.handle_trigger', lambda *a, **k: None)
        tokens = generate_tokens(learner)
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")

        r1 = client.post(f'/api/v1/progress/complete/{published_lesson.slug}/')
        assert r1.status_code == 200
        up = UserProgress.objects(user=learner).first()
        assert up is not None
        streak1 = up.current_streak_days

        r2 = client.post(f'/api/v1/progress/complete/{published_lesson.slug}/')
        assert r2.status_code == 200
        up.reload()
        assert up.current_streak_days == streak1
        assert LessonProgress.objects(user=learner, lesson=published_lesson, completed=True).count() == 1


@pytest.mark.django_db
class TestQuizGrading:

    def test_quiz_grades_from_server_correct(self, client, learner, published_lesson):
        tokens = generate_tokens(learner)
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")

        wrong = client.post(
            f'/api/v1/progress/quiz/{published_lesson.slug}/',
            {'block_order': 0, 'selected_index': 0},
            format='json',
        )
        assert wrong.status_code == 200
        assert wrong.data['is_correct'] is False

        right = client.post(
            f'/api/v1/progress/quiz/{published_lesson.slug}/',
            {'block_order': 0, 'selected_index': 2},
            format='json',
        )
        assert right.status_code == 200
        assert right.data['is_correct'] is True


@pytest.mark.django_db
class TestQuizAnswerNotLeaked:

    def test_content_block_serializer_strips_correct(self, published_lesson):
        block = published_lesson.content_blocks[0]
        data = ContentBlockSerializer(block).data
        assert data['type'] == 'quiz'
        assert 'correct' not in data['body']
        assert data['body']['options'] == ['1', '2', '3']


VIS_SLUGS = {
    'lessons': ('vis-lesson', 'vis-beta-lesson'),
    'subjects': ('vis-subject', 'vis-beta-subject'),
    'tracks': ('vis-track', 'vis-beta-track'),
}


def _wipe_vis():
    Lesson.objects(slug__in=list(VIS_SLUGS['lessons']) + ['vis-lesson-2']).delete()
    Subject.objects(slug__in=list(VIS_SLUGS['subjects'])).delete()
    Track.objects(slug__in=list(VIS_SLUGS['tracks'])).delete()


@pytest.fixture
def vis_content(learner):
    _wipe_vis()
    track = Track(title='Vis Track', slug='vis-track', is_published=True).save()
    subject = Subject(title='Vis Subject', slug='vis-subject', track=track, order=0, is_published=True).save()
    lesson = Lesson(
        subject=subject,
        title='Vis Lesson',
        slug='vis-lesson',
        status='published',
        order=0,
        content_blocks=[
            ContentBlock(type='quiz', order=0, body={
                'question': 'How many?',
                'options': ['1', '2', '3'],
                'correct': 2,
            }),
        ],
    ).save()
    beta_track = Track(
        title='Vis Beta', slug='vis-beta-track', is_published=True,
        audience='selected', allowed_user_ids=[],
    ).save()
    beta_subject = Subject(
        title='Vis Beta Subject', slug='vis-beta-subject', track=beta_track, order=0, is_published=True,
    ).save()
    beta_lesson = Lesson(
        subject=beta_subject,
        title='Vis Beta Lesson',
        slug='vis-beta-lesson',
        status='published',
        order=0,
        content_blocks=[ContentBlock(type='text', order=0, body={'text': 'x'})],
    ).save()
    Lesson(
        subject=subject,
        title='Vis Lesson 2',
        slug='vis-lesson-2',
        status='published',
        order=1,
        content_blocks=[ContentBlock(type='text', order=0, body={'text': 'x'})],
    ).save()
    yield {
        'track': track, 'subject': subject, 'lesson': lesson,
        'beta_track': beta_track, 'beta_subject': beta_subject, 'beta_lesson': beta_lesson,
    }
    _wipe_vis()


@pytest.mark.django_db
class TestContentVisibilityWrites:

    def test_mark_complete_draft_subject_404_and_no_progress_row(
        self, client, learner, vis_content, monkeypatch,
    ):
        monkeypatch.setattr('apps.badges.awards.evaluate_awards', lambda *a, **k: None)
        monkeypatch.setattr('apps.automations.engine.handle_trigger', lambda *a, **k: None)
        vis_content['subject'].is_published = False
        vis_content['subject'].save()
        _auth(client, learner)

        r = client.post('/api/v1/progress/complete/vis-lesson/')
        assert r.status_code == 404
        assert LessonProgress.objects(user=learner).count() == 0

    def test_mark_complete_beta_track_404_for_non_allowed_user(
        self, client, learner, vis_content, monkeypatch,
    ):
        monkeypatch.setattr('apps.badges.awards.evaluate_awards', lambda *a, **k: None)
        monkeypatch.setattr('apps.automations.engine.handle_trigger', lambda *a, **k: None)
        _auth(client, learner)

        r = client.post('/api/v1/progress/complete/vis-beta-lesson/')
        assert r.status_code == 404
        assert LessonProgress.objects(user=learner).count() == 0

    def test_quiz_draft_subject_404_and_no_attempt(self, client, learner, vis_content):
        vis_content['subject'].is_published = False
        vis_content['subject'].save()
        _auth(client, learner)

        r = client.post(
            '/api/v1/progress/quiz/vis-lesson/',
            {'block_order': 0, 'selected_index': 2},
            format='json',
        )
        assert r.status_code == 404
        assert QuizAttempt.objects(user=learner).count() == 0

    def test_track_progress_beta_hidden_404(self, client, learner, vis_content):
        _auth(client, learner)
        r = client.get('/api/v1/progress/track/vis-beta-track/')
        assert r.status_code == 404

    def test_tracks_progress_omits_hidden_beta_track(self, client, learner, vis_content):
        _auth(client, learner)
        r = client.get('/api/v1/progress/tracks-progress/')
        assert r.status_code == 200
        assert 'vis-track' in r.data
        assert 'vis-beta-track' not in r.data

    def test_tracks_progress_includes_beta_for_allowed_user(self, client, learner, vis_content):
        vis_content['beta_track'].allowed_user_ids = [str(learner.id)]
        vis_content['beta_track'].save()
        _auth(client, learner)
        r = client.get('/api/v1/progress/tracks-progress/')
        assert r.status_code == 200
        assert 'vis-track' in r.data
        assert 'vis-beta-track' in r.data

    def test_continue_learning_null_when_last_subject_unpublished(self, client, learner, vis_content):
        LessonProgress(
            user=learner,
            lesson=vis_content['lesson'],
            lesson_slug='vis-lesson',
            subject_slug='vis-subject',
            track_slug='vis-track',
            completed=True,
            completed_at=datetime.now(timezone.utc),
        ).save()
        vis_content['subject'].is_published = False
        vis_content['subject'].save()
        _auth(client, learner)

        r = client.get('/api/v1/progress/')
        assert r.status_code == 200
        assert r.data['continue_learning'] is None


@pytest.mark.django_db
class TestStreaks:

    def test_activity_day_is_dar_es_salaam(self):
        from datetime import date
        from .models import activity_today
        # 22:30 UTC on the 29th is already the 30th in Dar es Salaam (UTC+3).
        assert activity_today(datetime(2026, 12, 29, 22, 30, tzinfo=timezone.utc)) == date(2026, 12, 30)

    def test_streak_older_than_yesterday_reports_zero(self, client, learner):
        from .models import activity_today
        from datetime import timedelta
        UserProgress(
            user=learner, enrolled_tracks=[], current_streak_days=5, longest_streak_days=7,
            last_activity_date=activity_today() - timedelta(days=2),
        ).save()
        _auth(client, learner)
        r = client.get('/api/v1/progress/')
        assert r.status_code == 200
        assert r.data['current_streak_days'] == 0
        assert r.data['longest_streak_days'] == 7

    def test_streak_from_yesterday_still_reported(self, client, learner):
        from .models import activity_today
        from datetime import timedelta
        UserProgress(
            user=learner, enrolled_tracks=[], current_streak_days=5, longest_streak_days=5,
            last_activity_date=activity_today() - timedelta(days=1),
        ).save()
        _auth(client, learner)
        r = client.get('/api/v1/progress/')
        assert r.data['current_streak_days'] == 5


@pytest.mark.django_db
class TestQuizContract:

    def _post(self, client, slug, payload):
        return client.post(f'/api/v1/progress/quiz/{slug}/', payload, format='json')

    def test_post_returns_correct_index(self, client, learner, published_lesson):
        _auth(client, learner)
        r = self._post(client, published_lesson.slug, {'block_order': 0, 'selected_index': 0})
        assert r.status_code == 200
        assert r.data == {'saved': True, 'is_correct': False, 'correct_index': 2}

    def test_post_rejects_bad_input_with_400(self, client, learner, published_lesson):
        _auth(client, learner)
        slug = published_lesson.slug
        bad = [
            {'block_order': '0', 'selected_index': 0},
            {'block_order': 0, 'selected_index': '1'},
            {'block_order': 0, 'selected_index': True},
            {'block_order': 0, 'selected_index': 3},
            {'block_order': 0, 'selected_index': -1},
            {'block_order': 5, 'selected_index': 0},
            {'block_order': 0},
            {'selected_index': 0},
        ]
        for payload in bad:
            r = self._post(client, slug, payload)
            assert r.status_code == 400, payload
        assert QuizAttempt.objects(user=learner).count() == 0

    def test_post_rejects_list_body_with_400(self, client, learner, published_lesson):
        _auth(client, learner)
        r = client.post(f'/api/v1/progress/quiz/{published_lesson.slug}/', [1, 2], format='json')
        assert r.status_code == 400

    def test_post_replaces_earlier_answer(self, client, learner, published_lesson):
        _auth(client, learner)
        self._post(client, published_lesson.slug, {'block_order': 0, 'selected_index': 0})
        self._post(client, published_lesson.slug, {'block_order': 0, 'selected_index': 2})
        assert QuizAttempt.objects(user=learner, lesson_slug=published_lesson.slug).count() == 1

    def test_get_lists_saved_answers(self, client, learner, published_lesson):
        _auth(client, learner)
        self._post(client, published_lesson.slug, {'block_order': 0, 'selected_index': 1})
        r = client.get(f'/api/v1/progress/quiz/{published_lesson.slug}/')
        assert r.status_code == 200
        assert r.data == [
            {'block_order': 0, 'selected_index': 1, 'is_correct': False, 'correct_index': 2},
        ]

    def test_get_hidden_lesson_404(self, client, learner, vis_content):
        _auth(client, learner)
        QuizAttempt(
            user=learner, lesson_slug='vis-lesson', block_order=0, selected_index=2,
            correct_index=2, is_correct=True,
        ).save()
        vis_content['subject'].is_published = False
        vis_content['subject'].save()
        r = client.get('/api/v1/progress/quiz/vis-lesson/')
        assert r.status_code == 404


@pytest.mark.django_db
class TestUncomplete:

    def test_uncomplete_clears_completion(self, client, learner, published_lesson, monkeypatch):
        monkeypatch.setattr('apps.badges.awards.evaluate_awards', lambda *a, **k: None)
        monkeypatch.setattr('apps.automations.engine.handle_trigger', lambda *a, **k: None)
        _auth(client, learner)
        client.post(f'/api/v1/progress/complete/{published_lesson.slug}/')
        r = client.post(f'/api/v1/progress/uncomplete/{published_lesson.slug}/')
        assert r.status_code == 200
        assert r.data == {'lesson_slug': 'prog-lesson', 'completed': False}
        assert LessonProgress.objects(user=learner, lesson=published_lesson, completed=True).count() == 0
        assert client.get('/api/v1/progress/').data['total_lessons_completed'] == 0

    def test_uncomplete_without_progress_is_noop(self, client, learner, published_lesson):
        _auth(client, learner)
        r = client.post(f'/api/v1/progress/uncomplete/{published_lesson.slug}/')
        assert r.status_code == 200
        assert r.data['completed'] is False

    def test_uncomplete_hidden_lesson_404(self, client, learner, vis_content):
        vis_content['subject'].is_published = False
        vis_content['subject'].save()
        _auth(client, learner)
        r = client.post('/api/v1/progress/uncomplete/vis-lesson/')
        assert r.status_code == 404


@pytest.mark.django_db
class TestFirstCompletionRace:

    def test_retry_on_duplicate_runs_write_again(self):
        from mongoengine.errors import NotUniqueError
        from .views import _retry_on_duplicate
        calls = []

        def write():
            calls.append(1)
            if len(calls) == 1:
                raise NotUniqueError('dup')
            return 'ok'

        assert _retry_on_duplicate(write) == 'ok'
        assert len(calls) == 2

    def test_parallel_first_completion_never_500(self, learner, published_lesson, monkeypatch):
        import threading
        from concurrent.futures import ThreadPoolExecutor
        monkeypatch.setattr('apps.badges.awards.evaluate_awards', lambda *a, **k: None)
        monkeypatch.setattr('apps.automations.engine.handle_trigger', lambda *a, **k: None)
        token = generate_tokens(learner)['access']
        workers = 6
        barrier = threading.Barrier(workers)

        def hit(_):
            c = APIClient()
            c.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
            barrier.wait()
            return c.post(f'/api/v1/progress/complete/{published_lesson.slug}/').status_code

        with ThreadPoolExecutor(max_workers=workers) as ex:
            codes = list(ex.map(hit, range(workers)))

        assert codes == [200] * workers
        assert LessonProgress.objects(user=learner, lesson=published_lesson).count() == 1
        assert UserProgress.objects(user=learner).count() == 1
