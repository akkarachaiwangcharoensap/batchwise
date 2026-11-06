# Flyer items web app

A Next.js interface for browsing the flyer data that `flyer_ingest.py` stores in SQLite.
Browse as a product grid with thumbnails, filter by category, freshness, store and keyword,
and open any item for a full page with a cross-store price comparison.

## Set up

Needs Node.js 22 or newer (check with `node --version`).

```bash
cd ~/flyers                 # the folder that contains flyers.db
# unzip this project here so it becomes ~/flyers/flyer-web, then:
cd flyer-web
npm install
cp .env.local.example .env.local      # then edit FLYER_DB if flyers.db is elsewhere
npm run dev                           # http://localhost:3000
```

For a faster, production-style run: `npm run build && npm start`.

`FLYER_DB` is the path to the SQLite file. If it isn't set, the app looks for `../flyers.db`.
The database is opened read-only, so the weekly ingest job can keep writing to it.

`better-sqlite3` is a native module, but it ships prebuilt binaries for macOS, Linux and Windows
(x64 and arm64), so no compiler is needed. The included `.npmrc` skips install scripts so npm never
tries to compile it. On an unusual platform with no prebuilt binary, delete `.npmrc`, install your
platform's build tools, and run `npm install` again.

## Using it

- **Categories** run across the top. Pick one or several; counts follow your other filters.
- **Filters** (sidebar on desktop, a bottom sheet on phones): freshness, store, location (when you
  ingest more than one postal code) and three switches:
  - *Food* hides clothing, household and similar. On by default.
  - *Confident categories* hides items whose category was a low-confidence guess.
  - *Freshness stated in the flyer* hides items where freshness was only assumed.
- **Search** with the box at the top, or press `/` from anywhere.
- **Sort by unit price**: choose one unit (per 100 g, per 100 mL, each). Only items priced in the
  same unit are compared.
- **Item page**: click any product. It shows the larger image, the price as the flyer states it,
  how each label was decided, and the same product at other stores (matched by name, same freshness
  and unit basis).

## What the app remembers

Your choices are saved in your browser, so the page opens the way you left it:

- Filters and sort order are kept in `localStorage` (between visits).
- The search text is kept in `sessionStorage` only, so an old search never silently reappears days later.
- Recent results are cached in `sessionStorage`, so going back from an item page is instant and keeps
  your scroll position and how many items you had loaded.
- Everything also lives in the URL, so a filtered view can be bookmarked or shared. A shared link
  always wins over what's saved.

Use **Reset** or **Clear all** to return to the defaults; that is remembered too. Nothing is sent
anywhere; this is all stored locally in your browser.

## Reading the labels

What the flyer says (name, price, dates, description, images) is shown as stored. Anything the
ingest script worked out is labelled as such:

- A dashed outline means a best guess: "Fresh (assumed)", "Frozen (from product type)",
  "Category uncertain".
- "about 88¢ per 100 g (calculated)" is computed from the price and a weight or package size.
- The item page lists the basis, the matched word and the confidence for every label.

## Images

Thumbnails load straight from the flyer source's image servers in your browser; the app doesn't
download or store them. If an image is missing or fails to load, a tinted placeholder is shown.

## API

`GET /api/items` returns `{ items, total, facets, meta }`. Parameters: `category`, `storage`,
`merchant` (comma-separated), `q`, `food=0`, `confident=1`, `strict=1`, `postal`,
`sort` (`name|store|price|unit`), `unit` (`per_100g|per_100ml|per_each`), `limit` (max 200), `offset`.

## Project layout

```
app/page.tsx                 the browsing page
app/item/[id]/page.tsx       item page (server-rendered)
app/api/items/route.ts       JSON endpoint
lib/db.ts                    read-only SQLite connection
lib/query.ts                 filters, facets, sorting, item lookup, similar products
lib/prefs.ts, lib/cache.ts   remembered filters and cached results (browser)
lib/categories.ts            category labels and vocabulary
components/FlyerBrowser.tsx  filters, state in the URL, loading and restore logic
components/FiltersPanel.tsx  sidebar / bottom sheet
components/ItemTile.tsx      product tile
components/Thumb.tsx         image with fallback
```

## Deploying

Because the data is a local SQLite file read by a native module, run this on a normal Node host
(your laptop, a VPS, a container with the database mounted). Serverless platforms with no persistent
disk won't work without moving the data to a hosted database.
