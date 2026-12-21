# FlowDesk — Frontend Architecture

> **Purpose**: Reference document for the Next.js frontend — routing, layout system, authentication, component structure, API communication pattern, and state management.

---

## 1. Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router) |
| Language | TypeScript |
| Styling | Tailwind CSS v4 + shadcn/ui + Radix UI |
| Auth | Clerk (`@clerk/nextjs`) |
| HTTP client | Axios (`lib/api.ts`) |
| Forms | react-hook-form + Zod |
| Notifications (UI) | Sonner (toast library) |
| Icons | Lucide React |
| Date utilities | date-fns, react-day-picker |
| Theming | next-themes |
| Deployment | Vercel |

---

## 2. App Router — Page Hierarchy

The entire app uses the **Next.js App Router** (`app/` directory). There are no Pages Router files.

```
app/
├── layout.tsx                      ← Root layout: ClerkProvider wraps entire app
├── page.tsx                        ← Smart redirect: /planner (authed) or /sign-in
├── globals.css                     ← Global styles, Tailwind base
│
├── sign-in/                        ← Clerk-hosted sign-in UI
├── sign-up/                        ← Clerk-hosted sign-up UI
│
└── (dashboard)/                    ← Route GROUP — no URL segment, just shared layout
    ├── layout.tsx                  ← Dashboard shell: DashboardNav + MobileBottomNav + Toaster + SW registration
    ├── planner/
    │   └── page.tsx                ← Redesigned Planner (Quick Add, Overdue Triage, Routines, History)
    ├── knowledge/
    │   └── page.tsx                ← Clean redirect to /library
    ├── library/
    │   ├── page.tsx                ← Unified Library hub (All Grid / Shelves / Queue + Paste Note + Reader)
    │   └── [collection_id]/        ← Dynamic route: individual collection view (fixed memoized useApi)
    ├── search/
    │   └── page.tsx                ← Hybrid RAG v2 search (dynamic chips, clickable [1] citations, grouped items)
    ├── settings/
    │   └── page.tsx                ← Timezone, digest hour, Push, Android widget feed, Bookmarklet, Maintenance + cache stats
    └── save/
        └── page.tsx                ← Bookmarklet & Android share_target landing page
```

### What the `(dashboard)` Route Group Does

The parentheses make it a **route group** — it doesn't add a URL segment. So `/planner` in the URL actually renders `app/(dashboard)/planner/page.tsx`, wrapped by `app/(dashboard)/layout.tsx`.

This pattern allows the dashboard layout (nav, mobile bar, toaster) to apply to all protected pages **without polluting the URL** with `/dashboard/planner`.

---

## 3. Layout Hierarchy

Every page request passes through two nested layouts:

```
app/layout.tsx (Root)
└── <ClerkProvider>              ← Clerk auth context for entire app
    └── <html>
        └── <body>
            └── app/(dashboard)/layout.tsx (Dashboard Shell)
                ├── <DashboardNav />          ← Sticky top bar (desktop, md+)
                ├── <main>
                │   └── {children}            ← The actual page
                └── <MobileBottomNav />       ← Fixed bottom bar (mobile, hidden md+)
                    <Toaster />               ← Sonner toast notifications
                    [useEffect: registerServiceWorker()]
                    [useEffect: Cmd+K → /search]
```

**Root layout** (`app/layout.tsx`):
- Wraps everything in `<ClerkProvider>` — required for all Clerk hooks to work
- Sets `Inter` font (Google Fonts)
- Sets PWA `manifest.json` reference and theme color
- Minimal — no auth logic here

**Dashboard layout** (`app/(dashboard)/layout.tsx`):
- Handles three cross-cutting concerns:
  1. **Service worker registration** on mount (for PWA push notifications)
  2. **Keyboard shortcut** `Cmd+K` / `Ctrl+K` to navigate to `/search`
  3. **Layout chrome** — `DashboardNav` (top) + `MobileBottomNav` (bottom)
- Auth protection is **not here** — it's in `middleware.ts`

---

## 4. Authentication

### Route Protection — `middleware.ts`

```typescript
const isPublicRoute = createRouteMatcher(["/sign-in(.*)", "/sign-up(.*)", "/"])

export default clerkMiddleware(async (auth, request) => {
  if (!isPublicRoute(request)) {
    await auth.protect()
  }
})
```

- Runs at **Edge runtime** before any page renders
- Any route not matching `/`, `/sign-in`, or `/sign-up` requires a valid Clerk session
- `auth.protect()` automatically redirects to sign-in if the user is not authenticated
- **No client-side auth guards needed** in layouts or pages

### Root Page Redirect — `app/page.tsx`

```typescript
const { userId } = await auth()
if (userId) redirect("/planner")
else redirect("/sign-in")
```

- Server component — checks auth on the server, redirects immediately
- No flash of content — the redirect happens before HTML is sent

### Token Injection — `hooks/useApi.ts`

```typescript
export function useApi() {
  const { getToken } = useAuth()

  // Memoized with useCallback so consumers can safely list it in useEffect deps
  const authenticatedApi = useCallback(async () => {
    const token = await getToken({ template: "flowdesk" })
    if (token) {
      api.defaults.headers.common["Authorization"] = `Bearer ${token}`
    } else {
      delete api.defaults.headers.common["Authorization"]
    }
    return api
  }, [getToken])

  return { api: authenticatedApi }
}
```

- Called inside client components before any API call
- Gets a fresh Clerk JWT (using the `"flowdesk"` JWT template — matches what the backend expects)
- Injects `Authorization: Bearer <token>` into the shared Axios instance
- **Usage pattern** in components:
  ```typescript
  const { api: getApi } = useApi()
  // ...
  const api = await getApi()
  const data = await getTasks(scope)   // lib/tasks.ts uses the same api instance
  ```

### Auth Utility — `lib/auth.ts`

- `getClerkToken()` — server-side helper for getting the JWT in Server Components or Route Handlers
- Client-side: use `useAuth()` from `@clerk/nextjs` directly in components

---

## 5. API Communication Layer

### Architecture

```
Component / Page
    → useApi() hook  →  getToken() from Clerk
                     →  sets api.defaults.headers["Authorization"]
    → lib/*.ts function  →  axios instance (lib/api.ts)
        → baseURL: NEXT_PUBLIC_API_URL (backend Render URL)
        → Backend responds
    ← data returned to component
    ← setState() / re-render
```

### `lib/api.ts` — Axios Instance

- Single shared Axios instance
- `baseURL` from `NEXT_PUBLIC_API_URL` env var
- **Global 401 interceptor**: if a response is `401` and no Clerk user exists, redirects to Clerk sign-in
- No default auth header — it's injected per-request by `useApi()`

### `lib/` — API Function Modules

Each file encapsulates all API calls for one backend module. They use the shared `api` instance directly (the `useApi` hook sets the header on the instance before these are called).

| File | Backend Module | Functions |
|---|---|---|
| `lib/tasks.ts` | `/tasks` | `getTasks`, `createTask`, `updateTask`, `toggleTask`, `deleteTask` |
| `lib/knowledge.ts` | `/knowledge` | `getKnowledgeItems`, `deleteKnowledgeItem`, `reprocessItems` |
| `lib/library.ts` | `/collections` | `getLibrary`, `getCollections`, `getCollection`, `getCollectionItems`, `updateReadStatus`, `createCollection`, `deleteCollection`, `addItemToCollection` |
| `lib/search.ts` | `/search` | `searchKnowledge`, `reindexItem` |
| `lib/push.ts` | `/notifications` | `registerServiceWorker`, `requestPushPermission`, `subscribeToPush`, `savePushSubscription`, `setupPushNotifications` |

---

## 6. Page-by-Page Summary

### `/planner` — Task Management

**File**: `app/(dashboard)/planner/page.tsx`

- Date heading (`formatDisplayHeadingDate`) + daily completion progress bar
- **2-second inline Quick Add bar** with `Today` / `Tomorrow` / `This Week` / `This Month` and priority chips
- URL-synced tabs: `Today` (with collapsible **Overdue Triage** strip), `Week`, `Month`, `Routines` (streaks + 14-day progress dots + pause/resume), and `History`
- Powered by `GET /tasks/overview` and `GET /tasks/routines`
- Undo toasts on complete/delete; components: `AddTaskDialog`, `EditTaskDialog`, `TaskCard`

---

### `/knowledge` — Redirect to `/library`

**File**: `app/(dashboard)/knowledge/page.tsx`

- Thin server redirect to `/library` so legacy bookmarks continue to work cleanly.

---

### `/library` — Unified Library & Knowledge Hub

**File**: `app/(dashboard)/library/page.tsx`
**Dynamic route**: `app/(dashboard)/library/[collection_id]/page.tsx`

- Merged `Knowledge` + `Library` into one clean tab with view switcher: **`All`** (grid), **`Shelves`**, and **`Queue`**
- Full-field keyword filter (`title`, `summary`, `raw_text`, `url`, `tags`) + content-type filter pills (`All`, `Priority`, `Notes`, `Articles`, `GitHub`, `Videos`, `PDFs`, `Social`)
- Unified **`AddKnowledgeDialog`** (`URL` | `Paste Text` | `PDF`) + drag-and-drop PDF upload
- **`ItemReaderDrawer`** opens on any card click to read, edit, tag, star, change read status, re-index, or delete
- Deduplicated unread badge (`total_unread` from `GET /collections/library/overview`) and hides empty default type shelves

---

### `/search` — Hybrid RAG v2 Search

**File**: `app/(dashboard)/search/page.tsx`

- Inline `Search` submit button + content-type filter pills + dynamic suggestions from `GET /search/suggestions`
- On submit: `POST /search` (rate-limited, 30d versioned Redis cache)
- AI Answer with **clickable `[1]`/`[2]` citation pills** opening `ItemReaderDrawer`
- Grouped **`All relevant items`** list with clean plain-text excerpts and match badges (`Keyword + Meaning`, `Keyword match`, `Semantic match`)

---

### `/settings` — User Settings

**File**: `app/(dashboard)/settings/page.tsx`

- **Timezone & Morning Digest** preferences (`PATCH /auth/preferences`)
- **Push Notifications** (`PushNotificationSetup` — clean, no debug key output)
- **Android Home-Screen Widget APK** token generator/rotator/revoker + setup guide
- **Browser Bookmarklet** one-click copy
- **Library & Digest Tools**: `Re-index All for Search`, `Retry Failed Saves`, `Send Test Digest`, plus live Redis cache status & hit rate (`GET /search/cache-stats`)

---

### `/save` — Bookmarklet & Android `share_target` Landing

**File**: `app/(dashboard)/save/page.tsx`

- Handles both desktop bookmarklet (`BOOKMARKLET.js`) and Android PWA Share Sheet (`manifest.json` `share_target`)
- Automatically infers URLs embedded in shared `text`
- Routes to `POST /knowledge/note` (text-only), `POST /knowledge` (URL-only), or `POST /knowledge/bookmarklet` (clip with URL)

---

## 7. Component Inventory

```
components/
├── DashboardNav.tsx              ← Top nav bar (4 items: Planner, Library, Search, Settings), Clerk UserButton
│
├── tasks/
│   ├── TaskCard.tsx              ← Priority left accent bar (visible on mobile), relative dates, safe Delete popover
│   ├── AddTaskDialog.tsx         ← Start Date chips + optional Deadline (+3d/+1w/+1m) + Repeat automatically
│   └── EditTaskDialog.tsx        ← Scope switcher, proper default calendar month, pause/resume for routines
│
├── knowledge/
│   ├── AddKnowledgeDialog.tsx    ← Unified 3-tab composer (URL / Paste Text / PDF) + smart URL detection
│   ├── ItemReaderDrawer.tsx      ← In-app Reader/Editor (AI summary, body, tags, status, star, re-index, delete)
│   ├── KnowledgeItemCard.tsx     ← Legacy card (includes `note` type support)
│   └── AddUrlDialog.tsx          ← Legacy URL dialog
│
├── library/
│   ├── LibraryItemCard.tsx       ← Item card in collection shelf view (read status, type icon)
│   └── CreateCollectionDialog.tsx ← Dialog to create new collection (name + color picker)
│
├── search/
│   ├── SearchInput.tsx           ← Search text input with Cmd+K hint
│   └── SourceCard.tsx            ← Renders one source result (title, excerpt, similarity score)
│
├── notifications/
│   └── PushNotificationSetup.tsx ← Full push notification enrollment UI
│
└── ui/                           ← shadcn/ui base components (Button, Dialog, Input, Badge, etc.)
```

---

## 8. State Management

FlowDesk uses **no global state manager** (no Redux, Zustand, React Query, or Context). All state is local to each page:

| Pattern | Usage |
|---|---|
| `useState` | All page-level data (task list, knowledge items, search results, loading/error booleans) |
| `useEffect` | Data fetching on mount, filter changes, keyboard shortcuts, service worker registration |
| `useRouter` / `usePathname` | Navigation and active link highlighting |
| `useApi()` hook | Injects Clerk token into Axios before every API call |
| react-hook-form | Form state in dialogs (Add/Edit Task, Add URL) |

**Refresh pattern**: After a mutation (create/update/delete), the page re-fetches the full list from the backend rather than doing optimistic local state updates. Simple, predictable, no cache invalidation complexity.

---

## 9. Mobile Responsiveness

| Feature | Desktop (`md+`) | Mobile |
|---|---|---|
| Navigation | `DashboardNav` — sticky top bar with links | `MobileBottomNav` — fixed bottom bar with icons |
| DashboardNav | Visible | Hidden (`hidden md:flex`) |
| MobileBottomNav | Hidden (`md:hidden`) | Visible, fixed at bottom |
| Main content padding | `pb-0` | `pb-16` (to clear bottom nav) |
| Nav items | Text + icon | Icon + small label |

---

## 10. PWA Features

| Feature | Implementation |
|---|---|
| App manifest | `public/manifest.json` (with `shortcuts` for Today/Add Note/Search & Android `share_target` → `/save`) |
| Service worker | `public/sw.js` — registered via `lib/push.ts → registerServiceWorker()` (default notification URL `/planner`) |
| Android widget | Standalone Kotlin `RemoteViews` APK (`android-widget/`, built in GitHub Actions) using task-scoped `X-Widget-Token` CRUD endpoints (`/tasks/widget-feed`, `/tasks/widget-tasks*`) with Today/Week/Month tabs, 1-tap checkboxes, and popup Add/Edit/Delete |
| SW registration | Triggered in `(dashboard)/layout.tsx` `useEffect` on every page load |
| Push notifications | VAPID via `lib/push.ts` — full flow: permission → subscribe → save to backend |
| Theme color | `#0f172a` (dark slate, in `viewport` export of root layout) |
| Home screen icon | Multiple sizes in `public/` generated by `scripts/generate_icons.js` |

---

## 11. Environment Variables (Frontend)

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_API_URL` | Backend base URL (Render) — used by Axios instance |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Browser VAPID key for push subscription |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk public key for frontend SDK |
| `CLERK_SECRET_KEY` | Clerk secret key (server-side only — not `NEXT_PUBLIC_`) |

---

## 12. Next Steps for Exploration

1. ✅ `docs/architecture_overview.md` — High-level tech stack & layout
2. ✅ `docs/data_models.md` — Database tables & relationships
3. ✅ `docs/backend_api_map.md` — All API routes and what they do
4. ✅ `docs/frontend_architecture.md` — **You are here**
5. ⬜ `docs/flow_knowledge_base.md` — Full request lifecycle trace (Knowledge module)
