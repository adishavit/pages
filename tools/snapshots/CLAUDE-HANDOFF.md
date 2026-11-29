# Claude handoff: activate Pluribus shared snapshots

Work in adishavit/pages on main. The owner wants GitHub Pages + Cloudflare only. Finish the existing deployment, verify a real trip, and report the result. Use the authenticated browser or gh CLI yourself. Ask the owner for one action at a time only when their credentials, sign-in or MFA are required.

## Starting state

The complete v224 implementation was pushed in fa09c0a4270f61344e6ad8bfff62a260a877c064. [Run 46311189337](https://github.com/adishavit/pages/actions/runs/46311189337) passed browser tests, snapshot tests, SQLite tests, the Wrangler local runtime smoke test and Pages deployment. Its backend job logged that both Cloudflare credentials were absent. The live frontend therefore used standalone browser polling. Check subsequent runs and the actual deployed page first in case activation has since succeeded.

The owner was on the Cloudflare API Tokens page configuring a deployment token for the existing adishavit.workers.dev account. Token creation and GitHub secret entry were never confirmed. The previous assistant could not control the Windows browser (native pipe missing, fallback CODEX_CLI_PATH error). Those were local tooling failures, not Cloudflare deployment failures.

## Architecture and scope

- GitHub Pages serves pluribus/index.html at https://videocortex.io/pages/pluribus/. The old bus484 URL redirects.
- The new native Worker is pluribus-snapshots, separate from shiny-shadow-cc40, the existing stop/road relay. One SQLite-backed Durable Object coordinates route snapshots and shared cross-line traffic reads. No separate Node host, Render, Docker deployment or new provider is needed.
- Each active direction shares paginated positions and absolute stop ETAs. Overlapping directions reuse observations, then apply their own route and heading filters. Snapshots refresh on demand after 60 seconds and expire after 180 seconds. See tools/snapshots/README.md for the model and replay evidence.
- Deployment source of truth: .github/workflows/pages.yml, tools/snapshots/wrangler.jsonc, worker.mjs and verify.mjs. build.js generates the Worker model from the shared declarations in the frontend. The workflow injects the endpoint into the built HTML only after live verification. An empty meta tag in the source checkout is expected.

## Execute

1. Confirm repo, branch, current HEAD and existing Actions secret names. With gh: `gh secret list -R adishavit/pages`. Inspect names only. If both secrets exist, try the rollout before replacing anything.
2. Set any missing repository Actions secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Use the account that owns adishavit.workers.dev. The previous setup started from the Edit Cloudflare Workers template scoped to that account and kept Workers Scripts Edit. The minimum effective permissions have not yet been tested in production. On denial, inspect the specific Wrangler error before changing permissions. Keep the token out of chat, logs, screenshots, shell arguments and files. The owner can enter it directly in GitHub or at the interactive prompt from `gh secret set CLOUDFLARE_API_TOKEN -R adishavit/pages`.
3. Run `gh workflow run pages.yml --ref main -R adishavit/pages` or use Actions → check and deploy pages → Run workflow. Identify this dispatch by event, branch, SHA and time; watch that run through completion.
4. Inspect the backend job. With both secrets absent it exits successfully without deploying the Worker. With one missing it fails. With valid credentials it runs Wrangler and verify.mjs. Require the log line **Verified 484 snapshot** and a successful Pages deploy. Diagnose the failing step and safely retry if needed; do not bypass the verifier.
5. Independently run `node tools/snapshots/verify.mjs` against production. It reads https://pluribus-snapshots.adishavit.workers.dev/snapshot/v1/484/19094 twice and checks schema, direction, geometry, age and identical snapshot IDs. Empty arrivals are possible outside service hours.
6. Open https://videocortex.io/pages/pluribus/?line=484&ref=19094 in a fresh browser session. Verify the served meta tag points to the new Worker and a browser snapshot request succeeds. This catches an endpoint that works from the CLI while the published frontend still polls directly.

Report the Actions run URL, production snapshot ID and time, and whether the live browser consumed it. Distinguish code pushed, Worker deployed and frontend activated. If blocked, give the exact blocker and the one action needed from the owner.
