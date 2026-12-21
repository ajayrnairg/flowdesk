# FlowDesk Architecture

This document details the system design and technology choices for FlowDesk.

## 🏗 System Overview

```mermaid
graph TD
    %% Subgraphs / Groupings
    subgraph Client
        Browser["User Browser / PWA (Next.js 16 / Vercel)"]
        Widget["Android Widget APK (Kotlin RemoteViews)"]
    end

    subgraph AuthLayer [Auth Layer]
        Clerk["Clerk Auth (RS256)"]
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
        Cron["GitHub Actions (Digest + Redis Keepalive + APK Build)"]
    end

    %% 1. Auth Flow
    Browser -- "1. Login / Authenticate" --> Clerk
    Clerk -- "1. Validate Token / Identity" --> FastAPI
    Widget -- "1b. X-Widget-Token (Tasks CRUD)" --> FastAPI

    %% 2. Ingestion Flow (Save URL / Note / PDF)
    Browser -- "2. Save URL / Paste Note / PDF" --> FastAPI
    FastAPI -- "2. Request Page Content" --> Extractors
    Extractors -- "2. Raw Text / Metadata" --> FastAPI
    FastAPI -- "2. Summary / Title / Embeddings" --> Gemini
    Gemini -- "2. Vectors & Summary" --> FastAPI
    FastAPI -- "2. Store Item & Chunks" --> Neon

    %% 3. Hybrid Search Flow (RRF)
    Browser -- "3. Search Query (Rate Limited)" --> FastAPI
    FastAPI -- "3. Embed Query" --> Gemini
    Gemini -- "3. Query Vector (768d)" --> FastAPI
    FastAPI -- "3. Vector + FTS + Keyword (RRF)" --> Neon
    Neon -- "3. Diverse Top Chunks" --> FastAPI
    FastAPI -- "3. Synthesise Cited Answer [1]" --> Gemini
    Gemini -- "3. Answer String" --> FastAPI
    FastAPI -- "3. Return Grouped Results" --> Browser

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

## 🛠 Design Rationale

| Component | Choice | Why? |
| :--- | :--- | :--- |
| **Database** | **NeonDB + pgvector** | avoids separate vector DB, joins between relational and vector data are trivial SQL, free tier includes pgvector |
| **API Framework** | **FastAPI over Spring Boot** | native Python AI ecosystem integration, async-first, 10x less boilerplate for this type of API |
| **Web Ingestion** | **Jina AI Reader over Playwright** | zero memory overhead on Render's 512MB dyno, handles JS rendering server-side, no maintenance |
| **Search Retrieval** | **Hybrid RRF (`pgvector` + FTS `tsvector` + keyword)** | Guarantees exact terms & titles (e.g. `system-design-primer`) are found alongside semantic matches; capped at 2 chunks/doc for diversity |
| **Job Scheduling** | **GitHub Actions over UptimeRobot/APScheduler** | Direct Upstash `/ping` every 3 days prevents 14-day inactivity deletion with **0 Render hours** and **0 Neon CU-hours**; daily digest uses `X-Notification-Token` header |
| **Email Service** | **Resend over SendGrid** | 100 emails/day free with a modern API, better developer experience |
| **Cache Store** | **Upstash Redis (30d versioned TTL)** | Serverless REST API fits Render; O(1) `search_ver:{user_id}` invalidation makes 30-day TTL safe + atomic rate limiting protects Gemini free-tier quota |
| **Mobile Widgets** | **Standalone Kotlin `RemoteViews` APK (`android-widget/`, v1.1.0)** | Standard PWAs cannot ship native OS widgets; this ~3 MB resizable/responsive APK (built via GitHub Actions with reusable keystore support) talks to task-scoped `X-Widget-Token` CRUD endpoints with popup Quick Add/Edit/Delete (KWGT/HTTP Shortcuts still supported as fallback) |
