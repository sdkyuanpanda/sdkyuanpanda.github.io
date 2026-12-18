# Samuel Yuan's Personal Website

Static personal website built with [Astro](https://astro.build/).

- **Primary live site:** [https://www.mit.edu/~sdkyuan/](https://www.mit.edu/~sdkyuan/)
- **GitHub Pages mirror / redirect:** [https://sdkyuanpanda.github.io/](https://sdkyuanpanda.github.io/) (currently configured to redirect immediately with path preservation to `https://www.mit.edu/~sdkyuan/`)

## Local Development

Requires Node.js 22+.

```bash
npm install
npm run dev          # Start local dev server (http://localhost:4321)
```

### All Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Prepare photos and start the Astro dev server. |
| `npm run build` | Prepare photos and run a default Astro build into `dist/`. |
| `npm run build:mit` | Build for MIT Athena (`SITE_ORIGIN=https://www.mit.edu`, `SITE_BASE=/~sdkyuan`). |
| `npm run build:gh` | Build for root GitHub Pages hosting (`SITE_ORIGIN=https://sdkyuanpanda.github.io`, `SITE_BASE=/`). |
| `npm run preview` | Preview the last compiled `dist/` bundle locally. |
| `npm run optimize:photos` | Shrink photos in `src/assets/photos/` to `<= 2400px` (converts HEIC to JPG, preserves EXIF capture dates & Display P3 color, strips GPS). |
| `npm run prepare:photos` | Convert any raw `.heic`/`.heif` files for Astro and refresh photo EXIF/dimension metadata. |
| `npm run check` | Run `astro check` type diagnostics. |

## Adding Stuff (Blog Posts & Notes)

Create a new Markdown file at `src/content/notes/<slug>.md`:

```markdown
---
title: "Post Title"
description: "One-line summary shown in meta tags, RSS, and social previews."
pubDate: 2026-12-18
draft: false
---

Write your post here.
```

Publishing a post with `draft: false` automatically adds it to:
- **Latest Stuff** on the homepage (top 5 newest posts)
- **`/stuff/`** full index
- **`/rss.xml`** RSS feed
- **`/sitemap-index.xml`** XML sitemap

Supported Markdown features:
- **KaTeX math:** inline `$E = mc^2$` and display blocks `$$ ... $$`
- **Code blocks:** fenced code blocks with syntax highlighting (`github-dark`)
- **Tables:** standard GFM Markdown tables (rendered as crisp white rounded cards)
- **Images:** relative imports like `![Caption](../../assets/photos/IMG_9973.jpg)` (note: match exact filename case for Linux CI)
- **Tufte-style margin sidenotes:** standard Markdown footnotes (`[^1]` in body text + `[^1]: Side note text.` at the bottom) automatically float into the right margin on desktop and fall back to footnotes on mobile

## Adding, Optimizing & Ordering Photos

1. Drop `.HEIC`, `.HEIF`, `.JPG`, `.PNG`, `.WEBP`, or `.AVIF` files into `src/assets/photos/`.
2. Run `npm run optimize:photos` before committing:
   - Resizes photos so the longest edge is `<= 2400px` (never upscales)
   - Converts `.heic`/`.heif` to high-quality `.jpg` (`quality: 90, mozjpeg`) while keeping `.JPG`/`.jpg`/`.PNG` filenames intact
   - Preserves upright orientation, Display P3 ICC profile, and EXIF `DateTimeOriginal`
   - Strips GPS coordinates for privacy
   - Safe and idempotent to re-run whenever new photos are added
3. At build time, Astro generates `640px` WebP grid thumbnails (eager + high-priority on the first 6, lazy + `content-visibility: auto` on the rest) and `2400px` WebP full-resolution lightbox images.

### Custom Ordering & Visual Picker (`/photos/?pick`)

Edit `src/data/photos.ts` to customize ordering with `pinned`, `bottom`, and `hidden` (entries match case-insensitively by full filename or stem):

- **Visual drag-and-drop picker (localhost only):** run `npm run dev` (or `npm run preview`) and open `http://localhost:4321/photos/?pick`.
  - Drag and drop any card to reorder the grid live (dropping an unpinned card into the pinned section auto-pins it at that slot).
  - Click any card to pin or unpin it.
  - Use **Copy pinned (N)** or **Copy full order** to copy a ready-to-paste `pinned: [...]` array into `src/data/photos.ts`.
  - Picker UI is gated strictly to `localhost` / `127.0.0.1` and has zero footprint on normal `/photos/` or live deployments.
- **Future photo ordering tip:** any photo not listed in `pinned` or `bottom` sorts automatically newest-to-oldest by EXIF capture date right underneath `pinned`. If you keep only your top favorites in `pinned`, newly dropped photos will automatically appear right below your favorites in chronological order.

## Editing Homepage Info & Publications

- **Homepage copy, bio, email, nav & links:** edit `src/data/site.ts`
- **Publications & Preprints:** edit `src/data/publications.ts` (set `isSelf: true` to highlight your name and `equalContrib: true` for `*` equal-contribution markers)

## Deployment & MIT Auto-Sync

Pushing to `main` triggers `.github/workflows/deploy.yml`:

1. **MIT Athena (`https://www.mit.edu/~sdkyuan/`):**
   - Builds the MIT subpath bundle (`npm run build:mit`) and force-pushes the static output to the single-commit orphan branch `mit-deploy`.
   - Pings your `scripts.mit.edu` webhook (when `MIT_DEPLOY_WEBHOOK_URL` and `MIT_DEPLOY_SECRET` repo secrets are configured) to sync `~/www` immediately.
   - See [mit-sync/README.md](mit-sync/README.md) for the one-time `scripts.mit.edu` webhook setup, cron alternative, or manual `rsync` fallback:
     ```bash
     npm run build:mit
     rsync -avz --delete dist/ sdkyuan@athena.dialup.mit.edu:~/www/
     ```
   - **Google Search Console tip:** verify `https://www.mit.edu/~sdkyuan/` as a URL-prefix property and submit `https://www.mit.edu/~sdkyuan/sitemap-index.xml` directly (since `www.mit.edu/robots.txt` is MIT-managed).
2. **GitHub Pages (`https://sdkyuanpanda.github.io/`):**
   - In GitHub **Settings -> Pages -> Source**, select **GitHub Actions**.
   - While `REDIRECT_GH_TO_MIT: 'true'` in `.github/workflows/deploy.yml`, CI builds Astro only once and deploys a minimal redirect stub (`scripts/generate-gh-redirect.mjs`) that forwards `/` and all subpaths (e.g., `/photos/`, `/stuff/hello/`) directly to `https://www.mit.edu/~sdkyuan/...`.

### Switching Primary Hosting Later (Post-MIT / New Domain)

To host the full site directly on GitHub Pages (or a new domain) later:
1. Set `REDIRECT_GH_TO_MIT: 'false'` in `.github/workflows/deploy.yml`.
2. Update `canonicalBase` in `src/data/site.ts` (e.g., `https://sdkyuanpanda.github.io` or your new custom domain).
3. Push to `main`: CI automatically runs `npm run build:gh` and serves the complete Astro site on GitHub Pages.
