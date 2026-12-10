// Clipper -> Link -> Restyle has two different products, kept apart so nobody mistakes one for the other:
//   FILTERS     lightweight, deterministic ffmpeg effects on this server. Free, keep timing and sound exactly. They are named for what they
//               do (Pixelate, not "Pixel Art"): they change pixels and do not redraw anything.
//   AI_STYLES   generative video-to-video restyling by a model, paid per second. Each is a full style specification. NOT AVAILABLE until a
//               model passes the qualification in docs/restyle-qualification.md. Choosing one never falls back to a filter.

const FILTERS = {
  none: { label: "No effect", hint: "Join and colour grade only", does: "Leaves the picture as it is. The videos are only fitted, joined and, if you switch it on, colour graded." },
  pixelate: { label: "Pixelate", hint: "Pixel art: grid, palette, dithering", does: "Measures every frame down to a fixed grid of square pixels (the grid never moves), maps it to one palette (adaptive 2 to 64 colours, Game Boy or Arcade 16) with ordered or error-diffusion dithering, and scales it back with hard edges. Optional crisper edges, pixel outlines, pixel gaps, scanlines and glow. It is image processing: nothing is redrawn." },
  mosaic: { label: "Block mosaic", hint: "Square tiles with seams", does: "A grid of bevelled colour tiles over the footage. It is not a voxel world." },
  poster: { label: "Posterise + ink", hint: "Flat bands and edge lines", does: "Flattens colour into a few bands and draws lines along detected edges. It is not anime drawing." },
  print: { label: "Print ink", hint: "Heavy edges, print dots", does: "Flat colour bands, edge lines and a halftone dot screen that grows with shadow. It is not illustrated comic art." },
  grade: { label: "Cinematic grade", hint: "Teal and orange, bloom", does: "Teal and orange grade that goes easy on skin, bloom from highlights only, light sharpening and vignette. It does not re-render the scene." },
  vhs: { label: "VHS camcorder", hint: "Tape colour, grain, REC", does: "Faded colour, colour smear, line jitter, grain, scanlines, vignette, an optional REC dot and date." },
  grain: { label: "Film grain", hint: "Soft contrast and grain", does: "Moving grain on brightness only, with softened highlights." },
  sepia: { label: "Sepia", hint: "Warm brown tone", does: "Turns the picture into a warm sepia tone." },
  mono: { label: "Monochrome", hint: "Black and white", does: "Black and white mixed from red, green and blue, with adjustable contrast." },
  glitch: { label: "Neon glitch", hint: "Tearing and RGB split", does: "Scanlines, RGB split and tearing bursts, evenly spread or on the beat." },
};

const KEEP = "Keep the same people and clothes, the same actions, objects, composition, camera movement and timing as the source video. Every facial expression must stay exactly as in the source at every moment: a shocked or worried face stays shocked or worried. Any picture or design printed on cloth must keep exactly the same drawing, lines and layout.";
const AVOID = "watermark, captions, text overlay, extra people, extra objects, deformed faces, extra fingers, flicker, changing outfit, changing scene layout";
const AI_STYLES = {
  "pixel-art": { label: "Pixel Art", hint: "Redrawn as game pixel art",
    prompt: "Restyle this video as hand-made 16-bit pixel art: one consistent pixel grid for the whole clip, a limited coordinated palette, pixel-level shading and clean readable silhouettes. " + KEEP,
    negative: AVOID + ", blur, anti-aliasing, photographic texture, mosaic filter, changing pixel size" },
  voxel: { label: "Minecraft / Voxel", hint: "Rebuilt from blocks",
    prompt: "Convert the ENTIRE frame, every pixel of it, into a Minecraft-style voxel block world. Nothing photographic may remain: the ground, walls, tables, stool, wooden blocks, hanging shirts, trees, buildings, sky and every person in the background crowd are all built from large clearly visible cubes with flat pixel textures. The main people are blocky box-shaped game characters with cube heads, wearing the same colours. " + KEEP,
    negative: AVOID + ", smooth curved surfaces, realistic skin, mosaic filter over photography, changing block size" },
  anime: { label: "Anime", hint: "Redrawn as anime",
    prompt: "Redraw the ENTIRE frame as a Japanese anime film frame: large expressive anime eyes, small simplified nose and mouth, smooth flat cel shading with hard shadow shapes, thin clean line art, and a fully hand-painted background including the crowd, buildings and trees. Nothing photographic may remain. " + KEEP,
    negative: AVOID + ", photorealism, 3D render, posterisation filter, edge-detection lines, changing art style" },
  "game-cinematic": { label: "Game Cinematic", hint: "A 3D game cut-scene",
    prompt: "Restyle this video as a high-end 3D video-game cinematic: consistent game character models, detailed materials and environment, cinematic lighting and shadows, believable depth. " + KEEP,
    negative: AVOID + ", flat cartoon shading, colour grade only, changing character models" },
  comic: { label: "Comic", hint: "Illustrated comic art",
    prompt: "Restyle this video as illustrated comic-book art: properly drawn shapes, consistent ink line weight, controlled cel shading and light halftone texture. " + KEEP,
    negative: AVOID + ", photorealism, edge-detection filter, changing line weight" },
};

// Music styles of the restyle workflow. Everything is made on this server from maths or comes from recordings under CC0, so the licence
// answer is the same for each: free for commercial use, no attribution required (credits are still recorded below).
const MUSIC = {
  soft: { label: "Soft background", mood: "chill", source: "generated" },
  lofi: { label: "Lo-fi", mood: "lofi", source: "recorded" },
  cinematic: { label: "Cinematic", mood: "cinematic", source: "generated" },
  ambient: { label: "Ambient", mood: "ambient", source: "generated" },
  energetic: { label: "Energetic", mood: "upbeat", source: "generated" },
  retro: { label: "Retro", mood: "retro", source: "generated" },
};
const GENERATED_LICENCE = { licence: "Generated on this server from mathematics (ffmpeg synthesis); no third-party material, no rights to clear", attribution: "None required", commercial: true };

// AI restyling stays off until a model has been benchmarked and chosen. The reason is shown to the person; nothing else is substituted.
const AI = { available: false, reason: "AI restyling is not available yet. No video-to-video model has passed our quality tests yet." };

const publicFilters = () => Object.entries(FILTERS).map(([id, f]) => ({ id, ...f }));
const publicStyles = () => Object.entries(AI_STYLES).map(([id, x]) => ({ id, label: x.label, hint: x.hint }));

module.exports = { FILTERS, AI_STYLES, AI, MUSIC, GENERATED_LICENCE, publicFilters, publicStyles };
