import pytest
from rest_framework.test import APIClient

from apps.users.models import User
from apps.users.utils import generate_tokens

from .models import Book, Volume
from .validation import asset_ref_error

LIST_URL = '/api/v1/library/admin/books/'
ISLAMHOUSE_PDF = 'https://d1.islamhouse.com/data/en/ih_books/single/risala_en_hisnulmuslim.pdf'
ISLAMHOUSE_COVER = 'https://d1.islamhouse.com/data/en/ih_books/single/covers/risala.png'


@pytest.fixture
def admin_client():
    user = User(email='library-admin@example.com', username='libraryadmin', role='admin', is_verified=True)
    user.set_password('strongpass123')
    user.save()
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {generate_tokens(user)['access']}")
    yield client
    User.objects(email__endswith='@example.com').delete()
    Book.objects(slug__startswith='w1-test-').delete()


def _create(client, slug_title, **extra):
    return client.post(LIST_URL, {'title': f'w1-test-{slug_title}', **extra}, format='json')


def _seed_book(slug, **fields):
    book = Book(title=slug, slug=slug, **fields)
    book.save()
    return book


@pytest.mark.django_db
class TestAssetReferenceRules:

    @pytest.mark.parametrize('value', [
        '', 'library/pdfs/abc.pdf', 'lessons/images/x.png',
        ISLAMHOUSE_PDF, ISLAMHOUSE_COVER,
        'https://atharulilm.or.tz/media/x.pdf',
        'https://atharulilm.or.tz/x.pdf',
        'http://localhost:9000/tadabbur-media/library/pdfs/a.pdf',
    ])
    def test_accepted(self, value, settings):
        settings.MINIO_PUBLIC_URL = 'http://localhost:9000'
        assert asset_ref_error(value) is None

    @pytest.mark.parametrize('value', [
        'https://evil.example.net/x.pdf',
        'https://d1.islamhouse.com.evil.example.net/x.pdf',
        'https://evil.example.net/?https://d1.islamhouse.com/x.pdf',
        'https://d1.islamhouse.com@evil.example.net/x.pdf',
        'https://user:pw@d1.islamhouse.com/x.pdf',
        'javascript:alert(1)',
        'data:application/pdf;base64,AAAA',
        'ftp://d1.islamhouse.com/x.pdf',
        '//evil.example.net/x.pdf',
        'http://[not-a-host/x.pdf',
        'https://',
    ])
    def test_refused(self, value, settings):
        settings.MINIO_PUBLIC_URL = 'http://localhost:9000'
        assert asset_ref_error(value) is not None

    def test_non_string_refused(self):
        assert asset_ref_error(['x.pdf']) is not None

    def test_unchanged_value_not_rejected(self):
        legacy = 'https://old-host.example.net/legacy.pdf'
        assert asset_ref_error(legacy, previous=legacy) is None
        assert asset_ref_error(legacy) is not None


@pytest.mark.django_db
class TestCreateAssetRules:

    def test_create_with_islamhouse_urls(self, admin_client):
        r = _create(admin_client, 'ih', cover_key=ISLAMHOUSE_COVER, pdf_key=ISLAMHOUSE_PDF)
        assert r.status_code == 201

    def test_create_with_relative_keys(self, admin_client):
        r = _create(admin_client, 'rel', cover_key='library/covers/a.png', pdf_key='library/pdfs/a.pdf')
        assert r.status_code == 201

    def test_create_refuses_foreign_host(self, admin_client):
        r = _create(admin_client, 'bad', pdf_key='https://evil.example.net/x.pdf')
        assert r.status_code == 400
        assert 'pdf_key' in r.data
        assert Book.objects(slug='w1-test-bad').count() == 0

    def test_create_refuses_foreign_volume(self, admin_client):
        volumes = [{'number': 1, 'pdf_key': 'https://evil.example.net/v1.pdf'}]
        r = _create(admin_client, 'vol', volumes=volumes)
        assert r.status_code == 400
        assert 'volumes' in r.data

    def test_create_accepts_islamhouse_volume(self, admin_client):
        volumes = [{'number': 1, 'pdf_key': ISLAMHOUSE_PDF}]
        r = _create(admin_client, 'vol-ok', volumes=volumes)
        assert r.status_code == 201

    def test_create_refuses_list_pdf_key_without_500(self, admin_client):
        r = _create(admin_client, 'listkey', pdf_key=['x'])
        assert r.status_code == 400


@pytest.mark.django_db
class TestPatchAssetRules:

    def _detail(self, slug):
        return f'/api/v1/library/admin/books/{slug}/'

    def test_unrelated_edit_keeps_legacy_url(self, admin_client):
        _seed_book('w1-test-legacy', cover_key='https://old-host.example.net/c.png')
        r = admin_client.patch(self._detail('w1-test-legacy'), {'title': 'New title'}, format='json')
        assert r.status_code == 200

    def test_resending_same_legacy_url_is_accepted(self, admin_client):
        legacy = 'https://old-host.example.net/c.png'
        _seed_book('w1-test-same', cover_key=legacy)
        r = admin_client.patch(self._detail('w1-test-same'), {'cover_key': legacy}, format='json')
        assert r.status_code == 200

    def test_changing_to_foreign_url_refused(self, admin_client):
        _seed_book('w1-test-change', cover_key='library/covers/a.png')
        r = admin_client.patch(self._detail('w1-test-change'),
                               {'cover_key': 'https://evil.example.net/c.png'}, format='json')
        assert r.status_code == 400
        assert Book.objects(slug='w1-test-change').first().cover_key == 'library/covers/a.png'

    def test_changing_to_islamhouse_url_accepted(self, admin_client):
        _seed_book('w1-test-ih', pdf_key='library/pdfs/a.pdf')
        r = admin_client.patch(self._detail('w1-test-ih'), {'pdf_key': ISLAMHOUSE_PDF}, format='json')
        assert r.status_code == 200

    def test_existing_volume_url_kept_on_volume_rewrite(self, admin_client):
        legacy = 'https://old-host.example.net/v1.pdf'
        _seed_book('w1-test-vols', volumes=[Volume(number=1, pdf_key=legacy)])
        volumes = [{'number': 1, 'pdf_key': legacy}, {'number': 2, 'pdf_key': 'library/pdfs/v2.pdf'}]
        r = admin_client.patch(self._detail('w1-test-vols'), {'volumes': volumes}, format='json')
        assert r.status_code == 200

    def test_new_foreign_volume_refused(self, admin_client):
        _seed_book('w1-test-vols2', volumes=[Volume(number=1, pdf_key='library/pdfs/v1.pdf')])
        volumes = [{'number': 1, 'pdf_key': 'library/pdfs/v1.pdf'}, {'number': 2, 'pdf_key': 'https://evil.example.net/v2.pdf'}]
        r = admin_client.patch(self._detail('w1-test-vols2'), {'volumes': volumes}, format='json')
        assert r.status_code == 400


@pytest.mark.django_db
class TestBookIsPublishedStrictBool:

    def _detail(self, slug):
        return f'/api/v1/library/admin/books/{slug}/'

    @pytest.mark.parametrize('bad', ['false-ish', 'yes', 0, 1, None, [], 'no'])
    def test_create_rejects_non_boolean(self, admin_client, bad):
        r = _create(admin_client, f'pub-{abs(hash(str(bad)))}', is_published=bad)
        assert r.status_code == 400
        assert 'is_published' in r.data

    def test_create_string_false_is_false_not_truthy(self, admin_client):
        r = _create(admin_client, 'pub-false', is_published='false')
        assert r.status_code == 201
        assert Book.objects(slug='w1-test-pub-false').first().is_published is False

    def test_create_true(self, admin_client):
        r = _create(admin_client, 'pub-true', is_published=True)
        assert r.status_code == 201
        assert Book.objects(slug='w1-test-pub-true').first().is_published is True

    def test_patch_string_false_unpublishes(self, admin_client):
        _seed_book('w1-test-unpub', is_published=True)
        r = admin_client.patch(self._detail('w1-test-unpub'), {'is_published': 'false'}, format='json')
        assert r.status_code == 200
        assert Book.objects(slug='w1-test-unpub').first().is_published is False

    def test_patch_rejects_garbage_and_leaves_book_alone(self, admin_client):
        _seed_book('w1-test-keep', is_published=True)
        r = admin_client.patch(self._detail('w1-test-keep'), {'is_published': 'nope', 'title': 'changed'}, format='json')
        assert r.status_code == 400
        book = Book.objects(slug='w1-test-keep').first()
        assert book.is_published is True
        assert book.title == 'w1-test-keep'
