import pytest
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.test import APIRequestFactory
from rest_framework.views import APIView

from .cache import bump_content_generation, cache_anonymous_get


class _ProbeView(APIView):
    """Minimal endpoint so the decorator can be exercised without Mongo."""
    authentication_classes = []
    permission_classes = [AllowAny]
    calls = 0
    status_to_return = 200

    @cache_anonymous_get(timeout=60)
    def get(self, request):
        _ProbeView.calls += 1
        return Response({'call': _ProbeView.calls}, status=_ProbeView.status_to_return)


@pytest.fixture
def probe():
    _ProbeView.calls = 0
    _ProbeView.status_to_return = 200
    factory = APIRequestFactory()
    view = _ProbeView.as_view()

    def hit(**extra):
        return view(factory.get('/probe/', **extra))

    return hit


class TestCacheAnonymousGet:

    def test_second_anonymous_get_is_served_from_cache(self, probe):
        first = probe()
        second = probe()
        assert first['X-Cache'] == 'MISS'
        assert second['X-Cache'] == 'HIT'
        assert second.data == first.data
        assert _ProbeView.calls == 1  # view body ran only once

    def test_authorization_header_bypasses_cache_both_ways(self, probe):
        probe()  # prime the anonymous cache
        authed = probe(HTTP_AUTHORIZATION='Bearer whatever')
        # Bypassed: the view ran again and no cache header was attached.
        assert _ProbeView.calls == 2
        assert not authed.has_header('X-Cache')
        # And the authenticated response was not written into the anon cache.
        assert probe()['X-Cache'] == 'HIT'
        assert probe().data == {'call': 1}

    def test_bump_content_generation_invalidates(self, probe):
        probe()
        assert probe()['X-Cache'] == 'HIT'
        bump_content_generation()
        refreshed = probe()
        assert refreshed['X-Cache'] == 'MISS'
        assert refreshed.data == {'call': 2}

    def test_non_200_responses_are_not_cached(self, probe):
        _ProbeView.status_to_return = 404
        assert probe()['X-Cache'] == 'MISS'
        assert probe()['X-Cache'] == 'MISS'
        assert _ProbeView.calls == 2


@pytest.mark.django_db
class TestSitemapCache:

    def test_sitemap_served_from_cache_on_second_hit(self, client):
        first = client.get('/sitemap.xml')
        second = client.get('/sitemap.xml')
        assert first.status_code == 200
        assert first['X-Cache'] == 'MISS'
        assert second['X-Cache'] == 'HIT'
        assert second.content == first.content

    def test_content_change_refreshes_sitemap(self, client):
        client.get('/sitemap.xml')
        bump_content_generation()
        assert client.get('/sitemap.xml')['X-Cache'] == 'MISS'

    def test_sitemap_lists_public_sections(self, client):
        body = client.get('/sitemap.xml').content.decode()
        for path in ('/learn', '/quran', '/quran/dua', '/hadith', '/library', '/contributors'):
            assert f'{path}</loc>' in body
        # Videos are auth-gated and disallowed in robots.txt.
        assert '/videos' not in body


class TestDispatchFrontendRebuild:

    TOKEN = 'ghp_test_secret_token_value'

    @pytest.fixture
    def dispatch(self, settings, monkeypatch):
        import requests
        from . import tasks
        settings.GITHUB_DEPLOY_TOKEN = self.TOKEN
        settings.GITHUB_REPO = 'owner/repo'
        calls = []

        def fake_post(url, **kwargs):
            calls.append(url)
            return self._responses.pop(0) if self._responses else _Resp(500)

        monkeypatch.setattr(tasks.requests, 'post', fake_post)
        self.calls = calls
        self._responses = []
        return tasks.dispatch_frontend_rebuild

    def test_success_dispatches_once(self, dispatch):
        self._responses = [_Resp(204)]
        dispatch.apply()
        assert len(self.calls) == 1

    def test_no_token_skips_request(self, dispatch, settings):
        settings.GITHUB_DEPLOY_TOKEN = ''
        dispatch.apply()
        assert self.calls == []

    def test_client_error_is_logged_and_not_retried(self, dispatch, caplog):
        self._responses = [_Resp(422)]
        with caplog.at_level('ERROR', logger='apps.common.tasks'):
            dispatch.apply()
        assert len(self.calls) == 1
        assert 'HTTP 422' in caplog.text
        assert self.TOKEN not in caplog.text

    def test_server_errors_retry_then_give_up(self, dispatch, caplog):
        self._responses = [_Resp(503)] * 10
        with caplog.at_level('ERROR', logger='apps.common.tasks'):
            dispatch.apply()
        assert len(self.calls) == 4  # first attempt + 3 bounded retries
        assert 'gave up' in caplog.text
        assert self.TOKEN not in caplog.text

    def test_transient_error_then_success(self, dispatch):
        self._responses = [_Resp(429), _Resp(204)]
        dispatch.apply()
        assert len(self.calls) == 2

    def test_network_error_is_retried_without_leaking_token(self, dispatch, caplog, monkeypatch):
        import requests
        from . import tasks

        def boom(url, **kwargs):
            raise requests.ConnectionError(f'cannot reach {url}')

        monkeypatch.setattr(tasks.requests, 'post', boom)
        with caplog.at_level('WARNING', logger='apps.common.tasks'):
            dispatch.apply()
        assert 'ConnectionError' in caplog.text
        assert self.TOKEN not in caplog.text


class _Resp:
    def __init__(self, status_code):
        self.status_code = status_code
