# Plan 001: Make production deploys repeatable, backed up, health-checked and rollback-able

> **Executor instructions**: Follow this plan step by step. Run every verification command and confirm the expected result before moving to the next step. Steps marked **OPERATOR APPROVAL REQUIRED** touch the production server: do not run them unless a human operator has explicitly approved that exact step in this conversation. If anything in the "STOP conditions" section occurs, stop and report — do not improvise. Never print, copy or commit the contents of any `.env` file or any secret (SSH key, GitHub secret, Mongo password, Django secret key). Never run `docker compose down -v`, `docker volume rm`, `docker volume prune` or `docker system prune --volumes`. Never run `git push`. Never trigger the Deploy workflow (no `workflow_dispatch`, no push to `main`).
>
> **Drift check (run first)**: `git diff --stat 14050e16..HEAD -- .github/workflows/deploy.yml deploy/contabo/deploy-tadabbur.sh docker-compose.prod.yml nginx/nginx.conf`
> If any of these files changed since this plan was written, compare the "Current state" excerpts against the live code before proceeding; on a mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: HIGH (touches the live production deploy path; server steps are destructive if done wrong)
- **Depends on**: none (Decision D1 below must be answered by the owner before Step 7 is merged; Steps 1–6 do not depend on it)
- **Category**: bug
- **Planned at**: commit `14050e16`, 2026-12-29

## Why this matters

Deploy run 44585563519 (and 44574173104) failed inside `docker compose -f docker-compose.prod.yml up -d --remove-orphans` with `Conflict. The container name "/tadabbur_backend" is already in use`. The backend container was left half-recreated, so the production backend may still be running older code while the repo is at `14050e16`. Nothing is backed up before `migrate` runs on every start, there is no recorded SHA to roll back to, there is no health check after deploy, and the nginx container resolves its upstream IPs only once at start, so it can keep sending traffic to a dead backend IP after a recreate. Two deploy paths exist and disagree on how git is updated. After this plan: every deploy takes a Mongo + SQLite backup before `up`, records previous and current SHA, uses one remote script from both entry points, restarts nginx after `up`, fails loudly on an unhealthy stack, and has a documented, approval-gated rollback.

## Current state

Files and roles:

- `.github/workflows/deploy.yml` — GitHub Actions deploy job; SSHes into the server and runs the deploy script inline. Triggered on every push to `main` (lines 3–6).
- `deploy/contabo/deploy-tadabbur.sh` — manual operator deploy from a laptop (`ssh contabo`), clones or updates `/opt/athar-tadabbur`, then runs compose.
- `docker-compose.prod.yml` — production stack: `mongo`, `redis`, `backend` (runs `migrate` on every start), `celery`, `frontend`, `nginx`. Named volumes: `mongo_data`, `static_files`, `sqlite_data`.
- `nginx/nginx.conf` — container nginx on host `127.0.0.1:8080`.
- `docs/ENGINEERING_CONTRACTS.md` — C-DEP rules (read-only for this plan).

Excerpt, `.github/workflows/deploy.yml` lines 105–115 (the inline server script):

```yaml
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

Excerpt, `deploy/contabo/deploy-tadabbur.sh` lines 13–26 and 31–32 (uses `--ff-only`, and `--build` instead of the workflow's `build --pull`):

```bash
if [[ ! -d '$REMOTE_DIR/.git' ]]; then
  git clone --branch '$BRANCH' --no-single-branch https://github.com/atomicbaassas/Athar-Al-Ilm.git '$REMOTE_DIR'
else
  cd '$REMOTE_DIR'
  ...
  git pull --ff-only origin '$BRANCH'
fi
...
cd '$REMOTE_DIR'
docker compose -f docker-compose.prod.yml up -d --build
```

Excerpt, `docker-compose.prod.yml` lines 26–32 (backend runs migrate on every start, no healthcheck anywhere in the file):

```yaml
  backend:
    build:
      context: ./backend
    container_name: tadabbur_backend
    restart: unless-stopped
    # GUNICORN_WORKERS (optional, in the server's .env): 2×vCPU+1 is a good rule.
    command: sh -c "python manage.py migrate --noinput && gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers ${GUNICORN_WORKERS:-4} --timeout 120"
```

Excerpt, `nginx/nginx.conf` lines 18–19 (upstream resolved once at nginx start):

```nginx
    upstream django_backend {
        server backend:8000;
```

The failure (from the log, `deploy-fail.log` lines 1814–1823, paraphrased; container IDs are not secrets):

```
err:  Container tadabbur_backend Stopping
err:  Container 56653a5cb037_tadabbur_backend Recreate
err:  Container 56653a5cb037_tadabbur_backend Error response from daemon: Error when allocating new name: Conflict. The container name "/tadabbur_backend" is already in use by container "56653a5cb037677d2e90588fed573467fcf6c7ed95008b124c6262900e2ff013".
err:  Container tadabbur_backend Error Error while Stopping
```

Interpretation: a previous recreate of `tadabbur_backend` was interrupted; Compose renames the old container to `<12-char-id>_tadabbur_backend` and then needs the name `tadabbur_backend` back, which is still held by the old container. The Actions log shows the workflow ran `git pull` successfully and built all four images (`Image athar-tadabbur-backend Built`), so the code on the server is at `14050e16` and the containers may be running older code. The second failed run 44574173104 has no log in this plan; treat it as the same failure until proven otherwise.

Repo conventions:
- Branches: `chore/`, `fix/`, `feat/` (`AGENTS.md`). Commit style in this repo: `fix: ...`, `feat: ...` (see `git log --oneline -5`).
- Production target is the Tadabbur compose stack at `/opt/athar-tadabbur`, nginx on `127.0.0.1:8080` (`docs/ENGINEERING_CONTRACTS.md` C-DEP.3).
- Secrets live in `.env` on the server (`.gitignore` ignores `.env`, `.env.*`; only `.env.example` is tracked). Never read `.env` contents into any output.

Vocabulary from the contract (quote, do not reinterpret):
> C-DEP.1: `git push` ≠ production. Contabo scripts or explicit ssh deploy required.
> C-DEP.3: Production app is the Tadabbur compose stack on Contabo (`/opt/athar-tadabbur` → `127.0.0.1:8080`).

There is **no health endpoint** in the backend. Use these as probes (both served by the production nginx on :8080):
- `http://127.0.0.1:8080/` → frontend (expect HTTP 200).
- `http://127.0.0.1:8080/api/v1/curriculum/` → Django API (expect any code below 500; a 401/403/404 still proves the backend answers).

## Decisions for the owner (do NOT decide these in the executor)

- **D1 — Deploy trigger vs. contract C-DEP.1.** `deploy.yml` deploys on every push to `main`, which conflicts with "`git push` ≠ production" in `docs/ENGINEERING_CONTRACTS.md`. Options: (a) keep auto-deploy on push to `main`, and amend C-DEP.1 to say so; (b) change the trigger to `workflow_dispatch` only, optionally behind a GitHub Environment with required reviewers; (c) keep auto-deploy but add a required-reviewer environment gate. The executor must NOT change the `on:` block in `deploy.yml`. Record the owner's answer in the PR description.
- **D2 — Automatic rollback on failed health check.** Default in this plan: no automatic rollback; the script fails and prints the manual rollback procedure. Owner may choose automatic code rollback to the previous SHA (note: this never rolls back the database).
- **D3 — Backup location and retention.** Default: `/root/athar-backups/<UTC timestamp>/` on the server, no retention pruning, no off-site copy. Owner decides retention and off-site copy.
- **D4 — Single deploy path.** Default in this plan: `deploy/contabo/remote-deploy.sh` is the only place deploy logic lives; both `deploy.yml` and `deploy-tadabbur.sh` call it.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Repo state | `git status --porcelain` | no output (clean) before you start |
| Shell syntax | `bash -n deploy/contabo/remote-deploy.sh && bash -n deploy/contabo/deploy-tadabbur.sh` | exit 0, no output |
| Shell lint (if installed) | `command -v shellcheck && shellcheck deploy/contabo/remote-deploy.sh deploy/contabo/deploy-tadabbur.sh` | exit 0; if `shellcheck` is not installed, the `command -v` prints nothing and the command exits 1: record "shellcheck not installed" and continue |
| Workflow YAML parses | `python3 -c "import yaml; d=yaml.safe_load(open('.github/workflows/deploy.yml')); print(sorted(d['jobs']))"` | prints `['backend-test', 'deploy', 'frontend-build']` |
| Compose config parses | see Step 8 (uses a temp copy; never creates `.env` in the repo) | exit 0 |
| Drift vs plan | `git diff --stat 14050e16..HEAD -- .github/workflows/deploy.yml deploy/contabo/deploy-tadabbur.sh docker-compose.prod.yml nginx/nginx.conf` | no output |

## Suggested executor toolkit

- None required. Use `git`, `bash`, `python3` only.

## Scope

**In scope** (the only files you should modify or create):
- `.github/workflows/deploy.yml` (modify: only the `script:` block of the `deploy` job, lines 105–115)
- `deploy/contabo/deploy-tadabbur.sh` (modify: only line 32)
- `deploy/contabo/remote-deploy.sh` (create)

**Out of scope** (do NOT touch, even though they look related):
- `docker-compose.prod.yml` — no change needed; changing service definitions or volumes in this plan risks the live data path.
- `nginx/nginx.conf` — the restart fix is done in the deploy script, not by re-architecting nginx DNS resolution (that is a separate plan).
- `backend/**` — no code change; no health endpoint is added here.
- `docs/ENGINEERING_CONTRACTS.md` — the owner amends C-DEP after D1 is decided.
- `deploy/contabo/deploy-gateway.sh`, `deploy/contabo/deploy-muaalem.sh`, `*.service` files — other services.
- `.env`, `.env.example`, anything under `/root/.athar-secrets/` — secrets.
- `plans/README.md` — does not exist at this commit; do not create it.

## Git workflow

- Branch: `chore/deploy-hardening-001` from `14050e16`. Do not push.
- Commit per step is fine; message style: `chore: <what>` (example from `git log`: `fix: fetch all branches before Contabo deploy`).
- Create the branch: `git switch -c chore/deploy-hardening-001 14050e16` → "Switched to a new branch".
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 0: Preflight (local, read-only)

Run `git status --porcelain -- . ':!plans'` → no output (the untracked `plans/` folder is expected; this also applies to every later `git status` check in this plan). Run the drift check at the top → no output (HEAD may be newer than `14050e16` if other plans landed; then branch from `main` instead). If either differs, STOP. Create the branch as in "Git workflow".

**Verify**: `git branch --show-current` → `chore/deploy-hardening-001`

### Step 1: OPERATOR APPROVAL REQUIRED — read-only server diagnosis

Do not run any write command on the server in this step. The operator runs these (or approves you running them) over the same SSH alias the scripts use (`contabo`). Replace nothing; the paths are fixed by C-DEP.3. Confirm first that the GitHub secret `DEPLOY_PATH` equals `/opt/athar-tadabbur` — ask the operator to confirm this from GitHub Settings; never print the secret value. If it differs, STOP (Decision D4 and this plan assume `/opt/athar-tadabbur`).

```bash
ssh contabo 'cd /opt/athar-tadabbur && git rev-parse --short=8 HEAD && git status --porcelain | head -20'
ssh contabo 'docker compose version && docker ps -a --no-trunc --format "{{.ID}} {{.Names}} {{.Status}} {{.Image}}"'
ssh contabo 'docker inspect -f "{{.Name}} {{.State.Status}} {{.Config.Image}} {{.Created}}" 56653a5cb037677d2e90588fed573467fcf6c7ed95008b124c6262900e2ff013 || echo "NOT FOUND"'
ssh contabo 'docker volume ls --format "{{.Name}}" | grep -E "mongo_data|sqlite_data|static_files"'
ssh contabo 'curl -s -o /dev/null -w "frontend %{http_code}\n" --max-time 5 http://127.0.0.1:8080/; curl -s -o /dev/null -w "api %{http_code}\n" --max-time 5 http://127.0.0.1:8080/api/v1/curriculum/'
```

**Verify**: Record the outputs in the PR description. Expected: (1) prints a short SHA (it may be older than `14050e16`; that itself is a finding); `git status` empty. (2) Compose v2 version line (`Docker Compose version v2.x`). Docker lists containers including a `tadabbur_backend` and/or a container named like `56653a5cb037_tadabbur_backend`. (3) Either `NOT FOUND` (then the conflict is already gone; go to Step 3 "Case C") or the name, state, image, created time. (4) Three volume names ending `_mongo_data`, `_sqlite_data`, `_static_files` (prefix = compose project name; use the exact names later). (5) `frontend 200`, and an `api` code. If `api` is `000` or `5xx` the stack is already broken before deploy — report and STOP.

### Step 2: OPERATOR APPROVAL REQUIRED — back up Mongo and SQLite before any new `up`

This is a write, but only to a new directory outside the repo. It does not stop or change containers. Use the exact compose-prefixed volume names from Step 1 for the SQLite copy. The script in Step 4 does this automatically; this manual run is for the first deploy under the new process and to prove the backup works before anything is changed.

```bash
ssh contabo 'set -e; D=/root/athar-backups/$(date -u +%Y%m%dT%H%M%SZ); mkdir -p "$D"; cd /opt/athar-tadabbur; docker compose -f docker-compose.prod.yml exec -T mongo sh -c '"'"'mongodump --quiet --archive --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin'"'"' | gzip > "$D/mongo.archive.gz"; docker compose -f docker-compose.prod.yml run --rm --no-deps -T --entrypoint sh backend -c '"'"'if [ -f /app/data/db.sqlite3 ]; then cat /app/data/db.sqlite3; fi'"'"' | gzip > "$D/sqlite.db.gz"; gzip -t "$D/mongo.archive.gz"; gzip -t "$D/sqlite.db.gz"; ls -l "$D"; echo "BACKUP_DIR=$D"'
```

**Verify**: The last lines show `BACKUP_DIR=/root/athar-backups/<timestamp>`, `gzip -t` prints nothing (exit 0), and `ls -l` shows `mongo.archive.gz` with a size greater than 0 bytes. Record the `BACKUP_DIR` path in the PR description. If `mongo.archive.gz` is 0 bytes, or any command exits non-zero, STOP — do not deploy.

Note: the `sqlite.db.gz` file may be an empty gzip if the admin DB was never created; that is acceptable. The `mongodump` password is read from inside the container environment and never printed.

### Step 3: OPERATOR APPROVAL REQUIRED — resolve the leftover `56653a5cb037` container

Decide from the Step 1 output. Never remove a volume. Never remove a container that is `running` and serving traffic without the operator's explicit approval.

- **Case A** — `docker inspect` (Step 1, command 3) returns a container whose `Name` is `/56653a5cb037_tadabbur_backend` (or `/tadabbur_backend`) with State `exited` or `created`: the leftover is stopped. Rename it (rename preserves it for forensics; do NOT `docker rm` in this step):
  ```bash
  ssh contabo 'docker rename 56653a5cb037677d2e90588fed573467fcf6c7ed95008b124c6262900e2ff013 quarantine_56653a5cb037_tadabbur_backend && docker ps -a --format "{{.Names}} {{.Status}}" | grep -i backend'
  ```
  Expected: rename prints nothing and exits 0; the `grep` shows `quarantine_56653a5cb037_tadabbur_backend` (Exited/Created) and no container named `tadabbur_backend` holding the stopped one. Then go to Step 4 — no other change is needed; the re-run of compose will create a fresh `tadabbur_backend`.
- **Case B** — the container holding `tadabbur_backend` is `running` and is the one answering on :8080: do NOT rename or remove anything. STOP and report the Step 1 output to the owner; the operator decides whether to let the next deploy recreate it.
- **Case C** — `docker inspect` says `NOT FOUND` and `docker ps -a` shows a single `tadabbur_backend` that is `Up`: the conflict is already gone. Skip the rename; continue to Step 4.
- **Case D** — anything else (two backend containers, unexpected names): STOP and report.

**Verify**: `ssh contabo 'docker ps -a --format "{{.Names}} {{.Status}}" | grep -c "tadabbur_backend"'` → expected `1` (or `2` if the quarantine container is still present, which is fine). Report the exact result.

### Step 4: Create the single remote deploy script

Create `deploy/contabo/remote-deploy.sh` with exactly this content (make it executable with `chmod +x`). It runs on the server inside the already-updated checkout. It never runs `git pull` itself: the caller has already fast-forwarded the tree.

```bash
#!/usr/bin/env bash
# Runs on the server inside the deploy checkout after the code is fast-forwarded.
# Backs up Mongo + SQLite, rebuilds, restarts, restarts nginx, health-checks.
set -euo pipefail
cd "$(dirname "$0")/../.."

COMPOSE=(docker compose -f docker-compose.prod.yml)
STATE_DIR=.git/athar-deploy
mkdir -p "$STATE_DIR"

[[ -f .env ]] || { echo "MISSING .env in $(pwd)"; exit 2; }

NEW_SHA=$(git rev-parse --short=8 HEAD)
PREV_SHA=$(cat "$STATE_DIR/current-sha" 2>/dev/null || echo none)
echo "$PREV_SHA" > "$STATE_DIR/previous-sha"
echo "==> deploying $NEW_SHA (previous recorded: $PREV_SHA)"

BACKUP_DIR="/root/athar-backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
"${COMPOSE[@]}" exec -T mongo sh -c 'mongodump --quiet --archive --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' | gzip > "$BACKUP_DIR/mongo.archive.gz"
"${COMPOSE[@]}" run --rm --no-deps -T --entrypoint sh backend -c 'if [ -f /app/data/db.sqlite3 ]; then cat /app/data/db.sqlite3; fi' | gzip > "$BACKUP_DIR/sqlite.db.gz"
gzip -t "$BACKUP_DIR/mongo.archive.gz"
gzip -t "$BACKUP_DIR/sqlite.db.gz"
[[ -s "$BACKUP_DIR/mongo.archive.gz" ]] || { echo "EMPTY mongo backup, aborting"; exit 3; }
echo "==> backup ok: $BACKUP_DIR"

export CACHEBUST=$(date +%s)
"${COMPOSE[@]}" build --pull
"${COMPOSE[@]}" up -d --remove-orphans
# nginx resolves upstream IPs once at start; restart so it sees the new backend IP.
"${COMPOSE[@]}" restart nginx

healthy=0
for _ in $(seq 1 30); do
  fe=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:8080/ || echo 000)
  api=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:8080/api/v1/curriculum/ || echo 000)
  if [[ "$fe" == "200" && "$api" =~ ^[1-4][0-9][0-9]$ ]]; then healthy=1; break; fi
  sleep 4
done
if [[ "$healthy" != "1" ]]; then
  echo "UNHEALTHY after deploy of $NEW_SHA (frontend=$fe api=$api)."
  echo "Previous recorded SHA: $PREV_SHA. Backup: $BACKUP_DIR"
  echo "Manual rollback: see plans/001-reliable-deploy-backup-rollback.md 'Rollback procedure'."
  exit 1
fi

echo "$NEW_SHA" > "$STATE_DIR/current-sha"
docker image prune -f
echo "Deployed $NEW_SHA; backup at $BACKUP_DIR"
```

Notes for the executor: `${COMPOSE[@]}` is used so each compose call has identical args. The `"$api" =~ ^[1-4]` regex accepts 100–499 (anything below 500, not `000`). Do not change the regex.

**Verify**: `bash -n deploy/contabo/remote-deploy.sh` → exit 0, no output; `test -x deploy/contabo/remote-deploy.sh && echo ok` → `ok`.

### Step 5: Make `deploy-tadabbur.sh` call the same script

In `deploy/contabo/deploy-tadabbur.sh`, replace line 32 exactly:

Old:
```bash
docker compose -f docker-compose.prod.yml up -d --build
```
New:
```bash
bash deploy/contabo/remote-deploy.sh
```

Leave the clone/pull block (lines 13–26) unchanged; it already uses `--ff-only`.

**Verify**: `bash -n deploy/contabo/deploy-tadabbur.sh` → exit 0; `grep -n "remote-deploy.sh" deploy/contabo/deploy-tadabbur.sh` → one line, line 32; `grep -c "up -d --build" deploy/contabo/deploy-tadabbur.sh` → `0`.

### Step 6: Make the CI deploy job use the same path, with ff-only

In `.github/workflows/deploy.yml`, replace only the `script: |` block (lines 105–115) with:

```yaml
          script: |
            set -e
            cd "${{ secrets.DEPLOY_PATH }}"
            git pull --ff-only origin main
            bash deploy/contabo/remote-deploy.sh
```

Do not change the `on:` block, `concurrency:`, `needs:`, the test jobs, or `command_timeout`. `CACHEBUST` is now exported inside `remote-deploy.sh`.

**Verify**: `python3 -c "import yaml; d=yaml.safe_load(open('.github/workflows/deploy.yml')); print(sorted(d['jobs'])); print(d[True] if True in d else d.get('on'))"` → prints `['backend-test', 'deploy', 'frontend-build']` and the same `on` block as before (`{'push': {'branches': ['main']}, 'workflow_dispatch': None}`). If PyYAML is missing, STOP and report (do not install packages into the repo).

### Step 7: Record the owner decision (no code) — gate before merge

Do not modify `docs/ENGINEERING_CONTRACTS.md`. Put this in the PR description: "D1 (deploy trigger vs C-DEP.1) is open: owner to choose (a), (b) or (c) from the plan. This PR does not change the trigger." Do not merge until the owner has answered D1.

**Verify**: PR description contains the line above (manual check; the executor states it in the final report).

### Step 8: Local verification with a temp copy of compose config (no repo `.env`)

Do not create `.env` in the repo. Build a temp copy from the branch:

```bash
T=/private/var/folders/00/g31_l8v91fs5fhjw7_lxt2v80000gn/T/opencode/plan001-verify
rm -rf "$T" && mkdir -p "$T" && git archive HEAD | tar -x -C "$T" && cp deploy/contabo/remote-deploy.sh "$T/deploy/contabo/" && cp deploy/contabo/deploy-tadabbur.sh "$T/deploy/contabo/" && cp .github/workflows/deploy.yml "$T/.github/workflows/deploy.yml" && cd "$T" && touch .env && docker compose -f docker-compose.prod.yml config --quiet && echo COMPOSE_OK
```

Note: `git archive HEAD` gives the committed version; the copy of the three changed files brings in your edits. `touch .env` is an empty file in the temp copy only.

**Verify**: last line `COMPOSE_OK`. If `docker` is not installed locally, record "docker not available locally" and skip this step (do not invent a result).

### Step 9: Local final checks

Run from the repo root:
```bash
bash -n deploy/contabo/remote-deploy.sh && bash -n deploy/contabo/deploy-tadabbur.sh && echo SYNTAX_OK
git status --porcelain
```

**Verify**: `SYNTAX_OK`; `git status --porcelain` shows only these paths: `.github/workflows/deploy.yml`, `deploy/contabo/deploy-tadabbur.sh`, `deploy/contabo/remote-deploy.sh` (plus `plans/001-reliable-deploy-backup-rollback.md` if it is not yet committed — that file is written by the planner, not by you). Commit the three in-scope files on `chore/deploy-hardening-001`; do not push.

### Step 10: OPERATOR APPROVAL REQUIRED — first live deploy (only after D1 is answered and the PR is approved)

**Merging to `main` deploys automatically** (`deploy.yml` `on: push`), so the merge IS the first live deploy unless D1 changed the trigger. Do not merge until Steps 1–3 are done on the server.
1. Step 1 and Step 2 have been run and recorded in this session with an approved `BACKUP_DIR`, and Step 3 is resolved.
2. With the trigger unchanged: the operator merges when ready and watches the Deploy run. With a manual-only trigger (D1 option b): the operator starts it, or runs `ssh contabo 'cd /opt/athar-tadabbur && git pull --ff-only origin main && bash deploy/contabo/remote-deploy.sh'`. Never do both at once.
3. Expected final lines: `backup ok: /root/athar-backups/<ts>`, then `Deployed <8-char sha>; backup at ...`, exit 0.
4. Then re-run the probes from Step 1 (command 5): `frontend 200` and an `api` code below 500.

**Verify**: `ssh contabo 'cd /opt/athar-tadabbur && git rev-parse --short=8 HEAD && cat .git/athar-deploy/current-sha'` → both show the same 8-char SHA.

## Rollback procedure (OPERATOR APPROVAL REQUIRED; read first)

Code rollback is possible; database rollback is NOT automatic. Do not run any of this without the operator's explicit approval.

1. Read the recorded SHAs (read-only): `ssh contabo 'cd /opt/athar-tadabbur && echo current=$(cat .git/athar-deploy/current-sha) previous=$(cat .git/athar-deploy/previous-sha)'`.
2. Check whether the code being rolled back introduced migrations (read-only): `ssh contabo 'cd /opt/athar-tadabbur && git diff --name-only <previous> <current> -- backend | grep -i migrations || echo NO_MIGRATIONS'`. If it prints any migration file, STOP: the old code may not run against the migrated SQLite schema; the owner must decide on restoring `sqlite.db.gz` from `BACKUP_DIR`. Do not restore without approval.
3. If `NO_MIGRATIONS`: `ssh contabo 'cd /opt/athar-tadabbur && git checkout <previous> && bash deploy/contabo/remote-deploy.sh'`. Note: the script will take a new backup first and record `<previous>` as `previous-sha`; this is intended.
4. Mongo data is never rolled back by this procedure. Restoring Mongo from `mongo.archive.gz` is a separate owner-approved operation.

## Test plan

- No automated test exists for shell deploy scripts in this repo; the verification is the syntax, YAML, compose-config and read-only checks in Steps 4–9.
- Manual review checklist for the PR reviewer: (1) `remote-deploy.sh` never removes a volume or runs `down`; (2) backup failure aborts before `build`/`up` (`set -euo pipefail` plus `gzip -t` and `-s` checks); (3) `previous-sha` is written before any change; (4) `current-sha` is only written after health passes.
- Verification command: Steps 4, 5, 6, 8, 9 as listed → all report OK.

## Done criteria

Machine-checkable. ALL must hold:

- [ ] `bash -n deploy/contabo/remote-deploy.sh && bash -n deploy/contabo/deploy-tadabbur.sh` exits 0
- [ ] `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/deploy.yml'))"` exits 0
- [ ] `grep -c "up -d --build" deploy/contabo/deploy-tadabbur.sh` → `0`
- [ ] `grep -n "git pull --ff-only origin main" .github/workflows/deploy.yml` → one match
- [ ] `grep -n "down -v\|volume rm\|volume prune\|--volumes" deploy/contabo/remote-deploy.sh` → no matches
- [ ] `git status --porcelain` lists only the three in-scope paths (and this plan file if uncommitted)
- [ ] Step 1 diagnosis output and Step 2 `BACKUP_DIR` recorded in the PR description (no secret values)
- [ ] D1 answered by owner and recorded in the PR description; the `on:` block of `deploy.yml` is unchanged
- [ ] Step 10 is NOT done by the executor unless separately approved; if it was done, the two SHAs match

## STOP conditions

Stop and report back (do not improvise) if:

- Drift check shows changes to in-scope files, or the excerpts above don't match the live files.
- Step 1 shows the server HEAD is not an ancestor of `14050e16` or `git status` on the server is dirty (uncommitted server-side edits would be lost by any pull).
- `DEPLOY_PATH` secret is not `/opt/athar-tadabbur` (confirmed by the operator without printing the value).
- Step 2 backup has a 0-byte `mongo.archive.gz`, or any `gzip -t` fails.
- Step 3 lands in Case B or Case D.
- Any step would require `docker compose down`, `docker volume *`, `docker system prune --volumes`, or editing `docker-compose.prod.yml`, `nginx/nginx.conf`, `backend/**`.
- A verification in Steps 4–9 fails twice after a reasonable fix attempt.
- The health probe in Step 1 command 5 already fails before any deploy (the stack is broken before you touched it).
- The owner's answer to D1 is "change the trigger" but the chosen option requires editing the `on:` block — then implement only after the owner confirms the exact YAML.
- You discover that `docker-compose.prod.yml` no longer runs `migrate` in the backend `command:` (the backup-before-migrate assumption would be false).

## Maintenance notes

- Future changes that interact with this: if a backend health endpoint is added (e.g. `/api/v1/health/`), replace the two probes in `remote-deploy.sh` with it. If nginx moves to variable `proxy_pass` with a `resolver`, the `restart nginx` line can be removed.
- Backups accumulate in `/root/athar-backups/` with no pruning (Decision D3). Owner must set retention; check disk usage with `du -sh /root/athar-backups`.
- Migrations run on every backend start (`docker-compose.prod.yml` line 32). A reviewer should scrutinize any PR that adds a migration: the backup taken by `remote-deploy.sh` is the only restore point for SQLite, and Mongo has no migrations.
- The second failed run (44574173104) has no log in this plan; if it shows a different error, re-plan rather than assuming this fix covers it.
- Deferred (not in this plan): off-site backup copy; health-based automatic rollback (Decision D2); nginx DNS re-resolution fix; a Mongo restore runbook; a Contabo-side lock file in addition to the GitHub `concurrency:` group (the manual script and CI can still overlap).
