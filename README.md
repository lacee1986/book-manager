# Family Bookshelf

A joyful, self-hosted home library manager designed for families and kids. Browse your illustrated bookshelf across four kid- and parent-friendly themes, check whether you already own a book before buying a duplicate (including translations), manage wishlists with Parent Peek, scan ISBN barcodes, and get in-app alerts for new releases from watched authors.

## Features

- **Illustrated Bookshelf & Series Grouping:** Books stand on themed shelf ledges with reading status pills, instant diacritic-insensitive *"Do I have this?"* search (full UTF-8 support for English and Hungarian), and missing-volume placeholders in Series view.
- **Netflix-Style Family Profiles & 4 Themes:** Instant switching between **Space Explorer**, **Adventure Forest**, **Comic Pop**, and **Cozy Library**, with an optional 4-digit Parent PIN gating household profile management and manual release checks.
- **Wishlist + Parent Peek:** Readers manage their own wishlist with a one-tap *"Got it!"* celebration; parent profiles get a read-only peek at kids' wishlists for birthdays and surprises.
- **Duplicate Guard:** Searches Open Library and Google Books and flags owned books, same-work translations (*"You own this in English/Hungarian"*), wishlist items, and books owned by other family members.
- **Discover & In-App Alerts:** Scheduled metadata checks for new releases by watched authors (filtered by each profile's reading languages) plus three explainable suggestion rails (*Next in Your Series*, *More by Authors You Love*, *Because You Read...*) with zero AI/LLM dependencies.
- **Single-Container NAS Deployment:** Node 22 LTS + built-in `node:sqlite` (WAL mode) serving both the REST API and React SPA from a single `/data` volume.

---

## NAS Quickstart (`docker compose`)

1. **Copy `.env.example` to `.env`** (optional — defaults work out of the box):

   ```bash
   cp .env.example .env
   ```

2. **Start the container:**

   ```bash
   docker compose up -d --build
   ```

3. **Open Family Bookshelf** in your browser at `http://<your-nas-ip>:3080` (health check: `GET /api/health`).

All data (`books.db` and uploaded custom covers in `covers/`) is stored in `./data` mounted to `/data` inside the container.

---

## Configuration (`.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3080` | HTTP port exposed by the server and Compose port mapping. |
| `DATA_DIR` | `/data` | Directory where `books.db` and `covers/` are stored. |
| `TZ` | `Europe/Budapest` | Container timezone for the `RELEASE_CHECK_CRON` schedule. |
| `GOOGLE_BOOKS_API_KEY` | *(empty)* | Optional Google Books API key for higher search quotas. |
| `RELEASE_CHECK_CRON` | `0 4 * * *` | 5-field cron schedule for checking watched authors (default: 04:00 daily). |

---

## Mobile Barcode Scanning: HTTPS vs. Plain HTTP LAN

Browsers restrict live camera streaming (`navigator.mediaDevices.getUserMedia`) to **secure contexts** (`https://` or `http://localhost`):

- **Over HTTPS** (for example behind a NAS reverse proxy like Caddy, Nginx, Traefik, or Tailscale Serve) or on `localhost`, the **Start Camera** button opens a live ISBN barcode viewfinder.
- **Over plain HTTP on a home LAN** (such as `http://192.168.1.50:3080`), Family Bookshelf automatically hides the live camera stream and provides two zero-setup fallbacks on the **Scan / Add** tab:
  1. **Scan Barcode Photo** — tap to snap or upload a photo of the back-cover barcode (works in mobile browsers over plain HTTP).
  2. **ISBN-10 / ISBN-13 Entry** — type or paste the ISBN digits directly.

---

## Local Development

Requires **Node.js 22 LTS** or newer.

```bash
# Install workspace dependencies
npm install

# Build shared types/utilities, server, and client
npm run build

# Run all workspace test suites (shared, server, client)
npm test

# Start the backend server in watch mode (port 3080)
npm run dev

# In a second terminal, start the Vite client dev server (proxies /api -> localhost:3080)
npm run dev --workspace=client
```

## License

[MIT](LICENSE)
