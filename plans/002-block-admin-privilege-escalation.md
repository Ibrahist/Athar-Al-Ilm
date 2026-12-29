# Plan 002: Block privilege escalation through the admin user and role APIs

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, report back to the orchestrator. Do
> NOT create or edit `plans/README.md`: this repo has no plans index yet and
> the orchestrator maintains status.
>
> **Drift check (run first)**: `git diff --stat 14050e16..HEAD -- backend/apps/users backend/apps/common/permissions.py`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition. (At plan time the working tree was
> clean and HEAD was `14050e16`.)

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (intentional behaviour change: a `users`-section holder can no longer act on accounts holding sections they do not hold)
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `14050e16`, 2026-12-29

## Why this matters

The admin panel's user and role endpoints only check that the caller holds the
`users` or `roles` section. They do not check *what* the caller is changing.
Any `users` holder can make themselves `admin` (which grants every section,
including the superadmin-only integrations keys), or reset the password of an
existing admin and log in as them. A `roles` holder can edit their own custom
role to add `users`, then use it to reach the first case. Closing this keeps
`admin` a real superadmin role and stops lateral and vertical escalation
between section holders.

## Current state

Files and roles:

- `backend/apps/users/admin_views.py` — all admin user/role endpoints (365 lines). Only file with mutations to change, besides tests.
- `backend/apps/users/models.py` — `Role` document (`name`, `sections`, `is_system`), `User.role` (a role name string), `User.get_sections()`, and `_SYSTEM_ROLE_SECTIONS` fallbacks for `admin`/`scholar`/`author`/`learner`. `admin` always resolves to every section.
- `backend/apps/common/permissions.py` — `SECTIONS` list, `section_required(section)`, `any_section_required([...])`, and `admin_role_required()` (passes only when `user.role == 'admin'`). **Do not change this file**; it is used by `apps/integrations/views.py`.
- `backend/apps/users/urls.py` — mounts under `/api/v1/auth/` (see `backend/config/urls.py:13`), so admin routes are `/api/v1/auth/admin/...`.
- `backend/apps/users/tests.py` — MongoEngine + pytest-django tests; `client` fixture is `APIClient`; autouse `clean_test_users` deletes `@example.com` users after each test.

Every user/role mutation in `backend/apps/users/` (verified by reading all of
`admin_views.py`, `views.py`, `serializers.py`, `models.py`, `management/commands/`):

| Path | Mutation | Permission today | Problem |
|---|---|---|---|
| `AdminUserDetailView.patch` (`admin_views.py:170`) | `role`, `is_active` | `users` | Any `users` holder can set `role='admin'` on anyone, including self; can demote an admin; can deactivate an admin. |
| `AdminUserDetailView.delete` (`admin_views.py:202`) | delete user | `users` | Can delete an admin (only self-delete and "last Users-holder" are blocked). |
| `AdminUserPasswordView.post` (`admin_views.py:217`) | set password | `users` | Can reset an admin's or a `roles` holder's password and take over the account. |
| `RoleListView.post` (`admin_views.py:301`) | create role with `sections` | `roles` (checked inline) | Accepts any `sections`, including `users`. |
| `RoleDetailView.patch` (`admin_views.py:329`) | `label`, `description`, `sections` | `roles` | Can add any section (incl. `users`) to a custom role they hold — then assign themselves `admin` via the path above. Also can edit a role that others hold. |
| `RoleDetailView.delete` (`admin_views.py:344`) | delete unused role | `roles` | Can delete a role whose sections they do not hold. |

Not vulnerable (verified, do not change): `ProfileView.patch` in
`backend/apps/users/views.py:238` only writes `full_name` and `profile`;
`UserProfileSerializer` has `role` as `read_only`; `RegisterView` never sets
`role` (it is `learner` by default); Google login creates `learner` and "never
copy role or sections from the token" (`views.py:182`). There is **no**
create-user or bulk endpoint in `admin_views.py` or `views.py`; the only
mutations are the six rows above plus `set_role` (a management command that
needs server shell access — out of scope).

Key excerpts as they exist today (`backend/apps/users/admin_views.py`):

```python
# admin_views.py:177-188  (PATCH role — no check on WHO may assign WHICH role)
        if 'role' in request.data:
            new_role = (request.data['role'] or '').strip()
            if not _role_is_valid(new_role):
                return Response({'role': 'Unknown role.'}, status=status.HTTP_400_BAD_REQUEST)
            # Guard: don't strip the last admin's access by reassigning them.
            losing_users = 'users' in u.get_sections() and 'users' not in (
```

```python
# admin_views.py:301-303  (role create — only the 'roles' section is checked)
    def post(self, request):
        if 'roles' not in request.user.get_sections():
            return Response({'detail': 'You do not have access to manage roles.'}, status=status.HTTP_403_FORBIDDEN)
```

```python
# admin_views.py:320-342  (role edit — any sections accepted on a non-system role)
        if role.is_system:
            return Response({'detail': 'Built-in roles cannot be edited.'}, status=status.HTTP_403_FORBIDDEN)
        if 'label' in request.data:
            ...
        if 'sections' in request.data:
            role.sections = _clean_sections(request.data['sections'])
```

```python
# admin_views.py:59-60  (`admin` is always a valid role name)
def _role_is_valid(name):
    return bool(Role.objects(name=name).first()) or name in _SYSTEM_ROLE_SECTIONS
```

Existing constraints to preserve: last-Users-holder guards (`admin_views.py:182-187`, `195-196`, `208-209`) and self-deactivate/self-delete 400s (`193-194`, `206-207`). They must keep returning 400 in their current cases.

Repo conventions:
- Commits: conventional style seen in `git log` (`feat(ux): ...`, `chore(ux): ...`, `docs: ...`). Use `fix(users): ...`.
- Errors in this module return `Response({'<field or detail>': msg}, status=...)`. Match it.
- Tests: pytest functions/classes in `backend/apps/users/tests.py`, `@pytest.mark.django_db` on classes, `client.post(..., format='json')`. Model on `TestGoogleSignIn` in the same file.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Start disposable Mongo | `docker run -d --rm --name athar-plan002-mongo -p 27018:27017 mongo:7.0` | prints a container id, exit 0 |
| Mongo up check | `docker ps --filter name=athar-plan002-mongo --format '{{.Status}}'` | output starts with `Up` |
| Run users tests | see "Test environment" below | all pass (exit 0) |
| Run one class | same command plus `-k TestAdminPrivilegeEscalation` | see step verifications |
| Scope check | `git status --short -- . ':!plans'` | only the two in-scope files listed |

### Test environment (READ BEFORE RUNNING ANY TEST)

> **WARNING — disposable database only.** Local pytest uses the configured
> `MONGO_DB_NAME`, and the existing test cleanup **deletes records**
> (`clean_test_users` deletes `User` docs with `@example.com`; `Role` cleanup
> in this plan deletes `test-*` roles). Run tests ONLY against the disposable
> container below, with `MONGO_HOST=localhost` and `MONGO_PORT=27018`. Never
> run them against a host or database from `backend/.env`, a Contabo host, or
> any name that is not `athar_plan002_disposable`. Do not `source` or print
> `.env` files. Environment variables override `.env` (python-decouple), so the
> explicit variables below are what count. If `docker` is not available, STOP.

Redis: `CACHES` uses Redis at `REDIS_URL` (default `redis://localhost:6379/0`)
and `conftest.py` calls `cache.clear()` before each test. CI runs no Redis
service. If the run fails with a Redis `ConnectionError`, start a disposable
one with `docker run -d --rm --name athar-plan002-redis -p 6379:6379 redis:7`
and then re-run; if that is not possible, STOP.

The exact test command (use it verbatim, from `backend/`):

```bash
cd "/Users/swalehbaassas/AIO Devs/Athar Alilm/backend" && \
SECRET_KEY=plan002-local-only DEBUG=True \
DJANGO_SETTINGS_MODULE=config.settings.development \
MONGO_HOST=localhost MONGO_PORT=27018 MONGO_DB_NAME=athar_plan002_disposable \
MONGO_USERNAME= MONGO_PASSWORD= \
pytest apps/users/tests.py --tb=short -q
```

Add `-k TestAdminPrivilegeEscalation` to run only the new class.

## Scope

**In scope** (the only files you should modify):
- `backend/apps/users/admin_views.py`
- `backend/apps/users/tests.py`

**Out of scope** (do NOT touch, even though they look related):
- `backend/apps/common/permissions.py` — `admin_role_required` is used by `apps/integrations`; changing it changes integrations access. Use its semantics via `_is_superadmin` in `admin_views.py` instead.
- `backend/apps/users/models.py` — do not change the `Role`/`User` schema or `get_sections()`; no migration is needed.
- `backend/apps/users/views.py`, `serializers.py`, `management/commands/set_role.py` — verified not part of the bug; `set_role` needs shell access and is a deliberate operator tool.
- `backend/apps/features/`, `backend/apps/integrations/` — other admin surfaces; flagged for a later plan, not this one.
- `frontend/` — the UI may show errors differently; do not change the UI in this plan.
- `plans/` — do not create or edit any file here.

## Git workflow

- Branch: `fix/block-admin-privilege-escalation` (create from `main`/current HEAD; `git switch -c fix/block-admin-privilege-escalation`).
- Commit: one commit for the test step (`test(users): cover admin privilege escalation paths`) and one for the fix (`fix(users): block admin role and section escalation in admin API`). Use the message style from `git log`.
- Do NOT push, open a PR, or touch `origin`/`upstream` unless the operator explicitly asks.

## Steps

### Step 0: Baseline — the existing users tests are green on a disposable Mongo

1. Start the disposable Mongo container (command table above). Verify `docker ps` shows `Up`.
2. Run the exact test command from "Test environment" (no `-k`).

**Verify**: exit 0, summary like `N passed`, no errors. If any existing test fails before you changed anything, STOP and report the failing test names — the baseline is broken and this plan cannot be judged.

### Step 1: Write the failing tests first

Edit `backend/apps/users/tests.py`.

1a. Change the import line `from .models import User` to:

```python
from apps.common.permissions import SECTIONS
from .models import User, Role
```

1b. Append this code at the end of the file. It adds helpers, a fixture that
creates actors and targets, and the test class.

```python


def _make_user(email, username, role):
    u = User(email=email, username=username, role=role, is_verified=True, is_active=True)
    u.set_password('strongpass123')
    u.save()
    return u


@pytest.fixture
def escalation_world():
    Role(name='test-users-only', label='Users only', sections=['users']).save()
    Role(name='test-roles-only', label='Roles only', sections=['roles']).save()
    Role(name='test-unused', label='Unused', sections=['users']).save()
    Role(name='test-everything', label='Everything', sections=list(SECTIONS)).save()
    world = {
        'users_actor': _make_user('esc-users@example.com', 'esc_users', 'test-users-only'),
        'roles_actor': _make_user('esc-roles@example.com', 'esc_roles', 'test-roles-only'),
        'everything_actor': _make_user('esc-every@example.com', 'esc_every', 'test-everything'),
        'admin_actor': _make_user('esc-super@example.com', 'esc_super', 'admin'),
        'admin_target': _make_user('esc-admin@example.com', 'esc_admin', 'admin'),
        'learner': _make_user('esc-learner@example.com', 'esc_learner', 'learner'),
        'roles_target': _make_user('esc-rt@example.com', 'esc_rt', 'test-roles-only'),
    }
    yield world
    Role.objects(name__startswith='test-').delete()


def _patch_user(client, actor, target, data):
    client.force_authenticate(user=actor)
    return client.patch(f'/api/v1/auth/admin/users/{target.id}/', data, format='json')


def _delete_user(client, actor, target):
    client.force_authenticate(user=actor)
    return client.delete(f'/api/v1/auth/admin/users/{target.id}/')


def _reset_password(client, actor, target, password='newpassword1'):
    client.force_authenticate(user=actor)
    return client.post(f'/api/v1/auth/admin/users/{target.id}/password/', {'password': password}, format='json')


@pytest.mark.django_db
class TestAdminPrivilegeEscalation:

    def test_users_holder_cannot_self_assign_admin(self, client, escalation_world):
        w = escalation_world
        response = _patch_user(client, w['users_actor'], w['users_actor'], {'role': 'admin'})
        assert response.status_code == 403
        w['users_actor'].reload()
        assert w['users_actor'].role == 'test-users-only'

    def test_users_holder_cannot_assign_admin_to_other(self, client, escalation_world):
        w = escalation_world
        response = _patch_user(client, w['users_actor'], w['learner'], {'role': 'admin'})
        assert response.status_code == 403
        w['learner'].reload()
        assert w['learner'].role == 'learner'

    def test_users_holder_cannot_demote_admin(self, client, escalation_world):
        w = escalation_world
        response = _patch_user(client, w['users_actor'], w['admin_target'], {'role': 'learner'})
        assert response.status_code == 403
        w['admin_target'].reload()
        assert w['admin_target'].role == 'admin'

    def test_users_holder_cannot_deactivate_admin(self, client, escalation_world):
        w = escalation_world
        response = _patch_user(client, w['users_actor'], w['admin_target'], {'is_active': False})
        assert response.status_code == 403
        w['admin_target'].reload()
        assert w['admin_target'].is_active is True

    def test_users_holder_cannot_delete_admin(self, client, escalation_world):
        w = escalation_world
        response = _delete_user(client, w['users_actor'], w['admin_target'])
        assert response.status_code == 403
        assert User.objects(id=w['admin_target'].id).count() == 1

    def test_users_holder_cannot_reset_admin_password(self, client, escalation_world):
        w = escalation_world
        response = _reset_password(client, w['users_actor'], w['admin_target'])
        assert response.status_code == 403
        w['admin_target'].reload()
        assert w['admin_target'].check_password('strongpass123')

    def test_users_holder_cannot_reset_roles_holder_password(self, client, escalation_world):
        w = escalation_world
        response = _reset_password(client, w['users_actor'], w['roles_target'])
        assert response.status_code == 403
        w['roles_target'].reload()
        assert w['roles_target'].check_password('strongpass123')

    def test_users_holder_cannot_grant_sections_they_lack(self, client, escalation_world):
        w = escalation_world
        response = _patch_user(client, w['users_actor'], w['learner'], {'role': 'test-roles-only'})
        assert response.status_code == 403
        w['learner'].reload()
        assert w['learner'].role == 'learner'

    def test_only_admin_can_assign_admin_role(self, client, escalation_world):
        w = escalation_world
        response = _patch_user(client, w['everything_actor'], w['learner'], {'role': 'admin'})
        assert response.status_code == 403
        w['learner'].reload()
        assert w['learner'].role == 'learner'

    def test_roles_holder_cannot_create_role_with_users_section(self, client, escalation_world):
        client.force_authenticate(user=escalation_world['roles_actor'])
        response = client.post('/api/v1/auth/admin/roles/', {'name': 'test-escalate', 'sections': ['users']}, format='json')
        assert response.status_code == 403
        assert Role.objects(name='test-escalate').count() == 0

    def test_roles_holder_cannot_add_section_to_own_role(self, client, escalation_world):
        role = Role.objects(name='test-roles-only').first()
        client.force_authenticate(user=escalation_world['roles_actor'])
        response = client.patch(f'/api/v1/auth/admin/roles/{role.id}/', {'sections': ['roles', 'users']}, format='json')
        assert response.status_code == 403
        role.reload()
        assert role.sections == ['roles']

    def test_roles_holder_cannot_delete_role_it_cannot_grant(self, client, escalation_world):
        role = Role.objects(name='test-unused').first()
        client.force_authenticate(user=escalation_world['roles_actor'])
        response = client.delete(f'/api/v1/auth/admin/roles/{role.id}/')
        assert response.status_code == 403
        assert Role.objects(name='test-unused').count() == 1

    def test_roles_holder_can_still_edit_role_within_own_sections(self, client, escalation_world):
        role = Role.objects(name='test-roles-only').first()
        client.force_authenticate(user=escalation_world['roles_actor'])
        response = client.patch(f'/api/v1/auth/admin/roles/{role.id}/', {'label': 'Renamed', 'sections': ['roles']}, format='json')
        assert response.status_code == 200

    def test_admin_can_assign_admin_role(self, client, escalation_world):
        w = escalation_world
        response = _patch_user(client, w['admin_actor'], w['learner'], {'role': 'admin'})
        assert response.status_code == 200
        w['learner'].reload()
        assert w['learner'].role == 'admin'

    def test_admin_can_reset_admin_password(self, client, escalation_world):
        w = escalation_world
        response = _reset_password(client, w['admin_actor'], w['admin_target'])
        assert response.status_code == 200
```

**Verify**: `... pytest apps/users/tests.py -k TestAdminPrivilegeEscalation -q` (exact command in "Test environment", with the `-k` added) → **12 failed, 3 passed** (exit 1). The 3 passing tests must be exactly `test_roles_holder_can_still_edit_role_within_own_sections`, `test_admin_can_assign_admin_role`, `test_admin_can_reset_admin_password` (they document behaviour that must not regress). If the failing count differs, STOP and report the names — the excerpts in "Current state" may not match.

Commit: `git add backend/apps/users/tests.py && git commit -m "test(users): cover admin privilege escalation paths"`.

### Step 2: Add the authorization helpers to `admin_views.py`

Edit `backend/apps/users/admin_views.py`. Insert these functions directly after
`_get_user` (after the existing line `return None` at `admin_views.py:67`, before
the `# ── Users ──` comment):

```python
def _is_superadmin(user):
    return getattr(user, 'role', None) == 'admin'


def _role_sections(name):
    """Sections a role name grants, resolved the same way User.get_sections does."""
    if name == 'admin':
        return set(SECTIONS)
    role = Role.objects(name=name).first()
    if role:
        return set(role.sections or [])
    return set(_SYSTEM_ROLE_SECTIONS.get(name, []))


def _can_grant(actor, sections):
    """Only hand out sections the actor holds (superadmin may grant anything)."""
    return _is_superadmin(actor) or set(sections) <= set(actor.get_sections())


def _can_manage_user(actor, target):
    """Admin accounts are superadmin-only. Other accounts can be managed only if
    they hold no section the actor lacks (so a Users holder cannot reach a Roles holder)."""
    if _is_superadmin(actor):
        return True
    if target.role == 'admin':
        return False
    return set(target.get_sections()) <= set(actor.get_sections())
```

Do not import `admin_role_required`; the helper `_is_superadmin` uses the same rule (`role == 'admin'`).

**Verify**: `cd backend && python -c "import ast,sys; ast.parse(open('apps/users/admin_views.py').read()); print('ok')"` → prints `ok`.

Commit is NOT made yet (fix is in the next steps).

### Step 3: Guard the user endpoints

3a. `AdminUserDetailView.patch`. Replace the start of the method body from
`is_self = ...` through the start of the `'role'` branch. The result must read:

```python
        is_self = str(u.id) == str(request.user.id)
        if not _can_manage_user(request.user, u):
            return Response({'detail': 'You cannot modify this account.'}, status=status.HTTP_403_FORBIDDEN)

        if 'role' in request.data:
            new_role = (request.data['role'] or '').strip()
            if not _role_is_valid(new_role):
                return Response({'role': 'Unknown role.'}, status=status.HTTP_400_BAD_REQUEST)
            if new_role == 'admin' and not _is_superadmin(request.user):
                return Response({'role': 'Only an admin can assign the admin role.'}, status=status.HTTP_403_FORBIDDEN)
            if not _can_grant(request.user, _role_sections(new_role)):
                return Response({'role': 'You cannot assign a role with sections you do not hold.'}, status=status.HTTP_403_FORBIDDEN)
            # Guard: don't strip the last admin's access by reassigning them.
```

Keep the existing `losing_users = ...`, its 400 return, and `u.role = new_role` unchanged after that comment. Keep the `is_active` block unchanged.

3b. `AdminUserDetailView.delete`. Immediately after the self-delete check
(`'You cannot delete your own account.'`), add:

```python
        if not _can_manage_user(request.user, u):
            return Response({'detail': 'You cannot delete this account.'}, status=status.HTTP_403_FORBIDDEN)
```

3c. `AdminUserPasswordView.post`. Immediately after the 404 check, before
`password = request.data.get(...)`, add:

```python
        if not _can_manage_user(request.user, u):
            return Response({'detail': 'You cannot reset this password.'}, status=status.HTTP_403_FORBIDDEN)
```

**Verify**: `cd backend && ... pytest apps/users/tests.py -k "users_holder or only_admin or admin_can" -q` (exact command with `-k` as shown) → the user-endpoint tests pass: `test_users_holder_cannot_*` (7 tests: self_assign, assign_to_other, demote, deactivate, delete, reset_admin_password, reset_roles_holder_password), `test_users_holder_cannot_grant_sections_they_lack`, `test_only_admin_can_assign_admin_role`, `test_admin_can_assign_admin_role`, `test_admin_can_reset_admin_password` all PASS. Role-endpoint tests are still expected to fail until Step 4.

### Step 4: Guard the role endpoints

4a. `RoleListView.post`. Immediately before `role = Role(` (after the name
checks), add:

```python
        requested = _clean_sections(request.data.get('sections'))
        if not _can_grant(request.user, requested):
            return Response({'sections': 'You cannot grant sections you do not hold.'}, status=status.HTTP_403_FORBIDDEN)
```

and change `sections=_clean_sections(request.data.get('sections')),` inside the
`Role(...)` call to `sections=requested,`.

4b. `RoleDetailView.patch`. Immediately after the `is_system` 403 check, add:

```python
        if not _can_grant(request.user, role.sections or []):
            return Response({'detail': 'You cannot edit a role that grants sections you do not hold.'}, status=status.HTTP_403_FORBIDDEN)
        if 'sections' in request.data and not _can_grant(request.user, _clean_sections(request.data['sections'])):
            return Response({'sections': 'You cannot grant sections you do not hold.'}, status=status.HTTP_403_FORBIDDEN)
```

4c. `RoleDetailView.delete`. Immediately after the `is_system` 403 check, add:

```python
        if not _can_grant(request.user, role.sections or []):
            return Response({'detail': 'You cannot delete a role that grants sections you do not hold.'}, status=status.HTTP_403_FORBIDDEN)
```

**Verify**: `cd backend && ... pytest apps/users/tests.py -k TestAdminPrivilegeEscalation -q` → **all 15 pass**, exit 0.

### Step 5: Full users suite, then the whole backend suite

1. `pytest apps/users/tests.py -q` (exact command) → exit 0; the count equals Step 0's count plus 15.
2. Whole backend, same environment (it also covers the integrations admin_role tests):
   `cd backend && ... pytest --tb=short -q` (same env vars; run from `backend/` with no file arg, as CI does) → exit 0.

**Verify**: both exit 0. If an unrelated test that calls admin endpoints fails (e.g. a test expecting a non-superadmin to set `admin`), STOP and report it; do not edit that test to make it pass.

### Step 6: Scope check and commit

1. `git status --short -- . ':!plans'` → only `M backend/apps/users/admin_views.py` and `M backend/apps/users/tests.py` (no `??` files — remove any `.pytest_cache` only if it was not there before; it is gitignored in most repos, so usually nothing shows).
2. Re-run the grep below to confirm every mutating handler in `admin_views.py` now has a guard:
   `grep -n "_can_manage_user\|_can_grant\|_is_superadmin" backend/apps/users/admin_views.py`
   → matches on the function definitions and in: `AdminUserDetailView.patch`, `AdminUserDetailView.delete`, `AdminUserPasswordView.post`, `RoleListView.post`, `RoleDetailView.patch` (two calls), `RoleDetailView.delete`. At least 10 matching lines in total.
3. Commit: `git add backend/apps/users/admin_views.py && git commit -m "fix(users): block admin role and section escalation in admin API"`.

**Verify**: `git log --oneline -2` → top commit is the fix, below it the test commit.

Then stop the disposable containers:
`docker stop athar-plan002-mongo athar-plan002-redis` (ignore "no such container" for redis if you did not start it).

## Test plan

Model after `TestGoogleSignIn` in `backend/apps/users/tests.py` (same file,
same `client` fixture and `@pytest.mark.django_db` class style). Actors are
created with `_make_user` and authenticated with `client.force_authenticate`,
so no JWT is needed.

Test cases (all in `TestAdminPrivilegeEscalation`, 15 total), grouped:

- **Users holder vs. admin accounts**: self-assign `admin`; demote an admin; deactivate an admin; delete an admin; reset an admin's password. Each must return 403 and leave the DB unchanged.
- **Users holder vs. other accounts**: assign `admin` to a learner; reset a Roles holder's password; assign a role whose sections the actor lacks. 403, unchanged.
- **Admin role gate**: a role holding *every* section (`test-everything`) still cannot assign `admin`. 403.
- **Roles holder vs. role CRUD**: create a role with `users`; add `users` to own role; delete a role with sections it lacks. 403, unchanged.
- **Positive regressions**: a roles holder can still edit its own role within its own sections (200); an admin can assign `admin` (200) and reset an admin password (200).

Verification: `pytest apps/users/tests.py -k TestAdminPrivilegeEscalation -q` →
before Step 2, 12 failed / 3 passed; after Step 4, 15 passed. Full users file and
full backend suite → exit 0.

Not tested, deliberately: integrations views (untouched), frontend.

## Done criteria

Machine-checkable. ALL must hold:

- [ ] Step 0 baseline was green before any edit (recorded test count).
- [ ] `pytest apps/users/tests.py -k TestAdminPrivilegeEscalation -q` → 15 passed, exit 0.
- [ ] `pytest apps/users/tests.py -q` → exit 0, count = baseline + 15.
- [ ] `pytest --tb=short -q` run from `backend/` → exit 0.
- [ ] `grep -n "_can_manage_user\|_can_grant" backend/apps/users/admin_views.py` shows the guard in all six handlers listed in Step 6.2.
- [ ] `git status --short -- . ':!plans'` after commits shows nothing modified and nothing untracked outside the two in-scope files.
- [ ] `git diff 14050e16 --stat` lists exactly `backend/apps/users/admin_views.py` and `backend/apps/users/tests.py`.
- [ ] `backend/apps/common/permissions.py` and `backend/apps/users/models.py` unchanged (`git diff 14050e16 -- backend/apps/common/permissions.py backend/apps/users/models.py` is empty).
- [ ] `plans/` untouched; no `plans/README.md` created.
- [ ] Tests were run only against `MONGO_DB_NAME=athar_plan002_disposable` on `localhost:27018`.

## STOP conditions

Stop and report back (do not improvise) if:

- Any excerpt in "Current state" does not match the file (drift). Quote the live lines in your report.
- Step 0 baseline is red before you have edited anything.
- Step 1 does not produce exactly 12 failing / 3 passing, or a passing test is one of the 12 expected failures.
- Any `admin_views.py` guard needs a change in `permissions.py`, `models.py`, `views.py`, or an out-of-scope file to work.
- A verification fails twice after a reasonable fix attempt.
- A test that is not in `TestAdminPrivilegeEscalation` fails after Step 3 or Step 4 (it means an existing behaviour contract changed — report the test name; do not edit the old test).
- The configured environment would point the tests at a non-disposable database (e.g. `MONGO_HOST` or `MONGO_DB_NAME` in the environment is not the values in the test command), or Docker is unavailable. Do not run tests in that case.
- You feel the need to add a DB migration, change the `Role`/`User` schema, or change `get_sections()`. That is out of scope.
- You are tempted to stop a superadmin (`role == 'admin'`) from doing something. Superadmin bypasses every new check by design; if a superadmin path fails, that is a bug in the helper — report it.

## Maintenance notes

- **Intentional behaviour change for reviewers to scrutinise**: `_can_manage_user` means a `users` holder who lacks `curriculum`/`analytics` etc. can no longer deactivate, delete, or reset the password of a scholar/author account. This is the price of blocking the Roles-holder takeover. If the product owner wants "Users holders manage everyone except admins" instead, change only `_can_manage_user`'s last `return` (and add a test) — confirm before merging.
- `_can_grant` is the rule to reuse for any future admin endpoint: a caller may only create, edit, delete, or assign things whose section set is a subset of their own. `admin` is the only exception.
- `set_role` (management command) bypasses all of this by design; it requires server shell access. Keep it that way.
- Deferred (not in this plan): peers with the same sections can still deactivate/delete each other (last-holder guard only); `apps/features/` and `apps/integrations/` admin endpoints were not audited against the same rule; no audit log is written for role changes.
- Reviewer focus: the `_can_grant` call in `RoleDetailView.patch` checks the role's *current* sections as well as the requested ones — both are required so a roles holder cannot edit a role that already grants more than they hold.
