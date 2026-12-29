"""Refuse to run production with a SECRET_KEY that is a known placeholder.

Kept free of side effects (no DB, no mkdir) so tests can import it directly.

The Docker build runs `manage.py collectstatic` against production settings
with a build-time placeholder key. That one command is allowed; every other
production entry point (gunicorn, runserver, check, migrate, ...) is refused.
"""
from django.core.exceptions import ImproperlyConfigured

KNOWN_UNSAFE_SECRET_KEYS = frozenset({
    # config/settings/base.py fallback when SECRET_KEY is unset.
    'dev-secret-key-change-in-production',
    # Dockerfile ARG default, used only for the collectstatic build step.
    'build-time-placeholder-not-a-real-secret',
    # .env.example value copied into .env by people who never edited it.
    'change-this-to-a-long-random-string-at-least-50-chars',
})

BUILD_ONLY_COMMANDS = frozenset({'collectstatic'})


def is_build_only_invocation(argv):
    """True only for `manage.py collectstatic ...`."""
    return len(argv) > 1 and argv[0].endswith('manage.py') and argv[1] in BUILD_ONLY_COMMANDS


def assert_secret_key_usable(secret_key, argv):
    if not secret_key:
        raise ImproperlyConfigured('SECRET_KEY must be set in production.')
    if secret_key in KNOWN_UNSAFE_SECRET_KEYS and not is_build_only_invocation(argv):
        raise ImproperlyConfigured(
            "SECRET_KEY is a placeholder or example value and cannot be used in production. "
            "Generate one with: python -c \"import secrets; print(secrets.token_hex(50))\""
        )
