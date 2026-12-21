# FlowDesk Setup & Commands

## 🚀 How to Start

### 1. Backend (FastAPI)
```powershell
# Navigate to backend directory
cd backend

# Activate virtual environment
.\venv\Scripts\activate

# Start the dev server with hot reload
.\venv\Scripts\python.exe -m uvicorn main:app --reload
```

### 2. Frontend (Next.js 16)
```powershell
# Navigate to frontend directory
cd frontend

# Start the dev server
npm run dev
```

---

## 🗄️ Database Migrations (Alembic)

All alembic commands should be run from the `backend/` directory with the `venv` activated.

```powershell
# 1. Create a new migration automatically (detects model changes)
alembic revision --autogenerate -m "description_of_changes"

# 2. Apply all pending migrations to the database
alembic upgrade head

# 3. Revert the last migration (use with caution)
alembic downgrade -1

# 4. View migration history
alembic history --verbose
```

> **Production rule:** CI runs on SQLite, while `backend/render.yaml` runs `alembic upgrade head` on Render builds. For schema or breaking API changes, follow the **expand-and-contract** workflow in [CONTRIBUTING.md](CONTRIBUTING.md) (test on Postgres/Neon branch before merging to `master`).

---

## 🚀 Deployment Optimization

To ensure that backend changes don't trigger frontend builds (and vice versa), configure your deployment platforms as follows:

### 1. Vercel (Frontend)
1. Go to **Settings > Git**.
2. Find the **Ignored Build Step** section.
3. Select **Command** and enter:
   ```bash
   git diff --quiet HEAD^ HEAD -- .
   ```
   *(Note: This assumes your **Root Directory** in Vercel is set to `frontend`. If it is NOT set, use `git diff --quiet HEAD^ HEAD -- frontend` instead.)*
   
   *This tells Vercel: "If there are no changes in this folder since the last commit, skip this build."*

### 2. Render (Backend)
1. Go to your Web Service **Settings**.
2. Scroll to **Build & Deploy**.
3. Find **Build Filter**.
4. Set it to only include the `backend/` directory.
   *This ensures Render only restarts your API when backend code is updated.*

---

## 🔖 Bookmarklet & Mobile Sharing
- **Desktop:** The latest bookmarklet code is in `BOOKMARKLET.js` (also copyable from **Settings** inside FlowDesk).
- **Android PWA & Native Widget APK:** Install FlowDesk from Chrome (**Add to Home screen**) for icon shortcuts (`Today`, `Add Note`, `Search`) and Share Sheet integration (`/save`). For a real home-screen widget with full CRUD (no KWGT/HTTP Shortcuts needed), download **`flowdesk-widget.apk`** from **GitHub → Actions → Build Android Widget APK → Artifacts**, install it, and paste your task-scoped Widget URL/token from **Settings**. See [android-widget/README.md](android-widget/README.md) for details.

## ⚙️ GitHub Actions Secrets
Configure these in **GitHub → Settings → Secrets and variables → Actions**:
- `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` — used by `.github/workflows/keepalive-redis.yml` (pings Upstash every 3 days to prevent 14-day inactivity deletion without touching Render/Neon).
- `BACKEND_URL` & `NOTIFICATION_SECRET` — used by `.github/workflows/morning-digest-backup.yml` (daily `01:20 UTC` / `06:50 AM IST` digest via `X-Notification-Token` header).
- `ANDROID_DEBUG_KEYSTORE_BASE64` *(optional)* — base64-encoded PKCS12 debug keystore used by `.github/workflows/build-android-widget.yml` so every future APK is signed with the same key and installs **in-place** without uninstalling or re-pasting your widget token.
