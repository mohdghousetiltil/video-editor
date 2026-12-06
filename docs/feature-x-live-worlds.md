# Feature X: VD0 Live Worlds

Status: proposed, not started. When the owner says "feature X", this is the feature.

Live Worlds is a new, independent real-time camera experience inside VD0. The user opens a desktop webcam or a phone camera, picks a world, and sees their surroundings transformed while the camera moves.

Examples:
- A normal street becomes a neon cyberpunk city.
- A living room becomes a hand-painted anime environment.
- A park becomes an enchanted fantasy forest.
- An office becomes a futuristic digital world.

This is not a colour filter, a translation feature or a video-generation page. The system has to understand the camera image, separate objects and surfaces, follow their movement and apply a coherent transformation.

## The worlds

| World | Look |
| --- | --- |
| Neon Cyberpunk | Neon cyan, magenta and purple light, glowing building and object edges, holographic signage, haze, bloom and reflections |
| Anime | Illustrated surfaces, stylised outlines, simplified shading, painterly backgrounds, soft cinematic light |
| Fantasy Realm | Magical light, glowing plants, floating particles, fog, mystical light sources |
| Toon | Rounded illustrated shading, bold outlines, bright colours, simplified surfaces |
| Digital Matrix | Wireframes, scanning lines, data particles, grids, holographic surfaces, glowing edges |
| Horror | Dark atmosphere, desaturated or selective colour, volumetric-looking fog, distorted lighting, controlled noise |

Each world has its own rendering profile, not only a different tint.

## Live controls

Intensity, camera switching (front/rear), pause and resume, freeze frame, capture screenshot, record the transformed video, performance mode, and an instant return to the original camera view.

## Architecture: hybrid

| Component | Approach |
| --- | --- |
| Camera | Browser `getUserMedia()` |
| Rendering | WebGL first, WebGPU where supported, canvas fallback |
| Segmentation | Local segmentation model |
| Depth | Lightweight monocular depth estimation |
| Object recognition | Optional vision model |
| Tracking | Optical flow and object tracking |
| Visual transformation | GPU shaders and layered scene rendering |
| AI enhancement | Optional real-time video inference provider (own adapter) |
| Recording | `MediaRecorder`, recording the transformed canvas |
| Backend | Existing VD0 Node/Worker architecture, authentication and ownership checks |

Pipeline: live camera, then frame processing (scaling, pacing, stabilisation), then scene understanding (segmentation, depth, objects, tracking), then the world renderer (WebGL/WebGPU, materials, lighting, effects), then output (live preview, screenshot, recording).

Two ways to build it, and why VD0 takes the hybrid:
- **Real-time rendering** processes frames continuously with GPU effects, segmentation, depth and tracking. It is fast enough to be live, but limited to what the pipeline can do.
- **Generative video transformation** has an AI model rebuild the scene in a new style. It is far more dramatic, but ordinary video-generation APIs are asynchronous and cannot serve a live camera.

Local real-time rendering is the live experience. A generative layer is optional, and only when a genuinely low-latency streaming model exists.

## Honest limits

- Neon outlines, colour changes, particles and holographic effects run locally at interactive frame rates.
- Turning a real building into a consistently animated fantasy building needs neural rendering, 3D reconstruction or a real-time generative video model, with more latency. Shaders and segmentation cannot do that.
- Do not send every camera frame to OpenRouter or another paid API: too expensive and too slow for a live experience.
- Ordinary OpenRouter video-generation endpoints are not a continuous low-latency camera service. A real-time provider would need its own adapter and streaming interface.
- If no suitable provider is configured, label the mode "local real-time transformation". Never present basic filters as complete generative world reconstruction.

## Build brief for the coding agent

Inspect the repository first and write a short plan: existing structure, new files, reusable dependencies, browser and mobile compatibility, rendering capabilities, and any external provider genuinely needed. Check for concurrent coding sessions before touching shared files and preserve their work. Do not replace the existing architecture. Do not commit, push or deploy.

### 1. A separate Live Worlds experience
- New navigation entry "Live Worlds" with its own page and frontend module, in the existing VD0 UI conventions.
- Must not interfere with Story, Single Clip, Clipper, Influencers, UGC, Intelligence, History or existing production formats.
- Immersive, camera-first layout: the preview takes most of the screen.
- Controls: start and stop camera, switch camera, world selector, intensity slider, performance selector, pause/resume, screenshot, start/stop recording, return to the original view.
- Clear permission and device-error messages. Never access the camera without an explicit user action.

### 2. Camera
- MediaDevices API; permission requested only after the user presses Start.
- Rear camera preferred on mobile (environment-facing); desktop webcam; front/rear switching when several cameras exist.
- Handle permission denial, no device, disconnection, tab visibility changes and duplicate streams.
- Stop all tracks on exit.
- Do not store or upload raw footage unless the user asks for a feature that needs it. The preview is a local video element feeding the renderer; nothing is uploaded continuously.

### 3. Rendering modules (kept separate)
- `LiveWorldsCamera`: owns the stream, selection and permissions.
- `LiveWorldsRenderer`: renders the transformed feed, manages GPU resources and lifecycle.
- `LiveWorldsScene`: holds scene-understanding results (masks, depth, tracked objects).
- `LiveWorldsWorldProfiles`: the visual identity of each world.
- `LiveWorldsEffects`: lighting, atmosphere, materials, outlines, particles.
- `LiveWorldsRecorder`: records the transformed output, not the original camera feed.
- `LiveWorldsSettings`: stores preferences, never footage.

### 4. Scene understanding
- Layered: person and background segmentation, object segmentation, monocular depth, optical flow, tracking, scene classification, as far as technically available.
- Prefer local inference; reuse existing dependencies and do not add overlapping ML libraries; no cloud vision call per frame.
- If inference is too slow: analyse periodically, reuse the last result between runs, track movement in between, recompute on large scene changes. Keep the preview responsive.
- If a capability is unavailable, use an explicit fallback and never claim segmentation, depth or tracking is active.

### 5. Transformation
Implement the strongest reliable real-time transformation the architecture supports, with the six profiles above. Define an optional adapter for a real-time generative inference service that supports streaming or low-latency frame input, a persistent session, a style reference or world prompt, temporal consistency, output frame streaming, cancellation, and usage and cost reporting. Do not hardcode an assumed provider endpoint.

### 6. Temporal consistency
No flicker and no random per-frame change: temporal smoothing, stable masks, tracking between inference frames, consistent colour and materials, stable particles, smooth transitions, frame interpolation only where safe. For remote inference use session continuity and reference frames.

### 7. Living world
Subtle neon flicker, drifting particles, moving clouds and fog, floating fantasy lights, scanning digital structures, light rays and reflections that respond to camera movement. Coherent, not noisy, and adjustable by intensity.

### 8. People and objects
People stay recognisable and are treated as foreground (separation, stylised rendering, edge preservation, smoothed masks). No face recognition, no identification of individuals, no inference of sensitive attributes, no saved facial data. If foreground segmentation fails, fall back to a coherent whole-frame treatment.

### 9. Performance
- Adaptive quality. Desktop aims for 30 FPS at an adaptive resolution; mobile 24-30 FPS where hardware allows. Never promise 60 FPS everywhere.
- Low-performance fallback: lower resolution, fewer inference runs, simpler particles.
- Do not block the UI thread; use workers only where needed; watch GPU memory; dispose textures and framebuffers on world change and exit.
- Show an indicator: FPS, rendering resolution, processing mode, inference status and approximate latency where measurable.
- Modes: Performance, Balanced, Quality.

### 10. Layout
- Desktop: large central preview, world selector, compact controls, camera selection, performance details.
- Mobile: full-screen camera, large controls, bottom world selector, camera flip, capture and record, safe areas, no hover dependence, portrait and landscape. Test real touch interaction.

### 11. Screenshot and recording
Capture the rendered output at the right aspect ratio with the current world and intensity. Record the transformed canvas with `MediaRecorder` and supported codecs. Handle start, stop, duration, download, unsupported codecs, interruption and camera disconnection. Never upload silently; saving to History is an explicit action that respects ownership rules.

### 12. Cost and privacy
- Local rendering has no per-frame API charge.
- No continuous frames to OpenRouter, no automatic paid AI calls, no background video generation.
- A remote generative session needs explicit user selection, a cost estimate before it starts, a clear stop button, and termination on exit.
- No raw frames persisted by default; no footage transmitted without explicit consent.

### 13. Backend and provider
Local rendering stays independent of the video-generation pipeline. If remote inference is added: a dedicated adapter, credentials server-side only, authentication and ownership checks, rate-limited session creation, spend tracking (estimated and actual), timeouts and cancellation, media validation, and no logging of camera frames. Do not add a provider just to have one.

### 14. Tests
Camera permission handling, start/stop, switching, stream cleanup, renderer lifecycle, world switching, intensity, segmentation fallback, rendering fallback, recording the transformed output, recording cancellation, session cleanup, mobile layout, no continuous paid API calls, no raw frame uploads in local mode. Use mocked camera streams for automation, and real browser testing on an isolated project copy with no production data.

## Phases and cost

| Phase | Deliverable | Cost profile |
| --- | --- | --- |
| A | Camera, renderer, screenshot and recording | No per-frame AI API cost |
| B | Six world styles and animation | Mostly local GPU |
| C | Segmentation, depth and tracking | Local compute |
| D | Optional generative world transformation | Potentially significant API or GPU cost |

Do not build all four in one change. Build and test the camera renderer first, then scene understanding, then assess real-time generative providers. Phase D must not start by wrapping an ordinary asynchronous video-generation API. This keeps VD0's existing video pipeline safe.

## Acceptance criteria

Live Worlds is done only when:
1. The camera opens on desktop and mobile.
2. A selected world visibly transforms the live feed.
3. The result responds as the camera moves.
4. The transformation is clearly more than a colour filter.
5. Foreground subjects are handled coherently.
6. Switching worlds does not restart the camera.
7. Performance adapts to the hardware.
8. Screenshots and recordings show the transformed result.
9. Camera and GPU resources are released.
10. No unexpected paid API calls happen.
11. No footage is uploaded without explicit consent.
12. Existing VD0 features still work.

## Final report the agent owes

Files created and modified; rendering technology; ML models and what they actually do; worlds implemented; desktop and mobile test results; measured FPS and latency on tested devices; whether the result is local rendering or genuine generative transformation; known visual limits; actual and estimated costs; full test results. A UI control existing is not proof that the capability works.
