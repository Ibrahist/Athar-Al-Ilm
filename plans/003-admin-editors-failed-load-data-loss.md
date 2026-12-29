# Plan 003: Admin editors never save over a record they failed to load, and keep working after a slug rename

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. Do not edit `plans/README.md` and do not create
> one: the dispatcher maintains the index. Do not push, do not open a PR.
>
> **Drift check (run first)**: `git diff --stat 14050e16..HEAD -- frontend/src/views/admin/TrackEditorView.vue frontend/src/views/admin/SubjectEditorView.vue frontend/src/views/admin/AdminBookEditorView.vue frontend/src/views/admin/LessonEditorView.vue frontend/src/components/common/EmptyState.vue frontend/src/composables/useFieldErrors.js frontend/src/api/admin.js frontend/package.json`
> If any of these changed since this plan was written, compare the excerpts in
> "Current state" against the live code before proceeding. On any mismatch,
> that is a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (touches four admin save paths; backend contract unchanged)
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `14050e16`, 2026-12-29

## Why this matters

Four admin editors (track, subject, book, lesson) load a record over the API.
When that load fails, three of them (track, subject, book) show an empty form
and let the admin type into it. Saving that form sends blank or default values
to the backend's PATCH endpoint, which overwrites the stored record. For a
track, the audience is reset to `all` and the allowed-user list is cleared.
For a book, the stored PDF, cover, audio and volume keys are erased. The fix
is to show a clear error instead of the form when the load fails, and to block
saving in that state.

Separately, all four editors keep sending saves to the slug the page was opened
with. Each backend accepts a slug change on PATCH, so after an admin renames a
record, the next save goes to the old slug, which no longer exists, and the
backend returns 404. The fix is to track the current stored slug and update it
after a successful save.

Lesson has a third problem: its initial list calls are not wrapped in `try`,
so a failure there leaves the loading skeleton on screen forever.

## Current state

### Verified per file (read at commit 14050e16)

| File | Load failure shows blank form that can be saved? | Other problems |
|---|---|---|
| `TrackEditorView.vue` | **Yes.** `getTrack` is in `try/finally` with no `catch`. The `<form v-else>` renders with defaults. Save sends `audience: 'all'`, `allowed_user_ids: []`, `is_published: false`, `thumbnail_url: ''`, `category_slug: ''`. | Stale slug (`updateTrack(route.params.slug, …)`). |
| `SubjectEditorView.vue` | **Yes.** `getSubject` is in `try/finally` with no `catch`. Edit save sends `description`, `order`, `is_published`, `meta_*`, `og_image` unconditionally. | Stale slug. **Also** `onMounted` starts with `tracks.value = await adminApi.listTracks()` outside any `try`. If that fails, `getSubject` never runs and the blank form is still shown. |
| `AdminBookEditorView.vue` | **Yes, and the most destructive.** `getBook` is in `try/finally` with no `catch`. Save sends `pdf_key: ''`, `cover_key: ''`, `audio_key: ''`, `volumes: []`. The backend PATCH applies `pdf_key`, `cover_key`, `audio_key` and `volumes` when present (`backend/apps/library/views.py` lines ~174–200). | Stale slug. |
| `LessonEditorView.vue` | **No.** It has a `loadError` and the template uses `v-else-if="loadError"`, so the form is hidden. A blank title also blocks `save()` through `validateTitle()`. The header Save button stays visible and does nothing visible. | Stale slug (used in `updateLesson`, `generateTranslation`, `saveTranslation`, `deleteTranslation`). **Skeleton hang**: `listTracks()` and the `listSubjects()` loop run before the `try` in `onMounted`. If they throw, `loadingLesson` (initialized to `isEdit.value`) is never set to `false`. |

### Backend facts (read, not assumed)

- All four PATCH endpoints look up the record by the URL slug and return 404 if
  it is missing: e.g. `backend/apps/curriculum/views.py` `AdminTrackDetailView.patch`
  does `Track.objects(slug=slug).first()` and returns `{'detail': 'Not found.'}`
  with 404.
- All four PATCH endpoints accept a `slug` field and change the record's slug:
  `curriculum/views.py` lines ~173 (track), ~268 (subject); `library/views.py`
  ~193 (book); `lessons/views.py` ~193 (lesson).
- The backend does not change the stored slug unless the request includes `slug`.

### Frontend facts

- The four editors use **hardcoded English** strings. None of the admin views
  import `useI18n` or use `$t`. Match that: write English literals and do not
  add i18n plumbing in this plan. (This is a known gap against C-I18N and is
  deferred — see Maintenance notes.)
- The reusable empty/error component is `frontend/src/components/common/EmptyState.vue`.
  Its props are `title` (required string), `description` (required string),
  optional `clearLabel`, and an `action` slot. Example use:
  `frontend/src/views/admin/AdminFeedbackView.vue` lines 15–28.
- `.ux-profile.md`: sentence case, warm copy, no decorative illustrations, no
  emoji icons, 44px touch targets, brand color `#0B3D2E`.
- `useFieldErrors` (`frontend/src/composables/useFieldErrors.js`) exposes
  `errors, required, onInput, clearAll`. Keep using it as is.
- Router names (`frontend/src/router/index.js`): `admin-track-edit` (line 150),
  `admin-subject-edit` (153), `admin-lesson-edit` (155), `admin-book-edit` (158).
  The admin library list route is `admin-library`.
- `@/api/admin` exposes `getTrack/updateTrack`, `getSubject/updateSubject`,
  `getBook/updateBook`, `getLesson/updateLesson/generateTranslation/saveTranslation/deleteTranslation`
  (`frontend/src/api/admin.js`).

### Excerpts (what the code looks like today)

`TrackEditorView.vue` lines 428–460 — onMounted; no catch on load:

```js
onMounted(async () => {
  adminApi.listCategories().then(list => { categories.value = list }).catch(() => {})

  if (!isEdit.value) return
  loadingTrack.value = true
  try {
    const data = await adminApi.getTrack(route.params.slug)
    form.value = { /* ...fields from data... */ audience: data.audience || 'all', ... }
    slugWasEdited = true
    ...
  } finally {
    loadingTrack.value = false
  }
})
```

`TrackEditorView.vue` line 47 and 52 — the template skeleton and form switch:

```html
<div v-if="loadingTrack" class="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-pulse">
...
<form v-else @submit.prevent="save">
```

`TrackEditorView.vue` line 408 — save uses the URL slug:

```js
await adminApi.updateTrack(route.params.slug, { ...form.value })
```

`SubjectEditorView.vue` lines 289–310 — `tracks` load is outside any try:

```js
onMounted(async () => {
  tracks.value = await adminApi.listTracks()
  if (!isEdit.value) return
  loadingSubject.value = true
  try {
    const data = await adminApi.getSubject(route.params.slug)
    ...
  } finally {
    loadingSubject.value = false
  }
})
```

`AdminBookEditorView.vue` lines 52 and 567–600 — `<div v-else class="grid ...">` after `loadingBook`, and onMounted with no catch:

```js
onMounted(async () => {
  if (!isEdit.value) return
  loadingBook.value = true
  try {
    const data = await adminApi.getBook(route.params.slug)
    ...
  } finally {
    loadingBook.value = false
  }
})
```

`LessonEditorView.vue` lines 553–595 — the skeleton hang:

```js
onMounted(async () => {
  tracks.value = await adminApi.listTracks()          // outside try: a throw skips everything below
  await Promise.all(
    tracks.value.map(async (t) => {
      subjectsByTrack.value[t.slug] = await adminApi.listSubjects(t.slug)
    })
  )

  try { availableLangs.value = await curriculumApi.getLanguages() } catch { /* none configured */ }

  if (!isEdit.value) return
  try {
    const data = await adminApi.getLesson(route.params.slug)
    ...
  } catch (e) {
    loadError.value = e.response?.status === 404
      ? 'Lesson not found.'
      : 'Could not load lesson. Please refresh and try again.'
  } finally {
    loadingLesson.value = false
  }
})
```

`LessonEditorView.vue` lines 39–51 — template states (skeleton, error, form):

```html
<div v-if="loadingLesson" class="grid ... animate-pulse"> ... </div>
<div v-else-if="loadError" class="bg-red-50 border border-red-200 text-red-700 px-5 py-4 rounded-xl text-sm">
  {{ loadError }}
</div>
<div v-else class="grid grid-cols-1 lg:grid-cols-3 gap-6">
```

Header Save buttons (same markup in all four): `:disabled="saving"`.

Create paths that call `router.replace` after a create (all four):

```js
if (created?.slug) router.replace({ name: 'admin-track-edit', params: { slug: created.slug } })
```

**Important**: after a create, the same component instance is kept and
`onMounted` does not run again. The current code keeps working only because
it reads `route.params.slug`, which the `router.replace` updates. The new
`storedSlug` must therefore be set on the create path too (Step 2 covers this).

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Install deps (only if `node_modules` missing) | `cd frontend && npm install` | exit 0 |
| Unit tests (all) | `cd frontend && npm test -- --run` | exit 0, all tests pass |
| Single test file | `cd frontend && npx vitest run src/views/admin/editorLoadFailure.test.js` | exit 0, all tests pass |
| Build | `cd frontend && npm run build` | exit 0 (vite-ssg build finishes) |
| Confirm scope | `git status --short -- . ':!plans'` | only in-scope files listed in "Scope" |

Baseline first (Step 0): record whether `npm test -- --run` and `npm run build`
pass on the untouched tree. If either already fails, record the failure and
STOP (see STOP conditions).

## Suggested executor toolkit

None required. Work with the repo's existing Vue 3 `<script setup>` style.

## Scope

**In scope** (the only files you should modify or create):

- `frontend/src/views/admin/TrackEditorView.vue`
- `frontend/src/views/admin/SubjectEditorView.vue`
- `frontend/src/views/admin/AdminBookEditorView.vue`
- `frontend/src/views/admin/LessonEditorView.vue`
- `frontend/src/views/admin/editorLoadFailure.test.js` (create)
- `frontend/package.json` and `frontend/package-lock.json` — **only** to add `jsdom` as a devDependency (required by the component tests; no jsdom is installed today). No other dependency changes.

**Out of scope** (do NOT touch, even though they look related):

- `backend/**` — the PATCH contract is correct for this fix; do not change the
  backend to "help" the frontend. If the frontend fix seems to need a backend
  change, STOP.
- `frontend/src/components/common/EmptyState.vue` — reuse it as is.
- `frontend/src/composables/useFieldErrors.js` and `frontend/src/api/admin.js`.
- `frontend/src/components/blocks/BlockEditor.vue` — the lesson editor uses it; do not change it.
- The other admin views (`AdminLibraryView.vue`, `AdminCurriculumView.vue`, etc.) — same bug class may exist elsewhere; that is a separate plan.
- i18n: do not add `useI18n`, `$t`, or new locale keys. Admin views are English-only today; see Maintenance notes.
- Any "unsaved changes" or "retry" button. Keep the change to the error state and the slug fix.

## Git workflow

- Branch: `fix/admin-editor-load-failures` (per AGENTS: `fix/` prefix). Create it from `14050e16`: `git switch -c fix/admin-editor-load-failures`.
- Commit style in this repo, from `git log`: `feat(ux): finish remaining hard-gate items after audit`, `docs: sync AGENTS/HANDOFF/CLAUDE for UX profile and Contabo deploy`. Use `fix(admin): …`.
- Commit once per step (Steps 1–6 below), or once for the whole change if you prefer. Each commit must leave the tree passing `npm test -- --run`.
- Do NOT push. Do NOT open a PR.

## Steps

### Step 0: Baseline

Run from repo root:

```
cd frontend && npm test -- --run
cd frontend && npm run build
```

**Verify**: both exit 0. Record the number of test files/tests that pass. If
either fails on the untouched tree, STOP and report (the baseline is broken, the
plan cannot be verified).

### Step 1: Add jsdom and an empty test file that compiles

The four editors have no component tests. Add `jsdom` so Vue Test Utils can mount them.

1. In `frontend/`, run `npm install -D jsdom@^25` (Vitest 2 pairs with jsdom 25).
2. Create `frontend/src/views/admin/editorLoadFailure.test.js` with the shared
   mock setup below and one placeholder test so the file is valid:

```js
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const { mockRoute, mockRouter, mockAdmin, mockCurriculum } = vi.hoisted(() => ({
  mockRoute: { params: {}, query: {} },
  mockRouter: { replace: vi.fn() },
  mockAdmin: {},
  mockCurriculum: {},
}))

vi.mock('vue-router', () => ({
  useRoute: () => mockRoute,
  useRouter: () => mockRouter,
}))
vi.mock('@/api/admin', () => ({ adminApi: mockAdmin }))
vi.mock('@/api/curriculum', () => ({ curriculumApi: mockCurriculum }))
vi.mock('@/stores/features', () => ({
  useFeaturesStore: () => ({ isEnabled: () => false }),
}))
vi.mock('@/components/blocks/BlockEditor.vue', () => ({
  default: { name: 'BlockEditor', render: () => null },
}))

const stubs = { RouterLink: true }
const notFound = Object.assign(new Error('nf'), { response: { status: 404 } })
const serverError = Object.assign(new Error('boom'), { response: { status: 500 } })

function resetApi(overrides) {
  for (const k of Object.keys(mockAdmin)) delete mockAdmin[k]
  for (const k of Object.keys(mockCurriculum)) delete mockCurriculum[k]
  Object.assign(mockAdmin, {
    listTracks: vi.fn().mockResolvedValue([]),
    listSubjects: vi.fn().mockResolvedValue([]),
    listCategories: vi.fn().mockResolvedValue([]),
    ...overrides,
  })
  mockCurriculum.getLanguages = vi.fn().mockResolvedValue([])
}

// The header Save button is the only button whose text starts with "Save" or "Create" or "Add".
function headerSave(wrapper) {
  return wrapper.findAll('button').find(b => /^(Save|Create|Add)/.test(b.text()))
}

beforeEach(() => {
  mockRouter.replace.mockClear()
  mockRoute.params = {}
  mockRoute.query = {}
})

describe('admin editors: load failure and slug rename', () => {
  it('test harness mounts', () => {
    expect(typeof mount).toBe('function')
  })
})
```

   Import the views inside each `describe` block (or at the top) as
   `import TrackEditorView from './TrackEditorView.vue'`, etc. Add those imports in
   Step 2–5 as needed.

**Verify**:
- `cd frontend && npx vitest run src/views/admin/editorLoadFailure.test.js` → 1 test passes.
- `cd frontend && npm test -- --run` → exit 0.

Commit: `chore(test): add jsdom for admin editor tests`.

### Step 2: TrackEditorView — show an error instead of the form on load failure; fix the stale slug

File: `frontend/src/views/admin/TrackEditorView.vue`

**2a. Template.** Replace the `<form v-else @submit.prevent="save">` switch so a failed load shows `EmptyState` instead of the form. Change line 52 from `<form v-else @submit.prevent="save">` to:

```html
<EmptyState
  v-else-if="loadError"
  title="Nothing to edit here"
  :description="loadError"
>
  <template #action>
    <RouterLink
      to="/admin"
      class="inline-flex items-center justify-center min-h-11 px-4 rounded-xl bg-[#0B3D2E] text-white text-sm font-semibold"
    >
      Back to admin
    </RouterLink>
  </template>
</EmptyState>

<form v-else @submit.prevent="save">
```

Change the header Save button (line 27–34) from `:disabled="saving"` to `:disabled="saving || !!loadError"`.

**2b. Script — imports.** Line 288 currently: `import { ref, reactive, computed, onMounted } from 'vue'`. Keep it. Add after line 292 (`import { useFieldErrors } ...`):

```js
import EmptyState from '@/components/common/EmptyState.vue'
```

**2c. Script — state.** After line 307 (`const saving = ref(false)`) add:

```js
const loadError = ref('')
const storedSlug = ref(route.params.slug || '')
```

**2d. Script — slug helper.** Add this function (place it near `regenerateSlug`, around line 396):

```js
function adoptSlug(newSlug) {
  const next = (newSlug || '').trim()
  if (!next || next === storedSlug.value) return
  storedSlug.value = next
  router.replace({ name: 'admin-track-edit', params: { slug: next } })
}
```

**2e. Script — save().** Replace the body of `save()` (lines 398–426). The guard goes at the top. Keep validation, `saved`, and the `apiError` handling unchanged:

```js
async function save() {
  if (loadError.value) return
  apiError.value = ''
  clearAll()
  validateTitle()
  validateSlug()
  if (fieldErrors.title || fieldErrors.slug) return
  saved.value = false
  saving.value = true
  try {
    if (isEdit.value) {
      await adminApi.updateTrack(storedSlug.value, { ...form.value })
      adoptSlug(form.value.slug)
      saved.value = true
      setTimeout(() => { saved.value = false }, 2500)
    } else {
      const created = await adminApi.createTrack({ ...form.value })
      slugWasEdited = true
      saved.value = true
      setTimeout(() => { saved.value = false }, 2500)
      adoptSlug(created?.slug)
    }
  } catch (e) {
    const data = e.response?.data
    apiError.value = typeof data === 'object'
      ? Object.values(data).flat().join(' ')
      : 'Could not save track.'
  } finally {
    saving.value = false
  }
}
```

Note: `adoptSlug(created?.slug)` on the create path sets `storedSlug` **and** calls
`router.replace`, same as the original `if (created?.slug) router.replace(...)`.
Do not drop the create-path update: see the "Important" note above.

**2f. Script — onMounted.** Replace lines 428–460 with:

```js
onMounted(async () => {
  adminApi.listCategories().then(list => { categories.value = list }).catch(() => {})

  if (!isEdit.value) return
  loadingTrack.value = true
  try {
    const data = await adminApi.getTrack(storedSlug.value)
    form.value = {
      title: data.title,
      slug: data.slug,
      description: data.description || '',
      thumbnail_url: data.thumbnail_url || '',
      order: data.order ?? 0,
      is_published: data.is_published,
      category_slug: data.category?.slug || '',
      level_slug: data.level?.slug || '',
      audience: data.audience || 'all',
      allowed_user_ids: [...(data.allowed_user_ids || [])],
      meta_title: data.meta_title || '',
      meta_description: data.meta_description || '',
      og_image: data.og_image || '',
    }
    slugWasEdited = true
    if (form.value.allowed_user_ids.length) {
      try {
        const users = await adminApi.resolveFeatureUsers(form.value.allowed_user_ids)
        users.forEach(u => { userCache[u.id] = u })
      } catch { /* labels just show as … */ }
    }
  } catch (e) {
    loadError.value = e.response?.status === 404
      ? 'Track not found.'
      : 'Could not load this track. Refresh the page and try again.'
  } finally {
    loadingTrack.value = false
  }
})
```

Keep the `form.value = {...}` field list identical to the original; the excerpt
above shows the original fields — copy them from the file, do not retype from
memory. The only change in this block is `storedSlug.value` in the `getTrack`
call and the new `catch`.

**Verify**:
- `grep -n "route.params.slug" frontend/src/views/admin/TrackEditorView.vue` → only line 299 (`const isEdit = computed(() => !!route.params.slug)`) remains.
- `grep -n "loadError" frontend/src/views/admin/TrackEditorView.vue` → at least 5 matches (declaration, guard, template v-else-if, button disabled, catch).
- Tests for this file are added in Step 6 (you will run them there).
- `cd frontend && npm run build` → exit 0.

Commit: `fix(admin): track editor shows error instead of blank form on load failure`.

### Step 3: SubjectEditorView — same fix, plus the track-list load must not block the subject load

File: `frontend/src/views/admin/SubjectEditorView.vue`

**3a. Template.** Line 52 `<form v-else @submit.prevent="save">` → insert before it the same `EmptyState` block as Step 2a (copy it exactly). Header Save button (lines 27–34) → `:disabled="saving || !!loadError"`.

**3b. Script — imports.** After line 196 (`import { useFieldErrors } ...`) add:

```js
import EmptyState from '@/components/common/EmptyState.vue'
```

**3c. Script — state.** After line 217 (`const saved = ref(false)`) add `const loadError = ref('')`. After line 201 (`const isEdit = …`) — keep it. Add next to `loadingSubject`:

```js
const storedSlug = ref(route.params.slug || '')
```

**3d. Slug helper.** Add near `regenerateSlug` (after line 233):

```js
function adoptSlug(newSlug) {
  const next = (newSlug || '').trim()
  if (!next || next === storedSlug.value) return
  storedSlug.value = next
  router.replace({ name: 'admin-subject-edit', params: { slug: next } })
}
```

**3e. save().** Replace lines 250–287 with the same structure as Step 2e, with these subject-specific details:
- First line: `if (loadError.value) return`.
- Edit branch: `await adminApi.updateSubject(storedSlug.value, { title: form.value.title, slug: form.value.slug, description: form.value.description, order: form.value.order, is_published: form.value.is_published, meta_title: form.value.meta_title, meta_description: form.value.meta_description, og_image: form.value.og_image })` — keep this exact field list (it is the original; do not add `track_slug`).
- After the update: `adoptSlug(form.value.slug)`.
- Create branch: `const created = await adminApi.createSubject({ ...form.value })`, then `slugWasEdited = true`, saved flags, then `adoptSlug(created?.slug)`.
- Error fallback text stays `'Could not save subject.'`.

**3f. onMounted.** Replace lines 289–310 with:

```js
onMounted(async () => {
  try {
    tracks.value = await adminApi.listTracks()
  } catch {
    apiError.value = 'Could not load the track list.'
  }
  if (!isEdit.value) return
  loadingSubject.value = true
  try {
    const data = await adminApi.getSubject(storedSlug.value)
    form.value = {
      track_slug: data.track_slug || '',
      title: data.title,
      slug: data.slug,
      description: data.description || '',
      order: data.order ?? 0,
      is_published: data.is_published,
      meta_title: data.meta_title || '',
      meta_description: data.meta_description || '',
      og_image: data.og_image || '',
    }
    slugWasEdited = true
  } catch (e) {
    loadError.value = e.response?.status === 404
      ? 'Subject not found.'
      : 'Could not load this subject. Refresh the page and try again.'
  } finally {
    loadingSubject.value = false
  }
})
```

Notes:
- The `tracks` load is now in its own `try`. A failure there must not prevent
  `getSubject`. In edit mode the track dropdown is disabled anyway.
- The `apiError` message is shown only inside the form (`v-if="apiError"` at
  line 53). In edit mode with a successful load, that is fine.

**Verify**:
- `grep -n "route.params.slug" frontend/src/views/admin/SubjectEditorView.vue` → only line 201 (`isEdit`) and `storedSlug` init remain.
- `cd frontend && npm run build` → exit 0.

Commit: `fix(admin): subject editor shows error on load failure; load subject even if track list fails`.

### Step 4: AdminBookEditorView — same fix; this is the most destructive case

File: `frontend/src/views/admin/AdminBookEditorView.vue`

**4a. Template.** The main layout is `<div v-else class="grid grid-cols-1 lg:grid-cols-3 gap-6">` at line 52. It already has `v-else`; keep it. Insert the `EmptyState` block between the skeleton `<div v-if="loadingBook" …>` and that layout `div`, so the chain reads `v-if` → `v-else-if` → `v-else`:

```html
<EmptyState
  v-else-if="loadError"
  title="Nothing to edit here"
  :description="loadError"
>
  <template #action>
    <RouterLink
      :to="{ name: 'admin-library' }"
      class="inline-flex items-center justify-center min-h-11 px-4 rounded-xl bg-[#0B3D2E] text-white text-sm font-semibold"
    >
      Back to library
    </RouterLink>
  </template>
</EmptyState>

<div v-else class="grid grid-cols-1 lg:grid-cols-3 gap-6">
```

Header Save button (lines 27–34): `:disabled="saving || !!loadError"`.

**4b. Script — imports.** After line 381 (`import { useFieldErrors } …`) add `import EmptyState from '@/components/common/EmptyState.vue'`.

**4c. Script — state.** After line 411 (`const apiError = ref('')`) add:

```js
const loadError = ref('')
const storedSlug = ref(route.params.slug || '')
```

**4d. Slug helper.** Add near `regenerateSlug` (after line 495):

```js
function adoptSlug(newSlug) {
  const next = (newSlug || '').trim()
  if (!next || next === storedSlug.value) return
  storedSlug.value = next
  router.replace({ name: 'admin-book-edit', params: { slug: next } })
}
```

**4e. save().** Replace lines 520–565 with the structure from Step 2e:
- First line `if (loadError.value) return`.
- Keep the `payload` construction (lines 529–545) exactly as in the original, including the `tags` and `volumes` transforms.
- Edit branch: `await adminApi.updateBook(storedSlug.value, payload)`, then `adoptSlug(form.value.slug)`.
- Create branch: `const created = await adminApi.createBook(payload)`, flags, `adoptSlug(created?.slug)`.
- Error fallback text stays `'Could not save book.'`.

**4f. onMounted.** Replace lines 567–600 with:

```js
onMounted(async () => {
  if (!isEdit.value) return
  loadingBook.value = true
  try {
    const data = await adminApi.getBook(storedSlug.value)
    form.value = { /* exactly the original field mapping, lines 572–593 */ }
    multiVolume.value = (data.volumes?.length || 0) > 0
    tagsInput.value = (data.tags || []).join(', ')
    slugWasEdited = true
  } catch (e) {
    loadError.value = e.response?.status === 404
      ? 'Book not found.'
      : 'Could not load this book. Refresh the page and try again.'
  } finally {
    loadingBook.value = false
  }
})
```

Copy the `form.value = {…}` mapping (original lines 572–593) byte-for-byte from the
file. Only the `getBook` argument and the new `catch` change.

**Verify**:
- `grep -n "route.params.slug" frontend/src/views/admin/AdminBookEditorView.vue` → only the `isEdit` line (line 386) remains.
- `grep -n "v-else class=\"grid grid-cols-1 lg:grid-cols-3 gap-6\"" frontend/src/views/admin/AdminBookEditorView.vue` → exactly one match (the layout, now `v-else`).
- `cd frontend && npm run build` → exit 0.

Commit: `fix(admin): book editor shows error instead of blank form on load failure`.

### Step 5: LessonEditorView — fix the skeleton hang, stale slug, and make the error use EmptyState

File: `frontend/src/views/admin/LessonEditorView.vue`

This file already has `loadError` and `v-else-if`. Its form is not exposed on
load failure. Keep that. Fix three things only.

**5a. Template — error banner → EmptyState.** Replace lines 49–51:

```html
<div v-else-if="loadError" class="bg-red-50 border border-red-200 text-red-700 px-5 py-4 rounded-xl text-sm">
  {{ loadError }}
</div>
```

with:

```html
<EmptyState
  v-else-if="loadError"
  title="Nothing to edit here"
  :description="loadError"
>
  <template #action>
    <RouterLink
      to="/admin"
      class="inline-flex items-center justify-center min-h-11 px-4 rounded-xl bg-[#0B3D2E] text-white text-sm font-semibold"
    >
      Back to admin
    </RouterLink>
  </template>
</EmptyState>
```

Header Save button (lines 19–26): `:disabled="saving || !!loadError"`.

**5b. Script — imports.** After line 321 (`import { useFieldErrors } …`) add `import EmptyState from '@/components/common/EmptyState.vue'`.

**5c. Script — slug.** After line 345 (`const loadError = ref('')`) add:

```js
const storedSlug = ref(route.params.slug || '')
```

**5d. Slug helper.** Add near `regenerateSlug` (after line 495):

```js
function adoptSlug(newSlug) {
  const next = (newSlug || '').trim()
  if (!next || next === storedSlug.value) return
  storedSlug.value = next
  router.replace({ name: 'admin-lesson-edit', params: { slug: next } })
}
```

**5e. Replace every use of `route.params.slug` in API calls with `storedSlug.value`.** The current
call sites are:

- line 421: `await adminApi.updateLesson(route.params.slug, buildOriginalPayload())` (inside `generateTranslationFor`)
- line 422: `await adminApi.generateTranslation(route.params.slug, code)`
- line 442: `await adminApi.saveTranslation(route.params.slug, code, {...})`
- line 472: `await adminApi.deleteTranslation(route.params.slug, code)`
- line 532: `await adminApi.updateLesson(route.params.slug, payload)` (inside `save`)
- line 565: `await adminApi.getLesson(route.params.slug)` (inside `onMounted`)

Keep `isEdit` (line 326) using `route.params.slug` — it is only a boolean.

After line 421 (`updateLesson` in `generateTranslationFor`) — the payload includes
`slug`, so it can rename. Add `adoptSlug(form.value.slug)` immediately after that
`await` line. Do the same after the `updateLesson` in `save()` (line 532) and
after the `saveTranslation` line 442 does NOT need it (translations do not carry the slug).

**5f. save().** Only changes: add `if (loadError.value) return` as the first line; change
`updateLesson(route.params.slug, payload)` to `updateLesson(storedSlug.value, payload)`;
after the successful update call `adoptSlug(form.value.slug)`; in the create branch
replace the existing `if (created?.slug) router.replace({ name: 'admin-lesson-edit', params: { slug: created.slug } })`
line with `adoptSlug(created?.slug)`. Keep everything else in `save()` unchanged.

**5g. onMounted — the skeleton fix.** Replace lines 553–595 with:

```js
onMounted(async () => {
  try {
    tracks.value = await adminApi.listTracks()
    await Promise.all(
      tracks.value.map(async (t) => {
        subjectsByTrack.value[t.slug] = await adminApi.listSubjects(t.slug).catch(() => [])
      })
    )
  } catch { /* subject picker stays partial; the lesson still loads below */ }

  try { availableLangs.value = await curriculumApi.getLanguages() } catch { /* none configured */ }

  if (!isEdit.value) return
  try {
    const data = await adminApi.getLesson(storedSlug.value)
    form.value = { /* exactly the original mapping, lines 566–581 */ }
    slugWasEdited = true

    Object.entries(data.translations || {}).forEach(([code, tr]) => {
      translations[code] = normalizeTranslation(tr)
    })
  } catch (e) {
    loadError.value = e.response?.status === 404
      ? 'Lesson not found.'
      : 'Could not load lesson. Please refresh and try again.'
  } finally {
    loadingLesson.value = false
  }
})
```

Copy the `form.value = {…}` mapping from the file (lines 566–581) unchanged.

Why the skeleton hangs today: `loadingLesson` starts as `isEdit.value`. The
`finally` that clears it is inside the `getLesson` `try`, which is reached only
after the unguarded `listTracks()` and `listSubjects()` awaits. If either
rejects, `onMounted` stops there and `loadingLesson` stays `true`. The
`.catch(() => [])` on each `listSubjects` call and the `try` around the list
block remove that path.

**Verify**:
- `grep -n "route.params.slug" frontend/src/views/admin/LessonEditorView.vue` → only the `isEdit` line remains.
- `grep -n "storedSlug.value" frontend/src/views/admin/LessonEditorView.vue` → at least 6 matches.
- `cd frontend && npm run build` → exit 0.

Commit: `fix(admin): lesson editor uses current slug after rename, no skeleton hang on list failure`.

### Step 6: Tests for all four editors

Fill in `frontend/src/views/admin/editorLoadFailure.test.js` (created in Step 1).
Add the four view imports at the top:

```js
import TrackEditorView from './TrackEditorView.vue'
import SubjectEditorView from './SubjectEditorView.vue'
import AdminBookEditorView from './AdminBookEditorView.vue'
import LessonEditorView from './LessonEditorView.vue'
```

Add one `describe` per view. Each `it` does: `resetApi({...})`, set
`mockRoute.params = { slug: 'old-slug' }`, `mount(View, { global: { stubs, plugins: [createPinia()] } })`
(import `createPinia` from `pinia` and pass it only for the track view; the
others may omit `plugins`), `await flushPromises()`, then assert.

Use `headerSave(wrapper)` to find the Save button. In test assertions use
`wrapper.find('form')` for the form and `wrapper.text()` for copy.

**Track (`describe('TrackEditorView')`)**:
1. `getTrack` rejects with `serverError` → `wrapper.find('form').exists()` is `false`; `wrapper.text()` contains `Could not load this track`; `headerSave(wrapper).attributes('disabled')` is defined.
2. Same setup, and call `headerSave(wrapper).trigger('click')` → `mockAdmin.updateTrack` is **not** called (`expect(mockAdmin.updateTrack).not.toHaveBeenCalled()`).
3. `getTrack` rejects with `notFound` → text contains `Track not found.`.
4. Success load: `getTrack` resolves `{ slug: 'old-slug', title: 'T', audience: 'selected', allowed_user_ids: [] }`; `updateTrack` resolves `{}`; change the slug input value to `new-slug` (`wrapper.find('input[type=text][class*="font-mono"]').setValue('new-slug')` — or find the slug input via the label text "Slug"; use whichever selector works and assert it) → click save → `updateTrack` called with `('old-slug', expect.objectContaining({ slug: 'new-slug' }))`; click save again → `updateTrack` called second time with `('new-slug', …)`. Assert `mockRouter.replace` called with `{ name: 'admin-track-edit', params: { slug: 'new-slug' } }`.

**Subject (`describe('SubjectEditorView')`)**:
1. `getSubject` rejects with `serverError` → no `form`, text contains `Could not load this subject`, `updateSubject` not called on Save click.
2. `listTracks` rejects, `getSubject` resolves `{ slug: 'old-slug', title: 'S', track_slug: 'tr' }` → `getSubject` **was** called with `'old-slug'` and the form exists (`wrapper.find('form').exists()` is `true`).
3. Rename + second save → second `updateSubject` uses `'new-slug'` (same pattern as track).

**Book (`describe('AdminBookEditorView')`)**:
1. `getBook` rejects with `serverError` → no `form`? (book has no `<form>` element — use `wrapper.text()`): text contains `Could not load this book`, and `headerSave(wrapper)` click → `updateBook` not called.
2. Rename + second save → second `updateBook` uses `'new-slug'`.

**Lesson (`describe('LessonEditorView')`)**:
1. `listTracks` rejects → `getLesson` resolves `{ slug: 'old-slug', title: 'L', subject_slug: 's', content_blocks: [], status: 'draft', translations: {} }` → after `flushPromises`, `wrapper.find('.animate-pulse').exists()` is `false` and `getLesson` was called with `'old-slug'`.
2. `getLesson` rejects with `serverError` → text contains `Could not load lesson`, `.animate-pulse` absent, and `headerSave` click → `updateLesson` not called.
3. Rename + second save → `updateLesson` second call uses `'new-slug'`.

**Create paths (one test for track only, to lock the `storedSlug` create fix)**:
- With `mockRoute.params = {}` (create), `createTrack` resolves `{ slug: 'made-slug' }`, title + slug filled, click save → `mockRouter.replace` called with `{ name: 'admin-track-edit', params: { slug: 'made-slug' } }`; click save again → `updateTrack` called with `'made-slug'`. (This fails if the create branch forgets `adoptSlug`.)

**Verify**:
- `cd frontend && npx vitest run src/views/admin/editorLoadFailure.test.js` → all tests pass (expect 13 or more).
- `cd frontend && npm test -- --run` → exit 0.
- Optional mutation check (the tests must catch the bug): `git show 14050e16:frontend/src/views/admin/TrackEditorView.vue > frontend/src/views/admin/TrackEditorView.vue`, then re-run the single test file → the Track load-failure tests must FAIL. Restore your version with `git checkout -- frontend/src/views/admin/TrackEditorView.vue` (this restores the last committed version, which is your fixed one), then re-run and confirm PASS. Do this at least for Track and Book.

Commit: `test(admin): cover editor load failure and slug rename`.

## Test plan

- New file: `frontend/src/views/admin/editorLoadFailure.test.js` (created in Step 1, filled in Step 6). Structural pattern: the `*.test.js` files next to sources in `frontend/src/composables/` and `frontend/src/utils/`, but these tests need a DOM (`// @vitest-environment jsdom`).
- Cases (each named in the `it(...)` string):
  - Track: load failure → no form, Save blocked; not-found copy; rename then save uses new slug; create then save uses created slug.
  - Subject: load failure → no form, Save blocked; track-list failure does not prevent subject load; rename uses new slug.
  - Book: load failure → no form, Save blocked; rename uses new slug.
  - Lesson: track-list failure does not leave skeleton; load failure → no skeleton, error shown, Save blocked; rename uses new slug.
- Verification: `cd frontend && npm test -- --run` → all pass, including the new tests.

## Done criteria

Machine-checkable. ALL must hold:

- [ ] `cd frontend && npm test -- --run` exits 0 and `editorLoadFailure.test.js` has at least 13 passing tests.
- [ ] `cd frontend && npm run build` exits 0.
- [ ] `grep -n "route.params.slug" frontend/src/views/admin/TrackEditorView.vue frontend/src/views/admin/SubjectEditorView.vue frontend/src/views/admin/AdminBookEditorView.vue frontend/src/views/admin/LessonEditorView.vue` returns only the `isEdit` declaration in each file (`const isEdit = computed(() => !!route.params.slug)`), and the `storedSlug` initializer (`ref(route.params.slug || '')`).
- [ ] `grep -n "adminApi.update\(Track\|Subject\|Book\|Lesson\)(route" frontend/src/views/admin/` → no matches.
- [ ] `grep -rn "useI18n\|\$t(" frontend/src/views/admin/TrackEditorView.vue frontend/src/views/admin/SubjectEditorView.vue frontend/src/views/admin/AdminBookEditorView.vue frontend/src/views/admin/LessonEditorView.vue` → no matches (you did not add i18n plumbing).
- [ ] `git status --short -- . ':!plans'` lists only the in-scope files (see "Scope").
- [ ] `git diff --stat 14050e16 -- backend/` is empty (no backend edits).
- [ ] No commit was pushed (`git status` shows branch ahead by N commits only locally; you did not run `git push`).

## STOP conditions

Stop and report back (do not improvise) if:

- Any "Current state" excerpt does not match the live file (drift). Report which file and line.
- Step 0 baseline fails (`npm test -- --run` or `npm run build` on the untouched tree).
- `npm install -D jsdom@^25` fails, or the test harness cannot mount a view after two attempts (e.g. missing alias or Pinia error). Do not switch to a different test framework.
- A fix seems to require changing the backend, `api/admin.js`, `EmptyState.vue`, or `BlockEditor.vue`. Those are out of scope.
- Verification for a step fails twice after a reasonable fix attempt.
- You discover the assumption "the same component instance is kept after `router.replace` on create, so `onMounted` does not rerun" is false. Check this by reading `frontend/src/router/index.js` around lines 145–160 (are the create and edit routes different records?). If they are different records under the same parent, the component may be remounted: that is still fine with `storedSlug` (it reinitializes from `route.params.slug`), so report it but continue.
- The fix requires a second PATCH per save or a new endpoint.
- A test asserts that the form exists after a successful load but the form does not render: check `v-else` ordering before changing the test.

## Maintenance notes

- **i18n gap (deferred, not fixed here)**: these four editors and the other admin views hardcode English. `.ux-profile.md` and C-I18N require EN/AR/SW. Fixing that is a separate plan covering `frontend/src/i18n/*.json` for all admin views.
- **Same bug class elsewhere**: other admin editors/views may follow the same "`try/finally` with no `catch`" pattern. Not audited here. Recommend a follow-up audit.
- **Reviewer should scrutinize**: (1) the create path in each view, which must call `adoptSlug(created?.slug)`; (2) that `loadError` is checked in `save()` and in the header button; (3) that no `route.params.slug` remains in an API call; (4) that the Lesson `listSubjects` `.catch(() => [])` does not hide a real error from the user (it leaves the picker empty; the lesson still saves because `subject_slug` comes from the loaded form).
- **Backend follow-up (not needed for this plan)**: track, subject and book PATCH do not record slug redirects, unlike lesson. Renames break old admin bookmarks. Out of scope.
- **Note on `jsdom`**: it is added only as a devDependency for the component tests. If the team already standardizes on a different DOM environment, swap it in the test file header and the `package.json` entry; the tests themselves do not depend on jsdom specifics.
