import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const read=async file=>JSON.parse(await fs.readFile(`benchmarks/results/${file}.json`,'utf8'));
const b=await read('global-matched-before'),a=await read('global-after');
const libraryBefore=(await read('global-library-before')).cases[0],libraryAfter=(await read('global-library-after')).cases[0];
for(const label of ['advanced-global-phase3-entry','advanced-global-phase3-final']){const r=await read(label);assert.equal(r.results.length,14);for(const x of r.results){assert.ok(!x.error);assert.deepEqual(x.errors,[]);}}
for(const r of [b,a]){assert.equal(r.cases.length,43);assert.equal(r.cases.filter(c=>c.skipped).length,1);assert.equal(r.cases.filter(c=>c.error).length,0);}
for(const file of ['benchmarks/global-page.js','benchmarks/global-instrument.mjs','benchmarks/profile-tools.js'])assert.equal(a.sourceFiles[file],b.sourceFiles[file],`matched protocol ${file}`);
const find=(r,kind,name)=>r.cases.find(c=>c.kind===kind&&c.name===name),mean=(xs,key)=>xs.reduce((n,x)=>n+x[key],0)/xs.length;
const f=n=>n.toFixed(1),mb=n=>(n/1e6).toFixed(3),pair=(x,y)=>`${f(x)} → ${f(y)}`;
const table=(heads,rows)=>'| '+heads.join(' | ')+' |\n| '+heads.map(()=>'---').join(' | ')+' |\n'+rows.map(r=>'| '+r.join(' | ')+' |').join('\n')+'\n';
const loads=a.cases.filter(c=>c.kind==='load'&&!c.skipped).map(c=>({name:c.name,b:find(b,'load',c.name).result,a:c.result}));
let doc=`# Phase 3 — Global profiling, stress testing and targeted fixes

## Baseline and execution stages

Baseline **\`f79f22383ebd90142f429b0617331f9f18bd35f0\`**, the merge commit of PR #21, is present in main and is an ancestor of this work. At entry HEAD was 4797828 with a clean tree; verification showed #21 was actually still open. After explicit user approval it was merged, then the existing fixed session branch was fast-forwarded to merged main. No changes were discarded and no Phase 1/2 optimizations were recreated.

Before production edits, \`npm ci\`, the complete existing 41-test/type/generated/browser validation, and all 14 cases of the existing advanced placer benchmark passed. Global profiling then covered seven startup pages; dense/sparse/fragmented/mixed/real-file loads in four tools; Terrain generation/brushes/rebuilds; two Asset complexity classes through 1,000 instances; and whole-hub switching/recreation. The [baseline diagnosis](phase3-bottlenecks.md) was written **before** implementing the selected fixes.

The first exploratory runs hit software-renderer time budgets; partial checkpoints are preserved. An initial picking probe used stale world matrices, and nominal Terrain 64/128 resolutions were clamped by existing code to 256. These are documented harness errors/constraints, **not production improvements**. Final comparisons below use:

- \`global-matched-before.json\`: historical production files from baseline served by test-only routes, with the final same profiling helpers. The run resumed after a command was interrupted; resume requires identical source/protocol hashes and preserves completed cases.
- \`global-after.json\`: final production files and identical profiling helper hashes.
- Each matrix has **42 successful cases and one explicit safety skip** (million-voxel Splitter baseline). That is 7 startup + 31 load/workflow + 1 Terrain session + 2 Asset scaling sessions + 1 hub lifecycle session. A scaling/session case contains many operations/counts; it is not just one frame.
- \`advanced-global-phase3-entry.json\` and \`advanced-global-phase3-final.json\`: the existing six seeded workloads plus house001 through both placers, before/after. These preserve their separate Phase 2 procedure and are not mixed numerically with the new global sampler.

Matched source fingerprints: before \`${b.sourceSHA256}\`; after \`${a.sourceSHA256}\`. Per-file hashes are in each JSON. Test hooks instrument constructors/build slices and expose private UI functions **only in served benchmark copies**, never in production HTML. BENCH_REV does not reset or edit the working tree.

## Environment and methodology

- Browser: **${a.browser}**; ${a.platform}; ${a.cpu}, ${a.logicalCPUs} logical CPUs.
- Renderer: ${find(a,'startup','asset').capabilities.renderer}; WebGL ${find(a,'startup','asset').capabilities.webgl}. **SwiftShader software rendering, not real hardware acceleration.** No GPU device is exposed at /dev/dri; no native GPU or Firefox run is claimed.
- Application engine settings are retained, with controlled 384×256 workload render targets and a 1000×750 DOM viewport. Startup initially uses the real page canvas dimensions. Cold isolated browser contexts use local static files under /Bloxd_Map_Editor/, with service workers blocked for reproducibility. This does not measure internet download, production compression/CDN/cache behavior or live Pages performance.
- Startup proxy is navigation until tool globals/controls exist; it is **not standardized TTI**. Navigation, script resource sizes/durations, engine constructor timestamps/durations, initial memory and idle-render counts are recorded separately. Constructor time is not the entire first-pixel pipeline. Asset startup awaits library metadata readiness; library entries remain metadata-only until placed.
- Inputs: house001's actual .bloxdschem; shared deterministic dense 10k/100k/1M fixtures; seeded random fragments, rooms, partial and isolated worlds. The unchanged advanced matrix adds adjacent multi-material and terrain-caves workloads. Converter receives valid generated MCEdit NBT with the same shape (occupied input cells mapped to Minecraft stone), not an unsupported .bloxdschem input. File preparation is excluded from import timing; standalone parser/conversion CPU/wall samples are separate.
- \`geometryReadyMs\` / load time is import through queue drain, polled every 10 ms. \`visualSubmitMs\` includes an explicit next-frame scene render; **neither measures GPU completion nor physical display latency**. Build slice CPU includes upload/bounds CPU within that function. Submitted bytes are vertex/index payload estimates (Splitter's typed buffers are exact payload byte lengths), not measured GPU bus traffic.
- Moving/rotating/zooming the camera records raw cadence samples, median, p90/p95/p99/max, >50/>100 ms counts, mean scene submission time, draws and active indices. Workload sequences have 11 intervals (7 in short overview); their p99 is effectively the sample maximum, not a statistically reliable tail estimate. These are reproducible diagnostics, not universal FPS guarantees or confidence intervals.

## Startup and initial loading

Local script sizes include benchmark-instrumentation overhead. Most tool JS payload is the existing shared engine; the hub already lazily mounts tools.

`;
doc+=table(['Page','Controls-ready proxy ms (before → after)','Engine constructor ms','Loaded JS MB (before → after)','Library entries / initial logical GPU MB'],a.cases.filter(c=>c.kind==='startup').map(c=>{const old=find(b,'startup',c.name);return[c.name,pair(old.controlsReadyProxyMs,c.controlsReadyProxyMs),c.metrics.engineInit.map(v=>f(v.ms)).join(', ')||'no renderer',`${mb(old.resources.reduce((n,v)=>n+v.decodedBytes,0))} → ${mb(c.resources.reduce((n,v)=>n+v.decodedBytes,0))}`,`${c.libraryEntries??'—'} / ${c.memory?mb(c.memory.gpuLogicalBufferCapacityBytes):'—'}`];}));
doc+=`
A separate Asset startup probe records navigation-to-library-metadata-ready at **${pair(libraryBefore.libraryReadyProxyMs,libraryAfter.libraryReadyProxyMs)} ms** (global-library-before/after.json); this includes page initialization, not just network transfer. Listing metadata does not decode every schematic.

No startup architecture was changed. Variation here is noise/local scheduling, not a claimed speedup. Uncompressed repository engine file size is ${(await fs.stat('terrain_editor_babylon.min.js')).size.toLocaleString('en-US')} bytes. The other tool modules are already separate; splitting/replacing the engine is not justified by a ~30–80 ms constructor alone. Terrain starts in its existing 2D view (its hidden 3D view intentionally defers geometry); Splitter already idles dirty-only. No silent reduction of quality or draw distance was shipped.

## Large schematic performance — all four import/preview paths

Times are wall ms; each standalone parse sample is separate from the actual import and may warm code. Parser time must not be subtracted as if it were an exact component of the later sample. CPU data processing/generation stage samples and worker input/output/timing remain in JSON.

`;
doc+=table(['Tool/workload','Voxels','Parse/conversion ms before → after','Load/queue-ready ms before → after','Visual-submit ms before → after'],loads.map(x=>[x.name,x.a.storedVoxels,pair(x.b.parse.totalMs,x.a.parse.totalMs),pair(x.b.initial.geometryReadyMs,x.a.initial.geometryReadyMs),pair(x.b.initial.visualSubmitMs,x.a.initial.visualSubmitMs)]));
doc+=`
**Safety skip:** Splitter's original million-voxel staging would reserve approximately 1.2 GB before string-map and other allocations. It was not run in the paired matrix. This is not a successful 1M Splitter result; 100k is its paired dense stress case. Existing face/preview caps in the other tools remain unchanged. Schem/Chunk/Converter all completed 1M imports.

### Targeted Splitter improvements

The original preview emits separated 0.95-size full cubes for non-enclosed blocks. That appearance, per-unit ownership, cube order, normals, colors, picking, detection and export data remain unchanged; this is not a greedy-meshing migration.

1. A **budgeted visibility-scan phase** records only cubes already eligible under the old six-neighbor test. Staging arrays are allocated for those emitted cubes, rather than every stored voxel. Both scan/build phases cancel when a new preview replaces the old one.
2. Checkpoints still occur every 512 records, but an upload occurs only **when yielding a build time slice**, plus the final upload—not at every checkpoint with time still left. Progressive previews remain enabled.
3. Replacing the private preview releases its owned material as well as mesh/buffers. Converter uses the same ownership correction.

`;
doc+=table(['Workload','Preview build CPU ms','VertexData applications','Cumulative submitted MB','Retained typed geometry MB'],loads.filter(x=>x.name.startsWith('splitter/')).map(x=>[x.name.split('/')[1],pair(x.b.initial.stages.previewGeometry.cpuMs,x.a.initial.stages.previewGeometry.cpuMs),`${x.b.initial.uploadCalls} → ${x.a.initial.uploadCalls}`,`${mb(x.b.initial.uploadBytes)} → ${mb(x.a.initial.uploadBytes)}`,`${mb(x.b.stable.cpuGeometryArrayBufferBytes)} → ${mb(x.a.stable.cpuGeometryArrayBufferBytes)}`]));
const solid=loads.find(x=>x.name==='splitter/solid100k');
doc+=`
Dense 100k: load time ${pair(solid.b.initial.totalMs,solid.a.initial.totalMs)} ms; ${f(100*(1-solid.a.initial.totalMs/solid.b.initial.totalMs))}% lower in these single runs. Typed geometry retention falls ${f(100*(1-solid.a.stable.cpuGeometryArrayBufferBytes/solid.b.stable.cpuGeometryArrayBufferBytes))}%. Final triangles and final logical GPU geometry are unchanged; the savings are allocation capacity, repeated upload/bounds work and lifecycle ownership. Sparse isolated worlds show little/no gain and may regress slightly from the additional scan phase; no universal speedup is claimed.

## Rendering distributions and scene complexity

After-run camera statistics. Full before/after raw distributions, including individual spikes, are in the paired JSON. No rendering algorithm was changed, so rasterization improvements are not claimed.

`;
doc+=table(['Tool/workload','Median / p95 / max ms','Frames >50 / >100 ms','Observed FPS','Draw calls / active indices'],loads.map(x=>{const m=x.a.movement;return[x.name,[m.medianMs,m.p95Ms,m.maxMs].map(f).join(' / '),`${m.over50ms}/${m.over100ms} of ${m.count}`,f(m.observedFPS),`${m.drawCalls.join('–')} / ${m.activeIndices.join('–')}`];}));
doc+=`
Both placers retain the Phase 1 analytic reference grid, shared meshing and existing culling. Chunk selection wireframes are still real lines. These data demonstrate that lower import cost does **not** automatically improve steady camera rasterization. SwiftShader turns GPU-style work into CPU raster/driver work; this does not prove a real hardware GPU bottleneck or justify a new graphics backend.

## Editing and Terrain session

Schem operations alternate six local placements/removals; Chunk operations deselect/reselect all three times; Splitter uses actual detect/split and unit selection. Converter imports/rebuilds but has no voxel-edit brush. Per-tool controls are not replaced by a synthetic common editing model.

`;
doc+=table(['Tool/workload','Mean operation/queue wall ms before → after','Mean visual-submit ms before → after'],loads.filter(x=>['schem','chunk'].includes(x.name.split('/')[0])).map(x=>[x.name,pair(mean(x.b.operations,'totalMs'),mean(x.a.operations,'totalMs')),pair(mean(x.b.operations,'visualSubmitMs'),mean(x.a.operations,'visualSubmitMs'))]));
const terrain=find(a,'terrain','grid-and-brush').result[0],tb=find(b,'terrain','grid-and-brush').result[0];
doc+=`
Terrain uses the real public generator/Map3D, actual enforced **${terrain.actualGrid.join('×')}** cells, a seeded flat generated map and eight region brushes; two subsequent full rebuilds check resource stability. The earlier nominal 64/128 exploratory cases were clamped by production code and are excluded as resolution scaling evidence. Config quality constraints and existing undo/detail systems were not changed.

`;
doc+=table(['Metric','Before','After'],[
 ['Grid processing wall ms',f(tb.processing.totalMs),f(terrain.processing.totalMs)],
 ['3D rebuild queue-ready / visual-submit ms',`${f(tb.initial.geometryReadyMs)} / ${f(tb.initial.visualSubmitMs)}`,`${f(terrain.initial.geometryReadyMs)} / ${f(terrain.initial.visualSubmitMs)}`],
 ['Camera median / p95 / max ms',[tb.movement.medianMs,tb.movement.p95Ms,tb.movement.maxMs].map(f).join(' / '),[terrain.movement.medianMs,terrain.movement.p95Ms,terrain.movement.maxMs].map(f).join(' / ')],
 ['Mean local brush queue wall / visual-submit ms',`${f(mean(tb.edits,'totalMs'))} / ${f(mean(tb.edits,'visualSubmitMs'))}`,`${f(mean(terrain.edits,'totalMs'))} / ${f(mean(terrain.edits,'visualSubmitMs'))}`],
 ['Retained scene geometries/materials after rebuilds',tb.lifecycle.map(m=>`${m.geometries}/${m.materials}`).join(', '),terrain.lifecycle.map(m=>`${m.geometries}/${m.materials}`).join(', ')],
]);
doc+=`
Terrain is unchanged; differences are run-to-run variation, not a performance claim. Cold shader/shadow work can dominate a rendered update even when the local region CPU edit is short. Existing Schem worker diagnostics remain enabled in the global load records; no new worker queues or communication formats were introduced.

## Asset instance scaling

Two classes: a two-voxel simple asset (fixture key solid10k is reduced to two voxels **only in this explicitly labelled asset test**) and the seeded 8,791-voxel random-fragment asset. Counts are 1, 12, 48, 100, 250, 500, 1,000. Creation times are **additional** instances since the preceding count. CPU time excludes deferred Explorer DOM/render work. Up to 48 assets are moved, rotated and scaled at each step, with transforms settled before five exact-ray picking calls.

Capacity uses a separately labelled **350-unit local camera far plane**; this is a test condition, not a shipped application draw-distance change. Simple overview also runs at 1,000; complex full overview is capped at 12 to avoid unbounded software raster time. Broad/default-view exploratory saturation at 500 (~12.34 s mean frame; 161–169 draws; 42–44M indices) is retained in global-supplement-before, but its stale-transform picking results are excluded. Do not compare those broad-view times with bounded-capacity times as an optimization.

`;
for(const name of ['solid10k','random-fragments']){
 const old=find(b,'assetStress',name).result,now=find(a,'assetStress',name).result;
 doc+=`### ${name==='solid10k'?'Simple two-voxel':'Complex random-fragment'} asset\n\n`;
 doc+=table(['Count','Additional creation CPU ms before → after','5 picks CPU ms before → after','Camera median / p95 / max ms after','Draws after','Logical GPU MB / geometries after'],now.results.map((v,i)=>{const x=old.results[i];return[v.count,pair(x.creation.actionCpuMs,v.creation.actionCpuMs),pair(x.operations.picking.actionCpuMs,v.operations.picking.actionCpuMs),[v.movement.medianMs,v.movement.p95Ms,v.movement.maxMs].map(f).join(' / '),v.movement.drawCalls.join('–'),`${mb(v.memory.gpuLogicalBufferCapacityBytes)} / ${v.memory.geometries}`];}));
 doc+=`\nAt 1,000 instances: cold/warm same-instance selection ${f(now.results.at(-1).operations.select.actionCpuMs)}/${f(now.results.at(-1).operations.warmSelect.actionCpuMs)} ms CPU; removing all instances ${f(now.deletion.actionCpuMs)} ms CPU. Selection bounds are created after the first memory snapshot, accounting for a small one-time buffer/geometry increase at the next count; this is not per-instance geometry duplication.\n\n`;
}
doc+=`
Asset production code is unchanged. Geometry sharing is stable, but per-mesh traversal, exact picking, draw calls and visible triangle load still matter. Software data alone does not justify replacing the ordinary Mesh architecture, changing pivots/selection, or introducing hardware instancing/LOD. The existing bounded edge cache avoids repeated same-mesh edge extraction; alternating/invalidated highlights remain expensive as Phase 2 documented.

## Memory stability and ownership

Categories are kept distinct:

- Authoritative voxel typed buffers; retained geometry typed-array buffer capacity; CPU JS geometry **element counts**, not guessed bytes; approximate browser heap; and logical GPU buffer capacities are separate fields. Converter retains JS-number geometry arrays and loaded conversion results—typed-array bytes of zero does **not** mean zero CPU geometry memory.
- CPU geometry does not enumerate all maps, string keys, object caches, staging/highlight ownership or total process memory. A retained subarray is counted by its complete backing ArrayBuffer, which exposed Splitter's oversized tails. Logical GPU capacities exclude textures, MSAA/depth/render targets, driver copies/alignment and physical VRAM.
- Selection edge buffers are measured separately by the shared Phase 2 helper. Template buffer payload is a subset, not bytes to add twice. No actual VRAM measurement is claimed.
- Memory sampling is resource-accounting plus rough browser heap, not a heap-retainer graph. Forced GC is used **only** for the hub teardown diagnostic, not to claim ordinary user heap instantly shrinks. Complete document replacement differs from intentionally retaining inactive tools.

### Repeated import materials

Numbers across three reloads of house001:

`;
doc+=table(['Tool','Before material counts','After material counts','After geometry counts'],['schem','chunk','converter','splitter'].map(tool=>{const x=loads.find(x=>x.name===tool+'/house001');return[tool,x.b.lifecycle.map(v=>v.memory.materials).join(' → '),x.a.lifecycle.map(v=>v.memory.materials).join(' → '),x.a.lifecycle.map(v=>v.memory.geometries).join(' → ')];}));
doc+=`
Converter intentionally retains loaded files/results for its existing list and mapping workflow; growth in those source grids is not fixed by disposing a preview material and is not labelled a leak. Splitter's single preview material now has explicit ownership. Schem and Chunk Editor already had stable disposal and were left alone.

### Twelve creation/deletion cycles (100 assets/cycle)

`;
doc+=table(['Asset','Cycle 1 geometries/materials/DOM','Cycle 12 geometries/materials/DOM','Logical MB cycle 1 → 12','Retained highlight entries'],['solid10k','random-fragments'].map(name=>{const x=find(a,'assetStress',name).result.cycles,p=x[0],q=x.at(-1);return[name,`${p.geometries}/${p.materials}/${p.domNodes}`,`${q.geometries}/${q.materials}/${q.domNodes}`,`${mb(p.gpuLogicalBufferCapacityBytes)} → ${mb(q.gpuLogicalBufferCapacityBytes)}`,q.highlightEntries];}));
doc+=`
Hidden raw/centered templates and a selection-bounds helper intentionally remain cached; per-instance geometry/material buffers do not accumulate. UI updates are frame-coalesced and can be pending immediately after a synchronous mutation; teardown snapshots wait for display frames. These bounded sessions are not proof of hour-long or cross-browser stability.

### Hub switching and document recreation (forced GC diagnostic)

All six tools are mounted once, then visited for three complete rounds. Their mounted state is intentionally preserved. Reloading the hub destroys their contexts.

`;
doc+=table(['Step','DOM nodes','Event listeners','Used JS heap MB','Workers created / closed'],find(a,'lifecycle','tool-switch-and-contexts').samples.map(s=>[s.round!==undefined?'switch round '+s.round:'recreate '+s.recreate,s.dom.nodes,s.dom.jsEventListeners,mb(s.heap.usedSize),`${s.workers}/${s.closedWorkers}`]));
doc+=`
DOM/listener/heap plateaus and worker closure show no expanding cross-tool leak within this test window. Browser documents/frame metadata may remain cached even after their content is released; the counters are not an assertion that every browser allocation returned to the OS. No event-listener, iframe-lifecycle or worker refactor was justified.

## Regression tests and compatibility

- \`npm run validate\`: **44 Node tests**, including the 922-file codec corpus, strict types/generated freshness, seven static entry pages, real worker/fallback edit regressions, and real-browser preview lifecycle checks.
- New Node tests compare Splitter positions/normals/indices/colors/unit IDs with the legacy separated-cube oracle, including enclosed, negative, disconnected and mixed-material blocks; highlight/deselect and ray picking; scan/build cancellation; exact emitted-buffer capacity; one upload for an ample-budget build; repeated private-material disposal without touching an unrelated material.
- New Chromium tests reload each affected tool five times, assert flat geometry/material counts, render the compact staging geometry, exercise actual detect/split/highlight and replace pending previews. Converter's loaded-result workflow remains intact.
- Complete unchanged advanced placer matrix rerun after the two preview-only production changes. WebGL1 reference-grid fallback and blocked-worker fallback remain covered. All six tools and seven pages, existing formats, local assets, controls, Pages subpath and compiled TS/worker contracts are retained.
- No runtime dependencies, languages, graphics backend, renderer architecture or generalized caching system were added. No deployment is claimed verified: these are local subpath tests, not live GitHub Pages testing.

## Reproduce

\`\`\`bash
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
\`\`\`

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
`;
await fs.writeFile('docs/phase3-global-results.md',doc);
console.log('Wrote docs/phase3-global-results.md from 42-pass/1-skip matched matrices.');
