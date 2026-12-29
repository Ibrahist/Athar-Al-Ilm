import pytest

from .db_guard import guard_problem, is_test_database_name


@pytest.mark.parametrize('name', [
    'tadabbur_ci',
    'athar_w_security',
    'athar_test',
    'tadabbur_test',
    'test_tadabbur',
    'tadabbur-ci',
    'ci',
    'my-test-db',
])
def test_test_names_pass(name):
    assert is_test_database_name(name)


@pytest.mark.parametrize('name', [
    'tadabbur',
    'athar',
    'latest',
    'contest_data',
    'tadabbur_prod',
    'officer',
    '',
    None,
])
def test_non_test_names_refused(name):
    assert not is_test_database_name(name)


def test_ci_database_is_allowed_without_override():
    assert guard_problem('tadabbur_ci', '') is None


def test_default_database_is_refused_without_override():
    problem = guard_problem('tadabbur', '')
    assert problem is not None
    assert 'tadabbur' in problem


@pytest.mark.parametrize('override', ['1', 'true', 'YES'])
def test_explicit_override_allows_any_database(override):
    assert guard_problem('tadabbur', override) is None


@pytest.mark.parametrize('override', ['', '0', 'false', 'no'])
def test_non_truthy_override_does_not_bypass(override):
    assert guard_problem('tadabbur', override) is not None
