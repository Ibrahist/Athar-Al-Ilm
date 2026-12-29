import uuid
import os
import boto3
from botocore.client import Config
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from django.conf import settings

from apps.common.permissions import any_section_required

ALLOWED_TYPES = {
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/opus', 'audio/wav',
    'video/mp4', 'video/webm',
    'application/pdf',
}

IMAGE_TYPES = {'image/jpeg', 'image/png', 'image/webp', 'image/gif'}
IMAGE_EXTS = {'.jpg', '.jpeg', '.png', '.webp', '.gif'}
AUDIO_TYPES = {'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/opus', 'audio/wav'}
AUDIO_EXTS = {'.mp3', '.m4a', '.mp4', '.ogg', '.oga', '.opus', '.wav'}
VIDEO_TYPES = {'video/mp4', 'video/webm'}
VIDEO_EXTS = {'.mp4', '.webm'}
PDF_TYPES = {'application/pdf'}
PDF_EXTS = {'.pdf'}

MB = 1024 * 1024

# Per-folder policy. A content type and a file extension must each be in the
# folder's allowlist. `max_bytes` applies to the declared `size` (see below).
FOLDER_POLICY = {
    'image':         {'path': 'lessons/images',   'types': IMAGE_TYPES, 'exts': IMAGE_EXTS, 'max_bytes': 10 * MB},
    'audio':         {'path': 'lessons/audio',    'types': AUDIO_TYPES, 'exts': AUDIO_EXTS, 'max_bytes': 50 * MB},
    'video':         {'path': 'lessons/video',    'types': VIDEO_TYPES, 'exts': VIDEO_EXTS, 'max_bytes': 500 * MB},
    'avatar':        {'path': 'users/avatars',    'types': IMAGE_TYPES, 'exts': IMAGE_EXTS, 'max_bytes': 5 * MB},
    'thumbnail':     {'path': 'thumbnails',       'types': IMAGE_TYPES, 'exts': IMAGE_EXTS, 'max_bytes': 10 * MB},
    'book_pdf':      {'path': 'library/pdfs',     'types': PDF_TYPES,   'exts': PDF_EXTS,   'max_bytes': 200 * MB},
    'book_audio':    {'path': 'library/audio',    'types': AUDIO_TYPES, 'exts': AUDIO_EXTS, 'max_bytes': 500 * MB},
    'book_cover':    {'path': 'library/covers',   'types': IMAGE_TYPES, 'exts': IMAGE_EXTS, 'max_bytes': 10 * MB},
    'category_icon': {'path': 'categories/icons', 'types': IMAGE_TYPES, 'exts': IMAGE_EXTS, 'max_bytes': 2 * MB},
    'banner':        {'path': 'site/banners',     'types': IMAGE_TYPES, 'exts': IMAGE_EXTS, 'max_bytes': 10 * MB},
}


def _parse_declared_size(raw):
    """Return (size, error). `size` is optional; when present it must be a
    positive integer byte count."""
    if raw is None or raw == '':
        return None, None
    if isinstance(raw, str) and raw.strip().isdigit():
        size = int(raw)
    elif isinstance(raw, int) and not isinstance(raw, bool):
        size = raw
    else:
        return None, 'size must be a whole number of bytes.'
    if size <= 0:
        return None, 'size must be greater than zero.'
    return size, None


class GenerateUploadURLView(APIView):
    """Return a presigned PUT URL so the browser can upload directly to MinIO.

    The presigned PUT cannot enforce a byte limit on the upload itself, so the
    size cap applies to the optional `size` the client declares. Type and
    extension are enforced here before anything is signed.
    """
    permission_classes = [any_section_required(['curriculum', 'library', 'videos', 'announcements'])]

    def post(self, request):
        filename = (request.data.get('filename') or '').strip()
        content_type = (request.data.get('content_type') or '').strip()
        folder_key = request.data.get('folder', 'image')

        if not filename or not content_type:
            return Response(
                {'detail': 'filename and content_type are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if content_type not in ALLOWED_TYPES:
            return Response(
                {'detail': f'Content type "{content_type}" is not allowed.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not isinstance(folder_key, str) or folder_key not in FOLDER_POLICY:
            return Response({'detail': 'Unknown upload folder.'}, status=status.HTTP_400_BAD_REQUEST)
        policy = FOLDER_POLICY[folder_key]

        ext = os.path.splitext(filename)[1].lower()
        if content_type not in policy['types']:
            return Response(
                {'detail': f'Content type "{content_type}" is not allowed for this upload.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if ext not in policy['exts']:
            return Response(
                {'detail': f'File extension "{ext or "(none)"}" is not allowed for this upload.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        size, size_error = _parse_declared_size(request.data.get('size'))
        if size_error:
            return Response({'detail': size_error}, status=status.HTTP_400_BAD_REQUEST)
        if size is not None and size > policy['max_bytes']:
            return Response(
                {'detail': f'File is larger than the {policy["max_bytes"] // MB} MB limit for this upload.'},
                status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            )

        folder = policy['path']
        key = f"{folder}/{uuid.uuid4()}{ext}"

        public_base = getattr(settings, 'MINIO_PUBLIC_URL', settings.AWS_S3_ENDPOINT_URL).rstrip('/')
        s3 = boto3.client(
            's3',
            endpoint_url=public_base,
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
            config=Config(signature_version='s3v4'),
            verify=settings.AWS_S3_VERIFY,
        )

        presigned_url = s3.generate_presigned_url(
            'put_object',
            Params={
                'Bucket': settings.AWS_STORAGE_BUCKET_NAME,
                'Key': key,
                'ContentType': content_type,
            },
            ExpiresIn=300,
        )

        public_url = f"{public_base}/{settings.AWS_STORAGE_BUCKET_NAME}/{key}"

        return Response({
            'upload_url': presigned_url,
            'public_url': public_url,
            'key': key,
        })
