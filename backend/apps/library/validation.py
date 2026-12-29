"""Guards for library asset references (cover_key / pdf_key / audio_key and
volume pdf_key).

A value is either a relative MinIO object key (always accepted) or an absolute
http(s) URL. Absolute URLs must point at a host the product already uses:
the IslamHouse CDN that the seeds reference, the public site, and the
configured MinIO endpoint. Anything else (other hosts, javascript:, data:,
protocol-relative //host) is refused.
"""
import re
from urllib.parse import urlsplit

from django.conf import settings

ISLAMHOUSE_CDN_HOSTS = {'d1.islamhouse.com'}

_SCHEME_PREFIX = re.compile(r'^[a-zA-Z][a-zA-Z0-9+.\-]*:')
_URL_MESSAGE = 'Must be a storage key or an http(s) link to an allowed host.'


def allowed_asset_hosts():
    hosts = set(ISLAMHOUSE_CDN_HOSTS)
    for setting_name in ('SITE_URL', 'MINIO_PUBLIC_URL', 'AWS_S3_ENDPOINT_URL'):
        raw = getattr(settings, setting_name, '') or ''
        host = urlsplit(raw).hostname
        if host:
            hosts.add(host.lower())
    return hosts


def asset_ref_error(value, previous=None):
    """Return an error message, or None when the value is acceptable.

    `previous` is the value already stored. Leaving an existing reference
    unchanged is never rejected, even if it points at a host no longer allowed.
    """
    if not isinstance(value, str):
        return 'Must be a string.'
    if not value or value == previous:
        return None
    if not (value.startswith('//') or _SCHEME_PREFIX.match(value)):
        return None

    try:
        parts = urlsplit(value)
        hostname = parts.hostname
    except ValueError:
        return _URL_MESSAGE
    if parts.scheme not in ('http', 'https') or not hostname:
        return _URL_MESSAGE
    if parts.username is not None or parts.password is not None:
        return _URL_MESSAGE
    if hostname.lower() not in allowed_asset_hosts():
        return _URL_MESSAGE
    return None
