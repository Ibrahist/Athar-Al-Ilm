# Plan 004: Track `apps/athar-cli/lib/` and run frontend, gateway and CLI checks in CI

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. Do NOT push, merge, or open a PR unless the
> operator explicitly told you to. Never commit to `main`.
>
> **Drift check (run first)**: `git diff --stat 14050e16..HEAD -- .gitignore .github/workflows apps/athar-cli apps/athar-gateway frontend/package.json frontend/src`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (touches the production deploy workflow; a merge to `main` deploys)
- **Depends on**: none
- **Category**: tests
- **Planned at**: commit `14050e16`, 2026-12-29

## Why this matters

`.gitignore` line 33 contains `lib/`, a Python-template rule that also matches
`apps/athar-cli/lib/`. Those three files are therefore never committed. The CLI
entry point `apps/athar-cli/bin/athar.js` and its test `apps/athar-cli/check.test.js`
both import from `../lib/` or `./lib/`. A fresh clone of the repo, or the Contabo
host, cannot run the Athar CLI or its tests. Separately, CI only builds the
frontend and runs the backend pytest suite: the 7 frontend vitest files, the
gateway `check` suite and the CLI `check` suite never run on a PR or before a
production deploy. This plan fixes both problems without changing any runtime
behavior.

## Current state

- `.gitignore` (excerpt, lines 32–34; line 33 is the culprit):

  ```
  .installed.cfg
  lib/
  lib64/
  ```

- `git check-ignore -v apps/athar-cli/lib/args.js` currently prints
  `.gitignore:33:lib/	apps/athar-cli/lib/args.js`, and `git ls-files` lists no
  `lib/` path. The three files exist only on disk:
  - `apps/athar-cli/lib/args.js` — flag parser (`parseArgs`, `flagBool`, `flagNum`, `flagStr`)
  - `apps/athar-cli/lib/practice.js` — practice dispatch; imports `./args.js` and `./practiceGate.js`
  - `apps/athar-cli/lib/practiceGate.js` — gate logic used by the CLI test
- `apps/athar-cli/bin/athar.js:2-3`:

  ```js
  import { parseArgs, flagBool } from "../lib/args.js";
  import { dispatchPractice, printPracticeHelp } from "../lib/practice.js";
  ```

- `apps/athar-cli/check.test.js:4-9` imports `./lib/args.js` and `./lib/practiceGate.js`.
- `apps/athar-cli/package.json` — no dependencies; script `"check": "node --test check.test.js"`; `engines.node >=20`. There is no lockfile, so no install step is needed.
- `apps/athar-cli/.gitignore` contains only `.run/` and `node_modules/`. It does not ignore `lib/`.
- `apps/athar-gateway/package.json` — no dependencies; script `"check": "node --test check.test.js"`. No lockfile.
- `apps/athar-gateway/check.test.js` spawns `server.js` on port `19091` with `ISLAMHOUSE_API_KEY=""`, then makes **live** HTTP calls to third-party APIs. Examples (lines 39–44 and 52–55):

  ```js
  const quran = await fetch(`http://127.0.0.1:${PORT}/v1/quran/translations/list`);
  ...
  const quranapi = await fetch(`http://127.0.0.1:${PORT}/v1/quranapi/editions/ara-quranuthmanihaf/1`);
  ...
  const timed = await fetch(`http://127.0.0.1:${PORT}/v1/qurancom/chapter_recitations/7/1?segments=true`);
  ```

  Those proxy routes call upstream services (QuranEnc/QuranAPI/Quran.com/Ummah). The test also asserts that the local muaalem engine is down (`502 muaalem_unreachable`), which holds on a CI runner. Quran.com can return 403 to GitHub runner IPs. The `frontend/` CI comment already notes that "GitHub runner IPs get 403'd by the prod sitemap".
- `frontend/package.json` — `"test": "vitest"` (watch mode on a TTY, so CI must use `vitest run`). `vitest` is in devDependencies. A `frontend/package-lock.json` exists.
- Frontend test files (all must pass): `frontend/src/composables/usePrayerTimes.test.js`, `frontend/src/auth/postAuthPath.test.js`, `frontend/src/utils/datetime.test.js`, `frontend/src/utils/lessonAudio.test.js`, `frontend/src/api/quran.test.js`, `frontend/src/api/hadeeth.test.js`, `frontend/src/api/ummahHadith.test.js`.
- `.github/workflows/ci.yml` — trigger `pull_request` to `main`. Jobs: `backend` (pytest, Mongo service) and `frontend` (display name "Frontend build"). The `frontend` job is the model to copy:

  ```yaml
    frontend:
      name: Frontend build
      runs-on: ubuntu-latest

      steps:
        - uses: actions/checkout@v4

        - uses: actions/setup-node@v4
          with:
            node-version: '20'
            cache: npm
            cache-dependency-path: frontend/package-lock.json

        - name: Install dependencies
          working-directory: frontend
          run: npm ci
  ```

- `.github/workflows/deploy.yml` — trigger `push` to `main` plus `workflow_dispatch`. Jobs: `backend-test`, `frontend-build`, then `deploy` with `needs: [backend-test, frontend-build]`. The SSH deploy runs `git pull` and `docker compose ... up -d` on the production server. **Merging anything to `main` deploys to production.**
- Git conventions: branch prefixes `feat/`, `fix/`, `chore/` (from `AGENTS.md`). Commit style is conventional, for example `chore(ux): close hard-gate audit pass on learner and admin UI` and `docs: sync AGENTS/HANDOFF/CLAUDE ...`.
- Secret check already done when this plan was written: the lib and test files contain no literal keys, tokens or PEM blocks. The only matches were variable names. You must repeat the check in step 0.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| CLI tests | `cd apps/athar-cli && npm run check` | 3 tests pass, exit 0 |
| Gateway tests (needs internet) | `cd apps/athar-gateway && npm run check` | exit 0 |
| Frontend tests | `cd frontend && npm ci && npx vitest run` | all test files pass, exit 0 |
| Ignore check | `git check-ignore -v apps/athar-cli/lib/args.js; echo $?` | prints nothing, then `1` |
| Tracked check | `git ls-files apps/athar-cli/lib` | 3 paths |
| YAML parse | `python3 -c "import yaml,sys; [yaml.safe_load(open(f)) for f in sys.argv[1:]]; print('ok')" .github/workflows/ci.yml .github/workflows/deploy.yml` | prints `ok` |

## Suggested executor toolkit

- If `actionlint` is installed (`which actionlint`), also run `actionlint .github/workflows/ci.yml .github/workflows/deploy.yml`. Expected: no output, exit 0. Skip if not installed.
- If `python3 -c "import yaml"` fails, install PyYAML with `pip3 install pyyaml`. That does not touch the repo.

## Scope

**In scope** (the only files you should modify or add):
- `.gitignore`
- `apps/athar-cli/lib/args.js` (add to git, no content change)
- `apps/athar-cli/lib/practice.js` (add to git, no content change)
- `apps/athar-cli/lib/practiceGate.js` (add to git, no content change)
- `.github/workflows/ci.yml`
- `.github/workflows/deploy.yml`

**Out of scope** (do NOT touch, even though they look related):
- `apps/athar-gateway/check.test.js` and `apps/athar-gateway/server.js`. Making the gateway suite hermetic (mocking upstreams) is a separate plan. Do not edit assertions to make CI green.
- `frontend/package.json` `"test"` script. Keep `vitest` as is; CI uses `npx vitest run` directly.
- Any `frontend/src/**/*.test.js` file, and any backend file.
- `apps/athar-cli/.gitignore`, `apps/athar-gateway/.env.example`, and any `.env` file. Never create or read real secrets into the repo.
- `plans/README.md`. This plan does not create an index. If that file exists, skip the status-row update and say so in your report.

## Git workflow

- Branch: `chore/track-cli-lib-and-ci-checks`, created from the current `HEAD` (`14050e16`). Run `git checkout -b chore/track-cli-lib-and-ci-checks` before the first edit.
- Commits (two, in this order):
  1. `chore(cli): track athar-cli lib/ excluded by root lib/ rule` (`.gitignore` + the three lib files)
  2. `chore(ci): run frontend vitest, athar-cli and gateway checks in CI and deploy`
- **Do not push, merge, or open a PR** unless the operator instructed it. Do not run `deploy-tadabbur.sh` or any deploy script.
- Do not `git add -A`. Stage only the files named in each step.

## Steps

### Step 0: Preflight (no edits)

1. Confirm the commit: `git rev-parse --short HEAD` → `14050e16`. If it differs, run the drift check above and compare excerpts; STOP on any mismatch.
2. Confirm the lib files exist on disk: `ls apps/athar-cli/lib/args.js apps/athar-cli/lib/practice.js apps/athar-cli/lib/practiceGate.js` → all three listed, exit 0. **If any is missing, STOP** (the files exist only locally; a missing file means the work cannot be done from this checkout).
3. Secret scan of the files to be committed. Report counts only, never matched text:
   `grep -cEi "(sk-[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|password *[:=] *['\"][^'\"]+['\"]|api[_-]?key *[:=] *['\"][^'\"]{8,}['\"]|bearer [A-Za-z0-9._-]{20,})" apps/athar-cli/lib/args.js apps/athar-cli/lib/practice.js apps/athar-cli/lib/practiceGate.js`
   Expected: `0` for each file. **If any count is non-zero, STOP** and report the file name and line number (`grep -nE` the same pattern with `-o` is NOT allowed; only report the line number). Do not commit that file.
4. Confirm the working tree is clean: `git status --short -- . ':!plans'` → empty (the lib files are ignored so they do not appear; the untracked `plans/` folder is expected, and every later `git status` check excludes it the same way). Any modified tracked file → STOP.

**Verify**: steps 1–4 all produce the expected output.

### Step 1: Create the branch

`git checkout -b chore/track-cli-lib-and-ci-checks`

**Verify**: `git branch --show-current` → `chore/track-cli-lib-and-ci-checks`

### Step 2: Make `apps/athar-cli/lib/` un-ignorable by adding a negation

Edit `.gitignore`: directly after the line `lib/` (line 33), add a new line `!apps/athar-cli/lib/`. Keep the existing `lib/` rule so Python `lib/` directories elsewhere stay ignored. Result, lines 32–35:

```
.installed.cfg
lib/
!apps/athar-cli/lib/
lib64/
```

A negation of a directory re-includes it only if its parent is not excluded. `apps/` and `apps/athar-cli/` are not excluded, so this works. Do not use `/lib/` (that would change behavior for other Python `lib/` folders) and do not add an `apps/athar-cli/.gitignore` rule.

**Verify**:
- `git check-ignore -v apps/athar-cli/lib/args.js; echo $?` → nothing printed, then `1`
- `git check-ignore -v backend/venv/lib/x 2>/dev/null; echo $?` → `1` or nothing for paths that were already ignored before (no new ignores appear). If you cannot construct a meaningful comparison, skip this check and note it.
- `git status --short apps/athar-cli/lib` → lists `?? apps/athar-cli/lib/`

### Step 3: Commit the lib files and the `.gitignore` change

```
git add .gitignore apps/athar-cli/lib/args.js apps/athar-cli/lib/practice.js apps/athar-cli/lib/practiceGate.js
git diff --cached --name-only
```

Expected staged list, exactly these four paths:
```
.gitignore
apps/athar-cli/lib/args.js
apps/athar-cli/lib/practice.js
apps/athar-cli/lib/practiceGate.js
```
If anything else is staged, run `git reset` and restart this step.

Then: `git commit -m "chore(cli): track athar-cli lib/ excluded by root lib/ rule"`

**Verify**: `git ls-files apps/athar-cli/lib` → exactly 3 paths; `git status --short` → empty.

### Step 4: Prove a fresh clone works

Clone the committed branch into the approved temp directory. The clone contains only committed content, so it proves the fix:

```
CLONE="/private/var/folders/00/g31_l8v91fs5fhjw7_lxt2v80000gn/T/opencode/athar-clone-004"
rm -rf "$CLONE"
git clone -q --branch chore/track-cli-lib-and-ci-checks "$PWD" "$CLONE"
cd "$CLONE/apps/athar-cli" && npm run check
```

**Verify**: the clone exists; `npm run check` exits 0 with 3 passing tests and 0 failing. Then clean up: `rm -rf "$CLONE"`. If the clone's `check` fails with `Cannot find module .../lib/args.js`, the negation is wrong → STOP.

Note: `git clone` from a local path checks out the branch named in `--branch`, so the clone reflects the commit you just made, not the working tree.

### Step 5: Run the existing checks locally (baseline, no edits)

1. `cd "/Users/swalehbaassas/AIO Devs/Athar Alilm/apps/athar-cli" && npm run check` → exit 0, 3 tests pass.
2. `cd "/Users/swalehbaassas/AIO Devs/Athar Alilm/frontend" && npx vitest run` → exit 0, 7 test files pass. If there is a failure, do not change tests. **STOP** and report the failing file name (frontend CI gating depends on this).
3. `cd "/Users/swalehbaassas/AIO Devs/Athar Alilm/apps/athar-gateway" && npm run check` → exit 0 when internet is available. If it fails, check whether the failing assertion is a network/upstream error (for example a `fetch failed` or a status 403 from `qurancom`/`quranapi`/`ummah`). Record the failing assertion in your report and **do not edit the test**. If the failure is not network-related (for example `ECONNREFUSED` on port 19091 or a wrong status code from a local route), **STOP**.

**Verify**: three results recorded; step 5.2 must pass to continue.

### Step 6: Add CI jobs to `.github/workflows/ci.yml`

Add these three jobs after the existing `frontend:` job (same 2-space indentation as `frontend:`). Do not change `backend` or `frontend`.

```yaml
  # ── Frontend: vitest unit tests ─────────────────────────────────────────────
  frontend-test:
    name: Frontend tests
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: npm
          cache-dependency-path: frontend/package-lock.json

      - name: Install dependencies
        working-directory: frontend
        run: npm ci

      - name: Run vitest
        working-directory: frontend
        run: npx vitest run

  # ── athar-cli: node --test (no dependencies, no network) ────────────────────
  cli-test:
    name: athar-cli checks
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Run checks
        working-directory: apps/athar-cli
        run: npm run check

  # ── athar-gateway: node --test. Calls LIVE third-party APIs (see note). ─────
  gateway-test:
    name: Gateway checks (live upstreams)
    runs-on: ubuntu-latest
    # Non-blocking on purpose: the suite hits Quran.com / QuranAPI / Ummah live,
    # and those can fail or 403 GitHub runner IPs without any code change.
    # Making it blocking requires mocking upstreams first (separate plan).
    continue-on-error: true

    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Run checks
        working-directory: apps/athar-gateway
        run: npm run check
```

Also, the `frontend-test`, `cli-test`, and `gateway-test` jobs must be added under the top-level `jobs:` key only once. Do not add `needs:` to any CI job.

**Verify**: `python3 -c "import yaml; d=yaml.safe_load(open('.github/workflows/ci.yml')); print(sorted(d['jobs']))"` → `['backend', 'cli-test', 'frontend', 'frontend-test', 'gateway-test']`. (YAML key `on` may appear as `True` in PyYAML output; that is normal.)

### Step 7: Add the same test jobs to `.github/workflows/deploy.yml` and gate deploy on them

1. In `deploy.yml`, insert `frontend-test` and `cli-test` jobs with the exact same bodies as in Step 6, placed after the `frontend-build` job and before the `# ── 2. SSH into server` comment. Use the job names `frontend-test`, `cli-test`, and `gateway-test`. Keep the `gateway-test` job with `continue-on-error: true` and the same comment as Step 6.
2. Change the `deploy` job's dependency line from:
   ```yaml
       needs: [backend-test, frontend-build]
   ```
   to:
   ```yaml
       needs: [backend-test, frontend-build, frontend-test, cli-test]
   ```
   Do **not** add `gateway-test` to `needs`. A live third-party outage must not block a production deploy.
3. Do not change the SSH `script:` block, `concurrency`, or the secrets comment block.

**Verify**:
- `python3 -c "import yaml; d=yaml.safe_load(open('.github/workflows/deploy.yml')); print(sorted(d['jobs'])); print(d['jobs']['deploy']['needs'])"` → jobs include `backend-test`, `cli-test`, `deploy`, `frontend-build`, `frontend-test`, `gateway-test`; needs printed as `['backend-test', 'frontend-build', 'frontend-test', 'cli-test']`.
- `git diff --stat -- .github/workflows/deploy.yml` → only additions plus a 1-line change in the `needs:` line; no deletions other than that line.

### Step 8: Validate workflow syntax (if actionlint is available)

Run the optional `actionlint` command from the toolkit section. Expected: no output, exit 0. If `actionlint` reports a finding in a job you did not add, record it and do not fix it (out of scope).

**Verify**: YAML parse commands from Step 6 and Step 7 print `ok` or the listed keys.

### Step 9: Commit the workflow changes

```
git add .github/workflows/ci.yml .github/workflows/deploy.yml
git diff --cached --name-only
```
Expected: exactly those two paths. Then:
`git commit -m "chore(ci): run frontend vitest, athar-cli and gateway checks in CI and deploy"`

**Verify**: `git status --short` → empty; `git log --oneline -2` shows the two new commits on top of `14050e16`.

### Step 10: Final report (do not push)

Report to the operator:
- Branch name and the two commit SHAs.
- Results of the step 4 clone check and the step 5 local runs (including whatever the gateway suite showed).
- Reminder that the branch is NOT pushed and that merging it to `main` triggers `deploy.yml`.

## Test plan

- No new test files. The tests this plan wires in already exist:
  - `apps/athar-cli/check.test.js` — 3 tests: `parseArgs supports equals, value, and booleans`, `gate allows clear match and blocks wrong ayah`, `wordIndicesFromMuaalemErrors maps char span`.
  - `frontend/src/**/*.test.js` — 7 files (listed in Current state).
  - `apps/athar-gateway/check.test.js` — 1 test, `health + quran translations list`, live upstreams.
- Verification: Step 4 (fresh clone runs the CLI check), Step 5 (local runs), and the YAML parse checks.

## Done criteria

Machine-checkable. ALL must hold:

- [ ] `git check-ignore -v apps/athar-cli/lib/args.js` prints nothing (exit 1)
- [ ] `git ls-files apps/athar-cli/lib` lists exactly `args.js`, `practice.js`, `practiceGate.js`
- [ ] Step 4 fresh-clone `npm run check` in `apps/athar-cli` exits 0
- [ ] `cd frontend && npx vitest run` exits 0 (from Step 5)
- [ ] `.github/workflows/ci.yml` parses and contains jobs `frontend-test`, `cli-test`, `gateway-test`
- [ ] `.github/workflows/deploy.yml` parses; `deploy.needs` equals `['backend-test', 'frontend-build', 'frontend-test', 'cli-test']`; `gateway-test` has `continue-on-error: true`
- [ ] `git diff 14050e16..HEAD --name-only` lists only: `.gitignore`, the three `apps/athar-cli/lib/*.js` files, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`
- [ ] `git branch -r --contains HEAD` does NOT list `origin/main` (nothing was pushed to or merged into main)
- [ ] No secret values in the diff: `git diff 14050e16..HEAD | grep -cE "BEGIN [A-Z ]*PRIVATE KEY|sk-[A-Za-z0-9]{16,}"` → `0`

## STOP conditions

Stop and report back (do not improvise) if:

- Any of `apps/athar-cli/lib/args.js`, `practice.js`, `practiceGate.js` is missing (they exist only locally; the fix cannot proceed from this checkout).
- The secret scan in Step 0.3 finds a match in a lib file. Do not commit it.
- Anything in `git diff --cached` beyond the expected paths appears.
- The fresh-clone check in Step 4 still fails with a missing-module error after the `.gitignore` change.
- `frontend` `npx vitest run` fails in Step 5.2. Gating deploy on a failing suite is not acceptable; report which file fails.
- The gateway suite fails for a reason that is not a network or upstream error (Step 5.3).
- You are tempted to edit `apps/athar-gateway/check.test.js`, `frontend/package.json`, or any frontend test to make a check pass.
- You are tempted to `git push`, merge to `main`, or run a deploy script. Do not do any of these.
- The current branch is `main` at any point. Stop before committing.

## Maintenance notes

For the owner of CI and deploy after this lands:

- **Merging to `main` deploys production.** The `deploy` job now waits on `frontend-test` and `cli-test`. If those become flaky, production deploys are blocked. Fix the flake; do not remove the `needs` entry.
- **Gateway suite is live.** `gateway-test` is `continue-on-error: true` and is not in `deploy.needs`. Quran.com can return 403 to GitHub runner IPs (the `frontend/` CI comment already notes this for the prod sitemap). A follow-up plan should mock the upstreams in `apps/athar-gateway/check.test.js` so the suite can become blocking. Do not make it blocking before that.
- **`muaalem` assertion.** The gateway test expects `502 muaalem_unreachable`, which holds because no muaalem engine runs on the CI runner. If someone sets `MUAALEM_URL` in the CI env, that assertion breaks.
- **`.gitignore` negation.** The `!apps/athar-cli/lib/` line only works while `apps/athar-cli/` is not excluded by a parent rule. Any future broad `lib/` rule must keep this exception.
- **`frontend` `npm test` is watch mode.** CI uses `npx vitest run` on purpose. Do not switch CI to `npm test`.
- **Reviewer focus**: the diff of `deploy.yml` (only the new jobs and the `needs:` line should change) and the `.gitignore` negation placement.
