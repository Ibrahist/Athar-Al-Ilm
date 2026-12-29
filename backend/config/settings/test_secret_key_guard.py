import pytest
from django.core.exceptions import ImproperlyConfigured

from .secret_key_guard import (
    KNOWN_UNSAFE_SECRET_KEYS,
    assert_secret_key_usable,
    is_build_only_invocation,
)

BUILD_PLACEHOLDER = 'build-time-placeholder-not-a-real-secret'
ENV_EXAMPLE = 'change-this-to-a-long-random-string-at-least-50-chars'
DEV_DEFAULT = 'dev-secret-key-change-in-production'
REAL_KEY = 'a' * 40 + '9f3c1e0b7d'

SERVER_ARGV = ['manage.py', 'runserver']
GUNICORN_ARGV = ['/usr/local/bin/gunicorn', 'config.wsgi:application']
COLLECTSTATIC_ARGV = ['manage.py', 'collectstatic', '--noinput', '--settings=config.settings.production']


def test_known_values_are_listed():
    assert {BUILD_PLACEHOLDER, ENV_EXAMPLE, DEV_DEFAULT} <= KNOWN_UNSAFE_SECRET_KEYS


@pytest.mark.parametrize('key', [BUILD_PLACEHOLDER, ENV_EXAMPLE, DEV_DEFAULT])
@pytest.mark.parametrize('argv', [SERVER_ARGV, GUNICORN_ARGV, ['manage.py', 'migrate'], ['manage.py', 'check']])
def test_runtime_refuses_placeholder_keys(key, argv):
    with pytest.raises(ImproperlyConfigured):
        assert_secret_key_usable(key, argv)


@pytest.mark.parametrize('key', [BUILD_PLACEHOLDER, ENV_EXAMPLE, DEV_DEFAULT])
def test_collectstatic_allowed_with_placeholder_keys(key):
    assert_secret_key_usable(key, COLLECTSTATIC_ARGV)


def test_collectstatic_exemption_does_not_cover_example_key_for_server():
    with pytest.raises(ImproperlyConfigured):
        assert_secret_key_usable(ENV_EXAMPLE, SERVER_ARGV)


def test_real_key_accepted_for_runtime_and_build():
    assert_secret_key_usable(REAL_KEY, SERVER_ARGV)
    assert_secret_key_usable(REAL_KEY, GUNICORN_ARGV)
    assert_secret_key_usable(REAL_KEY, COLLECTSTATIC_ARGV)


def test_empty_key_refused():
    with pytest.raises(ImproperlyConfigured):
        assert_secret_key_usable('', SERVER_ARGV)


def test_collectstatic_exemption_needs_manage_py_entrypoint():
    assert is_build_only_invocation(COLLECTSTATIC_ARGV)
    assert not is_build_only_invocation(['gunicorn', 'collectstatic'])
    assert not is_build_only_invocation(['manage.py'])
    assert not is_build_only_invocation(['manage.py', 'runserver', 'collectstatic'])
