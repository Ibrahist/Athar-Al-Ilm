# Plan 006: Make a typical production deploy skip the SSG rebuild when nothing it depends on changed

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. Do not deploy, do not SSH to the server, do not
> run `docker` on the server, do not commit or push unless the operator told
> you to. When done, update the status row for this plan in `plans/README.md`
> if that file exists — unless a reviewer dispatched you and told you they
> maintain the index. (At commit `14050e16` `plans/README.md` does not exist; do
> not create it.)
>
> **Drift check (run first)**: `git diff --stat 14050e16..HEAD -- .github/workflows/deploy.yml frontend/Dockerfile docker-compose.prod.yml deploy/contabo/ backend/apps/common/tasks.py backend/config/rebuild.py frontend/vite.config.js frontend/src/ssg/includedRoutes.js`
> If any of these changed since this plan was written, compare the "Current
> state" excerpts against the live files before proceeding; on a mismatch,
> treat it as a STOP condition.
>
> **Dependency**: `plans/001-reliable-deploy-backup-rollback.md` touches the
> same `script:` block of `.github/workflows/deploy.yml` and moves deploy logic
> into a new `deploy/contabo/remote-deploy.sh`. Plan 001 must be merged first.
> If `deploy/contabo/remote-deploy.sh` exists, apply Step 1 to that file's
> `CACHEBUST` line instead of the `deploy.yml` script block (see Step 1).

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: MED (Step 1 changes when the prerendered frontend is rebuilt; a
  content change that does not trigger a dispatch can leave pages stale until
  the next frontend/backend change. Mitigation is in Step 1.)
- **Depends on**: plans/001-reliable-deploy-backup-rollback.md
- **Category**: perf
- **Planned at**: commit `14050e16`, 2026-12-29

## Measurements

Source of every number: the two job logs saved at
`/private/var/folders/00/g31_l8v91fs5fhjw7_lxt2v80000gn/T/opencode/deploy-fail.log`
(run 44585563519, commit `14050e16`, 2026-11-19) and `deploy-ok.log` (run
43996248604, commit `0679863`, 2026-11-17), plus `gh run list` wall-clock
durations. "Measured" = read directly from log timestamps or the Vite/vite-ssg
output. "Estimated" = derived or assumed; not timed.

**Whole pipeline (wall clock, `gh run list`, deploy.yml)**
- Successful push runs: 159 s (`0679863`), 160 s (`13389b1`), 176 s (`2037b98`), 126 s (`57a8dc5`), 139 s, 150 s; one run 262 s (queued behind `concurrency: deploy`). Measured.
- Failed run 44585563519: 124 s. Measured.

**CI jobs (run in parallel; deploy waits for both)**
- Backend tests: pip install ≈ 5 s (cached wheels), `pytest` 69 passed in 3.51 s, job ≈ 26 s (fail log 18:13:52 → 18:14:18). Measured.
- Frontend build check (`.github/workflows/deploy.yml` job `frontend-build`): `npm ci` ≈ 5 s, `vite build` client 4.8 s, SSR 1.0 s, sitemap 1.1–1.5 s, SSG render of 118 pages 10.6–16.5 s; job ≈ 32–37 s. Measured.
- Gap from end of CI to start of server command: ≈ 8–17 s (runner + ssh-action container). Estimated from log timestamps.

**Server step "Deploy on server" (`appleboy/ssh-action`), 79 s (fail) and 97 s (ok). Measured from log timestamps:**

| Phase | Fail run | Ok run | Basis |
|---|---|---|---|
| `git pull` | ≈ 1 s ("Already up to date") | ≈ 4 s (01:32:35 → 01:32:39) | Measured |
| `compose build --pull`: base-image metadata | ≈ 3–7 s | ≈ 3–7 s | Estimated (`#6 DONE 3.3s` lines; not separable) |
| `compose build` `frontend` `RUN npm run build` (CACHEBUST busts this layer) | **68.6 s** | **64.9 s** | Measured (BuildKit `DONE`) |
| `compose build` other services (backend, celery, nginx) | cached, ≈ 0–2 s | cached, ≈ 0–2 s | Measured (`CACHED` lines) |
| `compose build` frontend image export | ≈ 1 s | ≈ 5 s | Measured |
| `compose up -d --remove-orphans` | fails here (see below) | ≈ 15 s, of which ≈ 11.6 s is a single stop wait (see below) | Measured |
| `docker image prune -f` | < 1 s | < 1 s (`Total reclaimed space: 0B`) | Measured |

**Inside the frontend `RUN npm run build` (Docker, on the server), fail run, vite-ssg clock:**

| Phase | Server (Docker, fail run) | Runner (CI, same commit) | Basis |
|---|---|---|---|
| Startup before "building for production" | 6.4 s | 0.9 s | Measured |
| Client bundle (`vite build`) transform + write | **32.1 s** (455 modules; transform 24.2 s) | 4.8 s | Measured |
| SSR bundle | 6.4 s | 1.0 s | Measured |
| Sitemap fetch (`[ssg] sitemap → 118 routes`) | 1.3 s | 1.1 s | Measured |
| Render 118 pages (`concurrency: 4`) | **21.9 s** | 10.6 s | Measured |

Ok-run (server, same layout): client 24.1 s, SSR 4.4 s, sitemap 0.9 s, render 23.4 s (runner: 4.6 s, 0.9 s, 1.5 s, 16.5 s). The client-bundle gap (≈ 5×) and the render gap (≈ 2×) reproduce across both runs. Measured.

**What the server render is waiting on**: `onServerPrefetch` fetches the live API at build time (`frontend/src/stores/ssrData.js` comment; `vite.config.js` `ssgOptions.concurrency: 4`). Whether render time is network-bound or CPU-bound is NOT measured. Hypothesis only.

**Why the client bundle is ~5× slower on the server**: NOT determined. Same source, same Vite, same module count order of magnitude; the server runs the build inside Docker on the Contabo host (overlayfs, host CPU). Hypothesis only. Confirm before acting on it (Step 4 is the measurement).

**Container stop gap in `up -d`**: in the ok run, `tadabbur_backend` and `tadabbur_celery` were "Recreate"d at 01:33:57.4 and "Recreated" at 01:34:09.1 and 01:34:09.3 — about 11.6 s. The frontend and nginx recreates took ≈ 1 s each. Measured gap. Hypothesis for cause: backend `command` is `sh -c "... && gunicorn ..."` (`docker-compose.prod.yml:32`), so `sh` is PID 1 and does not forward SIGTERM; Docker then waits its default 10 s before SIGKILL. Celery (`docker-compose.prod.yml:48`) may also wait on warm shutdown. Not yet verified.

**Why the failed run failed (not speed, but it burns time)**: `up -d` in run 44585563519 stopped with `Error when allocating new name: Conflict. The container name "/tadabbur_backend" is already in use by container "56653a5cb037…"`. A stale container from an earlier interrupted run exists on the server. Plan 001 owns this. Not fixed here.

**Content-save path**: `backend/config/rebuild.py` `schedule_rebuild()` debounces 120 s, then `backend/apps/common/tasks.py` `dispatch_frontend_rebuild` POSTs `workflow_dispatch` to `deploy.yml`. So every published content change runs the full pipeline (backend tests, frontend build, server build with a forced SSG rebuild) and waits 120 s first. Estimated end-to-end: 120 s + ~150 s ≈ 4.5 min, plus queue time behind `concurrency: deploy`. The dispatch is not a separate fast path. Estimated, not timed.

**Manual paths (not measured — no server access)**
- `deploy/contabo/deploy-tadabbur.sh` line 32: `docker compose -f docker-compose.prod.yml up -d --build`. No `--pull`, no `CACHEBUST`, no tests. Frontend layer is cached unless it changed, so it is fast, but it can ship a stale prerender after a content-only change. Cost: ≈ the server build with cache hits. Estimated.
- `deploy/contabo/deploy-muaalem.sh`: `uv venv` + `uv pip install -e ".[engine]"` with librosa/soundfile/numba (CPU torch wheel per the comment) on every run; `systemctl restart muaalem-engine` (model reload on CPU; `TimeoutStartSec=0`); then a wait loop `for i in $(seq 1 90)` × `sleep 10` (≤ 900 s) for engine `/docs`, then app wait `seq 1 60` × `sleep 2` (≤ 120 s). The engine startup hook runs `get_phonetic_search` before serving (`patch-muaalem-serve.py`), which the comment says takes "minutes" on Contabo CPU. Duration NOT measured. Upper bound from the loops alone is ≈ 17 min plus the install and model load. Treat as minutes, not seconds. Estimated.
- `deploy/contabo/deploy-gateway.sh`: scp of two files, systemd restart, `curl` checks. Seconds. Estimated.

## Why this matters

A docs-only or deploy-script-only push currently rebuilds the whole SPA and
re-renders 118 pages on the production server, adding ~65 s to a deploy that
changed nothing the frontend depends on. The reason is the unique
`CACHEBUST` in `.github/workflows/deploy.yml:111`, which is there so a content
change published through the API reaches the prerendered HTML. Making the
cache key depend on whether `frontend/` or `backend/` changed, and keeping a
unique key only for content-triggered dispatches, removes that cost from
most pushes without weakening the sitemap-must-fail rule. A second, smaller
cost is the ~11.6 s container stop wait during `up -d`, which a one-word
change to the backend `command` may remove (Step 2, owner-gated).

## Current state

- `.github/workflows/deploy.yml` (deploy job, script block, lines ~105–115):
  ```
  script: |
    set -e
    cd "${{ secrets.DEPLOY_PATH }}"
    git pull
    # Unique per deploy so the frontend SSG build re-runs against the
    # current sitemap/content instead of reusing a stale cached layer.
    export CACHEBUST=$(date +%s)
    docker compose -f docker-compose.prod.yml build --pull
    docker compose -f docker-compose.prod.yml up -d --remove-orphans
    docker image prune -f
    echo "Deployed $(git rev-parse --short HEAD)"
  ```
  The `ssh` step has no `env:` / `envs:`. `on:` is `push` to `main` plus `workflow_dispatch`.
- `frontend/Dockerfile` (`frontend` build stage):
  ```
  FROM node:20-alpine AS builder
  ...
  COPY package*.json ./
  RUN npm install            # cached unless package*.json changes
  COPY . .
  ...
  ARG SSG_ALLOW_FALLBACK=0   # line 16: Dockerfile default is 0 (no fallback)
  ...
  ARG CACHEBUST=0            # line 22
  RUN echo "cachebust=$CACHEBUST" && npm run build   # line 23
  ```
- `docker-compose.prod.yml` frontend build args (lines ~60–65):
  ```
  CACHEBUST: ${CACHEBUST:-0}
  SSG_ALLOW_FALLBACK: ${SSG_ALLOW_FALLBACK:-1}
  ```
  NOTE: the compose default for `SSG_ALLOW_FALLBACK` is `1`, which overrides the
  Dockerfile default `0` unless the server `.env` sets it. See Step 5 (owner decision).
- `docker-compose.prod.yml:32` backend `command: sh -c "python manage.py migrate --noinput && gunicorn config.wsgi:application ..."`
- `docker-compose.prod.yml:48` celery `command: celery -A celery_app worker --loglevel=info`
- `frontend/src/ssg/includedRoutes.js`: sitemap fetch; with `SSG_ALLOW_FALLBACK` unset/`0` it throws when the sitemap is unreachable, non-200, or yields < `SSG_MIN_ROUTES` (default 10) routes. This is the rule that must keep holding.
- `.github/workflows/ci.yml` (PR only; does not run on push) — its comment says GitHub runner IPs get 403 from the production sitemap. This is why the CI build uses `SSG_ALLOW_FALLBACK: '1'` and why moving the SSG build off the server is NOT a simple change.
- Git history for the scope: only 12 of 47 non-merge commits since 2026-10-01 touched neither `frontend/` nor `backend/` (47 total, 35 touched one of them). Step 1 speeds up only those, about 1 in 4.
- Convention: shell in workflow `script:` uses `set -e` and `$(...)` exports; match that style.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Show the workflow YAML parses | `python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/deploy.yml')); print('ok')"` | prints `ok` (if PyYAML missing: `pip3 install pyyaml` locally, then rerun) |
| Does the frontend tree change between two commits | `git diff --quiet 53270fe4 14050e16 -- frontend backend; echo $?` | `0` (the docs commit touches neither) |
| Hash command used in Step 1 | `git rev-parse HEAD:frontend HEAD:backend \| sha256sum \| cut -c1-16` | a 16-char hex string, the same value on any commit where `frontend/` and `backend/` are unchanged |
| Compose config still valid | `docker compose -f docker-compose.prod.yml config >/dev/null; echo $?` | `0` (skip with a note if Docker is not installed locally; do not install it) |
| Syntax of shell | `bash -n deploy/contabo/remote-deploy.sh` | exit 0 (only if that file exists) |

No command in this table contacts the server.

## Suggested executor toolkit

- Check the `appleboy/ssh-action` v1.0.3 README or `action.yml` for the `envs` input name before using it (`https://github.com/appleboy/ssh-action/blob/v1.0.3/action.yml`). If `envs` is not there, STOP (see STOP conditions).

## Scope

**In scope** (the only files you should modify):
- `.github/workflows/deploy.yml` — the `ssh` step (add `env:` and `envs:`) and the `script:` block line that sets `CACHEBUST`. Do not touch `on:`, `concurrency:`, `needs:`, the test jobs, `command_timeout`, or the `frontend-build` job's `SSG_ALLOW_FALLBACK`.
- `deploy/contabo/remote-deploy.sh` — ONLY if plan 001 created it. Change only the `CACHEBUST` line there.
- `docker-compose.prod.yml` — ONLY Step 2, and ONLY after the owner has recorded approval in the PR description. Change only the backend `command` string on line 32.

**Out of scope** (do NOT touch, even though they look related):
- `frontend/Dockerfile` — the `ARG CACHEBUST` / `RUN npm run build` layering is correct as-is; the change is in the value passed, not the layering.
- `docker-compose.prod.yml` line 64 (`SSG_ALLOW_FALLBACK: ${SSG_ALLOW_FALLBACK:-1}`) — changing the default weakens or strengthens the sitemap rule; this is an owner decision (Step 5). Do not change it.
- `frontend/src/ssg/includedRoutes.js`, `frontend/vite.config.js` (`concurrency: 4`) — the sitemap-must-fail rule and render concurrency are not speed levers in this plan.
- `.github/workflows/ci.yml` — PR-only; not on the deploy path.
- `deploy/contabo/deploy-muaalem.sh`, `deploy/contabo/deploy-gateway.sh`, `*.service`, `patch-muaalem-serve.py` — separate services; see "Considered and deferred".
- `backend/**` — no change.
- Any `.env` or file under `/root/.athar-secrets/` — secrets.
- `plans/README.md` — does not exist at this commit; do not create it.

## Git workflow

- Branch: `chore/faster-deploys-006` (repo convention `feat/`, `fix/`, `chore/` per `AGENTS.md`).
- One commit for Step 1; a separate commit for Step 2 if approved.
- Message style (from `git log --oneline`): `chore(ci): skip frontend SSG rebuild when frontend and backend are unchanged`.
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1 (P1): Rebuild the SSG frontend on content dispatches, and on pushes that change `frontend/` or `backend/`

Problem: `deploy.yml` line ~111 sets `CACHEBUST=$(date +%s)` on every run,
which invalidates the `RUN npm run build` layer every time (measured 64.9–68.6 s).

Target behavior:
- `workflow_dispatch` (content save, or a manual "Run workflow"): unique `CACHEBUST` (timestamp), exactly as today. Content lives in the DB, so no git hash can detect it.
- `push`: reuse the `CACHEBUST` value of the **last build** (stored on the server) unless `frontend/` or `backend/` changed. Pushes that only touch docs, deploy scripts, or nginx then keep the cached build.
- Never derive the value from the code alone: after a content dispatch, a later docs-only push would hit the older cached layer and **publish stale content**.

1a. In `.github/workflows/deploy.yml`, in the `Deploy on server` step, add the event name to the ssh action. Add the `env:` and `envs:` keys at the same level as `with:`:
```yaml
      - name: Deploy on server
        uses: appleboy/ssh-action@v1.0.3
        env:
          EVENT_NAME: ${{ github.event_name }}
        with:
          ...existing keys unchanged...
          envs: EVENT_NAME
          script: |
```
(Keep every existing `with:` key unchanged. Verify `envs` exists first — see Suggested executor toolkit.)

1b. Replace the single line `export CACHEBUST=$(date +%s)` (and its two comment lines above it) with the block below. If `deploy/contabo/remote-deploy.sh` exists (plan 001), put it there instead; `EVENT_NAME` must still be passed through `envs:`. Anything other than a `push` (dispatch or manual run) rebuilds.
```bash
STATE=.git/athar-deploy
mkdir -p "$STATE"
TREE=$(git rev-parse HEAD:frontend HEAD:backend | sha256sum | cut -c1-16)
if [ "${EVENT_NAME:-manual}" != "push" ] || [ ! -f "$STATE/cachebust" ] || [ "$TREE" != "$(cat "$STATE/frontend-tree" 2>/dev/null)" ]; then
  date +%s > "$STATE/cachebust"
  echo "$TREE" > "$STATE/frontend-tree"
fi
export CACHEBUST=$(cat "$STATE/cachebust")
```
`git pull` runs before this, so `HEAD` is the new commit. Keep the other deploy commands unchanged.

**Verify**:
- `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/deploy.yml')); print('ok')"` → `ok`
- In a temp directory (not the repo), run the block four times against a scratch git repo with `frontend/` and `backend/` folders: (1) first run with `EVENT_NAME=push`; (2) `sleep 1`, docs-only commit, push → same value as (1); (3) `sleep 1`, `EVENT_NAME=workflow_dispatch` → new value; (4) docs-only commit, push → same value as (3), **not** (1).

### Step 2 (P2, OWNER-GATED): Make the backend container receive SIGTERM

Do not start this step unless the operator wrote "approved: step 2" in the PR
description. Reason for the gate: `docker-compose.prod.yml` is on the live data
path and plan 001 lists it as out of scope.

2a. In `docker-compose.prod.yml` line 32, change `&& gunicorn` to `&& exec gunicorn` inside the `sh -c` string. Nothing else in that line changes.

Target line:
```yaml
    command: sh -c "python manage.py migrate --noinput && exec gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers ${GUNICORN_WORKERS:-4} --timeout 120"
```

**Verify**:
- `docker compose -f docker-compose.prod.yml config | grep -n "exec gunicorn"` → one line of output (skip with a note if Docker is not installed locally; do not install it).
- `grep -c "exec gunicorn" docker-compose.prod.yml` → `1`.
- Operator-run (NOT the executor): on the server, `time docker stop tadabbur_backend` before and after the change. Expected: after the change the time is well under the 10 s before. If it is not, record the number and do not claim a speed gain.

2b. Celery (line 48) is NOT changed in this plan. If the operator wants it, measure first (`time docker stop tadabbur_celery`), then decide separately.

### Step 3 (verification gate, no edits): Confirm the sitemap rule still holds

3a. Read `frontend/Dockerfile` line 16 and `frontend/src/ssg/includedRoutes.js`. Confirm the Dockerfile default is still `ARG SSG_ALLOW_FALLBACK=0`.

**Verify**: `grep -n "ARG SSG_ALLOW_FALLBACK=0" frontend/Dockerfile` → one line. `git diff --stat -- frontend/` → empty.

### Step 4 (measurement request, no edits): Ask the operator for host numbers

This is not for the executor to run. Write the request into the PR description:
- Ask the operator (who runs it on the server; the executor does not) for the output of `nproc` and `free -h`, and `docker stats` sampled during a frontend build. Purpose: decide whether the ~5× client-bundle gap is CPU, disk (overlayfs), or network.
- Decision rule: if the host has ≤ 2 vCPUs, the server render/client costs are CPU-bound and a runner-built artifact is the only large win (see Considered and deferred). If CPU is fine, look at overlayfs / BuildKit cache mounts.

### Step 5 (owner decision, no edits): `SSG_ALLOW_FALLBACK` default in compose

`docker-compose.prod.yml:64` uses `${SSG_ALLOW_FALLBACK:-1}`, which makes the server build allow the static-route fallback unless the server `.env` sets it. The Dockerfile says production gets no fallback. The `deploy.yml` comment says the same. Changing it to `:-0` could break the first deploy with an empty curriculum (`frontend/Dockerfile` comment: "First Athar deploys have empty curriculum; allow static-route-only prerender"). The owner decides. Write this in the PR description; do not change it.

**Verify**: `git diff -- docker-compose.prod.yml` shows no change to line 64.

## Test plan

No unit tests exist for the workflow. Verification is by the commands in each step plus:
- Case A (push, docs only, after one build with the new script): the frontend `RUN npm run build` line is `CACHED` in the run log. Check with `gh run view <id> --repo atomicbaassas/Athar-Al-Ilm --log | grep "frontend builder 6/6"`. Expected `CACHED`. Not measured yet.
- Case B (push touching `frontend/`): the value changes → RUN re-executes (≈ 65 s, as today).
- Case C (workflow_dispatch): `EVENT_NAME=workflow_dispatch` → timestamp → RUN re-executes.

Verification: `bash -n` on any shell file changed; YAML parse; the grep commands above.

## Done criteria

Machine-checkable. ALL must hold:
- [ ] `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/deploy.yml'))"` exits 0
- [ ] The four-run scratch test in Step 1 gives the expected values
- [ ] `grep -n 'HEAD:frontend HEAD:backend' .github/workflows/deploy.yml` (or `deploy/contabo/remote-deploy.sh`) returns one line
- [ ] `grep -n 'envs: EVENT_NAME' .github/workflows/deploy.yml` returns one line
- [ ] `git diff --stat` lists only files in the In-scope list (plus `docker-compose.prod.yml` only if Step 2 was approved)
- [ ] `docker-compose.prod.yml` line 64 is unchanged (`git diff -- docker-compose.prod.yml | grep SSG_ALLOW_FALLBACK` prints nothing)
- [ ] `plans/README.md` status row updated, only if that file exists

## STOP conditions

Stop and report back (do not improvise) if:
- Plan 001 is not merged and `deploy/contabo/remote-deploy.sh` does not exist AND the `deploy.yml` script block no longer matches the "Current state" excerpt.
- The `appleboy/ssh-action` v1.0.3 `action.yml` has no `envs` input. Do not invent another mechanism; report.
- `git rev-parse HEAD:frontend HEAD:backend` fails or returns empty on the runner or in the checkout (e.g. shallow clone). Report.
- You are asked to change `SSG_ALLOW_FALLBACK` anywhere, change `includedRoutes.js`, or change `concurrency: 4` in `vite.config.js`. These are out of scope.
- Any verification fails twice after a reasonable fix.
- Step 2 is requested without the owner's recorded approval.
- You discover the assumption "a content change always goes through `schedule_rebuild()` → dispatch" is false (for example, a model save path that skips `RebuildOnChange`). Then the staleness mitigation in Step 1 does not hold. Report.

## Considered and deferred

Each item is ranked by seconds saved, with the evidence. None is implemented here.

1. **Build the SPA on the GitHub runner and ship `dist/` (or an image) to the server.** Largest possible saving: the server frontend RUN is 65–69 s measured, and the runner does the same client bundle in 4.6–4.8 s. Blocked: `ci.yml` says the production sitemap returns 403 to GitHub runner IPs, so the SSG route list cannot be fetched there. Would need a route manifest fetched from the server or an allowlist. High risk, requires design. Not in this plan.
2. **Drop the duplicate SSG render from the CI `frontend-build` job** (`deploy.yml` lines ~80–87). Estimated saving: 10–16 s of the CI job (its render), which only shortens the deploy if that job is the last one to finish (32–37 s vs backend ≈ 26 s). Cost: loses the SSR compile check on CI (the Docker build still runs it). Risk MED. Owner decision.
3. **Remove `--pull` from `docker compose build`** (`deploy.yml` line ~112). Estimated saving ≈ 3–7 s (base-image metadata; not separately measured). Cost: base images are not refreshed for security patches on each deploy. Owner decision.
4. **Skip backend tests on `workflow_dispatch` content rebuilds.** Saves the backend CI job's wall time only when it is the last job to finish (≈ 26 s measured), so the real saving is near zero for dispatches. Not worth it.
5. **Muaalem (`deploy/contabo/deploy-muaalem.sh`)**: skip the engine restart when `git rev-parse HEAD` is unchanged; only `uv pip install` when `pyproject`/lock changed. Saving: the whole model reload + warmup, which is minutes per the script's own comments — NOT measured. Measure on the server first, in a separate plan.
6. **`deploy-tadabbur.sh` line 32 `up -d --build`** has no `--pull` and no `CACHEBUST`, so a content-only change does not rebuild the prerender through that path. Correctness issue, not speed. Plan 001 changes this line; mention it to the reviewer of 001.

## Maintenance notes

- Step 1 couples the deploy cache to `frontend/` and `backend/` tree hashes. If new code that affects public content is added outside those two directories (for example, a shared `packages/` tree used by the frontend), add it to the `git rev-parse HEAD:...` list. Otherwise pushes that change it will skip the rebuild.
- A reviewer should check that the `if [ "$EVENT_NAME" = ... ]` branch matches the literal string `workflow_dispatch` exactly, and that `envs:` actually passes the variable (the first deploy after the change should print the chosen branch — consider a one-line `echo "cachebust mode: $EVENT_NAME"` for the first run only; remove it after).
- Content rebuilds rely on `GITHUB_DEPLOY_TOKEN` being set on the backend. If it is unset, a content change will not trigger a dispatch and the prerender will stay stale until the next frontend/backend push. There is no scheduled rebuild today. Adding a `schedule:` trigger to `deploy.yml` changes the `on:` block, which plan 001 forbids for now — owner decision.
- The server build contains ~5× slower client bundling than the runner (measured, cause unknown). Any future change to bundle size will cost more on the server than in CI; check Step 4's answer before optimizing Vite.
