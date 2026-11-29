# Pluribus on GitHub Pages and Cloudflare Workers

GitHub Pages serves the app. The `pluribus-snapshots` Worker sends route requests to one SQLite-backed Durable Object so overlapping directions share observations. A fresh route snapshot survives instance eviction. Per-route prediction rankings are learned while a model is resident. The existing relay serves operator and road requests.

GitHub Actions compiles the shared route declarations in the app into static JavaScript for the Worker. jsdom is used only in browser tests.

## Activate

In the repository Actions secrets, set `CLOUDFLARE_API_TOKEN` (Cloudflare's **Edit Cloudflare Workers** template scoped to the existing account) and `CLOUDFLARE_ACCOUNT_ID`. Run **check and deploy pages** on main. The workflow deploys the Worker, verifies the 484 response and snapshot reuse, then publishes the client pointing to it. With both credentials absent it publishes the standalone app. A failed authenticated rollout stops before publishing Pages.

## Test

Run `npm ci && npm test` here. `npx wrangler@4 dev` serves the Worker locally. Snapshot state is on-demand, with a 60-second refresh window and a 180-second service cutoff. Visible clients continue to fetch their own timetable and map tiles.

## Shared traffic observations

The service groups overlapping road boxes from recently active directions. It combines two boxes only when the enclosing rectangle has at most their summed area. The first route to request an area in a five-minute window fetches all its pages. Concurrent readers await that same result. Each direction receives only observations inside its own original boxes and runs its own heading and road matching. Cold routes can require additional queries before their overlap is known. Failed areas contribute no partial pages. The service logs upstream pages and decoded response bytes per fetched area.

On the Nov 26, 2026 archive, a warm-cache geometry comparison covered 484 in both directions and 480 in one direction. We reconstructed approximate 3 km sections from one observed trip per direction and added the app's 0.0012° padding. Across four 20-minute windows starting at 05:00, 08:00, 12:00 and 15:00 UTC, 48 separate rectangles required an estimated 230 pages. The production grouping function yielded 18 rectangles and 101 pages. Summed archive-row sizes fell from 8.66 MB to 5.22 MB. Fixed 0.03° tiles required 204 pages and 8.35 MB. These are modeled requests at 1,000 rows per page and archived payload sizes; actual Stride JSON, compression, cold starts and real route geometries differ.
