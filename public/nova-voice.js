// Nova Voice on the chat page: the orb (always on the Nova screen) is the only control. Tap it to talk; tap again to stop. Red is off,
// purple is on. Flick it and it glides. What you say goes through the normal chat (same conversation, memory and tools); Nova's reply
// is spoken sentence by sentence while the next one is made. Talk over Nova and it stops at once. Nothing is sent until you have spoken.
// One controller owns every state: off, listening, hearing, thinking, speaking (shown as idle, listening, understanding,
// processing, speaking, interrupted, error). What she may say besides her answer, what a short line means and whether a
// sound is a person talking are decided in nova-dialogue.js (window.NovaDialogue), nowhere else.
(() => {
  const send = document.getElementById('send'); if (!send || window.vd0Guest) return;
  const D = window.NovaDialogue; if (!D) return;
  const policy = D.createPolicy();
  let det = null, lastVoice = 0, voicedMs = 0, interruptions = 0, wakeFeed = null;
  const MIN_VOICE_MS = 300; // a recording with less real voice than this (rustling, a cough, the TV down the hall) is never sent
  const RATE = 16000, PRE = 0.35, END_SIL = 0.55, MAX_SEC = 60, SAY_MAX = 600; // when a sound counts as you talking: nova-dialogue.js
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'tool nova-mic'; btn.id = 'novaMic';
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';
  // no microphone button in the box any more: the orb is the control (btn stays detached, for its labels)
  const css = document.createElement('style');
  css.textContent = '.nova-mic[data-state="listening"],.nova-mic[data-state="hearing"],.nova-mic[data-state="thinking"],.nova-mic[data-state="speaking"]{box-shadow:0 0 0 2px var(--cyan,#22d3ee) inset;color:var(--cyan,#22d3ee)}';
  css.textContent += '.nova-mic[data-state="standby"]{box-shadow:0 0 0 1px var(--cyan,#22d3ee) inset;color:var(--cyan,#22d3ee);opacity:.7}';
  document.head.appendChild(css);
  const LABEL = { off: 'Talk to Nova', standby: 'Say "Hey Nova". Tap to turn off', listening: 'Listening. Tap to stop', hearing: 'Hearing you', interrupted: 'Interrupted. Go ahead', understanding: 'Understanding', thinking: 'Nova is thinking', speaking: 'Nova is speaking. Talk to interrupt' };
  const input = document.getElementById('input'), err = (t) => { const e = document.getElementById('err'); if (e) e.textContent = t || ''; };
  const holder = input ? input.placeholder : '';

  // The orb is always on the Nova screen: red while voice is off, its usual purple while on. A tap turns voice on or off. While on it swells
  // with the sound (you, or Nova speaking) and sits still while Nova thinks. Drag it, or flick it and it glides, slowing to a soft stop;
  // it stays above the message box and where it stops is remembered. Off, it does not move by itself. Same liquid shader as login.html.
  const orb = document.createElement('div'); orb.className = 'nova-orb'; orb.setAttribute('role', 'button');
  orb.innerHTML = '<canvas></canvas><i class="nova-dot"></i>'; document.body.appendChild(orb);
  // a short line under the orb, only on an empty chat; it fades away while the keyboard is up, while typing, with voice on, and once the chat has messages
  const hint = document.createElement('div'); hint.className = 'nova-hint'; hint.innerHTML = '<b>Nova</b><span> is listening. Go ahead.</span>'; hint.setAttribute('aria-hidden', 'true'); document.body.appendChild(hint);
  // Nova's name has one font for the whole visit, the same on every page, and a different one each time the app is opened: picked once per
  // start (kept for the tab, so every page of it agrees) and never the same as the last start. The script loads the font itself, so a page
  // that doesn't load it never falls back to a plain one.
  const NOVA_FONTS = [['Playfair Display', 'ital,wght@1,600'], ['Fraunces', 'ital,wght@1,600'], ['Cormorant Garamond', 'ital,wght@1,600'], ['DM Serif Display', 'ital@1'], ['Instrument Serif', 'ital@1'], ['Libre Baskerville', 'ital@1'], ['Lora', 'ital,wght@1,600'], ['Bodoni Moda', 'ital,wght@1,600']];
  const novaFont = (() => { let i = -1; try { i = +sessionStorage.getItem('nova-font'); if (!(i >= 0 && i < NOVA_FONTS.length) || sessionStorage.getItem('nova-font') === null) { const last = +localStorage.getItem('nova-font-last'); do { i = Math.floor(Math.random() * NOVA_FONTS.length); } while (NOVA_FONTS.length > 1 && i === last); sessionStorage.setItem('nova-font', String(i)); localStorage.setItem('nova-font-last', String(i)); } } catch { i = 0; } return NOVA_FONTS[i] || NOVA_FONTS[0]; })();
  if (!document.getElementById('nova-font')) { const l = document.createElement('link'); l.id = 'nova-font'; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=' + novaFont[0].replace(/ /g, '+') + ':' + novaFont[1] + '&display=swap'; document.head.appendChild(l); }
  document.documentElement.style.setProperty('--nova-font', '"' + novaFont[0] + '",Georgia,serif');
  // the words after her name: one line picked each time the app is opened (like the font), never the same as the last start, and it stays
  const HINT_LINES = [' is listening. Go ahead.', ' is ready when you are.', ' is all ears. Talk to me.', ' is here. What are we making?', ' is listening. Ask anything.', ' is ready. Just say it.'];
  const hintLine = (() => { let i = 0; try { const k = sessionStorage.getItem('nova-line'); if (k !== null && HINT_LINES[+k]) i = +k; else { const last = +localStorage.getItem('nova-line-last'); do { i = Math.floor(Math.random() * HINT_LINES.length); } while (i === last); sessionStorage.setItem('nova-line', String(i)); localStorage.setItem('nova-line-last', String(i)); } } catch {} return HINT_LINES[i]; })();
  hint.querySelector('span').textContent = hintLine;
  css.textContent += '.nova-hint{position:fixed;left:0;top:0;z-index:59;transform:translateX(-50%);white-space:nowrap;pointer-events:none;font-size:19px;line-height:1.2;color:var(--c-mute,#9AA6BC);opacity:0;visibility:hidden;transition:opacity .25s ease,visibility 0s linear .25s}.nova-hint.show{opacity:1;visibility:visible;transition:opacity .25s ease,visibility 0s linear 0s}@media (prefers-reduced-motion:reduce){.nova-hint{transition:none}}.nova-hint b{font-family:var(--nova-font,"Playfair Display",Georgia,serif);font-style:italic;font-weight:600;font-size:24px;line-height:1;letter-spacing:.02em;margin-right:.14em;vertical-align:-.02em;color:#fff;-webkit-text-fill-color:#fff;text-shadow:0 0 14px rgba(255,255,255,.35)}.nova-hint span{font-family:Jost,var(--font-body,sans-serif);font-weight:400;font-size:17px;letter-spacing:.02em;color:rgba(230,236,245,.82)}body.radial-open .nova-hint{z-index:54;opacity:0;visibility:hidden}';
  // centred on an empty chat it grows (to about twice its size) and turns into a glowing liquid ball: its edge slowly flows out of round and back,
  // and the glow breathes with it. Slow, no flashing; the voice ring and waves still play over it when she is on
  css.textContent += '.nova-orb.on{--glow:170,150,255}.nova-orb.centred{animation:novaBlob 5s ease-in-out infinite,novaGlow 2.5s ease-in-out infinite alternate}.nova-orb.centred canvas{border-radius:inherit}' +
    '@keyframes novaBlob{0%,100%{border-radius:50% 50% 50% 50%/50% 50% 50% 50%;rotate:0deg}20%{border-radius:38% 62% 36% 64%/64% 38% 62% 36%;rotate:9deg}40%{border-radius:62% 38% 58% 42%/40% 62% 38% 60%;rotate:-7deg}60%{border-radius:40% 60% 64% 36%/60% 40% 58% 42%;rotate:6deg}80%{border-radius:60% 40% 42% 58%/38% 60% 42% 62%;rotate:-5deg}}' +
    '@keyframes novaGlow{from{box-shadow:0 0 18px 4px rgba(var(--glow),.5),0 0 44px 10px rgba(var(--glow),.25)}to{box-shadow:0 0 28px 8px rgba(var(--glow),.62),0 0 70px 20px rgba(var(--glow),.32)}}' +
    '@media (prefers-reduced-motion:reduce){.nova-orb.centred{animation:none}}';
  css.textContent += 'body.radial-open .nova-orb{z-index:54}'; // the More menu opens over the orb: it sits behind the menu's dimmed layer
  css.textContent += '.nova-orb{position:fixed;left:0;top:0;width:64px;height:64px;border-radius:50%;z-index:60;cursor:grab;touch-action:none;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;' +
    'background:linear-gradient(#fff6f6 25%,#FF9AA6 55%,#FF4D63);box-shadow:0 0 18px 4px rgba(255,110,130,.5),0 0 44px 10px rgba(255,77,99,.25);transform:scale(calc(var(--cz,1) * var(--lv,1) * (1 + var(--wx,0))),calc(var(--cz,1) * var(--lv,1) * (1 + var(--wy,0))));transition:box-shadow .3s ease,background .3s ease;--glow:255,110,130}' +
    '.nova-orb.on{background:linear-gradient(#fcffff 25%,#B9A6FF 55%,#9275FF);box-shadow:0 0 18px 4px rgba(170,150,255,.55),0 0 44px 10px rgba(146,117,255,.3)}' +
    '.nova-orb.drag{cursor:grabbing}.nova-orb:active{transition:box-shadow .3s ease,background .3s ease,transform .12s ease}.nova-orb canvas{display:block;width:100%;height:100%;border-radius:50%;pointer-events:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}';
  // the ring around the orb: it spins while she turns on (the microphone is starting), winds down as she turns off, glows softly
  // while she is on, and lights up and wobbles with her voice while she speaks (driven by her sound level, --rg/--jx/--jy)
  css.textContent += '.nova-orb::before,.nova-orb::after{content:"";position:absolute;inset:-7px;border-radius:50%;pointer-events:none;opacity:0;transition:opacity .25s ease}' +
    '.nova-orb::before{background:rgba(214,202,255,.95);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 1.5px));mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 1.5px));transform:scale(calc(1 + var(--jx,0)),calc(1 + var(--jy,0)))}' +
    '.nova-orb::after{box-shadow:0 0 calc(6px + var(--rg,0) * 16px) rgba(190,170,255,calc(.35 + var(--rg,0) * .55)),inset 0 0 calc(4px + var(--rg,0) * 8px) rgba(190,170,255,calc(.25 + var(--rg,0) * .45));transform:scale(calc(1 + var(--jx,0)),calc(1 + var(--jy,0)))}' +
    '.nova-orb.on::before{opacity:calc(.55 + var(--rg,0) * .45)}.nova-orb.on::after{opacity:1}' +
    // turning on: a drop of light pulls out of the top of the orb like water (it stretches, a thin neck pinches off, --dp 0..1),
    // then races round the orb drawing the ring behind it (--sw 0..1); the ring closes once (1.1 s in all) and the drop rests and
    // fades as she goes live. Turning off: the whole ring shrinks inward into the orb and fades as it goes in (no drop).
    // One value drives the trail and the drop, so they never drift apart
    '@property --cz{syntax:"<number>";inherits:false;initial-value:1}@property --sw{syntax:"<number>";inherits:true;initial-value:0}@property --dp{syntax:"<number>";inherits:true;initial-value:1}' +
    '.nova-dot{position:absolute;inset:-7px;border-radius:50%;pointer-events:none;opacity:0;transform:rotate(calc(var(--sw,0) * 1turn));transition:opacity .35s ease}.nova-orb.on{--sw:1}.nova-orb:not(.on) .nova-dot{transition:none}' +
    '.nova-dot::before{content:"";position:absolute;left:50%;top:-1.5px;width:5px;height:5px;margin-left:-2.5px;border-radius:50%;background:#fff;box-shadow:0 0 6px 1px rgba(214,202,255,.9),0 0 12px 3px rgba(170,150,255,.45);' +
    // it pulls out of the orb, then, as it circles, thins down to the ring's 2 px line and becomes the line itself
    'transform:translateY(calc((1 - var(--dp,1)) * 12px)) scale(calc((.75 + var(--dp,1) * .25) * (1 - var(--sw,0) * .6)),calc((.75 + var(--dp,1) * .25 + var(--dp,1) * (1 - var(--dp,1)) * 1.4) * (1 - var(--sw,0) * .6)))}' +
    '.nova-dot::after{content:"";position:absolute;left:50%;top:calc(1px + (1 - var(--dp,1)) * 12px);width:calc(var(--dp,1) * (1 - var(--dp,1)) * 14px);height:max(0px,calc(7px - (1px + (1 - var(--dp,1)) * 12px)));transform:translateX(-50%);border-radius:0 0 40% 40%/0 0 100% 100%;background:linear-gradient(#fff,rgba(255,255,255,.55))}' +
    '.nova-orb.ring-in{animation:novaDraw 1.1s linear forwards}.nova-orb.ring-out .nova-dot{display:none}' +
    '.nova-orb.ring-in .nova-dot{opacity:min(1,calc(var(--dp,1) * 2.5));transition:none}' + // it fades in as it leaves the orb and out as it sinks back: no pop
   
    '.nova-orb.ring-in::before{opacity:1;background:conic-gradient(#fff 0 calc(var(--sw) * 100%),transparent 0)}.nova-orb.ring-in::after{opacity:.6}' +
    '.nova-orb.ring-out::before,.nova-orb.ring-out::after{z-index:-1;opacity:1;transition:none;animation:novaShrink .6s cubic-bezier(.4,0,.6,1) forwards}.nova-orb.ring-out::before{background:rgba(214,202,255,.95)}' +
    '@keyframes novaDraw{0%{--dp:0;--sw:0;animation-timing-function:cubic-bezier(.6,0,.4,1.3)}32%{--dp:1;--sw:0;animation-timing-function:cubic-bezier(.5,0,.2,1)}100%{--dp:1;--sw:1}}' +
    '@keyframes novaShrink{0%{transform:scale(1);opacity:1}75%{transform:scale(.86);opacity:.7}100%{transform:scale(.8);opacity:0}}' +
    '@media (prefers-reduced-motion:reduce){.nova-orb.ring-in,.nova-orb.ring-out{animation:none}.nova-dot{display:none}.nova-orb.ring-in::before{background:rgba(214,202,255,.95)}.nova-orb.ring-out::before,.nova-orb.ring-out::after{animation:none;opacity:0}}';

  const RED = [1, 0.30, 0.39], PURPLE = [0x92 / 255, 0x75 / 255, 1];
  let slosh = null, level = 0, shown = 0, orbRaf = 0, analyser = null, abuf = null, drawOrb = null, orbT = 0, orbLast = 0, col = RED.slice();
  (function () { // the shader, set up once
    const c = orb.querySelector('canvas'), gl = c.getContext('webgl', { antialias: true, alpha: true }); if (!gl) return;
    const frag = ['precision mediump float;', 'uniform vec2 u_resolution; uniform float u_time; uniform vec3 u_color; uniform vec2 u_slosh;',
      'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453123); }',
      'float noise(vec2 p){ vec2 i=floor(p), f=fract(p), u=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }',
      'float fbm(vec2 p){ float v=0.0, a=0.6; for(int i=0;i<3;i++){ v+=a*noise(p); p*=2.0; a*=0.5; } return v; }',
      'void main(){ vec2 uv = gl_FragCoord.xy / u_resolution.xy; float t = u_time * 0.22;',
      '  vec2 drift = vec2(sin(t) + 0.6*sin(t*1.7+1.3), cos(t*0.8) + 0.6*cos(t*1.3+2.1)); vec2 p = vec2(uv.x*1.8, uv.y) + drift*0.7 + u_slosh*(1.2+2.0*uv.y);',
      '  vec2 q = vec2(fbm(p+drift), fbm(p+vec2(3.2,1.5)-drift)); float f = fbm(p + 1.2*q);',
      '  float shade = clamp(clamp(1.0-uv.y+u_slosh.y*0.9+u_slosh.x*(uv.x-0.5)*2.2,0.0,1.0) + (f-0.5)*0.8*smoothstep(0.0,0.3,uv.y), 0.0, 1.0); vec3 white = vec3(0.99,1.0,1.0);',
      '  vec3 col = mix(white, mix(white,u_color,0.5), smoothstep(0.28,0.52,shade)); col = mix(col, u_color, smoothstep(0.58,0.88,shade));',
      '  float edge = smoothstep(0.5, 0.49, distance(uv, vec2(0.5))); gl_FragColor = vec4(col*edge, edge); }'].join('\n');
    const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 a_pos; void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); }')); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, frag));
    gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return; gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(pr, 'a_pos'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    const px = Math.round(64 * Math.min(window.devicePixelRatio || 1, 2)); c.width = c.height = px; gl.viewport(0, 0, px, px);
    gl.uniform2f(gl.getUniformLocation(pr, 'u_resolution'), px, px);
    const time = gl.getUniformLocation(pr, 'u_time'), color = gl.getUniformLocation(pr, 'u_color'), slosh = gl.getUniformLocation(pr, 'u_slosh');
    drawOrb = (t, k, sl) => { gl.uniform3f(color, k[0], k[1], k[2]); gl.uniform1f(time, t); gl.uniform2f(slosh, sl ? sl[0] : 0, sl ? sl[1] : 0); gl.drawArrays(gl.TRIANGLES, 0, 6); };
  })();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const voiceOn = () => state !== 'off' && state !== 'standby';

  // position and gliding
  const SIZE = 64, POS = 'novaOrbPos', FRICTION = 3.2; // a flick loses about 96% of its speed each second: a long, soft slide
  const box = (() => { let el = input || send; while (el && send && !el.contains(send)) el = el.parentElement; return el && el !== document.body ? el : send; })(); // the whole message box
  const boxTop = () => { // the message box, or the idea chips just above it while they show, so the orb never covers either
    let t = box ? box.getBoundingClientRect().top : innerHeight;
    const ideas = document.getElementById('starters'), r = ideas && ideas.offsetParent ? ideas.getBoundingClientRect() : null;
    if (r && r.height > 0 && r.top > 0 && getComputedStyle(ideas).visibility !== 'hidden') t = Math.min(t, r.top); // not while they're faded out (keyboard up)
    return t > 0 ? t : innerHeight; };
  let px = 0, py = 0, vx = 0, vy = 0, gliding = false;
  const headBottom = () => { const h = document.querySelector('.pagehead'); return h ? Math.max(8, h.getBoundingClientRect().bottom + 8) : 8; }; // never over the title or its buttons
  const lim = () => { const y0 = headBottom(); return [8, innerWidth - SIZE - 8, y0, Math.max(y0, boxTop() - SIZE - 16)]; };
  // the size: grows and shrinks smoothly over 0.45 s, worked out from the clock on every frame, and a timer puts it on its final size in any case,
  // so it can never stop half way (a CSS transition could sit at its start on a page the browser was not drawing, leaving it reversed)
  let sizeNow = 1, sizeTarget = 1, sizeRun = 0;
  function sizeTo(target) {
    if (Math.abs(target - sizeTarget) < 1e-3) return; sizeTarget = target;
    const from = sizeNow, t0 = performance.now(), run = ++sizeRun, MS = matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 450;
    const put = (v) => { sizeNow = v; orb.style.scale = String(+v.toFixed(4)); };
    const step = () => { if (run !== sizeRun) return; const p = MS ? Math.min(1, (performance.now() - t0) / MS) : 1, e = 1 - Math.pow(1 - p, 3); put(from + (target - from) * e); if (p < 1) requestAnimationFrame(step); };
    step(); setTimeout(() => { if (run === sizeRun) put(target); }, MS + 80);
  }
  function orbMove(x, y) { const [x0, x1, y0, y1] = lim(); px = Math.max(x0, Math.min(x1, x)); py = Math.max(y0, Math.min(y1, y)); orb.style.left = px + 'px'; orb.style.top = py + 'px'; hintPlace(); orb.classList.toggle('centred', isCentred()); sizeTo(isCentred() ? CZ() : 1); }
  function isCentred() { if (!chatEmpty()) return false; const [x0, x1, y0, y1] = lim(); return Math.abs(px - (x0 + x1) / 2) < 2 && Math.abs(py - (y0 + y1) / 2) < 2; }
  // dropped anywhere near the middle of an empty chat, it settles exactly in the centre
  const nearCentre = () => { const [x0, x1, y0, y1] = lim(); return chatEmpty() && Math.hypot(px - (x0 + x1) / 2, py - (y0 + y1) / 2) < 120; };
  const chatEmpty = () => { const c = document.getElementById('chat'); return !!c && !c.querySelector('.msg'); }; // an empty chat: the orb waits in the middle
  const CZ = () => (matchMedia('(max-width:600px)').matches ? 1.45 : 1.72); // the centred size (the CSS scale on .centred: the standard property, which always animates; a transition on a custom property could stick until the orb was touched)
  const hintPlace = () => { hint.style.left = (px + SIZE / 2) + 'px'; hint.style.top = (py + SIZE / 2 + SIZE * CZ() / 2 + 18) + 'px'; }; // under the orb at its bigger centred size
  const hintSync = () => { const c = document.querySelector('.compose'); hint.classList.toggle('show', orb.classList.contains('centred') && chatEmpty() && !(c && c.classList.contains('typing')) && !voiceOn() && !orb.classList.contains('drag') && !gliding); };
  const save = () => { if (chatEmpty()) return; try { localStorage.setItem(POS, JSON.stringify({ fx: px / innerWidth, fy: py / innerHeight })); } catch {} };
  function orbPlace() {
    if (chatEmpty()) { const [x0, x1, y0, y1] = lim(); orbMove((x0 + x1) / 2, (y0 + y1) / 2); return; } // no chat yet: the centre of the screen
    let p = null; try { p = JSON.parse(localStorage.getItem(POS)); } catch {}
    if (p && isFinite(p.fx) && isFinite(p.fy)) orbMove(p.fx * innerWidth, p.fy * innerHeight);
    else { const [, x1, , y1] = lim(); orbMove(x1, y1); } // not known where it was left: the bottom-right corner, just above the message box
  }
  addEventListener('resize', () => orbPlace());

  // one frame loop, running only while something moves: voice on, a glide, or the colour changing
  function orbLoop(now) {
    const dt = Math.min(now - (orbLast || now), 50) / 1000; orbLast = now;
    if (gliding) { // momentum with friction; it bounces softly off the edges
      const [x0, x1, y0, y1] = lim(); let x = px + vx * dt, y = py + vy * dt;
      if (x < x0 || x > x1) { vx = -vx * 0.45; x = Math.max(x0, Math.min(x1, x)); }
      if (y < y0 || y > y1) { vy = -vy * 0.45; y = Math.max(y0, Math.min(y1, y)); }
      orbMove(x, y); const k = Math.exp(-FRICTION * dt); vx *= k; vy *= k;
      if (Math.hypot(vx, vy) < 12) { gliding = false; save(); hintSync(); if (nearCentre()) setTimeout(glideHome, 0); }
    }
    let lv = 0;
    if (state === 'speaking' && analyser) { analyser.getFloatTimeDomainData(abuf); let s = 0; for (let i = 0; i < abuf.length; i++) s += abuf[i] * abuf[i]; lv = Math.sqrt(s / abuf.length) * 4; }
    else if (state === 'listening' || state === 'hearing' || state === 'interrupted') lv = Math.max(0, level - floor * 1.5) * 6;
    lv = Math.min(1, lv);
    shown += (lv - shown) * (lv > shown ? 0.35 : 0.12); // rises quickly, settles softly: no flicker
    if (!still) orb.style.setProperty('--lv', (1 + shown * 0.14).toFixed(3));
    const talk = state === 'speaking' && !still ? shown : 0, tt = performance.now() / 1000; // the ring lights up and wobbles with her voice
    if (talk > 0.01 || orb.style.getPropertyValue('--rg')) {
      if (talk > 0.01) { orb.style.setProperty('--rg', talk.toFixed(3)); orb.style.setProperty('--jx', (talk * 0.07 * Math.sin(tt * 17)).toFixed(4)); orb.style.setProperty('--jy', (talk * 0.07 * Math.cos(tt * 13)).toFixed(4)); }
      else ['--rg', '--jx', '--jy'].forEach((k) => orb.style.removeProperty(k));
    }
    // shaken with a finger: a springy squash and stretch, like a drop of water, that settles in about a second
    if (wob) {
      const age = (performance.now() - wob.at) / 1000, a = wob.amp * Math.exp(-age * 4.2), w = a * Math.sin(age * 2 * Math.PI * 4.5);
      if (age > 1.3 || a < 0.004) { wob = null; orb.style.removeProperty('--wx'); orb.style.removeProperty('--wy'); }
      else { orb.style.setProperty('--wx', (wob.ax * w).toFixed(4)); orb.style.setProperty('--wy', (-wob.ax * w * 0.9 + (1 - wob.ax) * w).toFixed(4)); orbT += dt * a * 12;
        const w2 = a * Math.sin(age * 2 * Math.PI * 4.5 - 1.1); slosh = [wob.ax * w2 * 1.6, (1 - wob.ax) * w2 * 1.6 + Math.abs(w2) * 0.4]; } // the smoke lags the shell a little, sloshes, and settles with it
    }
    if (!wob) slosh = null;
    const want = voiceOn() ? PURPLE : RED; let moving = false;
    for (let i = 0; i < 3; i++) { col[i] += (want[i] - col[i]) * Math.min(1, dt * 6); if (Math.abs(want[i] - col[i]) > 0.003) moving = true; }
    if (voiceOn()) orbT += dt * (state === 'thinking' ? 0.5 : 1 + shown * 3); // the liquid stirs with the sound; off, it is still
    if (drawOrb) drawOrb(still ? 0 : orbT, col, slosh);
    if (voiceOn() || gliding || moving || wob || shown > 0.005) orbRaf = requestAnimationFrame(orbLoop);
    else { orbRaf = 0; orb.style.removeProperty('--lv'); }
  }
  const kick = () => { if (!orbRaf) { orbLast = 0; orbRaf = requestAnimationFrame(orbLoop); } };
  function orbState() {
    const on = voiceOn();
    orb.classList.toggle('on', on);
    orb.setAttribute('aria-label', on ? 'Nova voice is on. Tap to turn it off' : state === 'standby' ? 'Say "Hey Nova", or tap to talk' : 'Tap to talk to Nova');
    kick();
  }

  // drag, flick, tap
  let grab = null, dragged = false, trail = [], wob = null, turns = 0, lastDir = null;
  // a quick back-and-forth shake (two or more turns of direction in the drag) makes it jiggle and stay where it is; a tap
  // still turns Nova on or off, and pressing and holding without moving is still a tap
  const wobble = (ax) => { wob = { at: performance.now(), amp: Math.min(0.16, 0.08 + turns * 0.02), ax }; kick(); };
  // a long press (0.7 s, held still) turns the app's glitches on or off for this session; the orb glitches to say so
  let pressT = 0;
  const longPress = () => {
    pressT = 0; dragged = true; // the click that follows the release is not a tap
    const on = document.documentElement.classList.contains('fx-off');
    try { navigator.vibrate && navigator.vibrate(35); } catch {}
    const flash = () => { orb.classList.remove('eg-glitch'); void orb.offsetWidth; orb.classList.add('eg-glitch'); setTimeout(() => orb.classList.remove('eg-glitch'), 420); };
    if (on) { window.setEggs && window.setEggs(true); flash(); } else { flash(); setTimeout(() => window.setEggs && window.setEggs(false), 400); }
    window.toast && window.toast(on ? 'Glitches on until the app is closed' : 'Glitches off', 'ok');
  };
  let pressAt = null;
  // a long press on a phone never opens the copy menu, the magnifier or a text selection
  orb.addEventListener('contextmenu', (e) => e.preventDefault());
  orb.addEventListener('selectstart', (e) => e.preventDefault());
  orb.addEventListener('pointerdown', (e) => { clearTimeout(pressT); pressAt = [e.clientX, e.clientY]; pressT = setTimeout(longPress, 700); });
  orb.addEventListener('pointermove', (e) => { if (pressT && pressAt && Math.hypot(e.clientX - pressAt[0], e.clientY - pressAt[1]) > 6) { clearTimeout(pressT); pressT = 0; } }); // moving it is a drag, not a press
  ['pointerup', 'pointercancel'].forEach((t) => orb.addEventListener(t, () => { clearTimeout(pressT); pressT = 0; }));
  orb.addEventListener('pointerdown', (e) => { gliding = false; grab = { dx: e.clientX - px, dy: e.clientY - py, x0: e.clientX, y0: e.clientY }; dragged = false; turns = 0; lastDir = null; trail = [[e.clientX, e.clientY, performance.now()]]; orb.setPointerCapture(e.pointerId); });
  orb.addEventListener('pointermove', (e) => {
    if (!grab) return;
    if (!dragged && Math.hypot(e.clientX - grab.x0, e.clientY - grab.y0) < 6) return;
    dragged = true; orb.classList.add('drag');
    orbMove(e.clientX - grab.dx, e.clientY - grab.dy); // follows the finger directly: no lag
    const prev = trail[trail.length - 1], mx = e.clientX - prev[0], my = e.clientY - prev[1];
    if (Math.hypot(mx, my) > 3) { // a turn of direction along the main axis of the movement
      const horiz = Math.abs(mx) >= Math.abs(my), dir = (horiz ? 'x' : 'y') + Math.sign(horiz ? mx : my);
      if (lastDir && lastDir[0] === dir[0] && lastDir !== dir && performance.now() - (grab.turnAt || 0) < 400) { turns++; if (turns >= 2) wobble(horiz ? 1 : 0); }
      if (lastDir !== dir) grab.turnAt = performance.now();
      lastDir = dir;
    }
    trail.push([e.clientX, e.clientY, performance.now()]); if (trail.length > 6) trail.shift();
  });
  const drop = (e) => {
    if (!grab) return; grab = null; orb.classList.remove('drag');
    if (!dragged) return;
    if (turns >= 2) { vx = vy = 0; wobble(wob ? wob.ax : 1); save(); if (nearCentre()) setTimeout(glideHome, 0); return; } // shaken, not thrown: it jiggles where it is
    const t = performance.now(), recent = trail.filter((p) => t - p[2] < 100), a = recent[0], b = recent[recent.length - 1];
    if (a && b && b[2] - a[2] > 8) { vx = (b[0] - a[0]) / ((b[2] - a[2]) / 1000); vy = (b[1] - a[1]) / ((b[2] - a[2]) / 1000); } else vx = vy = 0;
    const sp = Math.hypot(vx, vy); if (sp > 3000) { vx *= 3000 / sp; vy *= 3000 / sp; }
    if (sp > 120) { gliding = true; kick(); } else { save(); if (nearCentre()) glideHome(); } // a flick glides; a slow drag just stays where it is put
  };
  orb.addEventListener('pointerup', drop); orb.addEventListener('pointercancel', drop);
  const ringOut = () => { orb.classList.remove('ring-in'); void orb.offsetWidth; orb.classList.add('ring-out'); setTimeout(() => orb.classList.remove('ring-out'), 620); };
  async function ringStart() { // the dot draws the ring while the microphone starts; the ring always closes (1.1 s) before it rests
    const t0 = performance.now(); orb.classList.remove('ring-out'); void orb.offsetWidth; orb.classList.add('ring-in');
    try { await start(); } finally { setTimeout(() => orb.classList.remove('ring-in'), Math.max(0, 1150 - (performance.now() - t0))); }
  }
  orb.addEventListener('click', () => { if (dragged) { dragged = false; return; } if (voiceOn()) { wakeOff(); stop(); ringOut(); } else { wakeOff(); ringStart(); } });
  // the size is never animated: it is simply the size of where the orb is, at once. An animated size could stick at its first frame on a page
  // the browser was not drawing yet, which left the orb small in the centre and big everywhere else. Any size animation left over is finished.
  function settleSize() { try { for (const an of orb.getAnimations()) if (an.transitionProperty === 'scale') an.finish(); } catch {} }
  for (const ev of ['pageshow', 'focus', 'resize']) window.addEventListener(ev, settleSize); // resize: the app shows a preloaded page by giving its frame a size
  document.addEventListener('visibilitychange', () => { if (!document.hidden) settleSize(); });
  function glideHome() { // to where it belongs now, with a short glide; never while it is held or flying
    if (gliding || grab) return;
    if (still) { orbPlace(); return; }
    orb.style.transition = 'left .45s cubic-bezier(.2,.8,.2,1),top .45s cubic-bezier(.2,.8,.2,1),box-shadow .3s ease'; orbPlace();
    clearTimeout(glideHome.t); glideHome.t = setTimeout(() => { orb.style.transition = ''; settleSize(); }, 480);
  }
  { const c = document.getElementById('chat'); let was = chatEmpty(); // the chat's first message sends it to its corner; a new chat brings it back to the middle
    if (c && window.MutationObserver) new MutationObserver(() => { const now = chatEmpty(); if (now === was) return; was = now; glideHome(); }).observe(c, { childList: true }); }
  // the keyboard lifts the message box: the orb moves up just enough to clear it, and settles back when the keyboard closes
  addEventListener('vd0-boxlift', () => glideHome());
  // anything that moves the box under it (a notice appearing below the box, the chips): it glides to clear it, and back down once that is gone
  if (window.ResizeObserver) { let t = 0; const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => { if (gliding || grab) return; const ox = px, oy = py; orbPlace(); if (Math.hypot(px - ox, py - oy) < 2) return; const nx = px, ny = py; px = ox; py = oy; orb.style.left = ox + 'px'; orb.style.top = oy + 'px'; hintPlace(); void orb.offsetWidth; px = nx; py = ny; glideHome(); }, 60); }); ro.observe(document.body); [box, document.querySelector('.compose'), document.getElementById('err')].forEach((el) => { if (el) ro.observe(el); }); }
  { const c = document.querySelector('.compose'), ch = document.getElementById('chat'); // the hint follows the box, the chat and the orb's own state
    if (window.MutationObserver) { const mo = new MutationObserver(hintSync); if (c) mo.observe(c, { attributes: true, attributeFilter: ['class'] }); if (ch) mo.observe(ch, { childList: true }); mo.observe(orb, { attributes: true, attributeFilter: ['class'] }); }
    setTimeout(hintSync, 0); } // once the voice state below is set up
  orbPlace(); addEventListener('load', orbPlace); setTimeout(orbPlace, 1500); // again once the header is built, so it never starts over it
  addEventListener('message', (e) => { if (e.origin === location.origin && e.data && e.data.shell === 'insets') setTimeout(orbPlace, 80); }); // the status-bar space makes the header taller

  let state = 'off', ctx = null, stream = null, node = null, src = null;
  let floor = 0.01, loud = 0, quiet = 0, rec = null, pre = [], turn = 0, playing = null;
  // the state as the dialogue controller names it (idle, listening, understanding, processing, speaking, interrupted, error)
  const SHOWN = { off: 'idle', standby: 'idle', listening: 'listening', hearing: 'listening', interrupted: 'interrupted', understanding: 'understanding', thinking: 'processing', speaking: 'speaking', error: 'error' };
  const ctl = D.createController();
  function showState(s) {
    const v = SHOWN[s] || 'idle';
    if (!ctl.to(v)) { ctl.reset(); ctl.to(v); }
  }
  window.novaState = () => ({ state, shown: ctl.state, turn, interruptions });
  const set = (s) => { state = s; showState(s); orbState(); btn.dataset.state = s; btn.setAttribute('aria-label', LABEL[s]); btn.title = LABEL[s]; if (input) input.placeholder = s === 'off' ? holder : LABEL[s] + '…'; };
  set('off');

  // the device's own voice cleanup, on whenever she listens: echo (her own voice from the speaker), background noise and level,
  // plus voice isolation where the phone or browser has it. A device without one of these simply skips it.
  const CLEAN_MIC = { echoCancellation: { ideal: true }, noiseSuppression: { ideal: true }, autoGainControl: { ideal: true }, voiceIsolation: { ideal: true }, channelCount: { ideal: 1 } };
  function cleanUp(st) {
    const tr = st && st.getAudioTracks && st.getAudioTracks()[0]; if (!tr) return;
    const has = (tr.getCapabilities && tr.getCapabilities()) || {}, want = {};
    for (const k of ['echoCancellation', 'noiseSuppression', 'autoGainControl', 'voiceIsolation']) if (has[k] && [].concat(has[k]).includes(true)) want[k] = true;
    if (Object.keys(want).length && tr.applyConstraints) tr.applyConstraints(want).catch(() => {});
  }
  async function start() {
    err('');
    try {
      try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch {}
      stream = await navigator.mediaDevices.getUserMedia({ audio: CLEAN_MIC });
      cleanUp(stream);
    } catch { try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch {} err('Allow the microphone to talk to Nova, or type instead.'); return; }
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    await ctx.resume();
    if (!analyser) { analyser = ctx.createAnalyser(); analyser.fftSize = 512; abuf = new Float32Array(analyser.fftSize); analyser.connect(ctx.destination); }
    src = ctx.createMediaStreamSource(stream);
    node = ctx.createScriptProcessor(2048, 1, 1);
    node.onaudioprocess = (e) => frame(e.inputBuffer.getChannelData(0));
    // only the voice band reaches her ears: the low hum (fans, traffic, desk knocks) and the high hiss are cut before she listens
    const lowCut = ctx.createBiquadFilter(); lowCut.type = 'highpass'; lowCut.frequency.value = 100;
    const highCut = ctx.createBiquadFilter(); highCut.type = 'lowpass'; highCut.frequency.value = 7000;
    src.connect(lowCut); lowCut.connect(highCut); highCut.connect(node); node.connect(ctx.destination); // the processor only runs when connected; it writes silence
    floor = 0.01; loud = quiet = 0; rec = null; pre = []; idleAt = Date.now();
    loadAcks(); det = D.createSpeechDetector({ sampleRate: ctx.sampleRate }); lastVoice = 0; ensureWake();
    set('listening');
    greet();
  }
  // "Hey Nova": Porcupine listens on the device (nothing is uploaded) whenever voice is off after a spoken goodbye or 30 s of quiet.
  // It turns on by itself once the server has a Picovoice key and keyword; without them nothing changes. Tapping the mic ends it all.
  const PV = 'https://cdn.jsdelivr.net/npm/@picovoice/porcupine-web@4.0.1/+esm', WVP = 'https://cdn.jsdelivr.net/npm/@picovoice/web-voice-processor@4.0.10/+esm',
    PARAMS = 'https://cdn.jsdelivr.net/gh/Picovoice/porcupine@v4.0/lib/common/porcupine_params.pv', IDLE = 30000;
  // First choice: the owner's own "Hey Nova" model (ONNX, nova-wake.js), used as soon as its files are on the site.
  let wake = null, wakeCfg, idleAt = 0, onnxOk;
  const woke = () => { if (state === 'standby') { wakeOff(); start(); } };
  async function wakeOn() {
    if (wake) return true;
    try {
      if (onnxOk === undefined) {
        await wakeScript();
        onnxOk = await window.NovaWake.isReady();
      }
      if (onnxOk) { const w = await window.NovaWake.listen(woke); wake = { stop: w.stop }; return true; }
    } catch (e) { console.warn('Hey Nova (own model) is not available:', e && e.message); onnxOk = false; }
    try {
      if (wakeCfg === undefined) { const r = await fetch('/api/core/voice/wake'); const j = await r.json().catch(() => ({})); wakeCfg = r.ok && j.key ? j : null; }
      if (!wakeCfg) return false;
      const [{ PorcupineWorker }, { WebVoiceProcessor }] = await Promise.all([import(PV), import(WVP)]);
      const w = await PorcupineWorker.create(wakeCfg.key, [{ base64: wakeCfg.keyword, label: 'hey nova' }], woke, { publicPath: PARAMS });
      await WebVoiceProcessor.subscribe(w); wake = { w, WebVoiceProcessor };
      return true;
    } catch (e) { console.warn('Hey Nova is not available:', e && e.message); wakeCfg = null; return false; }
  }
  const wakeScript = () => (window.NovaWake ? Promise.resolve() : new Promise((ok, bad) => { const sc = document.createElement('script'); sc.src = '/nova-wake.js'; sc.onload = ok; sc.onerror = bad; document.head.appendChild(sc); }));
  // while voice is on, the same microphone also feeds the "Hey Nova" model: heard while she speaks or thinks, she stops at once
  async function ensureWake() {
    if (wakeFeed) return;
    try {
      await wakeScript();
      if (onnxOk === undefined) onnxOk = await window.NovaWake.isReady();
      if (!onnxOk) return;
      const sess = await window.NovaWake.load();
      wakeFeed = window.NovaWake.detector(sess, () => { if (!rec && (state === 'speaking' || state === 'thinking' || state === 'understanding')) begin('wake'); });
    } catch { wakeFeed = null; }
  }
  async function wakeOff() { const x = wake; wake = null; if (!x) return; try { if (x.stop) await x.stop(); else { await x.WebVoiceProcessor.unsubscribe(x.w); await x.w.release(); } } catch {} }
  async function standby() { stop(); if (await wakeOn()) set('standby'); }
  // 30 s with nothing said: one short line, then she switches off (or waits for "Hey Nova" where that is set up)
  const BYES = ["I'll go quiet now. Tap me when you need me.", "Nothing more for now? I'll step away. Tap me anytime.", "I'll head off for now. I'm here when you need me."];
  function goQuiet(lines = BYES) {
    const my = turn; let done = false;
    const finish = async () => {
      if (done || turn !== my || state === 'off') return; done = true;
      if (wakeCfg !== null || onnxOk) { await standby(); if (state === 'standby') return; }
      wakeOff(); stop(); ringOut();
    };
    speak(lines[Math.floor(Math.random() * lines.length)], my);
    window.novaAfterSpeech(finish);
    setTimeout(finish, 9000); // if her voice can't play, she still goes
  }

  function stop() {
    turn++; hush();
    try { node && node.disconnect(); src && src.disconnect(); } catch {}
    if (stream) stream.getTracks().forEach((t) => t.stop());
    node = src = stream = null; rec = null; set('off');
    // let the phone go back to normal sound: an audio engine left open after the microphone keeps an iPhone in call mode,
    // which turns down music and other apps. A fresh one is made the next time Nova listens.
    if (ctx) { const c = ctx; ctx = null; analyser = null; c.close().catch(() => {}); }
    try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch {}
  }

  // every block of microphone sound (~43 ms): learn the room, find the start and end of what you say, and notice when you
  // talk over her. Whether a sound is a person is the dialogue module's call: a buzz, a fan or a click never counts.
  function frame(f) {
    const copy = new Float32Array(f), ms = (f.length / ctx.sampleRate) * 1000;
    let sum = 0; for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    const rms = Math.sqrt(sum / f.length); level = rms;
    if (!rec) { floor = rms < floor ? floor * 0.9 + rms * 0.1 : floor * 0.995 + rms * 0.005; pre.push(copy); while (pre.length * f.length > PRE * ctx.sampleRate) pre.shift(); }
    const busy = state === 'speaking' || state === 'thinking' || state === 'understanding'; // she is answering
    const talking = rms > Math.max(0.018, floor * 3);
    if (busy) idleAt = Date.now();
    else if (state === 'listening' && !rec && Date.now() - idleAt > IDLE) { idleAt = Infinity; goQuiet(); return; } // quiet for 30 s: she says so and goes
    if (wakeFeed && busy && !rec) { try { wakeFeed.feed(D.to16k(copy, ctx.sampleRate)); } catch {} }
    const voice = det ? det.feed(copy, { speaking: state === 'speaking' }) === 'speech' : talking;
    if (!rec) { if (voice) begin(busy ? 'voice' : null); return; }
    const voicedNow = voice || !!(det && det.voiced);
    if (voicedNow) { lastVoice = Date.now(); voicedMs += ms; }
    rec.push(copy); idleAt = Date.now();
    quiet = talking ? 0 : quiet + ms;
    const secs = rec.length * f.length / ctx.sampleRate, noVoice = Date.now() - lastVoice > 1500; // loud but no voice for a while: a fan, a buzz
    if (quiet >= END_SIL * 1000 || secs >= MAX_SEC || noVoice) { const r = rec; rec = null; loud = 0; if ((noVoice && secs < 1.2) || voicedMs < MIN_VOICE_MS) { set('listening'); return; } heard(r); } // noise, not a person: nothing is sent, nothing is said
  }
  // you started talking. If she was answering (speaking, or still thinking), that answer is dropped now: her sound stops,
  // late audio and text of that turn are ignored (a new turn id), and she hears you
  function begin(why) {
    if (why) interrupt();
    holdCancel(); rec = [...pre]; quiet = 0; lastVoice = Date.now(); voicedMs = 150; // what it took to start counts
    if (state !== 'interrupted') set('hearing');
  }
  function interrupt() {
    if (state === 'speaking') window.novaCut = sHeard.join(' ').slice(-400); // what she had said, so her next answer picks up from there
    turn++; hush(); sq = []; sThen = null; sAfter = null; sRunId++; sRunning = false;
    document.querySelectorAll('.msg.assistant.typing').forEach((m) => { try { m.click(); } catch {} }); // the old answer finishes on screen at once, so yours goes next
    interruptions++; set('interrupted');
  }

  // turning voice on: Nova says hello first. A few fixed lines in turn, each made once with her voice and kept by the server.
  const HELLOS = ['Hi, it\'s Nova. What are we making today?', 'Hey, Nova here. What shall we create?', 'Hello again. What\'s the idea today?'];
  // The hello is for the first time in a new chat. After that she says something short, or nothing at all, and just listens.
  const BACK = ['I\'m all ears.', 'I\'m listening.', 'Go ahead.'];
  function greet() {
    let id = 'local', n = 0, seen = [];
    try { id = typeof window.chatId === 'function' ? String(window.chatId()) : 'local'; } catch {}
    try { n = +localStorage.getItem('novaHello') || 0; seen = JSON.parse(localStorage.getItem('novaHelloChats') || '[]'); } catch {}
    if (!seen.includes(id)) {
      try { localStorage.setItem('novaHello', String(n + 1)); localStorage.setItem('novaHelloChats', JSON.stringify([...seen, id].slice(-50))); } catch {}
      return speak(HELLOS[n % HELLOS.length], turn);
    }
    if (Math.random() < 0.4) return; // sometimes she just listens
    speak(BACK[Math.floor(Math.random() * BACK.length)], turn);
  }

  // ---- the one acknowledgement a turn may have. The dialogue policy decides: "Searching now." only when a real search
  // runs, "One moment." only when a real request has had nothing to say for a while; never for small talk, never twice.
  // Made once with her voice and kept by the server, so after the first time they cost nothing. ----
  let acks = null;
  function loadAcks() {
    if (acks || !ctx) return;
    acks = {};
    for (const t of [D.SEARCHING, D.MOMENT]) acks[t] = fetch('/api/core/voice/say', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: t }) })
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject())).then((b) => ctx.decodeAudioData(b)).catch(() => null);
  }
  function ack(my, line) {
    if (!line || my !== turn || sRunning || sChars > 0 || !acks || state !== 'thinking') return false;
    const buf = acks[line];
    sAfter = Promise.resolve(sAfter).then(async () => { // before her first sentence, through the same single output
      const b = await buf; if (!b || my !== turn) return;
      set('speaking'); await playBuf(b, my);
      if (my === turn && !sRunning && state === 'speaking') set('thinking');
    });
    return true;
  }
  window.novaOnWork = (events) => { // the chat passes on what she is doing; only a real search may get "Searching now."
    const my = turn;
    for (const e of events || []) if (e && e.phase === 'tool') { const line = policy.onTool(my, e.tool); if (line) { ack(my, line); break; } }
  };
  // A pause mid-thought is not the end of a turn: when the words end on "and", "so", "but", "like", "um", a comma or "...", she
  // waits up to HOLD_MS for the rest and joins the two parts; a finished sentence goes straight through.
  const HOLD_MS = 1400, UNFINISHED = /(?:\b(?:and|so|but|or|because|cause|like|um+|uh+|erm|the|a|an|to|of|with|if|then|that|my|i|is|was|about|for)|,|\.\.\.|…|-)\s*$/i;
  let held = null;
  const holdCancel = () => { if (held && held.timer) { clearTimeout(held.timer); held.timer = 0; } };
  async function heard(chunks) {
    const my = ++turn; set('understanding'); holdCancel();
    let text = '';
    try {
      const r = await fetch('/api/core/voice/hear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audio: wav(chunks, ctx.sampleRate) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Couldn\'t hear that.');
      text = String(j.text || '').trim();
    } catch (e) { err(e.message); if (state !== 'off') { set('error'); setTimeout(() => { if (state === 'error') set('listening'); }, 1500); } return; }
    if (my !== turn || state === 'off') return;
    const before = held ? held.text : ''; held = null;
    // a cough, a breath or only "um" is not a question: nothing is sent, and the "hmm" stops (unless it ends a held thought)
    if (!text || /^(?:(?:u+m+|u+h+|h+m+|m+h*m*|a+h+|e+r+m*)[\s,.!?-]*)+$/i.test(text)) { if (!before) { set('listening'); return; } text = ''; }
    text = (before + ' ' + text).trim();
    if (!before && UNFINISHED.test(text) && text.split(/\s+/).length < 40) { // sounds unfinished: listen a moment longer
      hush(); held = { text, timer: setTimeout(() => { const h = held; held = null; if (h && state === 'listening') heardText(h.text, ++turn); }, HOLD_MS) };
      set('listening'); return;
    }
    return heardText(text, my);
  }
  async function heardText(text, my) {
    if (state === 'off' || my !== turn) return;
    set('thinking');
    // intent first: small talk gets a short natural line at once and never reaches the tools or a filler
    const it = D.intent(text, my);
    policy.begin(my, it.kind);
    if (it.kind === 'sleep' || it.kind === 'farewell') { idleAt = Infinity; goQuiet([it.reply]); return; } // from any page; "Hey Nova" or a tap brings her back
    if (it.kind === 'back') { const away = !onNovaScreen(); speak(away ? D.REPLIES.back[0] : D.REPLIES.here[0], my); if (away) window.novaAfterSpeech(() => page('/scripts')); return; }
    // an older answer may still be being written (you talked over it): it finishes on screen, unspoken, before this one goes
    const until = Date.now() + 90000;
    while (send.disabled && my === turn && Date.now() < until) await new Promise((r) => setTimeout(r, 120));
    if (my !== turn || state === 'off') return;
    // Nova and her voice are one: the words go into the chat as your message, and her reply is spoken while it is being written.
    let spoke = false;
    sayStart(my);
    setTimeout(() => ack(my, policy.onWait(my, D.WAIT_MS)), D.WAIT_MS); // a real request with nothing to say yet: "One moment." once
    const onPartial = (p) => { if (my === turn && state !== 'off' && p && p.text) sayPartial(p); };
    const onReply = (reply) => { if (window.novaOnReply === onReply) window.novaOnReply = window.novaOnPartial = null; spoke = true; if (my !== turn || state === 'off') return; sayFinal(reply || ''); };
    window.novaOnPartial = onPartial; window.novaOnReply = onReply;
    window.novaVoiceTurn = true; window.novaSmallTalk = D.SMALL_TALK.has(it.kind) ? it : null;
    try { await window.send(text); } finally {
      if (window.novaOnReply === onReply) window.novaOnReply = null;
      if (window.novaOnPartial === onPartial) window.novaOnPartial = null;
      if (my === turn) { window.novaVoiceTurn = false; window.novaSmallTalk = null; }
    }
    if (spoke || my !== turn || state === 'off') return;
    sayFinal(typeof window.novaLastReply === 'function' ? window.novaLastReply() : ''); // an older chat page: read it once it is done
  }

  // ---- what Nova says, as a queue that can grow while she talks: each line's sound is asked for as soon as it is queued ----
  let sRunId = 0, sThen = null, sq = [], sTurn = 0, sFinal = false, sRunning = false, sAfter = null, sSaid = new Set(), sChars = 0, sRound = 0, sTaken = 0, sCapped = false;
  const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // "version 3.1" is said "version 3 point 1" (and 3.1 is never taken as the end of a sentence); money like $4.50 is left to the voice
  const clean = (t) => { t = String(t || ''); const open = t.split('```').length % 2 === 0; if (open) t = t.slice(0, t.lastIndexOf('```')); t = t.replace(/\[([^\]\n]{1,120})\]\((?:https?:\/\/)[^\s)]+\)/g, '$1').replace(/(?:https?:\/\/|www\.)[^\s<>"'`]+/gi, ' '); /* links are on screen, never read aloud */ return t.replace(/\[\[(?:open|page|chat):[^\]]*\]\]?|\[\[[a-z:\/?=.0-9]*$/gi, ' ').replace(/```[\s\S]*?```/g, ' ').replace(/[*_#>`~|]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/(^|[^\d$€£₹.,])(\d+(?:\.\d+)+)(?!\d)/g, (m, pre, num) => pre + num.split('.').join(' point ')); };
  const sentences = (t) => (t.match(/[^.!?]+[.!?]+["')\]]?|\S[^.!?]*$/g) || []).map((x) => x.trim()).filter(Boolean);
  const fetchOne = (q) => q.audio || (q.audio = fetch('/api/core/voice/say', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: q.line }) })
    .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Nova\'s voice failed.'); return ctx.decodeAudioData(await r.arrayBuffer()); }));
  function sayStart(my, after) { sRunId++; sThen = null; sq = []; sTurn = my; sFinal = false; sRunning = false; sAfter = after || null; sSaid = new Set(); sChars = 0; sRound = 0; sTaken = 0; sCapped = false; sLead = ''; sHeard = []; }
  // a long reply is not read line by line: she says its opening (the answer, at most 2 sentences), then what is on screen
  // ("I've put 4 points on screen."), then her question if she asked one. A short reply (3 sentences, no list) is said whole.
  const LEAD_SENT = 2, LEAD_MAX = 240, SHORT_SENT = 3, SHORT_MAX = 340;
  const itemsIn = (raw) => String(raw || '').split('\n').filter((l) => /^\s*(?:[-*\u2022]|\d+[.)])\s+\S/.test(l)).length;
  const leadRoom = () => sSaid.size < LEAD_SENT && sChars < LEAD_MAX;
  let sLead = '', sHeard = []; // sHeard: the lines she has started saying this turn // the first clause, spoken before its sentence was finished: never said twice
  function sayAdd(lines) {
    for (let line of lines) {
      if (sLead && line && line.startsWith(sLead)) line = line.slice(sLead.length).trim();
      if (sCapped || !line || sSaid.has(norm(line)) || !policy.keep(line)) continue; // "let me check", "hmm": status, not an answer
      if (sChars + line.length > SAY_MAX && sChars > 0) { sCapped = true; sq.push({ line: 'The rest is on screen.' }); break; }
      sSaid.add(norm(line)); sChars += line.length; sq.push({ line });
    }
    sq.slice(0, 2).forEach((q) => fetchOne(q).catch(() => {}));
    if (!sRunning && sq.length) sayRun();
  }
  // a piece of the reply as it is written: only sentences that are already finished (followed by more text) are spoken
  function sayPartial(p) {
    if (p.round !== sRound) { sRound = p.round; sTaken = 0; } // a new round of hers (after looking something up) starts its own text
    const t = clean(p.text), m = t.match(/^[\s\S]*[.!?]["')\]]?(?=\s)/);
    if (!m) { // no sentence finished yet: her voice starts on the first clause, so she answers sooner
      const c = !sChars && !sLead && sTaken === 0 && t.trim().match(/^([^.!?]{20,}?[,;:\u2014])\s/); // 20+ characters then a comma, colon or dash
      if (c) { sayAdd([c[1]]); sLead = c[1]; }
      return;
    }
    const done = sentences(m[0]), fresh = done.slice(sTaken);
    sTaken = done.length; // only the opening is spoken while she writes; the rest waits to see how long the reply is
    const lead = []; let n = sSaid.size, c = sChars; for (const l of fresh) { if (n >= LEAD_SENT || c + l.length > LEAD_MAX) break; lead.push(l); n++; c += l.length; }
    if (lead.length && leadRoom()) sayAdd(lead);
  }
  function sayFinal(reply) {
    if (sTurn !== turn) return;
    const t = clean(reply);
    if (t && !sCapped) {
      const all = sentences(t).filter((l) => policy.keep(l)), items = itemsIn(reply); // "let me check" is never said, so never counted
      if (all.length <= SHORT_SENT && t.length <= SHORT_MAX && items < 2) sayAdd(all); // short: said whole (what was already said is skipped)
      else { // long: the opening, what is on screen, and her question
        const lead = []; let c = 0; for (const l of all) { if (lead.length >= LEAD_SENT || (c + l.length > LEAD_MAX && lead.length)) break; if (items >= 2 && /^\s*(?:\d+[.)]|[-*\u2022])?\s*$/.test(l)) continue; lead.push(l); c += l.length; }
        if (leadRoom()) sayAdd(lead);
        const last = all[all.length - 1], ask = /\?["')\]]?$/.test(last) && !lead.includes(last) ? last : '';
        sq.push({ line: items >= 2 ? `I've put ${items} points on screen.` : 'The rest is on screen.' }); sCapped = true;
        if (ask) sq.push({ line: ask });
        sq.slice(0, 2).forEach((q) => fetchOne(q).catch(() => {}));
        if (!sRunning && sq.length) sayRun();
      }
    }
    sFinal = true;
    if (!sRunning && !sq.length && state !== 'off') { set('listening'); sayDone(); }
  }
  function sayDone() { const f = sThen; sThen = null; if (f) setTimeout(f, 150); }
  // one sound at a time: a new sound stops any other first, and a stopped sound ends its wait (no stuck queue)
  function playBuf(b, my) {
    return new Promise((done) => {
      if (my !== turn || !ctx) return done();
      if (playing) { const p = playing; playing = null; try { p.onended = null; p.stop(); } catch {} if (p.__done) p.__done(); }
      const s = ctx.createBufferSource(); s.buffer = b; s.connect(analyser || ctx.destination);
      s.__done = done; s.onended = () => { if (playing === s) playing = null; done(); };
      playing = s; s.start();
    });
  }
  async function sayRun() {
    const my = sTurn, run = ++sRunId; sRunning = true;
    if (sAfter) { await sAfter; sAfter = null; }
    while (sq.length && my === turn && run === sRunId) {
      const q = sq.shift(); let buf;
      try { buf = await fetchOne(q); if (sq[0]) fetchOne(sq[0]).catch(() => {}); } catch (e) { err(e.message); sq = []; break; }
      if (my !== turn || run !== sRunId) break; // a newer turn: this late audio is dropped
      set('speaking'); sHeard.push(q.line); policy.spoke(my);
      await playBuf(buf, my);
    }
    if (run === sRunId) sRunning = false;
    if (my !== turn || run !== sRunId || state === 'off') return;
    if (sFinal) { set('listening'); sayDone(); } else set('thinking'); // more of the reply is still being written
  }
  // ---- things Nova does at once when asked, by voice or typed: open the camera (also for a face swap) and open any page ----
  const PAGES = [
    [/\b(story( mode)?|stories)\b/, '/story', 'Story mode'], [/\b(2\.?5 ?d|two and a half d)\b/, '/story?format=2.5d', 'the 2.5D story'],
    [/\bugc( studio)?\b/, '/ugc-studio', 'UGC Studio'], [/\b(personas?|influencers?)\b/, '/influencers', 'Personas'], [/\bexplainer\b/, '/estudio', 'Explainer Studio'],
    [/\bsingle( clip)?\b/, '/single', 'Single clip'], [/\b(motion|poses?)\b/, '/motion', 'Poses and motion'], [/\b(clipper|shorts|clips)\b/, '/shorts', 'the Clipper'],
    [/\bhistory\b/, '/history', 'History'], [/\b(guide|how it works page)\b/, '/guide', 'How it works'], [/\b(core|intelligence)\b/, '/intelligence', 'CORE'], [/\bsettings?\b/, '/settings', 'Settings'],
  ];
  // Read for what is meant, not exact words: "turn on the camera", "can I film myself", "pull up my history", "history please".
  // A question about something ("how do I…", "what is…"), turning something off, or asking her to make something goes to Nova as usual.
  const GO = /\b(open|opening|start|turn on|switch on|launch|show|bring up|pull up|fire up|load|activate|enable|use|get|go( back)? to|goto|take me( back)? to|head to|jump to|switch to|navigate to|visit|need|want|wanna|let me see|lets see)\b/;
  const ASK = /^(how|what|whats|why|where|when|which|who|whose|does|is|are|was|were|explain|tell me (about|how|what|why)|describe|help me understand)\b/;
  const NO = /\b(don'?t|do not|not|never|no need|close|turn off|switch off|stop|disable|hide|exit|quit|leave)\b/;
  const MAKE = /\b(make|create|write|generate|draft|build|render|produce|plan|script|edit|post|upload|schedule)\b/;
  const CAM = /\b(camera|cam|cams|webcam|selfie( mode| cam| camera)?|front camera|recorder)\b/;
  const FILM = /\b(record|film|shoot|capture)\b.*\b(me|myself|a video|video of me|my video|a clip|a selfie)\b|\bvideo of (me|myself)\b/;
  const SWAP = /\bface ?swap\b|\bswap\b.*\b(face|me|myself|with|into|for)\b|\b(change|replace)\b.*\b(my face|me|myself)\b|\b(turn|make)\b (me|myself) (into|look like|like)\b|\bput \w+( \w+)? (in|into) my (video|clip)\b|\bi (want|wanna) to be\b/;
  window.novaCommand = (text) => {
    const st = window.novaSmallTalk; // a spoken greeting, thanks or "how are you": a short line at once, no tools, no filler
    if (st && window.novaVoiceTurn) { window.novaSmallTalk = null; return { reply: st.reply, act: () => {} }; }
    const t = String(text || '').toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9.\s']/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^((hey|hi|hello|ok|okay|so|um+|uh+|right|alright|nova|please|just)\b\s*)+/, '');
    // "new chat", "start a fresh chat", "clear the chat", "start over": a new chat (this one goes to Past chats)
    if (/^(?:(?:can you|could you|let'?s|lets|i want( to)?|i'?d like( to)?)\s+)?(?:start|open|begin|make|give me|get)?\s*(?:a\s+)?(?:new|fresh|another) (?:chat|conversation)\b|^(?:clear|reset) (?:the |this )?chat\b|^start over\b/.test(t) && t.split(' ').length <= 8)
      return { reply: 'Starting a new chat.', act: () => { if (window.novaNewChat) window.novaNewChat(); } };
    if (!t || t.split(' ').length > 14 || ASK.test(t) || NO.test(t)) return null;
    if (/\bcamera settings?\b/.test(t)) return null;
    if (SWAP.test(t) && !/\b(story|ad|script)\b/.test(t))
      return { reply: 'Opening the camera. Record yourself, then tap Send and I will do the swap.', act: () => camera(text) };
    if (!MAKE.test(t) && ((CAM.test(t) && (GO.test(t) || t.split(' ').length <= 4)) || FILM.test(t)))
      return { reply: 'Opening the camera.', act: () => camera(text) };
    if (MAKE.test(t)) return null; // "make a story" is a job for Nova, not a page to open
    const hit = PAGES.find(([re]) => re.test(t));
    if (!hit) return null;
    const words = t.replace(/\b(the|my|page|tab|screen|section|please|now|for me|thanks|thank you)\b/g, ' ').trim().split(/\s+/).filter(Boolean).length;
    if (!GO.test(t) && words > 3) return null; // a bare name ("history", "settings please") counts; a longer sentence needs an ask to go there
    return { reply: 'Opening ' + hit[2] + '.', act: () => page(hit[1]) };
  };
  // Nova's own reply can end with [[open:camera]] or [[open:/history]] when she understood a request the words above did not catch
  const OPEN_OK = new Set(PAGES.map((p) => p[1]));
  window.novaTagged = (content, said) => {
    const m = /\[\[open:([^\]\s]+)\]\]/i.exec(String(content || ''));
    // [[page:PATH]]: a job that needs a page's own controls; the chat shows a card with an Open button (nothing moves by itself)
    const pg = /\[\[page:([^\]\s]+)\]\]/i.exec(String(content || '')), pagePath = pg && OPEN_OK.has(pg[1].toLowerCase()) ? pg[1].toLowerCase() : null;
    const text = String(content || '').replace(/\s*\[\[(?:open|page|chat):[^\]]*\]\]/gi, '').trim();
    // [[chat:ID]]: she found the earlier chat they asked to go back to; it opens once she has finished speaking
    const ch = /\[\[chat:([a-z0-9]{6,24})\]\]/i.exec(String(content || ''));
    if (ch && !m) return { text, act: () => { if (window.novaOpenChat) window.novaOpenChat(ch[1]); }, page: pagePath };
    if (!m) return { text, act: null, page: pagePath };
    const to = m[1].toLowerCase();
    if (to === 'camera') return { text, act: () => camera(said), page: pagePath };
    return { text, act: OPEN_OK.has(to) ? () => page(to) : null, page: pagePath };
  };
  function camera(said) { if (state !== 'off') stop(); if (window.novaCamera) window.novaCamera.open(said); } // her microphone is let go first: the camera records you
  function page(url) {
    // she stays awake on the page she opens (her page stays loaded in the app's frame) and still hears you there;
    // outside the app's frame the page is left, so she stops
    idleAt = Date.now();
    try { if (window.parent !== window && window.parent.__shell && window.parent.__shell.go(url)) return; } catch {}
    if (state !== 'off') stop();
    location.href = url;
  }
  function onNovaScreen() { try { const sh = window.parent !== window && window.parent.__shell; return !sh || !sh.active || sh.active() === window; } catch { return true; } }
  // short spoken commands only (a long sentence that happens to contain the words goes to Nova as usual)
  window.novaIntent = (t) => D.intent(t).kind; // read-only: what a short spoken line means
  window.novaAfterSpeech = (f) => { if (state === 'off' || (!sRunning && !sq.length)) f(); else sThen = f; };

  // a whole text at once (the hello)
  function speak(text, my, after) { sayStart(my, after); sayFinal(text); }
  function hush() { sq = []; if (playing) { const p = playing; playing = null; try { p.onended = null; p.stop(); } catch {} if (p.__done) p.__done(); } if (state === 'speaking') set('listening'); }

  // 16 kHz mono 16-bit WAV, base64
  function wav(chunks, rate) {
    const n = chunks.reduce((a, c) => a + c.length, 0), all = new Float32Array(n); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
    const step = rate / RATE, len = Math.floor(n / step), buf = new ArrayBuffer(44 + len * 2), v = new DataView(buf);
    const w = (p, s) => { for (let i = 0; i < s.length; i++) v.setUint8(p + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, len * 2, true);
    for (let i = 0; i < len; i++) { const s = Math.max(-1, Math.min(1, all[Math.floor(i * step)])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    let bin = ''; const bytes = new Uint8Array(buf); for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  btn.addEventListener('click', () => { if (state === 'off') start(); else { wakeOff(); stop(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { wakeOff(); stop(); } }); // no listening in the background, and the sound engine let go
  addEventListener('pagehide', () => { wakeOff(); stop(); });
  window.novaVoice = { get state() { return state; }, stop };
})();
