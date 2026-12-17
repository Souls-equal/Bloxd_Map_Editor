# Bloxd texture provenance / Droits et provenance

This is an unofficial fan-made preview, not affiliated with or endorsed by Bloxd.io.

The PNG artwork in `source/` comes from the public official repository:

- **Bloxdy/texture-packs**, directory `default/textures/`
- https://github.com/Bloxdy/texture-packs/tree/e7c5a7e17f895c7df6bfe788667ccb7cbdee00c9/default/textures
- Pinned revision: `e7c5a7e17f895c7df6bfe788667ccb7cbdee00c9`

`manifest.json` identifies every original filename, byte size and upstream Git blob SHA-1. The 181 source PNGs are unchanged. The separately generated `atlas.png` is a derived rendering asset: nearest-neighbor resizing, replicated border padding, and alpha compositing for the existing opaque-cube preview. It is **not** an official Bloxd atlas. The mapping covers 379 block IDs, including metadata variants, not the whole game's catalog.

**Artwork rights remain with Bloxd and/or their respective owners. Public availability does not make this artwork public domain.** No blanket redistribution or commercial-use permission was identified in the inspected upstream repository. This project does not grant such permission or relicense this artwork under the repository's source-code terms. Check the upstream terms and obtain any necessary permission for your intended publication, redistribution or commercial use.

Les textures originales restent la propriété de leurs ayants droit. Leur présence dans un dépôt public ne constitue pas une autorisation générale de réutilisation commerciale ou de redistribution. L'atlas est dérivé de ces images, pas une création graphique indépendante.

The reference editor [EPICOO00000/B-World-Making-studio](https://github.com/EPICOO00000/B-World-Making-studio/tree/d487942c7cc999e91a6301f98523181915a6afef) pointed to this source collection in its credits. Its application code, renderer, compressed asset bundle, models and other media were **not copied** into this project. The atlas builder and Babylon integration were written for this repository.
