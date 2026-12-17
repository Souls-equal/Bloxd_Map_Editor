# Local Bloxd textures and reference-editor study

## What is included

The six tools load `block-texture-map.js` and `block-textures.js` locally. The default-on **Textures : ON / OFF** button (bottom right) switches back to the existing colors, without rebuilding geometry or changing any blocks. The choice persists in `localStorage` (`bloxdTools.textures`). The atlas request includes its content hash, and changed entry scripts have versioned URLs to avoid retaining an old code/image combination in browser caches. Unit-detection colors in Splitter are easier to distinguish with textures off; selection dimming remains available with textures on.

380 block IDs (including metadata variants) are mapped: common ground/stone, grass with distinct top/side/bottom, ores including Moonstone, wood/logs/leaves, bricks, wool, concrete and colored planks/clay, compressed messy stones, selected slabs and trapdoors. Metadata variants reuse their verified base artwork. `assets/bloxd-textures/manifest.json` is the exact list. **Unmapped IDs remain colored**. Missing/failed atlas loading also leaves a usable colored preview, now explicitly marked **Textures indisponibles / unavailable** rather than silently showing an apparently active texture mode.

This is preview-only. Import/export formats, coordinates, project files, ores, packing, and the **200 air-inclusive spatial chunk limit** are unchanged. No image data is inserted into exported schematics.

Terrain coverage:

- Coarse **voxel** surface and skirts: representative block from each cell's configured biome palette, projected at world-block scale.
- 1:1 detail overlay: textures in both voxel and smooth modes, one material ID per emitted triangle, not an interpolated atlas index across biomes.
- Coarse **smooth** surface stays colored. Its vertices are shared across biome boundaries; introducing per-biome tile IDs would interpolate invalid atlas slots or require additional geometry. Preserving the compact smooth mesh is intentional.
- Terrain previews remain heightfield approximations. Coarse skirts use the surface block, not a fully reconstructed underground section. Palette choices/boundary blending are not an exact preview of every exported block; water remains the existing separate renderer. Underground ores are exported as before, not revealed by a new underground viewer.

## Grass default: Overgrown Grass Block

New plain-biome palettes and empty/unknown-block fallbacks use **Overgrown Grass Block**, ID **3071**, in both JavaScript and generated Python exports. Existing saved palettes explicitly containing `Grass Block` and imported schematics keep their original name/ID **4**; there is no global ID remapping. The atlas uses the verified existing `grass_top` image on all six faces for Overgrown grass, rather than the dirt/grass side of ordinary Grass Block. No new PNG or GPU allocation is required.

The name is present in the official [Bloxdy/code-api block list](https://github.com/Bloxdy/code-api/blob/main/BLOCK_NAMES.txt). The numeric ID and `grass_top` texture association were checked against the public data entry [Overgrown Grass Block at pinned revision 9cea99d](https://github.com/imu31465/Bloxd-Data/blob/9cea99d9d6e765b1a55ae220c7288e2bc39fa90b/entries/03071_Overgrown%20Grass%20Block.json); other established IDs in that collection match this repository's table. This is registry evidence, not a new live in-game import verification.

Regression tests cover exact exported ID 3071, empty palette fallback, explicit legacy ID 4 and save/load preservation, generated Python with/without the name in an external table, and textured biome surfaces/detail modes.

## Follow-up: visible flat-color report

The original integration was incomplete. In the actual library `house001`, the 4,780 **Super Compressed Messy Stone** blocks forming much of the roof were unmapped, as were several slabs/trapdoors and their rotated/top metadata IDs. These now use verified upstream artwork; more than 99% of that fixture's stored non-air IDs are mapped. This is an ID-coverage assertion, not a percentage of screen pixels or universal catalog coverage. Preview geometry still treats non-air blocks as opaque cubes: this does not implement true slab/trapdoor shapes or orientation.

Asset Placer's **dense terrain surface** (>60,000 input blocks) and **streamed heightmap surface** were separate paths, not the asset-template mesher. They previously retained only colors. Both now receive their actual per-column block IDs, repeat coordinates and the shared atlas plugin, without changing geometry, picking, import or export data. Water keeps its separate existing transparent material.

A reproduction with the merged files did show textures on supported placed blocks and the visible voxel Terrain Editor surface. Therefore this follow-up does **not** claim to have reproduced every surface being flat on the reporter's browser, nor that cache is the proven cause. Explicit ON/OFF/loading/failure state and content-versioned requests make that remaining distinction observable. Coarse smooth terrain remains the documented unsupported mode above.

Tests now activate **house001 through the real library card and canvas placement**, then compare the actual application framebuffer ON/OFF/ON. They also import dense/streamed terrain and click the real Terrain Editor 3D view. Uniform-stone surfaces must contain spatial texel detail rather than only a different flat color. The capture reads immediately after rendering (normal canvases do not preserve drawing buffers), waits for image/shader readiness, and derives Terrain Editor block scale from its actual adaptive grid metadata rather than assuming the requested resolution is used.

## Findings from the requested reference

Studied [B-World-Making-studio at d487942](https://github.com/EPICOO00000/B-World-Making-studio/tree/d487942c7cc999e91a6301f98523181915a6afef): `lib/assets.js`, `lib/world.js`, `lib/render-dist.js` and its provenance notice.

Useful principles adopted independently:

- Cache and reuse texture/material resources.
- Nearest-neighbor pixel-art sampling and block-face-aware mapping.
- Keep texture data local and separate from editable world data.

Not adopted:

- A new Three.js renderer/instancing layer: the reference batches instances by block type, removes completely enclosed cubes, and rebuilds its world batches on edits. This repository already has a shared chunk mesher, greedy same-ID face merging, worker coalescing and localized invalidation. Replacing these with cube instances would increase geometry for solid structures and undo previous work.
- The reference's optimized mode substitutes flat colors for textures. Here the two are switchable, but textures also work on existing greedy faces.
- Vertex-collapse render-distance clipping: collapsing out-of-range vertices can distort triangles crossing the boundary. Keep existing chunk-level culling instead.
- No reference application code or bundled media was copied. The upstream texture collection was downloaded directly, pinned and hash-verified. Neither inspected repository supplies a blanket artwork license; see [the rights/provenance notice](../assets/bloxd-textures/NOTICE.md).

## Implementation / costs

`BloxdTextures` installs a Babylon 7.54.3 `MaterialPluginBase` on each existing voxel material. Each scene shares **one 1024×512 atlas**, 11,905 bytes as PNG (2 MiB logical RGBA8 texels, excluding driver overhead). Originals total 22,462 bytes; browsers request only the atlas, not the 181 individual PNGs or the manifest.

Reserved standard `uv5`/`uv6` attributes store repeat coordinates, tile index (zero = original colors), and baseline color luminance (standard UV sets survive Babylon 7 geometry copying; a custom attribute does not): **16 extra logical buffer bytes per rendered vertex**, plus the CPU-side attribute and temporary build metadata. There is no per-block texture/material, extra texture draw pass, per-frame CPU UV update, face subdivision, worker-payload change, or new browser dependency. Existing material groups are retained; this is not a claim that every entire scene renders in one draw call. Schem Placer's upload-byte diagnostics include the new attribute; the shared buffer profiler already enumerates all vertex attributes.

Local projected UVs use `fract` in the fragment shader, so a merged 32-block face repeats its image 32 times instead of stretching once. They survive asset recentering, shared-geometry clones, rotation and independent transforms. Tile indices are constant within each triangle. Original vertex colors remain in place; the shader uses their luminance ratio to preserve selection dimming. Unmapped blocks bypass the atlas sample.

Atlas edges have replicated padding. Sampling is nearest, with **no mipmaps** to avoid cross-tile mip bleeding and keep the implementation small/WebGL1-compatible. Distant surfaces can shimmer/alias; no hardware FPS gain is claimed. Textures add shader work and memory relative to colors. The optimization is sharing/reuse and preservation of compact geometry, not a demonstrated speed-up over the color-only renderer.

The texture/toggle wakes demand-rendered cameras and dirties material defines, including frozen terrain materials. Materials unregister on disposal; the scene owns the shared texture. Ghosts with cloned materials explicitly reinstall the plugin; ordinary placed assets share their template's buffers/material.

## Rebuild and extend

Runtime has no Python/Pillow requirement. Maintainers can regenerate offline from the committed originals:

```bash
python3 -m pip install --target .cache/image-tools Pillow==13.0.0
PYTHONPATH=.cache/image-tools python3 tools/build-texture-atlas.py
```

The builder checks upstream Git blob hashes before regenerating `atlas.png`, atlas hash/config in `manifest.json`, and `block-texture-map.js`. Add an ID only with a real canonical name from `nameToId.json` and verified source art. Do not guess filenames or use an unrelated material as a substitute. Any added source image needs a provenance/hash entry.

## Validation and remaining gates

`npm run validate` includes source/atlas hashes and canonical-ID checks, directional face selection and negative/repeating UVs, all seven page boots and all existing coordinate/export/packing/ore regressions. Browser checks cover:

- Actual changed WebGL pixels, exact return after toggling a frozen material, unchanged unknown-ID pixels, and textured selection dimming.
- No additional draw pass in a controlled scene; stable material/texture ownership and disposal.
- WebGL1 shader compilation as well as normal WebGL2 previews.
- Real Placer worker edits/cuts/cancellation with fresh per-vertex tile assertions.
- Shared asset coordinates through transforms, picking, highlight, sibling disposal and textured placement ghosts.
- Actual Converter, Chunk Editor and Splitter previews with mapped blocks.
- Failed image request fallback; persisted toggle; actual terrain coarse voxel and both detail modes using biome IDs.

Tests run on Chromium/SwiftShader, not a hardware performance benchmark. Firefox/Safari/mobile appearance, exact game face orientation for every mapped block, new live deployment, live game import/position/paste acceptance, and artwork redistribution/commercial permission are **not verified** by these tests.
