# FlowDesk

> A unified personal productivity system combining a multi-horizon task planner, a native Android CRUD widget, and a Hybrid RAG knowledge library — architected to run on 100% free tiers.

**Live App:** [flowdesk-sand.vercel.app](https://flowdesk-sand.vercel.app) · **Deep-Dive Docs:** [`docs/`](docs/architecture_overview.md) · **Android Widget:** [`android-widget/`](android-widget/README.md)

FlowDesk solves personal context-switching by bridging **daily execution** and **long-term knowledge retention**. Capture URLs, YouTube videos, GitHub repos, PDFs, or pasted Markdown notes from desktop or Android, get instant AI summaries, ask natural-language questions powered by Hybrid RAG (vector + full-text + keyword fusion), and manage tasks from either the PWA or a lightweight native Android home-screen widget.

---

## ✨ Key Features

- **✅ Frictionless Multi-Horizon Planner**
  - 2-second inline **Quick Add** (`Today` / `Tomorrow` / `This Week` / `This Month` / priority chips) + optional `Start / Scheduled Date` and `Deadline` (`+3d` / `+1w` / `+1m`) with zero silent date shifting.
  - Calm **Overdue Triage** inside `Today` (1-tap `Today`, `Week`, `Done`, `Drop`), Undo toasts, URL-synced tabs, and proper SQL `CASE` priority sorting (`HIGH → MEDIUM → LOW`).
  - Cadence-aware, duplicate-proof **Routines** (`DAILY` / `WEEKLY` / `MONTHLY`, guarded by partial unique index `uq_tasks_recurring_instance`) with **streaks, pause/resume, and 14-day progress dots**.
- **📥 Unified Library & In-App Reader**
  - Merged `Library` (`All` grid / `Shelves` / `Queue`) covering **7 content types**: Articles, YouTube, GitHub Repos, Twitter/X, LinkedIn, PDFs, and **pasted Markdown Notes**.
  - Unified 3-tab composer (`URL` / `Paste Text` / `PDF`) with auto-title generation, smart URL detection, server-side content classification, and full-field keyword filtering (`title`, `summary`, `raw_text`, `url`, `tags`).
  - **In-App Reader / Editor Drawer** for every item — read, edit, tag, star, update read status, re-index for search, or open original URL.
  - Deduplicated unread counts across overlapping collections (`<= 4` SQL queries, zero N+1).
- **🧠 Hybrid AI Search (RAG v2)**
  - Fuses **`pgvector` HNSW cosine similarity**, **Postgres `tsvector` GIN full-text search**, and **item-level keyword matching** (`title`, `url`, `tags`, `summary`, `raw_text`) via **Reciprocal Rank Fusion (RRF)**.
  - Context-enriched chunking (`Title | Type | Tags | Source`), boilerplate stripping, per-chunk `types.Content` embeddings on `models/gemini-embedding-2` (768-dim), and per-document diversity capping (max 2 chunks/doc).
  - Synthesizes answers via `gemini-2.5-flash` with **clickable `[1]`/`[2]` citation pills** opening the Reader Drawer, grouped **All Relevant Items**, match-type badges (`Keyword + Meaning` / `Keyword` / `Semantic`), and dynamic suggestions from your saved content.
- **📱 Native Android CRUD Widget APK (`android-widget/`, v1.1.0)**
  - Standalone **~3 MB Kotlin + XML `RemoteViews` APK** (zero Compose/Glance bloat, no KWGT/HTTP Shortcuts needed, **built automatically in GitHub Actions**).
  - Scrollable task list, **`Today` / `Week` / `Month`** switcher with live counts, **1-tap checkboxes** (optimistic sync), and translucent **Add / Edit / Move / Delete popup** right over your home screen.
  - **Fully resizable (`110×70dp` → `600×900dp`)** with responsive short/tiny/narrow layouts, 30-min OS auto-refresh, and reusable keystore support for seamless in-place updates.
  - Authenticates via task-scoped **`X-Widget-Token`** header (revocable anytime in **Settings**).
- **⚡ Production-Ready Redis & Zero-Cost Ops**
  - **30-day versioned Upstash Redis search cache** with O(1) `search_ver:{user_id}` invalidation on every Library mutation.
  - Atomic fixed-window **rate limiter** (20 AI searches/min/user) protecting free-tier Gemini quota, plus live hit/miss observability stats in **Settings**.
  - **GitHub Actions keepalive** (`keepalive-redis.yml`) pings Upstash REST `/ping` every 3 days to prevent 14-day inactivity deletion — **0 Render hours, 0 Neon CU-hours**.
  - `/health` performs **zero database queries**, keeping Neon scaled to zero when idle.
- **🔔 Morning Digest & PWA**
  - Email (**Resend**) + **Web Push (VAPID)** morning digests triggered daily by `.github/workflows/morning-digest-backup.yml` (`X-Notification-Token` header).
  - Installable PWA with icon `shortcuts` (`Today`, `Add Note`, `Search`), Android **`share_target`** (`/save`), and desktop bookmarklet (`BOOKMARKLET.js`).

---

## 🏗 System Architecture

```mermaid
graph TD
    subgraph Client
        Browser["Web / PWA (Next.js 16 / Vercel)"]
        Widget["Android Widget APK (Kotlin RemoteViews)"]
    end

    subgraph AuthLayer [Auth Layer]
        Clerk["Clerk Auth (RS256 JWT)"]
    end

    subgraph AppLayer [Application Layer]
        FastAPI["FastAPI Backend (Render)"]
    end

    subgraph DataLayer [Data Layer]
        Neon["NeonDB (Postgres + pgvector HNSW + FTS GIN)"]
        Redis["Upstash Redis (30d Cache + Rate Limit + Stats)"]
    end

    subgraph ExtServices [External Services]
        Extractors["Extractors (Jina, YouTube, GitHub, pypdf)"]
        Gemini["Google Gemini (gemini-embedding-2 & 2.5-flash)"]
        Notifiers["Resend Email & Web Push (VAPID)"]
    end

    subgraph Automation [GitHub Actions]
        DigestCron["Morning Digest (daily)"]
        RedisPing["Redis Keepalive (every 3 days)"]
        ApkBuild["Android Widget APK Build"]
    end

    Browser -- "Login / JWT" --> Clerk
    Clerk -- "Verify RS256" --> FastAPI
    Browser -- "REST API" --> FastAPI
    Widget -- "X-Widget-Token (Tasks CRUD)" --> FastAPI

    FastAPI -- "URL / Repo / Video / PDF" --> Extractors
    FastAPI -- "Summaries, Titles, Embeddings, Synthesis" --> Gemini
    FastAPI <--> |"Relational + Vectors + FTS"| Neon
    FastAPI <--> |"Versioned Cache + Rate Limit"| Redis

    DigestCron -- "POST /notifications/send-digest" --> FastAPI
    RedisPing -- "Direct REST /ping" --> Redis
    FastAPI -- "Digest Delivery" --> Notifiers
```

---

## 🛠 Tech Stack

| Domain | Technologies |
| :--- | :--- |
| **Frontend / PWA** | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4, shadcn/ui, Radix UI |
| **Android Widget** | Kotlin, XML `RemoteViews`, `RemoteViewsService`, `HttpURLConnection` (~3 MB APK) |
| **Backend** | FastAPI, Python 3.11+, Pydantic v2 |
| **Database & ORM** | PostgreSQL (NeonDB), `pgvector` (HNSW), Postgres FTS `tsvector` (GIN), SQLAlchemy 2.0 (`asyncio` + `greenlet`), Alembic |
| **AI / RAG** | Google `google-genai` SDK (`gemini-2.5-flash`, `models/gemini-embedding-2`), LangChain text splitters |
| **Caching & Limiting** | Upstash Redis (REST API — 30d versioned cache, fixed-window rate limiter, hit/miss stats) |
| **Extraction** | Jina AI Reader, `youtube-transcript-api`, GitHub REST API, `pypdf` |
| **CI/CD & Automation** | GitHub Actions (`ci.yml`, `build-android-widget.yml`, `keepalive-redis.yml`, `morning-digest-backup.yml`) |
| **Infrastructure** | Vercel (Web/PWA), Render (API), Clerk (Auth), Resend (Email), Web Push (VAPID) |

---

## ⚙️ Getting Started

### Prerequisites
- Node.js 18+
- Python 3.11+
- Free accounts: [NeonDB](https://neon.tech/), [Clerk](https://clerk.com/), [Upstash](https://upstash.com/), [Resend](https://resend.com/), [Google AI Studio](https://aistudio.google.com/)

### 1. Backend
```bash
git clone https://github.com/ajayrnairg/flowdesk.git
cd flowdesk/backend

python -m venv venv
source venv/bin/activate  # Windows: .\venv\Scripts\activate

pip install -r requirements.txt
cp .env.example .env      # fill in values below
alembic upgrade head
uvicorn main:app --reload --port 8000
```

### 2. Frontend
```bash
cd ../frontend
npm install
cp .env.example .env.local  # fill in values below
npm run dev
```

### 3. Enable `pgvector` (First-Time NeonDB Setup)
```sql
CREATE EXTENSION IF NOT EXISTS vector;
```
*(HNSW and FTS GIN indexes are created automatically by Alembic migrations.)*

### 4. Android Widget APK (Zero Local Installs)
Download `flowdesk-widget.apk` from **GitHub → Actions → Build Android Widget APK → Artifacts**, install it on your Android phone, and paste your Widget URL/token from **FlowDesk → Settings**. Full guide: [`android-widget/README.md`](android-widget/README.md).

---

## 🔐 Environment Variables

### Backend (`backend/.env`)

| Variable | Description | Required? |
| :--- | :--- | :--- |
| `DATABASE_URL` | NeonDB connection string (`postgresql+asyncpg://...`) | Yes |
| `CLERK_JWT_SIGNING_KEY` | Clerk RS256 public PEM key | Yes |
| `GEMINI_API_KEY` | Google Gemini API key (summaries, titles, embeddings, RAG) | Yes |
| `RESEND_API_KEY` | Transactional email API key | Yes |
| `NOTIFICATION_SECRET` | Shared secret for `X-Notification-Token` digest webhook | Yes |
| `VAPID_PRIVATE_KEY` / `VAPID_PUBLIC_KEY` / `VAPID_CLAIM_EMAIL` | Web Push VAPID keys & contact email | Yes |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis REST credentials (app fails open if omitted) | Recommended |
| `GITHUB_TOKEN` | Fine-grained PAT for GitHub README extraction | Optional |
| `EMBEDDING_MODEL` | Embedding model (default: `models/gemini-embedding-2`) | Optional |

### Frontend (`frontend/.env.local`)

| Variable | Description | Required? |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_API_URL` | FastAPI backend URL (e.g. `http://localhost:8000`) | Yes |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key | Yes |
| `CLERK_SECRET_KEY` | Clerk secret key (server-side only) | Yes |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Matches backend `VAPID_PUBLIC_KEY` | Yes |

### GitHub Actions Secrets
See [`SETUP.md`](SETUP.md#️-github-actions-secrets) for `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `BACKEND_URL`, `NOTIFICATION_SECRET`, and optional `ANDROID_DEBUG_KEYSTORE_BASE64`.

---

## 📂 Project Structure

```text
flowdesk/
├── .github/workflows/        # CI, Android APK build, Redis keepalive, daily digest
├── android-widget/           # Standalone Kotlin RemoteViews CRUD widget (~3 MB APK)
├── backend/
│   ├── alembic/              # Database migrations (head: c1f4a2e8b901)
│   ├── core/                 # Config, DB session (NullPool), Clerk RS256 auth
│   ├── models/               # SQLAlchemy ORM models
│   ├── routers/              # auth, tasks (+ widget CRUD), knowledge, collections, search, notifications
│   ├── schemas/              # Pydantic v2 schemas
│   ├── services/             # Hybrid RAG v2, extractors, Redis cache/limiter, digest, email/push
│   ├── tests/                # pytest suite
│   ├── main.py               # FastAPI entry point & zero-DB /health
│   └── requirements.txt
├── frontend/
│   ├── app/                  # Next.js 16 App Router (planner, library, search, save, settings)
│   ├── components/           # Task dialogs, AddKnowledgeDialog, ItemReaderDrawer, shadcn/ui
│   ├── hooks/                # Memoized useApi() hook (Clerk JWT injection)
│   ├── lib/                  # API helpers, timezone-safe dates.ts, Web Push
│   └── public/               # PWA manifest.json (shortcuts + share_target), sw.js, icons
├── docs/                     # Detailed architecture, schema, API, frontend & RAG flow docs
├── ARCHITECTURE.md           # High-level system design & rationale
├── BOOKMARKLET.js            # Desktop browser clip bookmarklet
├── CONTRIBUTING.md           # Branching, testing & deployment workflow
└── SETUP.md                  # Local setup, deployment filters & GitHub secrets
```

---

## 🧠 Key Design Decisions

1. **Hybrid RAG in Postgres (`pgvector` + FTS `tsvector` + RRF)** — Keeps vectors, relational ownership (`WHERE user_id = ?`), and keyword indexes in a single NeonDB database with cascading deletes, avoiding a separate managed vector DB while ensuring exact repo/note names are never drowned out by generic semantic chunks.
2. **Per-chunk `types.Content` embedding with `gemini-embedding-2`** — Wrapping each chunk in its own `types.Content` prevents `gemini-embedding-2` from collapsing a batch of strings into a single averaged embedding.
3. **GitHub Actions Keepalive over UptimeRobot** — Direct Upstash REST `/ping` every 3 days prevents 14-day inactivity deletion at **0 Render hours** and **0 Neon CU-hours**; `/health` never queries Postgres.
4. **Pure Kotlin `RemoteViews` APK over PWA-only or Flutter/RN** — Standard PWAs cannot register native Android widgets. A pure Kotlin XML widget builds to ~3 MB in GitHub Actions with zero third-party apps (no KWGT / HTTP Shortcuts) and zero local Android Studio installs.
5. **Jina AI Reader over Headless Browsers** — Clean Markdown extraction for articles without blowing Render's 512 MB free-tier RAM limit.

---

## 📚 Documentation Index

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — System overview & design rationale
- [`SETUP.md`](SETUP.md) — Local commands, deploy filters, bookmarklet & GitHub secrets
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — Workflow, tests & migrations
- [`android-widget/README.md`](android-widget/README.md) — Widget APK install, resizing & in-place signing
- [`docs/architecture_overview.md`](docs/architecture_overview.md) · [`docs/data_models.md`](docs/data_models.md) · [`docs/backend_api_map.md`](docs/backend_api_map.md) · [`docs/frontend_architecture.md`](docs/frontend_architecture.md) · [`docs/flow_knowledge_base.md`](docs/flow_knowledge_base.md)
