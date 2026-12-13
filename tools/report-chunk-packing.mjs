import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const before=JSON.parse(await fs.readFile('benchmarks/results/chunk-packing-before.json','utf8'));
const after=JSON.parse(await fs.readFile('benchmarks/results/chunk-packing-after.json','utf8'));
assert.equal(before.results.length,10);assert.equal(after.results.length,10);
for(let i=0;i<10;i++){const b=before.results[i],a=after.results[i];assert.equal(b.inputSHA256,a.inputSHA256);assert.equal(b.name,a.name);assert.equal(a.outputFiles,Math.ceil(a.meaningfulChunks/200));for(const k of ['oversizedFiles','verifiedEmptyRecords','duplicateChunkRecords','missingChunks'])assert.equal(a[k],0);assert.equal(b.missingChunks,0);}
assert.equal(after.policySHA256,createHash('sha256').update(await fs.readFile('chunk-policy.js')).digest('hex'));
assert.equal(after.sourceSHA256,createHash('sha256').update(await fs.readFile('schem_converter-core.js')).digest('hex'));
const n=(x,d=0)=>Number(x).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}),pct=(b,a)=>b?`${n((b-a)/b*100,1)}%`:'—',pair=(b,a,d=0)=>`${n(b,d)} → ${n(a,d)}`;
const table=(head,rows)=>'| '+head.join(' | ')+' |\n| '+head.map(()=>'---').join(' | ')+' |\n'+rows.map(r=>'| '+r.join(' | ')+' |').join('\n');
const rows=fn=>after.results.map((a,i)=>fn(before.results[i],a));
const sum=(r,k)=>r.results.reduce((s,x)=>s+x[k],0);
const report=`# Phase 4 — Chunk packing and schematic reduction

## Summary and release caveat

The shared exporter enforces **200 meaningful chunks per file**, permits exactly 200, omits empty/air-only records, and achieves **ceil(N / 200)** outputs for the chosen 32³ chunk grid. There is no dense bounding-box traversal in the packer, no requirement to keep an entire Y column together, no renderer/worker migration and no new browser dependency.

On the ten identical-input shared-export fixtures, output count is **${pair(sum(before,'outputFiles'),sum(after,'outputFiles'))} (${pct(sum(before,'outputFiles'),sum(after,'outputFiles'))} lower)**; raw schematic bytes **${pair(sum(before,'bytes'),sum(after,'bytes'))} (${pct(sum(before,'bytes'),sum(after,'bytes'))} lower)**; uniformly DEFLATE-packaged ZIP bytes **${pair(sum(before,'zipBytes'),sum(after,'zipBytes'))} (${pct(sum(before,'zipBytes'),sum(after,'zipBytes'))} lower)**. All **${n(sum(before,'verifiedEmptyRecords'))} stored empty output records** disappear. These aggregate percentages describe this fixture mix, not every real map. Some dense/boundary cases have slightly **larger** raw files because part names/coordinate varints differ; those regressions are shown rather than hidden.

**Important: live Bloxd acceptance has not been tested.** The published M2B schema-0 format has an explicit coordinate-bearing Avro chunk array, and an independent Avro implementation validates these outputs. However, repository history contains an earlier assertion that omitted chunks triggered server HTTP 400. There is no captured server trace here establishing whether that was a schema, server-policy, paste, or other issue. Passing our own parsers or Avro is **not** proof that the current game accepts sparse records or leaves missing chunks untouched during successive pastes. Treat the in-game checklist below as a release gate; do not infer in-game certification or deployment from CI. If a server insists on dense records or clears the entire header box, sparse arbitrary-group packing must not be deployed unchanged.

## Baseline verification and sequence

- Entry branch: arena/4a838690-bloxd-map-editor; HEAD 2d01232; clean working tree.
- Main was f79f223 and Phase 3 PR #22 was still open. After explicit user approval, its passing checks were confirmed and GitHub merged it. This branch fast-forwarded to **ccfa1aef454952ee6b1558c2a88655d41ae7e1ba**. No previous work was discarded.
- Baseline full validation passed: 44 Node tests, strict types, generated-file checks and all existing browser regressions. Architecture tracing and the first dedicated baseline matrix ran before implementation.
- Work proceeded through shared limit/empty rules, packing, per-tool integration, sparse selection/data paths, independent reconstruction tests and matched baseline/after matrices. Historical baseline source is evaluated with git show; no checkout/reset is used.

## Existing architecture and main inefficiencies

Chunks are 32×32×32 Int32Array values, keyed by cx,cy,cz. Voxel index is lx×1024 + ly×32 + lz. Air is exactly ID 0. Nonzero unknown IDs, Unloaded (1), water and other supported IDs must not be guessed to be empty. Existing render workers/greedy meshes consume this model but are not the export partitioner.

The format remains schema-0: four zero header bytes, name, zero header placement, three declared dimensions, an Avro array of explicit chunk coordinates plus RLE byte strings, then the array terminator. World placement is carried by guides/filename offsets, not nonzero server header positions. Missing chunk records and explicit all-air records are distinct representations; padding dimensions are metadata, not allocated chunk arrays.

Before:
- Converter/Chunk Editor used 160, Asset used 180, Terrain had a 180 threshold with 160-based square splitting, while UI often said approximately 200. Forced-single/fallback paths could exceed the game limit.
- Writers enumerated every coordinate in the full cuboid and invented air records for holes. Allocated-but-empty arrays counted, too.
- Baseline independent decoding also exposes overlapping export rectangles: dense-600 repeats 9 meaningful chunk records and large-5000 repeats 66. The old algorithm removed assigned seed columns but allowed later rectangles to grow back across previously assigned areas. New explicit-key ownership eliminates these duplicate placements.
- Converter grew density-aware XZ rectangles but charged the full Y height and rectangle area. Distant islands could each become a separate file; tall columns were declared impossible to split.
- Both placers/Terrain had separate square-region logic. Terrain first encoded the whole oversized world, then regenerated its regions. Multi-zone export split each zone independently instead of packing the combined map.
- Chunk Editor allocated selection/column arrays and drew/picked every bounding-box cell, even if almost all were empty; its 20,000-cell guard rejected sparse bounds rather than occupied data.
- Placer import normalizes visible data for existing pivots/controls; split-part reimport failed to restore each part's actual occupied minimum. Original padding/partial dimensions were not carried through Placer project/export frames.
- Terrain silently clipped exports at 2048 blocks per axis and floor-divided away partial edge tiles. The shape mask skipped sampling but could still cause an artificial Y=0 surface outside the shape during writing.

## Implemented changes

1. **One policy:** chunk-policy.js is a DOM-free browser/Node module. MAX_CHUNKS_PER_FILE is 200; all executable limit decisions, the generated Python writer and parameterized UI notes use it. Direct single-file encoders reject oversized calls; UI single-file options are preferences and cannot bypass auto-splitting.
2. **Safe emptiness:** only an entire all-zero chunk is omitted. Empty RLE runs are recognized before allocating a 128 KiB decoded chunk. Converter, both placers, Terrain imports and Splitter share that decoder. Converter edits-to-air update totals and remove the final empty allocation. No mutable emptiness/encoding cache can become stale. Inputs are not mutated by packing/translation.
3. **Exact packing:** occupied records are numerically sorted in spatial X/Z/Y order, assigned once, and grouped in up to 200. For fixed N equal-cost records, any valid solution needs at least ceil(N/200) files; these groups attain that bound. Adjacency can improve convenience but cannot beat it. This is not an unproven sequential heuristic for a spatial rectangle problem: the rectangle/height constraint is removed because the format explicitly stores chunk coordinates. No search over alternative voxel-grid origins or byte-minimal RLE packing is claimed.
4. **Sparse representation:** every part retains the same full map dimensions and common aligned origin for shared-map packing. Distant islands stay distant. Coordinates are never compacted across gaps; negative XYZ data is translated only by a common whole-chunk offset returned in filenames/metadata. No air regions are allocated by the packer. Invalid/noncanonical keys, incomplete RLE, truncated chunks, duplicate streamed keys and meaningful cells outside declared dimensions fail rather than silently disappearing.
5. **Schem Placer:** existing accumulation/conflict resolution remains; one plan replaces repeated region traversal. Negative Y is retained. Original padding/partial dimensions survive via an optional export frame in the existing version-1 JSON project, without changing renderer pivots. Split-file import restores raw occupied minima plus XYZ filename offsets; guides carry the chosen common anchor.
6. **Asset Placer:** existing block transforms/priority/terrain composition remain before shared packing. Bounds use actual world-matrix-transformed template corners for rotation/scale/mirroring. Missing templates, invalid transformed bounds and safety truncation abort instead of delivering a partial map. Existing memory safety policies remain explicit.
7. **Terrain:** sample/generate once and stream encoded occupied records, retaining encoded output rather than every decoded chunk for a single-zone export. Full 200-record parts are flushed without constructing an oversized main file and regenerating every part. Partial edge dimensions and columns beyond the old silent 2048 clamp are preserved; the shape mask is applied when writing. A 16,777,216-column memory budget fails visibly rather than clipping a map. Multi-zone export combines coordinates before one pack (including boundary-misaligned offsets), restores the active zone in finally, and uses a common paste anchor. Combined-zone accumulation still retains decoded meaningful chunks for overlap resolution.
8. **Splitter:** a new **Pack full map** action uses the original imported content/coordinates/padding, independently of object detection, platform removal or manual component merging. Existing Detect & Split remains intentional object extraction; large individual components are now split safely too, with offsets in the manifest. Full-map packing does not silently remove platforms to reduce files.
9. **Chunk Editor:** exports only selected meaningful keys without tightening away original dimensions/coordinates. Large sparse bounds use default-valued sparse selection/column vectors and occupied-only line/pick/top-view iteration; the original dense selector remains for small grids, including empty-cell selection. The 20,000 guard now applies to occupied chunk count, and unsafe numeric index ranges are rejected. Empty grid cells are not presented as stored/exported chunk counts.
10. **Python project export:** the existing downloadable writer receives the shared constant, skips all-air RLE, rolls files at exactly 200, keeps the same frame, and does not leave an empty output for an empty world. Its existing procedural terrain generation is not claimed to be identical to every browser brush/noise feature.

### Compatibility evidence and placement semantics

[M2B's published chunk-array schema](https://github.com/Quentin-X/M2B/blob/e957cdebd85868a9f4f6b419906bd2e5e9ac9f0d/src/bloxd.js) is used as the independent test schema. avsc 5.7.9 is pinned **dev-only**; no library is fetched by visitors. Tests decode the full buffer with this independent implementation, then compare exact block IDs and coordinates with source data, including duplicate/missing-record checks.

The legacy assertion is visible in repository commit 9ea5dc3; this work does not pretend that independent schema validation disproves an undocumented game restriction. The binary schema/RLE layout is unchanged. What changes is the set of explicit records, grouping and guides. Parts deliberately have disjoint chunk ownership but the **same** complete map dimensions and anchor. Paste all parts from the **same XYZ position**, not a different island's occupied minimum. Existing filename XYZ offsets and Asset/Terrain bracketed anchor filenames remain supported in their workflows.

## Dedicated matched matrix

This is the **shared Converter/Chunk export algorithm** before/after, not measured baseline timings for all six UIs. Every tool's real integration has separate browser correctness coverage below. Baseline and final input hashes include dimensions, chunk keys and all array bytes and match for every row. Stored occupied records, bounding cells and allocated arrays are reported separately.

Environment: Node ${after.node}, ${after.platform}, ${after.cpu}, ${after.logicalCPUs} available logical CPUs. Browser correctness: Chromium 131 / WebGL2 / SwiftShader; not hardware performance evidence. Each timing is a cold single-process diagnostic sample, not a distribution or stable speed guarantee. No renderer timing improvements are claimed.

${table(['Input','Bounding cells','Allocated arrays','Meaningful chunks','Allocated air removed','Files before → after','File reduction','Avg stored chunks/file before → after'],rows((b,a)=>[a.name,n(a.boundingChunks),n(a.originalAllocatedChunks),n(a.meaningfulChunks),n(a.emptyAllocatedChunks),pair(b.outputFiles,a.outputFiles),pct(b.outputFiles,a.outputFiles),pair(b.averageChunksPerFile,a.averageChunksPerFile,1)]))}

**tall-201 baseline is invalid:** it produced one 201-chunk file. Two final files are a correctness repair, not a file-count regression against a valid baseline. Empty output now produces zero downloads. Every final nonempty case reaches its fixed-grid lower bound.

${table(['Input','Raw schematic bytes before → after','Raw reduction','Uniform ZIP bytes before → after','ZIP reduction','Stored empty records before → after','Duplicate records before → after','Export ms before → after'],rows((b,a)=>[a.name,pair(b.bytes,a.bytes),pct(b.bytes,a.bytes),pair(b.zipBytes,a.zipBytes),pct(b.zipBytes,a.zipBytes),pair(b.verifiedEmptyRecords,a.verifiedEmptyRecords),pair(b.duplicateChunkRecords,a.duplicateChunkRecords),pair(b.processingMs,a.processingMs,1)]))}

ZIP totals use the same JSZip DEFLATE packaging of schematics only, excluding guides; actual UI archives may differ. Tiny highly compressible fixtures emphasize file/ZIP overhead. dense-600 represents 19,660,800 meaningful voxels; large-5000 represents 5,000 meaningful chunks with one nonzero cell each. To bound fixture construction memory, identical chunk arrays are intentionally shared between equal synthetic chunks (one full array, one single-block array, one air array), **not** via a new application cache. Timing still scans each logical chunk. Do not use fixture-memory figures to estimate real resident map memory.

## Processing memory and transfers

${table(['Input','Process max RSS MiB before → after','Heap delta KiB before → after','ArrayBuffer delta KiB before → after'],rows((b,a)=>[a.name,pair(b.processMaxRSSKiB/1024,a.processMaxRSSKiB/1024,1),pair(b.heapDeltaBytes/1024,a.heapDeltaBytes/1024,1),pair(b.arrayBufferDeltaBytes/1024,a.arrayBufferDeltaBytes/1024,1)]))}

Every case runs in a fresh child process. Max RSS is the process high-water observed immediately after export, before independent verification/ZIP; it includes Node startup, fixture dictionaries and input hashing. Heap/ArrayBuffer deltas are signed synchronous before/after observations, **not peaks** or proof of retained-memory changes; GC may make them negative. No actual GPU/VRAM measurement applies to this CPU export benchmark. Production unique arrays cost 131,072 bytes each before object/voxel/encoded-output overhead.

No per-chunk network endpoint exists here. Imports and lazy asset loading fetch complete variable-length schematic files; air inside a remote file cannot be omitted from transfer before reading that file. Existing in-flight/template caches and lazy library metadata behavior are unchanged. Exports are local processing: the benchmark's downloadedBytes is **null**, not a fabricated zero-byte network saving. The measured raw/ZIP output reductions reduce bytes in generated downloads; **input network byte reduction is unmeasured/not claimed**. No stale-data cache or new backend/range protocol was introduced.

## Correctness and validation

- Baseline full validate: 44/44 Node tests, type/generated checks, browser suite passed before edits.
- Final full validate: **60/60 Node tests**, strict types, generated-file freshness, seven static subpath pages and existing worker/fallback/preview browser regressions passed. npm audit: zero reported vulnerabilities.
- New 16 Node regressions: 0/1/199/200/201/400/401/2001 occupied chunks; exact reconstruction; disconnected islands; enormous sparse gaps; negative XYZ; explicit empty RLE; final-block removal; unknown/high IDs; mutation without stale encoding; boundary-aligned and misaligned translation without source mutation; streamed Terrain parts; bad inputs; and execution of the generated Python writer for 201 chunks.
- Independent Avro validation and no-missing/no-duplicate checks run in both matrices. All final rows have zero oversized files, empty stored records, duplicate records or missing meaningful chunks.
- Existing corpus round-trips all 922 bundled schematics through the changed codec with IDs/positions/dimensions intact. Existing MC conversions and renderer/worker correctness remain covered.
- New actual-browser workflows cover all six tools: Placer negative XYZ export/reimport and padded partial dimensions through project serialization; Splitter full-map platform preservation/large component cap; Chunk Editor large sparse bounds and selection/inversion/download; real MCEdit → Converter forced-single producing a 200+1 ZIP; real Terrain generation producing 200+25 chunks, partial edges past 2048, shape-mask writing and combined negative/misaligned multi-zone export with active-zone restoration; Asset 0/90/180/270° rotations × unit/double/mirrored scales with exact world-coordinate comparisons and direct-encoder cap rejection.
- Browser hooks are test-only route injections. Production pages do not expose a testing API or import benchmark code. Relative local assets remain compatible with /Bloxd_Map_Editor/ and worker fallback. Actual Pages deployment has not been tested or claimed.

## Remaining limits / required in-game acceptance

1. **Sparse server behavior is the main open risk.** Test before deployment: exactly 200 meaningful chunks in one file; 201 across two; distant islands and large dimensions; a >200-tall column; both paste orders; repeated pastes; neighboring existing blocks; nonzero XYZ anchors; negative-source offsets; full-map platform preservation. Confirm omitted chunk records neither trigger rejection nor clear blocks written by another part. If unsupported, retain the strict limit but revise the optimization objective to compatible spatial/dense groups; ceil(N/200) cannot be guaranteed under a dense-box constraint.
2. Existing imports/conversions must still decode meaningful voxels; empty omission cannot make Minecraft dense NBT parsing or arbitrary transformations free. Single-zone Terrain streams encoded records, but multi-zone overlap resolution and both placers still accumulate meaningful chunk arrays. Large unique maps can exhaust browser memory. Guard failures abort; no partial export is presented as a complete map.
3. Chunk Editor has a 20,000-occupied-chunk safety limit and a preview face cap; large sparse bounds are allowed but a full large dense editing stress/retention study is not claimed. Core export fixture capacity is not proof that every renderer can display such a map.
4. Existing user-requested destructive edits, overlapping-instance priorities, converter mappings and Asset resampling semantics remain intentional; no promise to reverse a user's cut, scale-down collision, or Minecraft-to-Bloxd block mapping. Full-map Splitter packing bypasses platform detection precisely to preserve imported content.
5. Global byte-minimal packing, alternative 32³ grid-origin searches, selective remote chunk transfer, compressed cross-file deduplication and a new schematic format were not implemented. They are not needed to attain the proven file-count bound under the sparse-record model.
6. The repository reports allow_auto_merge=false. No automatic merge is enabled and no live deployment or in-game certification is claimed.

## Files and reproduction

- Shared policy/codec and integration: chunk-policy.js; schem_converter-core.js; schem_converter.js; schem_chunk.js; schem_placer.js; schem_splitter.js; asset_placer-core.js; asset_placer-ui.js; terrain_editor.js.
- Static loading, UI/help: all six tool HTML pages, index.html, hub.js; translated limit notes use the shared policy. No changes to src/voxel/, generated renderer code or worker architecture.
- Regressions: tests/chunk-packing.test.cjs, tests/chunk-packing-browser.mjs, tests/browser.mjs and existing codec/Chunk smoke/Placer parser test updates. avsc is test-only.
- Evidence: benchmarks/chunk-packing.mjs and results/chunk-packing-before.json / chunk-packing-after.json; browser integration.json; this report generator. Baseline core hash ${before.sourceSHA256}; final core ${after.sourceSHA256}; final policy ${after.policySHA256}.

~~~sh
npm ci
npm run validate
BENCH_REV=ccfa1ae BENCH_LABEL=before npm run bench:chunks
BENCH_LABEL=after npm run bench:chunks
npm run report:chunks
npm audit
~~~

Raw artifacts contain exact input hashes, per-case byte counts, memory observations and independent reconstruction diagnostics. BENCH_REV reads historical source without changing the working branch. The canonical filenames above are deliberate reproducible snapshots; use unique BENCH_LABEL values for exploratory reruns. report:chunks checks the canonical pair and final measured source hashes before writing this document.
`;
await fs.writeFile('docs/phase4-chunk-packing.md',report);console.log('Wrote Phase 4 report; 10 paired cases verified.');
