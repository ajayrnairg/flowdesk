# FlowDesk Android Widget APK

A tiny (~2–3 MB), dependency-light native Android home-screen widget for FlowDesk written in **Kotlin + XML `RemoteViews`** (no Compose, no Glance, no Android Studio required locally).

## Features
- **Scrollable task list** right on your home screen (`RemoteViewsService`)
- **`Today` / `Week` / `Month`** switcher tabs with live open counts
- **1-tap checkboxes** (optimistic UI toggle + background sync)
- **Quick Add (`+`) & Edit/Move/Delete** via translucent popup dialog (`QuickTaskActivity`) launched right over your home screen
- **Start date & optional Deadline chips** (`Today`, `Tmrw`, `+1w`, `Due +3d/+1w/+1m`)
- **Priority accent strips** (`HIGH` red, `MEDIUM` amber, `LOW` green) & overdue indicator
- **Fully resizable (`110×70dp` → full screen)** with responsive layout: hides tabs when short, compacts tab labels (`T` / `W` / `M`) when narrow, and expands smoothly when tall
- **30-min OS auto-refresh** (`updatePeriodMillis`) + manual `↻` button + tap **FlowDesk** header to open the full web PWA
- Authenticates via **`X-Widget-Token`** header (strictly scoped to Tasks only; revocable anytime in FlowDesk **Settings**)

## Build (zero local installs)
Pull requests touching `android-widget/**` automatically verify the Kotlin/Gradle build (without uploading an artifact). GitHub Actions builds and publishes the downloadable APK whenever `android-widget/**` is merged to `master` (or run manually via **Run workflow**):
1. Open **GitHub → Actions → Build Android Widget APK**.
2. Open the latest green run on `master` → **Artifacts → `flowdesk-widget-apk`**.
3. Unzip to get **`flowdesk-widget.apk`**.

## Install on Android
1. Download `flowdesk-widget.apk` on your phone (or transfer from PC).
2. Tap to install (allow installs from Chrome/Files once; dismiss the normal sideloaded "Unknown developer" prompt).
3. Open **FlowDesk Widget**, paste your **Widget Feed URL** (or token) from **FlowDesk Web → Settings → Android Home-Screen Widget**, and tap **Save & Sync Widget**.
4. Long-press your home screen → **Widgets → FlowDesk Planner** → place it on your home screen.

## Updating the APK (Keep Your Token & Widget!)
Sideloaded APKs don't auto-update, so new widget UI builds are installed manually from GitHub Actions Artifacts.
To install **in-place** without uninstalling (or re-pasting your token), add one GitHub secret once:
1. Generate a reusable PKCS12 debug keystore once (either via `keytool` if JDK is installed, or via Git's bundled `openssl` on Windows):
   ```bash
   # With JDK keytool:
   keytool -genkey -v -keystore debug.keystore -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
   base64 -w 0 debug.keystore   # copy output
   ```
2. Save it in **GitHub → Settings → Secrets → Actions** as **`ANDROID_DEBUG_KEYSTORE_BASE64`**.

### How it works
- Every Android APK must be cryptographically signed. Android allows installing a newer APK **directly over** an older one (keeping your saved token & home-screen widget) **only if both APKs share the exact same signing certificate** (and `versionCode` increases or stays compatible).
- Without `ANDROID_DEBUG_KEYSTORE_BASE64`, each fresh GitHub Actions runner generates a new random key — forcing an uninstall first.
- With the secret set, `build-android-widget.yml` decodes it into `~/.android/debug.keystore` on every build so every future APK is signed identically (never committed to git, never printed in logs).

## Structure
```
android-widget/app/src/main/java/com/flowdesk/widget/
├── TaskModels.kt             # Data models + JSON parsing
├── Prefs.kt                  # SharedPreferences, URL/token parser, optimistic cache
├── ApiClient.kt              # HttpURLConnection CRUD client (X-Widget-Token)
├── FlowDeskWidgetProvider.kt # AppWidgetProvider (tabs, refresh, toggle, popup triggers)
├── TasksWidgetService.kt     # Scrollable RemoteViewsService adapter
├── MainActivity.kt           # One-time setup & status screen
└── QuickTaskActivity.kt      # Translucent popup Activity for Add / Edit / Delete
```
