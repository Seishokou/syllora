# Syllora

Evaluation and academic review system for irregular Computer Engineering students.

## What's implemented

- Dark "Deep Matte Obsidian" design system with amber/orange/emerald semantic accents (`src/assets/base.css`).
- **CJC boot intro:** every full page reload plays the exact 10-second CJC brand video (1280×720, no loop), with a thin progress line and **Skip intro**. The video attempts to start with its embedded audio on every load; if the browser blocks unmuted autoplay, it retries muted so the intro still plays and shows a subtle “Click anywhere for sound” hint. Clicking or tapping the intro (except **Skip intro**) or pressing Enter/Space unmutes the video and hides the hint. There is no sound toggle. If the video fails to play, or reduced motion is requested, the intro is skipped and the app is shown directly — there is no fallback loading animation. Add `?boot=0` to skip the intro for a fast reload; `?boot=1` forces it. The loader leads with the CJC seal; the Syllora wordmark remains in the app. The official seal remains on the sign-in, about, and tutorial pages.
- Chrome-style collapsible vertical tab rail (260px / 64px), command palette (`Ctrl/Cmd + K`), role preview switcher.
- Firebase Auth + Realtime Database integration, role-based access via RTDB user profiles, Realtime Database security rules, and legacy Storage rules. The app reads and writes Realtime Database only.
- Curriculum versions registry, subject CRUD, and a read-only prospectus matrix with summary stats, search, subject-type filters, year jumps, per-year/per-semester totals, Compact/Detailed cards, prerequisite links, note indicators, and per-subject detail drawer.
- Student roster with a failed-subject dashboard, search, year/curriculum filters, and diagnostic profile with DAG-based blocked/eligible subjects. The default **Vertical columns** view lays failed subjects out as a horizontally scrollable board of subject columns, each with vertical student cards (name, Student ID, year level, grade, term, and admin edit/remove actions), and **All students** preserves the full roster table. Clicking a student card opens their diagnostic profile. For administrators, confirmed students on APPROVED or SCHEDULED Requested/Tutorial Academic Review lists show a compact approval badge on the matching failed-subject card (for example “Tutorial approved · 2nd Sem” or “Request approved · 2nd Sem”); draft, closed, rejected, unconfirmed, and removed entries do not show a badge. Admins can edit a student’s failed-subject selections or remove a mistaken failed-subject record from a card with confirmation (active review-list memberships for that subject are cleaned up and non-draft lists are reopened as drafts). Adding a student with the same name as an existing record shows a duplicate warning that must be explicitly acknowledged before adding. Admins can add a student manually with Behind Subjects chosen from the selected curriculum’s Prospectus matrix, or use **Import Students** to bulk-add a CSV/Excel roster. The downloaded students-only template has a `Students` sheet with Name, School Year Started, and Curriculum; Student IDs are generated automatically from School Year Started and the current year level, shown in the preview, and checked against existing IDs before import. Legacy workbooks with an optional `Student ID` column and a `Grades` sheet with one row per subject attempt remain supported. Bulk-imported students without grade rows are added with no recorded grades or failed subjects and can be assigned Behind Subjects later from the **All students** view. Manual failed subjects are stored as 5.00 grade records in the configured current term, so the diagnostic overview, standing, blocked/unlocked subjects, and catch-up plan update automatically. Grade imports compute earned units, GPA, and standing in the preview; blank-grade rows can be marked `PENDING` (in progress) and final grades posted later from the profile. Year level is derived from each student’s `entryYear` (School Year Started) and the current academic year in Settings, so advancing the configured academic year automatically moves every student up; overstaying students show `4th year` with an `Overstaying` badge. The Add student form asks for School Year Started (defaults to the current AY), Curriculum, and Behind Subjects (replacing Needs attention; stored as failed-subject grade records) and previews the computed year level, four-year batch graduation AY, required units, behind-subject count/units, and generated Student ID. Overstaying students keep their batch graduation AY but are labelled **Overstaying** instead of showing it as a future expected graduation date. Excel imports accept a `School Year Started` column (`2025-2026`, `2025`, `AY 2025-2026`, or copied Add-student labels beginning with a valid school year) and remain backward-compatible with legacy `Student ID`, `Year Level`, and `Entry Year` columns; legacy `Needs Attention` columns are ignored.
- **Prospectus import:** attach a PDF/image and it is read automatically — digital PDFs use their real text layer (`pdfjs-dist`). Scanned files and images use OCR.space cloud OCR when `OCR_SPACE_API_KEY` is configured on the local API server, otherwise local Tesseract.js OCR. OCR.space failures, limits, or missing keys fall back to local Tesseract automatically. An editable validation grid shows code, title, lecture/lab hours, units, placement, prerequisites, confidence, and per-term printed-total checks; committing writes one atomic Realtime Database multi-path update to the matching curriculum version. Imports validate curriculum year (1900–2200), units (1–12), and Lec/Lab hours (0–12), normalize course/prerequisite codes, block truncated PDFs and unresolved prerequisites (unless Snapshot import is enabled), and sync students' required units when a replaced version changes total units. Access via **CpE Curriculums → Import prospectus**. A sample `public/test-prospectus.png` is included to try the OCR text path (it lacks the Lec/Lab/Units triple needed for subject-row extraction).
- **Diagnostic profile with tabs:** Opens inside the **Student roster** when a student row is selected. **Overview** focuses on failed/INC subjects to clear (with grades, terms, regular offering, and blocked next-semester subjects), a supportive **Next semester at a glance** card (suggested next-semester subjects, blocked subjects, unlocked subjects, and summer catch-up), in-progress pending subjects (with admin grade posting), and the standing rationale. **Catch-up plan** shows auto-generated retake priority for failed and INC subjects ranked by downstream blocks, transitive blocked subjects, unlocked subjects, a suggested next load of retakes then unlocked subjects up to the **30-unit** regular-semester maximum, and a retake-only summer catch-up load up to the **8-unit** summer maximum. "Review" buttons deep-link to the academic review module: failed subjects open Tutorial, unlocked next-semester subjects open Requested, and summer links open Tutorial with Summer preselected. Pending grades are excluded from pass/fail status and downstream prerequisite unlocks until a final grade is posted.
- **Academic Review (admin only):** Subject lists for requested-to-open and tutorial decisions, with supporting **By student** and **Closed** views. The By student tab lists students with failed/INC subjects plus anyone in an active review list in a table showing Student, Year, Failed / INC subjects, Requested course codes, Tutorial group count, and Blocked next-semester/overall counts. Each row has a Proof action that expands a detail panel with failed/INC subjects, active requested openings and tutorial groups (status and term), blocked subjects next semester and overall, and a Profile action that opens the student profile. Failed/INC subjects come from the same latest-attempt logic as the Student roster. Search matches student names, IDs, course codes, and course titles, and **Export students CSV** exports the visible filtered rows while list tabs export their filtered list memberships. Tutorial lists handle failed or incomplete subjects (latest attempt) with retake eligibility, appear in the Tutorial tab, and can be scheduled in a regular term or Summer (8-unit retake limit). Requested-to-open lists are for subjects that need an offering outside their regular term or for a small group; only students whose latest grade in the subject is 5.00 or INC can be selected, across year levels, standings, and curricula; failed students with unmet prerequisites show a professor override warning documented by the required opening reason. Requested lists can also be scheduled in Summer. The detail modal's Add a student section recommends failed/INC students for the subject across all year levels and curricula. Review lists match students by subject code across curriculum versions: students from another curriculum who failed the same subject can be added, confirmed, and approved, with their own curriculum and a Different curriculum badge shown in the picker and list detail. Active membership in another list for the same subject code and term is blocked, including across curriculum versions. Requested lists require a reason and show an opening plan with curriculum placement, requested term, prerequisite verification, override status, confirmed count, quorum, and approval status. The professor confirms candidates, approves lists, and exports CSV. Requested lists below the configurable subject quorum require an override reason or rejection; rejected lists move to Closed as Rejected. Edit list reopens requested or tutorial lists as drafts, increments revision, and unlocks student changes before re-approval. Tutorial lists are exempt from quorum. Legacy closed Retake/Advance lists remain archived in Closed and cannot be reopened.
- Pathfinder AI has been removed. The global Advisor now has one optional general AI conversation for all students (see below).
- **Gemini advisor (free AI Studio key, RTDB-backed):** an Express API using `@google/genai` answers open-ended questions from the global top-bar Advisor using one shared general conversation for all students. The browser sends only the question, scope, mode, thinking level, history, and curriculum version; the API reads Realtime Database with Firebase Admin, builds aggregate cohort context server-side, and calls Gemini. Vite runs on 5173 and proxies `/api` to the API on 5174. **Academic records** mode is the default: strict record grounding, 100-word answers, and deterministic local suggestion chips/counts/course info. **General Gemini** mode allows random/general-knowledge questions and ~250-word answers; typed free-form questions use aggregate cohort/curriculum context only. Actual roster identities are still blocked from AI; personal student advice stays in the Student roster diagnostic profile. The Advisor has a thinking-level selector (`minimal` | `low` | `medium` | `high`; `xhigh` is rejected by `gemini-3.5-flash`), initialized from `/api/health`. Gemini replies show a `Gemini · N words` badge plus model, thinking level, and token metadata; local answers show a `Local records` badge. Recent AI-scoped turns (up to 6 messages) are sent for follow-up context; local-only turns are never replayed to AI. Chat history is stored in this browser only (localStorage), scoped by signed-in user; it survives reloads and restarts but does not sync across browsers or devices, and clearing site data removes it. Messages store UTC timestamps (`createdAt`) and display exact date/time in Philippines time (PHT, Asia/Manila); older saved messages fall back to their existing numeric timestamp. Pending requests continue in the background if the Advisor drawer closes. The clock icon opens **Chat history** for the single general conversation, where you can search messages, clear the chat, and export JSON or Markdown. Up to 300 messages are kept. The embedded per-student Advisor chat box was removed from the Diagnostic profile; deterministic catch-up planning remains available there.
- Curriculum versions come from imported prospectuses (for example the 2019–20 and 2023–24 CpE prospectuses). There is no embedded fake curriculum seed; demo students are bound to the imported version IDs.

## Quick start

```sh
npm install
npm run dev
```

Open the URL Vite prints. If Firebase Auth cannot reach the network, the sign-in screen offers **Explore the UI in demo mode**, which loads the seed roster and all screens with no server writes. Demo mode does not embed curriculum versions or courses, so prospectus and catch-up catalog features need a signed-in session or imported data. The same applies to roster edits: demo actions are local-preview only and cannot be saved to Realtime Database.

```sh
npm test
npm run type-check
npm run build
```

## Firebase

- Copy `.env.example` to `.env` and fill in your Firebase web config (`.env` is already populated with the project's current values).
- Deploy RTDB rules: `firebase deploy --only database`. `firebase.json` deploys `database.rules.json` and serves the built SPA from Hosting; `/api/**` is not tied to Cloud Functions.
- **Realtime Database is the app's source of truth:** `syllora-app-default-rtdb` (`asia-southeast1`, `https://syllora-app-default-rtdb.asia-southeast1.firebasedatabase.app`) holds the migrated data under the root nodes `academicReviewLists`, `auditLogs`, `courses`, `curriculumVersions`, `settings`, `students`, and `users`. Security rules allow staff/admin access by role from `/users/{uid}/role` and keep unauthenticated access denied. Timestamps are ISO-8601 strings; RTDB omits empty arrays, so missed `grades`/`prerequisites`/`students` arrays are normalized to `[]` on read.
- **Firestore backup:** the old Firestore data was left untouched during verification. Do not delete it until you explicitly confirm the RTDB cutover is accepted; an export backup is kept outside the repo.
- Local development uses server-side keys in `.env`; `.env` is gitignored. Never put API keys in `VITE_` variables.
- `functions/` still contains optional compiled callable/API code updated for RTDB, but it is not required for the free setup and is not deployed by `firebase.json`. Cloud Functions require the Blaze plan.

## Gemini advisor (RTDB-backed, free AI Studio key)

- Vite runs on **5173**; the Express API runs on **5174**; `/api` is proxied by Vite.
- `npm run dev` starts both processes. Use `npm run dev:web` or `npm run dev:api` to run them separately. `dev:web` waits up to 10s for `http://127.0.0.1:5174/api/health` before starting Vite. `.env` edits restart the API; wait for `[advisor] API listening` before testing. The Advisor health check retries briefly if the API is restarting.
- Setup:
  1. Revoke any Gemini key that was pasted into chat or screenshots.
  2. Create a new key in AI Studio.
  3. Add it to `.env` (server-side only; `.env` is gitignored):
     ```env
     GEMINI_API_KEY=your-new-key
     GEMINI_MODEL=gemini-3.5-flash
     GEMINI_FALLBACK_MODEL=gemini-3.5-flash-lite
     GEMINI_THINKING_LEVEL=low
     GEMINI_FALLBACK_THINKING_LEVEL=minimal
     # Optional: GEMINI_PRIMARY_TIMEOUT_MS=30000 / GEMINI_FALLBACK_TIMEOUT_MS=12000
     PORT=5174
     FIREBASE_DATABASE_URL=https://syllora-app-default-rtdb.asia-southeast1.firebasedatabase.app
     ```
  4. Run `npm run dev`. The local API authenticates to Firebase Admin using your existing `firebase login` session (`~/.config/configstore/firebase-tools.json`), or `GOOGLE_APPLICATION_CREDENTIALS` if set. No service-account key or Blaze plan is required locally.
  5. Check `http://127.0.0.1:5174/api/health` — it reports `geminiConfigured`, `rtdbConfigured`, whether OCR is configured, and the active models/thinking levels without printing keys.
- General/cohort scope is intentionally aggregate-only: the API reads RTDB (`settings/app`, `curriculumVersions`, `courses`, `students`, `academicReviewLists`) and builds the same context the app uses — active curriculum, total/regular/irregular counts, year-level counts, top failed course counts, and open tutorial/review list counts — never student names, IDs, grades, or individual lists. Server-side identity checks reject roster names/IDs/emails from AI requests. Suggestion chips stay local and deterministic; free-form questions use Gemini when enabled, with deterministic local answers as fallback. In Academic records mode, simple greetings/acknowledgements are answered locally. In General Gemini mode, clearly general/non-academic prompts use a lightweight prompt with no academic record attached; questions about course codes, records, policies, or the cohort still include the RTDB-built context. Personal student advice is available from the Student roster diagnostic profile. The backend API still accepts student-scoped payloads for backward compatibility, but the Advisor UI always sends cohort scope.
- Models and thinking: defaults are primary `gemini-3.5-flash` with `low` thinking and fallback `gemini-3.5-flash-lite` with `minimal` thinking. When the Thinking selector has not been changed manually, Academic records defaults to the server thinking level (`low`) and General Gemini defaults to `minimal`; users can still select `minimal`, `low`, `medium`, or `high`. `xhigh` is not offered because `gemini-3.5-flash` rejects it with HTTP 400. Higher levels increase latency and token usage — `high` can take 20–100+ seconds and consume more free-tier quota. Local dev uses a **30s primary / 12s fallback** budget (browser timeout **50s**; override with `GEMINI_PRIMARY_TIMEOUT_MS` / `GEMINI_FALLBACK_TIMEOUT_MS`). The server falls back on model-not-found, HTTP `408`/`429`/`5xx`, or timeout. If both fail, the UI shows a notice and uses local answers. Restart the API server after changing `.env`.
- Streaming: `/api/advisor/stream` returns Server-Sent Events (`delta`, `done`, `error`) while keeping `/api/advisor` for non-streaming callers. The Advisor drawer shows text progressively, throttles stream updates, persists the final message once, and offers a Stop button while generating. The drawer backdrop uses a plain dim scrim rather than backdrop blur for smoother rendering.
- Word limits are enforced on the server and shown in the UI: Academic records mode 100 words, General Gemini mode 250 words. Responses include model, actual thinking level, word limit, fallback, latency, and token usage metadata; the server's `request_complete` log records mode, scope, `dataSource: "rtdb"`, model, thinking level, word limit, latency, and usage only — never prompts, answers, names, or grades.
- `npm run build` type-checks both client and server. `npm run serve` builds and runs the local API plus the built client.

### Free hosting (no Blaze) — static Hosting + separate Node API host

Firebase Hosting serves only the built SPA on the free Spark plan (no `/api/**` rewrite, no Cloud Functions). The same Express API can later run on any free Node host, without changing app code:

1. Build and deploy the frontend + RTDB rules:
   ```sh
   # Optional: point the browser at your hosted API before building
   # VITE_API_BASE_URL=https://your-api-host.example.com
   npm run build
   firebase deploy --only hosting,database
   ```
2. On the Node host (Render, Koyeb, Railway, or any Node provider), build/start with:
   ```sh
   npm install
   npm run build:server
   npm start
   ```
   Set environment variables in the host's secret settings:
   - `HOST=0.0.0.0` (or `NODE_ENV=production`)
   - `PORT` (the port provided by the host)
   - `FIREBASE_DATABASE_URL=...`
   - `FIREBASE_SERVICE_ACCOUNT_JSON` (raw or base64 service-account JSON from Firebase Console → Project settings → Service accounts) **or** `GOOGLE_APPLICATION_CREDENTIALS` pointing to a mounted key file
   - `GEMINI_API_KEY`, optionally `OCR_SPACE_API_KEY`
   - `API_REQUIRE_AUTH=true` to require a staff Firebase ID token on `/api/advisor` and `/api/ocr`
   - `CORS_ORIGINS=https://your-project.web.app,https://your-project.firebaseapp.com`
3. Set `VITE_API_BASE_URL` to the hosted API origin when building the frontend. Vite proxies `/api` to `127.0.0.1:5174` in local development, so leave it blank locally.
4. Keep service-account JSON and API keys in the host's secret environment; never commit them or expose them as `VITE_` variables.

Security and behavior:
- `/api/health` is public and returns only configured/model metadata (including `rtdbConfigured`).
- When `API_REQUIRE_AUTH=true`, `/api/advisor`, `/api/advisor/stream`, and `/api/ocr` require a Firebase ID token in `Authorization: Bearer …` and allow only `admin` or `faculty` roles (checked against RTDB `/users/{uid}/role` and optional custom claims). Local `npm run dev` leaves auth off so demo mode and local testing work; bind it to `127.0.0.1` (default).
- The in-memory rate limiter is per API process (not globally shared); it is still enforced when hosted.
- Hosting serves only the SPA from `dist`; `/api/**` requests go directly to `VITE_API_BASE_URL` when set, with CORS allowed only for `CORS_ORIGINS`.
- `functions/` code compiles for optional Blaze use (`npm run build:functions`), but no deployment requires it.

## Role preview

The avatar menu includes **Preview role** (admin / faculty). It only changes client-side UI access — server authorization uses the signed-in Firebase ID token and the role stored in RTDB `/users/{uid}/role` (or a custom claim). Public sign-up has been removed; accounts are provisioned administratively (for example in Firebase Authentication) and staff roles are assigned at `/users/{uid}/role` in Realtime Database (admin email addresses receive no automatic privileges). Exit preview with **Clear preview** or **Exit demo mode**.

## Prospectus import details

- Digital PDFs are read from their text layer first (`src/lib/pdfText.ts`); OCR is only a fallback for scanned PDFs/images.
- **Local Tesseract is the default and the fallback.** Language data and core files are hosted locally in `public/tessdata` and `public/tesseract` (no CDN, API key, or billing needed).
- **OCR.space cloud OCR is optional.** Add `OCR_SPACE_API_KEY` to `.env` and restart the local API server. The key is server-only (never prefix it with `VITE_`); the browser only calls the Express proxy at `/api/ocr`. Get a free key at `https://ocr.space/ocrapi/freekey`. The free plan allows 1 MB per file and 3 PDF pages per upload (500 requests/day per IP); the app renders each PDF page to a JPEG below 1 MB and sends one image request per page, so multi-page scans use one request per page. OCR.space Engine 2 returns word boxes for the existing table parser. OCR.space does not report confidence scores, so row confidence is estimated. When OCR.space is configured, scanned pages leave the browser and are sent to OCR.space; if the API is unreachable, the key is invalid, or a page fails, the app falls back to local Tesseract and records a diagnostic. Digital PDFs stay local. Cloud OCR needs the API available — either the local Express server (`npm run dev`/`npm run serve`) or a hosted Express API configured through `VITE_API_BASE_URL`; a static Hosting deploy alone does not proxy `/api`.
- PDFs are rendered page-by-page with `pdfjs-dist`; images are read directly (converted and compressed client-side for OCR.space). Word boxes are normalized to the same coordinate space as PDF text items.
- The shared layout parser (`src/lib/prospectusLayout.ts`) detects year/semester headings, course codes, titles, lecture/lab/units columns, printed term totals, and prerequisites. `src/lib/prospectusParser.ts` is the plain-text fallback. Only a curated typo map is applied; every correction is listed in the review UI.
- The effective school year is detected from the file and matched to an existing version (same year → replace subjects with a diff; new year → new version). Older versions are never overwritten.
- Commits are strict Realtime Database writes: the version and all subjects are written in one atomic multi-path update, and local state only updates after the update succeeds. A failed import reports an error instead of silently saving locally.

## Appearance, Settings & Pages

- **Light + dark theme:** animated liquid toggle in Profile → Appearance and Settings → Appearance. Choice is stored in `localStorage` and applied before Vue mounts (no flash). `system` mode follows your OS setting.
- **About** (`/about`, signed-in staff), **Profile** (`/account`, tabs: Details / Security / Appearance, signed-in staff), and **Settings** (`/settings`, app configuration admin-only; faculty only see Profile and About there).
- **Settings** stores app-wide config in Realtime Database `settings/app` with live updates, defaults when the record is absent, Zod validation, and an append-only audit-log entry on each save. Without cloud access it falls back to local-only values and tells you so. The active curriculum version is the default for new students; there is no separate default-version setting. The optional Gemini advisor can be toggled here.
- **Academic year quick edit:** outside the Settings route, administrators can click the top-bar AY pill to change the current academic year directly. The editor accepts `2026`, `2026-2027`, `AY 2026-2027`, or an en-dash range, previews the resulting derived year-level counts and overstaying count, and can optionally sync the AY prefix of `defaultTerm`. Saving updates only `settings/app` and the audit log; student records are not edited, and year levels/standing derive automatically from each student’s School Year Started (`entryYear`). The pill stays read-only for non-admins, on the Settings route, and on narrow screens (`≤900px`).

## Contrast & accessibility

- Design tokens are checked automatically by `npm run check:contrast` (also part of `npm run build` and CI). It verifies 42 text/UI checks across **both** themes against WCAG thresholds: body text ≥ 4.5:1, non-essential UI text and boundaries ≥ 3:1.
- Accent uses two tokens: `--color-accent` for fills/badges, and the higher-contrast `--color-accent-text` for links, ghost buttons, and text.
- Text tokens are solid hex values so contrast stays predictable on any surface.
- Disabled controls use `opacity: .5` (WCAG-exempt); input boundaries are checked at ≥ 3:1.

## Branding

- **Cor Jesu College identity:** the official college seal (`public/brand/cjc-logo.png`, sampled brand red `#E00000`) appears in the sidebar, login, About, Tutorial, and the browser favicon (`favicon.png`, `favicon.ico`, `apple-touch-icon.png`).
- Brand red is exposed as `--color-brand` / `--color-on-brand` in both themes; it is used for the wordmark and page titles, while amber remains the interactive accent.
- **Campus wallpaper:** two campus backgrounds live in `public/brand/`: `cjc-building.jpg` (default) and `cjc-norbert-building.jpg` (Norbert building). The selected image sits behind the whole app and login page with the theme-aware overlay (alpha 0.55 light / 0.6 dark). In **Settings → Appearance**, toggle **Show campus wallpaper**, pick a wallpaper preview, and use **Save changes** to apply the selection for everyone (preview is immediate). Wallpaper changes cross-dissolve over 420ms with a subtle 1.5% settle, and toggling the wallpaper fades over 240ms; reduced-motion users get an instant switch. Leaving Settings without saving fades back to the saved wallpaper. Turning it off falls back to the subtle matrix grid.
- **Header:** in light mode the top bar is Cor Jesu red with white text; in dark mode it keeps the original dark surface.
- All colors are covered by the automated contrast check (42 checks, both themes, including the header).

## Roadmap

- Optional Document AI upgrade for difficult scans.
- Broader automated coverage for prospectus parsers, import helpers, and Realtime Database rules (current `npm test` covers advisor privacy, INC/retake advising, advisor context, and word limits).
