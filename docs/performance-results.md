# Measured performance and migration status

## Scope / interpretation

This is a completed, tested **incremental rendering migration**, not a whole-suite TypeScript rewrite. The shared processing core, Schem Placer and Asset Placer render paths are migrated. Terrain/Converter/Splitter data and editing algorithms remain intact; Chunk Editor has targeted compatibility/color-buffer fixes. No WASM, React, engine replacement or WebGPU backend was justified or shipped.

All figures are actual samples, not projections. Timing results below are **single-run observations**, not confidence intervals, and should be repeated on real desktop/mobile GPUs. Exact geometry sizes/counts are deterministic. Raw JSON and scripts are in [benchmarks/](../benchmarks/).

Hardware: Intel(R) Xeon(R) Processor @ 2.60GHz, 2 logical CPUs, sandbox with approximately 4 GB available system memory; linux x64, Node v22.22.3. Browser 131.0.6778.0, WebGL2, **SwiftShader software GPU**, not user hardware. Both rendering variants use the same pinned Babylon 7.54.3. CPU cases run in fresh processes sequentially; final legacy CPU measurements rerun against the frozen pre-migration function after the initial baseline was captured. No running application server is required by users; the test HTTP server is just a static-server fixture.

## Scene definitions

Dense/color fixtures occupy cuboids 20×20×25, 50×40×50, 100×100×100 and 200×100×250. Air is ID 0; color fixture cycles IDs 1–4; checkerboard leaves half the positions empty. The camera frames the entire fixture with no LOD or voxel sampling. Colors prevent merging across different IDs. Visible surface voxel counts below are **calculated from the fixture dimensions**, not counted as separate drawn cubes. All six sides are considered exposed; back-face raster culling then depends on the camera.

| Stored dense voxels | Surface voxels (derived) | Exposed unit faces (derived) | New triangles |
| --- | --- | --- | --- |
| 10,000 | 2,548 | 2,800 | 12 |
| 100,000 | 12,448 | 13,000 | 48 |
| 1,000,000 | 58,808 | 60,000 | 192 |
| 5,000,000 | 187,808 | 190,000 | 464 |

Chunk-local greedy rectangles retain one 32³ chunk as the invalidation/culling unit. Chunk seams split coplanar rectangles; hence a 1M cube has 192 triangles rather than a hypothetical global 12. All original voxel IDs remain stored/exportable, even when internal faces produce no geometry.

## CPU meshing + final typed/color buffers

Original path retains JS number arrays plus final typed buffers; new path retains typed geometry, per-vertex IDs and final colors. Repeated intermediate GPU uploads are excluded here, measured separately below. Existing codec timings are included in raw JSON but are **unchanged application code**, not a parser speedup claim. Chunk sample means build the first chunk again, not a complete UI edit or guaranteed warm-JIT time.

| Stored voxels | Original geometry ms | New geometry ms | Original triangles | New triangles | Original sample chunk ms | New sample chunk ms |
| --- | --- | --- | --- | --- | --- | --- |
| 10,000 | 44.57 | 11.86 | 30,576 | 12 | 33.17 | 7.85 |
| 100,000 | 336.75 | 38.92 | 285,888 | 48 | 76.76 | 4.2 |
| 1,000,000 | 3,605.72 | 92.49 | 2,655,744 | 192 | 135.44 | 0.74 |
| 5,000,000 | FAILED (RangeError) | 213.83 | — | 464 | — | 0.76 |

Original 5M failed with `RangeError: Invalid array length` during number-array growth. That failure is retained in the raw report, not replaced by an estimated time. Large fragmented browser scenes are not extrapolated from solid volumes.

### Fragmented / multi-material CPU cases

| Pattern / stored voxels | Original ms | New ms | Original triangles | New triangles | Original GPU payload MiB | New GPU payload MiB |
| --- | --- | --- | --- | --- | --- | --- |
| colors / 10,000 | 49.49 | 16.57 | 30,576 | 5,600 | 2.68 | 0.46 |
| colors / 100,000 | 338.02 | 75.55 | 285,888 | 26,000 | 25.08 | 2.13 |
| checker / 5,000 | 53.85 | 36.48 | 60,000 | 60,000 | 5.26 | 5.26 |
| checker / 50,000 | 537.87 | 130.41 | 600,000 | 600,000 | 52.64 | 52.24 |

Checkerboard geometry cannot be greedily reduced: every block is exposed and isolated. Its typed ID/color storage can use **more ArrayBuffer memory** than the old final GPU buffer even when JS heap/RSS improve. The typed-array representation does not remove the inherent output-size limit.

## Memory samples

Logical GPU payload includes positions, normals, RGBA Float32 colors and indices; it is **not measured driver VRAM**. Heap delta is retained V8 heap relative to a GC sample before fixture allocation. ArrayBuffer delta includes voxel storage, geometry and codec/ID buffers separately from V8 heap. RSS includes engine/runtime overhead and allocator effects, is not additive with the other columns, and is not a peak-memory measurement. A pre-GC heap sample is in the raw report; neither script claims precise peak GPU/process memory.

| Stored voxels | Voxel arrays MiB | GPU payload MiB old → new | Retained heap delta MiB old → new | ArrayBuffer delta MiB old → new | Process RSS MiB old → new |
| --- | --- | --- | --- | --- | --- |
| 10,000 | 0.13 | 2.68 → 0 | 13.41 → 0.12 | 2.81 → 0.13 | 135.85 → 116.33 |
| 100,000 | 1 | 25.08 → 0 | 72.53 → 0.16 | 26.09 → 1.01 | 214.13 → 130 |
| 1,000,000 | 8 | 233.01 → 0.02 | 592.1 → 0.3 | 241.05 → 8.05 | 955.74 → 133.73 |
| 5,000,000 | 28 | — → 0.04 | — → 0.56 | — → 28.11 | — → 140.82 |

## Browser renderer A/B

Identical synthetic fixtures, camera, material/light, canvas 800×600, antialiasing off, 15 shader/GPU warmup frames, then 90 requestAnimationFrame-paced renders. Draw calls are measured, not inferred. The legacy harness reproduces repeated cumulative buffer uploads and its extra completion upload; the new harness builds/chunks synchronously to isolate the rendering algorithm (worker performance is measured below). Empty chunks are omitted from this isolated harness; the actual application precreates empty children to preserve synchronous metadata assignment.

| Stored voxels | Build + upload ms old → new | Frame ms old → new | Observed FPS old → new | Draw calls old → new | Final triangles old → new |
| --- | --- | --- | --- | --- | --- |
| 10,000 | 66.5 → 34.3 | 50.79 → 24.42 | 19.69 → 40.95 | 1 → 1 | 30,576 → 12 |
| 100,000 | 438.7 → 51.5 | 199.89 → 23.71 | 5 → 42.17 | 1 → 8 | 285,888 → 48 |
| 1,000,000 | 13,076.6 → 102.2 | 1,373.46 → 16.65 | 0.73 → 60.04 | 1 → 56 | 2,655,744 → 192 |
| 5,000,000 | — → 262 | — → 16.63 | — → 60.12 | — → 164 | — → 464 |

Original 5M browser run intentionally not attempted after the CPU failure. For 1M, cumulative uploads decreased from 3,634,076,544 bytes to 16,512 bytes. Shader compilation, HTTP page loading and file decoding are not included in this A/B build timer. Browser heap values in JSON are coarse Chromium estimates; use the Node memory table for better-defined allocation categories. These software-GPU FPS values are **not a claim of 60 FPS on arbitrary real maps/devices**. More chunk draw calls buy spatial culling and bounded updates; this is an intentional tradeoff, not a draw-call reduction claim.

## Actual application scheduling / worker validation

Runs the real Schem Placer page and queue at the Pages project subpath. Includes scene scheduling, worker startup/messages, uploads, and observation of the completed group. Fixture generation and local page navigation are separate; neither simulates an Internet connection or importing a large external file. The 10 ms timer reports the largest observed heartbeat interval, **not a guaranteed maximum input latency**. Initial shader/UI work affects samples. One chunk result at a time is transferred; continuation does not wait for another rendered frame. Blocking the worker exercises the exact same TypeScript fallback.

| Stored voxels | Worker build wall ms | Fallback build wall ms | Worker max timer gap ms | Fallback max timer gap ms | Worker local page load ms | Worker fixture generation ms |
| --- | --- | --- | --- | --- | --- | --- |
| 10,000 | 490.8 | 434.5 | 21.8 | 12.8 | 608.94 | 1.8 |
| 100,000 | 533.7 | 666.8 | 12.9 | 360.2 | 468.29 | 42.3 |
| 1,000,000 | 532.7 | 2,089.3 | 23.7 | 328.4 | 418.6 | 114.2 |
| 5,000,000 | 644.1 | 5,717.2 | 128.2 | 109 | 462.28 | 447.9 |

The actual 5M group contains 225 mesh nodes (one empty compatibility parent + 224 chunk children), 164 nonempty chunk meshes and one shared owned material. The isolated renderer table counts only nonempty meshes. Synthetic input generation and existing parsing/transform operations still run on the main thread and can cause long tasks. UI voxel edits still use the existing full-instance rebuild callers; the tested shared `setVoxel` function returns boundary-aware dirty keys, but wiring chunk-only editing across all tools is future work.

## Reference grid A/B

The old reference grid alone contains 180,000 triangles submitted as a dense wireframe; the new derivative shader draws the same unit square/diagonal pattern on a two-triangle ground plane. Slight rasterization/anti-aliasing and distance fading changes are intentional, to avoid undersampled distant lines, without removing the reference-grid or visibility-toggle feature. There is a legacy fallback without derivatives. Separate benchmark uses the application's antialias=true / preserveDrawingBuffer=true / stencil=true engine settings, 800×600, 5 warmup + 30 measured frames; its FPS must not be compared directly to the antialias-off voxel table.

| Grid | Geometry triangles | Actual scene draw calls (ground + grid) | Frame ms | Observed software-GPU FPS |
| --- | --- | --- | --- | --- |
| legacy | 180,000 | 2 | 277.73 | 3.6 |
| shader | 2 | 2 | 19.18 | 52.14 |

## Tests / compatibility / deployment

- `npm run validate` passes: strict TypeScript, generated-output freshness, **32 Node tests**, plus browser integration across all seven entry pages.
- 922 bundled schematics decode → encode → decode with identical IDs, chunk keys and sizes. Existing writer output-origin semantics remain zero; no file format or axis conversion was changed.
- Geometry tests expand greedy rectangles back into unit faces and compare with brute-force visibility, including negative coordinates, mixed IDs, chunk seams, cavities, winding and 32-bit index promotion. Source arrays remain unchanged.
- Browser tests cover real file import/export, Placer ray picking/metadata, repeated rebuild/cancellation/material lifetime, Asset clone/pivot/translation/rotation, Chunk selection, and Terrain **single-cell** raise/undo/redo. Converter/Splitter browser scenarios are boot checks, not exhaustive format/operation tests.
- Real transferable worker output matches fallback buffers; unavailable/blocked worker works; WebGL1 shader compilation and normal WebGL2 rendering pass. No COOP/COEP, SharedArrayBuffer, backend or WASM asset is required.
- The browser exposes WebGPU API here but returns **no adapter**. A meaningful WebGPU A/B cannot be run on this host; WebGL remains the default. No WASM interoperability tests apply because none was introduced.
- All runtime HTML scripts/styles resolve locally and relatively, with no CDN dependency. The same committed generated JS is used in development and the production-style static subpath test. No separate development-only runtime configuration exists.
- **Actual deployed branch changes are not verified/live.** GitHub Pages API reports a successful existing build of baseline commit f05314a from `main` root. The active Arena branch has not been merged/deployed, and the live github.io host is outside this sandbox's network allowlist. See [deployment instructions](deployment.md) before claiming a successful new deployment.

## Remaining work / explicit limits

1. No whole-suite TypeScript conversion. Terrain heightfield/smooth mesh and brush, converter/splitter previews, palette logic, project persistence and codecs remain their original JS. Migrated modules are complete, with no placeholder or dual incomplete path.
2. No universal “5M-map support” claim: only these dense fixtures were tested at 5M. Cavernous/fragmented/multi-material worlds can produce millions of faces and many chunk objects; sparse storage, output-size budgets and view-distance streaming deserve separate benchmarks.
3. Asset templates still merge chunk output into one mesh and retain object-per-block data for compatibility; cloning/pivot baking can duplicate geometry. No thin instancing or asset worker parser was shipped. The Placer A/B is not an Asset Placer end-to-end speedup claim.
4. Large schematic parsing, conversion, terrain generation and bulk transforms remain synchronous. Measure those with representative user files before selecting Rust/WASM or C++/WASM. Existing Avro/RLE parser validation/hardening is separate work.
5. Frustum culling now has useful Placer chunk bounds; no occlusion culling, LOD, spatial index or GPU-driven compute meshing was introduced. Transforms keep the original coordinate system; greedy T-junctions can require further testing on mobile GPUs/huge world coordinates.
6. Broader undo/redo brush coverage is needed: exploratory tests of existing multi-cell terrain edits showed resampling drift after redo at sub-block grid spacing; terrain code was not changed to hide this. The regression test here deliberately specifies a single-cell operation and does not certify all terrain history cases.
7. No real-hardware FPS, Firefox/Safari/mobile, exhaustive interactions or post-merge live Pages verification. CI configuration is included, but a hosted CI run is not claimed before push.

## Reproduce

```bash
npm ci
npm run validate
npm run bench:cpu -- legacy
npm run bench:cpu -- greedy
npm run bench:browser -- legacy
npm run bench:browser -- greedy
npm run bench:application
node benchmarks/grid.mjs
node tools/report-benchmarks.mjs
```

Allow several minutes for the legacy million-voxel software-rendered run. CPU 5M legacy intentionally records a failure. No benchmark is an automated wall-clock threshold; deterministic geometry/correctness tests protect those invariants without flaky hardware-dependent FPS assertions.
