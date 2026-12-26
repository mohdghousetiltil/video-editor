# Backend image for Railway: Node + ffmpeg (stitching, Shorts editing, captions) + yt-dlp (Shorts from links).
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
# Map documentary frames are drawn in Python (assets/mapdoc)
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-numpy python3-opencv python3-pil && rm -rf /var/lib/apt/lists/*
# Face matching (lib/face) needs OpenCV 4.8+ for its detector model; Debian's python3-opencv is older, so it gets its own small venv
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv && rm -rf /var/lib/apt/lists/* \
 && python3 -m venv /opt/face && /opt/face/bin/pip install --no-cache-dir numpy opencv-python-headless pillow
ENV FACE_PYTHON=/opt/face/bin/python
# the film renderers (map, archive, documentary) use the same venv: pip wheels are self-contained, unlike the Debian packages
ENV MAPDOC_PYTHON=/opt/face/bin/python
# Narration figure cards are drawn by HyperFrames in a headless Chrome (lib/narration-graphics.js; FFmpeg if it fails)
RUN apt-get update && apt-get install -y --no-install-recommends chromium && rm -rf /var/lib/apt/lists/*
ENV HYPERFRAMES_BROWSER_PATH=/usr/bin/chromium
# yt-dlp standalone build; rebuild the image now and then to pick up site fixes
ADD https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux /usr/local/bin/yt-dlp
RUN chmod +x /usr/local/bin/yt-dlp
WORKDIR /app
# runtime dependencies (pg for the render job queue); dev dependencies (PGlite, tests only) are left out
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js shorts.js glitch.js ./
COPY lib ./lib
COPY agent ./agent
COPY tools/asset-library/index.json ./tools/asset-library/index.json
COPY routes ./routes
COPY public ./public
COPY fonts ./fonts
COPY assets ./assets
COPY db ./db
ENV NODE_ENV=production DATA_DIR=/data
EXPOSE 8080
# one image, two Railway services: the web service runs this as is; a render worker sets RENDER_ROLE=worker
CMD ["node", "server.js"]
