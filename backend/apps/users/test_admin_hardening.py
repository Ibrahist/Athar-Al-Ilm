import pytest
from bson import ObjectId
from rest_framework.test import APIClient

from apps.progress.models import LessonProgress, UserProgress
from apps.users.models import User
from apps.users.utils import generate_tokens


@pytest.fixture(autouse=True)
def no_real_email(monkeypatch):
    monkeypatch.setattr('apps.emails.system_templates.send_transactional_email.delay', lambda *a, **k: None)


@pytest.fixture(autouse=True)
def clean_users():
    yield
    for u in User.objects(email__endswith='@example.com'):
        LessonProgress._get_collection().delete_many({'user': u.id})
        UserProgress.objects(user=u).delete()
    User.objects(email__endswith='@example.com').delete()


def _user(email, username, role='learner', is_active=True):
    u = User(email=email, username=username, role=role, is_verified=True, is_active=is_active)
    u.set_password('strongpass123')
    u.save()
    return u


@pytest.fixture
def admin():
    return _user('admin-h@example.com', 'adminh', role='admin')


@pytest.fixture
def admin_client(admin):
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {generate_tokens(admin)['access']}")
    return client


def _patch(client, user, body):
    return client.patch(f'/api/v1/auth/admin/users/{user.id}/', body, format='json')


@pytest.mark.django_db
class TestAdminIsActiveStrictBool:

    @pytest.mark.parametrize('bad', ['nope', 'yes', 'no', 0, 1, None, [], {}])
    def test_non_boolean_rejected_and_user_untouched(self, admin_client, bad):
        target = _user('target-b@example.com', 'targetb')
        r = _patch(admin_client, target, {'is_active': bad})
        assert r.status_code == 400
        assert 'is_active' in r.data
        assert User.objects.get(id=target.id).is_active is True

    def test_string_false_deactivates_not_truthy(self, admin_client):
        target = _user('target-f@example.com', 'targetf')
        r = _patch(admin_client, target, {'is_active': 'false'})
        assert r.status_code == 200
        assert User.objects.get(id=target.id).is_active is False

    def test_json_false_deactivates(self, admin_client):
        target = _user('target-jf@example.com', 'targetjf')
        assert _patch(admin_client, target, {'is_active': False}).status_code == 200
        assert User.objects.get(id=target.id).is_active is False

    def test_string_true_reactivates(self, admin_client):
        target = _user('target-t@example.com', 'targett', is_active=False)
        r = _patch(admin_client, target, {'is_active': ' TRUE '})
        assert r.status_code == 200
        assert User.objects.get(id=target.id).is_active is True

    def test_invalid_is_active_does_not_apply_role_change(self, admin_client):
        target = _user('target-r@example.com', 'targetr')
        r = _patch(admin_client, target, {'role': 'scholar', 'is_active': 'maybe'})
        assert r.status_code == 400
        assert User.objects.get(id=target.id).role == 'learner'


@pytest.mark.django_db
class TestAdminUserListAggregates:

    def _progress(self, user, completed_count):
        for _ in range(completed_count):
            LessonProgress._get_collection().insert_one({
                'user': user.id,
                'lesson': ObjectId(),
                'lesson_slug': 'lesson',
                'track_slug': 'track',
                'completed': True,
            })

    def test_page_counts_match_each_user(self, admin_client):
        a = _user('agg-a@example.com', 'agga')
        b = _user('agg-b@example.com', 'aggb')
        c = _user('agg-c@example.com', 'aggc')
        self._progress(a, 2)
        self._progress(b, 3)
        self._progress(c, 0)
        UserProgress(user=b, current_streak_days=5).save()

        r = admin_client.get('/api/v1/auth/admin/users/', {'q': 'agg-', 'page_size': 100})
        assert r.status_code == 200
        by_id = {row['id']: row for row in r.data['results']}
        assert by_id[str(a.id)]['lessons_completed'] == 2
        assert by_id[str(b.id)]['lessons_completed'] == 3
        assert by_id[str(b.id)]['current_streak'] == 5
        assert by_id[str(c.id)]['lessons_completed'] == 0
        assert by_id[str(c.id)]['current_streak'] == 0

    def test_second_page_counts_are_correct(self, admin_client):
        users = [_user(f'agg-p{i}@example.com', f'aggp{i}') for i in range(3)]
        for i, u in enumerate(users):
            self._progress(u, i + 1)
        seen = {}
        for page in (1, 2, 3):
            r = admin_client.get('/api/v1/auth/admin/users/', {'q': 'agg-p', 'page_size': 1, 'page': page})
            for row in r.data['results']:
                seen[row['id']] = row['lessons_completed']
        assert seen == {str(u.id): i + 1 for i, u in enumerate(users)}

    def test_empty_page_does_not_break(self, admin_client):
        r = admin_client.get('/api/v1/auth/admin/users/', {'q': 'no-such-user-zzz'})
        assert r.status_code == 200
        assert r.data['results'] == []


@pytest.mark.django_db
class TestRegistrationRace:

    def _register(self, client, email, username):
        return client.post('/api/v1/auth/register/', {
            'email': email, 'username': username, 'password': 'strongpass123',
        }, format='json')

    def test_duplicate_email_race_returns_400(self, monkeypatch):
        _user('race@example.com', 'raceexisting')
        # Skip the pre-check so the save hits the unique index, as in a real race.
        from apps.users.serializers import RegisterSerializer
        monkeypatch.setattr(RegisterSerializer, 'validate_email', lambda self, v: v.lower())
        r = self._register(APIClient(), 'race@example.com', 'racenew')
        assert r.status_code == 400
        assert 'email' in r.data

    def test_duplicate_username_race_returns_400(self, monkeypatch):
        _user('racename@example.com', 'racedupe')
        from apps.users.serializers import RegisterSerializer
        monkeypatch.setattr(RegisterSerializer, 'validate_username', lambda self, v: v)
        r = self._register(APIClient(), 'racefresh@example.com', 'racedupe')
        assert r.status_code == 400
        assert 'username' in r.data

    def test_normal_registration_still_201(self):
        r = self._register(APIClient(), 'fresh@example.com', 'freshuser')
        assert r.status_code == 201
