# Story asset library (CC0)

Free CC0 3D models, skies and surfaces for Three.js story videos. The files themselves (about 16 GB) are **not in git**. They live on the PC in
`prototypes/story-copy/public/tests/assets/library/` and are meant to be served from a separate Cloudflare Pages site (free plan: 20,000 files, 25 MB per file).

| Source | What | Count |
|---|---|---|
| Poly Haven | real-world scanned models (1k glTF, scans over 30 MB left out) | 506 |
| Poly Haven | skies (1k HDRI) | 1,087 |
| Poly Haven | surfaces (1k diffuse, normal, roughness) | 878 |
| Grab3D | models (GLB; light version when over 15 MB), 126 with a rigged walk/run/idle version | 3,835 |
| ambientCG | models and the most popular surfaces (1k) | 383 |

`index.json` has one entry per asset: id, source, kind (model / sky / surface), name, categories, tags, file path, real-world size, notes and the rigged file where there is one. The AI scene planner searches it to pick assets for any story.

## Rebuild on a new PC

```
node catalog/ph-catalog.js        # writes ph-models.json next to the script
node catalog/ph-hdri-tex.js       # writes ph-hdri-tex.json
node catalog/g3d-catalog.js       # writes g3d-models.json
node catalog/acg-cat.js           # writes acg.json
node fetch-lib.js <libDir> catalog 17000000000
node fetch-acg.js <libDir>/ambientcg catalog/acg.json 2500000000
node build-index.js <libDir> catalog
```

The download scripts resume: files already on disk are skipped. Keep the whole library under 20 GB.

Not included: Quaternius (its Google Drive files answer "Quota exceeded"), Kenney (its pages ask AI tools not to collect them).
