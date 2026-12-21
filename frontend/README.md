# FlowDesk Frontend

Next.js 16 (App Router, Turbopack) PWA for FlowDesk — styled with Tailwind CSS v4 + shadcn/ui and authenticated via Clerk.

## Development

```bash
npm install
npm run dev       # http://localhost:3000
npx tsc --noEmit  # type check
npm run build     # production build
```

## Key Routes

- `/planner` — Multi-horizon task planner (Quick Add, Overdue Triage, Routines with 14-day streaks, History)
- `/library` — Unified Library (`All` grid / `Shelves` / `Queue`), Paste Text/URL/PDF composer, In-App Reader Drawer (`/knowledge` redirects here)
- `/search` — Hybrid RAG v2 search with clickable `[1]` citation pills and grouped results
- `/save` — Desktop bookmarklet & Android `share_target` landing page
- `/settings` — Timezone, digest hour, Web Push notifications, Android Widget APK token/URL, bookmarklet, and cache stats

## Required Environment Variables (`.env.local`)

- `NEXT_PUBLIC_API_URL`
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`
