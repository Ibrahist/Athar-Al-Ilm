import os

import pytest
from decouple import config as env_config
from django.core.cache import cache

from config.settings.db_guard import OVERRIDE_ENV, guard_problem


def pytest_configure(config):
    """Abort before collection if the configured Mongo database is not a test
    database. The name is resolved the same way config/settings/base.py does."""
    problem = guard_problem(
        env_config('MONGO_DB_NAME', default='tadabbur'),
        os.environ.get(OVERRIDE_ENV, env_config(OVERRIDE_ENV, default='')),
    )
    if problem:
        pytest.exit(problem, returncode=3)


@pytest.fixture(autouse=True)
def _clear_cache():
    """The cache now holds cross-request state — throttle counters
    (apps/users/views.py) and anonymous response caches (apps/common/cache.py).
    Clear it before every test so one test's requests can't throttle or serve
    stale cached responses to another."""
    cache.clear()
    yield
