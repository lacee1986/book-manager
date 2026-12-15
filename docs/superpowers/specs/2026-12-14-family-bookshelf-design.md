# Family Bookshelf — Design Specification

- **Date:** 2026-12-14
- **Project:** `book-manager`
- **Target:** Self-hosted NAS (Docker Compose) + public open-source GitHub repository

---

## 1. Intent & Why

A 9-year-old reader owns a growing collection of physical books—primarily in English, with occasional Hungarian books—and regularly forgets which books or series volumes he already owns.

- **Primary users:** The 9-year-old son (main reader) and potentially his mother, plus parent/admin setup. **(User decided)**
- **Usage context:** Used at home on mobile phones and tablets (with a responsive desktop view), hosted on a home NAS alongside other personal Docker projects. **(User decided)**
- **Distribution:** Packaged for clean, zero-hassle self-hosting on a home NAS and published openly on GitHub so other families can deploy it with no external accounts or paid services. **(User decided)**

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Prevent duplicate purchases:** Instant visibility into owned books and series volumes, with an unmistakable duplicate warning whenever searching or scanning a book already on the user's shelf.
- **Multi-user profiles & per-user themes:** Netflix-style avatar profile picker and per-profile themes (kid-friendly worlds + a calm adult option). **(User decided)**
- **Kid-friendly Illustrated Bookshelf UI:** Animated horizontal shelves with upright covers, tactile lift/tilt interactions, mobile/tablet-first navigation, and a clean desktop adaptation. **(User decided: Layout A)**
- **Frictionless book entry:** Search Open Library and Google Books, scan physical ISBN barcodes via camera (with plain-HTTP fallback), and manually add books with cover photo upload for Hungarian or unlisted editions.
- **Wishlist & gift visibility:** Per-user Wishlist with a one-tap **"Got it!"** move-to-shelf celebration animation, plus parent peek into kids' wishlists for birthday/gift ideas.
- **In-app author release notifications:** Automated daily background checks for new or upcoming books by authors on each user's shelf, surfaced via an in-app notification bell and Discover row. **(User decided: #1)**
- **Free built-in book suggestions:** Zero-config recommendations driven purely by Open Library and Google Books metadata (next in series, more by favorite authors, similar subjects). **(User decided: #1)**
- **Single-container NAS deployment & clean OSS repo:** One Docker container, SQLite + local cover storage in `/data`, zero secrets committed to GitHub.

### Non-Goals (Out of Scope for v1)
- E-book reading, EPUB/PDF file hosting, or audiobook playback.
- External push notifications (email, Telegram, ntfy, Discord, Web Push) — **(User decided: in-app only)**.
- AI/LLM-powered recommendations (OpenAI, Gemini, local Ollama) — **(User decided: built-in library metadata only)**.
- Public multi-tenant SaaS, email/password registration, or cross-household social feeds.
- Full offline-first write queue / remote out-of-home sync (primary usage is at home on the LAN).

### Anti-Goals
- Feeling like a dry spreadsheet or library admin panel—a 9-year-old should enjoy browsing his books.
- Requiring multi-container infrastructure (external Postgres/MySQL/Redis or separate cron workers), mandatory HTTPS, or mandatory paid API keys just to start the app.
- Blocking Hungarian editions or books without ISBNs from being added cleanly.
- Breaking or dead-ending when mobile camera access is unavailable over plain local HTTP.

---

## 3. Constraints

- **NAS Footprint:** Single lightweight Docker container using embedded SQLite (WAL mode) and a single mounted `/data` volume containing `books.db` and `covers/` (cached remote covers and user-uploaded covers). **(Our call)**
- **Public GitHub Hygiene:** Zero hardcoded secrets, NAS hostnames, or personal family data in the repo. Provide `.env.example` for optional settings (port, optional Google Books API key, timezone/cron schedule).
- **LAN Plain-HTTP Camera Reality:** Mobile browsers restrict `getUserMedia` live camera streams to HTTPS or `localhost`. Live viewfinder barcode scanning activates automatically over HTTPS/`localhost`; on plain HTTP LAN URLs, the Scan screen must gracefully offer manual ISBN entry and native photo capture (`<input type="file" accept="image/*" capture="environment">`) for decoding barcodes from a snapped photo or uploading a cover image. **(Our call)**
- **External API Resilience:** Open Library and Google Books have variable latency, rate limits, and uneven Hungarian book metadata. The backend must cache search/author lookups in SQLite, enforce sensible timeouts, degrade gracefully if one upstream provider errors, and never block manual entry.
- **Bilingual Content (English + Hungarian):** Full UTF-8 support (preserving Hungarian diacritics `á, é, í, ó, ö, ő, ú, ü, ű`) in search queries, normalization, local filtering, and storage. UI chrome itself is in English. **(Our call)**

---

## 4. Approaches Considered

### Approach 1: Single-Container TypeScript App — React + Tailwind + Motion + Node/Hono + SQLite *(Selected — User decided)*
- **How it works:** One slim Docker container (~150 MB) mounting `/data`. A React SPA renders the illustrated bookshelf, spring micro-animations, theme switching, and client barcode decoding. A Node/Hono backend serves the built SPA, aggregates/caches Open Library + Google Books search, persists SQLite + cover files, and runs the daily author new-release job in-process.
- **Why chosen:** Lowest NAS RAM and deployment complexity (`docker compose up -d`, single container), strongest animation ecosystem for a kid-friendly UI, and straightforward for self-hosters on GitHub.
- **Trade-off:** Frontend and backend live as two packages (`client` and `server`) inside one TypeScript monorepo rather than a single monolithic framework.

### Approach 2: Laravel + Inertia (React/Vue) + SQLite (Dockerized)
- **How it works:** Dockerized PHP/Laravel monolith (e.g., FrankenPHP) using Eloquent migrations and Laravel's scheduler alongside an Inertia frontend.
- **Trade-off:** Heavier container process management (web server + scheduler) and slightly higher friction for casual NAS/Docker self-hosters on GitHub.

### Approach 3: Next.js Full-Stack + SQLite
- **How it works:** Unified Next.js app for both UI and API routes with Tailwind + Motion and SQLite.
- **Trade-off:** Larger build image, higher idle RAM on a NAS, and less natural support for a persistent in-process daily cron scheduler than a dedicated Node API server.

---

## 5. Detailed Product & Behavior Specification

### 5.1 Profiles & Access
- **Netflix-style Profile Picker:** Opening the app lands on an avatar picker (or restores the last active profile from `localStorage` with a prominent one-tap **Switch Profile** control in the header). **(Our call)**
- **Profile Data:** `id`, `name`, `avatar_id` (curated kid- and adult-friendly illustrated avatars), `role` (`parent` | `kid`), `theme_id`, and `reading_languages` (array of ISO 639-1 codes, default `["en"]`, selectable during setup and profile edit—for example, `["en", "hu"]` for a bilingual reader). A single optional **4-digit household Parent PIN** (`pin_hash`) is stored at the household level rather than per profile. **(Our call)**
- **Optional Household Parent PIN & Parent Settings:** When set, the single household Parent PIN gates admin actions only (creating/editing/deleting profiles, setting or changing the PIN, and triggering manual new-release checks). Switching profiles (including entering a parent profile or using Parent Peek) remains instant and frictionless with no per-profile login session. Kids can freely browse, add/edit/remove books on their own shelf, manage their wishlist, and switch their own theme without a PIN. Deployment configuration (`PORT`, optional `GOOGLE_BOOKS_API_KEY`, `TZ`, `RELEASE_CHECK_CRON`) stays `.env`-only rather than runtime UI settings. **(Our call)**
- **First-Run Setup:** When zero profiles exist in the database, show a friendly onboarding flow to create the first parent profile and optionally add a kid profile right away. **(Our call)**
- **Parent Peek:** Any `parent` profile can open a read-only **Family Wishlists** view to see any `kid` profile's wishlist (and optionally inspect a kid's shelf) for gift planning without having to switch profiles. **(User confirmed)**

### 5.2 Illustrated Bookshelf Layout (`Layout A` — User decided)
- **Visual Presentation:** Horizontal themed shelf ledges holding upright book covers with subtle depth shadows. Hovering or tapping a cover lifts and gently tilts it. Books without cover images render stylized spine/cover art with readable typography and color accents; every book shows compact status/series/language pills where relevant (`Reading`, `Done`, `Book 2/5`, `HU`).
- **Book Detail Drawer / Modal:** Tapping a book opens an animated detail view to inspect metadata/description, switch reading status (`Unread` | `Reading` | `Finished`), edit series name & volume number, give a 1–5 star rating, write personal notes, upload/replace the cover photo, or delete the book (with confirmation).
- **Shelf Controls & Series Grouping:**
  - Instant local search input ("Do I have this?") filtering by title, author, or series.
  - Filter chips: `All`, `Reading`, `Finished`, `Series`.
  - Optional **Group by Series** toggle showing owned volumes in numeric order (e.g., `#1`, `#2`, `#4`) with clear gap indicators for missing volumes. **(Our call)**
- **Responsive Navigation:**
  - **Mobile & Tablet (`< 1024px`):** Thumb-friendly bottom tab bar (`Shelf`, `Wishlist`, `Scan / Add`, `Discover`).
  - **Desktop (`>= 1024px`):** Adapts into a clean left sidebar with the same four destinations plus profile switcher, while shelves show more books per row.
  - **Header:** Active profile avatar + quick Switch Profile button, owned book count, and Notification Bell with unread counter badge.

### 5.3 Wishlist
- Displays desired books for the active profile in the same warm, illustrated visual style.
- **One-Tap "Got it!":** Moves a book from `wishlist` to `owned` with a celebratory animation (burst/pop) and immediately makes it count toward duplicate protection and author watching. **(User confirmed)**
- **Parent View:** Parent profiles can view kids' wishlists directly from the Wishlist tab's family switcher (read-only peek). **(User confirmed)**

### 5.4 Search, Barcode Scanner & Duplicate Guard
- **International Book Search:** Queries Open Library and Google Books via the Node backend, normalizes results, deduplicates matches by ISBN-13 / ISBN-10 or normalized `(title, primary_author)`, and caches query results in SQLite. Supports both English and Hungarian queries (including accented characters).
- **Duplicate Guard (Core Feature):** Every search result and barcode scan is annotated server-side against the active profile and other household profiles:
  - Active profile owns it (`status = owned`): prominent **"Already on your shelf!"** badge; prevents accidental duplicate addition unless the user explicitly chooses "Add another copy".
  - **Cross-language translation heads-up (User decided: #1):** Books store a canonical Open Library `work_key` when available (and ISBN/title lookups map to `work_key` when Open Library provides it). If the active profile owns a different-language edition of the same work (for example, owns the English edition and searches/scans the Hungarian edition), show a clear amber/yellow soft badge — **"You own this in [Language]"** — so they don't accidentally buy the same story twice, while still allowing them to add the translated edition in one tap if they want both.
  - Active profile wishlisted it (`status = wishlist`): **"On your wishlist"** badge with a quick **"Got it!"** action.
  - Another family member owns it: subtle **"Owned by [Name]"** pill so family members know there is already a copy in the house. **(User confirmed)**
- **Barcode / ISBN Scanning:**
  - Over HTTPS or `localhost`: live camera viewfinder scanning EAN-13 / ISBN-13 barcodes directly in the browser.
  - Over plain HTTP (or when camera permission is denied): seamlessly presents ISBN text entry + native photo capture (`capture="environment"`) to decode a barcode from a snapshot. **(Our call)**
- **Manual Add Fallback:** Always 1 tap away from `Scan / Add`. Fields: Title, Author(s), Language (`en` | `hu` | other), optional ISBN, optional Series name & volume number, Shelf vs Wishlist placement, Reading status, and cover photo upload/camera snap stored locally under `/data/covers/`. **(User confirmed)**

### 5.5 Per-User Themes & Animations
- **4 Built-in Themes (User decided):**
  1. **Space Explorer:** Midnight indigo backdrop, cyan/gold accents, sleek metallic starship shelf ledges, subtle starfield motif.
  2. **Adventure Forest:** Deep woodland emerald, warm amber accents, carved wooden shelf planks.
  3. **Comic Pop:** Sunny yellow/cream panels, bold ink borders, vibrant coral and cobalt badges.
  4. **Cozy Library:** Warm linen/parchment tones, espresso and terracotta accents, classic walnut shelves.
- **Animations (`motion`):** Spring lift/tilt on book interaction, smooth drawer/modal transitions, Wishlist→Shelf celebration pop, and smooth CSS/Motion cross-fades when switching profiles or themes. Must respect `prefers-reduced-motion`.

### 5.6 In-App Author New-Release Notifications (User decided: #1)
- **Watched Authors:** Automatically derived from authors who have at least one `owned` book on the profile's shelf; users can mute specific authors or manually follow additional authors. **(Our call)**
- **Daily Background Check:** In-process scheduler runs once daily (default `04:00` container local time, configurable via `.env`, plus a manual **"Check Now"** button in Parent Settings alongside Profile Management and Household PIN—all deployment/cron settings remain in `.env`). Queries Open Library author works and Google Books newest results by author with polite request pacing and SQLite caching.
- **Matching, Language Filtering & Deduplication:** Flags books published within the last 12 months or upcoming that are not already owned, wishlisted, or dismissed by that profile, and creates per-profile notification entries. Candidate releases are filtered against each profile's configured `reading_languages`: editions explicitly tagged with non-matching languages are excluded (preventing unrelated foreign-translation spam), while untagged works are kept when upstream language metadata is absent. **(Our call)**
- **UI Surfacing:**
  - Header Notification Bell opens a notification drawer (mark read, dismiss, or 1-tap **"Add to Wishlist"**).
  - **"New from Your Authors"** shelf on the Discover tab.

### 5.7 Built-In Book Suggestions (User decided: #1)
- Lives on the **Discover** tab alongside "New from Your Authors". Zero external AI APIs or keys.
- Three explainable suggestion rows (each card shows a short "why" pill):
  1. **Next in Your Series:** Unowned next/missing volume numbers for series already present on the user's shelf.
  2. **More by Authors You Love:** Popular unowned works by authors the user already owns.
  3. **Because You Read...:** Books matching the user's top subjects/genres (from Open Library Subjects / Google Books categories).
- All suggestion rows filter and prioritize editions using the profile's explicit `reading_languages` setting (excluding unrelated foreign-language editions). **(Our call)**
- Each suggestion supports one-tap **"Add to Wishlist"** or **"Not for me"** (persisted dismissal so dismissed books do not reappear).

### 5.8 Docker & NAS Deployment
- **Single Container:** Multi-stage `Dockerfile` building both frontend and backend into one slim Node 22 runtime image serving the API and static SPA on configurable `PORT` (default `3080`).
- **Docker Compose:** Ready-to-run `docker-compose.yml` mounting `./data:/data` for `books.db` and `covers/`, `restart: unless-stopped`, `/api/health` endpoint + Docker healthcheck, and documented `.env.example`.

---

## 6. What's Left to the Builder

- Exact SQLite table definitions, indexes, and migration mechanism (e.g., Drizzle ORM or `better-sqlite3` SQL migrations).
- Exact REST API routes, request/response schemas, and shared TypeScript types.
- Choice of client-side barcode decoding package (`@zxing/browser`, `html5-qrcode`, or progressive `BarcodeDetector` + fallback).
- Exact Open Library / Google Books query normalization, ISBN/title deduplication, cover caching policy, and author-matching heuristics (including matching English and Hungarian editions cleanly).
- Exact SVG avatar set and CSS variable palettes for the 4 built-in themes.
- Automated test suite design (Vitest tests for duplicate detection, metadata normalization, suggestion/release matching, and core UI flows) plus GitHub `README.md` and `LICENSE`.
