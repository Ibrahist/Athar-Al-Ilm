"""Decide whether the test run may use the configured Mongo database.

The test suite writes real documents, so it must never run against the
development or production database. Used by backend/conftest.py.
"""
import re

OVERRIDE_ENV = 'ATHAR_TEST_ALLOW_ANY_DB'

_TEST_TOKEN = re.compile(r'(^|[_-])(test|ci)([_-]|$)', re.IGNORECASE)
_TEST_PREFIX = 'athar_'


def is_test_database_name(name):
    """`tadabbur_ci`, `*_test`, `test_*` and anything starting `athar_` pass."""
    if not name:
        return False
    return bool(_TEST_TOKEN.search(name)) or name.startswith(_TEST_PREFIX)


def guard_problem(db_name, override_value):
    """Return an abort message when the run must stop, or None when allowed."""
    if is_test_database_name(db_name):
        return None
    if str(override_value or '').strip().lower() in ('1', 'true', 'yes'):
        return None
    return (
        f'Refusing to run tests against Mongo database {db_name!r}: it does not look like a '
        f'test database (name must contain a "test" or "ci" token, or start with "athar_"). '
        f'Point MONGO_DB_NAME at a test database, or set {OVERRIDE_ENV}=1 to override.'
    )
