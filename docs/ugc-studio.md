# UGC Studio: implementation map

Page: `/ugc-studio`. The older `/ugc` page is unchanged.

## Reused

| Need | Existing piece |
|---|---|
| Creator picture, views, extra photos, approval of views | Influencers (`server.js`, `lib/identity-package.js`) |
| Product size | `lib/product-size.js`, `POST /api/startframe`, `/api/productsize` |
| Video generation, caps, limits, History, Intelligence | `POST /api/generate`, `GET /api/jobs/:id` (called by the server on the user's behalf) |
| Providers and prices | `lib/providers.js`, `lib/models.js`, `lib/prices.js` |
| Voice | `tts()` (cached; the same line is bought once) |
| Music, ducking | `lib/music.js`, `lib/sound.js` |
| Grading, shot matching | `lib/grade.js` |
| Joining, final-file check | `lib/stitch.js` |
| QC V2 measurements and score | `lib/clipcheck.js`, `lib/qcreport.js` |
| Optional paid AI judge | `/api/intel/judge` (off by default) |
| Storage, owner/guest separation | `lib/store.js`, `lib/space.js` |

## New

- `lib/ugc/creator.js`: creator profile, reference set, identity approval and lock levels
- `lib/ugc/product.js`: Product Truth Engine (claim classification)
- `lib/ugc/director.js`: formats, writer prompts, shot planner, Performance Director, capability checks
- `lib/ugc/post.js`: voice track, assembly, captions, grading, mix
- `lib/ugc/qc.js`: technical and UGC checks
- `lib/ugc/service.js`: projects, job records, costs, variations, exports
- `routes/studio.js`, `public/ugc-studio.html`, `public/ugc-studio.js`

## Rules

- Writer text goes to OpenRouter like every other page, under the spending cap, with free Gemini as the fallback.
- No provider or model switching, no dropped start frame (`strict` on `/api/generate`), no automatic retry.
- No audio-driven lip-sync: none of the configured video providers accepts a supplied voice track. A talking shot is
  spoken by the video model itself; a voiceover shot has no lip movement to match.
- Claim checking is keyword based. It can miss a claim; the user still reads the script.
- Identity lock changes only which pictures and words are sent. It does not guarantee the same face.

## Storage (`data/ugc/`, guests under `data/guest/ugc/`)

`projects.json`, `products.json`, `creators.json`, `assets/`, `clips/`, `voice/`, `renders/<project>/`.
Generated clips are copied here, so the 14-day cleanup of `work/videos` does not remove them.
