# Fix plans

Written against commit `14050e16` (2026-12-29). Executed on local branch `chore/audit-fixes`; nothing pushed or merged.

Plan 001 server steps: the server was healthy at `14050e16` with no leftover container; a verified backup is in `/root/athar-backups/20261229T171828Z`.

## Order

| Order | Plan | Priority | Depends on | Status |
|---|---|---|---|---|
| 1 | [001 Reliable deploy, backup, rollback](001-reliable-deploy-backup-rollback.md) | P1 | server diagnosis (operator) | DONE on `chore/audit-fixes`, not merged |
| 2 | [004 Track CLI `lib/`, run all tests in CI](004-track-cli-lib-and-ci-checks.md) | P1 | merge after 001 | DONE on `chore/audit-fixes`, not merged |
| 3 | [002 Block admin privilege escalation](002-block-admin-privilege-escalation.md) | P1 | merge after 001 | DONE on `chore/audit-fixes`, not merged |
| 4 | [003 Admin editors: failed-load data loss](003-admin-editors-failed-load-data-loss.md) | P1 | merge after 001 | DONE on `chore/audit-fixes`, not merged |
| 5 | [005 Enforce content visibility](005-enforce-content-visibility.md) | P1 | merge after 001 | DONE on `chore/audit-fixes`, not merged |
| 6 | [006 Faster deploys](006-faster-deploys.md) | P2 | 001 | Step 1 DONE on `chore/audit-fixes`; step 2 not done |

## Read before executing any plan

- **Merging to `main` deploys production.** Branches can be worked on in any order, and do not run a manual deploy while GitHub is deploying.
- 001, 004 and 006 all edit `.github/workflows/deploy.yml`. A drift check that shows only an earlier plan's changes is expected; compare the excerpts before going on.
- `plans/` is untracked. An executor working in a separate worktree needs the plan file copied in.
- Backend tests delete records. Run them only against a disposable MongoDB. On this Mac the command is `python3`, and pytest is not installed; use a virtual environment.

## Decisions for the owner

1. Keep auto-deploy on push, or change the contract rule that says `git push` is not production (001).
2. Should a user manager without curriculum rights still be able to reset a scholar's password? (002)
3. Should progress and quiz writes require enrollment? (005)
4. Should a bad sitemap fail the production build? Compose currently allows the fallback (006).
5. Allow adding `jsdom` as a test dependency (003).

## Not yet planned

The rest of the audit findings: recitation practice warning and race conditions, login session handling, gateway limits, email campaigns, dependency advisories, and others reported in chat.
