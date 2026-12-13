# Bloxd Map Editor

Browser-based Bloxd.io editing tools: Schem Placer, Terrain Editor, Asset Placer, Schem Splitter, Schem Converter and Chunk Editor.

**Application:** https://souls-equal.github.io/Bloxd_Map_Editor/

The repository remains a static GitHub Pages site. Visitors do not need to install Node, run a server, or download an executable.

## Architecture and performance work

- [Repository audit and technology decisions](docs/architecture-audit.md)
- [Measured results, migrated modules, tests and limitations](docs/performance-results.md)
- [Phase 2 editing/asset correctness, matched benchmarks and baseline reconciliation](docs/phase2-editing-results.md)
- [Phase 3 global performance and stress-test results](docs/phase3-global-results.md)
- [Phase 3 pre-implementation bottleneck analysis](docs/phase3-bottlenecks.md)
- [Phase 4 chunk architecture, optimal packing, matched results and game-validation caveat](docs/phase4-chunk-packing.md)
- [GitHub Pages deployment contract and verification status](docs/deployment.md)
- [Existing asset-index build utility](tools/README.md)

The incremental migration adds a strict TypeScript voxel core, cross-chunk hidden-face culling, same-ID greedy meshing, bounded transferable worker processing and chunk-local Schem Placer uploads. Asset templates use the shared mesher while retaining their single-mesh pivot/clone interface. Both placers use a low-geometry reference grid with a compatibility fallback. Other tool interfaces/file formats are preserved, not replaced by a different application.

Babylon.js 7.54.3 and JSZip 3.10.1 load from the existing repository-local bundles. React, WASM and WebGPU are not required. See the audit for the performance-based rationale and the report for the limits of the current migration.

## Maintain / test

Requires Node 22+ for maintainer tooling only:

```bash
npm ci
npm run build       # compile src/voxel/ into committed generated/ artifacts
npm run validate    # strict types, artifact freshness, unit/corpus tests, browser tests
```

`npm test` runs fast Node tests without a browser. `npm run test:browser` serves the **actual static files** at `/Bloxd_Map_Editor/` and uses a pinned headless Chromium/SwiftShader package. On Linux, the helper extracts required NSS/NSPR libraries from that dev package into ignored `.cache/`; it does not install OS packages. Set `CHROMIUM_PATH` to test with an existing compatible Chromium instead. Downloaded/extracted browser binaries and `node_modules` are not part of the deployed site or Git changes.

For manual development, any static HTTP server rooted here is sufficient (bind it to `0.0.0.0` when using a remote preview). Do not rely on opening `file://` URLs: browser workers and file requests need HTTP/HTTPS. This is a development detail, not a server users must run.

## Reproduce performance measurements

```bash
npm run bench:cpu -- legacy
npm run bench:cpu -- greedy
npm run bench:browser -- legacy
npm run bench:browser -- greedy
npm run bench:application
node benchmarks/grid.mjs
node tools/report-benchmarks.mjs
# Phase 2: same harness against merged main and current production artifacts
BENCH_LABEL=editing-before BENCH_REV=75aca1818c0b4369391b78025109d76955b97e6c node benchmarks/application.mjs --advanced
BENCH_LABEL=editing-after node benchmarks/application.mjs --advanced
node tools/report-editing.mjs
# Phase 3: seven pages, six tools, 1,000-instance capacity and lifecycle probes
BENCH_REV=f79f223 BENCH_LABEL=my-global-before npm run bench:global
BENCH_LABEL=my-global-after npm run bench:global
npm run report:global # historical Phase 3 canonical results
# Phase 4: fixed-input shared chunk export matrix, fresh process per case
BENCH_REV=ccfa1ae BENCH_LABEL=before npm run bench:chunks
BENCH_LABEL=after npm run bench:chunks
npm run report:chunks
```

Raw results are in `benchmarks/results/`. Legacy meshing is frozen verbatim from the base revision in `benchmarks/legacy-append.js`, not reconstructed as a slower strawman. Browser voxel A/B uses 15 warmup + 90 measured frames at 800×600. The grid test separately uses application antialiasing settings. On a software GPU the legacy million-voxel run can take several minutes. A five-million-voxel legacy CPU failure is expected and explicitly recorded rather than estimated.

Solid volumes are best cases for greedy meshing. Alternating material/checkerboard cases demonstrate its limits. Figures are cold single-run samples, not universal frame-rate guarantees. Actual GPU VRAM and cross-device FPS require real-hardware profiling.

## Chunk export policy

All tools enforce **200 meaningful chunks per schematic**, including a request for a single file. Air-only/empty records are omitted; each fixed-grid map needs `ceil(occupiedChunks / 200)` files under the sparse-record model. Parts retain the same complete map frame: **paste all parts at the same XYZ anchor** shown by their guide, not at each island's occupied minimum.

For lossless whole-map repacking in Schem Splitter, use **Pack full map**. The existing **Detect & Split** remains a separate object-extraction workflow that intentionally removes platform floors.

**In-game sparse-paste acceptance remains unverified.** Independent Avro validation, exact reconstruction and all-tool browser tests pass, but they do not certify current Bloxd server behavior. See the Phase 4 report's compatibility caveat and in-game acceptance checklist before deployment.

## Source boundaries

- `chunk-policy.js`: shared 200-chunk limit, meaningful-data rules, sparse schema-0 encoding, exact packing and coordinate translation; no rendering dependency.
- `src/voxel/chunks.ts`: existing 32³ X-major/Z-fast layout, negative coordinate conversion, dirty-neighbor indexing and bounded halo extraction.
- `src/voxel/mesher.ts`: engine-independent opaque surface geometry and material-ID output; colorization is separate.
- `src/voxel/client.ts`, `worker.ts`: one in-flight chunk, transferable result buffers, real cancellation, worker-error/timeout fallback.
- `src/voxel/merge.ts`: compatibility adapter for single-mesh asset templates.
- `src/voxel/reference-grid.ts`: isolated Babylon grid adapter; not part of voxel processing.
- `schem_placer.js`: existing application/UI/codec plus chunk rendering adapter.
- `asset_placer-core.js`, `asset_placer-ui.js`: existing data/UI contracts with shared surface renderer/grid integration.
- Remaining tool files: original JavaScript, with targeted Chunk Editor fixes. A complete rewrite or all-tools performance migration is **not** claimed.

Edit TypeScript sources, run the build, and include `generated/` changes. No mandatory bundler or compilation runs in a visitor's browser or Pages server.

## Deployment

Pages currently publishes `main` at the repository root. Branch changes do not become live until merged and published. The local static subpath tests pass; **live verification of this branch is pending deployment**, not inferred from the successful baseline build. See [deployment.md](docs/deployment.md).

## License

See [LICENSE](LICENSE) for repository restrictions. Existing third-party bundles retain their own license terms.
