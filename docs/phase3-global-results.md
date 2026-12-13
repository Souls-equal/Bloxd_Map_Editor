# Phase 3 — Global profiling, stress testing and targeted fixes

## Baseline and execution stages

Baseline **`f79f22383ebd90142f429b0617331f9f18bd35f0`**, the merge commit of PR #21, is present in main and is an ancestor of this work. At entry HEAD was 4797828 with a clean tree; verification showed #21 was actually still open. After explicit user approval it was merged, then the existing fixed session branch was fast-forwarded to merged main. No changes were discarded and no Phase 1/2 optimizations were recreated.

Before production edits, `npm ci`, the complete existing 41-test/type/generated/browser validation, and all 14 cases of the existing advanced placer benchmark passed. Global profiling then covered seven startup pages; dense/sparse/fragmented/mixed/real-file loads in four tools; Terrain generation/brushes/rebuilds; two Asset complexity classes through 1,000 instances; and whole-hub switching/recreation. The [baseline diagnosis](phase3-bottlenecks.md) was written **before** implementing the selected fixes.

The first exploratory runs hit software-renderer time budgets; partial checkpoints are preserved. An initial picking probe used stale world matrices, and nominal Terrain 64/128 resolutions were clamped by existing code to 256. These are documented harness errors/constraints, **not production improvements**. Final comparisons below use:

- `global-matched-before.json`: historical production files from baseline served by test-only routes, with the final same profiling helpers. The run resumed after a command was interrupted; resume requires identical source/protocol hashes and preserves completed cases.
- `global-after.json`: final production files and identical profiling helper hashes.
- Each matrix has **42 successful cases and one explicit safety skip** (million-voxel Splitter baseline). That is 7 startup + 31 load/workflow + 1 Terrain session + 2 Asset scaling sessions + 1 hub lifecycle session. A scaling/session case contains many operations/counts; it is not just one frame.
- `advanced-global-phase3-entry.json` and `advanced-global-phase3-final.json`: the existing six seeded workloads plus house001 through both placers, before/after. These preserve their separate Phase 2 procedure and are not mixed numerically with the new global sampler.

Matched source fingerprints: before `1d212a38254d11effb965622145b971c8db420ef26ef1d9dd4ba9e70403ece80`; after `b3e98878606d32d61ac5f9b170cf952a24a7b6e37ceb1fc05105f77daee22653`. Per-file hashes are in each JSON. Test hooks instrument constructors/build slices and expose private UI functions **only in served benchmark copies**, never in production HTML. BENCH_REV does not reset or edit the working tree.

## Environment and methodology

- Browser: **131.0.6778.0**; linux; Intel(R) Xeon(R) Processor @ 2.60GHz, 2 logical CPUs.
- Renderer: ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver); WebGL 2. **SwiftShader software rendering, not real hardware acceleration.** No GPU device is exposed at /dev/dri; no native GPU or Firefox run is claimed.
- Application engine settings are retained, with controlled 384×256 workload render targets and a 1000×750 DOM viewport. Startup initially uses the real page canvas dimensions. Cold isolated browser contexts use local static files under /Bloxd_Map_Editor/, with service workers blocked for reproducibility. This does not measure internet download, production compression/CDN/cache behavior or live Pages performance.
- Startup proxy is navigation until tool globals/controls exist; it is **not standardized TTI**. Navigation, script resource sizes/durations, engine constructor timestamps/durations, initial memory and idle-render counts are recorded separately. Constructor time is not the entire first-pixel pipeline. Asset startup awaits library metadata readiness; library entries remain metadata-only until placed.
- Inputs: house001's actual .bloxdschem; shared deterministic dense 10k/100k/1M fixtures; seeded random fragments, rooms, partial and isolated worlds. The unchanged advanced matrix adds adjacent multi-material and terrain-caves workloads. Converter receives valid generated MCEdit NBT with the same shape (occupied input cells mapped to Minecraft stone), not an unsupported .bloxdschem input. File preparation is excluded from import timing; standalone parser/conversion CPU/wall samples are separate.
- `geometryReadyMs` / load time is import through queue drain, polled every 10 ms. `visualSubmitMs` includes an explicit next-frame scene render; **neither measures GPU completion nor physical display latency**. Build slice CPU includes upload/bounds CPU within that function. Submitted bytes are vertex/index payload estimates (Splitter's typed buffers are exact payload byte lengths), not measured GPU bus traffic.
- Moving/rotating/zooming the camera records raw cadence samples, median, p90/p95/p99/max, >50/>100 ms counts, mean scene submission time, draws and active indices. Workload sequences have 11 intervals (7 in short overview); their p99 is effectively the sample maximum, not a statistically reliable tail estimate. These are reproducible diagnostics, not universal FPS guarantees or confidence intervals.

## Startup and initial loading

Local script sizes include benchmark-instrumentation overhead. Most tool JS payload is the existing shared engine; the hub already lazily mounts tools.

| Page | Controls-ready proxy ms (before → after) | Engine constructor ms | Loaded JS MB (before → after) | Library entries / initial logical GPU MB |
| --- | --- | --- | --- | --- |
| index | 139.6 → 138.6 | no renderer | 0.067 → 0.067 | — / — |
| schem | 703.0 → 661.5 | 32.8 | 7.096 → 7.096 | — / 0.085 |
| asset | 694.6 → 694.4 | 31.2 | 7.215 → 7.215 | 922 / 0.000 |
| terrain | 980.7 → 865.1 | 32.2 | 7.237 → 7.237 | — / 0.009 |
| splitter | 605.7 → 520.1 | 30.4 | 6.971 → 6.972 | — / 0.000 |
| converter | 613.8 → 611.0 | 38.0 | 7.017 → 7.017 | — / 0.000 |
| chunk | 699.8 → 571.8 | 68.0 | 7.022 → 7.022 | — / 0.000 |

A separate Asset startup probe records navigation-to-library-metadata-ready at **713.0 → 706.6 ms** (global-library-before/after.json); this includes page initialization, not just network transfer. Listing metadata does not decode every schematic.

No startup architecture was changed. Variation here is noise/local scheduling, not a claimed speedup. Uncompressed repository engine file size is 6,794,120 bytes. The other tool modules are already separate; splitting/replacing the engine is not justified by a ~30–80 ms constructor alone. Terrain starts in its existing 2D view (its hidden 3D view intentionally defers geometry); Splitter already idles dirty-only. No silent reduction of quality or draw distance was shipped.

## Large schematic performance — all four import/preview paths

Times are wall ms; each standalone parse sample is separate from the actual import and may warm code. Parser time must not be subtracted as if it were an exact component of the later sample. CPU data processing/generation stage samples and worker input/output/timing remain in JSON.

| Tool/workload | Voxels | Parse/conversion ms before → after | Load/queue-ready ms before → after | Visual-submit ms before → after |
| --- | --- | --- | --- | --- |
| schem/house001 | 17853 | 53.8 → 40.5 | 288.7 → 255.1 | 382.1 → 343.5 |
| schem/solid10k | 10000 | 8.3 → 8.2 | 65.5 → 126.3 | 141.1 → 140.6 |
| schem/solid100k | 100000 | 44.5 → 45.5 | 194.4 → 179.5 | 304.3 → 287.5 |
| schem/random-fragments | 8791 | 28.7 → 30.2 | 556.9 → 451.7 | 601.7 → 678.3 |
| schem/isolated-world | 768 | 88.0 → 77.4 | 348.4 → 307.8 | 403.3 → 368.6 |
| schem/rooms | 21648 | 40.6 → 29.2 | 348.1 → 206.6 | 483.4 → 299.7 |
| schem/partial-world | 33183 | 33.0 → 33.0 | 230.9 → 197.3 | 329.3 → 314.1 |
| schem/solid1m | 1000000 | 150.4 → 147.9 | 437.3 → 469.6 | 480.2 → 511.6 |
| chunk/house001 | 17853 | 4.1 → 15.2 | 609.2 → 413.6 | 620.9 → 432.5 |
| chunk/solid10k | 10000 | 7.3 → 7.4 | 206.1 → 198.9 | 268.8 → 274.0 |
| chunk/solid100k | 100000 | 19.0 → 16.2 | 534.6 → 555.9 | 547.2 → 565.4 |
| chunk/random-fragments | 8791 | 17.8 → 6.5 | 587.2 → 402.9 | 602.0 → 422.8 |
| chunk/isolated-world | 768 | 47.1 → 50.2 | 428.8 → 474.1 | 581.2 → 487.2 |
| chunk/rooms | 21648 | 15.1 → 8.8 | 693.1 → 646.8 | 702.1 → 653.4 |
| chunk/partial-world | 33183 | 18.0 → 15.6 | 429.8 → 482.5 | 447.8 → 566.7 |
| chunk/solid1m | 1000000 | 22.8 → 30.2 | 3280.9 → 3305.4 | 3356.0 → 3318.7 |
| converter/house001 | 17853 | 43.2 → 26.8 | 327.3 → 357.4 | 336.3 → 369.6 |
| converter/solid10k | 10000 | 24.7 → 15.9 | 146.0 → 170.7 | 160.2 → 174.3 |
| converter/solid100k | 100000 | 56.1 → 51.1 | 343.8 → 367.0 | 353.7 → 405.5 |
| converter/random-fragments | 8791 | 19.7 → 27.7 | 433.9 → 329.4 | 453.1 → 352.4 |
| converter/isolated-world | 768 | 110.8 → 98.6 | 369.3 → 367.2 | 384.1 → 391.3 |
| converter/rooms | 21648 | 43.7 → 38.5 | 434.9 → 407.1 | 465.2 → 444.2 |
| converter/partial-world | 33183 | 36.5 → 34.3 | 311.9 → 299.0 | 322.3 → 301.5 |
| converter/solid1m | 1000000 | 231.6 → 232.0 | 2066.8 → 1807.4 | 2081.1 → 1827.1 |
| splitter/house001 | 17853 | 38.9 → 35.2 | 4425.9 → 654.8 | 4655.9 → 768.5 |
| splitter/solid10k | 10000 | 16.7 → 15.2 | 641.0 → 194.1 | 718.1 → 203.4 |
| splitter/solid100k | 100000 | 33.5 → 49.0 | 19467.0 → 1178.0 | 19667.0 → 1267.0 |
| splitter/random-fragments | 8791 | 17.5 → 11.9 | 1509.0 → 431.2 | 1660.8 → 585.3 |
| splitter/isolated-world | 768 | 83.5 → 83.6 | 215.5 → 193.3 | 223.2 → 210.3 |
| splitter/rooms | 21648 | 28.3 → 42.2 | 7043.1 → 1228.6 | 7048.9 → 1573.3 |
| splitter/partial-world | 33183 | 33.2 → 48.2 | 6668.6 → 801.5 | 6846.9 → 1013.6 |

**Safety skip:** Splitter's original million-voxel staging would reserve approximately 1.2 GB before string-map and other allocations. It was not run in the paired matrix. This is not a successful 1M Splitter result; 100k is its paired dense stress case. Existing face/preview caps in the other tools remain unchanged. Schem/Chunk/Converter all completed 1M imports.

### Targeted Splitter improvements

The original preview emits separated 0.95-size full cubes for non-enclosed blocks. That appearance, per-unit ownership, cube order, normals, colors, picking, detection and export data remain unchanged; this is not a greedy-meshing migration.

1. A **budgeted visibility-scan phase** records only cubes already eligible under the old six-neighbor test. Staging arrays are allocated for those emitted cubes, rather than every stored voxel. Both scan/build phases cancel when a new preview replaces the old one.
2. Checkpoints still occur every 512 records, but an upload occurs only **when yielding a build time slice**, plus the final upload—not at every checkpoint with time still left. Progressive previews remain enabled.
3. Replacing the private preview releases its owned material as well as mesh/buffers. Converter uses the same ownership correction.

| Workload | Preview build CPU ms | VertexData applications | Cumulative submitted MB | Retained typed geometry MB |
| --- | --- | --- | --- | --- |
| house001 | 3480.5 → 383.8 | 35 → 7 | 314.365 → 45.952 | 19.710 → 16.559 |
| solid10k | 133.6 → 112.7 | 20 → 2 | 30.411 → 3.378 | 11.040 → 2.813 |
| solid100k | 14734.6 → 403.6 | 196 → 7 | 1223.474 → 40.874 | 110.400 → 13.743 |
| random-fragments | 871.8 → 260.9 | 18 → 6 | 96.188 → 30.619 | 9.705 → 9.705 |
| isolated-world | 38.3 → 26.8 | 2 → 1 | 1.413 → 0.848 | 0.848 → 0.848 |
| rooms | 5935.4 → 991.6 | 43 → 8 | 534.318 → 81.555 | 23.899 → 23.899 |
| partial-world | 5450.9 → 467.3 | 65 → 6 | 501.259 → 41.256 | 36.634 → 15.255 |

Dense 100k: load time 19471.1 → 1182.1 ms; 93.9% lower in these single runs. Typed geometry retention falls 87.6%. Final triangles and final logical GPU geometry are unchanged; the savings are allocation capacity, repeated upload/bounds work and lifecycle ownership. Sparse isolated worlds show little/no gain and may regress slightly from the additional scan phase; no universal speedup is claimed.

## Rendering distributions and scene complexity

After-run camera statistics. Full before/after raw distributions, including individual spikes, are in the paired JSON. No rendering algorithm was changed, so rasterization improvements are not claimed.

| Tool/workload | Median / p95 / max ms | Frames >50 / >100 ms | Observed FPS | Draw calls / active indices |
| --- | --- | --- | --- | --- |
| schem/house001 | 105.6 / 171.8 / 171.8 | 11/11 of 11 | 8.9 | 12–12 / 39114–39114 |
| schem/solid10k | 90.0 / 158.8 / 158.8 | 11/3 of 11 | 10.0 | 5–5 / 84–84 |
| schem/solid100k | 84.9 / 159.3 / 159.3 | 11/2 of 11 | 10.8 | 12–12 / 192–192 |
| schem/random-fragments | 182.2 / 438.1 / 438.1 | 11/10 of 11 | 4.7 | 8–8 / 266076–266076 |
| schem/isolated-world | 91.3 / 126.1 / 126.1 | 11/4 of 11 | 10.2 | 24–25 / 8688–9120 |
| schem/rooms | 98.3 / 147.3 / 147.3 | 11/3 of 11 | 9.4 | 13–13 / 10032–10032 |
| schem/partial-world | 122.1 / 202.4 / 202.4 | 11/11 of 11 | 7.5 | 8–8 / 67098–67098 |
| schem/solid1m | 100.3 / 128.6 / 128.6 | 11/6 of 11 | 9.6 | 40–40 / 396–396 |
| chunk/house001 | 181.3 / 314.9 / 314.9 | 11/11 of 11 | 5.3 | 3–3 / 186300–186300 |
| chunk/solid10k | 88.1 / 135.2 / 135.2 | 11/3 of 11 | 10.2 | 2–2 / 16824–16824 |
| chunk/solid100k | 121.1 / 263.9 / 263.9 | 11/11 of 11 | 7.2 | 2–2 / 78192–78192 |
| chunk/random-fragments | 242.3 / 423.1 / 423.1 | 11/11 of 11 | 3.8 | 2–2 / 279408–279408 |
| chunk/isolated-world | 92.6 / 169.0 / 169.0 | 11/1 of 11 | 10.2 | 3–3 / 33048–33048 |
| chunk/rooms | 218.0 / 561.4 / 561.4 | 11/11 of 11 | 4.0 | 2–2 / 270936–270936 |
| chunk/partial-world | 146.9 / 361.0 / 361.0 | 11/10 of 11 | 5.8 | 3–3 / 136008–136008 |
| chunk/solid1m | 243.6 / 620.0 / 620.0 | 11/11 of 11 | 3.6 | 2–2 / 361536–361536 |
| converter/house001 | 184.5 / 674.0 / 674.0 | 8/8 of 11 | 4.8 | 1–1 / 186012–186012 |
| converter/solid10k | 65.5 / 156.0 / 156.0 | 10/1 of 11 | 13.5 | 1–1 / 16800–16800 |
| converter/solid100k | 127.5 / 294.2 / 294.2 | 11/11 of 11 | 6.8 | 1–1 / 78000–78000 |
| converter/random-fragments | 225.3 / 671.2 / 671.2 | 10/10 of 11 | 4.0 | 1–1 / 279312–279312 |
| converter/isolated-world | 48.1 / 94.0 / 94.0 | 2/0 of 11 | 19.3 | 1–1 / 27648–27648 |
| converter/rooms | 247.8 / 644.2 / 644.2 | 11/11 of 11 | 3.5 | 1–1 / 270720–270720 |
| converter/partial-world | 142.7 / 398.4 / 398.4 | 10/10 of 11 | 6.3 | 1–1 / 135864–135864 |
| converter/solid1m | 291.4 / 594.8 / 594.8 | 11/11 of 11 | 3.3 | 1–1 / 360000–360000 |
| splitter/house001 | 298.7 / 561.5 / 561.5 | 10/10 of 11 | 3.2 | 1–1 / 539964–539964 |
| splitter/solid10k | 99.2 / 201.4 / 201.4 | 10/4 of 11 | 9.3 | 1–1 / 91728–91728 |
| splitter/solid100k | 281.5 / 522.8 / 522.8 | 11/11 of 11 | 3.3 | 1–1 / 448128–448128 |
| splitter/random-fragments | 213.7 / 403.3 / 403.3 | 10/10 of 11 | 4.7 | 1–1 / 316476–316476 |
| splitter/isolated-world | 41.9 / 78.1 / 78.1 | 2/0 of 11 | 22.0 | 1–1 / 27648–27648 |
| splitter/rooms | 406.1 / 766.4 / 766.4 | 10/10 of 11 | 2.5 | 1–1 / 779328–779328 |
| splitter/partial-world | 266.1 / 510.0 / 510.0 | 11/11 of 11 | 3.5 | 1–1 / 497448–497448 |

Both placers retain the Phase 1 analytic reference grid, shared meshing and existing culling. Chunk selection wireframes are still real lines. These data demonstrate that lower import cost does **not** automatically improve steady camera rasterization. SwiftShader turns GPU-style work into CPU raster/driver work; this does not prove a real hardware GPU bottleneck or justify a new graphics backend.

## Editing and Terrain session

Schem operations alternate six local placements/removals; Chunk operations deselect/reselect all three times; Splitter uses actual detect/split and unit selection. Converter imports/rebuilds but has no voxel-edit brush. Per-tool controls are not replaced by a synthetic common editing model.

| Tool/workload | Mean operation/queue wall ms before → after | Mean visual-submit ms before → after |
| --- | --- | --- |
| schem/house001 | 14.8 → 14.3 | 137.4 → 132.5 |
| schem/solid10k | 14.3 → 13.5 | 105.9 → 100.9 |
| schem/solid100k | 11.3 → 13.1 | 96.0 → 96.5 |
| schem/random-fragments | 64.5 → 60.5 | 239.9 → 268.0 |
| schem/isolated-world | 14.5 → 11.4 | 102.5 → 103.0 |
| schem/rooms | 11.7 → 12.4 | 115.8 → 109.6 |
| schem/partial-world | 13.2 → 13.7 | 149.4 → 137.7 |
| schem/solid1m | 11.1 → 11.8 | 109.3 → 106.1 |
| chunk/house001 | 22.5 → 29.7 | 354.7 → 243.7 |
| chunk/solid10k | 7.4 → 8.1 | 142.3 → 148.7 |
| chunk/solid100k | 16.5 → 14.5 | 198.3 → 225.6 |
| chunk/random-fragments | 30.6 → 36.1 | 443.5 → 564.7 |
| chunk/isolated-world | 8.3 → 8.4 | 169.2 → 163.6 |
| chunk/rooms | 34.3 → 30.7 | 392.7 → 421.4 |
| chunk/partial-world | 18.1 → 17.6 | 158.7 → 280.7 |
| chunk/solid1m | 49.1 → 46.2 | 489.5 → 446.6 |

Terrain uses the real public generator/Map3D, actual enforced **256×256** cells, a seeded flat generated map and eight region brushes; two subsequent full rebuilds check resource stability. The earlier nominal 64/128 exploratory cases were clamped by production code and are excluded as resolution scaling evidence. Config quality constraints and existing undo/detail systems were not changed.

| Metric | Before | After |
| --- | --- | --- |
| Grid processing wall ms | 565.1 | 624.9 |
| 3D rebuild queue-ready / visual-submit ms | 11405.6 / 12018.6 | 13114.4 / 13842.7 |
| Camera median / p95 / max ms | 984.3 / 1024.6 / 1024.6 | 989.9 / 1018.4 / 1018.4 |
| Mean local brush queue wall / visual-submit ms | 20.5 / 1085.3 | 19.4 / 1030.0 |
| Retained scene geometries/materials after rebuilds | 67/5, 67/5 | 67/5, 67/5 |

Terrain is unchanged; differences are run-to-run variation, not a performance claim. Cold shader/shadow work can dominate a rendered update even when the local region CPU edit is short. Existing Schem worker diagnostics remain enabled in the global load records; no new worker queues or communication formats were introduced.

## Asset instance scaling

Two classes: a two-voxel simple asset (fixture key solid10k is reduced to two voxels **only in this explicitly labelled asset test**) and the seeded 8,791-voxel random-fragment asset. Counts are 1, 12, 48, 100, 250, 500, 1,000. Creation times are **additional** instances since the preceding count. CPU time excludes deferred Explorer DOM/render work. Up to 48 assets are moved, rotated and scaled at each step, with transforms settled before five exact-ray picking calls.

Capacity uses a separately labelled **350-unit local camera far plane**; this is a test condition, not a shipped application draw-distance change. Simple overview also runs at 1,000; complex full overview is capped at 12 to avoid unbounded software raster time. Broad/default-view exploratory saturation at 500 (~12.34 s mean frame; 161–169 draws; 42–44M indices) is retained in global-supplement-before, but its stale-transform picking results are excluded. Do not compare those broad-view times with bounded-capacity times as an optimization.

### Simple two-voxel asset

| Count | Additional creation CPU ms before → after | 5 picks CPU ms before → after | Camera median / p95 / max ms after | Draws after | Logical GPU MB / geometries after |
| --- | --- | --- | --- | --- | --- |
| 1 | 18.6 → 20.5 | 1.6 → 1.3 | 131.6 / 188.4 / 188.4 | 3–3 | 0.003 / 4 |
| 12 | 2.2 → 1.5 | 0.8 → 0.7 | 130.5 / 250.8 / 250.8 | 4–5 | 0.004 / 5 |
| 48 | 2.5 → 2.3 | 3.7 → 5.7 | 130.7 / 249.4 / 249.4 | 6–8 | 0.004 / 5 |
| 100 | 2.8 → 3.9 | 5.9 → 2.3 | 133.2 / 285.2 / 285.2 | 9–11 | 0.004 / 5 |
| 250 | 16.5 → 9.4 | 4.0 → 3.6 | 130.6 / 264.6 / 264.6 | 9–11 | 0.004 / 5 |
| 500 | 17.7 → 21.4 | 14.2 → 20.2 | 132.3 / 258.7 / 258.7 | 9–11 | 0.004 / 5 |
| 1000 | 49.3 → 41.2 | 42.7 → 55.8 | 130.1 / 418.0 / 418.0 | 9–11 | 0.004 / 5 |

At 1,000 instances: cold/warm same-instance selection 0.2/0.1 ms CPU; removing all instances 26.9 ms CPU. Selection bounds are created after the first memory snapshot, accounting for a small one-time buffer/geometry increase at the next count; this is not per-instance geometry duplication.

### Complex random-fragment asset

| Count | Additional creation CPU ms before → after | 5 picks CPU ms before → after | Camera median / p95 / max ms after | Draws after | Logical GPU MB / geometries after |
| --- | --- | --- | --- | --- | --- |
| 1 | 362.3 → 349.3 | 123.0 → 96.3 | 208.5 / 369.2 / 369.2 | 3–3 | 14.188 / 4 |
| 12 | 1.5 → 1.5 | 53.0 → 19.5 | 367.8 / 643.9 / 643.9 | 5–5 | 14.189 / 5 |
| 48 | 2.8 → 2.9 | 43.3 → 35.8 | 601.6 / 1755.2 / 1755.2 | 8–8 | 14.189 / 5 |
| 100 | 4.7 → 4.2 | 36.8 → 52.7 | 1026.3 / 1821.5 / 1821.5 | 15–15 | 14.189 / 5 |
| 250 | 16.7 → 17.5 | 37.6 → 90.6 | 993.0 / 1979.0 / 1979.0 | 15–15 | 14.189 / 5 |
| 500 | 20.9 → 21.2 | 60.7 → 94.0 | 1130.1 / 2520.0 / 2520.0 | 15–15 | 14.189 / 5 |
| 1000 | 34.3 → 37.0 | 83.5 → 103.5 | 1341.6 / 3001.2 / 3001.2 | 15–15 | 14.189 / 5 |

At 1,000 instances: cold/warm same-instance selection 0.3/0.0 ms CPU; removing all instances 83.2 ms CPU. Selection bounds are created after the first memory snapshot, accounting for a small one-time buffer/geometry increase at the next count; this is not per-instance geometry duplication.


Asset production code is unchanged. Geometry sharing is stable, but per-mesh traversal, exact picking, draw calls and visible triangle load still matter. Software data alone does not justify replacing the ordinary Mesh architecture, changing pivots/selection, or introducing hardware instancing/LOD. The existing bounded edge cache avoids repeated same-mesh edge extraction; alternating/invalidated highlights remain expensive as Phase 2 documented.

## Memory stability and ownership

Categories are kept distinct:

- Authoritative voxel typed buffers; retained geometry typed-array buffer capacity; CPU JS geometry **element counts**, not guessed bytes; approximate browser heap; and logical GPU buffer capacities are separate fields. Converter retains JS-number geometry arrays and loaded conversion results—typed-array bytes of zero does **not** mean zero CPU geometry memory.
- CPU geometry does not enumerate all maps, string keys, object caches, staging/highlight ownership or total process memory. A retained subarray is counted by its complete backing ArrayBuffer, which exposed Splitter's oversized tails. Logical GPU capacities exclude textures, MSAA/depth/render targets, driver copies/alignment and physical VRAM.
- Selection edge buffers are measured separately by the shared Phase 2 helper. Template buffer payload is a subset, not bytes to add twice. No actual VRAM measurement is claimed.
- Memory sampling is resource-accounting plus rough browser heap, not a heap-retainer graph. Forced GC is used **only** for the hub teardown diagnostic, not to claim ordinary user heap instantly shrinks. Complete document replacement differs from intentionally retaining inactive tools.

### Repeated import materials

Numbers across three reloads of house001:

| Tool | Before material counts | After material counts | After geometry counts |
| --- | --- | --- | --- |
| schem | 14 → 14 → 14 | 14 → 14 → 14 | 20 → 20 → 20 |
| chunk | 3 → 3 → 3 | 3 → 3 → 3 | 3 → 3 → 3 |
| converter | 3 → 4 → 5 | 2 → 2 → 2 | 1 → 1 → 1 |
| splitter | 3 → 4 → 5 | 1 → 1 → 1 | 1 → 1 → 1 |

Converter intentionally retains loaded files/results for its existing list and mapping workflow; growth in those source grids is not fixed by disposing a preview material and is not labelled a leak. Splitter's single preview material now has explicit ownership. Schem and Chunk Editor already had stable disposal and were left alone.

### Twelve creation/deletion cycles (100 assets/cycle)

| Asset | Cycle 1 geometries/materials/DOM | Cycle 12 geometries/materials/DOM | Logical MB cycle 1 → 12 | Retained highlight entries |
| --- | --- | --- | --- | --- |
| solid10k | 5/5/3843 | 5/5/3843 | 0.004 → 0.004 | 0 |
| random-fragments | 5/5/3843 | 5/5/3843 | 14.189 → 14.189 | 0 |

Hidden raw/centered templates and a selection-bounds helper intentionally remain cached; per-instance geometry/material buffers do not accumulate. UI updates are frame-coalesced and can be pending immediately after a synchronous mutation; teardown snapshots wait for display frames. These bounded sessions are not proof of hour-long or cross-browser stability.

### Hub switching and document recreation (forced GC diagnostic)

All six tools are mounted once, then visited for three complete rounds. Their mounted state is intentionally preserved. Reloading the hub destroys their contexts.

| Step | DOM nodes | Event listeners | Used JS heap MB | Workers created / closed |
| --- | --- | --- | --- | --- |
| switch round 0 | 10364 | 702 | 37.264 | 1/0 |
| switch round 1 | 10364 | 702 | 37.283 | 1/0 |
| switch round 2 | 10364 | 702 | 37.283 | 1/0 |
| recreate 0 | 512 | 51 | 3.480 | 1/1 |
| recreate 1 | 512 | 51 | 3.480 | 1/1 |
| recreate 2 | 512 | 51 | 3.482 | 1/1 |

DOM/listener/heap plateaus and worker closure show no expanding cross-tool leak within this test window. Browser documents/frame metadata may remain cached even after their content is released; the counters are not an assertion that every browser allocation returned to the OS. No event-listener, iframe-lifecycle or worker refactor was justified.

## Regression tests and compatibility

- `npm run validate`: **44 Node tests**, including the 922-file codec corpus, strict types/generated freshness, seven static entry pages, real worker/fallback edit regressions, and real-browser preview lifecycle checks.
- New Node tests compare Splitter positions/normals/indices/colors/unit IDs with the legacy separated-cube oracle, including enclosed, negative, disconnected and mixed-material blocks; highlight/deselect and ray picking; scan/build cancellation; exact emitted-buffer capacity; one upload for an ample-budget build; repeated private-material disposal without touching an unrelated material.
- New Chromium tests reload each affected tool five times, assert flat geometry/material counts, render the compact staging geometry, exercise actual detect/split/highlight and replace pending previews. Converter's loaded-result workflow remains intact.
- Complete unchanged advanced placer matrix rerun after the two preview-only production changes. WebGL1 reference-grid fallback and blocked-worker fallback remain covered. All six tools and seven pages, existing formats, local assets, controls, Pages subpath and compiled TS/worker contracts are retained.
- No runtime dependencies, languages, graphics backend, renderer architecture or generalized caching system were added. No deployment is claimed verified: these are local subpath tests, not live GitHub Pages testing.

## Reproduce

```bash
npm ci
npm run validate
# Each global matrix takes several minutes on software rendering.
BENCH_REV=f79f223 BENCH_LABEL=my-global-before node benchmarks/global-runner.mjs
BENCH_LABEL=my-global-after node benchmarks/global-runner.mjs
# Resume an interrupted identical-source/protocol run without repeating completed cases:
GLOBAL_RESUME=1 BENCH_REV=f79f223 BENCH_LABEL=my-global-before node benchmarks/global-runner.mjs
# Or select stages: GLOBAL_PARTS=startup,loads,terrain,assets,lifecycle
# GLOBAL_SCENARIOS controls load names; GLOBAL_ASSETS selects asset fixture classes.
BENCH_LABEL=global-phase3-final node benchmarks/application.mjs --advanced
node tools/report-global.mjs  # uses the checked-in canonical paired artifacts
```

BENCH_LABEL must be unique to preserve previous runs. Per-case checkpoints survive interruption; individual cases have a 180-second guard. Resume rejects a different measured-source/protocol fingerprint. Original exploratory/timeout artifacts are retained and clearly separated from final comparisons. Browser engine/executable/GPU mode settings remain those of tools/browser-env.mjs; native hardware runs require an actually available device and compatible browser.

## Recommendations and limits

1. **Next priority:** real-hardware captures of complex Asset overview and Terrain 3D. Examine actual frame GPU/CPU timings, visible triangles, draw calls and exact-picking workload before selecting LOD, submesh spatial acceleration or hardware-instancing changes. The current buffers are shared; the remaining cost is not solved by another per-clone memory optimization.
2. Chunk/Converter preview emission is a remaining CPU/allocation limitation for 1M inputs. Any greedy/chunk migration must preserve face-selection/preview caps/format contracts; it was not bundled into these targeted fixes.
3. Cold/alternating Asset edge extraction still costs CPU; one-entry caching deliberately bounds retained edge memory. A more complex cache is not justified here.
4. More independent trials and longer sessions are needed; 7–11 frame intervals cannot certify p99 behavior. Software rasterization, GC, first shader/shadow compilation and local scheduling create spikes. Wall times are observations, not universal guarantees.
5. Real-hardware, Firefox, network-constrained/mobile, live Pages, actual VRAM/total process memory and exhaustive detached-object retainer analysis remain unverified. No Rust/C++/WASM/WebGPU migration follows from the measured upload/material problems.

## Modified files

Production only: **schem_splitter.js**, **schem_converter.js**.

Profiling: benchmarks/global-instrument.mjs; benchmarks/global-page.js; benchmarks/global-runner.mjs; new global startup/load/capacity/matched/exploratory result JSONs; advanced-global-phase3-entry/final.json; refreshed integration.json.

Tests: tests/global-performance.test.cjs; tests/global-browser.mjs; tests/browser.mjs.

Documentation/tooling: docs/phase3-bottlenecks.md; docs/phase3-global-results.md; tools/report-global.mjs; README.md; package.json (global benchmark/report commands).
