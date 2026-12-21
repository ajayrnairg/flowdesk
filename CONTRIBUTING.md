# FlowDesk Development Workflow

## 1. Feature Branches
Create a feature branch for new work:
```bash
git checkout -b feature/your-feature-name
```

## 2. Local Environment
- **Backend**: `http://localhost:8000` (FastAPI)
- **Frontend**: `http://localhost:3000` (Next.js 16)
- **Android Widget**: Built automatically in GitHub Actions (no local Android Studio required)

## 3. Pre-Push Checklist
- **Backend**: Run tests
  ```bash
  cd backend
  pytest
  ```
- **Frontend**: Type-check & build
  ```bash
  cd frontend
  npx tsc --noEmit
  npm run build
  ```
- **Android Widget**: Push changes under `android-widget/` — `.github/workflows/build-android-widget.yml` compiles and uploads `flowdesk-widget.apk` as an artifact.

## 4. Pull Requests & CI
1. Push your branch to GitHub and open a Pull Request against `master`.
2. Path-filtered CI (`.github/workflows/ci.yml`) runs only the suites matching changed folders (`backend/` or `frontend/`).

## 5. Deployment
Merging to `master` triggers automated deployments:
- **Frontend**: Auto-deploys to Vercel.
- **Backend**: Auto-deploys to Render (`render.yaml` runs `pip install -r requirements.txt && alembic upgrade head` on build).
- **Android Widget**: Rebuilds `flowdesk-widget.apk` in GitHub Actions (in-place upgrade if `ANDROID_DEBUG_KEYSTORE_BASE64` secret is configured).

## 6. Manual Migration (Backup)
If you ever need to run Alembic migrations manually against production:
```powershell
$env:DATABASE_URL="your_prod_url"; .\venv\Scripts\python.exe -m alembic upgrade head
```
