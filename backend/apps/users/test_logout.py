from datetime import datetime, timedelta, timezone

import jwt
import pytest
from django.conf import settings
from rest_framework.test import APIClient

from .models import RevokedToken, User
from .utils import generate_tokens, revoke_refresh_token


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture(autouse=True)
def no_real_email(monkeypatch):
    monkeypatch.setattr('apps.emails.system_templates.send_transactional_email.delay', lambda *a, **k: None)


@pytest.fixture(autouse=True)
def clean_test_users():
    yield
    User.objects(email__endswith='@example.com').delete()
    RevokedToken.objects.delete()


def _make_user(email='logout@example.com', username='logoutuser'):
    user = User(email=email, username=username, is_verified=True)
    user.set_password('strongpass123')
    user.save()
    return user


def _legacy_refresh(user):
    """A refresh token minted before jti existed."""
    payload = {
        'user_id': str(user.id),
        'tv': int(user.token_version or 0),
        'exp': datetime.now(timezone.utc) + timedelta(days=1),
        'iat': datetime.now(timezone.utc),
        'type': 'refresh',
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm='HS256')


@pytest.mark.django_db
class TestLogoutRevocation:

    def test_new_refresh_token_carries_jti(self):
        user = _make_user()
        payload = jwt.decode(generate_tokens(user)['refresh'], settings.SECRET_KEY, algorithms=['HS256'])
        assert isinstance(payload.get('jti'), str) and payload['jti']

    def test_each_refresh_token_gets_a_distinct_jti(self):
        user = _make_user()
        a = jwt.decode(generate_tokens(user)['refresh'], settings.SECRET_KEY, algorithms=['HS256'])
        b = jwt.decode(generate_tokens(user)['refresh'], settings.SECRET_KEY, algorithms=['HS256'])
        assert a['jti'] != b['jti']

    def test_logout_revokes_refresh_token(self, client):
        user = _make_user()
        refresh = generate_tokens(user)['refresh']

        response = client.post('/api/v1/auth/logout/', {'refresh': refresh}, format='json')
        assert response.status_code == 204

        again = client.post('/api/v1/auth/token/refresh/', {'refresh': refresh}, format='json')
        assert again.status_code == 401

    def test_logout_does_not_revoke_other_sessions(self, client):
        user = _make_user()
        kept = generate_tokens(user)['refresh']
        gone = generate_tokens(user)['refresh']

        client.post('/api/v1/auth/logout/', {'refresh': gone}, format='json')

        assert client.post('/api/v1/auth/token/refresh/', {'refresh': kept}, format='json').status_code == 200
        assert client.post('/api/v1/auth/token/refresh/', {'refresh': gone}, format='json').status_code == 401

    def test_logout_is_public_without_access_token(self, client):
        user = _make_user()
        refresh = generate_tokens(user)['refresh']
        response = client.post('/api/v1/auth/logout/', {'refresh': refresh}, format='json')
        assert response.status_code == 204

    def test_logout_twice_is_harmless(self, client):
        user = _make_user()
        refresh = generate_tokens(user)['refresh']
        assert client.post('/api/v1/auth/logout/', {'refresh': refresh}, format='json').status_code == 204
        assert client.post('/api/v1/auth/logout/', {'refresh': refresh}, format='json').status_code == 204
        assert RevokedToken.objects(user_id=str(user.id)).count() == 1

    def test_logout_rejects_garbage_token(self, client):
        response = client.post('/api/v1/auth/logout/', {'refresh': 'garbage'}, format='json')
        assert response.status_code == 400

    def test_logout_rejects_access_token(self, client):
        user = _make_user()
        access = generate_tokens(user)['access']
        response = client.post('/api/v1/auth/logout/', {'refresh': access}, format='json')
        assert response.status_code == 400
        assert RevokedToken.objects.count() == 0

    def test_logout_requires_refresh_field(self, client):
        response = client.post('/api/v1/auth/logout/', {}, format='json')
        assert response.status_code == 400

    def test_logout_of_expired_token_is_noop_success(self, client):
        user = _make_user()
        expired = jwt.encode({
            'user_id': str(user.id), 'tv': 0, 'type': 'refresh', 'jti': 'expired-jti',
            'exp': datetime.now(timezone.utc) - timedelta(minutes=5),
        }, settings.SECRET_KEY, algorithm='HS256')
        response = client.post('/api/v1/auth/logout/', {'refresh': expired}, format='json')
        assert response.status_code == 204
        assert RevokedToken.objects.count() == 0

    def test_legacy_refresh_without_jti_still_works(self, client):
        user = _make_user()
        legacy = _legacy_refresh(user)
        response = client.post('/api/v1/auth/token/refresh/', {'refresh': legacy}, format='json')
        assert response.status_code == 200
        assert response.data['access']

    def test_legacy_refresh_logout_is_refused_not_faked(self, client):
        user = _make_user()
        legacy = _legacy_refresh(user)
        response = client.post('/api/v1/auth/logout/', {'refresh': legacy}, format='json')
        assert response.status_code == 400
        assert RevokedToken.objects.count() == 0
        assert client.post('/api/v1/auth/token/refresh/', {'refresh': legacy}, format='json').status_code == 200

    def test_refresh_does_not_rotate(self, client):
        user = _make_user()
        refresh = generate_tokens(user)['refresh']
        response = client.post('/api/v1/auth/token/refresh/', {'refresh': refresh}, format='json')
        assert response.status_code == 200
        assert set(response.data.keys()) == {'access'}
        assert client.post('/api/v1/auth/token/refresh/', {'refresh': refresh}, format='json').status_code == 200

    def test_revocation_record_expires_with_token(self):
        user = _make_user()
        refresh = generate_tokens(user)['refresh']
        payload = jwt.decode(refresh, settings.SECRET_KEY, algorithms=['HS256'])
        revoke_refresh_token(payload)
        row = RevokedToken.objects(jti=payload['jti']).first()
        assert row is not None
        assert abs(row.expires_at.timestamp() - payload['exp']) < 1
        indexes = RevokedToken._get_collection().index_information()
        assert any(idx.get('expireAfterSeconds') == 0 for idx in indexes.values())
