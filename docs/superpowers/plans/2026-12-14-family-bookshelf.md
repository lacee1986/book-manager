# Family Bookshelf Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a self-hosted, open-source family bookshelf web application (Docker Compose + SQLite) with multi-user profiles, 4 per-user themes, an animated Illustrated Bookshelf UI, Open Library + Google Books search with barcode scanning and Duplicate Guard, wishlists, daily in-app author release notifications, and zero-config metadata book suggestions.

**Architecture:** Single-container TypeScript npm workspace (`shared/`, `server/`, `client/`) where a Node 22 + Hono backend serves REST API endpoints, persists SQLite (via Node's built-in `node:sqlite` `DatabaseSync`—zero native C++ addons) and cover images under a single `/data` volume, runs a daily `node-cron` release checker in-process, and serves the static Vite/React SPA in production.

**Tech Stack:** TypeScript 5, Node.js 22 LTS (`node:sqlite`), Hono, `node-cron`, React 19, Vite, Tailwind CSS, `motion` (Framer Motion), `lucide-react`, `@zxing/browser`, Vitest, React Testing Library, Docker multi-stage build.

**Spec:** `docs/superpowers/specs/2026-12-14-family-bookshelf-design.md`

---

## Global Constraints

- **Host environment note (Windows + WSL UNC path):** Invoke npm via `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" <args>` (since `npm.ps1` / `npm.cmd` fail on PowerShell UNC paths) and use Node's built-in `node:sqlite` (`DatabaseSync`) so zero native C++ compilation is required across Windows dev and Linux (`amd64`/`arm64`) Docker builds.
- Single Docker container on Node 22 LTS serving API + static SPA on `PORT` (default `3080`) with a single mounted `/data` volume (`books.db` in WAL mode + `covers/`).
- Zero hardcoded secrets, NAS hostnames, or personal family data; deployment config (`PORT`, `DATA_DIR`, `GOOGLE_BOOKS_API_KEY`, `TZ`, `RELEASE_CHECK_CRON` default `"0 4 * * *"`) is `.env`-only.
- Single optional 4-digit household Parent PIN gates admin actions only (profile CRUD, PIN changes, manual release check); profile switching and Parent Peek are instant with no per-profile login session.
- Illustrated Bookshelf layout (`Layout A`) only; 4 themes (`space`: Space Explorer, `forest`: Adventure Forest, `comic`: Comic Pop, `cozy`: Cozy Library); mobile/tablet bottom nav (`< 1024px`) adapting to desktop left sidebar (`>= 1024px`); animations respect `prefers-reduced-motion`.
- Duplicate Guard exact badges: `"Already on your shelf!"`, `"You own this in [Language]"` (via Open Library `work_key`, still allowing 1-tap add), `"On your wishlist"` (with quick `"Got it!"`), `"Owned by [Name]"`.
- Plain-HTTP LAN camera fallback: live camera viewfinder over HTTPS/`localhost`; on plain HTTP, show ISBN text input + native `<input type="file" accept="image/*" capture="environment">` photo barcode/cover fallback without crashing.
- Full UTF-8 support for English and Hungarian (`á, é, í, ó, ö, ő, ú, ü, ű`); UI chrome in English; per-profile `reading_languages` (default `["en"]`) filters new-release alerts and Discover suggestions.
- Zero AI/LLM APIs and zero external push notification channels (in-app notifications + metadata-based suggestions only).

## Review Focus

1. **Hungarian diacritics & mixed-case search/dedup** (`"A Pál utcai fiúk"` vs `"a pal utcai fiuk"`) -> tested in Task 1 (`normalizeText`), Task 2 (local shelf search + duplicate guard), and Task 4 (search dedup).
2. **Upstream API partial failure / timeout** (Open Library 500/timeout while Google Books succeeds, or vice versa) -> tested in Task 4 (search aggregation) and Task 5 (release checker & suggestions).
3. **Plain-HTTP LAN (`window.isSecureContext === false`) camera handling + cover upload validation** (reject non-image MIME / `> 5 MB`, block `../` path traversal on `/api/covers/:filename`) -> tested in Task 3 (cover routes) and Task 9 (`BarcodeScanner`).
4. **Duplicate Guard precedence across translations and household members** (`owned` > `translation_owned` via `work_key` > `wishlist` > `family_owned` > `none`) -> tested in Task 2 (`annotateDuplicates`).
5. **Unrelated foreign-language edition spam** (`de`/`ja`) excluded from Author Release Notifications & Discover when profile `reading_languages = ["en", "hu"]`, while keeping untagged (`language: null`) works and excluding owned/wishlisted/dismissed books -> tested in Task 5.

---

## File Structure Map

```text
book-manager/
├── package.json                          # npm workspaces: shared, server, client
├── tsconfig.base.json                    # shared strict TS compiler config
├── Dockerfile                            # multi-stage Node 22 build -> slim runtime
├── docker-compose.yml                    # NAS-ready single service + ./data:/data volume
├── .env.example                          # documented optional env vars (PORT, TZ, keys)
├── .gitignore                            # node_modules, dist, data, .env, .superpowers
├── LICENSE                               # MIT license
├── README.md                             # NAS setup, HTTP/HTTPS camera note, dev commands
├── shared/
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts                      # barrel exports
│       ├── types.ts                      # Profile, Book, SearchResult, Notification, Suggestion DTOs
│       ├── normalize.ts                  # diacritic folding, ISBN-10/13 conversion, language names
│       └── __tests__/normalize.test.ts
├── server/
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts                      # HTTP server entrypoint + daily cron start
│       ├── app.ts                        # Hono app wiring routes + SPA static serving
│       ├── config.ts                     # env parsing (PORT, DATA_DIR, GOOGLE_BOOKS_API_KEY, cron)
│       ├── scheduler.ts                  # node-cron daily release check runner
│       ├── db/
│       │   ├── database.ts               # node:sqlite DatabaseSync init (WAL, FK) + helpers
│       │   └── schema.ts                 # idempotent DDL migrations + indexes
│       ├── services/
│       │   ├── pin.ts                    # scrypt hash/verify + Hono admin PIN middleware
│       │   ├── duplicateGuard.ts         # precedence-ordered shelf/translation/family matcher
│       │   ├── covers.ts                 # safe MIME/size upload + remote cover caching
│       │   ├── bookSearch.ts             # Open Library + Google Books merge, dedup & cache
│       │   ├── releaseChecker.ts         # watched authors + language filter + notification writer
│       │   ├── suggestions.ts            # Next in Series / More by Authors / Because You Read
│       │   └── providers/
│       │       ├── openLibrary.ts        # Open Library search, ISBN, works & subject client
│       │       └── googleBooks.ts        # Google Books search, ISBN & author newest client
│       ├── routes/
│       │   ├── profiles.ts               # /api/profiles, /api/pin/*, /api/health
│       │   ├── books.ts                  # /api/profiles/:id/books, got-it, family-wishlists
│       │   ├── covers.ts                 # /api/covers upload & safe static serving
│       │   ├── search.ts                 # /api/search, /api/isbn/:code
│       │   └── discover.ts               # /api/profiles/:id/discover|notifications|authors, admin check
│       └── __tests__/
│           ├── profiles.test.ts
│           ├── duplicateGuard.test.ts
│           ├── books.test.ts
│           ├── covers.test.ts
│           ├── bookSearch.test.ts
│           ├── releaseChecker.test.ts
│           └── suggestions.test.ts
└── client/
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── index.html
    └── src/
        ├── main.tsx
        ├── App.tsx                       # routes between Onboarding/Picker and AppShell tabs
        ├── lib/api.ts                    # typed fetch client + optional X-Parent-Pin header
        ├── context/ProfileContext.tsx    # active profile state, localStorage sync, theme attr
        ├── themes/
        │   ├── themes.ts                 # metadata & swatches for space, forest, comic, cozy
        │   └── theme.css                 # CSS variables + shelf plank & backdrop styles
        ├── components/
        │   ├── Avatar.tsx                # curated kid & adult SVG avatar set
        │   ├── OnboardingAndPicker.tsx   # Netflix-style picker + 0-profile quick setup
        │   ├── AppShell.tsx              # mobile bottom tabs + desktop sidebar + header bell
        │   ├── IllustratedShelf.tsx      # Layout A shelf ledges, instant search, series grouping
        │   ├── BookCoverCard.tsx         # lift/tilt Motion card + fallback spine/cover art
        │   ├── BookDetailModal.tsx       # status, rating, series, notes, cover replace, delete
        │   ├── WishlistView.tsx          # personal wishlist + Parent Peek family switcher
        │   ├── CelebrationPop.tsx        # Motion confetti/burst feedback on "Got it!"
        │   ├── ParentSettingsModal.tsx   # PIN gate, profile CRUD, reading languages, Check Now
        │   ├── ScanAndAddView.tsx        # search results, Duplicate Guard badges, quick add
        │   ├── BarcodeScanner.tsx        # HTTPS live camera + HTTP photo/ISBN fallback
        │   ├── ManualBookForm.tsx        # manual metadata + cover upload/camera snap
        │   ├── DiscoverView.tsx          # New from Your Authors + 3 suggestion rows
        │   └── NotificationDrawer.tsx    # bell drawer (mark read, dismiss, Add to Wishlist)
        └── __tests__/
            ├── onboarding-and-themes.test.tsx
            ├── shelf.test.tsx
            ├── wishlist-and-settings.test.tsx
            ├── scan-and-add.test.tsx
            └── discover.test.tsx
```

---

### Task 1: Workspace Scaffold, Shared Normalization, SQLite Schema & Profiles/Household PIN API

**Files:**
- Create: `.gitignore`, `package.json`, `tsconfig.base.json`, `shared/package.json`, `shared/tsconfig.json`, `shared/src/types.ts`, `shared/src/normalize.ts`, `shared/src/index.ts`, `server/package.json`, `server/tsconfig.json`, `server/src/config.ts`, `server/src/db/database.ts`, `server/src/db/schema.ts`, `server/src/services/pin.ts`, `server/src/routes/profiles.ts`, `server/src/app.ts`
- Test: `shared/src/__tests__/normalize.test.ts`, `server/src/__tests__/profiles.test.ts`

**Interfaces:**
- Produces (`shared`):
  - Types: `ThemeId = 'space' | 'forest' | 'comic' | 'cozy'`, `ProfileRole = 'parent' | 'kid'`, `BookPlacement = 'owned' | 'wishlist'`, `ReadingStatus = 'unread' | 'reading' | 'finished'`, `DuplicateStatus = 'none' | 'owned' | 'translation_owned' | 'wishlist' | 'family_owned'`, `Profile`, `Book`, `DuplicateInfo`, `BookCandidate`, `AnnotatedBookCandidate`, `NotificationItem`, `SuggestionItem`, `DiscoverResponse`, `WatchedAuthor`.
  - Functions: `normalizeText(input: string): string`, `normalizeAuthorKey(author: string): string`, `normalizeIsbn(raw: string): string | null`, `isbn10To13(isbn10: string): string | null`, `languageDisplayName(code: string): string`.
- Produces (`server`):
  - `loadConfig(env?: NodeJS.ProcessEnv): AppConfig` (`port`, `dataDir`, `coversDir`, `dbPath`, `googleBooksApiKey`, `releaseCheckCron`, `clientDistDir`)
  - `openDatabase(dbPath: string): DatabaseSync` (enables `WAL`, `foreign_keys = ON`, runs `runMigrations(db)`)
  - `hashPin(pin: string): string`, `verifyPin(pin: string, stored: string): boolean`, `requireParentPin(db: DatabaseSync): MiddlewareHandler`
  - `createApp(deps: { db: DatabaseSync; config: AppConfig; runReleaseCheck?: () => Promise<number> }): Hono`
  - Routes: `GET /api/health`, `GET /api/pin/status`, `PUT /api/pin` (PIN-gated if PIN already set), `POST /api/pin/verify`, `GET /api/profiles`, `POST /api/profiles` (open when 0 profiles exist; PIN-gated once profiles exist & PIN is set), `PATCH /api/profiles/:id` (PIN-gated), `DELETE /api/profiles/:id` (PIN-gated).

- [ ] **Step 1: Initialize git repo and commit the design spec**

Run: `git init; git add docs/superpowers/specs/2026-12-14-family-bookshelf-design.md; git commit -m "docs: add family bookshelf design specification"`
Expected: Initial commit created cleanly on `main`/`master`.

- [ ] **Step 2: Scaffold `.gitignore`, root workspace `package.json`, `tsconfig.base.json`, `shared/`, and `server/` manifests**

Create `.gitignore` (ignoring `node_modules/`, `dist/`, `data/`, `.env`, `.superpowers/`), root `package.json` with npm workspaces (`["shared", "server", "client"]`) and scripts (`dev`, `build`, `test`), `tsconfig.base.json` (`target: ES2023`, `module: NodeNext`, `strict: true`), `shared/package.json` (`@family-bookshelf/shared`), and `server/package.json` (`hono`, `@hono/node-server`, `node-cron`, `vitest`, `tsx`, `typescript`, `@types/node`). Install dependencies with:
`node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" install`

- [ ] **Step 3: Write the failing tests for shared normalization and Profiles/PIN API**

Create `shared/src/__tests__/normalize.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { isbn10To13, languageDisplayName, normalizeIsbn, normalizeText } from '../normalize.js';

describe('normalizeText & ISBN helpers', () => {
  it('folds Hungarian diacritics, punctuation, and whitespace', () => {
    expect(normalizeText('A Pál utcai fiúk!')).toBe('a pal utcai fiuk');
    expect(normalizeText('  Ötödik őrült űrhajó  ')).toBe('otodik orult urhajo');
  });

  it('normalizes ISBN-10 and ISBN-13 to canonical 13-digit ISBN', () => {
    expect(isbn10To13('0-439-70818-4')).toBe('9780439708180');
    expect(normalizeIsbn('978-963-11-9786-0')).toBe('9789631197860');
    expect(normalizeIsbn('invalid')).toBeNull();
  });

  it('maps language codes to readable English names', () => {
    expect(languageDisplayName('en')).toBe('English');
    expect(languageDisplayName('hu')).toBe('Hungarian');
  });
});
```

Create `server/src/__tests__/profiles.test.ts` testing against `:memory:` SQLite + `app.request(...)`:
- `GET /api/health` returns `200 { status: 'ok' }`.
- First-run onboarding: `POST /api/profiles` succeeds with `201` when 0 profiles exist, sets default `reading_languages: ['en']`, and accepts `reading_languages: ['en', 'hu']`.
- Setting household PIN via `PUT /api/pin` (`{ pin: '1234' }`) marks `GET /api/pin/status` as `{ hasPin: true }`; invalid non-4-digit PIN returns `400`.
- When PIN is set: `GET /api/profiles` still returns `200` (instant profile switching), while `POST /api/profiles`, `PATCH /api/profiles/:id`, `DELETE /api/profiles/:id`, and `PUT /api/pin` return `401` without `X-Parent-Pin: 1234` and `200`/`201` with `X-Parent-Pin: 1234`.

- [ ] **Step 4: Run tests to verify they fail**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspaces`
Expected: FAIL because `shared/src/*` and `server/src/*` do not exist yet.

- [ ] **Step 5: Implement `shared/src/{types,normalize,index}.ts` and `server/src/{config,db/database,db/schema,services/pin,routes/profiles,app}.ts`**

- `normalizeText`: NFD decompose + strip `\p{Diacritic}` + replace `ő/ű` safely + lowercase + strip non-alphanumeric to single spaces.
- `schema.ts`: create tables `household_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`, `profiles (id, name, avatar_id, role, theme_id, reading_languages TEXT, created_at)`, `books (id, profile_id, placement, reading_status, title, normalized_title, authors_json, primary_author_key, isbn13, isbn10, work_key, language, series_name, series_number, cover_url, local_cover_filename, description, published_year, subjects_json, rating, notes, created_at, updated_at)`, `watched_authors (profile_id, author_key, author_name, mode TEXT CHECK(mode IN ('follow','mute')), PRIMARY KEY(profile_id, author_key))`, `notifications (id, profile_id, work_key, isbn13, title, author_name, cover_url, language, published_date, is_read, is_dismissed, created_at)`, `dismissed_suggestions (profile_id, suggestion_key, created_at, PRIMARY KEY(profile_id, suggestion_key))`, `api_cache (cache_key PRIMARY KEY, payload_json, expires_at)`.
- `pin.ts`: use Node `crypto.scryptSync` + `crypto.timingSafeEqual` for 4-digit PINs; reject non-`/^\d{4}$/`.

- [ ] **Step 6: Run tests to verify they pass**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspaces`
Expected: PASS for `normalize.test.ts` and `profiles.test.ts`.

- [ ] **Step 7: Commit**

```bash
git add .gitignore package.json tsconfig.base.json shared/ server/
git commit -m "feat: scaffold workspace, shared normalizers, SQLite schema, and profiles/PIN API"
```

---

### Task 2: Bookshelf, Wishlist, Parent Peek & Duplicate Guard Engine

**Files:**
- Create: `server/src/services/duplicateGuard.ts`, `server/src/routes/books.ts`
- Modify: `server/src/app.ts`
- Test: `server/src/__tests__/duplicateGuard.test.ts`, `server/src/__tests__/books.test.ts`

**Interfaces:**
- Consumes: `DatabaseSync`, `@family-bookshelf/shared` (`normalizeText`, `normalizeAuthorKey`, `normalizeIsbn`, `languageDisplayName`, `Book`, `BookCandidate`, `AnnotatedBookCandidate`).
- Produces:
  - `annotateDuplicates(db: DatabaseSync, activeProfileId: string, candidates: BookCandidate[]): AnnotatedBookCandidate[]`
  - `registerBookRoutes(app: Hono, db: DatabaseSync): void`
  - Routes:
    - `GET /api/profiles/:profileId/books?placement=owned|wishlist&q=&status=&series=`
    - `POST /api/profiles/:profileId/books` (returns `409` if exact owned duplicate unless `allowDuplicate: true`)
    - `PATCH /api/profiles/:profileId/books/:bookId`
    - `DELETE /api/profiles/:profileId/books/:bookId`
    - `POST /api/profiles/:profileId/books/:bookId/got-it` (moves `wishlist` -> `owned`)
    - `GET /api/profiles/:profileId/family-wishlists` (requires `profile.role === 'parent'`, returns `403` for `kid`)

- [ ] **Step 1: Write the failing tests**

Create `server/src/__tests__/duplicateGuard.test.ts`:
- Verifies strict precedence: `owned` (`"Already on your shelf!"`) > `translation_owned` (`"You own this in English"` / `"You own this in Hungarian"` matched via shared `work_key`) > `wishlist` (`"On your wishlist"`) > `family_owned` (`"Owned by Leo"`) > `none`.
- Verifies Hungarian diacritic-insensitive fallback match (`"A Pál utcai fiúk"` by `"Molnár Ferenc"` matches `"a pal utcai fiuk"` by `"Molnar Ferenc"`).

Create `server/src/__tests__/books.test.ts`:
- Adding book to `owned`, blocking accidental exact duplicate (`409`) unless `allowDuplicate: true`, allowing second-language translation edition even when `translation_owned` triggers.
- Local search `?q=pal utcai` finds `"A Pál utcai fiúk"`.
- `POST /api/profiles/:id/books/:bookId/got-it` moves a wishlist item to `owned`.
- `GET /api/profiles/:parentId/family-wishlists` returns kid wishlists for a `parent` profile and `403` when requested by a `kid` profile.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=server`
Expected: FAIL because `duplicateGuard.ts` and `books.ts` do not exist.

- [ ] **Step 3: Implement `duplicateGuard.ts` and `books.ts` and wire into `app.ts`**

- `annotateDuplicates`: query all household `books` joined with `profiles (id, name)` once per call, normalize ISBN/title+author/work_key in memory, and assign exact `DuplicateInfo` badge strings from Global Constraints.
- `books.ts`: enforce UTF-8 storage, normalized search fields (`normalized_title`, `primary_author_key`), and clean 404/403/409 responses.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=server`
Expected: PASS for `duplicateGuard.test.ts` and `books.test.ts`.

- [ ] **Step 5: Commit**

```bash
git add server/src/services/duplicateGuard.ts server/src/routes/books.ts server/src/app.ts server/src/__tests__/
git commit -m "feat: add bookshelf, wishlist, parent peek routes, and duplicate guard"
```

---

### Task 3: Local Cover Upload, Remote Cover Caching & Safe Serving

**Files:**
- Create: `server/src/services/covers.ts`, `server/src/routes/covers.ts`
- Modify: `server/src/app.ts`
- Test: `server/src/__tests__/covers.test.ts`

**Interfaces:**
- Consumes: `AppConfig` (`coversDir`), `fetch`.
- Produces:
  - `saveUploadedCover(coversDir: string, file: File): Promise<{ filename: string; url: string }>` (accepts `image/jpeg`, `image/png`, `image/webp`; max `5 * 1024 * 1024` bytes; writes UUID filename under `coversDir`)
  - `cacheRemoteCover(coversDir: string, remoteUrl: string): Promise<string | null>` (returns `/api/covers/<hash>.<ext>` on success, `null` on failure)
  - `resolveSafeCoverPath(coversDir: string, filename: string): string | null` (validates `^[a-zA-Z0-9._-]+$` + `path.resolve` containment check)
  - Routes: `POST /api/covers` (`multipart/form-data` `file` field -> `201 { filename, url }`), `GET /api/covers/:filename` (serves with `Cache-Control: public, max-age=86400` or `400`/`404`).

- [ ] **Step 1: Write the failing tests**

Create `server/src/__tests__/covers.test.ts` using a temporary directory per test:
- Uploads a valid small PNG via `POST /api/covers`, verifies `201 { filename, url }` and `GET /api/covers/:filename` returns `200` with `image/png`.
- Rejects `text/plain` MIME and files `> 5 MB` with `400`.
- Blocks path traversal (`GET /api/covers/..%2Fbooks.db` and `resolveSafeCoverPath(dir, '../books.db') === null`) with `400`/`404`.
- `cacheRemoteCover` caches remote image on `200` and returns `null` (never throws) when `fetch` rejects or returns `404`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=server`
Expected: FAIL.

- [ ] **Step 3: Implement `covers.ts` and `routes/covers.ts` and wire into `app.ts`**

- Ensure `fs.mkdirSync(coversDir, { recursive: true })`, generate UUID filenames, validate magic/MIME + size before writing, and use `path.basename` + prefix check so files outside `coversDir` can never be read.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=server`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/services/covers.ts server/src/routes/covers.ts server/src/app.ts server/src/__tests__/covers.test.ts
git commit -m "feat: add safe local cover upload, caching, and serving"
```

---

### Task 4: International Book Search Aggregation (Open Library + Google Books) & Caching

**Files:**
- Create: `server/src/services/providers/openLibrary.ts`, `server/src/services/providers/googleBooks.ts`, `server/src/services/bookSearch.ts`, `server/src/routes/search.ts`
- Modify: `server/src/app.ts`
- Test: `server/src/__tests__/bookSearch.test.ts`

**Interfaces:**
- Consumes: `DatabaseSync`, `AppConfig`, `annotateDuplicates`, `normalizeIsbn`, `normalizeText`.
- Produces:
  - `searchOpenLibrary(query: string, opts?: { fetchFn?: typeof fetch; timeoutMs?: number }): Promise<BookCandidate[]>`
  - `lookupOpenLibraryIsbn(isbn13: string, opts?: { fetchFn?: typeof fetch; timeoutMs?: number }): Promise<BookCandidate | null>`
  - `searchGoogleBooks(query: string, apiKey?: string, opts?: { fetchFn?: typeof fetch; timeoutMs?: number }): Promise<BookCandidate[]>`
  - `searchBooksForProfile(db: DatabaseSync, profileId: string, query: string, opts?: { apiKey?: string; fetchFn?: typeof fetch }): Promise<{ results: AnnotatedBookCandidate[]; warnings: string[] }>`
  - `lookupIsbnForProfile(db: DatabaseSync, profileId: string, rawIsbn: string, opts?: { apiKey?: string; fetchFn?: typeof fetch }): Promise<{ results: AnnotatedBookCandidate[]; warnings: string[] }>`
  - Routes: `GET /api/search?q=&profileId=`, `GET /api/isbn/:code?profileId=`

- [ ] **Step 1: Write the failing tests**

Create `server/src/__tests__/bookSearch.test.ts` with mocked `fetchFn`:
- Queries both Open Library and Google Books in parallel, deduplicates matching ISBN-13s and normalized Hungarian titles (`"A Pál utcai fiúk"` vs `"a pal utcai fiuk"`), preserving Open Library `work_key` when present.
- Repeat query within TTL hits `api_cache` in SQLite without calling `fetchFn` again.
- When Open Library throws/times out (or returns `500`) while Google Books returns results, returns `200` with Google Books results plus a non-fatal warning string in `warnings`.
- Attaches Duplicate Guard annotations (`owned` / `translation_owned` / `wishlist` / `family_owned`) to returned results.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=server`
Expected: FAIL.

- [ ] **Step 3: Implement providers, `bookSearch.ts`, and `routes/search.ts`**

- Enforce per-provider `AbortSignal.timeout(6000)` in providers, map Open Library `language` (e.g., `eng`->`en`, `hun`->`hu`) and `key` (`/works/OL...W`), map Google Books `volumeInfo`, cache merged normalized candidates in `api_cache` (6h TTL), and run `annotateDuplicates` on the active `profileId` at response time so duplicate badges are always fresh even on cache hits.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=server`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/services/providers/ server/src/services/bookSearch.ts server/src/routes/search.ts server/src/app.ts server/src/__tests__/bookSearch.test.ts
git commit -m "feat: add Open Library and Google Books search aggregation with caching"
```

---

### Task 5: Author New-Release Checker, Built-In Suggestions & Daily Scheduler

**Files:**
- Create: `server/src/services/releaseChecker.ts`, `server/src/services/suggestions.ts`, `server/src/routes/discover.ts`, `server/src/scheduler.ts`, `server/src/index.ts`
- Modify: `server/src/services/providers/openLibrary.ts`, `server/src/services/providers/googleBooks.ts`, `server/src/app.ts`
- Test: `server/src/__tests__/releaseChecker.test.ts`, `server/src/__tests__/suggestions.test.ts`

**Interfaces:**
- Consumes: `DatabaseSync`, `AppConfig`, `requireParentPin`, `normalizeAuthorKey`, `normalizeText`.
- Produces:
  - `getWatchedAuthors(db: DatabaseSync, profileId: string): WatchedAuthor[]`
  - `runReleaseCheck(db: DatabaseSync, opts?: { profileId?: string; apiKey?: string; fetchFn?: typeof fetch; now?: Date }): Promise<{ createdCount: number; warnings: string[] }>`
  - `getSuggestionsForProfile(db: DatabaseSync, profileId: string, opts?: { apiKey?: string; fetchFn?: typeof fetch }): Promise<{ nextInSeries: SuggestionItem[]; moreByAuthors: SuggestionItem[]; becauseYouRead: SuggestionItem[] }>`
  - `startReleaseScheduler(db: DatabaseSync, config: AppConfig): { stop: () => void }`
  - Routes:
    - `GET /api/profiles/:profileId/discover` (returns `{ newReleases, nextInSeries, moreByAuthors, becauseYouRead }`)
    - `GET /api/profiles/:profileId/notifications`
    - `PATCH /api/profiles/:profileId/notifications/:notifId` (`{ isRead?, isDismissed? }`)
    - `POST /api/profiles/:profileId/notifications/mark-all-read`
    - `GET /api/profiles/:profileId/watched-authors` & `PUT /api/profiles/:profileId/watched-authors` (`{ authorName, mode: 'follow' | 'mute' | 'reset' }`)
    - `POST /api/profiles/:profileId/suggestions/dismiss` (`{ suggestionKey }`)
    - `POST /api/admin/check-releases` (PIN-gated via `requireParentPin`)

- [ ] **Step 1: Write the failing tests**

Create `server/src/__tests__/releaseChecker.test.ts` (mocked `fetchFn`, fixed `now`):
- Derives watched authors automatically from `owned` books, honors `mute` (skips author) and explicit `follow` (checks author even without owned books).
- For a profile with `reading_languages = ['en', 'hu']`: creates notifications for recent/upcoming (`now - 12 months` .. future) English, Hungarian, and untagged (`language: null`) works, and **excludes** editions tagged `'de'` or `'ja'`.
- Skips works already owned, wishlisted, or previously dismissed, and does not throw when one provider fails.

Create `server/src/__tests__/suggestions.test.ts`:
- `nextInSeries`: suggests missing gap volume `#2` and next volume `#4` when profile owns `#1` and `#3` of a series.
- `moreByAuthors` & `becauseYouRead`: returns unowned works filtered by `reading_languages`, attaches human-readable `reason` text, and permanently excludes keys dismissed via `POST .../suggestions/dismiss`.
- `POST /api/admin/check-releases` returns `401` without valid PIN when PIN is configured, and `200 { createdCount }` with valid PIN.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=server`
Expected: FAIL.

- [ ] **Step 3: Implement `releaseChecker.ts`, `suggestions.ts`, `routes/discover.ts`, `scheduler.ts`, and `index.ts`**

- Add provider helpers (`fetchAuthorRecentWorks` on Open Library + Google Books; `fetchSubjectBooks` on Open Library Subjects).
- Keep `runReleaseCheck` polite (sequential per unique author across profiles with `api_cache` reuse) and idempotent per `(profile_id, work_key/isbn13)`.
- `index.ts` loads config, opens `/data/books.db`, mounts static SPA from `config.clientDistDir` when present, starts HTTP server on `config.port`, and starts `node-cron` task on `config.releaseCheckCron`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=server`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/
git commit -m "feat: add author release checker, metadata suggestions, discover routes, and scheduler"
```

---

### Task 6: Frontend Foundation, 4 Themes, Avatars, Onboarding & Profile Picker

**Files:**
- Create: `client/package.json`, `client/tsconfig.json`, `client/vite.config.ts`, `client/index.html`, `client/src/lib/api.ts`, `client/src/themes/themes.ts`, `client/src/themes/theme.css`, `client/src/components/Avatar.tsx`, `client/src/context/ProfileContext.tsx`, `client/src/components/OnboardingAndPicker.tsx`, `client/src/components/AppShell.tsx`, `client/src/test/setup.ts`
- Test: `client/src/__tests__/onboarding-and-themes.test.tsx`

**Interfaces:**
- Consumes: `@family-bookshelf/shared` types (`Profile`, `ThemeId`, `Book`, `NotificationItem`, `DiscoverResponse`, etc.).
- Produces:
  - `api` typed client in `client/src/lib/api.ts` (all profile, book, cover, search, discover, notification, and PIN endpoints)
  - `THEMES: Record<ThemeId, ThemeMeta>` (`space`, `forest`, `comic`, `cozy`)
  - `ProfileProvider` & `useProfile()` (`profiles`, `activeProfile`, `hasPin`, `selectProfile`, `refreshProfiles`, `switchTheme`, `logoutToPicker`)
  - `OnboardingAndPicker` (0-profile wizard creating parent + optional kid profile with name, avatar, theme, reading languages, optional PIN; Netflix-style avatar picker when profiles exist)
  - `AppShell` (bottom tab bar `< 1024px` + left sidebar `>= 1024px` with `Shelf`, `Wishlist`, `Scan / Add`, `Discover`, header profile switcher, owned count, Notification Bell trigger, and Settings trigger).

- [ ] **Step 1: Scaffold `client/` package and install dependencies**

Create `client/package.json` (`react`, `react-dom`, `motion`, `lucide-react`, `@zxing/browser`, `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`, `@family-bookshelf/shared`), `client/vite.config.ts` (dev proxy `/api` -> `http://localhost:3080`, Vitest `jsdom` environment), and `client/index.html`. Install with:
`node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" install`

- [ ] **Step 2: Write the failing tests**

Create `client/src/__tests__/onboarding-and-themes.test.tsx` (mocking `api` and `matchMedia`):
- When `profiles` is empty, renders the first-run onboarding wizard; submitting creates the parent profile and enters `AppShell`.
- When profiles exist, renders the Netflix-style profile picker; clicking a profile selects it, sets `document.documentElement.dataset.theme` to that profile's `theme_id`, and displays the 4 navigation tabs (`Shelf`, `Wishlist`, `Scan / Add`, `Discover`).
- Switching theme inside the profile menu updates `document.documentElement.dataset.theme` across `space`, `forest`, `comic`, and `cozy`.

- [ ] **Step 3: Run tests to verify they fail**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=client`
Expected: FAIL.

- [ ] **Step 4: Implement theme CSS variables, `Avatar.tsx`, `api.ts`, `ProfileContext.tsx`, `OnboardingAndPicker.tsx`, and `AppShell.tsx`**

- Define CSS variables in `theme.css` keyed by `[data-theme="space"]`, `[data-theme="forest"]`, `[data-theme="comic"]`, `[data-theme="cozy"]` (background, surface, shelf-plank wood/metal/comic/walnut styles, text, accent, border) and respect `@media (prefers-reduced-motion: reduce)`.
- Provide 8 crisp inline SVG avatars (`astronaut`, `fox`, `owl`, `dino`, `robot`, `cat`, `reader`, `wizard`) in `Avatar.tsx`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=client`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add package-lock.json client/
git commit -m "feat: add client foundation, 4 themes, avatars, onboarding, and profile shell"
```

---

### Task 7: Illustrated Bookshelf (Layout A), Series Grouping & Book Detail Modal

**Files:**
- Create: `client/src/components/IllustratedShelf.tsx`, `client/src/components/BookCoverCard.tsx`, `client/src/components/BookDetailModal.tsx`
- Test: `client/src/__tests__/shelf.test.tsx`

**Interfaces:**
- Consumes: `api`, `useProfile`, `@family-bookshelf/shared` (`Book`, `normalizeText`).
- Produces:
  - `BookCoverCard({ book, onSelect, badge? }: Props)` (hover/tap lift+tilt Motion animation, cover image or stylized fallback cover, status/series/language pills)
  - `IllustratedShelf({ onOpenAdd }: { onOpenAdd: () => void })` (horizontal shelf ledges, instant search input `"Do I have this?"`, filter pills `All`, `Reading`, `Finished`, `Series`, `Group by Series` toggle with ordered volumes + missing gap markers, `+ Scan / Add` slot)
  - `BookDetailModal({ book, onClose, onUpdated, onDeleted }: Props)` (status toggle `Unread`/`Reading`/`Finished`, 1–5 star rating, series name & number, notes, cover photo replacement via `/api/covers`, two-step delete confirmation).

- [ ] **Step 1: Write the failing tests**

Create `client/src/__tests__/shelf.test.tsx`:
- Renders books standing on shelf ledges with status (`Reading`, `Finished`), series (`#1`), and language (`HU`) badges.
- Typing `"pal utcai"` in the `"Do I have this?"` instant filter matches `"A Pál utcai fiúk"` and hides non-matching books.
- Toggling `Group by Series` groups a series in numeric order and shows a missing-volume gap indicator (e.g., `#2 missing` between `#1` and `#3`).
- Clicking a book opens `BookDetailModal`; changing status calls `api.updateBook`, and deleting requires confirming before calling `api.deleteBook`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=client`
Expected: FAIL.

- [ ] **Step 3: Implement `BookCoverCard.tsx`, `IllustratedShelf.tsx`, and `BookDetailModal.tsx`**

- Chunk owned books cleanly onto themed shelf ledge rows (responsive columns per shelf ledge) using `<MotionConfig reducedMotion="user">` so spring animations disable cleanly when `prefers-reduced-motion` is set.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=client`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add client/src/components/IllustratedShelf.tsx client/src/components/BookCoverCard.tsx client/src/components/BookDetailModal.tsx client/src/__tests__/shelf.test.tsx
git commit -m "feat: add illustrated bookshelf layout, series grouping, and book detail modal"
```

---

### Task 8: Wishlist View, "Got it!" Celebration, Parent Peek & Parent Settings

**Files:**
- Create: `client/src/components/WishlistView.tsx`, `client/src/components/CelebrationPop.tsx`, `client/src/components/ParentSettingsModal.tsx`
- Test: `client/src/__tests__/wishlist-and-settings.test.tsx`

**Interfaces:**
- Consumes: `api`, `useProfile`, `BookCoverCard`, `BookDetailModal`, `Avatar`, `THEMES`.
- Produces:
  - `CelebrationPop({ message, onDone }: { message: string; onDone: () => void })`
  - `WishlistView()` (active profile's wishlist with one-tap `"Got it!"` button + celebratory feedback; `parent` role also sees read-only **Family Wishlists** peek switcher for `kid` profiles)
  - `ParentSettingsModal({ open, onClose }: { open: boolean; onClose: () => void })` (prompts for 4-digit Parent PIN when `hasPin` is true; allows creating/editing/deleting profiles including `reading_languages` checkboxes, setting/changing/clearing PIN, and clicking `"Check Now"` to call `POST /api/admin/check-releases`).

- [ ] **Step 1: Write the failing tests**

Create `client/src/__tests__/wishlist-and-settings.test.tsx`:
- Clicking `"Got it!"` on a wishlist book calls `api.markBookGotIt`, removes it from the wishlist list, and shows the `CelebrationPop` confirmation.
- When `activeProfile.role === 'parent'`, renders the **Family Wishlists** peek section showing a kid's wishlist read-only (no `"Got it!"`/delete controls); when `role === 'kid'`, does not render Family Wishlists.
- Opening `ParentSettingsModal` when `hasPin === true` prompts for PIN verification before revealing profile management, reading languages editor, and `"Check Now"` button (which calls `api.triggerReleaseCheck(pin)`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=client`
Expected: FAIL.

- [ ] **Step 3: Implement `CelebrationPop.tsx`, `WishlistView.tsx`, and `ParentSettingsModal.tsx`**

- Keep the PIN entry modal simple (4-digit numeric keypad/input) and store verified admin PIN only in React component/session memory (never persisted to `localStorage`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=client`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add client/src/components/WishlistView.tsx client/src/components/CelebrationPop.tsx client/src/components/ParentSettingsModal.tsx client/src/__tests__/wishlist-and-settings.test.tsx
git commit -m "feat: add wishlist with Got It celebration, parent peek, and parent settings"
```

---

### Task 9: Scan & Add View (Search, Duplicate Badges, HTTPS/HTTP Barcode Fallback & Manual Add)

**Files:**
- Create: `client/src/components/ScanAndAddView.tsx`, `client/src/components/BarcodeScanner.tsx`, `client/src/components/ManualBookForm.tsx`
- Test: `client/src/__tests__/scan-and-add.test.tsx`

**Interfaces:**
- Consumes: `api`, `useProfile`, `@zxing/browser` (`BrowserMultiFormatReader`), `@family-bookshelf/shared` (`AnnotatedBookCandidate`).
- Produces:
  - `BarcodeScanner({ onIsbnDetected }: { onIsbnDetected: (isbn: string) => void })`
  - `ManualBookForm({ initialIsbn?, onSaved, onCancel }: Props)`
  - `ScanAndAddView()`

- [ ] **Step 1: Write the failing tests**

Create `client/src/__tests__/scan-and-add.test.tsx`:
- Search results render all 4 Duplicate Guard badges accurately:
  - `"Already on your shelf!"` disables primary add and reveals `"Add another copy"` confirmation button.
  - `"You own this in English"` shows amber soft warning while still allowing 1-tap add (`"Add to Shelf"` / `"Add to Wishlist"`).
  - `"On your wishlist"` shows quick `"Got it!"`.
  - `"Owned by Leo"` shows subtle family badge.
- When `window.isSecureContext` is `false` (plain HTTP NAS LAN), `BarcodeScanner` does NOT attempt `getUserMedia`, shows no error crash, and renders the ISBN text input + `<input type="file" accept="image/*" capture="environment">` photo fallback.
- Opening `ManualBookForm` submits title, Hungarian author/title, language `'hu'`, series info, and optional cover upload to `api.uploadCover` + `api.createBook`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=client`
Expected: FAIL.

- [ ] **Step 3: Implement `BarcodeScanner.tsx`, `ManualBookForm.tsx`, and `ScanAndAddView.tsx`**

- In `BarcodeScanner.tsx`, inspect `window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia)` before showing the live viewfinder toggle; always support ISBN text entry and `@zxing/browser` decoding from an uploaded/captured image file (`capture="environment"`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=client`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add client/src/components/ScanAndAddView.tsx client/src/components/BarcodeScanner.tsx client/src/components/ManualBookForm.tsx client/src/__tests__/scan-and-add.test.tsx
git commit -m "feat: add book search, duplicate guard UI, HTTP-safe barcode scanner, and manual add"
```

---

### Task 10: Discover Tab, Notification Drawer, App Integration, Docker/NAS Packaging & GitHub Polish

**Files:**
- Create: `client/src/components/DiscoverView.tsx`, `client/src/components/NotificationDrawer.tsx`, `client/src/App.tsx`, `client/src/main.tsx`, `Dockerfile`, `docker-compose.yml`, `.env.example`, `LICENSE`, `README.md`
- Test: `client/src/__tests__/discover.test.tsx`

**Interfaces:**
- Consumes: All components from Tasks 6–9, `api`, `useProfile`.
- Produces:
  - `DiscoverView()` (`"New from Your Authors"`, `"Next in Your Series"`, `"More by Authors You Love"`, `"Because You Read..."` with `"Add to Wishlist"` and `"Not for me"`, plus a `"Manage Watched Authors"` drawer/panel to mute or follow authors)
  - `NotificationDrawer({ open, onClose }: Props)` (unread list, mark read, dismiss, `"Add to Wishlist"`, mark all read)
  - Production single-container Docker setup (`PORT=3080`, `DATA_DIR=/data`, healthcheck `/api/health`).

- [ ] **Step 1: Write the failing tests**

Create `client/src/__tests__/discover.test.tsx`:
- Renders `"New from Your Authors"` plus the 3 suggestion sections with their reason pills.
- Clicking `"Add to Wishlist"` calls `api.createBook` with `placement: 'wishlist'`; clicking `"Not for me"` calls `api.dismissSuggestion` and removes the card immediately.
- Clicking the Notification Bell opens `NotificationDrawer`, renders unread count badge, and supports mark-read / dismiss / `"Add to Wishlist"`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspace=client`
Expected: FAIL.

- [ ] **Step 3: Implement `DiscoverView.tsx`, `NotificationDrawer.tsx`, `App.tsx`, and `main.tsx`**

- Wire `ProfileProvider` -> `OnboardingAndPicker` -> `AppShell` switching cleanly between `IllustratedShelf`, `WishlistView`, `ScanAndAddView`, `DiscoverView`, `NotificationDrawer`, and `ParentSettingsModal`.

- [ ] **Step 4: Create `Dockerfile`, `docker-compose.yml`, `.env.example`, `LICENSE` (MIT), and `README.md`**

- `Dockerfile`: `node:22-alpine` builder stage builds `shared`, `server`, and `client`; `node:22-alpine` runtime copies built server + `client/dist`, sets `NODE_ENV=production`, `DATA_DIR=/data`, `CLIENT_DIST_DIR=/app/client/dist`, `EXPOSE 3080`, `CMD ["node", "server/dist/index.js"]`.
- `docker-compose.yml`: mounts `./data:/data`, reads `.env` (optional), sets `restart: unless-stopped` and `HEALTHCHECK` against `http://localhost:3080/api/health`.
- `README.md`: includes NAS `docker compose up -d` quickstart, `.env` options, plain-HTTP vs HTTPS mobile barcode scanning note, and local dev commands.

- [ ] **Step 5: Run full verification (all tests, TypeScript builds, and Docker image smoke test)**

Run:
1. `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" test --workspaces`
2. `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" run build --workspaces`
3. `docker build -t family-bookshelf:test .`
4. Start container briefly (`docker run -d --rm -p 3089:3080 --name fb-smoke family-bookshelf:test`), verify `Invoke-RestMethod http://localhost:3089/api/health` returns `{ status: "ok" }` and `http://localhost:3089/` returns `200` HTML, then `docker stop fb-smoke`.

Expected: All unit/UI tests pass, workspace builds succeed with zero TypeScript errors, Docker image builds cleanly, and `/api/health` + `/` respond `200`.

- [ ] **Step 6: Commit**

```bash
git add client/src/ Dockerfile docker-compose.yml .env.example LICENSE README.md
git commit -m "feat: add discover view, notifications, app integration, Docker NAS setup, and README"
```
