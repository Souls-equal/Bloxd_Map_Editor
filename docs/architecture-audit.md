# Architecture audit and decision record

Audit baseline: `f05314a193936d038a0245b76f6c076ec7d7dc98`, 2026-12-12. Written before application changes. Baseline artifacts: `benchmarks/results/legacy-{cpu,browser}.json`; verbatim legacy mesher in `benchmarks/legacy-append.js`.

## Repository inventory

The tracked repository has seven HTML entry points, eight stylesheets, eighteen JavaScript files (including a bundled engine), five Node test files, four JSON tables/manifests, 922 binary schematics, and build utilities. There is no package manifest, compile step, module loader or backend at baseline. All application sources and HTML dependency graphs were inspected; generated third-party bundles were identified/version-checked rather than manually audited as authored code. The existing binary corpus is format test data, not code. No source file migration is required to use the existing Pages branch/root deployment.

| Area | Architecture and bottlenecks |
|---|---|
| Hub/shell/welcome/sidebar | DOM/localStorage/iFrame navigation. No voxel processing. Keep separate from engine code. |
| Schem Placer | IIFE, `Map<string,Int32Array(32768)>`, 32³ chunks, X-major/Z-fast index `x*1024+y*32+z`. Main-thread Avro-like/RLE import/export, normalization, merge, transforms, cutting. One mesh/material per schematic, full cubes for every voxel except intra-chunk enclosed voxels. Accumulated JS number arrays converted and uploaded every three chunks **and again at completion**. Cancellation does not skip disposed jobs early. Large mesh prevents useful spatial frustum culling. |
| Asset Placer core/UI | Separate global classes but renderer/data/UI intertwined. Parser expands chunk arrays into `{x,y,z,id}` objects, library metadata/index with lazy loading, canvas hover previews. Renderer builds an occupancy grid (or numeric Set for huge bounds), skips enclosed cubes across boundaries but emits all faces of other cubes; exact-size GPU typed buffers. Clones are recentered/baked and use single-mesh metadata for selection. Cannot substitute a transform/chunk hierarchy without preserving these contracts. |
| Terrain Editor | ~417 KB source plus local Babylon 7.54.3 (~6.8 MB). Height/biome grid, detail chunks, procedural generation, undo/redo, JSON and binary export, lazy JSZip. `Map3D` already has chunk-local surface geometry, dirty rebuild scheduling, frozen/shared materials and fixed chunk matrices, frustum culling and in-place Y updates. Smooth/voxel modes, shadows and wireframe have distinct geometry contracts. Do **not** replace with a dense 3D voxel volume or generic greedy cubes. Terrain brush CPU/generation needs its own representative benchmark. |
| Chunk Editor | Uses converter's raw chunk parser; per-chunk selection plus column selection. Cross-boundary face culling already exists; single batched preview, 160,000-quad preview cap, JS arrays, face-to-chunk selection coloring metadata. Four geometry vertices but six color vertices per quad are allocated and indexed by selection code; changing this requires coordinated fixes. Export independent of preview cap. |
| Converter | DOM/Babylon UI and DOM-independent CommonJS/browser core; NBT, gzip `DecompressionStream`, Sponge/MCEdit/Litematic, mappings, Z mirror, chunk/RLE output. Chunked data already avoids a monolithic dense volume. Preview uses exposed faces but global arrays, progressive work and face cap. Synchronous format processing is CPU-bound. |
| Splitter | Independent binary codec, flattened string-key voxel map and connected-component/unit logic, merge/absorb/platform operations. Preview preallocates full-cube buffers and retains per-vertex unit indices for highlight/picking. Potentially memory-bound even though work is frame-budgeted. Greedy rectangles cannot span unit IDs without breaking interactions. |
| Shared | `block_colors.js` shared palette, `schem_converter-core.js` shared by Converter/Chunk Editor, but multiple independent binary codecs. Different normalization/offset semantics mean consolidating codecs without corpus parity tests is unsafe. `sw.js` network-first code/data SWR and `app-cache.js` registration. |

All 22 baseline Node tests pass. Tests cover previews, real schematic import, split/export and chunk selection using VM/DOM stubs; none measure actual WebGL, terrain brush behavior, or all source formats.

## Rendering investigation

These are mostly **batched** renderers, not a million independent scene objects. Schem Placer baseline browser results confirm **one geometry draw call**, even at one million stored voxels. Instancing cubes would not eliminate hidden faces and would worsen geometry throughput relative to surface meshing. Materials use vertex colors with standard lighting; shadows/wireframe add passes in terrain. Engine frustum culling exists, but a single schematic AABB is too coarse. Mesh lifecycle uses `dispose`, but Placer creates a fresh material per rebuild and disposes meshes without disposing materials. Shader compilation is warmed before frame measurements.

At 1M solid stored voxels the baseline emits 221,312 cubes / 2,655,744 triangles, needs 244,328,448 bytes of final vertex/index data, and uploads ~3.63 GB cumulatively. This is unnecessary GPU bandwidth/vertex work and memory, not evidence that JavaScript arithmetic itself is the fundamental limitation. CPU number-array allocation and conversion also dominate meshing. The browser's heap figure is approximate, not GPU memory or whole-process RSS. Geometry buffer byte counts are exact logical payloads, not measured driver allocations.

## Technology evaluation / ADR-001

| Option | Compatibility, Pages and complexity | Decision |
|---|---|---|
| TypeScript | Compiles to static JS, no browser overhead, typed chunk/geometry interfaces; same runtime speed as equivalent JS. Generated output can be committed for legacy Pages. | Adopt for new shared processing/rendering modules; retain existing entry points and legacy tools incrementally, not a cosmetic whole-source conversion. |
| React | Static hosting works, but adds reconciliation/UI state migration and does not accelerate meshing/GPU work. Existing DOM UI extensive. | Do not introduce without a UI requirement. |
| Three.js | Maintained WebGL2/WebGPU renderers; static hosting viable. Would require replacing Babylon cameras, picking, scene graph/materials, shadows, gizmos and geometry winding. No measured engine overhead problem. | Not selected; compare on equivalent surface geometry before any engine rewrite. |
| Babylon.js | Already integrated throughout, local 7.54.3 available. Built-in bounds/frustum/picking/typed vertex buffers, WebGL2 with WebGL1 fallback in this bundle. | Retain/pin local existing engine to eliminate unpinned CDN variability. Updating engine major version is a separate compatibility task. |
| Native TS/Workers | Transferable geometry, no cross-origin isolation requirement; bounded per-chunk work, browser fallback possible. Avoid copying entire scenes. Worker transfer cost can dominate tiny jobs. | First optimize algorithms and measure; add a bounded single-worker processing path where useful. |
| Rust/WASM | Strong memory-safety, linear-memory typed algorithms/SIMD; own compilation/toolchain, JS/WASM palette and buffer ownership boundary, memory growth/copy overhead. Static `.wasm` works on Pages with correct MIME/fallback instantiation. | Defer until profiling optimized meshing/codec justifies it. No WASM interoperability tests claimed because none is shipped. |
| C++/Emscripten WASM | Same algorithm/linear-memory advantages, mature libraries, higher ownership/undefined-behavior burden, glue/runtime costs. Pthreads require COOP/COEP not configurable as ordinary Pages response headers. | Not selected; do not add both C++ and Rust. |
| WebGL2 | Available across broad modern browser/device configurations, local Babylon supports it. Bottlenecks here are excessive geometry/CPU allocation. | Default, keep engine fallback. |
| WebGPU | Potential compute and submission advantages; OS/GPU/driver support still differs even where browser API ships. Requires secure context; static Pages works, but feature detect and handle adapter/device failure. Software-GPU data cannot establish real device gains. | Do not enable by default without a real-hardware A/B test. Keep WebGL path. |

Official documentation consulted: [Babylon optimization guide](https://github.com/BabylonJS/Documentation/blob/master/content/features/featuresDeepDive/scene/optimize_your_scene.md), engine source bundled in the repository (`VertexData.CreateBox`, `applyToMesh`, `Mesh` disposal), [GPUWeb implementation status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status). Browser support is device-specific; do not infer support from browser name alone.

## Incremental implementation boundaries

1. Introduce DOM/engine-independent typed chunk interfaces and same-ID, directional greedy meshing with six-neighbor seam culling. Keep IDs and coordinates lossless; no format change. Geometry uses Babylon's left-handed winding.
2. Integrate chunk-local uploads and cancellation into Schem Placer first; preserve synchronous group creation and metadata/picking contracts. Use shared per-instance materials disposed with their owner.
3. Use the same surface core for Asset Placer, but combine chunk output into its existing single-mesh template contract to preserve cloning, pivot baking and selection. No undocumented change to terrain or unit picking.
4. Bound worker work and memory, transfer output, retain synchronous fallback. No SharedArrayBuffer or service required.
5. Leave non-migrated tools intact and document their remaining bottlenecks. Do not claim a complete whole-suite migration or large-map performance from a single solid fixture.

## Baseline procedure and limitations

`npm run bench:cpu -- legacy`: fresh Node process per case, recorded Node/CPU metadata, 10k/100k/1M/5M dense cuboids plus small/medium alternating-color and checkerboard scenes. Test input generation, existing codec encode/parse, exact old meshing+final conversion, one original chunk build, heap/ArrayBuffer/RSS separately. Single cold sample, no statistical speedup claim. CPU remesh sample is one chunk, not the old UI's full-instance edit time.

`npm run bench:browser -- legacy`: Chromium 131.0.6778.0 / WebGL2 SwiftShader, 800×600, static full-scene camera, 15 warmup then 90 rAF frames. Measures initial geometry+upload, frame cadence, CPU scene render duration, actual draw calls and active index count. Initial page/network download excluded. The original Placer's repeated-upload behavior is replicated. Headless software GPU is **not representative of desktop/mobile FPS**. Browser 5M legacy run skipped after CPU 5M failed with `RangeError: Invalid array length`; no invented value. CPU baseline 5M failure preserved in JSON. Very large fragmented scenes excluded because output size itself becomes impractical. Live Pages URL cannot be fetched from this sandbox's network allowlist; GitHub Pages API confirms current `main` root legacy deployment is built. Branch changes are not deployed until merged; verification must distinguish this.

## Follow-up ADR-002 — actual application versus isolated meshing

End-to-end queue measurements after the first surface integration exposed two additional costs not visible in a geometry-only benchmark:

- The existing 300×300-cell wireframe ground grid submits 180,000 triangles even for an empty scene. With the application's MSAA/preserve-buffer settings it dominated SwiftShader. Both placers now use a separate derivative-based grid adapter rendering the same square/diagonal unit pattern on two triangles; unavailable derivatives retain the original path. Pixel anti-aliasing/lighting and distant-line fading change slightly, explicitly justified to eliminate the unrelated geometry bottleneck while retaining reference-grid visibility/picking behavior (grid remains non-pickable).
- Dispatching only one worker chunk on each animation frame makes CPU meshing wait for a slow GPU. The final queue dispatches its next bounded job from the completed worker message via a microtask, without building a backlog. Fallback work still respects the frame budget at chunk granularity. Cancellation terminates stale worker computation and releases references, rather than merely ignoring messages.

`benchmarks/grid.mjs` isolates grid geometry with application engine settings; `benchmarks/application.mjs` exercises the actual page/queue with both real and blocked workers. The final report deliberately distinguishes those results from the isolated antialias-off voxel renderer A/B.

The Chunk Editor's real-browser import also exposed `new LinesMesh(name, lines, scene)` passing a lines array as the scene. This is replaced by the documented line-system builder with explicit endpoint pairs, preserving wireframes and selection. Its color buffer/selection stride now matches four geometry vertices per quad instead of six. Existing VM stubs had masked the constructor problem; the smoke-test builder now checks endpoint-pair shape and browser integration verifies import/selection against the real engine.
