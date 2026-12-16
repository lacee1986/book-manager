<div align="center">

# 📚 Family Bookshelf

**Self-hosted home library manager with illustrated shelves, kid-friendly themes, duplicate guard, and wishlists**  
Mobile-first reader experience + responsive desktop shelf powered by **React 19**, **Hono**, **Open Library + Google Books**, and built-in **Node `node:sqlite`**

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue?style=for-the-badge" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/Node.js-22%20LTS-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js 22 LTS" />
  <img src="https://img.shields.io/badge/SQLite-node%3Asqlite%20WAL-003B57?style=for-the-badge&logo=sqlite&logoColor=white" alt="SQLite WAL" />
  <img src="https://img.shields.io/badge/Themes-8%20Built--In-e05a47?style=for-the-badge" alt="8 Built-In Themes" />
  <img src="https://img.shields.io/badge/Docker-Self--Hosted-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Self-Hosted" />
</p>

<p>
  <a href="#-screenshots">📸 Screenshots</a> •
  <a href="#-features">✨ Features</a> •
  <a href="#-quick-start">🚀 Quick Start</a> •
  <a href="#-how-it-works">📖 How It Works</a> •
  <a href="#-configuration">⚙️ Configuration</a> •
  <a href="#-tech-stack--themes">🧱 Tech Stack</a> •
  <a href="#-http-api">🔌 HTTP API</a> •
  <a href="#-local-development">💻 Local Development</a> •
  <a href="#-security--data">🛡️ Security & Data</a> •
  <a href="#-project-structure">📁 Project Structure</a> •
  <a href="#-license">📄 License</a>
</p>

</div>

---

> [!NOTE]
> **Household Profiles, Optional Parent PIN & Deployment Target:** Family Bookshelf opens into a Netflix-style family avatar picker with zero per-user passwords for frictionless home LAN/VPN use. An optional 4-digit **Parent PIN** gates profile management, PIN changes, and manual release checks. Because the app stores SQLite (`books.db`) and cached/uploaded cover images (`covers/`) on local disk, deploy it on a **home NAS, Docker host, or VPS** with a persistent `/data` volume (not ephemeral serverless platforms).

---

## 📸 Screenshots

**Desktop View — Light (`Adventure Forest`)**

![Desktop Shelf Overview](./assets/desktop-shelf.png)

**Desktop View — Dark (`Pixel Arcade`)**

![Desktop Dark Theme Overview](./assets/desktop-dark-theme.png)

**Mobile View (`Comic Pop`)**

<img src="./assets/mobile-shelf.png" alt="Mobile Shelf View" width="340" />

---

## ✨ Features

- **📚 Illustrated Bookshelf & Green Status Ribbons** — Books stand upright on themed shelf planks with tactile hover physics, green diagonal corner ribbons for **`Reading`** and **`Done`** books, and uniform top-aligned rows.
- **🔎 Instant *"Do I Have This?"* Search & Series Grouping** — Filter locally as you type with diacritic-insensitive UTF-8 matching (great for English, Hungarian, and multilingual titles), or switch to **Series View** with numeric ordering and missing-volume placeholders.
- **🎨 Netflix-Style Profiles & 8 Handcrafted Themes** — Kids and parents pick their avatar on launch and customize their own world anytime from the header menu: **Space Explorer**, **Adventure Forest**, **Comic Pop**, **Cozy Library**, **Deep Ocean**, **Dragon's Keep**, **Sunset Reading**, and **Pixel Arcade**.
- **🛡️ Duplicate Guard Across Shelf, Wishlist & Languages** — Searches **Open Library** and **Google Books** in parallel and flags matches automatically: **`Already on your shelf!`**, **`You own this in [Language]`** (same Open Library work in another language), **`On your wishlist`**, or **`Owned by [Name]`**.
- **🖼️ Fast Cached Covers & Zoom Lightbox** — External thumbnails run through a size-aware local disk caching proxy (`/api/covers/proxy`) with loading spinners and fade-in transitions; click covers in **Add Books** or **Discover** for a full-resolution zoom lightbox.
- **❤️ Wishlist, Celebration Pop & Parent Peek** — Move arrived books straight to the shelf with one tap on **`Got it!`** (with a reduced-motion-safe celebration banner). Parent profiles see a read-only **Family Wishlists** peek across kid profiles, plus optional external bookstore links (`BOOKSTORE_NAME` / `BOOKSTORE_SEARCH_URL`).
- **📷 Mobile & Tablet Barcode Lookup** — Live camera barcode scanner over HTTPS/`localhost`, paired with **Read Barcode Photo**, manual **ISBN-10 / ISBN-13** lookup, and full manual entry with cover photo upload over plain HTTP home LANs (hidden automatically on desktop).
- **🔔 Discover & Scheduled Author Alerts** — Daily `node-cron` checks watch authors on each shelf and surface language-matched releases alongside three metadata-driven rails (**Next in Your Series**, **More by Authors You Love**, **Because You Read...**) with zero AI/LLM cost or setup.

---

## 🚀 Quick Start

Run Family Bookshelf as a single self-contained Docker container with persistent storage:

```bash
# 1. Clone the repository
git clone https://github.com/lacee1986/book-manager.git
cd book-manager

# 2. Optional: configure environment variables in .env
cp .env.example .env

# 3. Create the persistent data directory and start the container
mkdir -p data
docker compose up -d --build
```

Open `http://<host-ip>:3080` on your phone, tablet, or desktop (health check: `GET /api/health`).

> [!TIP]
> **Mobile Camera Over Home LAN:** Browsers restrict live `getUserMedia` camera streaming to HTTPS or `http://localhost`. Put your NAS port behind HTTPS (Caddy, Nginx, Traefik, or Tailscale Serve) for live viewfinder scanning, or use plain `http://<nas-ip>:3080` as-is with the built-in **Read Barcode Photo** camera snap and ISBN entry.

---

## 📖 How It Works

1. **Pick a Profile** — On first run, onboarding creates your first parent profile (plus an optional kid profile and optional 4-digit Parent PIN). After that, anyone at home taps their avatar to open their shelf in their chosen theme.
2. **Check & Add Books** — Searching by title, author, or ISBN queries **Open Library** and **Google Books** concurrently (with SQLite `api_cache` and automatic Google Books `429` backoff), merges candidates, and attaches per-profile **Duplicate Guard** badges before you add to Shelf or Wishlist.
3. **Wishlists & Gifts** — Kids add books they want to **Wishlist**; parents get a read-only **Family Wishlists** tab (plus optional one-tap bookstore links) and anyone can tap **`Got it!`** to promote a book onto the shelf.
4. **Discover & New Releases** — A background cron job (`RELEASE_CHECK_CRON`) checks non-muted watched authors on your shelves filtered by each reader's `readingLanguages`, saving new releases to the notification bell and **Discover** rails.

---

## ⚙️ Configuration

Copy [`.env.example`](./.env.example) to `.env` (keep `.env` out of version control — defaults work out of the box):

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `3080` | HTTP port exposed by the server and Compose port mapping. |
| `DATA_DIR` | `/data` | Directory where `books.db` and `covers/` are stored (`./data` mounted in Compose). |
| `TZ` | `Europe/Budapest` | Container timezone used for the `RELEASE_CHECK_CRON` schedule. |
| `GOOGLE_BOOKS_API_KEY` | *(blank)* | Optional Google Books API key for higher search quotas (works keyless too). |
| `RELEASE_CHECK_CRON` | `0 4 * * *` | 5-field cron expression for scheduled watched-author release checks. |
| `BOOKSTORE_NAME` | *(blank)* | Optional bookstore button label on wishlist cards (e.g. `Easons`). |
| `BOOKSTORE_SEARCH_URL` | *(blank)* | Optional search URL template using `{query}` (e.g. `https://www.easons.com/search?q={query}`). |

> [!NOTE]
> **Safe Defaults:** Leaving `BOOKSTORE_NAME` and `BOOKSTORE_SEARCH_URL` blank keeps wishlists clean and region-neutral. When set, only `http:` and `https:` URLs are accepted by the server.

---

## 🧱 Tech Stack & Themes

| Layer | Choice |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, Motion (`motion/react`), Lucide icons, `@zxing/browser` |
| **Backend** | Node.js 22 LTS, Hono, `@hono/node-server`, `node-cron` |
| **Database & Storage** | Built-in Node `node:sqlite` (`DatabaseSync`, WAL mode) + local disk `covers/` |
| **Typography & Themes** | `Bricolage Grotesque`, `Fraunces`, and `Plus Jakarta Sans` across 8 CSS variable themes (`client/src/themes/theme.css`) |
| **Metadata Sources** | Open Library Search/Editions API + Google Books Volumes API |

| Theme ID | Name | Palette & Shelf Character |
| :--- | :--- | :--- |
| `space` | **Space Explorer** | Dark planetarium navy, mission gold & starship shelves |
| `forest` | **Adventure Forest** | Light sage paper, pine ink & carved oak timber shelves |
| `comic` | **Comic Pop** | Warm newsprint dots, ink outlines & primary yellow shelves |
| `cozy` | **Cozy Library** | Stone linen, bookcloth teal & classic walnut shelves |
| `ocean` | **Deep Ocean** | Seafoam mist, coral reef accent & coastal driftwood shelves |
| `castle` | **Dragon's Keep** | Torchlit obsidian dark canvas, storybook gold & mahogany shelves |
| `sunset` | **Sunset Reading** | Warm apricot linen, terracotta ink & honey cedar shelves |
| `arcade` | **Pixel Arcade** | CRT charcoal dot grid, electric lime & neon-edged steel shelves |

---

## 🔌 HTTP API

| Endpoint | Purpose |
| :--- | :--- |
| `GET /api/health` | Container health check (`{ "status": "ok" }`). |
| `GET /api/config` | Return non-secret public UI configuration (optional wishlist bookstore link). |
| `GET /api/pin/status` \| `POST /api/pin/verify` \| `PUT /api/pin` | Check, verify, or set/clear the optional 4-digit household Parent PIN. |
| `GET / POST / PATCH / DELETE /api/profiles` | List, create, edit, or delete family profiles (admin edits gated when PIN is set). |
| `PATCH /api/profiles/:id/theme` | Persist a profile's active theme across devices without requiring the Parent PIN. |
| `GET / POST / PATCH / DELETE /api/profiles/:profileId/books` | Manage shelf and wishlist books, status, rating, series info, and notes. |
| `POST /api/profiles/:profileId/books/:bookId/got-it` | Promote a wishlist book to `owned` shelf placement. |
| `GET /api/profiles/:profileId/family-wishlists` | Return read-only kid wishlists for parent profiles. |
| `POST /api/covers` \| `GET /api/covers/:filename` | Upload and safely serve validated JPEG/PNG/WebP cover photos (5 MB max). |
| `GET /api/covers/proxy?url=...` | SSRF-allowlisted proxy (`covers.openlibrary.org`, Google Books) that caches covers on disk. |
| `GET /api/search?q=...&profileId=...` \| `GET /api/isbn/:code?profileId=...` | Aggregated international book search and ISBN-10/13 lookup with Duplicate Guard badges. |
| `GET /api/profiles/:profileId/discover` | Return new releases plus *Next in Your Series*, *More by Authors*, and *Because You Read...* rails. |
| `GET / PATCH /api/profiles/:profileId/notifications` \| `POST .../mark-all-read` | Read, dismiss, or mark new-release notifications as read. |
| `GET / PUT /api/profiles/:profileId/watched-authors` | List, follow, mute, or reset per-profile watched authors. |
| `POST /api/profiles/:profileId/suggestions/dismiss` | Permanently dismiss a suggestion for the active profile. |
| `POST /api/admin/check-releases` | Manually trigger a watched-author new-release check (PIN-gated when enabled). |

---

## 💻 Local Development

Requires **Node.js 22 LTS** or newer.

```bash
npm install
cp .env.example .env   # optional
npm run build
npm run dev
```

| Script | Purpose |
| :--- | :--- |
| `npm run dev` | Start the backend Hono server (`server/`) on port `3080` in watch mode. |
| `npm run dev --workspace=client` | Start the Vite React dev server with `/api` proxied to `localhost:3080`. |
| `npm run build` | Compile `shared`, `server`, and the `client` production SPA bundle. |
| `npm test` | Run Vitest suites across `shared`, `server`, and `client`. |

SQLite tables and indexes in `server/src/db/schema.ts` are created automatically on startup (`openDatabase()`), so no manual migration command is needed.

---

## 🛡️ Security & Data

### Data on Disk

```text
data/
├── books.db            # SQLite database (WAL mode)
└── covers/             # Cached remote covers (SHA-256) and uploaded custom cover photos
```

Back up the entire `data/` directory; it holds all application state.

### Security Notes & Limitations

- **Trusted home LAN design:** Family Bookshelf uses a profile picker rather than per-user logins so kids can check shelves immediately at home. Do not expose it unauthenticated directly to the public internet; place it behind a private VPN (Tailscale/WireGuard) or an authenticated reverse proxy with HTTPS.
- **Cover proxy & upload hardening:** Uploaded covers are restricted to 5 MB with JPEG/PNG/WebP magic-byte verification, `/api/covers/:filename` blocks path traversal, and `/api/covers/proxy` only fetches from `covers.openlibrary.org`, `books.google.com`, and `books.googleusercontent.com`.
- **Node 22 `node:sqlite` requirement:** The server relies on Node's built-in `node:sqlite` module (`DatabaseSync`), requiring Node.js `>= 22`.

---

## 📁 Project Structure

```text
book-manager/
├── .dockerignore
├── .env.example                  # Environment variable template
├── .gitignore
├── Dockerfile                    # Multi-stage Node 22 Alpine build
├── LICENSE                       # MIT License
├── README.md
├── assets/                       # README screenshots
├── docker-compose.yml            # Single-container NAS deployment
├── package.json                  # npm workspaces root (shared, server, client)
├── tsconfig.base.json
├── shared/                       # Shared TypeScript types & diacritic/ISBN normalizers
│   └── src/
├── server/                       # Hono REST API, SQLite schema, providers & cron scheduler
│   └── src/
│       ├── db/
│       ├── routes/
│       └── services/
└── client/                       # React 19 + Tailwind CSS v4 SPA
    └── src/
        ├── components/
        ├── context/
        ├── lib/
        └── themes/
```

---

## 📄 License

Distributed under the MIT License. See [`LICENSE`](./LICENSE) for details.
