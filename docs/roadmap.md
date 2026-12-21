# VD0 — Future Features & Product Roadmap

**Document purpose:** Consolidated roadmap of planned, proposed and exploratory VD0 capabilities based on our product discussions.  
**Status note:** This is a planning document, not a statement that every feature has been implemented or committed to the product roadmap. Existing capabilities and reported implementation status are distinguished from future work.

> **Status marked 2026-12-08** against the code in this folder.
> ✅ built (137) · 🟡 partly (64) · ⬜ not started (118). Counts leave out the rules in sections 1 and 17.
> "Built" means the code exists, not that its results are proven on real videos.
>
> 0.0.014628 (2026-12-09): Map documentary as a 2.5D look, caps that reset on the 9th and on Wednesday with a short
> override, and OpenRouter first for text and vision with Gemini as backup.
>
> 0.0.014627 (2026-12-08): colour grading and shot matching in Clipper, motion presets everywhere, the new Clipper timeline,
> and Gemini first for text and vision.
>
> **Decided 2026-12-08:** nightly lesson approval (`intelNightly`) stays on. Lessons seen at least twice are applied
> without asking and can be rolled back; this is an accepted exception to the approval rule in section 9.

---

## Priority: do next (added 2026-12-22)

These come before any new feature. Each needs the owner present, and the paid ones need a test budget agreed first.

1. ⬜ **First real effect run.** No effect (lib/effects.js) has been made for real yet: tests used stand-ins and a keyless copy of the server. Make one effect from each group (product, camera, change, people) and confirm the clip, the camera check and the director's score all work.
2. ⬜ **Tune the 23 effect recipes on real runs (paid test round).** Run each recipe 2–4 times on real products and influencers, fix the prompts, models and lengths until every clip passes the director's check at 7/10 or more. About 5–10 dollars for all of them.
3. ⬜ **Confirm the camera AI fix on a real camera.** The "AI off" fix (reason shown under the picture, Retry button, processor fallback) has only been tried with a fake camera feed. Try it on the owner's phone and computer; the session that built it is waiting on a restart of the 3400 test server.
4. ⬜ **Check research and the clip check on real runs.** Look at what the research finds for 3 real products (are the videos really selling ones, are the notes useful), and whether the clip check catches real hand, face and label problems without failing good clips.
5. ⬜ **First real product ad run.** The Ad Maker (lib/ad-maker.js, link to finished ad) has also only been tested with stand-ins. "Try again" after a failure currently starts over and pays for filming again.

---

## 1. Product vision

VD0 is intended to become an AI-native video production studio and programmable creative platform. It should coordinate multiple AI providers and specialised models to plan, generate, edit, inspect and prepare video content while maintaining control over quality, cost, identity consistency and user approval.

Core principles:

- ✅ API-orchestrated generation rather than a fully local generation pipeline.
- ✅ Provider capabilities must be verified; never assume unsupported model features.
- ✅ Preserve working workflows and integrations.
- ✅ Cost transparency and user control over paid operations.
- ✅ No automatic video regeneration or remakes.
- ✅ Human approval for consequential actions such as publishing and spending.
- ✅ Technical QC and creative/visual QC remain distinct.
- ✅ Build modularly so external agents and future devices can use VD0.

## 2. Influencer Studio — photorealistic digital humans

### 2.1 Reference analysis and identity management
- ✅ Upload one or multiple photographs as influencer references.
- ✅ Analyse visible facial features, hair, skin tone, clothing, pose, lighting, perspective and image quality.
- 🟡 Create a persistent identity profile from approved references.
- 🟡 Keep the original uploaded image as the immutable primary identity anchor.
- ✅ Separate original, generated, approved and rejected references.
- 🟡 Assign reference roles: primary identity, front face, three-quarter face, profile, full body, expression, clothing, product, environment and pose/motion.
- 🟡 Detect insufficient, conflicting or low-quality references instead of inventing missing characteristics.
- 🟡 Generate supporting views only when the selected image model can preserve identity adequately.
- ⬜ Compare generated outputs against approved identity references.

### 2.2 Photorealism generation standard
- ✅ Natural skin texture, pores, tonal variation and realistic highlights.
- ✅ Believable eyes, pupils, eyelids, reflections and gaze.
- ✅ Natural hair strands, hairlines, eyebrows and eyelashes.
- ✅ Realistic facial asymmetry and expressions.
- ✅ Accurate anatomy, hands, fingers, ears, body proportions and posture.
- ✅ Physically plausible lighting, shadows, reflections, lens perspective and depth of field.
- ✅ Avoid plastic skin, beauty-filter smoothing, generic AI faces, over-sharpening and synthetic rendering.
- ✅ Offer photographic directions such as Natural, Professional Creator and Editorial while preserving identity.
- ✅ Do not claim that any prompt or model can guarantee an undetectable synthetic image.

### 2.3 Stable dynamic human motion
- ✅ Natural breathing, blinking, eye movement and posture adjustments.
- ✅ Conversational movement, facial expressions, listening reactions and hand gestures.
- ✅ Walking, turning, sitting, standing, reaching and product interaction.
- ✅ Full-body movement with believable balance, weight transfer, gait and joint articulation.
- ✅ Realistic hand-object contact, gripping, lifting and release.
- ✅ Consistent face, hair, clothing, accessories and body proportions throughout a clip.
- ✅ Camera behaviours: locked, controlled handheld, tracking, pan, tilt, push-in and pull-back where supported.
- ✅ Motion intensity controls: Low, Medium and High.
- ✅ Motion presets: Natural Presence, Creator Talking, Product Demonstration, Walking, Lifestyle Interaction, Fashion Movement, Full-Body Action and Custom Motion.
- ✅ Prefer a simpler stable action over several simultaneous actions that compromise realism.

> 2.2 and 2.3 are built as prompt instructions and controls. How well each video model follows them is not yet proven on real clips.

### 2.4 Multi-model influencer pipeline
A coordinated workflow in which each model has a defined responsibility:
1. ✅ Reference analyser — interprets source photographs.
2. 🟡 Identity architect — builds and maintains the approved identity package.
3. ✅ Human motion planner — creates a physically plausible action sequence.
4. ⬜ Prompt engineer/video director — creates provider-specific generation instructions.
5. ✅ Video generator — produces the actual footage.
6. 🟡 Independent visual QC — inspects the generated video.
7. ⬜ Final creative director — evaluates the result against the brief and evidence.

Use different models where their capabilities add measurable value. Do not send redundant calls to multiple models or generate multiple expensive videos without approval.

### 2.5 Influencer quality assessment
- 🟡 Identity consistency.
- ⬜ Facial and skin realism.
- ⬜ Eye and expression quality.
- ⬜ Hair detail.
- 🟡 Anatomy and hand integrity.
- 🟡 Motion naturalness.
- 🟡 Temporal stability.
- ⬜ Lighting and photographic realism.
- ✅ Human review and accept/reject feedback.
- 🟡 Defect locations and supporting evidence in reports.

---

## 3. UGC Studio

### 3.1 Reference-led UGC creation
- ✅ Upload product photographs separately from influencer identity references.
- ✅ Keep product references and human identity references in distinct roles.
- 🟡 Support multiple product angles where the provider supports them.
- 🟡 Preserve product geometry, packaging, colours, labels and visible brand details as far as the model allows.
- ✅ Plan believable physical interaction with the product.
- ⬜ Use the influencer identity package consistently across relevant shots.

### 3.2 UGC creative formats
- ✅ Authentic Creator Review.
- ✅ Unboxing.
- ✅ Product Demonstration.
- ✅ Lifestyle Integration.
- ✅ Aesthetic Product Showcase.
- ✅ Problem–Solution.
- ✅ Additional category-specific formats for beauty, fashion, food, electronics, home, fitness and jewellery.

### 3.3 Creative intelligence
- ✅ Generate meaningfully different concepts for the same product and influencer.
- ✅ Vary hooks, story angles, settings, demonstrations and calls to action.
- 🟡 Avoid near-identical variations.
- ✅ Create scripts, shot lists, dialogue and production plans.
- ✅ Include natural speech, expressions and gestures.
- ⬜ Assess product fidelity, influencer identity and storytelling quality.

---

## 4. Story Studio and Director

- ✅ Story input converted into a structured production plan.
- ✅ Story analysis that recommends quality, duration, look and shot plan.
- ✅ Story beats with dependencies, visual evidence requirements and optional/combinable status.
- ✅ Timed action and motion plans.
- ✅ Clear opening, development, climax and ending.
- ✅ Shot-level camera angle, movement, speaker, listener reaction and delivery direction.
- ✅ One primary speaker per shot where practical.
- ✅ Dialogue separated from visual descriptions.
- ✅ Continuity across characters, props, clothing, location and action.
- 🟡 More natural storytelling and less disconnected scene generation.
- ✅ Budget-friendly shot planning by default, approximately one shot per 5–6 seconds where appropriate.
- ✅ Remove only dispensable silent extra angles when fitting a duration; preserve dialogue, narration, opening, ending and key story moments.
- ✅ Support longer stories within actual provider limits.
- ✅ Manual shot editing and individual shot remake.
- ✅ Better handling of model-specific native voice and narration capabilities.

---

## 5. Video Generation and Motion Quality

- 🟡 Full, purposeful movement rather than minimal image animation.
- ⬜ Use the highest genuine frame rate supported by the selected provider.
- 🟡 Provider-specific prompts and settings.
- 🟡 Image-to-video and multiple-reference workflows when supported.
- ✅ Motion planning before generation.
- ✅ Start pose, intermediate action phases and end pose.
- 🟡 Continuity-aware segmentation for actions that require multiple clips.
- ✅ Use the preceding approved clip state as a continuity reference where reliable.
- 🟡 Detect frozen motion, abrupt pose changes, flicker, face drift and body deformation.
- ✅ Do not claim 30–60 FPS unless the provider actually outputs the requested frame rate.
- ✅ Do not simulate higher frame rates by duplicating frames.
- ✅ Avoid automatic provider switching or regeneration without user approval.

---

## 6. Audio and Sound Design

- ✅ Generate or preserve native character speech when the selected model supports it.
- 🟡 Make narration mandatory for workflows using models without native voice when the story requires spoken content.
- ✅ Preserve original audio in Clipper workflows.
- ✅ Merge video clips before applying final narration, sound effects, ambience and background music.
- ✅ Do not generate or mix sound effects independently into every source clip.
- ✅ Add narration, SFX, ambience and BGM in the final post-merge audio stage.
- ✅ Select appropriate narrator voice and gender based on the production brief or user choice.
- ✅ Keep character dialogue audible and avoid replacing it with unrelated narration.
- ✅ Dynamically duck background music under speech.
- ✅ For Clipper link transformations, optional subtle background music should sit approximately 15–20% relative to original audio as an initial target, with dynamic ducking.
- ✅ Preserve audio/video synchronisation.
- 🟡 Avoid unintended silence, clipping and abrupt audio transitions.

---

## 7. Clipper and Video Transformation

### 7.1 Link-based workflow
- ✅ Accept one or multiple video links where lawful and technically supported.
- ✅ Validate accessible sources and explain unsupported links.
- ✅ Allow users to choose transformation styles.
- ✅ Intelligently combine multiple source videos when requested.
- ✅ Preserve original audio and synchronisation.
- ✅ Apply optional subtle background music after clips are assembled.

### 7.2 Visual styles
Potential transformation looks discussed:
- 🟡 Pixel.
- 🟡 Minecraft/voxel.
- 🟡 Game.
- 🟡 Anime.
- 🟡 Retro camera.
- ⬜ Other genuinely generative visual transformations.

### 7.3 AI restyling status and qualification
- ✅ Keep public AI restyling switched off until a provider passes full-video benchmarks.
- ✅ Existing free filters can remain available.
- ✅ Do not disguise simple filters as full AI restyling.
- ✅ Retain internal benchmarking tools and restyling profiles for future model testing.
- 🟡 Test full MP4 playback, motion, identity, products, backgrounds, temporal consistency and audio.
- ✅ Do not ship a model based only on attractive still frames.
- ✅ Re-enable only when a model demonstrates reliable whole-scene transformation and acceptable motion quality.

---

## 8. Quality Control (QC) and Review

### 8.1 Technical QC
- ✅ FFmpeg/FFprobe-based checks where available.
- ✅ File decodability and metadata.
- ✅ Resolution, duration and actual frame rate.
- ✅ Black frames, frozen frames and duplicated frames.
- ✅ Abrupt transitions and encoding defects.
- ✅ Individual clip, adjacent-cut and completed-film checks.
- ✅ Cache checks by file content.
- ✅ Report unreadable files clearly; retain other usable output where possible.

### 8.2 Visual and creative QC
- 🟡 Identity drift and face distortion.
- 🟡 Hand and body deformation.
- 🟡 Motion quality and continuity.
- ✅ Camera movement versus actual subject movement.
- 🟡 Background and object consistency.
- ⬜ Product fidelity.
- ✅ Story beat coverage and visual evidence.
- 🟡 Dialogue and scene continuity.
- ✅ AI review disabled by default, with explicit user activation and cost visibility.
- ✅ Do not judge audio from still frames.
- ✅ Use video-capable models for full-video/audio assessment when supported.

### 8.3 QC reporting
- ✅ Technical score out of 100 where measurable.
- ✅ Critical, Warning and Note severity.
- ✅ Critical defects cap the score and prevent a Passed status.
- ✅ Notes should not create artificial penalties.
- ✅ Quiet scenes should not be penalised simply for low movement.
- ✅ Distinguish technical validity from creative success.
- ✅ History statuses: Passed, Warning and Failed.
- ✅ Manual remake should recheck the new clip and adjacent cuts.
- ✅ No automatic regeneration.

---

## 9. VD0 Intelligence

- ✅ Record prompts, prompt versions, models, settings, provider, cost, duration and QC.
- ✅ Track user ratings for shots and completed films.
- ✅ Associate remakes with previous takes.
- ✅ Learn model performance by model, shot type and motion category.
- 🟡 Require multiple examples and user approval before lessons are applied.
- ✅ Apply lessons only to relevant model/shot categories.
- ✅ Support rollback of approved lessons.
- ✅ Keep technical QC, AI judgement and human feedback as separate evidence types.
- 🟡 Track estimated versus actual costs.
- ✅ Include model and rubric versions in AI review cache keys.
- ✅ AI review optional, disabled by default, with explicit cost confirmation and usage limits.
- ✅ No automatic self-regeneration, remakes or model switching.
- 🟡 Benchmark model performance over time.

---

## 10. Meta Ecosystem Integration

A modular Meta integration rather than just a social login button.

### 10.1 Identity
- ⬜ Optional Meta/Facebook login.
- ⬜ Retain existing email and Google login.
- ⬜ Request only the permissions needed for a feature.
- ⬜ Support account disconnect and token revocation.

### 10.2 Social publishing
- ⬜ Connect eligible Instagram professional accounts and Facebook Pages.
- ⬜ Prepare and publish supported content.
- ⬜ Schedule eligible posts where supported.
- ⬜ Retrieve social performance insights.
- ⬜ Respect Meta app review, permissions and account eligibility.

### 10.3 Ads and UGC workflows
- ⬜ UGC submission and review.
- ⬜ Creative approval workflows.
- ⬜ Prepare ad creatives and campaign drafts.
- ⬜ Retrieve advertising metrics where authorised.
- ⬜ Require explicit approval before publishing or spending advertising budget.
- ⬜ No autonomous ad spend.

### 10.4 Future wearables and Live Worlds
- ⬜ Investigate Meta Wearables Device Access Toolkit and supported device capabilities.
- ⬜ Explore a mobile companion application for capture and creator workflows.
- ⬜ Potential features: capture, shot guidance, scene understanding and creator assistance.
- ⬜ Investigate artistic Live Worlds transformations only where hardware and APIs support the required output.
- ⬜ Do not assume camera access means VD0 can replace the glasses' live display.
- ⬜ Explore Meta AI connector/service interoperability where supported rather than duplicating native Meta AI capabilities.

---

## 11. VD0 MCP — Model Context Protocol

Build a standalone, authenticated MCP server so external AI assistants and agents can use VD0.

### 11.1 Capability groups
- ⬜ Influencer MCP: identity analysis, influencer management and reference retrieval.
- ⬜ Video MCP: planning, generation, status and asset retrieval.
- ⬜ UGC MCP: concepts, scripts and production plans.
- ⬜ Quality MCP: technical and visual inspection.
- ⬜ Creative MCP: storyboards, story analysis and shot plans.
- ⬜ Intelligence MCP: history, benchmarks and approved lessons.
- ⬜ Social MCP: authorised connected accounts, post preparation and analytics.

### 11.2 MCP interface
- ⬜ Tools for actions.
- ⬜ Resources for read-only VD0 data.
- ⬜ Prompts for reusable production workflows.
- ⬜ Streamable HTTP transport.
- ⬜ Official maintained MCP SDK.
- ⬜ OAuth 2.1-compatible remote authentication.
- ⬜ User and tenant isolation.
- ⬜ Permission scopes, audit logging and rate limits.
- ⬜ Asynchronous job IDs for long-running video generation.
- ⬜ Cost estimates and explicit approval for paid or consequential operations.
- ⬜ No provider secrets exposed to MCP clients.
- ⬜ No duplicate generation engine; reuse existing VD0 services.

### 11.3 Potential MCP clients
- ⬜ ChatGPT.
- ⬜ Claude.
- ⬜ Cursor and other IDE agents.
- ⬜ Other MCP-compatible applications and autonomous agents, subject to their support and permissions.

---

## 12. Social, Distribution and Creator Operations

- 🟡 Prepare platform-specific versions of generated videos.
- ✅ Support aspect ratios and formats based on destination requirements.
- ✅ Create captions, titles, descriptions and hashtags.
- ⬜ Prepare content calendars.
- ⬜ Manage approval before publishing.
- ⬜ Retrieve authorised post analytics.
- ⬜ Compare creative performance where data is available.
- ⬜ Keep platform-specific permissions and publishing capabilities explicit.

---

## 13. Live Worlds and Interactive Experiences

Exploratory future direction:
- ⬜ Transform visual environments into different artistic worlds.
- ⬜ Explore real-time or near-real-time scene transformation.
- ⬜ Support mobile and compatible wearable devices.
- ⬜ Separate captured reality, generated environment and display output.
- ⬜ Investigate latency, frame rate, battery, connectivity and device constraints.
- ⬜ Use provider/device capability detection.
- ⬜ Avoid claiming real-time transformation until it has been demonstrated on supported hardware.
- ⬜ Preserve user control and clear boundaries between captured footage and generated effects.

---

## 14. Model and Provider Intelligence

- ✅ Maintain a capability registry for image, video, vision, text and voice models.
- ⬜ Record supported reference-image counts and roles.
- 🟡 Track image-to-video, video-to-video, native audio, duration, resolution and frame-rate support.
- 🟡 Track actual cost and latency.
- 🟡 Benchmark motion, identity preservation, scene consistency and quality by task.
- ⬜ Use provider-specific prompt templates.
- 🟡 Select models based on measured performance and task requirements.
- ✅ Make limitations visible.
- ✅ Do not assume a model supports a feature because another model does.
- ✅ Allow manual model selection and preserve user overrides.

---

## 15. Developer Platform and Extensibility

- 🟡 Modular service architecture.
- 🟡 Stable internal APIs.
- ⬜ MCP integration.
- ⬜ Developer-facing connection and permission management.
- ✅ Reusable production templates.
- ✅ Structured generation and QC reports.
- 🟡 Versioned prompts and workflows.
- ⬜ Secure user-owned provider credentials.
- 🟡 Audit trails and cost reporting.
- ⬜ Future support for enterprise and external creative applications.

---

## 16. Suggested Delivery Roadmap

This is a proposed sequencing strategy, not a committed schedule.

### Foundation
1. ✅ Audit current architecture and provider capabilities.
2. 🟡 Improve model capability registry.
3. 🟡 Harden reference management and identity anchors.
4. 🟡 Improve motion planning and provider-specific prompts.
5. 🟡 Strengthen technical and visual QC.

### Production quality
6. 🟡 Multi-model influencer pipeline.
7. ⬜ Photorealism and stable-motion benchmarks.
8. 🟡 UGC reference fidelity and creative diversity.
9. ✅ Storytelling and continuity improvements.
10. ✅ Final audio post-production workflow.

### Platform expansion
11. ⬜ MCP server and external agent integrations.
12. ⬜ Meta authentication and social account connections.
13. ⬜ Publishing and analytics workflows.
14. ⬜ Developer and enterprise capabilities.

### Exploratory innovation
15. ⬜ Meta wearables and mobile companion.
16. ⬜ Live Worlds and supported real-time experiences.
17. ⬜ Further model/provider integrations as capability and quality improve.

### Post-production (sections 19 and 20)
18. ✅ Colour Grading Studio (in Clipper, Keep everything).
19. ⬜ VFX engine and Creative Library.
20. 🟡 Automatic shot matching (built; judges light and colour, not content).

### Camera Intelligence (section 21)
21. 🟡 Camera Director and vocabulary, then camera-reference library, then camera QC.

---

## 17. Non-negotiable product rules

- ✅ Do not break working features to introduce future capabilities.
- ✅ Do not replace the API-based generation architecture with an unnecessary local generation pipeline.
- ✅ Do not assume unsupported provider features.
- ✅ Do not hide or misrepresent model limitations.
- ✅ Do not silently fall back to unrelated filters.
- ✅ Do not automatically regenerate or remake videos.
- ✅ Do not perform hidden paid AI calls.
- ✅ Do not publish content or spend advertising budget without explicit approval.
- 🟡 Keep original references immutable.
- ✅ Keep identity, product, environment and motion references distinct.
- ✅ Keep technical QC separate from creative judgement.
- 🟡 Inspect actual video playback, not just still frames.
- 🟡 Track estimated and actual costs.
- ✅ Preserve user control over models, generation and connected accounts.
- ✅ Implement incrementally with tests and measurable acceptance criteria.

## 18. Status and interpretation

This document consolidates features discussed across VD0 planning conversations. Some items are existing or previously reported as implemented, some are improvements to existing workflows, and others are future proposals or exploratory concepts.

The roadmap does not imply that every feature is currently available, technically validated, funded or scheduled. Before implementation, audit the current codebase, verify provider documentation and capabilities, estimate cost, define acceptance tests and obtain approval for any consequential changes.

---

## 19. Post-production: Colour Grading Studio (build first)

Better-looking, more consistent films with FFmpeg only: no paid AI calls, no OpenRouter, no regeneration.
**Build order (decided 2026-12-08):** 1. Colour grading · 2. VFX engine and Creative Library (section 20) · 3. Automatic shot
matching (19.4). One post-production system, not two disconnected ones.

**Film pipeline:** generate shots → clip checks → stitch → colour correction and shot matching → creative look → VFX and
graphics → final audio mix → final QC → export.

Built in lib/grade.js and shown in Clipper (Keep everything). A Story film is graded by adding it there as a video.
Shot matching was built together with grading, ahead of the VFX work.

Earlier audit list: lib/enhance.js (six free grades already), lib/filters.js, lib/restyle-profiles.js, lib/stitch.js and
the export settings. Keep the working filters.

### 19.1 Looks
- ✅ Editable presets as parameters, never changes to the source file.
- ✅ Twenty presets: Cinematic Teal & Orange, Film Print, Analog Film, Dark & Moody, Luxury Commercial, Documentary Natural, Vintage, Horror, Neon Cyberpunk, Travel & Lifestyle, Soft Pastel, Bleach Bypass, Noir, Warm Sunset, Cool Winter, Music Video, Clean Social, Beauty & Skincare, Food Commercial, Sports & Action.
- 🟡 3D .cube LUTs with source, version, licence and colour space, copied to R2 when set up. Rec.709 only; not yet tried in a real render or against a real bucket.

### 19.2 Controls and scopes
- ✅ Exposure, contrast, temperature, tint, saturation, vibrance.
- ✅ Highlights, shadows, whites, blacks, three-point RGB curves, HSL.
- 🟡 Lift, gamma, gain and offset. Today: sliders per channel, not colour wheels.
- ✅ Vignette, bloom, sharpening, film grain.
- ✅ Histogram, waveform, RGB parade and vectorscope of a preview frame.

### 19.3 Interface
- ✅ Colour Grading section with preset browser, before/after preview and strength slider.
- ✅ Apply to one shot, selected shots or the whole film; reset; save own preset; switch off.
- ✅ Original footage is always kept.

### 19.4 Automatic shot matching
- ✅ Measure exposure, white balance, luminance, saturation, colour spread, clipping and skin tone per shot.
- ✅ Restrained corrections within a scene, with a strength control.
- 🟡 Keep intended differences. Big jumps in light or colour are left alone and any shot can keep its own look; it does not understand the picture.

### 19.5 Technical rules, QC and proof
- Keep frame rate, aspect ratio, resolution and audio sync; handle portrait, landscape, square and variable frame rate.
- Avoid extra encodes and export colour shifts; cache by source hash, settings and processing version.
- Treat HDR and SDR explicitly; never apply a LUT that does not match the footage.
- Do not claim exact film-stock emulation, or that shot matching works, without checking real renders.
- 🟡 QC for clipping, crushed shadows, strong colour, uneven exposure and sync. Unexpected colour shifts are not checked.
- 🟡 Before/after render tests on faces, warm and cool light, outdoor, night, product and separate generations (work/grade). No real food footage.

---

## 20. Post-production: Creative Library and VFX Engine (second)

A licensed asset library on Cloudflare R2 that guides planning and finishes films. It is not model training.
Three uses, kept separate: **creative reference** (improves prompts), **generation reference** (sent to a model only when
its documented abilities allow) and **production asset** (composited in editing).

### 20.1 Storage
- 🟡 R2 storage. Today: lib/objstore.js shares render files; there is no asset library.
- ⬜ Private bucket, signed upload and download links, large multipart uploads, versions, delete, integrity and type checks.
- ⬜ Folders for VFX, transitions, motion references, footage, motion graphics, audio and metadata.
- ⬜ Thumbnails, previews and storage usage.

### 20.2 Assets
- ⬜ VFX overlays: smoke, fire, explosions, sparks, particles, dust, rain, snow, fog, light leaks, lens flares, grain, textures.
- ⬜ Transitions: film burn, camera flash, whip, glitch, zoom, cinematic wipe.
- ⬜ Motion references (camera, human, product, environment), environment footage, titles, typography, HUD, lower thirds.
- ⬜ Sound effects and ambience; own categories and tags.

### 20.3 Asset intelligence and licences
- ⬜ Technical metadata with FFprobe: duration, size, frame rate, codec, audio, alpha, colour profile.
- ⬜ Descriptions and tags; a vision model only on sampled frames when needed, cached by file hash.
- ⬜ Plain search free; meaning-based search only if an embedding provider is configured.
- ⬜ Licence, commercial use, attribution, modification, redistribution, evidence, source and import date per asset.
- ⬜ Unverified assets are never used automatically in commercial work.

### 20.4 VFX engine
- 🟡 Transitions between shots. Today: FFmpeg xfade transitions chosen by the orchestrator.
- ⬜ Alpha compositing, position, scale, crop, opacity, blend modes, timing, masks and layer order.
- ⬜ Motion graphics and sound effects from the library.

### 20.5 Director and interface
- ⬜ Shot plan may suggest asset IDs, purpose, timing, position, blend and opacity; the user previews and accepts or rejects.
- ⬜ Effects that can be composited are not asked of the video model.
- ⬜ Creative Library page: browse, search, filter, preview, upload, bulk import, licence details, collections, usage, replace and delete.

### 20.6 Rules
- Do not replace the generation pipeline, enable AI restyling, train models automatically or regenerate videos.
- Do not expose private assets or R2 keys. No OpenRouter calls for routine library work.
- Any LoRA or fine-tuning is a separate, benchmarked, licence-checked project.

---

## 21. Cinematic Camera Intelligence Engine

Source: a public write-up about a comic-style story channel, studied frame by frame. Its figures (camera moving 98.6% of the time,
a new picture about every 1.8 s, 160 words a minute, 1–4 word captions) are that author's measurements of 14 videos, not rules
for every video, and are not checked by us. Use them as references only. Do not copy the channel's footage, characters or exact
style; VD0 builds its own original treatments. One reusable engine for Illustrated Story, cinematic films, UGC, product ads and
explainers, not a second pipeline next to the existing one.

**The idea to test first: keep what a shot looks like apart from how the camera moves.** Reference A (approved start frame, character
sheets, location) sets the look; Reference B (a short clip with only the wanted camera move, nothing else similar) sets the camera.
The write-up reports that giving the model one start frame plus a camera-only clip worked, while copying whole videos, using
start and end keyframes, or sliding one big picture did not. That is one person's result with one model. It only works on models
that take these inputs and read them this way, so it is benchmarked per model before it is offered.

### 21.1 Audit before building
- ⬜ Inspect the Director, shot schema, provider adapters, QC V2, FFmpeg, History and Intelligence, and R2 first. Reuse them; keep every existing feature.
- ⬜ Check which models accept a start frame, several reference pictures and a camera-reference video (lib/models.js, lib/capability.js).

### 21.2 Camera Director and vocabulary
- 🟡 A camera instruction per shot. Today: camera angle and movement in the shot plan, and Fixed or Moving shot.
- ⬜ Moves: sideways track, crane up, push in, whip pan, dolly, orbit, low-angle follow.
- ⬜ Each instruction holds type, direction, speed, duration, framing, subject tracking, foreground passing the lens, depth, and start and end composition.
- ⬜ Moves chosen for the story moment (hook, introduction, discovery, tension, action, reveal, twist), including deliberate stillness. A camera that never stops can tire the viewer.
- ⬜ Push-ins capped near 2x, because bigger ones tend to make the model cut. Never write a character leaving the frame.

### 21.3 Look and shot composition
- 🟡 Approved character and location sheets, with one start frame per shot. Today: start frames in UGC and sheets in Illustrated Story.
- ⬜ Character and location approval before any shot is made, across every workflow.
- ⬜ Original, reusable style presets (for example ink outlines, flat colour, painted backgrounds) written by us.

### 21.4 Camera-reference library
- 🟡 A reference video as a motion guide. Today: a driver clip for people's movement.
- ⬜ Camera-only reference clips in R2 (track_left_slow, crane_up_reveal, push_in_emotional, whip_pan_transition and more) with duration, direction, speed, framing, licence and which models support them.
- ⬜ Original or properly licensed footage only; never another channel's clips. Any text is removed from a reference first.
- ⬜ Instructions that the clip is for camera movement only, listing what to ignore (people, clothes, colours, text).

### 21.5 Generation and cost
- ⬜ Camera-reference mode only for models that support it; never a silent switch to another model.
- ⬜ A cheap low-resolution check first. Telling apart making a candidate, upscaling it, and remaking it larger; each has its own price, shown before approval.
- ⬜ Provider test for camera-reference support, camera accuracy, character consistency and cost before a model is trusted with it. HappyWan was the author's pick; ours is untested.

### 21.6 Checks
- ⬜ Camera QC: did the move happen, in the right direction and speed?
- ⬜ Character, location and clothing consistency; morphing backgrounds; things appearing or vanishing.
- ⬜ Reuse QC V2 and record results in History and Intelligence.

### 21.7 Audio
- Keep the current order: stitch the film first, then narration, effects and music.
- Splitting a model's own sound (for example with Demucs) is an optional tool, used only when a model's sound is worth keeping, never a required step.

### 21.8 Rules
- Do not build around one video model, copy another creator's material, or add paid services or regeneration without approval.
- Do not claim a model supports a camera move until it has been tested.
- Do not commit, push or deploy.
