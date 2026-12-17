# Palette 1×1 complète — couleurs mesurées

La table intégrée dans `block_colors.js` couvre **les 2 091 IDs de
`nameToId.json`**, et pas seulement les blocs de l'atlas haute résolution.
Elle sert au Schem Placer, Converter, Chunk, Splitter et à l'Asset Placer.
Les nouveaux biomes intégrés du Terrain Editor prennent également la moyenne
des couleurs de leurs blocs. Les palettes utilisateur/importées et les couleurs
spéciales de sélection ne sont pas remplacées. Les fichiers exportés ne
contiennent toujours que les IDs/données, jamais ces images.

## Méthode

- **1 006 images/modèles sources vérifiés** par taille et SHA-1 Git. Les PNG déjà
  présents dans `assets/bloxd-textures/source` sont réutilisés sans duplication.
- Pour chaque texture : moyenne des composantes sRGB, pondérée par l'alpha.
  Le noir transparent ne ternit donc ni les feuilles, ni les fleurs, ni le verre.
- Pour plusieurs faces : moyenne des couleurs non arrondies selon le nombre de
  faces du registre (ou le mapping historique explicite). Exemple : Grass Block
  = 4 côtés + 1 dessus + 1 dessous ; Overgrown = grass_top uniquement.
- Animations : moyenne des frames, avec prise en compte des mélanges déclarés.
  Les rotations seules ne changent pas la moyenne. Les variantes réellement
  différentes (bibliothèque remplie, herbe haute, stades de culture, arcs en
  charge, etc.) utilisent leur propre texture quand le registre la définit.
- Les piments utilisent les PNG intégrés aux GLB officiels, variantes lave
  comprises. Les sprites des objets et les surfaces historiques des modèles
  constituent leur représentation 1×1 ; ce n'est pas un rendu physique du modèle.
- Arrondi à l'octet le plus proche **après** la moyenne des faces.
- **2 085 IDs** utilisent des images. Water utilise la couleur RGBA du registre,
  sans alpha dans l'aperçu cube opaque. Les **5 exceptions sans surface visible**
  sont explicites : Air, Invisible Solid (PNG entièrement transparent), temp,
  worldedit-ghost, INTERNAL_MESH_Kart. Les entrées internes restent des marqueurs
  neutres, pas une couleur prétendument déduite d'une texture inexistante.

Il s'agit d'une approximation volontaire à **un pixel par bloc** : les détails,
les faces différentes, la transparence et l'éclairage du jeu ne peuvent pas tous
être reproduits par une couleur unique. Le mode textures détaillées existant
reste indépendant et conserve sa couverture actuelle.

## Reproduction hors ligne

```sh
python -m pip install Pillow==12.0.0
python tools/build-block-colors.py
python tools/build-block-colors.py --check
python tests/test_block_colors.py
npm run validate
```

Le manifeste versionné contient chaque recette et sa provenance ; le générateur
vérifie chaque original, la couverture exacte du catalogue et la table produite.
Aucune requête réseau ni opération sur les images n'est nécessaire au navigateur.
La CI vérifie également la régénération, les moyennes alpha et les pondérations.
Les heuristiques historiques ne servent plus qu'aux IDs futurs inconnus.

## Provenance et droits

Projet de fans non officiel, non affilié à Bloxd.io.

- Images et GLB : [Bloxdy/texture-packs](https://github.com/Bloxdy/texture-packs/tree/e7c5a7e17f895c7df6bfe788667ccb7cbdee00c9/default), révision `e7c5a7e17f895c7df6bfe788667ccb7cbdee00c9`.
- Registre : [imu31465/Bloxd-Data](https://github.com/imu31465/Bloxd-Data/tree/9cea99d9d6e765b1a55ae220c7288e2bc39fa90b), révision `9cea99d9d6e765b1a55ae220c7288e2bc39fa90b`.
- Association historique des surfaces des modèles : [TenderGalaxy/dashos](https://github.com/TenderGalaxy/dashos/blob/c62aa795a04038377283dedf817c3a5ada0099a7/ext/textures/textures.json), révision `c62aa795a04038377283dedf817c3a5ada0099a7`.

**La jointure du registre est faite par nom exact, jamais par les nouveaux IDs** :
le catalogue local garde intégralement ses IDs d'export (certains IDs d'objets
amont ont changé). Les anciens noms Elm sont associés aux images Elm originales,
pas à la nouvelle espèce qui occupe maintenant certains IDs du registre.

**Les droits des images/modèles restent à Bloxd et/ou à leurs ayants droit.**
Leur publication dans un dépôt public ne les rend pas libres de droits.
Aucune autorisation générale de redistribution ou d'exploitation commerciale
n'a été identifiée dans la source inspectée. Ces éléments ne sont pas relicenciés
sous les termes du code de ce dépôt. Vérifiez les conditions amont et obtenez
les permissions nécessaires pour votre usage. Voir aussi
[`../bloxd-textures/NOTICE.md`](../bloxd-textures/NOTICE.md).
