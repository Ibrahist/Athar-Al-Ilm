import threading
import time

import pytest
from rest_framework.test import APIRequestFactory

from .models import EventRegistration
from .views import RegisterView

EMAIL = 'race-test@example.com'


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    _rows().delete_many({'email': EMAIL})
    monkeypatch.setattr(RegisterView, 'throttle_classes', [])
    yield
    _rows().delete_many({'email': EMAIL})


def _rows():
    return EventRegistration._get_collection()


def _post(email=EMAIL):
    request = APIRequestFactory().post(
        '/api/v1/events/register/',
        {'full_name': 'Race Test', 'email': email},
        format='json',
    )
    return RegisterView.as_view()(request)


class TestRegisterIdempotency:

    def test_first_signup_creates_one_row(self):
        response = _post()
        assert response.status_code == 201
        assert _rows().count_documents({'email': EMAIL}) == 1

    def test_repeat_signup_is_friendly_noop(self):
        _post()
        response = _post()
        assert response.status_code == 200
        assert response.data['already_registered'] is True
        assert _rows().count_documents({'email': EMAIL}) == 1

    def test_concurrent_signups_create_exactly_one_row(self, monkeypatch):
        class _SlowMiss:
            def first(self):
                # Widen the find-then-insert window so every request passes the pre-check.
                time.sleep(0.2)
                return None
        monkeypatch.setattr(EventRegistration, 'objects', lambda *a, **k: _SlowMiss())
        barrier = threading.Barrier(8)
        statuses = []
        lock = threading.Lock()

        def worker():
            barrier.wait()
            code = _post().status_code
            with lock:
                statuses.append(code)

        threads = [threading.Thread(target=worker) for _ in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        assert _rows().count_documents({'email': EMAIL}) == 1
        assert sorted(statuses) == [200] * 7 + [201]

    def test_lost_precheck_race_returns_already_registered(self, monkeypatch):
        _post()
        # Simulate the pre-check missing a row that a concurrent request just inserted;
        # the deterministic _id insert must then be the thing that rejects the duplicate.
        class _Miss:
            def first(self):
                return None
        monkeypatch.setattr(EventRegistration, 'objects', lambda *a, **k: _Miss())
        response = _post()
        assert response.status_code == 200
        assert response.data['already_registered'] is True
        assert _rows().count_documents({'email': EMAIL}) == 1

    def test_legacy_duplicate_rows_do_not_break_signup(self):
        # Pre-existing rows with random ObjectIds (created before this fix).
        EventRegistration(full_name='A', email=EMAIL, event='launch').save()
        EventRegistration(full_name='A', email=EMAIL, event='launch').save()
        response = _post()
        assert response.status_code == 200
        assert _rows().count_documents({'email': EMAIL}) == 2
