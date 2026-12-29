import json

import pytest
from rest_framework.test import APIClient

from apps.common.cache import content_generation
from apps.lessons.models import Lesson, ContentBlock
from apps.translations import services
from apps.translations.models import TranslationSettings, Language
from apps.users.models import User
from apps.users.utils import generate_tokens


ARABIC_VERSE = 'ثُمَّ إِنَّ عَلَيْنَا بَيَانَهُ'
HADITH_TEXT = 'إنما الأعمال بالنيات'


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture
def admin_user():
    User.objects(email='tradmin@example.com').delete()
    u = User(email='tradmin@example.com', username='tradmin', is_verified=True, role='admin')
    u.set_password('strongpass123')
    u.save()
    yield u
    u.delete()


@pytest.fixture
def settings_reset():
    s = TranslationSettings.get_solo()
    s.languages = []
    s.gemini_api_key = ''
    s.save()
    yield s
    s.languages = []
    s.gemini_api_key = ''
    s.save()


def _auth(client, user):
    tokens = generate_tokens(user)
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")


@pytest.mark.django_db
class TestSettingsSaveInvalidatesPublicCache:

    def test_public_language_list_refreshes_after_save(self, client, admin_user, settings_reset):
        r = client.get('/api/v1/translations/languages/')
        assert r.status_code == 200
        assert r.data == []

        generation = content_generation()
        _auth(client, admin_user)
        r = client.patch(
            '/api/v1/translations/settings/',
            {'languages': [{'code': 'hinglish', 'name': 'Hinglish'}]},
            format='json',
        )
        assert r.status_code == 200
        assert content_generation() != generation

        client.credentials()
        r = client.get('/api/v1/translations/languages/')
        assert [l['code'] for l in r.data] == ['hinglish']


@pytest.mark.django_db
class TestReligiousSourceBlocksStayOriginal:

    def _lesson(self):
        return Lesson(
            title='Lesson',
            summary='Summary',
            content_blocks=[
                ContentBlock(type='text', order=0, body={'text': 'Plain prose'}),
                ContentBlock(type='verse', order=1, body={
                    'surah': 75, 'ayah': 19, 'arabic': ARABIC_VERSE,
                    'translation': 'Then upon Us is its clarification.',
                }),
                ContentBlock(type='hadith', order=2, body={
                    'text': HADITH_TEXT, 'source': 'Bukhari', 'narrator': 'Umar ibn al-Khattab',
                }),
            ],
        )

    def test_verse_and_hadith_are_not_extracted(self):
        segments = services.extract_segments(self._lesson())
        assert segments == {'title': 'Lesson', 'summary': 'Summary', 'b0.text': 'Plain prose'}

    def test_ai_request_never_contains_verse_or_hadith_text(self, monkeypatch):
        sent = {}

        class FakeModels:
            def generate_content(self, model, contents, config):
                sent['contents'] = contents
                payload = json.loads(contents[contents.index('{'):])
                return type('Response', (), {'text': json.dumps({k: f'T:{v}' for k, v in payload.items()})})()

        class FakeClient:
            models = FakeModels()

        monkeypatch.setattr(services, '_get_client', lambda api_key: FakeClient())
        monkeypatch.setattr(services, '_build_config', lambda system_instruction: None)

        lesson = self._lesson()
        settings_doc = TranslationSettings(gemini_api_key='test-key')
        result = services.translate_lesson(lesson, Language(code='hinglish', name='Hinglish'), settings_doc)

        for forbidden in (ARABIC_VERSE, 'Then upon Us', HADITH_TEXT, 'Bukhari', 'Umar ibn al-Khattab'):
            assert forbidden not in sent['contents']

        blocks = result['content_blocks']
        assert blocks[0]['body'] == {'text': 'T:Plain prose'}
        assert blocks[1]['body'] == self._lesson().content_blocks[1].body
        assert blocks[2]['body'] == self._lesson().content_blocks[2].body
