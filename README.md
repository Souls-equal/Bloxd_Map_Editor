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
- [Phase 4 correction: air-inclusive spatial limit, packing results and live-game gate](docs/phase4-chunk-packing.md)
- [GitHub Pages deployment contract and verification status](docs/deployment.md)
- [Existing asset-index build utility](tools/README.md)

The incremental migration adds a strict TypeScript voxel core, cross-chunk hidden-face culling, same-ID greedy meshing, bounded transferable worker processing and chunk-local Schem Placer uploads. Asset templates use the shared mesher while retaining their single-mesh pivot/clone interface. Both placers use a low-geometry reference grid with a compatibility fallback. Other tool interfaces/file formats are preserved, not replaced by a different application.

Babylon.js 7.54.3 and JSZip 3.10.1 load from the existing repository-local bundles. React, WASM and WebGPU are not required. See the audit for the performance-based rationale and the report for the limits of the current migration.

## Bloxd preview textures

The six tools now have a **Textures : ON / OFF** toggle with 380 mapped block IDs, loaded from one small local atlas. Unmapped blocks or a failed image request keep their original colors. Textures repeat across greedy faces without adding cubes/materials per block, and shared asset copies retain their geometry. Terrain voxel surfaces and 1:1 detail overlays are supported; the coarse smooth terrain intentionally remains colored.

This changes previews only, not schematic data or export limits. See [implementation, reference-editor study, costs and tests](docs/bloxd-textures.md) and the [artwork provenance/rights notice](assets/bloxd-textures/NOTICE.md). The artwork remains subject to its owners' rights; no blanket redistribution/commercial permission is asserted.

New Terrain Editor palettes use **Overgrown Grass Block (ID 3071)** instead of Grass Block for grass. Its grass texture covers every face. Explicit legacy palettes and imported blocks retain Grass Block (ID 4); exports do not silently rewrite them.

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
BENCH_REV=fac2e3c BENCH_LABEL=coverage-before npm run bench:chunks
BENCH_LABEL=coverage-after npm run bench:chunks
npm run report:chunks
```

Raw results are in `benchmarks/results/`. Legacy meshing is frozen verbatim from the base revision in `benchmarks/legacy-append.js`, not reconstructed as a slower strawman. Browser voxel A/B uses 15 warmup + 90 measured frames at 800×600. The grid test separately uses application antialiasing settings. On a software GPU the legacy million-voxel run can take several minutes. A five-million-voxel legacy CPU failure is expected and explicitly recorded rather than estimated.

Solid volumes are best cases for greedy meshing. Alternating material/checkerboard cases demonstrate its limits. Figures are cold single-run samples, not universal frame-rate guarantees. Actual GPU VRAM and cross-device FPS require real-hardware profiling.

## Chunk export policy

All tools enforce **200 spatially covered chunks per schematic, INCLUDING AIR**: `ceil(sizeX/32) × ceil(sizeY/32) × ceil(sizeZ/32)`. Serialized record count is not the definition. Exactly 200 is allowed; forced-single requests fail clearly above the limit.

Auto export compares compact spatial partitions and rebases each part to local dimensions. **Paste each part at its listed XYZ position**, including Y offsets—not at one common anchor. Distant islands cannot share a file when the intervening volume exceeds 200. Small cases use exhaustive disjoint-box search; arbitrary-large global optimality is not claimed. Parts conservatively serialize the full bounded grid, including compact air records, because sparse omission has historical game-load failure evidence. Entirely empty maps produce no output.

**Correction to PR #23:** its record-only validity and universal `ceil(occupied/200)` claim were wrong and are withdrawn. The corrected report shows 38 oversized files in its 40-file fixture output. This follow-up preserves PR #23's history rather than treating those outputs as valid benchmark wins.

For lossless whole-map repacking in Schem Splitter, use **Pack full map**. The existing **Detect & Split** remains a separate object-extraction workflow that intentionally removes platform floors.

**Live Bloxd acceptance remains unverified.** Coverage, complete-grid Avro validation, exact reconstruction and all-tool browser tests pass offline. Sparse omission is not relied on; actual 200/201 server rejection, part anchors and both paste orders still need in-game testing. See the report's separate acceptance checklist before deployment.

## Terrain Editor: underground ores

In **Settings → Underground ores**, enable **Generate ore veins** and tick any combination of Coal, Iron, Gold, Lapis Lazuli, Emerald, Diamond and Moonstone ore blocks. Adjust **Vein frequency** (0–100% chance per 4×4×4 underground area); this is not the percentage of all blocks replaced. Clear all selections or disable the option to generate no ores.

Veins use the terrain seed, replace only stone at least six blocks below the surface, and leave the surface, topsoil and water intact. They are generated in schematic exports, **not the surface-only preview**. Choices persist in projects, custom presets, undo history and zone snapshots. Existing projects default to ores off.

Direct, multi-zone and downloadable Python exports include the feature without changing the air-inclusive 200-chunk policy. Python ore-enabled generation uses a deep stone host layer for the veins; disabled Python projects retain the original filler behavior. The sampler is tested for JavaScript/Python parity, including negative coordinates and seeds. No browser dependency is added.

## Source boundaries

- `chunk-policy.js`: shared air-inclusive spatial limit, meaningful-data rules, bounded full-grid schema-0 encoding, spatial grouping and coordinate translation; no rendering dependency.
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

See [LICENSE](LICENSE) for repository restrictions. Existing third-party bundles retain their own license terms. Bloxd artwork is separately identified in [assets/bloxd-textures/NOTICE.md](assets/bloxd-textures/NOTICE.md); the repository license does not grant rights to that artwork.
