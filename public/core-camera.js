// Core's camera: record up to a minute in 1080p (swapped in parts of up to 15 s, then joined), pick an influencer, confirm the price once, and the finished swap arrives in the chat.
// The swap itself is the existing face swap (routes/faceswap.js): upload to /api/swap/source, start with /api/swap, follow with /api/jobs/<id>.
(() => {
  const MAX = 60, PART = 14.5; // under Kling's 15 s limit even after the cut rounds up, so no part falls back to PixVerse
  // one swap is one drawing of the person: each part is drawn by Kling on its own, so two parts never quite match (hair,
  // colours). A clip up to 16 s is sent whole, its last moment trimmed to Kling's limit, instead of in two halves
  const ONE = 14.8, WHOLE_UP_TO = 16;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'tool'; btn.id = 'camBtn';
  btn.title = 'Record a video and swap in your persona'; btn.setAttribute('aria-label', btn.title);
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3.2"/></svg>';
  $('send').before(btn); // beside the send button, not inside the + menu

  const css = document.createElement('style');
  css.textContent = `
  .cam{--glass:rgba(18,18,22,.46);--hair:rgba(255,255,255,.14);--red:#FF453A;--ease:cubic-bezier(.2,.8,.2,1);position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#000;color:#fff;overflow:hidden;font:400 14px Jost,system-ui,sans-serif}
  .cam[open]{display:flex;flex-direction:column;animation:camIn .24s ease-out}
  .cam::backdrop{background:#000}
  /* it opens as a sheet over the lower part of the screen, the chat dimmed above; slide it up for full screen, down to go back or close.
     The sheet is moved, never resized: one transform (--off, how far down it sits) that follows the finger and eases into place with
     the curve phones use for their own sheets, so nothing is laid out again while it moves. The shutter row and the hints move the
     other way, so they stay at the bottom of the screen, and the picture half as far, so it stays centred in what shows */
  html body dialog.cam{--off:0px;transform:translate3d(0,var(--off),0);transition:transform .44s cubic-bezier(.32,.72,0,1),border-radius .3s ease;will-change:transform}
  html body dialog.cam .dock{transform:translate3d(0,calc(-1 * var(--off)),0);transition:transform .44s cubic-bezier(.32,.72,0,1)}
  html body dialog.cam .ai-pills{transform:translate3d(0,calc(-.5 * var(--off)),0);transition:transform .44s cubic-bezier(.32,.72,0,1)} /* inside the picture, which moves the other half */
  html body dialog.cam .view{transform:translate3d(0,calc(-.5 * var(--off)),0);transition:transform .44s cubic-bezier(.32,.72,0,1)}
  html body dialog.cam.half{border-radius:22px 22px 0 0 !important}
  html body dialog.cam.dragging,html body dialog.cam.dragging .dock,html body dialog.cam.dragging .ai-pills,html body dialog.cam.dragging .view,html body dialog.cam.still-start,html body dialog.cam.still-start .dock,html body dialog.cam.still-start .ai-pills,html body dialog.cam.still-start .view{transition:none}
  html body dialog.cam.half::backdrop{background:rgba(6,9,16,.55);transition:opacity .3s ease}
  html body dialog.cam.leaving::backdrop{opacity:0}
  .cam[open].half{animation:none}
  .cam .sgrab{position:absolute;left:0;right:0;top:0;height:34px;z-index:5;touch-action:none;display:flex;justify-content:center;padding-top:8px;cursor:grab;background:none;border:0}
  .cam .sgrab::before{content:"";width:40px;height:5px;border-radius:3px;background:rgba(255,255,255,.55)}
  .cam:not(.half) .sgrab::before{opacity:.35}
  .cam.half .top{padding-top:22px !important}
  .cam.half .vf{touch-action:none} /* a slide on the picture moves the sheet, the page never scrolls behind it */
  @media (prefers-reduced-motion:reduce){html body dialog.cam,html body dialog.cam .dock,html body dialog.cam .ai-pills,html body dialog.cam .view{transition-duration:.01s}}
  /* quiet, like a phone's own camera: no tracking badge, and a hint only when something needs fixing (one at a time) */
  .cam .ai-track{display:none !important}
  .cam .ai-pill.ok{display:none !important}
  .cam .ai-pill:not(.hold)~.ai-pill:not(.hold){display:none !important}
  /* layout: full screen. The picture fills the screen; the X, status and torch sit on top, the tools down the right edge,
     the filters and the shutter row at the bottom on a soft dark fade. Plain icons, no circles behind them */
  .cam .vf{flex:1;min-height:0;position:relative;background:#000}
  .cam .view{position:absolute;inset:0;background:#000}
  .cam .stage{position:absolute;inset:0;background:#000}
  .cam .stage::before{content:none !important} /* the app's cyan corner bracket for other stages */
  /* the app's own stage and phone video rules (navy box, border, video capped at 70% of the screen height) never reach the camera:
     the picture fills the whole screen edge to edge on every phone */
  html body .cam .stage{background:#000 !important;border:0 !important;border-radius:0 !important}
  html body .cam .stage>video,html body .cam .stage>canvas,html body .cam .view>video[data-take]{position:absolute !important;inset:0 !important;width:100% !important;height:100% !important;max-width:none !important;max-height:none !important;margin:0 !important}
  .cam .top,.cam .tools,.cam .dock{z-index:3}
  .cam .top .ib,.cam .tools .ib{filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.45))} /* plain icons stay readable on a bright picture */
  /* the close button: a bare X, never a ring, circle or highlight (focus, tap or keyboard) */
  html body .cam [data-x],html body .cam [data-x]:focus,html body .cam [data-x]:focus-visible,html body .cam [data-x]:active,html body .cam [data-x]:hover{background:transparent !important;border:0 !important;outline:none !important;box-shadow:none !important;-webkit-backdrop-filter:none !important;backdrop-filter:none !important;-webkit-tap-highlight-color:transparent;transform:none}
  .cam [data-x]{color:#fff;-webkit-backdrop-filter:none;backdrop-filter:none;transition:opacity .15s}
  .cam [data-x]:active{opacity:.55}
  /* other buttons keep a white keyboard ring (the app's own is cyan with a glow) */
  html body .cam :focus-visible{outline:2px solid #fff !important;outline-offset:3px;box-shadow:none !important}
  .cam .stage>video,.cam .stage>canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#000}
  .cam video[data-take]{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
  .cam .mirror{transform:scaleX(-1)}
  .cam.fitall .stage>video,.cam.fitall .stage>canvas[data-graded],.cam.fitall .stage>canvas.still,.cam.fitall .stage>canvas.ai-out{object-fit:contain}
  .cam .stage>video.ai-under{opacity:0}
  /* smooth: the picture fades in when it arrives, a filter change fades, and a still of the last frame covers a switch of camera */
  .cam .stage>video[data-live]{transition:filter .25s ease,opacity .2s ease}
  .cam .stage>video[data-live].wait{opacity:0;transition:none} /* the first picture fades in, as a phone's own camera does */
  .cam .stage>canvas.still{z-index:1;transition:opacity .22s ease}
  .cam .stage>canvas.still.gone{opacity:0}
  .cam .stage>canvas[data-graded]{object-fit:cover;pointer-events:none}
  .cam .stage>canvas[data-graded].mirror{transform:scaleX(-1)}
  .cam .looks:not([hidden]){animation:fadeIn .18s ease-out}
  .cam .stage>canvas.ai-hud{background:transparent;pointer-events:none}
  .cam .stage::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:.16;transition:opacity .2s;background:linear-gradient(90deg,transparent calc(33.33% - .5px),#fff calc(33.33% - .5px),#fff calc(33.33% + .5px),transparent calc(33.33% + .5px),transparent calc(66.66% - .5px),#fff calc(66.66% - .5px),#fff calc(66.66% + .5px),transparent calc(66.66% + .5px)),linear-gradient(transparent calc(33.33% - .5px),#fff calc(33.33% - .5px),#fff calc(33.33% + .5px),transparent calc(33.33% + .5px),transparent calc(66.66% - .5px),#fff calc(66.66% - .5px),#fff calc(66.66% + .5px),transparent calc(66.66% + .5px))} /* thirds grid */
  .cam .stage.nogrid::after{opacity:0}
  .cam .ai-pills{position:absolute;left:0;right:0;bottom:calc(150px + env(safe-area-inset-bottom,0px));display:flex;flex-wrap:wrap;justify-content:center;gap:6px;padding:0 12px;pointer-events:none}
  .cam .ai-pill{position:relative;overflow:hidden;display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;background:var(--glass);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:inset 0 0 0 .5px var(--hair);font:500 12px Outfit,system-ui,sans-serif;color:#fff}
  .cam .ai-pill b{position:relative;font-weight:500}
  .cam .ai-pill::before{content:"";position:relative;width:6px;height:6px;border-radius:50%;background:#F5B544}
  .cam .ai-pill.ok::before{background:#3DD68C}
  .cam .ai-pill.hold::before{background:#9B7BFF}
  .cam .ai-pill i{position:absolute;left:0;top:0;bottom:0;background:rgba(155,123,255,.35)}
  .cam .ai-track{position:absolute;left:12px;top:calc(62px + env(safe-area-inset-top,0px));padding:4px 10px;border-radius:999px;background:var(--glass);font:500 12px Outfit,system-ui,sans-serif;font-variant-numeric:tabular-nums;color:#e6e8ee;pointer-events:none}
  .cam .ai-track:empty{display:none}
  .cam .count{position:absolute;inset:0;display:grid;place-items:center;font:600 min(30vw,180px)/1 Urbanist,system-ui,sans-serif;font-variant-numeric:tabular-nums;color:#fff;text-shadow:0 6px 40px rgba(0,0,0,.45);pointer-events:none}
  .cam .count:empty{display:none}
  .cam .count.pop{animation:countPop .9s var(--ease) both}
  /* top bar: close · status · torch */
  .cam .top{position:absolute;left:0;right:0;top:0;display:grid;grid-template-columns:44px 1fr 44px;align-items:center;gap:8px;padding:calc(8px + env(safe-area-inset-top,0px)) 10px 28px;background:linear-gradient(rgba(0,0,0,.38),transparent)}
  .cam .pill{justify-self:center;display:inline-flex;align-items:center;gap:8px;height:30px;padding:0 14px;border-radius:999px;background:rgba(0,0,0,.38);box-shadow:none;font:500 13px Outfit,system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:.01em;white-space:nowrap;transition:background-color .2s}
  .cam .pill.rec{background:var(--red);box-shadow:none}
  .cam .pill.rec::before{content:"";width:7px;height:7px;border-radius:50%;background:#fff}
  .cam .ib{display:grid;place-items:center;width:44px;height:44px;border-radius:50%;border:0;padding:0;background:var(--glass);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:inset 0 0 0 .5px var(--hair);color:#fff;cursor:pointer;transition:background-color .18s,color .18s,transform .12s}
  .cam .ib svg{width:20px;height:20px}
  .cam .ib:active{transform:scale(.9)}
  html body dialog.cam:focus,html body dialog.cam:focus-visible{outline:none !important;box-shadow:none !important}
  .cam .ib:focus-visible,.cam .shut:focus-visible,.cam .sheet button:focus-visible{outline:2px solid #fff;outline-offset:3px}
  .cam .ib.tg{color:rgba(255,255,255,.62)}
  .cam .ib.tg[aria-pressed="true"]{background:#fff;color:#0B0B0F;box-shadow:none}
  /* quick tools: one row of bare icons in the deck; a cyan icon with a dot under it is on */
  .cam .tools{position:absolute;right:6px;top:calc(64px + env(safe-area-inset-top,0px));display:flex;flex-direction:column;gap:6px;transition:opacity .2s}
  .cam .tools .ib.tg{position:relative;width:44px;height:44px;background:transparent;box-shadow:none;-webkit-backdrop-filter:none !important;backdrop-filter:none !important;color:rgba(255,255,255,.92)}
  .cam .tools .ib.tg[aria-pressed="true"]{background:transparent;color:#42D6D0}
  .cam .tools .ib.tg[aria-pressed="true"]::after{content:"";position:absolute;left:3px;top:50%;width:4px;height:4px;margin-top:-2px;border-radius:50%;background:#42D6D0}
  .cam .top [data-torch]{background:transparent;box-shadow:none;-webkit-backdrop-filter:none !important;backdrop-filter:none !important;color:rgba(255,255,255,.92)}
  .cam .top [data-torch][aria-pressed="true"]{background:transparent;color:#42D6D0}
  /* filters: round swatches, each tinted with its own look */
  .cam .looks{display:flex;gap:12px;overflow-x:auto;scrollbar-width:none;padding:4px 6px;margin:0 -14px}
  .cam .looks::-webkit-scrollbar{display:none}
  .cam .looks button{position:relative;overflow:hidden;flex:none;width:46px;height:46px;border-radius:50%;border:0;padding:0;cursor:pointer;background:#222;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.3);-webkit-tap-highlight-color:transparent;transition:transform .15s}
  .cam .looks button:active{transform:scale(.9)}
  /* each circle shows the camera picture with its own look: the colour, the tint and the vignette, as in the recording */
  .cam .looks button>i{position:absolute;inset:0;border-radius:50%;pointer-events:none}
  .cam .looks button>.pic{background:#2E4157 center/cover no-repeat}
  .cam .looks button[aria-checked="true"]{box-shadow:0 0 0 2px #000,0 0 0 4px #42D6D0}
  .cam .lookname{position:absolute;left:50%;top:calc(62px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:2;padding:5px 12px;border-radius:999px;background:rgba(0,0,0,.45);font:500 12px Outfit,system-ui,sans-serif;color:#fff;pointer-events:none}
  .cam.recording .tools,.cam.recording .looks{opacity:0;pointer-events:none}
  .cam.looking .ai-pills{bottom:calc(214px + env(safe-area-inset-bottom,0px))} /* the tips sit above the filter strip */
  .cam[data-view="review"] .tools{display:none}
  /* the deck under the picture: tools · filters · upload, shutter, flip */
  .cam .dock{position:absolute;left:0;right:0;bottom:0;display:grid;gap:14px;padding:40px 20px calc(18px + env(safe-area-inset-bottom,0px));background:linear-gradient(transparent,rgba(0,0,0,.55));animation:fadeIn .2s ease-out}
  .cam[data-view="review"] .dock{display:none}
  .cam .ctl{display:grid;grid-template-columns:1fr auto 1fr;align-items:center}
  .cam .ctl .side{display:flex;justify-content:center}
  .cam .ctl .ib{width:50px;height:50px;background:rgba(0,0,0,.32);box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none}
  /* phone video and switch camera match: the same round shape, background, size and icon weight */
  .cam .ctl .ib svg{width:22px;height:22px}
  .cam.recording [data-up]{opacity:0;pointer-events:none}
  .cam [data-up]{transition:opacity .2s,transform .2s var(--ease)}
  .cam .shut{--p:0;position:relative;width:80px;height:80px;border-radius:50%;border:0;padding:0;background:transparent;cursor:pointer;-webkit-tap-highlight-color:transparent}
  .cam .shut svg{position:absolute;inset:0;width:100%;height:100%;transform:rotate(-90deg);overflow:visible}
  .cam .shut circle{fill:none;stroke-width:4}
  .cam .shut .trk{stroke:#fff;transition:stroke .2s}
  .cam .shut .prog{stroke:var(--red);stroke-linecap:round;stroke-dasharray:232.5px;stroke-dashoffset:calc(232.5px * (1 - var(--p)));opacity:0;transition:opacity .2s}
  .cam .shut.on .trk{stroke:rgba(255,255,255,.3)}
  .cam .shut.on .prog{opacity:1}
  .cam .shut i{position:absolute;inset:9px;border-radius:50%;background:#fff;transition:border-radius .22s var(--ease),transform .22s var(--ease),background-color .22s}
  .cam .shut:active i{transform:scale(.92)}
  .cam .shut.on i{border-radius:9px;transform:scale(.46);background:var(--red)}
  .cam .shut:disabled{opacity:.4;cursor:default}
  .cam .ainote{display:flex;align-items:center;gap:10px;padding:8px 8px 8px 14px;border-radius:14px;background:var(--glass);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:inset 0 0 0 .5px var(--hair);font-size:13px;line-height:1.4;color:#F5C873}
  .cam .ainote span{flex:1}
  .cam .ainote button,.cam .trim button{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;border-radius:10px;border:0;background:rgba(255,255,255,.12);color:#fff;padding:0 12px;font:600 13px Outfit,system-ui,sans-serif;cursor:pointer;transition:transform .12s}
  .cam .ainote button svg,.cam .trim button svg{width:16px;height:16px}
  .cam .ainote button:active,.cam .trim button:active{transform:scale(.95)}
  .cam .ainote button:disabled{opacity:.5;cursor:default}
  .cam .msg2{font-size:13px;line-height:1.45;color:#ff9a93;text-align:center}.cam .msg2:empty{display:none}
  .cam .sheet .msg2{text-align:left}
  /* review: a sheet that slides up under the take */
  .cam .sheet{position:relative;z-index:3;display:grid;gap:14px;margin-top:-18px;padding:10px 18px calc(18px + env(safe-area-inset-bottom,0px));border-radius:22px 22px 0 0;background:#111114;box-shadow:0 -0.5px 0 var(--hair);animation:sheetUp .34s var(--ease) both}
  .cam .grab{justify-self:center;width:36px;height:4px;border-radius:2px;background:rgba(255,255,255,.22)}
  .cam .trim{display:flex;align-items:center;gap:10px;font-size:13px;line-height:1.4;color:rgba(255,255,255,.7)}
  .cam .trim span{flex:1}
  .cam .trim:empty{display:none}
  .cam .chk{display:grid;gap:10px;padding:12px 14px;border-radius:14px;background:rgba(255,69,58,.12);box-shadow:inset 0 0 0 .5px rgba(255,69,58,.4)}
  .cam .chk b{font:600 14px Outfit,system-ui,sans-serif;color:#fff}
  .cam .chk div{font-size:13px;line-height:1.45;color:rgba(255,255,255,.82)}.cam .chk div span{display:block;color:rgba(255,255,255,.6)}
  .cam .lbl{font:600 11px Outfit,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.5);margin-bottom:-6px}
  .cam .who{display:flex;gap:14px;overflow-x:auto;margin:0 -18px;padding:2px 18px 4px;scrollbar-width:none;scroll-snap-type:x proximity}
  .cam .who::-webkit-scrollbar{display:none}
  .cam .who button{flex:none;width:64px;border:0;background:transparent;color:rgba(255,255,255,.6);padding:0;font:500 12px Outfit,system-ui,sans-serif;cursor:pointer;scroll-snap-align:start;transition:color .15s}
  .cam .who button.on{color:#fff}
  .cam .who img{display:block;width:56px;height:56px;margin:4px auto 7px;border-radius:50%;object-fit:cover;box-shadow:0 0 0 2px transparent;transition:box-shadow .18s,transform .18s var(--ease)}
  .cam .who button:active img{transform:scale(.94)}
  .cam .who button.on img{box-shadow:0 0 0 2px #111114,0 0 0 4px #fff}
  .cam .who span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center}
  .cam .seg{position:relative;display:grid;grid-template-columns:repeat(3,1fr);padding:3px;border-radius:12px;background:rgba(255,255,255,.08)}
  .cam .seg::before{content:"";position:absolute;top:3px;bottom:3px;left:3px;width:calc((100% - 6px) / 3);border-radius:9px;background:#fff;transform:translateX(calc(var(--i,0) * 100%));transition:transform .24s var(--ease)}
  .cam .seg button{position:relative;height:36px;border:0;background:transparent;color:rgba(255,255,255,.72);font:600 13px Outfit,system-ui,sans-serif;cursor:pointer;transition:color .2s;white-space:nowrap}
  .cam .seg button[aria-checked="true"]{color:#0B0B0F}
  .cam .vhint{font-size:12px;color:rgba(255,255,255,.5);margin-top:-6px}
  .cam label.ok{display:flex;gap:12px;align-items:flex-start;font-size:13px;line-height:1.45;color:rgba(255,255,255,.72);cursor:pointer;text-transform:none;letter-spacing:0;font-weight:400}
  .cam label.ok input{flex:none;-webkit-appearance:none;appearance:none;width:20px;height:20px;margin:0;border-radius:6px;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.5);background:transparent no-repeat center/14px;cursor:pointer;transition:background-color .15s,box-shadow .15s}
  .cam label.ok input:checked{background-color:#fff;box-shadow:none;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%230B0B0F' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E")}
  .cam .acts2{display:flex;gap:10px}
  .cam .acts2 button{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:52px;border-radius:14px;border:0;cursor:pointer;font:600 15px Outfit,system-ui,sans-serif;background:rgba(255,255,255,.1);color:#fff;padding:0 18px;transition:transform .12s,opacity .2s}
  .cam .acts2 button svg{width:20px;height:20px}
  .cam .acts2 button.go{flex:1;background:#fff;color:#0B0B0F}
  .cam .acts2 button:active{transform:scale(.97)}
  .cam .acts2 button:disabled{opacity:.5;cursor:default}
  @media (max-width:600px){.cam .ainote button span,.cam .trim button span,.cam .acts2 .again span,.cam .acts2 .save span{display:none}.cam .ainote button,.cam .trim button{width:40px;padding:0}.cam .acts2 .again,.cam .acts2 .save{width:52px;padding:0}}
  @media (min-width:900px){.cam .sheet{width:min(560px,100%);justify-self:center;margin:-18px auto 0}}
  .cam [hidden]{display:none!important}
  @keyframes camIn{from{opacity:0;transform:scale(1.015)}to{opacity:1;transform:none}}
  @keyframes sheetUp{from{transform:translateY(100%)}to{transform:none}}
  @keyframes fadeIn{from{opacity:0}to{opacity:1}}
  @keyframes countPop{0%{opacity:0;transform:scale(1.35)}18%{opacity:1;transform:scale(1)}80%{opacity:1}100%{opacity:0;transform:scale(.92)}}
  @media (prefers-reduced-motion:reduce){.cam[open],.cam .sheet,.cam .dock,.cam .count.pop{animation:none}.cam *{transition:none!important}}
  .swapv{margin-top:10px}
  .swapv video{display:block;width:auto;max-width:min(100%,300px);max-height:min(55vh,480px);max-height:min(55dvh,480px);border-radius:8px;background:#000} /* a tall video fits any phone: at most about half the screen */
  .swapv .st{display:flex;align-items:center;gap:10px;font-size:14px;color:var(--mute)}
  .swapv .st i{width:16px;height:16px;border-radius:50%;border:2px solid currentColor;border-top-color:transparent;animation:camSpin .8s linear infinite}
  .swapv a{display:inline-block;margin-top:8px}
  .swapv .pick{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px;max-width:300px}
  .swapv .pick button{min-width:0;text-align:center;padding:11px 6px;border-radius:8px;border:1px solid var(--line);background:transparent;color:inherit;font:inherit;cursor:pointer}
  .swapv .pick button:active{border-color:#42D6D0}
  .swapv .pick button:disabled{opacity:.5;cursor:default}
  .swapv .pick b{font-size:14px;font-weight:600}.swapv .pick small{font-size:12px;color:var(--mute)}
  @keyframes camSpin{to{transform:rotate(360deg)}}`;
  document.head.appendChild(css);

  const SV = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const d = document.createElement('dialog');
  d.className = 'cam'; d.setAttribute('aria-label', 'Camera'); d.dataset.view = 'live';
  d.innerHTML = `
    <div class="vf">
      <div class="sgrab" data-grab role="button" tabindex="0" aria-label="Slide up for full screen"></div><div class="top"><button type="button" class="ib" data-x aria-label="Close" title="Close"><svg class="ic" aria-hidden="true"><use href="#i-x"/></svg></button><span class="pill" data-info role="status">Starting camera…</span><button type="button" class="ib tg" data-torch aria-pressed="false" aria-label="Torch" title="Torch" hidden>${SV('<path d="M7 2.5h10l-2 6v12.5a.5.5 0 0 1-.5.5h-5a.5.5 0 0 1-.5-.5V8.5z"/><path d="M12 12.5v3"/>')}</button></div>
      <div class="tools" role="toolbar" aria-label="Camera tools"><button type="button" class="ib tg" data-timer aria-pressed="false" aria-label="3 second timer" title="3 second timer before recording">${SV('<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V10M9.5 2.5h5M18.5 6.5l1.5-1.5"/>')}</button><button type="button" class="ib tg" data-grid aria-pressed="true" aria-label="Grid" title="Show the thirds grid">${SV('<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17"/>')}</button><button type="button" class="ib tg" data-hands aria-pressed="true" aria-label="Hands-free: open palm to start and stop" title="Hands-free: hold an open palm for 1 second to start, again to stop" hidden><svg class="ic" aria-hidden="true"><use href="#i-hand"/></svg></button><button type="button" class="ib tg" data-looks aria-pressed="false" aria-label="Filters" title="Filters">${SV('<circle cx="9" cy="9.5" r="5.5"/><circle cx="15" cy="9.5" r="5.5"/><circle cx="12" cy="14.8" r="5.5"/>')}</button></div>
      <div class="view"><div class="stage" data-stage><video data-live muted playsinline autoplay></video><canvas data-graded hidden aria-hidden="true"></canvas><div class="count" data-count aria-live="assertive"></div></div><video data-take playsinline loop controls hidden></video><span class="lookname" data-lookname hidden></span></div>
      <div class="dock" data-rec><div class="ainote" data-ainote hidden><span data-aiwhy></span><button type="button" data-airetry aria-label="Retry the camera AI" title="Retry the camera AI"><svg class="ic" aria-hidden="true"><use href="#i-refresh"/></svg><span>Retry</span></button></div><div class="looks" data-lookrow role="radiogroup" aria-label="Filters" hidden></div><div class="ctl"><span class="side"><button type="button" class="ib" data-up aria-label="Use a video from your phone" title="Use a video from your phone">${SV('<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="m10 9 5 3-5 3z"/>')}</button><input type="file" accept="video/*" data-file hidden></span><button type="button" class="shut" data-shut aria-label="Record" disabled><svg viewBox="0 0 80 80" aria-hidden="true"><circle class="trk" cx="40" cy="40" r="37"/><circle class="prog" cx="40" cy="40" r="37"/></svg><i></i></button><span class="side"><button type="button" class="ib" data-flip aria-label="Switch camera" title="Switch camera"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/><path d="M13 5h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5"/><circle cx="12" cy="12" r="3"/><path d="m18 22-3-3 3-3"/><path d="m6 2 3 3-3 3"/></svg></button></span></div><div class="msg2" data-err1></div></div>
    </div>
    <div class="sheet" data-review hidden>
      <div class="grab" aria-hidden="true"></div>
      <div class="trim" data-trim></div>
      <div class="chk" data-chk role="alert" hidden></div>
      <div class="lbl">Swap in</div>
      <div class="who" data-who></div>
      <div class="lbl">Voice</div>
      <div class="seg" data-seg role="radiogroup" aria-label="Voice"><button type="button" role="radio" data-v="keep">My voice</button><button type="button" role="radio" data-v="auto">Fitted</button><button type="button" role="radio" data-v="real">Real voice</button></div>
      <div class="vhint" data-vhint></div>
      <select data-voice aria-label="Voice" hidden><option value="keep">Keep my voice</option><option value="auto">Change my voice to fit them (free)</option><option value="real">A real voice for them (a few cents more)</option></select>
      <label class="ok"><input type="checkbox" data-ok> This is me, or I have permission from everyone in the video and from the person I'm swapping in.</label>
      <div class="msg2" data-err2></div>
      <div class="acts2"><button type="button" class="again" data-again aria-label="Retake" title="Retake">${SV('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>')}<span>Retake</span></button><button type="button" class="save" data-save aria-label="Save to Photos" title="Save to Photos">${SV('<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>')}<span>Save</span></button><button type="button" class="go" data-go>Send to Nova</button></div>
    </div>`;
  document.body.appendChild(d);
  const q = (s) => d.querySelector(s), live = q('[data-live]'), take = q('[data-take]'), info = q('[data-info]'), shut = q('[data-shut]');
  // the whole picture, as the phone's own camera shows it: a picture the same way round as the screen is shown whole (the thin bands
  // left over sit under the top bar and the shutter row), so what you see is what is recorded; one the other way round (a wide picture
  // on an upright phone) fills the screen instead of shrinking to a small box
  const fitLive = () => { const w = live.videoWidth, h = live.videoHeight; if (w && h) d.classList.toggle('fitall', (h >= w) === ((innerHeight || 1) >= (innerWidth || 1))); };
  live.addEventListener('loadedmetadata', fitLive); live.addEventListener('resize', fitLive); addEventListener('resize', fitLive);
  let stream = null, rec = null, blob = null, facing = 'environment', timer = null, infs = [], who = null, opening = 0, discard = false, took = 0;
  // on-device camera AI (camera-ai.js, MediaPipe): auto-framing, open-palm start and stop, hints; the server does no camera work
  const stage = q('[data-stage]'), countEl = q('[data-count]'), handsBtn = q('[data-hands]'), torchBtn = q('[data-torch]'), timerBtn = q('[data-timer]'), gridBtn = q('[data-grid]');
  let ai = null, aiNote = '', counting = 0, trim = null, keepAll = false, line = [], stopAt = null, recStart = 0;
  // the dialog itself takes focus on open, so no button (the X) starts with a selection ring; Tab still reaches every button
  d.tabIndex = -1;
  const calm = () => { try { d.focus({ preventScroll: true }); } catch {} };
  const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem('vd0-cam-' + k) !== '0'; localStorage.setItem('vd0-cam-' + k, v ? '1' : '0'); } catch { return true; } };
  handsBtn.setAttribute('aria-pressed', String(pref('hands')));
  const timerOn = () => { try { return localStorage.getItem('vd0-cam-timer') === '1'; } catch { return false; } }; // off unless chosen
  timerBtn.setAttribute('aria-pressed', String(timerOn())); gridBtn.setAttribute('aria-pressed', String(pref('grid'))); stage.classList.toggle('nogrid', !pref('grid'));
  const loadAI = () => window.CameraAI ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/camera-ai.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  // the camera AI is loaded when the app starts, so it is ready before the camera opens. Inside the app the shell asks for it
  // once every page has loaded ("warm-ai"); on its own the page starts it a few seconds after it settles. The shell is told
  // when it is ready. Skipped when the phone asks to save data; the camera then loads it on opening, as before.
  let warmNow = () => {}; // touching the camera button starts the AI loading too, if it has not yet (it runs in the background)
  if (!(navigator.connection && navigator.connection.saveData)) {
    let warming = null;
    const warmAI = () => warming || (warming = loadAI().then(() => window.CameraAI.supported() && window.CameraAI.warm()).then((ok) => {
      if (ok && window.parent !== window) { try { window.parent.postMessage({ shell: 'ai-ready' }, location.origin); } catch {} }
    }).catch(() => {}));
    warmNow = warmAI;
    const inShell = (() => { try { return window.parent !== window && !!window.parent.__shell; } catch { return false; } })();
    if (inShell) { addEventListener('message', (e) => { if (e.origin === location.origin && e.data && e.data.shell === 'warm-ai') warmAI(); }); setTimeout(warmAI, 20000); } // the shell asks; never later than 20 s
    else setTimeout(() => { if (window.requestIdleCallback) requestIdleCallback(warmAI, { timeout: 6000 }); else warmAI(); }, 3000);
  }
  // "AI off" always says why, with a Retry; the camera itself keeps working without it
  const aiOff = (why, detail) => {
    aiNote = why; handsBtn.hidden = true; if (ai) ai.stop();
    q('[data-aiwhy]').textContent = 'Camera AI is off: ' + why + '. You can still record by tapping the button.';
    q('[data-ainote]').title = detail || ''; q('[data-ainote]').hidden = false; q('[data-airetry]').disabled = false;
    if (!rec && stream) info.textContent = liveText();
  };
  const aiOn = () => { aiNote = ''; q('[data-ainote]').hidden = true; handsBtn.hidden = false; if (!rec && stream) info.textContent = liveText(); };
  async function startAI() {
    if (!stream) return;
    try { await loadAI(); } catch { return aiOff('the camera AI file could not be downloaded. Check the connection and press Retry'); }
    if (!stream || !d.open) return;
    if (!CameraAI.supported()) return aiOff(CameraAI.why(new Error('no WebAssembly here')));
    if (ai && aiNote) { ai.destroy(); ai = null; CameraAI.reset(); } // it failed before: every opening tries afresh
    if (!ai) ai = CameraAI.create({ video: live, stage, onPalm: palm, onState: (st) => {
      if (st.loading && !ai) { if (!rec) info.textContent = 'Loading camera AI…'; return; }
      if (st.note) { if (!rec) info.textContent = st.note; return; }
      if (st.ai === true) aiOn();
      if (st.ai === false) aiOff(st.why, st.detail);
    } });
    ai.setFrame(false); if (ai.setFilter) ai.setFilter(''); /* the look is graded by the camera itself */ ai.setMesh(false); /* no face mask: the tracking still works, nothing is drawn on the face */ ai.setGestures(pref('hands')); ai.setMirror(facing === 'user'); // no auto face zoom: the whole picture, as the camera sees it
    const me = ai;
    if (await me.ready && ai === me && stream && d.open) ai.start();
  }
  let resNote = '';
  const liveText = () => 'Live' + resNote + (ai && ai.ai ? (pref('hands') && !matchMedia('(max-width: 600px)').matches ? ' · palm up to record' : '') : aiNote ? ' · AI off' : '');
  // an open palm held for a second: start (after 3-2-1), or stop while recording
  function palm(p) {
    if (!stream || !d.open || q('[data-rec]').hidden) return;
    if (rec && rec.state === 'recording') { if (performance.now() - recStart > 1500) { stopAt = p.heldFrom; rec.stop(); } return; }
    if (!counting) countdown();
  }
  function countdown() {
    let n = 3; const mine = ++counting; popCount(n); shut.classList.add('on');
    const step = () => {
      if (mine !== counting) return;
      if (--n > 0) { popCount(n); setTimeout(step, 1000); return; }
      countEl.textContent = ''; counting = 0; shut.classList.remove('on');
      if (stream && d.open && !rec) record();
    };
    setTimeout(step, 1000);
  }
  function popCount(n) { countEl.textContent = n; countEl.classList.remove('pop'); void countEl.offsetWidth; countEl.classList.add('pop'); }
  const cancelCount = () => { counting = 0; countEl.textContent = ''; shut.classList.remove('on'); };
  // the swap starts the moment the video is sent, so the button says what it will cost
  // Will this take swap? Checked on the phone, free, before Send (camera-ai.js swapReady). A take likely to come back
  // unchanged blocks Send with the reason and the fix; the server checks again before paying (routes/faceswap.js lookAt).
  let verdict = null;
  function judgeTake() {
    verdict = window.CameraAI && line.length ? CameraAI.swapReady(line, span()) : null;
    const box = q('[data-chk]'), bad = verdict && !verdict.ok;
    box.hidden = !bad;
    box.innerHTML = bad ? '<b>This take won\'t swap well. Record it again:</b>' + verdict.problems.map((p) => `<div>${esc(p.why)}<span>${esc(p.fix)}</span></div>`).join('') : '';
    q('[data-go]').disabled = !!bad; q('[data-go]').textContent = label();
  }
  const label = () => { if (verdict && !verdict.ok) return 'Record again to send'; let secs = 0; try { const [a0, b0] = span(); secs = Math.max(1, Math.ceil(b0 - a0 <= WHOLE_UP_TO ? Math.min(ONE, b0 - a0) : b0 - a0)); } catch {} const v = (q('[data-voice]') || {}).value; return secs ? 'Send to Nova · about $' + (secs * ((secs >= 3 ? 0.126 : 0.05) + (v === 'real' ? 0.005 : 0)) + (needsBody(infs.find((x) => x.id === who)) ? BODY_PIC : 0)).toFixed(2) : 'Send to Nova'; };
  // the whole person is swapped, so the model needs the influencer's full body and clothes, not a head-and-shoulders picture.
  // An influencer without an approved full-body profile gets one made first, once, with the existing profile maker.
  const BODY_PIC = 0.07;
  const needsBody = (p) => !!p && !(p.views && p.views.full && (p.approval || {}).full !== 'rejected');
  async function makeBody(p, go) {
    go.textContent = 'Making ' + p.name + "'s full-body picture…";
    const r = await fetch('/api/influencers/' + encodeURIComponent(p.id) + '/profiles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ views: ['full'] }) });
    if (!r.ok && r.status !== 202) return false;
    for (let t = Date.now(); Date.now() - t < 200000;) {
      await new Promise((ok) => setTimeout(ok, 3000));
      const s = await (await fetch('/api/influencers/' + encodeURIComponent(p.id) + '/profiles')).json().catch(() => ({}));
      if (!s.running) return !s.error && !(s.failed || []).length;
    }
    return false;
  }
  const partsOf = (a) => a.parts || [a];
  const price = (a, part) => partsOf(a).reduce((t, x) => t + (x.secs >= 3 ? 0.126 * x.secs : 0.05 * x.secs + (part === 'face' || x.holding || x.hands || x.sunglasses || x.eyesUnsure ? 0.07 : 0)) + (a.voice === 'real' ? 0.005 * x.secs : 0), 0);

  // The camera is paused, not stopped, when it closes: a phone asks for permission again on every fresh start (iPhone), so
  // reopening within 3 minutes switches the same camera back on without asking. Paused tracks are disabled, so nothing is
  // recorded or shown, and after 3 minutes, or when the app goes to the background, the camera is fully released.
  let parked = null, parkTimer = 0, away = false;
  const release = () => { clearTimeout(parkTimer); if (parked) parked.stream.getTracks().forEach((t) => t.stop()); parked = null; };
  const stopStream = (keep) => {
    opening++; cancelCount(); if (ai) ai.stop();
    if (stream) {
      if (keep && stream.getTracks().every((t) => t.readyState === 'live')) { release(); stream.getAudioTracks().forEach((t) => { t.stop(); stream.removeTrack(t); }); stream.getTracks().forEach((t) => { t.enabled = false; }); parked = { stream, facing: camFacing }; parkTimer = setTimeout(release, 180000); }
      else stream.getTracks().forEach((t) => t.stop());
    }
    stream = null; live.srcObject = null; torchBtn.hidden = true; torchBtn.setAttribute('aria-pressed', 'false');
  };
  let camFacing = 'user';
  // iPhone and iPad ask again unless the site is set to Allow: say where, once, the first time the camera starts there
  const iOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const allowSteps = navigator.standalone ? 'Settings › Apps › Safari › Camera and Microphone › Allow' : 'in Safari tap aA › Website Settings › Camera and Microphone › Allow';
  const tipOnce = () => { try { if (!iOS || localStorage.getItem('vd0-cam-tip')) return; localStorage.setItem('vd0-cam-tip', '1'); } catch { return; } q('[data-err1]').textContent = 'Tip: so iPhone stops asking each time, ' + allowSteps + '.'; };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (rec) return; release(); if (stream) { stopStream(false); away = true; } }
    else if (away) { away = false; if (d.open && !q('[data-rec]').hidden) startCam(); }
  });
  addEventListener('pagehide', () => { release(); if (stream) stopStream(false); });
  // Fast start: once the camera and microphone are already allowed, the camera is asked for on its own (the picture shows the
  // moment it is ready) and the microphone in parallel, its track joining the stream when it arrives. Before they are allowed
  // they are asked for together, so a phone shows one question, not two. The camera is even asked for when a finger first
  // touches the camera button (pointerdown), so the picture is often ready by the time the tap ends.
  // the picture is asked for in the screen's own shape (tall when the phone is upright) by its size only, never a forced aspect ratio:
  // an upright iPhone asked for an exact 9:16 cuts it out of the middle of its wide picture, so the camera looked zoomed in. Given just
  // the size, it turns its whole picture upright, the field of view of the phone's own camera; how it is fitted to the screen is fitLive
  const upright = () => (innerHeight || 1) >= (innerWidth || 1);
  const VIDEO = () => (upright()
    ? { facingMode: facing, width: { ideal: 1080 }, height: { ideal: 1920 }, frameRate: { ideal: 30 } }
    : { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } });
  let allowed = false, early = null, micWait = null;
  // remembered too: where the browser cannot say (Safari), a camera that worked last time takes the fast start; a refusal forgets it
  const okMem = (v) => { try { if (v === undefined) return localStorage.getItem('vd0-cam-ok') === '1'; v ? localStorage.setItem('vd0-cam-ok', '1') : localStorage.removeItem('vd0-cam-ok'); } catch { return false; } };
  allowed = !iOS && okMem(); // not on iPhone: Safari may ask each time, and two questions (camera, then microphone) would be worse
  const checkAllowed = async () => { try { const [c, m] = await Promise.all(['camera', 'microphone'].map((name) => navigator.permissions.query({ name }))); allowed = c.state === 'granted' && m.state === 'granted'; if (c.state === 'denied') okMem(false); } catch { allowed = !iOS && okMem(); } };
  checkAllowed();
  const earlyCam = () => { if (!allowed || early || d.open || (parked && parked.facing === facing)) return; early = { facing, at: Date.now(), p: navigator.mediaDevices.getUserMedia({ video: VIDEO() }) }; early.p.catch(() => {}); };
  const takeEarly = () => { const e = early; early = null; if (e && e.facing === facing && Date.now() - e.at < 4000) return e.p; if (e) e.p.then((x) => x.getTracks().forEach((t) => t.stop()), () => {}); return null; };
  // a still of the last frame stays over the picture until the next camera's first frame is on screen: no black flash
  function holdStill() {
    stage.querySelectorAll('canvas.still').forEach((c) => c.remove());
    if (!live.videoWidth || live.readyState < 2) { live.classList.add('wait'); return; }
    const c = document.createElement('canvas'); c.className = 'still' + (live.classList.contains('mirror') ? ' mirror' : '');
    c.width = Math.min(720, live.videoWidth); c.height = Math.round(c.width * live.videoHeight / live.videoWidth);
    try { c.getContext('2d').drawImage(graded.hidden ? live : graded, 0, 0, c.width, c.height); } catch { return; } // the graded picture when a look is on
    stage.insertBefore(c, live.nextSibling);
  }
  function showLive() {
    const done = () => { live.classList.remove('wait'); liveGrade(); setTimeout(() => snapLooks(), 150); stage.querySelectorAll('canvas.still').forEach((c) => { c.classList.add('gone'); setTimeout(() => c.remove(), 260); }); };
    if (live.requestVideoFrameCallback) { let ok = false; const once = () => { if (!ok) { ok = true; done(); } }; live.requestVideoFrameCallback(once); setTimeout(once, 700); } else setTimeout(done, 80);
  }
  async function startCam() {
    holdStill(); stopStream(true); const mine = opening;
    shut.disabled = true; info.textContent = 'Starting camera…'; q('[data-err1]').textContent = '';
    try {
      const reuse = parked && parked.facing === facing && parked.stream.getTracks().every((t) => t.readyState === 'live') ? parked.stream : null;
      if (reuse) { clearTimeout(parkTimer); parked = null; reuse.getTracks().forEach((t) => { t.enabled = true; }); }
      // a new camera is asked for while the paused one is still on, then the paused one is let go
      const pre = reuse ? null : takeEarly(), split = !!reuse || allowed || !!pre;
      const mic = split ? navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null) : null;
      const s = reuse || await (pre || navigator.mediaDevices.getUserMedia(split ? { video: VIDEO() } : { video: VIDEO(), audio: true }));
      if (mic) micWait = mic.then((a) => { const t = a && a.getAudioTracks()[0]; if (!t) return; if (stream === s && !s.getAudioTracks().length) s.addTrack(t); else t.stop(); }).finally(() => { micWait = null; });
      if (mine !== opening || !d.open) return s.getTracks().forEach((t) => t.stop()); // closed or flipped while the phone was asking
      if (!reuse) release();
      stream = s; camFacing = facing; live.srcObject = s; live.play().catch(() => {}); showLive(); live.classList.toggle('mirror', facing === 'user'); okMem(true);
      const v = s.getVideoTracks()[0].getSettings(), p = Math.min(v.width || 0, v.height || 0);
      resNote = p ? ' · ' + p + 'p' : ''; info.textContent = liveText();
      try { const tr = s.getVideoTracks()[0], c = tr.getCapabilities ? tr.getCapabilities() : {}; torchBtn.hidden = !c.torch; } catch { torchBtn.hidden = true; }
      // the phone's own 1x view: a camera that opens zoomed in (an iPhone can start its multi-lens camera above 1x) is set back to 1x, or to
      // its widest when it cannot go down to 1. What the camera really gave is kept in window.camInfo (width, height, zoom) to check on a phone
      try {
        const tr = s.getVideoTracks()[0], c = tr.getCapabilities ? tr.getCapabilities() : {}, z = c.zoom, set = tr.getSettings();
        window.camInfo = { width: set.width, height: set.height, zoom: set.zoom ?? null, zoomRange: z ? [z.min, z.max] : null, aspect: set.aspectRatio ?? null };
        if (z && typeof z.min === 'number') {
          const want = Math.max(z.min, Math.min(1, typeof z.max === 'number' ? z.max : 1));
          if (set.zoom == null || Math.abs(set.zoom - want) > 0.01) tr.applyConstraints({ advanced: [{ zoom: want }] }).then(() => { window.camInfo.zoom = tr.getSettings().zoom ?? want; }).catch(() => {});
        }
      } catch {}
      shut.disabled = false;
      if (!reuse) tipOnce();
      if (!allowed) checkAllowed(); // next time: the fast start
      // the camera AI loads after the first picture is on screen, so its download and set-up never hold the picture back
      const go = () => { if (mine === opening && stream === s && d.open) startAI(); };
      if (live.requestVideoFrameCallback) { let done = false; const once = () => { if (!done) { done = true; go(); } }; live.requestVideoFrameCallback(once); setTimeout(once, 600); } else setTimeout(go, 120);
    } catch (e) {
      stage.querySelectorAll('canvas.still').forEach((c) => c.remove()); live.classList.remove('wait');
      if (e && e.name === 'NotAllowedError') { okMem(false); allowed = false; }
      info.textContent = 'No camera';
      q('[data-err1]').textContent = e && e.name === 'NotAllowedError' ? (iOS ? 'The camera is blocked. To allow it: ' + allowSteps + ', then open this again.' : 'Allow the camera and microphone for this site, then open this again.') : 'The camera could not start: ' + ((e && e.message) || e);
    }
  }
  function mode(review) {
    d.dataset.view = review ? 'review' : 'live'; d.classList.remove('recording');
    q('[data-rec]').hidden = review; q('[data-review]').hidden = !review; stage.hidden = review; take.hidden = !review; q('[data-flip]').hidden = review;
    handsBtn.hidden = review || !(ai && ai.ai);
    if (!review) { verdict = null; q('[data-chk]').hidden = true; q('[data-go]').disabled = false; if (take.src) URL.revokeObjectURL(take.src); take.removeAttribute('src'); blob = null; trim = null; keepAll = false; q('[data-trim]').innerHTML = ''; startCam(); }
  }
  async function record() {
    if (micWait) { shut.disabled = true; await micWait; shut.disabled = false; if (!stream || !d.open || rec) return; } // the microphone is a moment behind the camera
    const type = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    const parts = []; discard = false;
    let src = ai ? ai.recordStream(stream) : stream; stopAt = null; recStart = performance.now();
    if (src === stream && look !== 'none' && canLook) src = lookStream(stream); // the filter goes into the video, not only the screen
    lookRow.hidden = true; looksBtn.setAttribute('aria-pressed', 'false'); d.classList.remove('looking');
    rec = new MediaRecorder(src, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 8e6 });
    if (ai && ai.ai) ai.startTimeline(stream);
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => {
      clearInterval(timer); shut.classList.remove('on'); info.classList.remove('rec'); shut.style.removeProperty('--p'); d.classList.remove('recording');
      const t = rec.mimeType; rec = null;
      line = ai && ai.ai ? ai.stopTimeline() : [];
      if (src !== stream) src.getVideoTracks().forEach((x) => x.stop()); // the canvas copy, not the camera
      if (discard || !d.open) return;
      blob = new Blob(parts, { type: t }); took = Math.min(MAX, (Date.now() - t0) / 1000);
      trim = window.CameraAI ? CameraAI.trimRange(line, took, { stopAt }) : null; keepAll = false;
      q('[data-go]').textContent = label();
      stopStream(true); mode(true); info.textContent = 'Your take'; judgeTake();
      take.src = URL.createObjectURL(blob); take.play().catch(() => {});
      showTrim(); loadWho();
    };
    rec.start(500);
    shut.classList.add('on'); info.classList.add('rec'); q('[data-flip]').hidden = true; d.classList.add('recording');
    const t0 = Date.now();
    const mmss = (x) => Math.floor(x / 60) + ':' + String(Math.floor(x % 60)).padStart(2, '0');
    const tick = () => { const s = (Date.now() - t0) / 1000; info.textContent = mmss(Math.min(s, MAX)) + ' / ' + mmss(MAX); shut.style.setProperty('--p', Math.min(1, s / MAX).toFixed(4)); if (s >= MAX && rec && rec.state === 'recording') rec.stop(); };
    tick(); timer = setInterval(tick, 250);
  }
  // the quiet or still start and end are left out, so only the part that matters goes to the paid video model
  const span = () => (trim && !keepAll ? trim : [0, took]);
  function showTrim() {
    const box = q('[data-trim]');
    if (!trim) { box.innerHTML = ''; return; }
    const cut = took - (trim[1] - trim[0]);
    box.innerHTML = keepAll ? `<span>Keeping the whole take, ${took.toFixed(1)} s.</span><button type="button" data-trim-on aria-label="Trim ${cut.toFixed(1)} s" title="Trim ${cut.toFixed(1)} s"><svg class="ic" aria-hidden="true"><use href="#i-scissors"/></svg><span>Trim ${cut.toFixed(1)} s</span></button>`
      : `<span>Trimmed ${cut.toFixed(1)} s of quiet start and end: ${(trim[1] - trim[0]).toFixed(1)} s is sent.</span><button type="button" data-trim-off aria-label="Keep the whole take" title="Keep the whole take"><svg class="ic" aria-hidden="true"><use href="#i-film"/></svg><span>Keep all</span></button>`;
    try { take.currentTime = span()[0]; } catch {}
  }
  q('[data-trim]').onclick = (e) => { if (e.target.closest('[data-trim-off]')) keepAll = true; else if (e.target.closest('[data-trim-on]')) keepAll = false; else return; showTrim(); judgeTake(); };
  take.addEventListener('timeupdate', () => { const [a, b] = span(); if (take.currentTime > b + 0.05 || take.currentTime < a - 0.3) { try { take.currentTime = a; } catch {} } });
  // straight to the bucket with a presigned link when the server has one; the server then cuts it from there
  async function sendDirect() {
    try {
      const r = await fetch('/api/swap/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ size: blob.size, type: blob.type }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 413 || r.status === 507) throw Object.assign(new Error(j.error), { final: true });
      if (!r.ok || !j.direct) return null;
      const put = await fetch(j.url, { method: 'PUT', headers: j.headers, body: blob });
      return put.ok ? j.key : null; // the bucket refused or can't be reached from here: uploaded to the server instead
    } catch (e) { if (e.final) throw e; return null; }
  }
  async function loadWho() {
    const box = q('[data-who]'), err = q('[data-err2]'); err.textContent = '';
    try {
      const j = await (await fetch('/api/influencers')).json();
      infs = (j.influencers || []).filter((p) => p.image);
    } catch { infs = []; }
    if (wantName) { const w = wantName.toLowerCase(), hit = infs.find((p) => p.name && w.includes(String(p.name).toLowerCase())); if (hit) who = hit.id; wantName = ''; } // named when Nova was asked
    if (!infs.some((p) => p.id === who)) who = infs.length ? infs[0].id : null;
    box.innerHTML = infs.map((p) => `<button type="button" data-id="${esc(p.id)}" class="${p.id === who ? 'on' : ''}"><img src="${esc(p.image)}" alt=""><span>${esc(p.name)}</span></button>`).join('');
    if (!infs.length) err.textContent = 'You have no persona with a picture yet. Add one on the Personas page first.';
    q('[data-go]').textContent = label();
  }
  const money = (n) => '$' + n.toFixed(2);
  // the video goes into the chat and Core asks what to swap; nothing is paid until that is answered
  async function make() {
    const err = q('[data-err2]'), go = q('[data-go]'), p = infs.find((x) => x.id === who);
    err.textContent = '';
    if (!p) return void (err.textContent = 'Pick a persona first.');
    if (!q('[data-ok]').checked) return void (err.textContent = 'Tick the box above first.');
    if (verdict && !verdict.ok) return void (err.textContent = 'Record the take again first: ' + verdict.problems[0].fix);
    go.disabled = true; go.textContent = 'Uploading…';
    try {
      const eng = await (await fetch('/api/swap/engines')).json();
      if (!eng.ready) throw new Error('Face swap needs FAL_KEY set on the server first.');
      const [a0, b0] = span(), dur = b0 - a0, cut = a0 > 0 || b0 < took;
      const n = dur <= WHOLE_UP_TO ? 1 : Math.ceil(dur / PART), len = n === 1 ? Math.min(ONE, dur) : Math.min(PART, dur / n), parts = [];
      const trimmed = n === 1 && dur > ONE; // sent as one part: the end beyond Kling's limit is left out
      const key = await sendDirect();
      for (let k = 0; k < n; k++) {
        go.textContent = n > 1 ? (key ? 'Preparing part ' : 'Uploading part ') + (k + 1) + ' of ' + n + '…' : key ? 'Preparing…' : 'Uploading…';
        const qs = [...(key ? ['key=' + encodeURIComponent(key)] : []), ...(n > 1 || cut || trimmed ? ['start=' + (a0 + k * len).toFixed(3), 'len=' + len.toFixed(3)] : []), ...(key && k === n - 1 ? ['last=1'] : [])].join('&');
        const r = await fetch('/api/swap/source' + (qs ? '?' + qs : ''), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: key ? '' : blob });
        const src = await r.json().catch(() => ({})); if (!r.ok) throw new Error(src.error || 'The upload failed.');
        const one = { token: src.token, secs: Math.max(1, Math.ceil(src.duration)) };
        go.textContent = 'Looking at your video…';
        try { // which frame to build the face on, sunglasses, anything in the hand; the swap still works if this fails
          const c = await fetch('/api/swap/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: src.token }) });
          if (c.ok) Object.assign(one, await c.json());
        } catch {}
        if (one.blocked) { verdict = { ok: false, problems: [{ why: one.blocked, fix: 'Record it again.' }] }; throw new Error(one.blocked); } // stopped before paying: the take would not swap, and Send stays locked
        parts.push(one);
      }
      let faceDeep = false; // no full-body picture could be made: the swap still runs, from the main picture
      if (needsBody(p)) faceDeep = !(await makeBody(p, go).catch(() => false));
      const said = String(($('input') || {}).value || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      const ask = { ...parts[0], inf: p.id, name: p.name, voice: q('[data-voice]').value, auto: true, said };
      if (n > 1) { // every part is asked for in exactly the same words, so the person is drawn the same way in each
        const same = (k) => parts.every((x) => (x[k] || '') === (parts[0][k] || '')) ? parts[0][k] || '' : '';
        const one = { holding: same('holding'), hands: parts.some((x) => x.hands), sunglasses: parts.some((x) => x.sunglasses), eyesUnsure: parts.some((x) => x.eyesUnsure) };
        parts.forEach((x) => Object.assign(x, one));
        Object.assign(ask, { parts, secs: parts.reduce((t, x) => t + x.secs, 0), ...one });
      }
      d.close(); blob = null;
      msgs.push({ role: 'user', content: 'Swap me in this video with ' + p.name + (said ? '. ' + said : '') });
      if (said && $('input')) { $('input').value = ''; $('input').dispatchEvent(new Event('input')); }
      const am = { role: 'assistant', content: 'Got your video. I will put ' + p.name + ' in it.' + (ask.sunglasses || ask.eyesUnsure ? '\n\n' + (ask.sunglasses ? 'You have sunglasses on, so ' : 'I could not see your eyes clearly open in this video, so ') + p.name + ' will wear dark sunglasses too. Eyes made up for a video often come out shut. For real eyes, record again with your eyes open and no sunglasses.' : '') + (faceDeep ? '\n\nI could not make a full-body picture of ' + p.name + ', so the body and clothes may stay closer to yours this time.' : ''), swap: { ask } };
      msgs.push(am);
      save(); render(); toBottom();
      start(am, 'person'); // no question and no button: the whole person is swapped with the chosen influencer as soon as the video is sent
    } catch (x) {
      if (!d.open) { d.showModal(); sheetIn(); calm(); }
      err.textContent = x.message;
    } finally { go.disabled = !!(verdict && !verdict.ok); go.textContent = label(); }
  }
  let starting = false;
  async function start(m, part, said) {
    if (starting || !m.swap || !m.swap.ask) return; starting = true;
    const a = m.swap.ask; $('err').textContent = '';
    try {
      const ids = []; a.est = 0;
      for (const x of partsOf(a)) {
        let j = {}, ok = false;
        try {
          const r = await fetch('/api/swap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: x.token, engine: 'kling', note: a.said || '', consent: true, voice: a.voice, part, keyframe: x.keyframe, holding: x.holding, hands: x.hands, sunglasses: !!(x.sunglasses || x.eyesUnsure), influencer_id: a.inf, title: 'Camera: ' + a.name }) });
          j = await r.json().catch(() => ({})); ok = r.ok;
        } catch (e) { j = { error: e.message }; }
        if (!ok) throw new Error((j.error || 'The swap could not start.') + (ids.length ? ' ' + ids.length + ' of ' + partsOf(a).length + ' parts had already started; you will find them in History.' : ''));
        ids.push(j.id); a.est = (a.est || 0) + (Number(j.estimate) || 0);
      }
      m.swap = { token: a.token };
      const cost = a.est || price(a, part);
      msgs.push({ role: 'assistant', content: 'On it. I am putting ' + a.name + ' into your video' + (cost ? ' (about $' + cost.toFixed(2) + ')' : '') + '. It takes a few minutes, and it will appear right here.', swap: ids.length > 1 ? { ids, title: 'Camera: ' + a.name } : { id: ids[0] } });
      if (said) { $('input').value = ''; $('input').dispatchEvent(new Event('input')); }
      save(); render(); toBottom(); follow();
    } catch (x) { m.swap = { error: x.message }; save(); render(); } // said in the chat where the video was; record again to retry
    finally { starting = false; }
  }

  // what a message with a swap shows under its text
  window.swapCard = (s) => s.ask
    ? `<div class="swapv"><video src="/api/swap/source/${esc(s.ask.token)}.mp4" controls playsinline preload="metadata"></video><div class="st" role="status"><i></i>Starting the swap…</div></div>`
    : s.token ? `<div class="swapv"><video src="/api/swap/source/${esc(s.token)}.mp4" controls playsinline preload="metadata"></video></div>`
    : s.url
    ? `<div class="swapv"><video src="${esc(s.url)}" controls playsinline preload="metadata"></video><a class="btn" href="${esc(s.url)}?download=1">Download</a></div>`
    : s.error ? `<div class="swapv"><div class="st">That didn't work: ${esc(s.error)}</div></div>`
    : '<div class="swapv"><div class="st" role="status"><i></i>Making your video…</div></div>';
  // jobs still running are followed until they end, also after a reload
  let following = false;
  async function follow() {
    if (following) return; following = true;
    for (;;) {
      const open = msgs.filter((m) => m.swap && (m.swap.id || m.swap.ids) && !m.swap.url && !m.swap.error);
      if (!open.length) break;
      for (const m of open) {
        try {
          if (m.swap.ids) {
            const all = await Promise.all(m.swap.ids.map(async (id) => { const r = await fetch('/api/jobs/' + id); return r.status === 404 ? { status: 'gone' } : r.json(); }));
            const bad = all.find((x) => ['gone', 'failed', 'cancelled'].includes(x.status));
            if (bad) m.swap.error = bad.status === 'gone' ? 'the server no longer has one of the parts. Check History.' : 'one part failed: ' + String(bad.error || bad.status).slice(0, 200) + '. The finished parts are in History.';
            else if (all.every((x) => x.status === 'completed')) {
              const r = await fetch('/api/swap/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: m.swap.ids, title: m.swap.title }) }), j = await r.json().catch(() => ({}));
              if (r.ok) m.swap.url = j.url; else m.swap.error = String(j.error || 'the parts could not be joined').slice(0, 240);
            } else continue;
            save(); render(); dispatchEvent(new Event('spend-changed')); continue;
          }
          const r = await fetch('/api/jobs/' + m.swap.id), j = await r.json();
          if (r.status === 404) m.swap.error = 'the server no longer has this job. Check History.';
          else if (j.status === 'completed') m.swap.url = j.videoUrl;
          else if (j.status === 'failed' || j.status === 'cancelled') m.swap.error = String(j.error || j.status).slice(0, 240);
          else continue;
          save(); render(); dispatchEvent(new Event('spend-changed'));
        } catch { /* a network blip: asked again on the next round */ }
      }
      await new Promise((ok) => setTimeout(ok, 4000));
    }
    following = false;
  }

  // every start opens the back camera (the flip button still switches for this session of the camera)
  btn.addEventListener('pointerdown', () => { if (!d.open) facing = 'environment'; earlyCam(); setTimeout(warmNow, 900); });
  btn.onclick = () => {
    if (!d.open && !blob) facing = 'environment';
    if (!navigator.mediaDevices || !window.MediaRecorder) return void ($('err').textContent = 'This browser cannot record video here.');
    if (!blob && look !== 'none' && canLook) { look = 'none'; applyLook(false); } // the camera's own picture first; a look is a choice each time
    d.showModal(); sheetIn(); calm(); if (blob) { mode(true); loadWho(); } else mode(false);
  };
  // slide: up on the sheet opens it full screen; down on full screen goes back to the sheet, down on the sheet closes.
  // The sheet follows the finger 1:1 (with some give past full screen), and where it settles goes by how far and how fast it was flung
  let sheetIn = () => {}, sheetOut = () => d.close();
  {
    const grab = q('[data-grab]');
    const H = () => innerHeight || document.documentElement.clientHeight || 800, HALF = () => Math.round(H() * 0.36);
    let state = 'half', y0 = 0, off0 = 0, moving = false, dragged = false, samples = [];
    const setOff = (px) => d.style.setProperty('--off', Math.round(px) + 'px');
    const to = (where) => {
      state = where; d.classList.toggle('half', where === 'half');
      grab.setAttribute('aria-label', where === 'full' ? 'Slide down to make it smaller' : 'Slide up for full screen');
      setOff(where === 'full' ? 0 : HALF());
    };
    // opening: it starts just below the screen and glides up into the sheet
    sheetIn = () => { d.classList.remove('leaving'); d.classList.add('still-start', 'half'); setOff(H()); void d.offsetHeight; d.classList.remove('still-start'); requestAnimationFrame(() => to('half')); };
    // closing (the X, or a slide down on the sheet): it glides off the bottom, then the camera closes
    sheetOut = () => {
      if (!d.open || d.classList.contains('leaving')) return;
      d.classList.add('leaving'); setOff(H());
      let done = false; const fin = () => { if (done) return; done = true; d.close(); };
      d.addEventListener('transitionend', function te(e) { if (e.target === d && e.propertyName === 'transform') { d.removeEventListener('transitionend', te); fin(); } });
      setTimeout(fin, 520); // never stuck open if the end of the glide is missed
    };
    const start = (e) => { if (e.button > 0 || d.classList.contains('leaving') || e.target.closest('button,input,select,[data-trim],.looks,video[data-take]')) return; moving = true; dragged = false; y0 = e.clientY; off0 = state === 'full' ? 0 : HALF(); samples = [[performance.now(), e.clientY]]; };
    const move = (e) => {
      if (!moving) return; const dy = e.clientY - y0;
      if (!dragged && Math.abs(dy) < 6) return;
      if (!dragged) { dragged = true; d.classList.add('dragging'); }
      let off = off0 + dy; if (off < 0) off = off / 3; // past full screen it gives a little, like a phone's sheet
      setOff(off); samples.push([performance.now(), e.clientY]); if (samples.length > 6) samples.shift();
    };
    const end = (e) => {
      if (!moving) return; moving = false; d.classList.remove('dragging');
      if (!dragged) return;
      const [t1, y1] = samples[0], v = (e.clientY - y1) / Math.max(1, performance.now() - t1); // px per ms, the last moments only
      const off = off0 + (e.clientY - y0), half = HALF();
      const aim = off + v * 180; // where a fling would carry it
      if (aim < half / 2) to('full');
      else if (aim > half + (H() - half) * 0.3 && !rec) sheetOut(); // far or fast enough down from the sheet: it closes
      else to('half');
    };
    d.addEventListener('pointerdown', (e) => { if (e.target.closest('[data-grab],.top') || state === 'half') start(e); });
    addEventListener('pointermove', move, { passive: true }); addEventListener('pointerup', end); addEventListener('pointercancel', end);
    grab.addEventListener('click', () => { if (!dragged) to(state === 'half' ? 'full' : 'half'); });
    grab.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); to(state === 'half' ? 'full' : 'half'); } });
    addEventListener('resize', () => { if (d.open && !moving && !d.classList.contains('leaving')) setOff(state === 'full' ? 0 : HALF()); });
    d.addEventListener('close', () => { d.classList.remove('half', 'dragging', 'leaving'); state = 'half'; setOff(0); });
  }
  // Nova opens the camera when asked ("open the camera", "swap my face with Mia"): the influencer named is picked for you.
  // The swap itself still starts only on Send, after the consent box, with its price on the button.
  let wantName = '';
  // The owner's own posted video (a link Nova fetched, or one they attached) goes straight to the review step, as if just recorded:
  // the same parts, price on Send and consent box, which then asks them to confirm the video is theirs and they are in it.
  const OK_TEXT = q('[data-ok]').parentNode.lastChild.textContent;
  const okText = (own) => { const l = q('[data-ok]').parentNode; l.lastChild.textContent = own ? ' This is my own video and I am the person in it, and I have permission from the person I\'m swapping in.' : OK_TEXT; q('[data-ok]').checked = false; };
  window.novaCamera = {
    open(said) { wantName = String(said || ''); okText(false); btn.onclick(); return d.open; },
    async openVideo(file, said) {
      if (!file || !/^video\//.test(file.type || 'video/mp4')) return false;
      const url = URL.createObjectURL(file);
      const secs = await new Promise((ok) => { const v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = () => ok(v.duration || 0); v.onerror = () => ok(0); v.src = url; });
      URL.revokeObjectURL(url);
      if (!secs) return false;
      wantName = String(said || ''); okText(true);
      discard = true; if (rec && rec.state === 'recording') rec.stop(); if (!d.open) { d.showModal(); sheetIn(); calm(); } stopStream(true);
      blob = file; took = Math.min(MAX, secs); trim = null; keepAll = true; line = []; verdict = secs < 3 ? { ok: false, problems: [{ why: 'The video is shorter than 3 seconds.', fix: 'Use a video of at least 3 seconds.' }] } : null; // its face is checked on the server before anything is paid
      mode(true); info.textContent = secs > MAX ? 'Your video (the first ' + MAX + ' s)' : 'Your video';
      take.src = URL.createObjectURL(blob); take.play().catch(() => {});
      q('[data-trim]').innerHTML = ''; { const box = q('[data-chk]'), bad = verdict && !verdict.ok; box.hidden = !bad; box.innerHTML = bad ? '<b>This video won\'t swap:</b>' + verdict.problems.map((p) => `<div>${esc(p.why)}<span>${esc(p.fix)}</span></div>`).join('') : ''; q('[data-go]').disabled = !!bad; }
      q('[data-go]').textContent = label(); loadWho();
      return true;
    },
  };
  d.addEventListener('close', () => { discard = true; if (rec && rec.state === 'recording') rec.stop(); clearInterval(timer); stopStream(true); take.pause(); if (ai) ai.closeAudio(); });
  q('[data-x]').onclick = () => sheetOut();
  q('[data-flip]').onclick = () => { facing = facing === 'user' ? 'environment' : 'user'; startCam(); };
  shut.onclick = () => { if (counting) return cancelCount(); if (rec) rec.stop(); else if (stream) { if (timerOn()) countdown(); else record(); } };
  timerBtn.onclick = () => { const v = !timerOn(); try { localStorage.setItem('vd0-cam-timer', v ? '1' : '0'); } catch {} timerBtn.setAttribute('aria-pressed', String(v)); if (!v) cancelCount(); };
  // Filters: a look for the live picture that is also burned into the recording (canvas filter). Remembered between starts.
  // Real photo grading, the way Lightroom, Snapseed or Photos edit a picture: exposure and white balance in linear light,
  // then shadows, highlights, whites, contrast, faded blacks, saturation and vibrance, a hue shift for greens,
  // split toning (one colour in the shadows, another in the highlights), a vignette and film grain.
  // Nothing is laid over the picture: every pixel is graded. The same grading draws the live picture, the recording and the circles.
  // Each look is the user's recipe (app sliders, -100..100 as -1..1) tuned against their example photos.
  const LOOKS = [
    ['none', 'Original', null],
    ['twilight', 'Twilight', { ev: -1.15, temp: -.8, tint: -.06, con: -.2, sh: .15, hi: .2, fade: .07, sat: .15, vib: .15, green: 45, sc: [.05, .45, .55], sa: .6, hc: [.55, .9, 1], ha: .45, vig: .3 }], // dark, cyan-teal, greens to teal, soft blue haze
    ['vintage', 'Vintage', { ev: .12, temp: .18, tint: .05, con: -.05, sh: .25, hi: -.4, wh: .12, fade: .07, sat: -.05, vib: .15, sc: [.12, .45, .48], sa: .35, hc: [1, .66, .36], ha: .35, vig: .25, grain: .25 }], // warm peach highlights, teal shadows, faded blacks, grain
    ['deepsea', 'Deep Sea', { ev: -.85, temp: -.4, con: .12, sh: .45, hi: -.45, sat: .3, vib: .2, sc: [.08, .3, .55], sa: .4, hc: [.55, .75, 1], ha: .2 }], // denser blue sky, deeper teal water, shadows kept
    ['night', 'Night Light', { ev: -1.6, temp: .4, con: .1, sh: -.55, hi: .75, wh: .15, sat: .65, vib: .2, hc: [1, .5, .25], ha: .4, vig: .4 }], // near-black, lights glow warm and saturated
    ['drama', 'Golden Drama', { ev: -.4, temp: .32, con: .34, sh: .2, hi: -.15, wh: .1, sat: .1, vib: .35, hc: [1, .7, .32], ha: .3, sc: [.15, .3, .2], sa: .15, vig: .55 }], // punchy, gold glow, deep greens, heavy corners
    ['oldmoney', 'Old Money', { ev: -1.45, temp: .7, tint: -.04, con: -.1, sh: -.1, hi: -.45, fade: .02, sat: -.2, sc: [.45, .26, .12], sa: .6, hc: [1, .86, .66], ha: .35, vig: .25, grain: .18 }], // very dark warm brown, muted, cream highlights
    ['nineties', '1990s Film', { ev: -.55, temp: -.15, tint: .32, con: -.17, sh: .19, hi: .11, fade: .1, sat: -.2, vib: -.1, sc: [.35, .4, .55], sa: .2, vig: .3, grain: .12 }], // faded, muted cool-neutral, faint magenta
    ['darksoul', 'Dark Soul', { ev: -1.4, temp: -.15, con: -.05, sh: -.4, hi: -.2, sat: -.88, sc: [.38, .45, .58], sa: .25, vig: .4 }], // dark, near black and white, cool grey
  ];
  const GRADE = 'precision highp float;varying vec2 uv;uniform sampler2D t;uniform float ev,temp,tint,con,sh,hi,wh,fade,sat,vib,green,sa,ha,vig,grain,seed;uniform vec3 sc,hc;'
    + 'const vec3 W=vec3(.2126,.7152,.0722);'
    + 'vec3 hsv(vec3 c){vec4 K=vec4(0.,-1./3.,2./3.,-1.);vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r));float d=q.x-min(q.w,q.y);return vec3(abs(q.z+(q.w-q.y)/(6.*d+1e-6)),d/(q.x+1e-6),q.x);}'
    + 'vec3 rgb(vec3 c){vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.-3.);return c.z*mix(vec3(1.),clamp(p-1.,0.,1.),c.y);}'
    + 'void main(){vec3 c=texture2D(t,uv).rgb;'
    + 'vec3 l=pow(c,vec3(2.2))*exp2(ev);l*=vec3(1.+.14*temp,1.-.1*tint,1.-.14*temp);c=pow(max(l,0.),vec3(1./2.2));'
    + 'float L=dot(c,W);c+=sh*.25*(1.-smoothstep(0.,.55,L))*(.35+c);c+=hi*.22*smoothstep(.45,1.,L);c+=wh*.15*smoothstep(.7,1.,L);c=clamp(c,0.,1.);'
    + 'c=.5+(c-.5)*(1.+con);c=fade+c*(1.-fade);c=clamp(c,0.,1.);'
    + 'L=dot(c,W);float s0=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));c=mix(vec3(L),c,max(0.,1.+sat+vib*(1.-s0)*1.2));c=clamp(c,0.,1.);'
    + 'if(green!=0.){vec3 h=hsv(c);float w=smoothstep(.14,.22,h.x)*(1.-smoothstep(.42,.52,h.x))*smoothstep(.05,.2,h.y);h.x=fract(h.x+green/360.*w);c=rgb(h);}'
    + 'L=dot(c,W);c+=(sc-dot(sc,W))*sa*(1.-smoothstep(0.,.6,L));c+=(hc-dot(hc,W))*ha*smoothstep(.35,1.,L);'
    + 'float k=clamp((length((uv-.5)*2.)/1.41421-.35)/.65,0.,1.);c*=1.-vig*k*k;'
    + 'if(grain>0.){vec3 p3=fract(vec3(gl_FragCoord.xyx+seed*vec3(17.,31.,23.))*.1031);p3+=dot(p3,p3.yzx+33.33);float n=fract((p3.x+p3.y)*p3.z)-.5;c+=n*grain*.16;}' // film grain: fine random noise, no pattern
    + 'gl_FragColor=vec4(clamp(c,0.,1.),1.);}';
  const KEYS = ['ev', 'temp', 'tint', 'con', 'sh', 'hi', 'wh', 'fade', 'sat', 'vib', 'green', 'sa', 'ha', 'vig', 'grain'];
  function grader(canvas) { // draws a picture (video, image or canvas) graded by a look into the canvas; null when WebGL will not start
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false, antialias: false }); if (!gl) return null;
    const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 uv;void main(){uv=(p+1.)*.5;gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, GRADE));
    gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null; gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const ap = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const U = {}; for (const k of [...KEYS, 'seed', 'sc', 'hc']) U[k] = gl.getUniformLocation(pr, k);
    let last = null;
    return (src, p) => {
      if (p !== last) { last = p; for (const k of KEYS) gl.uniform1f(U[k], (p && p[k]) || 0); gl.uniform3fv(U.sc, (p && p.sc) || [.5, .5, .5]); gl.uniform3fv(U.hc, (p && p.hc) || [.5, .5, .5]); }
      gl.uniform1f(U.seed, (performance.now() % 1000) / 7);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src); } catch { return false; }
      gl.viewport(0, 0, canvas.width, canvas.height); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); return true;
    };
  }
  window.__camGrade = { LOOKS, grader }; // read by the tests and the preview sheet only
  const glOk = (() => { try { const c = document.createElement('canvas'); return !!(c.captureStream && c.getContext('webgl')); } catch { return false; } })();
  const canLook = glOk;
  const graded = q('[data-graded]');
  const looksBtn = q('[data-looks]'), lookRow = q('[data-lookrow]'), lookName = q('[data-lookname]');
  let look = (() => { try { const k = localStorage.getItem('vd0-cam-look'); return LOOKS.some((l) => l[0] === k) ? k : 'none'; } catch { return 'none'; } })();
  const lookOf = () => LOOKS.find((l) => l[0] === look) || LOOKS[0];
  // the live picture: while a look is on, every camera frame is graded into a canvas over the camera's own video,
  // and that canvas is what the recording records, so the saved video is exactly what was on screen
  let paintLive = null, liveOn = false, liveLast = 0;
  function liveGrade() {
    const p = lookOf()[2];
    if (!p || !canLook) { liveOn = false; graded.hidden = true; return; }
    graded.classList.toggle('mirror', live.classList.contains('mirror'));
    if (liveOn) return; liveOn = true;
    const frame = () => {
      if (!liveOn) return;
      const W = live.videoWidth, H = live.videoHeight;
      if (W && H && live.readyState >= 2) {
        const k = Math.min(1, 1080 / Math.min(W, H)), w = Math.round(W * k / 2) * 2, h = Math.round(H * k / 2) * 2;
        if (graded.width !== w || graded.height !== h) { graded.width = w; graded.height = h; }
        if (!paintLive) paintLive = grader(graded);
        if (paintLive && paintLive(live, lookOf()[2])) { graded.hidden = false; liveLast = performance.now(); }
      }
    };
    const loop = () => { if (!liveOn || !d.open) { liveOn = false; return; } frame(); live.requestVideoFrameCallback ? live.requestVideoFrameCallback(loop) : requestAnimationFrame(loop); };
    const backup = setInterval(() => { if (!liveOn || !d.open) { liveOn = false; return clearInterval(backup); } if (performance.now() - liveLast > 80) frame(); }, 33); // never a still picture if frame callbacks stall
    loop();
  }
  let nameTimer = 0;
  function applyLook(say) {
    liveGrade();
    lookRow.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.look === look)));
    looksBtn.setAttribute('aria-pressed', String(!lookRow.hidden)); d.classList.toggle('looking', !lookRow.hidden);
    if (say) { lookName.textContent = lookOf()[1]; lookName.hidden = false; clearTimeout(nameTimer); nameTimer = setTimeout(() => { lookName.hidden = true; }, 1400); }
  }
  lookRow.innerHTML = LOOKS.map(([k, n]) => `<button type="button" role="radio" data-look="${k}" aria-label="${n}" title="${n}"><i class="pic"></i></button>`).join('');
  // the circles: a still of what the camera sees right now, graded by each look (taken when the row opens and after a switch of camera, never a moving picture)
  const SAMPLE = (() => { const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 96); g.addColorStop(0, '#7FB6DA'); g.addColorStop(.55, '#F3C9A6'); g.addColorStop(.56, '#5C8A4A'); g.addColorStop(1, '#2E4A2A'); x.fillStyle = g; x.fillRect(0, 0, 96, 96); x.fillStyle = '#E0A07E'; x.beginPath(); x.arc(48, 50, 16, 0, 7); x.fill(); return c; })();
  let swatch = null; const swatchCanvas = document.createElement('canvas'); swatchCanvas.width = swatchCanvas.height = 96;
  function snapLooks() {
    if (lookRow.hidden || !canLook) return;
    let src = SAMPLE;
    if (live.videoWidth && live.readyState >= 2) {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 96; const s = Math.min(live.videoWidth, live.videoHeight);
        const x = c.getContext('2d'); if (live.classList.contains('mirror')) { x.translate(96, 0); x.scale(-1, 1); }
        x.drawImage(live, (live.videoWidth - s) / 2, (live.videoHeight - s) / 2, s, s, 0, 0, 96, 96); src = c;
      } catch {}
    }
    if (!swatch) swatch = grader(swatchCanvas); if (!swatch) return;
    for (const [k, , p] of LOOKS) {
      const b = lookRow.querySelector(`[data-look="${k}"] .pic`); if (!b) continue;
      if (!p) { b.style.backgroundImage = `url(${src.toDataURL('image/jpeg', .8)})`; continue; }
      if (swatch(src, p)) b.style.backgroundImage = `url(${swatchCanvas.toDataURL('image/jpeg', .8)})`;
    }
  }
  lookRow.onclick = (e) => { const b = e.target.closest('[data-look]'); if (!b) return; look = b.dataset.look; try { localStorage.setItem('vd0-cam-look', look); } catch {} applyLook(true); };
  looksBtn.onclick = () => { lookRow.hidden = !lookRow.hidden; applyLook(false); snapLooks(); if (!lookRow.hidden) lookRow.querySelector('[aria-checked="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' }); };
  if (!canLook) { looksBtn.hidden = true; look = 'none'; }
  applyLook(false);
  // the recording: the graded canvas itself, with the camera's sound
  function lookStream(s) {
    liveGrade(); if (graded.hidden || !graded.captureStream) return s;
    return new MediaStream([graded.captureStream(30).getVideoTracks()[0], ...s.getAudioTracks()]);
  }
  gridBtn.onclick = () => { const v = !pref('grid'); pref('grid', v); gridBtn.setAttribute('aria-pressed', String(v)); stage.classList.toggle('nogrid', !v); };
  torchBtn.onclick = async () => { const tr = stream && stream.getVideoTracks()[0]; if (!tr) return; const v = torchBtn.getAttribute('aria-pressed') !== 'true'; try { await tr.applyConstraints({ advanced: [{ torch: v }] }); torchBtn.setAttribute('aria-pressed', String(v)); } catch { torchBtn.hidden = true; } };
  // a video already on the phone goes to the same review step as a recorded take
  q('[data-up]').onclick = () => { if (!rec) q('[data-file]').click(); };
  q('[data-file]').onchange = async (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f && !(await window.novaCamera.openVideo(f))) q('[data-err1]').textContent = 'That video could not be opened. Try an MP4 or MOV.'; };
  // the voice choice: a three-way switch over the same select, with a line on what each means
  const HINTS = { keep: 'Your own voice stays.', auto: 'Your voice is changed to fit them. Free.', real: 'A real voice for them, a few cents more.' };
  const paintSeg = () => { const v = q('[data-voice]').value, bs = [...d.querySelectorAll('[data-seg] button')]; bs.forEach((b, i) => { const on = b.dataset.v === v; b.setAttribute('aria-checked', String(on)); if (on) q('[data-seg]').style.setProperty('--i', i); }); q('[data-vhint]').textContent = HINTS[v] || ''; };
  q('[data-seg]').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; q('[data-voice]').value = b.dataset.v; paintSeg(); q('[data-voice]').dispatchEvent(new Event('change')); };
  paintSeg();
  // Retry: a fresh start of the AI (a failed start is never kept for the next try)
  q('[data-airetry]').onclick = () => {
    q('[data-airetry]').disabled = true; q('[data-aiwhy]').textContent = 'Starting the camera AI again…';
    if (ai) { ai.destroy(); ai = null; } if (window.CameraAI) CameraAI.reset(); aiNote = ''; startAI();
  };
  handsBtn.onclick = () => { const v = !pref('hands'); pref('hands', v); handsBtn.setAttribute('aria-pressed', String(v)); if (ai) ai.setGestures(v); if (!v) cancelCount(); if (!rec && stream) info.textContent = liveText(); };
  q('[data-again]').onclick = () => mode(false);
  // Save to Photos: a web app can't write into the photo library by itself, so the phone's own share sheet opens with the
  // take (on iPhone, "Save Video" puts it in Photos; on Android, Photos or Gallery). Where sharing files isn't offered, it downloads.
  q('[data-save]').onclick = async () => {
    if (!blob) return;
    const ext = /mp4/.test(blob.type) ? 'mp4' : 'webm', name = 'VD0-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.' + ext;
    const file = new File([blob], name, { type: blob.type || 'video/' + ext });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'), url = URL.createObjectURL(file);
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  q('[data-go]').onclick = make;
  q('[data-voice]').onchange = () => { q('[data-go]').textContent = label(); };
  q('[data-who]').onclick = (e) => { const b = e.target.closest('[data-id]'); if (!b) return; who = b.dataset.id; d.querySelectorAll('[data-who] button').forEach((x) => x.classList.toggle('on', x === b)); q('[data-go]').textContent = label(); };
  window.swapFollow = follow; // an earlier chat opened from history may still have a video being made
  render(); follow();
})();
