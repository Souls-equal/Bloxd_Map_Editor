# GitHub Pages deployment and verification

## Current texture follow-up status

GitHub's Pages build API reports **built** for merged PR #26, commit `2afc5a0d28948712ad69afc0b0b270db58ec2526`. This confirms publication metadata, not live browser appearance. Direct HTTP access to the github.io host is unavailable in this sandbox.

The follow-up for incomplete block coverage and the Asset Placer's optimized terrain paths is on the working branch and is **not yet merged or deployed**. No successful live visual/game acceptance is claimed.

`pages-api-status.json` and `pages-latest-build.json` are the **initial audit snapshots** (baseline `f05314a193936d038a0245b76f6c076ec7d7dc98`), not current deployment proof. The site URL remains https://souls-equal.github.io/Bloxd_Map_Editor/, using `main` at the repository root and HTTPS.

## Production contract

This remains a static, browser-only application. No mandatory Node server, executable, backend, WASM runtime, cross-origin isolation or special response headers. Users open the hosted site normally. Maintainers use Node 22+ only to build/test shared source changes.

- Existing seven HTML entry points are unchanged.
- Runtime engine: existing local `terrain_editor_babylon.min.js` (Babylon 7.54.3).
- Preview textures: local `block-texture-map.js`, `block-textures.js` and `assets/bloxd-textures/atlas.png`; see [coverage, costs and rights](bloxd-textures.md). No runtime request to upstream GitHub or a texture CDN.
- ZIP support: existing `vendor/jszip.min.js` (3.10.1).
- New typed sources: `src/voxel/`; committed browser artifacts: `generated/voxel.js`, `generated/voxel-worker.js`.
- New worker URL resolves relative to the actual `schem_placer.js` script URL, not `/` or a development hostname. Query-string versions do not break resolution.
- `generated/` is intentionally **not** ignored or placed under an underscore-prefixed Jekyll directory. The default Pages root publication can serve it directly.
- JavaScript assets use `.js` and normal JavaScript MIME types. No `.wasm` is shipped, so no WASM MIME/loading step applies.
- No module-worker, SharedArrayBuffer, COOP/COEP or bundler-specific import URL is necessary. A classic worker with transferable typed buffers works on ordinary Pages.
- Worker creation/CSP/network errors fall back to main-thread processing; the worker is a responsiveness optimization, not a requirement to import/render.
- Existing service-worker policy remains network-first/revalidated for code, cached fallback offline. No new code-only precache blocks first launch.

## Before merging/deploying

```bash
npm ci
npm run build
npm run validate
```

Commit updated `generated/` output with source changes. `build:check` rejects stale artifacts. Do not deploy only `src/` or an ignored `dist/` directory. The provided validation workflow checks types, artifacts, Node tests and browser integration; it does not change the Pages source branch or publish automatically from this Arena branch.

Browser integration serves the actual static production files under `/Bloxd_Map_Editor/` (not `/`), checks all seven entries, blocks external HTTP dependencies, verifies worker requests/fallback and runs WebGL1/2 checks. This is also the development runtime: there is no distinct dev build with rewritten asset paths.

## After an authorized merge and successful Pages build

1. Verify the deployed commit, not just `built`:
   ```bash
   gh api repos/Souls-equal/Bloxd_Map_Editor/pages
   gh api repos/Souls-equal/Bloxd_Map_Editor/pages/builds/latest
   ```
2. Open the live URL in a fresh browser profile; Network must show 200 responses for all HTML/JS/CSS/JSON and no CDN fetches. Inspect:
   - `/Bloxd_Map_Editor/generated/voxel.js`
   - `/Bloxd_Map_Editor/generated/voxel-worker.js` (JavaScript content type, same origin)
   - `/Bloxd_Map_Editor/terrain_editor_babylon.min.js`
   - `/Bloxd_Map_Editor/vendor/jszip.min.js`
3. Open all six tools from the hub, then each standalone URL. Import `house001.bloxdschem`, move/clone/rotate/pick, edit/cut/undo as applicable, export/reimport. Validate world coordinates and non-air IDs.
4. In Placer, block `voxel-worker.js`, reload and import again to verify fallback. Test a browser without WebGPU; it must still use WebGL normally.
5. Check both a fresh profile and an existing profile with the previous service worker. Refresh once online before testing offline cached operation. Code freshness must not depend on manually unregistering a service worker.
6. Run `/Bloxd_Map_Editor/benchmarks/index.html` in representative Chrome/Firefox/Safari/device profiles, invoke `runBenchmark(2,'solid','greedy')` in DevTools, and save hardware/browser metadata with results. Use the CLI harness for automated full before/after capture. Do not infer deployment FPS from this sandbox's SwiftShader data.

Live deployment sign-off remains pending until these checks are performed against the newly published commit.
