---
name: production-engineering
description: Generation pipelines, editing, rendering, FFmpeg, Three.js scenes and assets.
agents: orchestrator, core, reviewer
triggers: render, rendering, ffmpeg, export, edit, editing, stitch, pipeline, file, mp4, 3d, asset, assets
---
## Rules
- Start pictures are 9:16 before filming; the finished file is 1080x1920 with sound around -20 dB.
- A step that fails is retried or fixed on its own; paid work is never repeated by accident.

## Guidance
- Reuse an unchanged request instead of paying again.
- A server restart ends running jobs; say so when a job is lost and what it cost.
