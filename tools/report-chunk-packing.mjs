import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const read=async label=>JSON.parse(await fs.readFile('benchmarks/results/chunk-packing-coverage-'+label+'.json','utf8'));
const before=await read('before'),after=await read('after');
assert.equal(before.results.length,10);assert.equal(after.results.length,10);
for(let i=0;i<10;i++){
 const b=before.results[i],a=after.results[i];
 assert.equal(a.name,b.name);assert.equal(a.inputSHA256,b.inputSHA256);
 for(const k of ['oversizedFiles','missingChunks','duplicateChunkRecords','incompleteCoveredGrids'])assert.equal(a[k],0,k);
 assert.equal(a.outputFiles,a.fileCountLowerBound);assert.ok(a.maxCoveredChunks<=200);assert.equal(a.verifiedEmptyRecords,a.coveredAirChunks);
 assert.equal(a.totalCoveredChunks,a.outputChunks);
}
for(const [key,file]of [['policySHA256','chunk-policy.js'],['sourceSHA256','schem_converter-core.js']])assert.equal(after[key],createHash('sha256').update(await fs.readFile(file)).digest('hex'),'rerun after benchmark: '+file);
const n=(v,d=0)=>Number(v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const sum=(r,k)=>r.results.reduce((a,b)=>a+b[k],0),pair=(a,b,d=0)=>n(a,d)+' → '+n(b,d);
const table=(h,r)=>'| '+h.join(' | ')+' |\n| '+h.map(()=>'---').join(' | ')+' |\n'+r.map(x=>'| '+x.join(' | ')+' |').join('\n');
const rows=f=>after.results.map((a,i)=>f(before.results[i],a));
const text=`# Phase 4 correction — 200 spatially covered chunks, INCLUDING AIR

## Retraction and current status

**PR #23 used the wrong limit.** Counting meaningful/serialized records did not bound the spatial coverage of a file. Its common-full-map-header strategy made **${sum(before,'oversizedFiles')} of ${sum(before,'outputFiles')} files oversized** in the identical-input matrix. The old claim that 40 files were valid and universally optimal is withdrawn. The old 655 → 40 / 93.9% headline is **not evidence of a valid optimization**. Historical artifacts chunk-packing-before.json and chunk-packing-after.json remain for provenance, not acceptance.

The correction enforces, independently for EVERY output:

\`ceil(sizeX / 32) × ceil(sizeY / 32) × ceil(sizeZ / 32) <= 200\`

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

The conservative writer emits one record for every covered cell of each **already bounded** part, including compact air RLE where necessary. This loop is capped at 200 and allocates no decoded 32³ air array. Entirely empty maps still produce no downloads. The new matrix contains ${n(sum(after,'verifiedEmptyRecords'))} explicitly serialized air records, not zero; they count toward the budget and are included in the byte totals. Empty space is reduced through spatial grouping, not dishonest counting. Optional sparse omission is not exposed until game support is actually demonstrated.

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

${table(['Fixture','Meaningful chunks','Independent file lower bound','Files before → after','Oversized before → after','Max covered/file before → after','Total covered before → after','Covered air before → after'],rows((b,a)=>[a.name,n(a.meaningfulChunks),n(a.fileCountLowerBound),pair(b.outputFiles,a.outputFiles),pair(b.oversizedFiles,a.oversizedFiles),pair(b.maxCoveredChunks,a.maxCoveredChunks),pair(b.totalCoveredChunks,a.totalCoveredChunks),pair(b.coveredAirChunks,a.coveredAirChunks)]))}

Totals: **${pair(sum(before,'outputFiles'),sum(after,'outputFiles'))} files**, oversized **${pair(sum(before,'oversizedFiles'),sum(after,'oversizedFiles'))}**, total covered cells **${pair(sum(before,'totalCoveredChunks'),sum(after,'totalCoveredChunks'))}**, covered air **${pair(sum(before,'coveredAirChunks'),sum(after,'coveredAirChunks'))}**. More files than the invalid record-only baseline is a required correctness repair, not a regression against a valid packing bound. Exactly 200, dense/tall 201 and dense 5,000 have valid fixed-grid file-count lower-bound matches. An independent oracle enumerates every feasible tight rectangle for small planar fixtures: a legal sparse-201 box holds at most 30 occupied points, and an islands-401 box at most 60. Both therefore require at least seven files and achieve seven. All ten final matrix cases meet their independently calculated file-count lower bound. This fixture-specific certificate does not certify arbitrary-large layouts or global minimum air/bytes.

${table(['Fixture','Raw bytes before → after','ZIP bytes before → after','Stored records/file average before → after','Export ms before → after'],rows((b,a)=>[a.name,pair(b.bytes,a.bytes),pair(b.zipBytes,a.zipBytes),pair(b.averageChunksPerFile,a.averageChunksPerFile,1),pair(b.processingMs,a.processingMs,1)]))}

Aggregate raw bytes **${pair(sum(before,'bytes'),sum(after,'bytes'))}**, ZIP **${pair(sum(before,'zipBytes'),sum(after,'zipBytes'))}**. The corrected valid grids and additional files can cost more than invalid sparse files; these increases are not hidden. ZIP uses identical JSZip DEFLATE packaging of schematic files only, no guides. UI archives may differ. No universal file/byte reduction or CPU speedup is claimed by this correction. Additional spatial searching can be slower.

${table(['Fixture','Process max RSS MiB before → after','Heap delta KiB before → after','ArrayBuffer delta KiB before → after'],rows((b,a)=>[a.name,pair(b.processMaxRSSKiB/1024,a.processMaxRSSKiB/1024,1),pair(b.heapDeltaBytes/1024,a.heapDeltaBytes/1024,1),pair(b.arrayBufferDeltaBytes/1024,a.arrayBufferDeltaBytes/1024,1)]))}

Environment: Node ${after.node}, ${after.platform}, ${after.cpu}, ${after.logicalCPUs} logical CPUs. Timing is a single cold diagnostic sample per case, excluding fixture construction/input hashing/verification/ZIP. Process maxRSS is the high-water observed immediately after export before verification/ZIP, but includes startup/fixtures/hashing. Heap/ArrayBuffer deltas are synchronous before/after observations, **not peaks or retained-memory proofs**. Equal synthetic arrays are intentionally shared to bound fixture memory (not an application cache); do not extrapolate resident memory to unique real maps. Synthetic core timings are not before/after timings for all six UIs. No GPU/VRAM claim applies.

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

Measured source SHA256: core ${after.sourceSHA256}; policy ${after.policySHA256}. Baseline: core ${before.sourceSHA256}; policy ${before.policySHA256}. The report checks input pairs, full-grid/coverage diagnostics and final measured source hashes before writing.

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
`;
await fs.writeFile('docs/phase4-chunk-packing.md',text);
console.log('Wrote corrected coverage report; all 10 paired cases independently coverage-checked.');
