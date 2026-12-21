# FlowDesk Development Workflow & Plan

FlowDesk uses **pragmatic trunk-based development** on `master` (default branch): fast enough for a solo personal app, safe enough to avoid breaking the live PWA, Render API, NeonDB, or Android widget.

> We intentionally keep `master` as the default branch (no heavy GitFlow `develop`/`release` branches) and rely on short-lived branches + PRs + **Squash & Merge**.

---

## 1. Tiered Change Rules

| Tier | Change Type | Workflow | Why |
| :--- | :--- | :--- | :--- |
| **Tier 1** | Docs, typos, README, comments | Direct push to `master` is OK | Zero runtime risk; `paths-filter` in `.github/workflows/ci.yml` skips backend/frontend jobs. |
| **Tier 2** | Features, bug fixes, deps, CI, Android widget | Branch → PR → CI + Preview → **Squash & Merge** → delete branch | Catches broken builds before auto-deploying Vercel/Render and avoids wasted Render rebuilds. |
| **Tier 3** | DB / Alembic migrations & breaking API contracts (e.g. `X-Widget-Token`) | Branch → PR → **expand-and-contract** | Prevents 500s during the manual production migration window and accounts for SQLite vs. Postgres differences. |
| **Tier 4** | Urgent production hotfix | Fix branch + fast PR (or direct push if live planner is down) | Don't let process block recovering your own app. |

---

## 2. Branch Naming & Commits

Use short-lived branches with Conventional Commit prefixes:
- `feat/<short-name>` — new features
- `fix/<short-name>` — bug fixes
- `ci/<short-name>` — GitHub Actions / deployment workflows
- `chore/<short-name>` — dependencies, tooling, workflow docs
- `docs/<short-name>` — documentation-only updates

```bash
git checkout -b feat/your-feature-name
```

When merging PRs, use **Squash & Merge** with a clean Conventional Commit title (e.g. `feat(planner): add quick reschedule chip`), then delete the branch.

---

## 3. Pre-Push Checklist

Verify locally before pushing a branch:
- **Backend** (runs on SQLite in CI — verify Postgres-specific queries separately if touched):
  ```bash
  cd backend
  pytest
  ```
- **Frontend** (catches TypeScript/Next.js build errors):
  ```bash
  cd frontend
  npm run build
  ```
- **Android Widget** (`android-widget/`): Opening a PR touching `android-widget/**` automatically runs `Build Android Widget APK` to verify the Kotlin/Gradle build without publishing an artifact.

---

## 4. Pull Requests & Previews

1. Push your branch to GitHub (`git push -u origin <branch>`).
2. Open a Pull Request against `master`.
3. Wait for required checks to pass:
   - `CI` (`backend-tests` / `frontend-build` as triggered by `paths-filter`)
   - `Build Android Widget APK` (when `android-widget/**` changes)
4. For frontend changes, test the auto-generated **Vercel Preview URL** on desktop/mobile.
5. **Squash & Merge** into `master` and delete the branch.

---

## 5. Deployment

Merging to `master` triggers:
- **Frontend:** Auto-deploys to Vercel.
- **Backend:** Auto-deploys to Render (verify **Auto-Deploy** is enabled and build filter includes `backend/`).
- **Android Widget:** Publishes `flowdesk-widget-apk` artifact on `master` pushes (or manual `workflow_dispatch`). Tag releases (e.g. `v1.2.0`) only when shipping a user-facing APK update.

> **Branch Protection / Ruleset (`master`):** Keep a lightweight GitHub Ruleset requiring CI checks to pass on PRs, with **admin bypass enabled** for Tier 1 doc pushes and Tier 4 emergency hotfixes.

---

## 6. Database Migrations (Expand-and-Contract)

CI tests against **SQLite**, not Neon Postgres, and production migrations are applied manually.

For **Tier 3** schema changes:
1. **Expand (additive first):** Add new nullable columns/tables/indexes in a migration that stays compatible with the currently deployed code.
2. **Test against Postgres:** Ideally verify the migration against a **NeonDB branch** (free tier) or local Postgres—especially for `pgvector`, `tsvector`, `CASE`, and `asyncpg` types.
3. **Apply before/with deploy:** Run the migration on production **right before merging** additive changes so Render never serves code expecting a missing column:
   ```powershell
   $env:DATABASE_URL="your_prod_url"; .\venv\Scripts\python.exe -m alembic upgrade head
   ```
4. **Contract (cleanup later):** Remove deprecated columns/endpoints only in a follow-up PR after the new code is live and stable.

---

## 7. Small Future Improvements

- Optionally add a Neon dev branch or Postgres service container in CI for `pgvector`/FTS smoke tests.
- Re-enable **Releases** on the GitHub homepage if you begin attaching versioned `flowdesk-widget.apk` binaries to tagged GitHub Releases.
- Keep **Renovate/Dependabot** manual or scoped to monthly batches so free-tier deploys stay calm.
