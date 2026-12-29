import pytest
from rest_framework.test import APIClient

from apps.users.models import User
from apps.users.utils import generate_tokens

from .views import FOLDER_POLICY, MB

URL = '/api/v1/media/upload-url/'

# Folder keys the admin frontend sends (frontend/src/**, getUploadUrl calls).
FRONTEND_FOLDERS = {
    'image', 'audio', 'book_pdf', 'book_cover', 'book_audio',
    'thumbnail', 'category_icon', 'banner',
}


@pytest.fixture(autouse=True)
def s3_settings(settings):
    settings.AWS_ACCESS_KEY_ID = 'test-access'
    settings.AWS_SECRET_ACCESS_KEY = 'test-secret'
    settings.MINIO_PUBLIC_URL = 'http://localhost:9000'


@pytest.fixture
def admin_client():
    user = User(email='media-admin@example.com', username='mediaadmin', role='admin', is_verified=True)
    user.set_password('strongpass123')
    user.save()
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {generate_tokens(user)['access']}")
    yield client
    User.objects(email__endswith='@example.com').delete()


def _post(client, **body):
    return client.post(URL, body, format='json')


@pytest.mark.django_db
class TestUploadPolicy:

    def test_frontend_folders_are_all_known(self):
        assert FRONTEND_FOLDERS <= set(FOLDER_POLICY)

    def test_valid_book_pdf_gets_presigned_url(self, admin_client):
        r = _post(admin_client, filename='book.pdf', content_type='application/pdf', folder='book_pdf')
        assert r.status_code == 200
        assert r.data['key'].startswith('library/pdfs/') and r.data['key'].endswith('.pdf')
        assert r.data['upload_url'].startswith('http://localhost:9000/')

    def test_valid_cover_image(self, admin_client):
        r = _post(admin_client, filename='Cover.PNG', content_type='image/png', folder='book_cover')
        assert r.status_code == 200
        assert r.data['key'].startswith('library/covers/') and r.data['key'].endswith('.png')

    def test_pdf_content_type_rejected_for_image_folder(self, admin_client):
        r = _post(admin_client, filename='x.pdf', content_type='application/pdf', folder='image')
        assert r.status_code == 400

    def test_image_type_rejected_for_pdf_folder(self, admin_client):
        r = _post(admin_client, filename='x.png', content_type='image/png', folder='book_pdf')
        assert r.status_code == 400

    def test_matching_type_but_wrong_extension_rejected(self, admin_client):
        r = _post(admin_client, filename='payload.html', content_type='application/pdf', folder='book_pdf')
        assert r.status_code == 400

    def test_missing_extension_rejected(self, admin_client):
        r = _post(admin_client, filename='book', content_type='application/pdf', folder='book_pdf')
        assert r.status_code == 400

    def test_unknown_folder_rejected(self, admin_client):
        r = _post(admin_client, filename='x.png', content_type='image/png', folder='nope')
        assert r.status_code == 400

    def test_non_string_folder_rejected_not_500(self, admin_client):
        r = _post(admin_client, filename='x.png', content_type='image/png', folder=['image'])
        assert r.status_code == 400

    def test_default_folder_is_image(self, admin_client):
        r = _post(admin_client, filename='x.png', content_type='image/png')
        assert r.status_code == 200
        assert r.data['key'].startswith('lessons/images/')

    def test_declared_size_within_limit_accepted(self, admin_client):
        r = _post(admin_client, filename='x.pdf', content_type='application/pdf', folder='book_pdf', size=MB)
        assert r.status_code == 200

    def test_declared_size_over_limit_rejected(self, admin_client):
        limit = FOLDER_POLICY['book_cover']['max_bytes']
        r = _post(admin_client, filename='x.png', content_type='image/png', folder='book_cover', size=limit + 1)
        assert r.status_code == 413

    def test_declared_size_at_limit_accepted(self, admin_client):
        limit = FOLDER_POLICY['book_cover']['max_bytes']
        r = _post(admin_client, filename='x.png', content_type='image/png', folder='book_cover', size=limit)
        assert r.status_code == 200

    @pytest.mark.parametrize('bad', [0, -5, 'abc', True, 1.5, [1]])
    def test_invalid_declared_size_rejected(self, admin_client, bad):
        r = _post(admin_client, filename='x.png', content_type='image/png', folder='image', size=bad)
        assert r.status_code == 400

    def test_size_is_optional_so_current_frontend_keeps_working(self, admin_client):
        r = _post(admin_client, filename='x.mp3', content_type='audio/mpeg', folder='audio')
        assert r.status_code == 200

    def test_unauthenticated_rejected(self):
        r = APIClient().post(URL, {'filename': 'x.png', 'content_type': 'image/png'}, format='json')
        assert r.status_code in (401, 403)
