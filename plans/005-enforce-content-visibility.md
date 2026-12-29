# Plan 005: Enforce subject and track visibility on every learner-facing lesson and progress endpoint

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, report back with the list of changed
> files and the test output. Do NOT edit `plans/README.md` (it does not exist
> yet; the index is maintained by the advisor).
>
> **Drift check (run first)**: from the repo root run
> `git diff --stat 14050e16..HEAD -- backend/apps/lessons/views.py backend/apps/progress/views.py backend/apps/curriculum backend/apps/common/cache.py backend/config/rebuild.py`
> If any of these files changed since this plan was written, compare the
> "Current state" excerpts below against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.
>
> **Database warning**: the pytest suite in `backend/` writes to and DELETES
> documents in whatever MongoDB the settings point at (`backend/config/settings/base.py`
> lines 87–94: `MONGO_HOST`, `MONGO_PORT`, `MONGO_DB_NAME` default `tadabbur`).
> Run tests ONLY against a disposable local MongoDB with a throwaway database
> name (for example `MONGO_DB_NAME=athar_plan005_test`). Before running any
> test, print the env you are about to use (`echo "$MONGO_HOST $MONGO_DB_NAME"`).
> If `MONGO_HOST` is unset, empty, a remote host, the Contabo host, or the
> database name is `tadabbur` or anything that looks like production, STOP.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `14050e16`, 2026-12-29

## Why this matters

The learner-facing "is this content live for me?" rule is enforced on some
endpoints and missing on others. `LessonDetailView` never checks whether the
lesson's **subject** is published, and it swallows errors around the track
visibility check, so a draft subject's lessons (and a beta track's lessons, when
the track reference is missing) can be read. The progress endpoints (mark
complete, quiz answer, track progress, bulk track progress) let a logged-in
learner write progress against draft lessons and read breakdowns of beta-only
tracks they are not allowed to see. After this plan, every learner-facing
lesson/track/subject read or write goes through one shared visibility helper,
so drafts and non-allowed beta tracks return 404 consistently.

## Current state

Files and roles:

- `backend/apps/curriculum/models.py` — `Track` (`is_published`, `audience`
  in {`all`,`selected`}, `allowed_user_ids`, method `is_visible_to(user)`) and
  `Subject` (`track` ReferenceField, `is_published`). Both inherit
  `RebuildOnChange` so `save()` bumps the anonymous-cache generation.
- `backend/apps/lessons/models.py` — `Lesson` (`subject` ReferenceField,
  `status` in {`draft`,`published`}, `content_blocks`).
- `backend/apps/lessons/views.py` — `LessonDetailView` (public, cached).
- `backend/apps/progress/views.py` — `MarkCompleteView`, `UserProgressView`,
  `TrackProgressView`, `TracksProgressView`, `SaveQuizAnswerView` (all
  `IsAuthenticated`).
- `backend/apps/progress/completion.py` — `track_completion()` / `track_is_complete()`
  (already filter `Track is_published` and `Subject is_published`; no change needed).
- `backend/apps/common/cache.py` — `cache_anonymous_get()` caches ONLY anonymous
  (no `Authorization` header) 200 responses, keyed by path+query+content
  generation. Logged-in responses are never cached or served from cache.
- `backend/apps/common/tests.py` and `backend/conftest.py` — conftest clears
  the Django cache before every test (autouse).

### The bug in `LessonDetailView` (`backend/apps/lessons/views.py` lines 46–63)

```python
        lesson = Lesson.objects(slug=slug, status='published').first()
        if not lesson:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

        is_auth = bool(request.user and request.user.is_authenticated)

        track_slug = ''
        track_title = ''
        track_is_beta = False
        try:
            track = lesson.subject.track
            if not track.is_visible_to(request.user):
                return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
            track_slug = track.slug
            track_title = track.title
            track_is_beta = track.audience == 'selected'
        except Exception:
            pass
```

Problems: (a) `lesson.subject.is_published` is never read; (b) any exception
(missing subject, missing track, `track` is None) falls through to `pass`
with empty `track_slug`, so the lesson is served with no track gating.

### The sibling gaps in `backend/apps/progress/views.py`

`MarkCompleteView.post` (lines 50–56):

```python
    def post(self, request, slug):
        lesson = Lesson.objects(slug=slug, status='published').first()
        if not lesson:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

        subject_slug = lesson.subject.slug
        track_slug = lesson.subject.track.slug if lesson.subject.track else ''
```

No check on `lesson.subject.is_published` or track visibility. The lesson is
then marked completed, streak updated, badges/automations triggered.

`SaveQuizAnswerView.post` (lines 286–289): same pattern — only
`Lesson.objects(slug=slug, status='published')`, then writes a `QuizAttempt`.

`TrackProgressView.get` (lines 226–229):

```python
        track = Track.objects(slug=track_slug, is_published=True).first()
        if not track:
            return Response({'detail': 'Track not found.'}, status=status.HTTP_404_NOT_FOUND)
```

No `is_visible_to` check — a learner not in `allowed_user_ids` can read a beta
track's subject titles and lesson counts. (Compare `EnrollTrackView` lines
176–178, which DOES check: `if not track or not track.is_visible_to(request.user):`.
That is the pattern to match.)

`TracksProgressView.get` (lines 274–279):

```python
        result = {}
        for track in Track.objects(is_published=True).only('slug'):
            done, total = track_completion(request.user, track.slug)
            result[track.slug] = round(done / total * 100) if total else 0
        return Response(result)
```

Leaks the slug and percentage of beta tracks to everyone. `.only('slug')`
must be widened because `is_visible_to` needs `audience` and `allowed_user_ids`.

`UserProgressView.get` (lines 129–131) — "continue learning" — uses the last
completed lesson's subject title/slug with no visibility check:

```python
        if last_lp:
            try:
                last_lesson = last_lp.lesson
                # Try next lesson in same subject that isn't completed yet
```

### Sibling endpoints checked (already correct — do NOT change)

- `backend/apps/curriculum/views.py` lines 71–85: `TrackDetailView` checks
  `Track is_published` + `is_visible_to`; `SubjectDetailView` checks
  `Subject is_published` AND `subject.track.is_visible_to(request.user)`.
  These are the reference pattern.
- `backend/apps/curriculum/views.py` line 61–62: `TrackListView` filters with
  `is_visible_to`.
- `backend/config/sitemap.py` lines 78–115: tracks exclude `audience='selected'`;
  subjects are only included if their track is in the (non-selected) map;
  lessons are included only if their subject is in that map. Correct; no change.
- Search: grep for `search` in `backend/**/*.py` found only
  `backend/apps/library/views.py` (`q` filter on `Book`, which is
  `is_published=True`) and `backend/apps/features/urls.py`. There is no
  lesson/subject search endpoint to fix.
- Writes in `curriculum/views.py` and `lessons/views.py` use `.save()` (so the
  cache generation bump runs). grep for `.update(` in those two files returned
  nothing. Keep it that way: do not use queryset `.update()` for publish toggles.

### Conventions to match

- Public views use `@cache_anonymous_get()` (see `apps/curriculum/views.py`
  line 69). Anonymous 404s are NOT cached (only status 200 is), so returning
  404 for hidden content is safe with the cache.
- Errors are `Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)`
  everywhere. Hidden content must look identical to missing content (no 403).
- Code comments in this repo are sparse; add a comment only where non-obvious.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Show DB target (must be disposable) | `echo "$MONGO_HOST $MONGO_PORT $MONGO_DB_NAME"` | a local host and a name like `athar_plan005_test`; NOT `tadabbur` |
| Lint/compile check | `cd backend && python -m compileall -q apps/curriculum apps/lessons apps/progress` | exit 0, no output |
| Progress + lessons tests | `cd backend && MONGO_DB_NAME=athar_plan005_test pytest apps/progress apps/lessons -q` | exit 0, all pass |
| Curriculum/cache tests (regression) | `cd backend && MONGO_DB_NAME=athar_plan005_test pytest apps/curriculum apps/common -q` | exit 0, all pass |
| Diff scope check | `git status --short -- . ':!plans'` | only the files in "Scope" appear |

(`pytest.ini` sets `DJANGO_SETTINGS_MODULE = config.settings.development` and
`python_files = tests.py test_*.py *_tests.py`. Run from `backend/`.)

## Suggested executor toolkit

- None required. Plain Python/Django/pytest.

## Scope

**In scope** (the only files you should modify or create):
- `backend/apps/curriculum/visibility.py` (create)
- `backend/apps/lessons/views.py` (modify `LessonDetailView` only)
- `backend/apps/progress/views.py` (modify `MarkCompleteView`, `UserProgressView`, `TrackProgressView`, `TracksProgressView`, `SaveQuizAnswerView`)
- `backend/apps/progress/tests.py` (append tests)
- `backend/apps/lessons/tests.py` (create)

**Out of scope** (do NOT touch, even though they look related):
- `backend/apps/curriculum/views.py`, `backend/config/sitemap.py`,
  `backend/apps/common/cache.py`, `backend/apps/progress/completion.py`,
  `backend/apps/curriculum/models.py`, `backend/apps/lessons/models.py` —
  already correct or covered by a different plan. Changing `cache.py` in
  particular would alter caching semantics for all public endpoints.
- `frontend/**` — the UI handles 404s already; no UI change in this plan.
- `plans/README.md` — does not exist; do not create it.
- Any enrollment requirement for mark-complete, quiz answers, or track
  progress (see "Open owner questions"). Do NOT add `needs_enrollment`
  checks to the write endpoints.
- Any data migration or cleanup of existing `LessonProgress`/`QuizAttempt`
  rows that were written against draft content. Report them; do not delete.

## Git workflow

- Branch: `fix/enforce-content-visibility` (AGENTS.md requires `fix/` for bug fixes).
  Create it from `main` at or after `14050e16`.
- Commit style in this repo is Conventional Commits, e.g. recent log
  `docs: sync AGENTS/HANDOFF/CLAUDE for UX profile and Contabo deploy`,
  `feat(ux): finish remaining hard-gate items after audit`. Use one commit:
  `fix(progress): enforce subject and track visibility on lesson and progress endpoints`.
- Do NOT push, and do NOT open a PR, unless the operator instructed it.

## Open owner questions (do NOT resolve in this plan)

1. Should mark-complete, quiz answers and track progress require **enrollment**
   (`UserProgress.enrolled_tracks`) the way `LessonDetailView` already withholds
   content from non-enrolled users (`needs_enrollment`)? This plan only enforces
   **publication and audience visibility**. Enrollment is NOT newly required.
2. Should `continue_learning` fall back to the last *visible* completed lesson
   instead of returning `null` when the most recent one is hidden? This plan
   returns `null` (safe, minimal).
3. Existing `LessonProgress` and `QuizAttempt` rows created against now-draft
   subjects: keep them, or hide them in admin stats? This plan keeps them.

## Steps

### Step 1: Create the shared visibility helper

Create `backend/apps/curriculum/visibility.py` with exactly this content (it
lives in `curriculum` so it has no import cycle with `lessons`):

```python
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
```

Do not change `Track.is_visible_to`; it already returns False for unpublished tracks.

**Verify**: `cd backend && python -m compileall -q apps/curriculum/visibility.py` → exit 0, no output.

### Step 2: Enforce visibility in `LessonDetailView`

In `backend/apps/lessons/views.py`:

1. Add to the imports near line 10 (after `from apps.curriculum.models import Subject`):
   `from apps.curriculum.visibility import lesson_is_visible_to`
2. Replace the block at lines 50–63 (from `is_auth = ...` through the `except Exception: pass`) with:

```python
        is_auth = bool(request.user and request.user.is_authenticated)

        if not lesson_is_visible_to(lesson, request.user):
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

        track = lesson.subject.track
        track_slug = track.slug
        track_title = track.title
        track_is_beta = track.audience == 'selected'
```

Keep everything after that line (`up = UserProgress...`) unchanged.

**Verify**: `cd backend && python -m compileall -q apps/lessons/views.py` → exit 0.
Then `grep -n "except Exception" backend/apps/lessons/views.py | head -3` → the only
remaining hit within lines 1–110 is the analytics `LessonView` block (around line 79), not the track block.

### Step 3: Enforce visibility in `MarkCompleteView` and `SaveQuizAnswerView`

In `backend/apps/progress/views.py`:

1. Add the import after line 10 (`from apps.common.permissions import section_required`):
   `from apps.curriculum.visibility import lesson_is_visible_to`
2. `MarkCompleteView.post`: immediately after the existing
   `if not lesson: return ... 404` block (lines 51–53), insert:

```python
        if not lesson_is_visible_to(lesson, request.user):
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
```

3. `SaveQuizAnswerView.post`: immediately after its `if not lesson:` block
   (lines 287–289, message `'Lesson not found.'`), insert the same two lines.
   Do this BEFORE the `block_order` validation, so a hidden lesson never reveals
   validation details.

**Verify**: `cd backend && python -m compileall -q apps/progress/views.py` → exit 0.
Then `grep -n "lesson_is_visible_to" backend/apps/progress/views.py` → 3 matches (1 import, 2 calls).

### Step 4: Enforce track visibility in `TrackProgressView` and `TracksProgressView`

In `backend/apps/progress/views.py`:

1. `TrackProgressView.get`: change the block at lines 227–229 to:

```python
        track = Track.objects(slug=track_slug, is_published=True).first()
        if not track or not track.is_visible_to(request.user):
            return Response({'detail': 'Track not found.'}, status=status.HTTP_404_NOT_FOUND)
```

2. `TracksProgressView.get`: replace lines 275–279 with:

```python
        result = {}
        for track in Track.objects(is_published=True).only(
            'slug', 'is_published', 'audience', 'allowed_user_ids',
        ):
            if not track.is_visible_to(request.user):
                continue
            done, total = track_completion(request.user, track.slug)
            result[track.slug] = round(done / total * 100) if total else 0
        return Response(result)
```

**Verify**: `cd backend && python -m compileall -q apps/progress/views.py` → exit 0.

### Step 5: Hide "continue learning" for hidden lessons

In `UserProgressView.get` (`backend/apps/progress/views.py`), change lines 129–131 from:

```python
        if last_lp:
            try:
                last_lesson = last_lp.lesson
```

to:

```python
        if last_lp:
            try:
                last_lesson = last_lp.lesson
                if not lesson_is_visible_to(last_lesson, request.user):
                    raise LookupError('hidden')
```

Rationale: the existing `try/except Exception: pass` around this block
already turns that exception into `continue_learning = None` (see lines 157–158),
which is the decided fallback (open question 2). Do not change the `except`.

**Verify**: `cd backend && python -m compileall -q apps/progress/views.py` → exit 0.

### Step 6: Write the tests

**6a. Create `backend/apps/lessons/tests.py`** (pytest-django style; model after
`backend/apps/progress/tests.py`, which uses `@pytest.fixture` and
`@pytest.mark.django_db` on classes, and `APIClient`). Required content:

- Fixture `draft_subject_lesson`: a published `Track` (slug `ls-track`), a
  `Subject` (slug `ls-subject`, `is_published=False`), and a published `Lesson`
  (slug `ls-lesson`, `status='published'`, one `ContentBlock` of type `text`
  with `body={'text': 'x'}`). Delete these in teardown (same delete-by-slug style
  as `progress/tests.py` lines 25–45; delete the Lesson, then Subject, then Track).
- Fixture `beta_lesson`: track with `audience='selected'`, `allowed_user_ids=[]`,
  `is_published=True`; subject published; lesson published.
- Fixture `live_lesson`: everything published, audience `all`.

Tests (class `TestLessonDetailVisibility`, `@pytest.mark.django_db`):

- `test_draft_subject_is_404_for_anonymous` — GET `/api/v1/lessons/ls-lesson/`
  with no credentials on `draft_subject_lesson` → status 404.
- `test_draft_subject_is_404_for_authenticated` — same, with a learner token
  (use `generate_tokens(user)` and `client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")`).
- `test_beta_track_is_404_for_non_allowed_user` — `beta_lesson`, authenticated
  user not in `allowed_user_ids` → 404.
- `test_beta_track_visible_to_allowed_user` — add `str(user.id)` to
  `allowed_user_ids`, save the track, GET → 200, and `track_is_beta` true in the
  response context (check the lesson serializer exposes it as `is_beta`/`track_is_beta`:
  open `backend/apps/lessons/serializers.py` around lines 30–100 and assert on the
  actual key name it uses; do not guess).
- `test_live_lesson_still_200_anonymous` — `live_lesson` → 200 (regression).
- `test_missing_track_is_404` — set the subject's track to a deleted track
  (`track.delete()` after saving the subject with it; or simpler: skip if
  MongoEngine refuses to delete a referenced track — if it does, record that and
  drop this single test, do not work around the model).

**6b. Append to `backend/apps/progress/tests.py`** a new class
`TestContentVisibilityWrites` (`@pytest.mark.django_db`) using the existing
`learner` and `client` fixtures and a draft-subject variant of the lesson:

- `test_mark_complete_draft_subject_404_and_no_progress_row` — POST
  `/api/v1/progress/complete/<slug>/` with the learner token on a lesson whose
  subject is unpublished → 404; `LessonProgress.objects(user=learner).count() == 0`.
  Monkeypatch `apps.badges.awards.evaluate_awards` and
  `apps.automations.engine.handle_trigger` like the existing test does.
- `test_quiz_draft_subject_404_and_no_attempt` — POST `/api/v1/progress/quiz/<slug>/`
  with body `{'block_order': 0, 'selected_index': 2}` → 404 and
  `QuizAttempt.objects(user=learner).count() == 0`.
- `test_track_progress_beta_hidden_404` — GET `/api/v1/progress/track/<slug>/`
  for a `audience='selected'` track the learner is not allowed → 404.
- `test_tracks_progress_omits_hidden_beta_track` — GET `/api/v1/progress/tracks-progress/`
  with one `all` track and one non-allowed `selected` track → response keys
  contain the `all` track slug and NOT the beta slug.
- `test_tracks_progress_includes_beta_for_allowed_user` — same setup, user added
  to `allowed_user_ids` → both keys present.
- `test_continue_learning_null_when_last_subject_unpublished` — complete a
  lesson (create `LessonProgress(user=learner, lesson=lesson, lesson_slug=..., subject_slug=..., track_slug=..., completed=True, completed_at=now)` directly),
  then set the subject `is_published=False` and save, GET `/api/v1/progress/` →
  `continue_learning` is `None`.
- `test_happy_path_still_completes` — the existing `test_complete_twice_streak_once`
  already covers this; do not duplicate it. Confirm it still passes.

Use distinct slugs (for example `vis-track`, `vis-subject`, `vis-lesson`) so
these do not collide with `prog-*` fixtures, and clean them up in a fixture
teardown with delete calls in this order: `LessonProgress`, `QuizAttempt`,
`Lesson`, `Subject`, `Track`, then the user.

**Verify**:
`cd backend && MONGO_DB_NAME=athar_plan005_test pytest apps/lessons apps/progress -q`
→ exit 0; new tests named above all pass (`-v` shows them).

### Step 7: Full regression run and scope check

**Verify**:
1. `cd backend && MONGO_DB_NAME=athar_plan005_test pytest apps/curriculum apps/common apps/progress apps/lessons -q` → exit 0.
2. `git status --short -- . ':!plans'` → only: `backend/apps/curriculum/visibility.py`, `backend/apps/lessons/views.py`, `backend/apps/lessons/tests.py`, `backend/apps/progress/views.py`, `backend/apps/progress/tests.py`.
3. `grep -rn "is_published=True).only('slug')" backend/apps/progress/views.py` → no matches.

## Test plan

- New tests: `backend/apps/lessons/tests.py` (6 tests in 6a) and 6 new tests in
  `backend/apps/progress/tests.py` (6b). Model: `backend/apps/progress/tests.py`
  lines 1–80 for fixtures and `APIClient` usage.
- Regression to keep green: `backend/apps/progress/tests.py::TestMarkComplete::test_complete_twice_streak_once`,
  `backend/apps/common/tests.py` (cache behaviour), all `apps/curriculum` tests.
- Cache check (manual, optional, against the same disposable DB): an anonymous
  GET of a draft-subject lesson must return 404 and must not be cached
  (`X-Cache: MISS` on each call, never `HIT`, because only 200s are cached).
  Cover this with one extra assertion in `test_draft_subject_is_404_for_anonymous`:
  call it twice and assert `response.status_code == 404` both times.
- Verification command: `cd backend && MONGO_DB_NAME=athar_plan005_test pytest apps/curriculum apps/common apps/progress apps/lessons -q` → all pass.

## Done criteria

Machine-checkable. ALL must hold:

- [ ] `backend/apps/curriculum/visibility.py` exists and defines `subject_is_visible_to` and `lesson_is_visible_to`.
- [ ] `grep -n "is_visible_to\|lesson_is_visible_to" backend/apps/lessons/views.py backend/apps/progress/views.py` shows calls in `LessonDetailView`, `MarkCompleteView`, `SaveQuizAnswerView`, `TrackProgressView`, `TracksProgressView`, `UserProgressView`.
- [ ] `grep -n "except Exception:" backend/apps/lessons/views.py` shows no `except Exception: pass` in the track-resolution block of `LessonDetailView`.
- [ ] `cd backend && MONGO_DB_NAME=athar_plan005_test pytest apps/curriculum apps/common apps/progress apps/lessons -q` exits 0 with the 12 new tests passing.
- [ ] `git status --short -- . ':!plans'` lists only the five in-scope files.
- [ ] No commit pushed; `plans/README.md` not created.

## STOP conditions

Stop and report back (do not improvise) if:

- The code at the locations in "Current state" does not match the excerpts
  (the drift check shows changes in the in-scope files).
- `MONGO_HOST` is empty, remote, or points at Contabo/production, or
  `MONGO_DB_NAME` is `tadabbur` or any non-disposable name. Do not run pytest.
- A test run reports documents you did not create, or deletes data you do not
  own. Stop immediately; do not run again.
- `Track`/`Subject` deletion with a live reference raises in a way that makes
  the missing-track test impossible (see 6a last bullet) — drop only that test and continue.
- A step's verification fails twice after a reasonable fix attempt.
- Enforcing visibility appears to require enrollment checks, a change to
  `cache.py`, or touching a file outside the Scope list.
- You find that any learner-facing endpoint other than those listed above reads
  lessons/subjects/tracks without a visibility check (report it; do not fix it here).
- You discover the assumption "`Subject.save()` bumps the cache generation via
  `RebuildOnChange`" is false (check `backend/config/rebuild.py`
  `RebuildOnChange.save`). If false, report before continuing, because cached
  anonymous lesson responses could go stale.

## Maintenance notes

- Any new learner-facing lesson/track/subject endpoint must call
  `lesson_is_visible_to` or `subject_is_visible_to` (or `Track.is_visible_to`)
  before returning data. The sitemap's exclusion of `audience='selected'` tracks
  (`backend/config/sitemap.py` line 78) must stay in sync with `is_visible_to`.
- Reviewer should scrutinize: (a) every hidden-content response is the same 404
  body as missing content, (b) `TracksProgressView` no longer uses `.only('slug')`
  alone, (c) no new `needs_enrollment` gate was added to write endpoints.
- Deferred, with reason: enrollment requirement for writes (owner decision);
  `continue_learning` fallback to the last visible lesson (product decision);
  N+1 queries in `TracksProgressView` via `track_completion()` (performance, separate plan);
  historical progress rows against draft content (data decision, open question 3).
