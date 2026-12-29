import uuid

import jwt
from datetime import datetime, timedelta, timezone
from django.conf import settings
from mongoengine.errors import NotUniqueError

from .models import RevokedToken


def parse_strict_bool(value):
    """Admin PATCH booleans. Accepts JSON true/false, or the exact strings
    'true'/'false' (any case, surrounding space ignored) for form-encoded
    clients. Anything else raises ValueError, so "false" or 0 can never be
    read as truthy."""
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered == 'true':
            return True
        if lowered == 'false':
            return False
    raise ValueError('Must be true or false.')


def token_version(user):
    return int(getattr(user, 'token_version', 0) or 0)


def generate_tokens(user):
    """Generate a short-lived access token and a long-lived refresh token."""
    now = datetime.now(timezone.utc)
    tv = token_version(user)

    access_payload = {
        'user_id': str(user.id),
        'email': user.email,
        'tv': tv,
        'exp': now + timedelta(hours=1),
        'iat': now,
        'type': 'access',
    }
    refresh_payload = {
        'user_id': str(user.id),
        'tv': tv,
        'exp': now + timedelta(days=30),
        'iat': now,
        'type': 'refresh',
        'jti': uuid.uuid4().hex,
    }

    return {
        'access': jwt.encode(access_payload, settings.SECRET_KEY, algorithm='HS256'),
        'refresh': jwt.encode(refresh_payload, settings.SECRET_KEY, algorithm='HS256'),
    }


def decode_refresh_token(token):
    """Decode and validate a refresh token. Raises jwt.InvalidTokenError on failure."""
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=['HS256'])
    if payload.get('type') != 'refresh':
        raise jwt.InvalidTokenError('Not a refresh token.')
    return payload


def assert_refresh_not_revoked(payload):
    """Reject refresh tokens revoked by logout. Tokens minted before jti existed
    have no jti and are never in the revocation list, so they keep working."""
    jti = payload.get('jti')
    if jti and RevokedToken.objects(jti=jti).first():
        raise jwt.InvalidTokenError('Refresh token has been revoked.')


def revoke_refresh_token(payload):
    """Revoke a decoded refresh token. Returns False when it has no jti and so
    cannot be revoked individually."""
    jti = payload.get('jti')
    if not jti:
        return False
    try:
        RevokedToken(
            jti=jti,
            user_id=str(payload['user_id']),
            expires_at=datetime.fromtimestamp(payload['exp'], tz=timezone.utc),
        ).save()
    except NotUniqueError:
        pass
    return True


def generate_action_token(user, action, minutes):
    """A short-lived, single-purpose JWT (email verification, password reset).
    `tv` must match User.token_version so password changes invalidate outstanding links."""
    now = datetime.now(timezone.utc)
    payload = {
        'user_id': str(user.id),
        'action': action,
        'tv': token_version(user),
        'exp': now + timedelta(minutes=minutes),
        'iat': now,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm='HS256')


def decode_action_token(token, action):
    """Decode and validate an action token. Raises jwt.InvalidTokenError /
    jwt.ExpiredSignatureError on failure."""
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=['HS256'])
    if payload.get('action') != action:
        raise jwt.InvalidTokenError('Token is not valid for this action.')
    return payload


def assert_token_version(payload, user):
    """Reject JWTs issued before the last password change / session bump."""
    if int(payload.get('tv', 0) or 0) != token_version(user):
        raise jwt.InvalidTokenError('Token has been revoked.')
