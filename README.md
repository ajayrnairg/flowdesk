# FlowDesk
> A unified personal productivity system combining a smart task planner with an AI-powered knowledge base.

FlowDesk is a full-stack application built to solve my own context-switching problem. It bridges the gap between daily task execution and long-term knowledge retention. By integrating a multi-horizon task planner with a Retrieval-Augmented Generation (RAG) pipeline, it allows users to save content from across the web, summarize it instantly, and search their personal knowledge base using natural language.

## 🚀 Key Features & Technical Highlights

* **🧠 Hybrid AI Knowledge Base (RAG v2):** Combines `pgvector` HNSW cosine similarity with Postgres `tsvector` GIN full-text search and item-level keyword matching (title/URL/tags/summary), fused via **Reciprocal Rank Fusion (RRF)** with per-document diversity capping. Powered by `gemini-2.5-flash` and `models/gemini-embedding-2` (768-dim per-chunk `types.Content` embeddings).
* **📥 Unified Library & Omni-Source Ingestion:** Single merged `Library` (`All` / `Shelves` / `Queue`) supporting 7 content types (Articles, YouTube, GitHub Repos, Twitter/X, LinkedIn, PDFs, and **pasted Markdown Notes**) plus an **In-App Reader / Editor Drawer**.
* **✅ Frictionless Multi-Horizon Planner:** 2-second inline Quick Add, `Start / Scheduled Date` quick chips + optional `Deadline`, calm **Overdue Triage** inside `Today`, SQL `CASE` priority sorting (`HIGH → MEDIUM → LOW`), cadence-aware duplicate-proof **Routines** with 14-day streaks, and URL-synced tabs.
* **📱 PWA & Native Android Widget APK:** Installable PWA with icon `shortcuts`, Android `share_target` (`/save`), Web Push (VAPID), **plus** a standalone **~2–3 MB Kotlin `RemoteViews` Android widget APK** (`android-widget/`, built in GitHub Actions) featuring `Today / Week / Month` tabs, 1-tap checkboxes, and popup Add/Edit/Delete via task-scoped `X-Widget-Token` endpoints.
* **⚡ Production-Ready Redis & Backend Patterns:** Built with `asyncpg` + SQLAlchemy 2.0 (`sqlalchemy[asyncio]`, `greenlet`). Features **30-day versioned Upstash Redis search cache** with O(1) version-bump invalidation, atomic fixed-window **rate limiting**, hit/miss observability stats, and strict ownership-scoped queries.
* **💸 Zero-Cost Architecture:** Designed for the free tiers of Vercel, Render, Neon (scaled to zero — `/health` never queries Postgres), Upstash (kept alive via a **GitHub Actions** cron hitting Upstash `/ping` every 3 days), Resend, and Google AI Studio.

---

## 🏗 System Architecture

FlowDesk relies on a decoupled frontend/backend architecture, utilizing serverless functions and background workers to ensure the main API thread remains fast and responsive during heavy LLM and web-scraping operations.

```mermaid
graph TD
    %% Subgraphs / Groupings
    subgraph Client
        Browser["User Browser / PWA (Next.js 16 / Vercel)"]
    end

    subgraph AuthLayer [Auth Layer]
        Clerk["Clerk Auth"]
    end

    subgraph AppLayer [Application Layer]
        FastAPI["FastAPI Backend (Render)"]
    end

    subgraph DataLayer [Data Layer]
        Neon["NeonDB (Postgres + pgvector + FTS GIN)"]
        Redis["Upstash Redis (30d Cache + Rate Limit)"]
    end

    subgraph ExtServices [External Services]
        Extractors["Content Extractors<br/>(Jina, YouTube, GitHub, pypdf)"]
        Gemini["Google Gemini API<br/>(gemini-embedding-2 & gemini-2.5-flash)"]
        Notifiers["Notification Services<br/>(Resend & Web Push VAPID)"]
    end

    subgraph Scheduling
        Cron["GitHub Actions (Digest + Redis Keepalive)"]
    end

    %% 1. Auth Flow
    Browser -- "1. Login / Authenticate" --> Clerk
    Clerk -- "1. Validate Token / Identity" --> FastAPI

    %% 2. Ingestion Flow (Save URL)
    Browser -- "2. Save URL" --> FastAPI
    FastAPI -- "2. Request Page Content" --> Extractors
    Extractors -- "2. Raw Text / Metadata" --> FastAPI
    FastAPI -- "2. Request Summary" --> Gemini
    Gemini -- "2. 2-Sentence Summary" --> FastAPI
    FastAPI -- "2. Store Item & Summary" --> Neon

    %% 3. Semantic Search Flow
    Browser -- "3. Search Query" --> FastAPI
    FastAPI -- "3. Embed Query" --> Gemini
    Gemini -- "3. Query Vector (list[float])" --> FastAPI
    FastAPI -- "3. Cosine Similarity Search" --> Neon
    Neon -- "3. Relevant Chunks" --> FastAPI
    FastAPI -- "3. Synthesise Answer" --> Gemini
    Gemini -- "3. Final Answer String" --> FastAPI
    FastAPI -- "3. Return Search Results" --> Browser

    %% 4. Digest Flow
    Cron -- "4. Trigger Morning Digest" --> FastAPI
    FastAPI -- "4. Fetch Tasks & Unread Items" --> Neon
    Neon -- "4. Query Results" --> FastAPI
    FastAPI -- "4. Dispatch Email & Push" --> Notifiers
    Notifiers -- "4. Deliver Notification" --> Browser

    %% 5. Caching Flow
    FastAPI <--> |"5. Check/Set Search Cache"| Redis

    %% Styling 
    classDef primary fill:#f8fafc,stroke:#94a3b8,stroke-width:2px,color:#0f172a;
    classDef highlight fill:#e2e8f0,stroke:#64748b,stroke-width:2px,color:#0f172a;
    class Browser,Clerk,FastAPI,Neon,Redis,Extractors,Gemini,Notifiers,Cron primary;
    class AppLayer highlight;
```

---

## 🛠 Tech Stack

| Domain | Technologies |
| :--- | :--- |
| **Frontend** | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4, shadcn/ui |
| **Backend** | FastAPI, Python 3.11+, Pydantic v2 |
| **Database & ORM** | PostgreSQL (NeonDB), `pgvector` (HNSW), FTS `tsvector` (GIN), SQLAlchemy 2.0 (`asyncio` + `greenlet`), Alembic |
| **AI / NLP** | LangChain text splitters, Google Gemini API (`gemini-2.5-flash`, `models/gemini-embedding-2`) |
| **Caching & Limiting** | Upstash Redis (Serverless REST API — 30d versioned cache, rate limiter, hit/miss stats) |
| **Extraction** | Jina AI Reader, YouTube Transcript API, GitHub REST API, `pypdf` |
| **Scheduling & CI** | GitHub Actions (`ci.yml`, `morning-digest-backup.yml`, `keepalive-redis.yml`) |
| **Infrastructure** | Vercel (Web/PWA), Render (API), Clerk (Auth), Resend (Email), Web Push (VAPID) |

---

## ⚙️ Getting Started

### Prerequisites
* Node.js 18+
* Python 3.11+
* Accounts for: [NeonDB](https://neon.tech/), [Clerk](https://clerk.com/), [Upstash](https://upstash.com/), [Resend](https://resend.com/)
* [Google Gemini API Key](https://aistudio.google.com/)

### 1. Backend Setup
```bash
# Clone the repository
git clone https://github.com/yourusername/flowdesk.git
cd flowdesk/backend

# Create and activate virtual environment
python -m venv venv
source venv/bin/activate  # On Windows use `venv\Scripts\activate`

# Install dependencies
pip install -r requirements.txt

# Set up your .env file (see Environment Variables section below)
cp .env.example .env

# Run database migrations
alembic upgrade head

# Start the FastAPI server
uvicorn main:app --reload --port 8000
```

### 2. Frontend Setup
```bash
cd ../frontend

# Install dependencies
npm install

# Set up your .env.local file
cp .env.example .env.local

# Start the Next.js development server
npm run dev
```

### 3. First-Time Database Setup
Before testing the RAG pipeline, you must enable the pgvector extension and initialize the HNSW index. Connect to your NeonDB SQL editor and run:
```sql
CREATE EXTENSION IF NOT EXISTS vector;
```
*(Note: The vector index creation is handled safely within the Alembic migrations, assuming the extension is enabled).*

---

## 🔐 Environment Variables Reference

### Backend (`backend/.env`)

| Variable | Description | Where to get it | Required? |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Postgres connection string (use `postgresql+asyncpg://`) | NeonDB Dashboard | Yes |
| `GEMINI_API_KEY` | Key for embeddings and summaries | Google AI Studio | Yes |
| `UPSTASH_REDIS_REST_URL` | Redis REST API URL | Upstash Dashboard | Yes |
| `UPSTASH_REDIS_REST_TOKEN` | Redis REST API Token | Upstash Dashboard | Yes |
| `RESEND_API_KEY` | Transactional email API key | Resend Dashboard | Yes |
| `NOTIFICATION_SECRET` | Custom shared secret for Cron webhook | Generate yourself | Yes |
| `VAPID_PRIVATE_KEY` | Web Push private key | Generate via `pywebpush` | Yes |
| `VAPID_PUBLIC_KEY` | Web Push public key | Generate via `pywebpush` | Yes |
| `VAPID_CLAIM_EMAIL` | Web Push claim email | Generate yourself | Yes |
| `GITHUB_TOKEN` | Fine-grained PAT for scraping repo READMEs | GitHub Settings | No |
| `CLERK_JWT_SIGNING_KEY` | Clerk RS256 public PEM key | Clerk Dashboard | Yes |
| `EMBEDDING_MODEL` | Defaults to `models/gemini-embedding-2` | Config default | No |

### Frontend (`frontend/.env.local`)

| Variable | Description | Where to get it | Required? |
| :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_API_URL` | URL of your FastAPI backend | `http://localhost:8000` | Yes |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk public key | Clerk Dashboard | Yes |
| `CLERK_SECRET_KEY` | Clerk secret key | Clerk Dashboard | Yes |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Matches backend VAPID public key | Generate yourself | Yes |

---

## 📂 Project Structure

```text
flowdesk/
├── backend/
│   ├── alembic/              # Database migrations
│   ├── core/                 # Config, DB session, Security
│   ├── models/               # SQLAlchemy ORM models (Postgres schema)
│   ├── routers/              # FastAPI route handlers
│   ├── schemas/              # Pydantic v2 validation models
│   ├── services/             # Business logic, AI, Extraction, Notification orchestrators
│   ├── main.py               # FastAPI application entry point
│   └── requirements.txt
└── frontend/
    ├── app/                  # Next.js App Router pages
    ├── components/           # React components (shadcn/ui, custom)
    ├── hooks/                # Custom React hooks (SWR, Web Push)
    ├── lib/                  # Utilities, API fetchers, Types
│   └── public/               # Static assets
└── android-widget/           # Standalone Kotlin RemoteViews CRUD Android widget (~2–3 MB APK)
```

---

## 🧠 Key Design Decisions

**1. `pgvector` over managed vector databases (Pinecone, Weaviate)**
For a personal knowledge base, creating a dedicated cluster on a vector DB introduces unnecessary network latency, infrastructure complexity, and potential synchronization issues (e.g., if a user deletes a row, you must ensure the vector DB cascades the delete). By using the `pgvector` extension in NeonDB with an HNSW index, vector data lives right alongside relational data. This allows for strict foreign-key constraints, automatic cascade deletions, and unified ownership scoping (`WHERE user_id = ?`) before the ANN (Approximate Nearest Neighbor) search executes.

**2. GitHub Actions Keepalive & Scheduled Digest over Always-On Workers**
Running a 24/7 worker node breaks the zero-cost constraint, and constantly pinging `/health` from UptimeRobot burns Render instance-hours (and risks waking Neon if any route touches Postgres). Instead:
- `/health` performs **zero database queries** (so Neon stays asleep at 0 CU-hours when idle) and throttles an optional Redis keepalive to at most once every 12h.
- `.github/workflows/keepalive-redis.yml` pings Upstash's REST API directly every **3 days** (~10 commands/month out of 500k free) to prevent Upstash's **14-day inactivity deletion** — with **0 Render hours** and **0 Neon CU-hours**.
- `.github/workflows/morning-digest-backup.yml` triggers `POST /notifications/send-digest` daily using the `X-Notification-Token` header.

**3. FastAPI + Python for the Backend**
While Next.js API routes or Spring Boot are excellent for standard CRUD, Python's ecosystem is simply unmatched for AI/ML and web scraping. Using FastAPI provided the performance of an asynchronous framework (via `asyncpg` and `asyncio.to_thread`) while giving native, first-class access to libraries like `google-generativeai`, `youtube-transcript-api`, and `pdfplumber`. 

**4. Jina AI Reader over Headless Browsers (Playwright)**
Ingesting web articles historically requires spinning up a headless browser to bypass client-side rendering and CAPTCHAs, which blows past the 512MB RAM limits of free-tier hosting. I opted to route standard web URLs through the [Jina AI Reader API](https://jina.ai/reader/). It acts as a lightweight proxy that handles the rendering and returns remarkably clean, LLM-ready Markdown, keeping the backend's memory footprint incredibly low.

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
