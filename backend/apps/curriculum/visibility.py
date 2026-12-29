def subject_is_visible_to(subject, user):
    """True if the subject is published and its track is visible to `user`.
    Missing or deleted references count as not visible."""
    try:
        if not subject.is_published:
            return False
        track = subject.track
        return bool(track) and track.is_visible_to(user)
    except Exception:
        return False


def lesson_is_visible_to(lesson, user):
    """True if the lesson is published and its subject/track are visible to `user`."""
    if lesson.status != 'published':
        return False
    try:
        subject = lesson.subject
    except Exception:
        return False
    return subject_is_visible_to(subject, user)
