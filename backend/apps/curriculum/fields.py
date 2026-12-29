"""Request-field parsing shared by the curriculum and lesson admin APIs.

Each helper returns None (never raises) for input it cannot accept, so views
can answer 400 instead of failing with a 500.
"""
import re

SLUG_RE = re.compile(r'^[a-z0-9]+(?:[-.][a-z0-9]+)*$')
AUDIENCES = ('all', 'selected')


def _slugify(text):
    return re.sub(r'[^a-z0-9]+', '-', text.lower()).strip('-')


def _is_valid_slug(slug):
    return len(slug) <= 200 and bool(SLUG_RE.match(slug))


def _new_slug(raw, title):
    """Explicit slug (validated), or one derived from the title. None when invalid."""
    if raw in (None, ''):
        raw = _slugify(title)
    if not isinstance(raw, str):
        return None
    slug = raw.strip()
    return slug if _is_valid_slug(slug) else None


def _required_text(value):
    """Stripped non-blank string, or None."""
    if not isinstance(value, str) or not value.strip():
        return None
    return value.strip()


def _whole_number(value):
    """int for an int or integer string (bools and floats rejected), else None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        try:
            return int(value.strip())
        except ValueError:
            return None
    return None


def _audience(value):
    """Stripped audience (blank means 'all'), or None when not an allowed value."""
    if value in (None, ''):
        return 'all'
    if isinstance(value, str) and value.strip() in AUDIENCES:
        return value.strip()
    return None
