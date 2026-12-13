# Phase 2 — Voxel editing and asset rendering

## Baseline and repository reconciliation

- Inspected branch, HEAD, working tree, remote history and PR metadata before edits. The session branch is fixed as `arena/4a838690-bloxd-map-editor`.
- GitHub PR #20 merged the prior foundation **and initial Phase 2 implementations** into main at `75aca1818c0b4369391b78025109d76955b97e6c` (head `b03bc950f9ae6da0496a217bf09196d8276b8f40`). The earlier audit baseline is `f05314a`; it is not the merged optimization baseline.
- The restored local checkout still pointed at f05314a and presented all merged files as uncommitted. A temporary index proved its complete tree hash, `5bf1843c1d7caef259fabf50b3b62195b0122f0b`, **exactly matched merged main**. This was a restored checkout/ref discrepancy, not additional unpublished feature work. No data were discarded or overwritten.
- Preserved that snapshot in commit `46e3bae`, fetched full history and merged main into the same session branch. The resulting tree remained identical to main. New changes are incremental against that merge, not a recreation of Phase 1.
- Existing type/build/unit/browser validation ran successfully before new changes. The inherited benchmark initially recorded a nonfatal stray `EOF` error after defining its functions. The harness now removes that stray token and rejects page errors; the failed attempt is retained as `advanced-editing-harness-error.json`. The initial `advanced-editing-baseline.json` is not used for timing comparisons below.

## Implementations and ownership

### Schem Placer

The merged baseline already has per-root chunk records, per-entry revisions, dirty-key coalescing, priority over background chunks, one transferred worker halo at a time, cancellation/fallback, localized cut updates, and zero-origin normalization retaining original arrays. This change **keeps those systems** and verifies them rather than replacing them.

New: `setVoxel` notifies a neighboring chunk only if occupancy changes at that face **and** an actual non-air voxel on the other side gains/loses a visible face. An opaque-ID recolor changes only its own chunk. A face/edge/corner edit affects at most 2/3/4 chunks, not diagonal neighbors. Cut extraction uses the same visibility rule. Absent/air neighbors need no work. This depends on existing semantics: every nonzero ID is an opaque cube.

Tests hold a worker snapshot, edit it repeatedly, deliver the obsolete snapshot, and assert it is not uploaded. One replacement is coalesced; old disposed roots cannot receive geometry. Production browser tests compare every position, normal and index against fresh full-chunk meshing after placement/removal/recolor, bursts, cancellation and cuts. When normalization shifts the origin, the existing safe full rebuild remains necessary; no claim of localized reindexing is made.

### Asset Placer

The merged baseline already centers each library template once and lets ordinary clones share that centered geometry. A raw uncentered source remains for existing exports, foundations and placement ghosts. Babylon retains geometry until its last mesh owner is disposed.

New: track geometry identity/revision using Babylon's geometry-update notification, preserving any previous callback. An edited source retires the old hidden centered mesh and creates a new immutable centered snapshot for future placements. Existing placements keep their own snapshot. Source disposal releases the current hidden centered owner; live clones retain their buffers. Tests cover retirement and last-owner release.

Profiling of fragmented cloning identified Babylon `Mesh.clone` position expansion, bounding rescans and garbage collection even when GPU geometry was shared. New generated **static voxel** instances use ordinary `Mesh` + public `geometry.applyToMesh`, which shares cached bounds as well as buffers. Position, rotation/quaternion, scale and pivot matrices are independent. The fast path is restricted to application-generated static templates without skeletons, morph targets, animations, children or a parent. Custom sources retain Babylon's full clone path. Regression tests compare fast-path world matrices/bounds/pivots with full cloning and fail if creating another static instance reads back all vertex positions.

Hardware instancing was not introduced: ordinary Mesh contracts are used for independent pivots, editable geometry, per-mesh picking/highlights, ghost baking and foundations. Shared geometry plus cached bounds removes the measured clone bottleneck without replacing those contracts. Draw calls still scale with visible instances.

### Selection cache

Keep a single reusable edge entry, not an unbounded asset cache. Repeated deselect/reselect disables/enables it without rebuilding. Switching instances releases the old renderer. New: geometry replacement and in-place Babylon updates invalidate it; an active highlight refreshes before rendering, and deleting the mesh releases cache observers/resources. Deselected stale edges rebuild only on next selection. Transform/pivot changes do not invalidate local-space edge geometry. Invalidating a large mesh still incurs a cold extraction cost.

## Measurement protocol

Both complete runs use the **same current harness**. Before serves the four production JS artifacts from merged main via test-only route overrides; after serves the current files. No checkout or source rewriting is required. All seven fixtures run through both actual placers (14 cases/run), with no page errors. Procedural seed is `0x51c0ffee`; hashes/counts match between runs. Repetitions within a case are not independent cold process trials.

- Browser: 131.0.6778.0; linux x64; Intel(R) Xeon(R) Processor @ 2.60GHz, 2 logical CPUs.
- Renderer: ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver). **Software SwiftShader, not real GPU hardware.** WebGL 2, 384×256 application render target, existing application AA settings.
- Before source fingerprint: `2120cc93987a5feccd688e3d019db3d717d4225330e1a4569658344431600254`.
- After source fingerprint: `dffe166a834c157dbe09b7539d357549fa161ef2bc4220883479695d9b33ac51`.
- Worker compute is the worker-reported geometry CPU sum; it excludes upload. Job counts include extraction meshes where stated. Submitted jobs may exceed applied jobs if a stale in-flight result is rejected.
- `geometryReadyMs`: mutation until the queue drains, with 10 ms polling granularity. `visualSubmitMs`: mutation until an explicit next-frame scene render returns. This is **CPU-observable visual submission, not GPU completion or physical display latency**. `totalMs` includes asynchronous scheduling. `actionCpuMs` captures synchronous work before yielding, suitable for clone/selection CPU comparisons.
- Selection: one cold call, two warm calls, three forced-no-reuse controls and three alternating-instance calls. Counts grow 1→12→24→48, then return to 12 for interactions. All geometry-buffer counts below include scene grids/templates and exclude edge buffers, which are reported separately.
- Single sequential before/after matrices are noisy. Do not infer general FPS or initial-load speedups from these samples. Raw JSON includes camera frames, long tasks, heartbeat gaps, upload times/bytes, per-job output and disposal cycles.

### Workloads

| Workload | Stored voxels | Loaded Schem chunks | Fixture hash |
| --- | --- | --- | --- |
| adjacent-materials | 65536 | 2 | 875334da |
| random-fragments | 8791 | 4 | 2cef57 |
| isolated-world | 768 | 64 | e2a90c65 |
| terrain-caves | 52348 | 6 | 51f587ed |
| rooms | 21648 | 9 | 2ddfa79f |
| partial-world | 33183 | 4 | f16161ce |
| house001 | 17853 | 9 | bundled binary |

## Schem results

### Structural change versus the original reported problem

Historical original counts are from the preserved pre-optimization artifact, not a new run of merged main. They demonstrate improvements **already merged**, and are not attributed anew to this PR. Historical files also recorded the harmless harness EOF error, so new timing comparisons use only the clean matched runs.

| Workload | Interior jobs: original → merged → final | UI cut jobs: original → merged → final |
| --- | --- | --- |
| adjacent-materials | 2 → 1 → 1 | 3 → 3 → 3 |
| random-fragments | 4 → 1 → 1 | 5 → 3 → 2 |
| isolated-world | 64 → 1 → 1 | 65 → 2 → 2 |
| terrain-caves | 6 → 1 → 1 | 7 → 3 → 3 |
| rooms | 9 → 1 → 1 | 10 → 3 → 2 |
| partial-world | 4 → 1 → 1 | 5 → 2 → 2 |
| house001 | 9 → 1 → 1 | 10 → 3 → 2 |

The 64-chunk interior case is 64→1 (98.4% fewer); its cut is 65→2 (96.9% fewer, including the new piece). **Those reductions predate this follow-up.** The new boundary-visibility refinement removes additional needless work on fragmented scenes and opaque-ID changes.

### Current incremental boundary burst (mean of three; merged → final)

Eight successive non-air material changes at (31,1,1). The inherited queue already coalesces them; the new notification rule avoids rebuilding an unchanged occupied neighboring chunk. A no-op edit submits zero jobs.

| Workload | Jobs/burst | Worker geometry CPU ms | Queue-ready ms | Visual-submit ms |
| --- | --- | --- | --- | --- |
| adjacent-materials | 2.0 → 1.0 | 1.5 → 0.7 | 10.2 → 10.7 | 226.0 → 106.6 |
| random-fragments | 2.0 → 1.0 | 11.5 → 6.6 | 62.3 → 44.0 | 254.1 → 228.2 |
| isolated-world | 1.0 → 1.0 | 0.6 → 0.6 | 10.3 → 10.3 | 111.2 → 103.9 |
| terrain-caves | 2.0 → 1.0 | 3.9 → 2.1 | 15.5 → 10.6 | 175.2 → 134.6 |
| rooms | 2.0 → 1.0 | 1.5 → 0.8 | 10.3 → 10.2 | 108.4 → 114.9 |
| partial-world | 1.0 → 1.0 | 1.9 → 1.9 | 11.4 → 10.4 | 189.6 → 133.4 |
| house001 | 2.0 → 1.0 | 3.0 → 1.8 | 14.3 → 10.2 | 123.3 → 151.2 |

### Interior placement (merged → final)

Interior scope remains one chunk; this refinement is not expected to accelerate it. Visual-submit fluctuations illustrate the software renderer/scheduling limit.

| Workload | Worker compute ms | Queue-ready ms | Visual-submit ms |
| --- | --- | --- | --- |
| adjacent-materials | 0.7 → 0.7 | 10.2 → 10.3 | 70.7 → 87.3 |
| random-fragments | 8.7 → 6.7 | 50.8 → 42.4 | 246.2 → 230.4 |
| isolated-world | 0.5 → 0.6 | 10.3 → 10.3 | 108.3 → 104.6 |
| terrain-caves | 1.8 → 2.3 | 13.5 → 10.3 | 170.3 → 178.1 |
| rooms | 0.7 → 0.8 | 10.2 → 10.3 | 106.0 → 113.8 |
| partial-world | 2.5 → 3.3 | 14.7 → 14.1 | 125.7 → 125.1 |
| house001 | 2.0 → 2.0 | 10.3 → 10.8 | 116.7 → 107.1 |

## Asset results

### Synchronous CPU: first placement and 11 additional instances (merged → final)

First placement includes source meshing/centering; subsequent instances reuse immutable buffers and bounds. These are aggregate CPU times for 11 clones, not per-clone times. Timings include manager notifications but exclude later GPU completion.

| Workload | First creation CPU ms | 11 clones CPU ms | Clone CPU reduction |
| --- | --- | --- | --- |
| adjacent-materials | 47.9 → 59.0 | 17.9 → 1.9 | 89.4% |
| random-fragments | 470.1 → 414.5 | 724.3 → 2.7 | 99.6% |
| isolated-world | 240.8 → 248.1 | 84.3 → 4.4 | 94.8% |
| terrain-caves | 356.3 → 229.6 | 299.8 → 8.4 | 97.2% |
| rooms | 143.2 → 126.3 | 46.0 → 2.5 | 94.6% |
| partial-world | 182.7 → 196.9 | 185.3 → 11.3 | 93.9% |
| house001 | 172.9 → 168.8 | 155.3 → 2.6 | 98.3% |

### Geometry allocations and logical GPU payload at 12 instances

The major buffer-sharing reduction was already merged. This follow-up does not claim an additional GPU allocation reduction: before/after counts and payloads match exactly. Historical original → final reductions below are retained to answer the original ~92 MB finding. MB is decimal, not MiB. Counts cover base scene geometry, not selection edges.

| Workload | Scene geometries original → merged → final | Unique GPU buffers merged → final | Logical MB original → merged → final |
| --- | --- | --- | --- |
| adjacent-materials | 15 → 4 → 4 | 16 → 16 | 0.071 → 0.011 → 0.011 |
| random-fragments | 15 → 4 → 4 | 16 → 16 | 92.223 → 14.188 → 14.188 |
| isolated-world | 15 → 4 → 4 | 16 → 16 | 9.585 → 1.475 → 1.475 |
| terrain-caves | 15 → 4 → 4 | 16 → 16 | 34.347 → 5.284 → 5.284 |
| rooms | 15 → 4 → 4 | 16 → 16 | 3.461 → 0.533 → 0.533 |
| partial-world | 15 → 4 → 4 | 16 → 16 | 23.244 → 3.576 → 3.576 |
| house001 | 15 → 4 → 4 | 16 → 16 | 13.757 → 2.117 → 2.117 |

For random fragments, historical 92.223 MB→14.188 MB is ~84.6% less logical payload. Each template has two retained geometries (raw and centered), not one per instance. Each geometry has position/normal/color/index buffers; two grid geometries bring the scene to four geometries/16 buffers. Mesh/transform objects still grow with instance count.

### Increasing instance counts, final implementation

Logical payload at 1/12/24/48 instances is constant for each fixture, not constant process memory. CPU columns measure **additional** instances 1→12, 12→24 and 24→48.

| Workload | Buffers at 1/12/24/48 | Logical MB at 1/12/24/48 | CPU ms for +11 / +12 / +24 |
| --- | --- | --- | --- |
| adjacent-materials | 16/16/16/16 | 0.011/0.011/0.011/0.011 | 1.9 / 2.0 / 2.5 |
| random-fragments | 16/16/16/16 | 14.188/14.188/14.188/14.188 | 2.7 / 1.6 / 2.8 |
| isolated-world | 16/16/16/16 | 1.475/1.475/1.475/1.475 | 4.4 / 4.4 / 2.6 |
| terrain-caves | 16/16/16/16 | 5.284/5.284/5.284/5.284 | 8.4 / 1.4 / 2.6 |
| rooms | 16/16/16/16 | 0.533/0.533/0.533/0.533 | 2.5 / 1.4 / 2.2 |
| partial-world | 16/16/16/16 | 3.576/3.576/3.576/3.576 | 11.3 / 2.0 / 4.1 |
| house001 | 16/16/16/16 | 2.117/2.117/2.117/2.117 | 2.6 / 2.4 / 2.9 |

### Selection CPU (ms)

A cache already existed on main, so warm merged→final numbers should be similar. The forced-no-reuse control uses the **same final mesh** with its edges released before each selection. It directly demonstrates the benefit of reuse without pretending the merged baseline had no cache. Cold/alternating/invalidated selections remain expensive.

| Workload | Cold merged → final | Warm merged → final (2 mean) | Final forced-no-reuse (3 mean) | Retained edge logical MB |
| --- | --- | --- | --- | --- |
| adjacent-materials | 48.6 → 47.3 | 0.3 → 0.3 | 0.8 | 0.004 |
| random-fragments | 551.7 → 740.6 | 0.3 → 0.4 | 614.5 | 8.882 |
| isolated-world | 156.5 → 98.4 | 0.4 → 0.4 | 65.4 | 1.032 |
| terrain-caves | 238.9 → 234.8 | 0.4 → 0.2 | 237.0 | 4.051 |
| rooms | 138.5 → 110.2 | 0.3 → 0.4 | 25.3 | 0.553 |
| partial-world | 206.7 → 229.3 | 0.4 → 0.4 | 135.6 | 2.737 |
| house001 | 158.6 → 237.4 | 0.3 → 0.3 | 152.7 | 1.786 |

## Memory accounting

No actual VRAM, total worker heap, GPU duration, process RSS or allocator fragmentation is measured. No zero placeholder is reported as measured memory. CPU arrays and GPU buffers can represent the same data in different address spaces and must not be added as a process-memory total.

- `voxelBytes`: unique authoritative Int32 array buffers, excluding JS Map overhead.
- `cpuGeometryArrayBufferBytes`: deduplicated retained typed-array buffers exposed by scene geometries; not all Babylon CPU caches/objects. JS number arrays are counted separately as elements, never assumed to occupy eight bytes each.
- `gpuLogicalBufferCapacityBytes`: deduplicated Babylon buffer capacities; logical allocation estimates, **not physical VRAM**. Driver copies/alignment/MSAA/depth/textures/render targets are excluded.
- `templateCachedPayloadBytes`: deduplicated hidden-template geometry payload, a subset of the base geometry total, not extra bytes to add again.
- `highlightLogicalBufferBytes` / `highlightJSNumbers`: separate retained edge-buffer capacities / JS elements; exactly one cached entry. Edge buffers are not in scene.geometries.
- Asset schematic block objects are counted as objects, not assigned guessed byte sizes. Heap snapshots from `performance.memory` are rough browser estimates with GC noise.
- One in-flight worker halo is 34³×4 = 157,216 bytes. Geometry output high-water marks are measured payloads. Worker rectangle-record growth, mask, temporary colorization and transfer overlap are not heap-profiled; `workerWorkspaceBytes:null` explicitly means unknown. Cancellation actually terminates the busy worker.
- Full rebuild/add-remove cycles in JSON track steady resource counts; hidden template geometry is intentionally retained until source disposal. Tests explicitly verify last-owner release.

Final stable pre-edit Schem CPU/base-buffer values:

| Workload | Voxel MB | CPU typed geometry MB | CPU geometry JS numbers | Logical GPU MB |
| --- | --- | --- | --- | --- |
| adjacent-materials | 0.262 | 0.006 | 35562 | 0.091 |
| random-fragments | 0.524 | 7.864 | 35562 | 7.180 |
| isolated-world | 8.389 | 0.793 | 35562 | 0.823 |
| terrain-caves | 0.786 | 2.840 | 35562 | 2.728 |
| rooms | 1.180 | 0.286 | 35562 | 0.352 |
| partial-world | 0.524 | 1.922 | 35562 | 1.873 |
| house001 | 1.180 | 1.138 | 35562 | 1.144 |

Final Asset values at 12 instances (before highlights):

| Workload | CPU typed geometry MB | CPU geometry JS numbers | Template logical MB (subset) | Block objects |
| --- | --- | --- | --- | --- |
| adjacent-materials | 0.011 | 280 | 0.011 | 65536 |
| random-fragments | 15.252 | 266104 | 14.188 | 8791 |
| isolated-world | 1.530 | 27724 | 1.475 | 768 |
| terrain-caves | 5.680 | 99154 | 5.284 | 52348 |
| rooms | 0.552 | 10060 | 0.532 | 21648 |
| partial-world | 3.710 | 67126 | 3.576 | 33183 |
| house001 | 2.196 | 39760 | 2.116 | 17853 |

## Correctness and regression validation

`npm ci`, `npm run validate`, `npm audit --omit=dev` and `git diff --check` passed after production changes. Validation comprises **41 Node tests**, including the 922-file schematic codec corpus, generated build freshness/type checks, and seven static application entry pages under /Bloxd_Map_Editor/.

New focused coverage:

- Interior, face, edge, corner placement/removal/recolor with real Babylon geometry and both controlled worker/fallback execution; positions/normals/indices equal full meshing. Negative-boundary exact invalidation and unchanged-chunk oracle.
- Deterministic stale-result delivery before a coalesced replacement, 20 rapid edits, 64-chunk interior scope, cancellation/rebuild, unload/reload, metadata preservation and no ghost buffers.
- Cut/copy extraction, block conservation, zero-origin Map/array identity, shifted normalization/world offsets. Actual UI extracts and origin-shifting cuts in Chromium with real workers **and blocked-worker fallback**.
- Twelve shared assets, independent rotations/scales/pivots, legacy/full-clone transform and bounds parity, instance-specific ray picking/deletion, source retirement, source disposal before live clones, final geometry release.
- One-entry highlight reuse/eviction, deselect visibility, in-place and identity invalidation, active before-render refresh and disposal-observer cleanup; real browser selection/render/picking/disposal as well as NullEngine assertions.
- There is no general Schem voxel-edit undo/redo stack to test. Inverse edits restore geometry; existing union/split is a separate workflow, not an undo system. Terrain's existing undo/redo implementation is unchanged.

Both clean benchmark matrices completed **14/14** cases without page errors. Tests do not claim exhaustive certification of every importer or every manual UI workflow. WebGL1 grid fallback and worker-error fallback remain covered by the preexisting browser suite. No tools/entry pages/formats were replaced, and no new runtime dependency/backend/language was added.

## Reproduction

```bash
npm ci
npm run validate
# All production overrides come from an existing commit; working files are untouched.
BENCH_LABEL=editing-before BENCH_REV=75aca1818c0b4369391b78025109d76955b97e6c node benchmarks/application.mjs --advanced
BENCH_LABEL=editing-after node benchmarks/application.mjs --advanced
node tools/report-editing.mjs
```

Use different BENCH_LABELs to preserve previous samples. ADVANCED_SCENARIOS, ADVANCED_TOOLS and ADVANCED_SCALE remain supported. BROWSER_ENGINE, BROWSER_PATH and GPU_MODE can target an installed compatible native Chromium/Firefox, but no such runs are claimed here. Dates in JSON are sandbox execution timestamps.

## Limitations and deployment

- No real-hardware, Firefox or WebGPU-adapter results are available. SwiftShader camera timings are not hardware FPS promises. More instance counts, independent trials and hardware GPU captures remain useful follow-ups.
- Single-entry eviction is deliberate. Alternating large assets still rebuild edges; adding a multi-asset cache would retain multiple MB per entry. No evidence justifies unbounded caching.
- Geometry updates must go through Babylon setters/update APIs so buffers upload and revisions advance. Mutating raw typed arrays without an upload/notification, or replacing the revision callback later, is outside this contract. The revision hook is compatible with the pinned local Babylon version; engine upgrades should rerun these tests.
- Shared geometry is immutable by contract. To edit one instance's shape, call makeGeometryUnique before updating it. Source changes affect future placements, not previously placed snapshots.
- Origin-shifting cuts still scan/reindex data and rebuild all chunks; zero-origin normalization still scans bounds, but does not copy voxel storage. The raw update adapter requires callers to maintain counts/bounds and supply complete dirty keys; setVoxel handles visibility invalidation.
- First template meshing and cold edge extraction remain CPU work; GPU rasterization/draw-call costs remain. No Rust/C++/WASM/WebGPU migration is justified by the removed bound/clone work.
- Static hosting, local assets and worker URLs remain unchanged. The new branch changes have **not** been live-deployment verified; local subpath tests are not proof of a new Pages publication.

## Modified files

- Production: asset_placer-core.js; schem_placer.js; src/voxel/chunks.ts; generated/voxel.js.
- Benchmarks: benchmarks/advanced-page.js; benchmarks/advanced-runner.mjs; benchmarks/profile-tools.js; new advanced-editing-{baseline,before,after,harness-error}.json artifacts; updated integration.json.
- Tests: tests/placer-optimization.test.cjs; tests/optimization-browser.mjs; tests/browser.mjs; tests/voxel.test.cjs.
- Reporting/docs: tools/report-editing.mjs; docs/phase2-editing-results.md; README.md.
