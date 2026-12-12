// Looks: the master Look library (9 looks). Each look is one full style prompt (how it looks); it goes into every
// clip on every page with the optional character description, so a series stays consistent. Prompt text uses plain words
// (video models refuse brand names); the ids are kept from the earlier looks so saved settings keep working.

const LOOKS = [
  {"id":"real","name":"Cinematic","group":"Cinematic & realism","icon":"camera","swatch":["#1d2b3a","#c8a165","#e8e1d4"],"desc":"Photorealistic cinema, natural human appearance and professional cinematography.","style":"Create a photorealistic cinematic video with the visual quality of a professionally produced live-action feature film. Preserve realistic human anatomy, natural facial proportions, authentic skin texture, realistic hair, physically accurate materials and believable environmental details. Use sophisticated cinematic lighting with natural highlights, realistic shadows, controlled contrast and subtle atmospheric depth. Apply professional colour grading with balanced highlights, rich but natural colours and cinematic tonal separation. Use realistic camera optics, natural depth of field, accurate perspective and smooth, physically plausible camera movement. Every object, person and environmental element must maintain consistent proportions, appearance and spatial relationships throughout the video. Avoid artificial CGI appearance, plastic skin, excessive sharpening, exaggerated saturation, cartoon characteristics and unnatural motion. The final result should look like genuine footage captured with a high-end cinema camera.","core":true,"models":{"cheap":"google/veo-3.1-lite","good":"google/veo-3.1-fast","res":"720p"},"voice":"am_michael","capStyle":"minimal","music":"pad","look":"clean"},
  {"id":"pixar","name":"3D Cartoon","group":"Animation & illustration","icon":"box","swatch":["#f5b942","#ff7a2f","#4aa3df"],"desc":"Expressive 3D characters, detailed environments and polished animation.","style":"Transform the scene into a beautifully rendered, high-quality stylized 3D animated feature film. Use expressive character designs, appealing facial proportions, carefully sculpted geometry, detailed materials and sophisticated 3D environments. Characters should have expressive eyes, natural facial articulation, readable emotions and fluid body movements. Use soft global illumination, cinematic volumetric lighting, realistic ambient occlusion, detailed surface textures and beautifully controlled highlights. Environments should feel immersive, cohesive and carefully designed. Maintain consistent character models, clothing, facial features, body proportions and material properties across every frame. Use smooth animation, convincing physical interactions and cinematic camera composition. Avoid photorealistic human rendering, flat 2D illustration, low-quality CGI, stiff character movement and inconsistent character designs.","core":true,"models":{"cheap":"x-ai/grok-imagine-video-1.5-lite","good":"google/veo-3.1-lite","res":"720p"},"voice":"af_heart","capStyle":"bold","music":"pad","look":"clean"},
  {"id":"anime","name":"Anime","group":"Animation & illustration","icon":"flower","swatch":["#ff8fb1","#7ec8ff","#fff3b0"],"desc":"Japanese-inspired 2D animation, expressive characters and cinematic backgrounds.","style":"Render the entire scene as high-quality Japanese-inspired 2D anime animation. Use beautifully illustrated characters, expressive eyes, carefully designed facial features, clean linework, controlled outlines and sophisticated cel shading. Create detailed hand-painted backgrounds with atmospheric perspective, beautiful environmental lighting and cinematic composition. Use rich but harmonious colours, carefully designed shadow shapes and expressive lighting transitions. Character movements should feel fluid and intentionally animated, with natural expressions, believable gestures and consistent character proportions. Integrate dynamic anime-inspired camera angles, dramatic close-ups and visually engaging compositions when appropriate. Maintain consistent character appearance, clothing, hairstyles and colour palettes throughout the sequence. Avoid photorealism, 3D CGI rendering, inconsistent linework, distorted faces and excessive visual noise.","models":{"cheap":"x-ai/grok-imagine-video-1.5-lite","good":"bytedance/seedance-2.0-mini","res":"720p"},"voice":"af_bella","capStyle":"box","music":"lofi","look":"clean"},
  {"id":"toon","name":"Classic Toon","group":"Animation & illustration","icon":"castle","swatch":["#3a6ea5","#f6d55c","#ed553b"],"desc":"Traditional hand-drawn cartoon aesthetics and playful animation.","style":"Create a vibrant traditional 2D cartoon animation with clean hand-drawn outlines, simplified expressive character designs, bold shapes and appealing visual silhouettes. Use flat colours, carefully layered cel shading, exaggerated facial expressions and playful character movement. Give the environment a cohesive illustrated appearance with colourful backgrounds, simplified geometry and carefully defined foreground and background elements. Character animation should be energetic, readable and expressive, with fluid gestures, clear poses and consistent proportions. Use a visually coherent cartoon colour palette and maintain stable line thickness and character design throughout the video. Avoid photorealistic textures, realistic human anatomy, complex 3D rendering and inconsistent illustration styles.","models":{"cheap":"x-ai/grok-imagine-video-1.5-lite","good":"google/veo-3.1-lite","res":"720p"},"voice":"af_heart","capStyle":"bold","music":"pad","look":"clean"},
  {"id":"gametrailer","name":"Game Cinematic","group":"Animation & illustration","icon":"zap","swatch":["#0b1f3a","#4da3ff","#ffb347"],"desc":"Premium game-engine visuals and immersive virtual worlds.","style":"Render the scene as a premium real-time video game cinematic with highly detailed 3D environments, sophisticated material rendering, realistic lighting and immersive environmental design. Use physically based materials, detailed surface textures, realistic reflections, ambient occlusion and atmospheric effects. Characters should have consistent game-ready models, coherent anatomy, detailed clothing and believable movement. Use dramatic cinematic framing, controlled camera movement and immersive depth. Environments should feel like carefully developed game worlds with consistent architectural and environmental logic. Maintain stable geometry, character models, lighting and spatial relationships throughout the sequence. Avoid low-poly visuals unless specified, obvious rendering artifacts, inconsistent textures and artificial gameplay HUD elements.","models":{"cheap":"google/veo-3.1-lite","good":"google/veo-3.1-fast","res":"720p"},"voice":"am_michael","capStyle":"bold","music":"epic","look":"clean"},
  {"id":"epicfilm","name":"Epic","group":"Genre & atmosphere","icon":"clapper","swatch":["#141414","#f2f2f2","#d4a84b"],"desc":"Monumental scale, sweeping cinematography and dramatic visuals.","style":"Create an epic cinematic experience with a strong sense of scale, grandeur and visual impact. Use monumental compositions, expansive environments, dramatic perspective, carefully layered atmospheric depth and powerful cinematic lighting. Emphasise the scale of landscapes, architecture, crowds, structures or action elements according to the scene. Use sweeping camera movements, carefully controlled tracking shots and powerful establishing compositions. Apply rich cinematic colour grading, dramatic contrast and detailed environmental rendering. Maintain coherent spatial relationships, realistic movement and consistent subject appearance throughout the sequence. Every shot should feel visually significant and contribute to a grand cinematic atmosphere. Avoid excessive visual clutter, random spectacle and exaggerated effects unrelated to the scene.","models":{"cheap":"google/veo-3.1-lite","good":"google/veo-3.1-fast","res":"720p"},"voice":"am_michael","capStyle":"bold","music":"cinematic","look":"clean"},
  {"id":"travel","name":"Travel Film","group":"Documentary & camera","icon":"wind","swatch":["#0f2a2e","#6fe3d1","#f1e3c6"],"desc":"Beautiful destinations, sweeping landscapes and premium travel cinematography.","style":"Create a premium cinematic travel film that captures the atmosphere, beauty and character of the location. Use visually compelling establishing shots, sweeping environmental compositions, elegant tracking movements and carefully framed architectural or landscape details. Emphasise natural lighting, beautiful atmospheric depth, rich but authentic colours and realistic environmental textures. Use a polished travel-film colour grade with balanced highlights, vibrant yet believable colours and detailed shadows. Camera movements should be smooth, deliberate and visually immersive. Preserve geographical and environmental consistency across the sequence. Avoid artificial tourist advertisements, oversaturated colours, unrealistic landscape transformations and random location changes.","models":{"cheap":"google/veo-3.1-lite","good":"google/veo-3.1-fast","res":"720p"},"voice":"am_michael","capStyle":"minimal","music":"lofi","look":"clean"},
  {"id":"brainrot","name":"Brainrot","group":"Internet & experimental","icon":"laugh","swatch":["#00e5ff","#ff2e93","#c6ff00"],"desc":"Absurdist internet humour, chaotic visuals and bizarre combinations.","style":"Create an intentionally absurd, surreal and visually chaotic internet meme-style video. Use exaggerated character expressions, bizarre visual combinations, unexpected proportions, ridiculous situations and unconventional visual humour. The scene should feel energetic, unpredictable and deliberately ridiculous while maintaining enough visual coherence for the viewer to understand what is happening. Use bold colours, exaggerated reactions, unusual transitions and playful visual exaggeration. Incorporate surreal transformations and unexpected visual details only when they support the scene's absurdist tone. Maintain consistent subject identity where possible, even when the scene becomes visually outrageous. Avoid sophisticated serious cinematic presentation, restrained documentary realism and overly polished corporate advertising aesthetics.","models":{"cheap":"x-ai/grok-imagine-video-1.5-lite","good":"google/veo-3.1-fast","res":"720p"},"voice":"am_adam","capStyle":"bold","music":"none","look":"glitch"},
  {"id":"surreal","name":"Surreal","group":"Internet & experimental","icon":"moon","swatch":["#1a1033","#c08cff","#5ee0c8"],"desc":"Dreamlike imagery, impossible environments and unconventional visual logic.","style":"Create a visually sophisticated surrealist video with dreamlike environments, unexpected visual relationships and imaginative transformations. Blend recognisable real-world elements with impossible architectural forms, unusual spatial relationships and symbolic visual imagery. Use atmospheric lighting, unconventional compositions, carefully controlled colour palettes and seamless visual transitions between dreamlike states. Objects and environments may behave in unexpected ways, but transformations should feel artistically intentional rather than random. Preserve the central subject's visual identity and maintain a coherent visual language throughout the sequence. Use rich detail, cinematic depth and imaginative visual storytelling. Avoid generic fantasy imagery, random object substitutions and inconsistent rendering styles.","models":{"cheap":"google/veo-3.1-lite","good":"google/veo-3.1-fast","res":"720p"},"voice":"af_heart","capStyle":"minimal","music":"lofi","look":"clean"},
].map((p) => ({ ...p, builtin: true }));

// ids from the old theme presets map to the closest look so saved settings keep working
const OLD = { disney: "toon", toon3d: "pixar", securitycam: "real", estate: "travel", "p-cinematic": "real", "p-ugc": "real", "p-3dstory": "pixar", "p-kids": "pixar", "p-anime": "anime", "p-neon": "brainrot" , retro35: "real", luxury: "real", indie: "real", painterly: "real", inkpaint: "real", horror: "real", fantasy: "real", action: "real", docu: "real", handheld: "real", vhs: "real" };

const QUALITY = "Quality: sharp focus, detailed natural textures, natural smooth motion, stable anatomy and faces, consistent clothing.";
// every look: faces and eyes belong to the characters only (generators otherwise sprout eyes on props)
const FACE_RULE = "Only the story's characters (whatever they are made of: people, fruit, animals, birds) have faces, eyes or mouths; every prop, furniture, plant, lamp and background object is plain, with no eyes, face or mouth.";
// The owner's rule for every invented character: good-looking and true to where they are from. A real person's own photo
// (Influencers, "Realistic" style) is not changed by this: that keeps the face exactly as it is.
const APPEAL = "Every person is good-looking and appealing: an attractive face with harmonious features, clear, smooth, even-toned skin, bright rested eyes " +
  "with no dark circles, freckles, spots or blemishes unless the description asks for them, " +
  "well-groomed hair and a confident, likeable presence, while still natural and real (real skin texture, never plastic or over-retouched). " +
  "Their ethnicity, region and culture stay true to the story or description: unless it says otherwise, an Indian or South Asian character is " +
  "pretty or handsome, with Indian features and a fair, light, glowing complexion. Anyone shown in a reference photo keeps their own skin and face exactly. Adults look their stated age; children look like cute, cheerful, age-appropriate children, never glamorised.";
const APPEAL_SHORT = " People on screen are good-looking and natural, with clear even skin and rested eyes without dark circles, true to their ethnicity and age (children cute and age-appropriate); " +
  "unless described otherwise, Indian and South Asian characters have a fair, light complexion. Anyone from a reference photo keeps their own skin and face.";
const NEGATIVE = "warping, morphing faces, extra fingers, extra limbs, distorted or garbled text, flicker, blur, watermark";

// added to every generated clip: the camera holds one angle, and only the characters move. Both give way when the
// prompt itself asks for a camera move or a moving background.
// Added to every generated clip. It used to keep "only the characters" moving and the background still, which is what
// made clips look like animated photos; now every clip must carry a full action and a living scene. Fixed shot = the
// camera holds one angle; Moving shot = one smooth, motivated camera move (the Camera choice under the Look).
const MOTION_CORE = " Motion: real, continuous movement for the whole clip, never an animated still: the subject performs the complete action" +
  " with whole-body movement (walking, turning, reaching, gesturing, shifting weight, changing posture) from the first frame to the last," +
  " with natural follow-through in hair, clothing and the objects they handle; the surroundings keep moving as fits the place" +
  " (people passing, traffic, wind in leaves, flickering light, steam, water). Natural speed, real physics, no blinking-only or idle loops.";
const MOTION_RULE = " Camera: holds one fixed angle for the whole clip (no cuts or zooms) unless the prompt above asks for a camera move." + MOTION_CORE;
const MOTION_MOVING = " Camera: it visibly moves: one smooth, motivated move across the whole clip that follows the action (a tracking move, a slow push-in, a gentle orbit or a crane), no cuts, even if a fixed angle is mentioned above." + MOTION_CORE;
// Story and Single clip show the two Camera cards, so there "Fixed shot" is final: nothing above it may move the camera
const MOTION_FIXED = " Camera: locked off on a tripod for the whole clip: one fixed angle, no pan, tilt, zoom, push-in, tracking, orbit or handheld shake," +
  " even if camera movement is mentioned above. Only the people and their surroundings move." + MOTION_CORE;
// "auto": the Camera cards are hidden on Story and the model decides per clip which shot the moment needs
const MOTION_AUTO = " Camera: you decide the shot this moment needs. Hold one steady angle (no cuts) for talking, close, quiet or emotional moments; use one smooth, motivated move (a tracking move, a slow push-in, a gentle orbit or a crane) for action, travel, reveals or scale. Never both in one clip, no cuts." + MOTION_CORE;
const cameraRule = (mode, strict) => (mode === "auto" ? MOTION_AUTO : mode === "look" ? MOTION_MOVING : strict ? MOTION_FIXED : MOTION_RULE);
// a look's own words about moving the camera, taken out for a fixed shot
const stillStyle = (style) => String(style || "")
  .replace(/(^|\. )Camera movements? [^.]*(?=\.|$)/g, "$1")
  .replace(/\b(?:(?:smooth|controlled|natural|sweeping|slow|organic|handheld|elegant|physically plausible|carefully controlled)[ ,]+(?:and )?)*(?:camera movements?|tracking shots?)\b/gi, "framing")
  .replace(/(\. ){2,}/g, ". ").replace(/\s{2,}/g, " ").trim();

// added to the end of every generated clip (after the look): strict continuity, and which instruction decides what
const CONTINUITY = " Maintain strict visual continuity throughout the entire video." +
  " Subject consistency: preserve the identity, facial features, body proportions, hairstyle, clothing, accessories and distinguishing characteristics of every recurring subject." +
  " Object consistency: maintain the same object designs, colours, dimensions, materials and physical properties across all frames." +
  " Environment consistency: maintain coherent geography, architecture, lighting direction, weather, background elements and spatial relationships." +
  " Motion consistency: ensure smooth, physically plausible movement with consistent speed, momentum, gravity and interaction between objects." +
  " Temporal consistency: avoid flickering, morphing, sudden appearance changes, duplicated subjects, inconsistent textures, unwanted object substitutions and unexplained scene changes." +
  " Instruction priority: the user's scene description determines what happens. The selected visual style determines how it looks. Camera instructions determine how it is filmed." +
  " Never allow the visual style to change the fundamental subject or intended action.";

// Picture craft, learned from ~60 community image-generation prompts (prompts.chat): what separates a good prompt is not length but
// specifics: the medium named first, a clear light direction, real material and skin detail, and an intent behind the framing.
const PHOTO_CRAFT = "Make it look photographed, not rendered: natural micro-detail (soft, healthy skin texture, a few flyaway hairs, fabric weave, wear on objects), " +
  "soft flattering light on faces with no shadows under the eyes, " +
  "one clear light direction with soft falloff, a sharp subject against a softly blurred background, the subject placed with intent (rule of thirds), true-to-life colour. " +
  "No plastic or waxy skin, no over-retouched look, no extra fingers, no text, logos or watermark.";
const STYLIZED_CRAFT = "Keep one consistent drawing language across every picture: the same line weight, colour rules and shading, clear readable silhouettes, hand-made surface texture (brush, paper or clay grain), " +
  "one clear light direction, the subject placed with intent. No photographic skin, no mixed styles, no extra fingers, no text, logos or watermark.";
const ANIMATED = /animat|anime|cartoon|illustrat|painterly|ink-wash|cel[ -]|glossy 3D|brush|storybook|2.5D|CG\b/i;
// only the part before "Avoid" says what the look is (Cinematic avoids "cartoon characteristics", which must not make it count as animated)
const imageCraft = (style) => " " + (ANIMATED.test(String(style || "").split(/\bAvoid\b/)[0]) ? STYLIZED_CRAFT : PHOTO_CRAFT) + APPEAL_SHORT;

const clean = (v, n = 600) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

// Which stories each look is for. The Director used to get names only, with Cinematic first, and picked it for nearly
// everything; so it now gets what each look suits, Cinematic last, as the fallback.
const SUITS = {
  pixar: "children, families, talking animals or objects, warm comedy, moral tales",
  anime: "teen emotion, first love, school, heroes and powers, big inner feelings",
  toon: "slapstick, silly comedy, stories for small children, simple jokes",
  gametrailer: "games, science fiction, virtual worlds, quests",
  epicfilm: "war, history, legends, huge stakes, crowds",
  travel: "journeys, places, food, the destination is the point",
  brainrot: "memes, absurd internet humour",
  surreal: "dreams, inner minds, symbolism, impossible events",
  real: "grounded live-action drama, nostalgia, luxury and product films, quiet indie stories, documentaries, handheld and found-footage feels; anything none of the others suits better",
};
function lookRule() {
  const list = [...LOOKS.filter((l) => l.id !== "real"), ...LOOKS.filter((l) => l.id === "real")]
    .map((l) => `${l.id} (${l.name}: for ${SUITS[l.id] || String(l.desc || "").replace(/\.$/, "")})`).join("; ");
  return "LOOK: when the request says LOOK: auto, first name the story's genre, mood and audience, then choose the one look id from this list made for exactly that, output it as \"look\", and write every prompt and the bible's 'Look:' sentence in that look's visual language. " +
    "Being asked to plan like a film director is about craft, not the look: an animated, illustrated or retro film is just as much a film. Do not default to \"real\" (Cinematic): when another look suits the story's genre or mood, choose that one. " +
    "When the request gives a visual style instead, use it and output the matching id from the list (or null). Looks: " + list + ".";
}

function createThemes() {
  const all = () => LOOKS;
  const get = (id) => LOOKS.find((t) => t.id === (OLD[id] || id)) || null;
  return { all, get, lookRule, LOOKS };
}

// the text added to every prompt: the look, then the character exactly as written
function themeText(t, characterDesc, { fixed = false } = {}) {
  const who = clean(characterDesc, 1500);
  const parts = [t && t.style && `Style: ${(fixed ? stillStyle(t.style) : String(t.style)).replace(/\.\s*$/, "")}.`, t && t.lighting && `Lighting: ${t.lighting}.`, !fixed && t && t.camera && `Camera: ${t.camera}.`, t && t.avoid && `This look avoids: ${t.avoid}.`,
    who && `Main character, exactly as described, same in every shot: ${who}.`].filter(Boolean);
  return parts.length ? ` Keep this look identical in every shot. ${parts.join(" ")} ${FACE_RULE}` : "";
}
// quality booster + things to avoid, written into the prompt (works on every model)
function qualityText({ booster = true, negative = "" } = {}) {
  const avoid = [booster ? NEGATIVE : "", clean(negative, 400)].filter(Boolean).join(", ");
  return (booster ? " " + QUALITY : "") + (avoid ? ` Avoid: ${avoid}.` : "");
}

module.exports = { imageCraft, PHOTO_CRAFT, STYLIZED_CRAFT, FACE_RULE, createThemes, themeText, qualityText, LOOKS, PRESETS: LOOKS, QUALITY, NEGATIVE, MOTION_RULE, MOTION_MOVING, MOTION_FIXED, MOTION_AUTO, cameraRule, stillStyle, CONTINUITY, APPEAL, APPEAL_SHORT };
