# Shared route snapshots

One Node process serves every active line direction. Concurrent readers of the same direction await the same refresh, including all position pages. Results last 60 seconds. On failure, the original snapshot can be served until age 180 seconds. Unused route models expire after ten minutes. Run one replica. Scaling to multiple processes requires routing each direction to one owner.

The service executes the installed Pluribus model in jsdom. It polls one operator stop per refresh and learns method rankings centrally for the lifetime of that route model. Browser preferences stay on the device. Route IDs, publication times, newest observation times and counts of selected-line position requests (including pagination) are written to stdout. Timetable lookups and map tiles can still be requested by browsers.

## Rollout

1. From the checkout root build with `docker build -f tools/snapshots/Dockerfile -t pluribus-snapshots .`. Run a single instance behind HTTPS, port 8080, with a private random `SNAPSHOT_TOKEN`.
2. Deploy `tools/curlbus-relay-worker.js` to the existing relay. Configure `SNAPSHOT_ORIGIN` as the HTTPS URL of the service and `SNAPSHOT_TOKEN` as the matching Worker secret.
3. Request `/snapshot/v1/484/19094` on the relay. Confirm HTTP 200 and that two responses within the same refresh period have the same ID.
4. Set GitHub Actions repository variable `PLURIBUS_SHARED_SNAPSHOTS=true` and run **check and deploy pages**. Removing the variable and rerunning the same workflow restores browser polling.

## Test

From this directory run `npm ci && npm test`. The integration test uses the real app model, two position pages, 100 concurrent readers and two browser histories. Network responses are fixtures.

## Shared traffic observations

The service groups overlapping road boxes from recently active directions. It combines two boxes only when the enclosing rectangle has at most their summed area. The first route to request an area in a five-minute window fetches all its pages. Concurrent readers await that same result. Each direction receives only observations inside its own original boxes and runs its own heading and road matching. Cold routes can require additional queries before their overlap is known. Failed areas contribute no partial pages. The service logs upstream pages and decoded response bytes per fetched area.

On the Nov 26, 2026 archive, a warm-cache geometry comparison covered 484 in both directions and 480 in one direction. We reconstructed approximate 3 km sections from one observed trip per direction and added the app's 0.0012° padding. Across four 20-minute windows starting at 05:00, 08:00, 12:00 and 15:00 UTC, 48 separate rectangles required an estimated 230 pages. The production grouping function yielded 18 rectangles and 101 pages. Summed archive-row sizes fell from 8.66 MB to 5.22 MB. Fixed 0.03° tiles required 204 pages and 8.35 MB. These are modeled requests at 1,000 rows per page and archived payload sizes; actual Stride JSON, compression, cold starts and real route geometries differ.
