# Phase 4 correction — 200 spatially covered chunks, INCLUDING AIR

## Retraction and current status

**PR #23 used the wrong limit.** Counting meaningful/serialized records did not bound the spatial coverage of a file. Its common-full-map-header strategy made **38 of 40 files oversized** in the identical-input matrix. The old claim that 40 files were valid and universally optimal is withdrawn. The old 655 → 40 / 93.9% headline is **not evidence of a valid optimization**. Historical artifacts chunk-packing-before.json and chunk-packing-after.json remain for provenance, not acceptance.

The correction enforces, independently for EVERY output:

`ceil(sizeX / 32) × ceil(sizeY / 32) × ceil(sizeZ / 32) <= 200`

Every intervening/trailing air cell counts. Omission from serialization never changes this calculation. Exactly 200 is legal; 201 is not. Forced-single export **throws a clear error**, rather than splitting behind the user's back or emitting an oversized file.

**Offline validation passes; live-game readiness is NOT certified.** Large-map file-count minimization is a bounded spatial heuristic, not a proof of global optimality. These two outstanding qualifications must not be hidden by passing tests.

## Git reconciliation and scope

PR #23 had already been merged after explicit earlier authorization (merge 75d85e0). This correction does not merge/reopen/alter that PR or change repository settings. At entry, local HEAD had unexpectedly returned to f05314a with the complete implementation present as dirty/untracked files. Every origin/main file was compared by Git blob hash and matched exactly; only then was the current branch index/HEAD reconciled using a mixed reset to origin/main. No working file was discarded, and no other branch was used. Follow-up work is based on the merged PR #23, not a recreation of earlier renderer optimizations.

## Spatial planning and exact placement

1. Discard all-zero **input allocations** before planning. Only ID 0 is air; unknown IDs and Unloaded are retained. This is separate from the covered-cell limit.
2. Normalize negative coordinates with a common chunk-aligned translation. Source/import frames remain metadata for planning, not output headers that bypass validation.
3. Compare all maximal integer tile shapes with product <=200 (180 shapes at this limit), from both end alignments on each axis. Assign each meaningful key to exactly one occupied tile; never enumerate a large empty input box. Trim each tile to its occupied chunk-space bounds, retaining original partial edge dimensions. Compare file count first, summed covered volume/air second.
4. A bounded planar dynamic program (at most 24 distinct occupied coordinates on each of two active axes) compares every guillotine cut, so separate local regions can choose different shapes. It improves the two sparse matrix fixtures from nine to seven files each. This is exact within guillotine partitions, not a general 3D partition theorem. For up to 6,000 meaningful records, separate pair-compatible components when their enclosing boxes are disjoint. Different distant islands may then choose different tile aspect ratios. For larger inputs this optional sweep is skipped, not the hard coverage check.
5. For <=10 records per planning problem, exhaustively search disjoint bounding-box partitions (including disconnected subsets), minimizing file count then covered air. Larger problems compare bounded candidates. When a valid solution reaches ceil(meaningful/200) it has a file-count certificate; that lower bound is **not generally attainable** for sparse inputs. No global optimality or byte-minimality certificate is claimed for arbitrary large maps. Byte size is measured, not used as a globally exact third-level solver.
6. Each split part gets **its own local dimensions, local chunk coordinates and XYZ paste offset**. Its header position stays zero. All output boxes are disjoint in the chosen source grid. No meaningful chunk is repeated or compacted across gaps. Negative Y and vertical splitting are supported. A valid <=200-cell original frame keeps its original padding/dimensions for compatibility; an oversized frame cannot be copied into every part.
7. Native _x…_y…_z… and Terrain/Asset [X,Y,Z] filenames carry the actual part placement. **Paste each at its own listed position**, not all at one common anchor or fixed Y. Guides and reimport paths were corrected accordingly. The assembled source blocks/relative distances are exact; split files intentionally have local dimensions rather than the old oversized full-world header.

The minimal bounding box of each proposed group is charged in all three dimensions. Uniform tiling and the small exhaustive solver use nonoverlapping boxes; independent components are used only after their enclosing boxes pass a disjointness check. Encoded air from one output therefore cannot geometrically cover a meaningful block owned by another output under the tested placement model. That offline property does not certify the game's paste semantics.

### Why serialize air now?

Repository commit [9ea5dc3](https://github.com/Souls-equal/Bloxd_Map_Editor/commit/9ea5dc3d91800ba86d95a11505d2992bc99e23de) records that sparse records caused HTTP 400 and fixes the writer to serialize the full declared grid. This is historical implementation evidence, **not a new captured server trace or a live test**. We no longer assume omission works merely because Avro permits it.

The conservative writer emits one record for every covered cell of each **already bounded** part, including compact air RLE where necessary. This loop is capped at 200 and allocates no decoded 32³ air array. Entirely empty maps still produce no downloads. The new matrix contains 1,898 explicitly serialized air records, not zero; they count toward the budget and are included in the byte totals. Empty space is reduced through spatial grouping, not dishonest counting. Optional sparse omission is not exposed until game support is actually demonstrated.

## Export-path audit

| Path | Enforcement / placement |
| --- | --- |
| Shared direct encoder / Converter singleOutput | Validate complete header coverage before serializing; cannot bypass through a low record count. |
| Converter auto/split/forced single, all MC import formats | Shared planner; opts.mode=single propagated and rejected on oversized frame; UI reports the error, no download. XYZ guides include Y. |
| Chunk Editor selected/full/forced single | Same core policy; original selection coordinates, header/filename offsets and partial dimensions retained. Sparse UI selection remains sparse. |
| Schem Placer world/merged/selected/separate | Shared plan; main checkbox and selection single action reject overflow. Separate exports retain offsets in filenames. Existing project/renderer pivots unchanged. |
| Asset Placer scene/selected/terrain combination | Shared spatial plan and forceSingle rejection. Each filename, posX/posY/posZ and guide adds the part offset to the requested anchor. Direct binary writer also checks coverage. Core merger accepts the same options. |
| Terrain single zone | Retain encoded records until spatial planning; no unsafe flush at 200 occupied records. Force-single checks the actual declared frame. splitFiles includes X/Y/Z offsets, including tall maps. |
| Terrain combined multi-zone | Accumulate/resolve overlaps before one spatial plan; capture the force-single choice independently of temporary zone config restores; restore active zone in finally on success/refusal. |
| Splitter full map / detected units | Both feed the shared packer. Full-map path preserves source content/platforms; detected-unit extraction remains intentionally destructive by user choice. Direct single-unit encoder refuses multiple required parts. |
| Downloadable Python writer | Same ceil-per-axis coverage invariant and conservative full-grid records; coordinate-aware tile planning, local headers and XYZ filenames. force_single rejects overflow. Stores encoded records, not full air arrays. Python also applies bounded planar dynamic programming, but not JS's small exhaustive/component refinements. |
| Generated Python terrain project | Ceil partial X/Z tiles; mask padding outside original dimensions before writing. Print actual produced paths and XYZ offsets instead of assuming only the original filename exists. |

No renderer/worker migration, browser dependency or backend was introduced. Sparse imports still skip air before allocating decoded arrays; only bounded final serialization fills covered holes. Both placers/multi-zone overlap resolution still retain meaningful chunks and may hit existing browser-memory guards. This is not an unlimited-memory export claim.

## Corrected identical-input matrix

Before is frozen core **and policy** from fac2e3c (PR #23). After uses current source. Ten identical fixture hashes are checked; each case runs in a fresh Node process. Independent Avro decoding checks the actual header coverage, stored grid size, exact chunk contents, duplicates and missing meaningful data. The old record-only oversizedFiles metric is replaced with the actual header-cell calculation.

| Fixture | Meaningful chunks | Independent file lower bound | Files before → after | Oversized before → after | Max covered/file before → after | Total covered before → after | Covered air before → after |
| --- | --- | --- | --- | --- | --- | --- | --- |
| boundary-199 | 199 | 1 | 1 → 1 | 0 → 0 | 199 → 199 | 199 → 199 | 0 → 0 |
| boundary-200 | 200 | 1 | 1 → 1 | 0 → 0 | 200 → 200 | 200 → 200 | 0 → 0 |
| boundary-201 | 201 | 2 | 2 → 2 | 2 → 0 | 201 → 200 | 402 → 201 | 201 → 0 |
| dense-600 | 600 | 3 | 3 → 3 | 3 → 0 | 600 → 200 | 1,800 → 600 | 1,200 → 0 |
| sparse-201 | 201 | 7 | 2 → 7 | 2 → 0 | 1,720 → 175 | 3,440 → 1,195 | 3,239 → 994 |
| islands-401 | 401 | 7 | 3 → 7 | 3 → 0 | 1,599 → 195 | 4,797 → 1,305 | 4,396 → 904 |
| allocated-air | 3 | 1 | 1 → 1 | 1 → 0 | 1,000 → 3 | 1,000 → 3 | 997 → 0 |
| tall-201 | 201 | 2 | 2 → 2 | 2 → 0 | 201 → 200 | 402 → 201 | 201 → 0 |
| large-5000 | 5,000 | 25 | 25 → 25 | 25 → 0 | 5,000 → 200 | 125,000 → 5,000 | 120,000 → 0 |
| empty | 0 | 0 | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 |

Totals: **40 → 49 files**, oversized **38 → 0**, total covered cells **137,240 → 8,904**, covered air **130,234 → 1,898**. More files than the invalid record-only baseline is a required correctness repair, not a regression against a valid packing bound. Exactly 200, dense/tall 201 and dense 5,000 have valid fixed-grid file-count lower-bound matches. An independent oracle enumerates every feasible tight rectangle for small planar fixtures: a legal sparse-201 box holds at most 30 occupied points, and an islands-401 box at most 60. Both therefore require at least seven files and achieve seven. All ten final matrix cases meet their independently calculated file-count lower bound. This fixture-specific certificate does not certify arbitrary-large layouts or global minimum air/bytes.

| Fixture | Raw bytes before → after | ZIP bytes before → after | Stored records/file average before → after | Export ms before → after |
| --- | --- | --- | --- | --- |
| boundary-199 | 2,948 → 2,948 | 587 → 587 | 199.0 → 199.0 | 47.2 → 27.9 |
| boundary-200 | 2,963 → 2,963 | 588 → 588 | 200.0 → 200.0 | 49.2 → 26.7 |
| boundary-201 | 3,016 → 3,014 | 813 → 816 | 100.5 → 100.5 | 47.0 → 162.2 |
| dense-600 | 4,896 → 4,893 | 1,574 → 1,635 | 200.0 → 200.0 | 120.6 → 307.0 |
| sparse-201 | 2,877 → 10,990 | 806 → 3,964 | 100.5 → 170.7 | 47.6 → 180.0 |
| islands-401 | 5,712 → 13,077 | 1,426 → 4,267 | 133.7 → 186.4 | 91.5 → 394.0 |
| allocated-air | 70 → 69 | 194 → 192 | 3.0 → 3.0 | 156.2 → 67.0 |
| tall-201 | 3,008 → 3,006 | 788 → 796 | 100.5 → 100.5 | 49.2 → 49.5 |
| large-5000 | 72,616 → 70,816 | 15,095 → 15,146 | 200.0 → 200.0 | 944.6 → 1,345.1 |
| empty | 0 → 0 | 0 → 0 | 0.0 → 0.0 | 18.9 → 8.9 |

Aggregate raw bytes **98,106 → 111,776**, ZIP **21,871 → 27,991**. The corrected valid grids and additional files can cost more than invalid sparse files; these increases are not hidden. ZIP uses identical JSZip DEFLATE packaging of schematic files only, no guides. UI archives may differ. No universal file/byte reduction or CPU speedup is claimed by this correction. Additional spatial searching can be slower.

| Fixture | Process max RSS MiB before → after | Heap delta KiB before → after | ArrayBuffer delta KiB before → after |
| --- | --- | --- | --- |
| boundary-199 | 65.3 → 65.9 | 1,498.6 → 1,716.1 | 2.9 → 2.9 |
| boundary-200 | 65.2 → 64.5 | 1,505.3 → 1,726.2 | 2.9 → 2.9 |
| boundary-201 | 66.0 → 69.4 | 1,519.8 → 3,885.5 | 2.9 → 2.9 |
| dense-600 | 66.4 → 72.6 | 1,452.4 → 2,230.2 | 4.8 → 4.8 |
| sparse-201 | 66.2 → 71.3 | 1,511.4 → 1,942.6 | 2.8 → 11.7 |
| islands-401 | 65.1 → 84.7 | 1,046.4 → 12,537.2 | 5.5 → 14.7 |
| allocated-air | 65.7 → 65.0 | 355.0 → 389.7 | 0.0 → 0.1 |
| tall-201 | 66.0 → 69.2 | 1,465.7 → 3,209.5 | 2.9 → 2.9 |
| large-5000 | 69.7 → 95.4 | 2,266.9 → 15,280.8 | 70.9 → 69.3 |
| empty | 65.8 → 65.5 | 54.6 → 63.3 | 0.0 → 0.0 |

Environment: Node v22.22.3, linux, Intel(R) Xeon(R) Processor @ 2.60GHz, 2 logical CPUs. Timing is a single cold diagnostic sample per case, excluding fixture construction/input hashing/verification/ZIP. Process maxRSS is the high-water observed immediately after export before verification/ZIP, but includes startup/fixtures/hashing. Heap/ArrayBuffer deltas are synchronous before/after observations, **not peaks or retained-memory proofs**. Equal synthetic arrays are intentionally shared to bound fixture memory (not an application cache); do not extrapolate resident memory to unique real maps. Synthetic core timings are not before/after timings for all six UIs. No GPU/VRAM claim applies.

Input downloadedBytes remains **null**: no input network savings are measured or claimed. Output raw/ZIP byte totals measure generated downloads. There is no per-chunk remote endpoint or new cache/range protocol.

## Regression coverage and validation

- Full validate: **74 Node tests**, strict types/generated freshness, seven static subpath pages, existing worker/fallback/edit/preview regressions and all six packing browser groups pass.
- Every requested 1D case: 0/1/2; 0/199; 0/200; 0/50/100/150/199; 0/50/100/150/200; 0/500. Exactly 200 permitted, 201 rejected for forced single and safely spatially split in auto mode.
- Multi-axis product and partial-axis rounding, explicit/omitted air, negative XYZ, distant islands, mixed-aspect islands, whole empty maps, 199/200/201/400/401/2001, full-grid serialization, disjoint output boxes and exact original-coordinate reconstruction.
- Builtin-Python tests execute the generated writer for 201 chunks and all six examples plus multidimensional/vertical gaps and negative placement offsets; validate every output header and reconstruct exact positions. NumPy is not needed for these npm tests.
- Optional generated-project integration was run with Python 3.11 / NumPy 2.4.6: 33×33 partial edges, exactly 1,089 blocks, correct local Y layer and a valid bounded header. NumPy is developer-only and not a new site dependency.
- Browser: Placer negative XYZ split/reimport and padded project dimensions; Splitter full-map floor preservation plus oversized unit; Chunk Editor independently encoded huge sparse input, selection and negative header/filename offsets, forced refusal then spatial ZIP; actual MCEdit Converter refusal then valid ZIP; Terrain actual 225-chunk sampler, mask, 2081 edge, 201-tall output with Y offsets, combined negative/misaligned zones and forced multi-zone refusal with restoration; Asset 12 transforms plus distant islands and explicit anchor/direct-encoder checks.
- Existing 922 bundled schematic roundtrips and transform/renderer tests remain. Independent Avro is retained but is supplemented by full covered-cell and complete-grid checks; it is not used as a substitute for the game limit.
- npm audit reports zero vulnerabilities; git diff --check passes. Actual GitHub Pages deployment is not tested or claimed.

## Live Bloxd acceptance — separate, still open

| Requirement | Evidence / status |
| --- | --- |
| Does the game accept omitted air-only records? | **Not live tested.** Historical 9ea5dc3 says omission failed; current output conservatively includes air records, so does not rely on this feature. |
| Does the game preserve sparse structures' intended positions? | Exact independent offline reconstruction passes. **Actual game paste not tested.** |
| Can all parts be pasted at their listed anchors without losing earlier structures? | Offline local headers are disjoint, complete-grid and <=200, including Y offsets. **Both game paste orders/repeated pastes not tested.** |
| Is the server's limit based on covered chunks? | Implemented exactly as the user's corrected specification and historical grid-count code. **No new live 200/201 server acceptance test performed.** |

There is no authenticated live Bloxd session/test evidence here. Before calling this ready for game deployment, test: 200 vs 201 covered cells with only two occupied endpoints; 10×2×10 vs 11×2×10; distant islands; >200 vertical chunks; negative-source XYZ offsets; both paste orders; repeated pastes; and neighboring existing blocks. Capture actual rejection/success and coordinate results. Do not interpret CI, a merged PR or Avro validity as live certification.

**Open optimization limit:** arbitrary-large globally minimal file count and global byte-minimal tie breaking are not proved. Small disjoint-box cases are exhaustive and all ten matrix file counts are certified; large maps use the stated bounded heuristic. A stronger optimizer needs measured evidence and must never relax the coverage cap. Valid source padding is deliberately preserved when the entire original frame fits, rather than silently redefining that source frame solely to lower air totals.

## Reproduction and artifacts

Measured source SHA256: core db0f2725d138c95bcdba724b2a827be133e1d7a67e7c6493bcc15772b86243a6; policy 30a40ceb3364f59c33ed3a6ffe4b48a4cf3b58b130544b49f233368db2d5433b. Baseline: core 81dda46b03c8703b1a6ba7a872ff16a89bc5d397b8917803b28e00ed2bdf9d33; policy 9b2e9fbb9421fcf3bbc258ae6cb142d3b634cc18c85c6adf813941da01106b37. The report checks input pairs, full-grid/coverage diagnostics and final measured source hashes before writing.

~~~sh
npm ci
npm run validate
BENCH_REV=fac2e3c BENCH_LABEL=coverage-before npm run bench:chunks
BENCH_LABEL=coverage-after npm run bench:chunks
npm run report:chunks
npm audit
# Optional generated-project integration (developer-only NumPy):
python3 -m pip install --target .cache/python-test numpy==2.4.6
PYTHONPATH=.cache/python-test npm run test:python
~~~

Canonical corrected artifacts: benchmarks/results/chunk-packing-coverage-before.json and chunk-packing-coverage-after.json. Browser evidence: integration.json. The legacy chunk-packing-before/after snapshots remain historical and use the withdrawn record-only validity definition. BENCH_REV evaluates historical source without switching branches; the harness now freezes its matching historical policy too.
