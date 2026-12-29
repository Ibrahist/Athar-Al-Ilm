"""Carry stored progress keys over when a track, subject or lesson slug is renamed.

Progress and engagement documents store slugs as denormalized strings, not
references, so a rename must rewrite them or learners lose enrollment, reading
language, completion and badge state for that content. Callers invoke these
after the renamed document has been saved.

WorkflowSend rows are an audit trail of what was sent and are left as written.
"""
from datetime import datetime


def _newest(doc):
    return doc.updated_at or datetime.min


def migrate_track_slug(old, new):
    if not old or not new or old == new:
        return
    from apps.automations.models import EmailWorkflow
    from apps.badges.models import Badge
    from apps.feedback.models import TrackFeedback
    from apps.lessons.models import LessonView
    from apps.progress.models import LessonProgress, UserProgress

    for up in UserProgress.objects(enrolled_tracks=old):
        enrolled = [new if slug == old else slug for slug in up.enrolled_tracks]
        UserProgress.objects(id=up.id).update_one(set__enrolled_tracks=list(dict.fromkeys(enrolled)))

    for up in UserProgress.objects.only('id', 'track_languages'):
        languages = dict(up.track_languages or {})
        if old in languages:
            languages[new] = languages.pop(old)
            UserProgress.objects(id=up.id).update_one(set__track_languages=languages)

    LessonProgress.objects(track_slug=old).update(set__track_slug=new)
    LessonView.objects(track_slug=old).update(set__track_slug=new)
    Badge.objects(criteria_type='track_complete', criteria_value=old).update(set__criteria_value=new)
    EmailWorkflow.objects(track_slug=old).update(set__track_slug=new)

    for feedback in TrackFeedback.objects(track_slug=old):
        clash = TrackFeedback.objects(user=feedback.user, track_slug=new).first()
        if clash is not None:
            if _newest(feedback) <= _newest(clash):
                feedback.delete()
                continue
            clash.delete()
        TrackFeedback.objects(id=feedback.id).update_one(set__track_slug=new)


def migrate_subject_slug(old, new):
    if not old or not new or old == new:
        return
    from apps.progress.models import LessonProgress

    LessonProgress.objects(subject_slug=old).update(set__subject_slug=new)


def migrate_lesson_slug(old, new):
    if not old or not new or old == new:
        return
    from apps.lessons.models import LessonView
    from apps.progress.models import LessonProgress, QuizAttempt

    LessonProgress.objects(lesson_slug=old).update(set__lesson_slug=new)
    QuizAttempt.objects(lesson_slug=old).update(set__lesson_slug=new)

    for view in LessonView.objects(lesson_slug=old):
        clash = LessonView.objects(user=view.user, lesson_slug=new, view_date=view.view_date).first()
        if clash is not None:
            view.delete()
        else:
            LessonView.objects(id=view.id).update_one(set__lesson_slug=new)
