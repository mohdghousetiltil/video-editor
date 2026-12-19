// Story mode, second mode: "3D guide". A free 3D animation plays in the page, four frames of it become guide pictures, an image model turns each
// into a cinematic still (about $0.07 each), you approve the stills, and a video model makes the film from them. Nothing is bought without the
// confirm card, and the film cannot be made until the stills it needs are approved (the check that stops a wrong horse reaching the video).
(function () {
  const wrap = document.querySelector('.wrap');
  if (!wrap || typeof S === 'undefined') return; // S (studio.js) is a top-level constant, not a window property
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = (n) => S.money(n);

  const css = document.createElement('style');
  css.textContent = `
  body.guide-mode .wrap>*:not(.pagehead):not(#lookBar):not(#g3Panel){display:none !important}
  #g3Panel h2{margin:0 0 4px} #g3Panel h3{margin:18px 0 6px;font-size:15px}
  .g3-prog{margin-top:14px;padding:14px;border-radius:14px;border:1px solid var(--line2,#2a3358);background:rgba(10,14,30,.5)}
  .g3-prog-top{display:flex;justify-content:space-between;align-items:baseline;gap:10px}.g3-prog-top b{font-size:14px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.g3-prog-top span{font-size:12px;color:var(--mute,#8b98ab);font-variant-numeric:tabular-nums}
  .g3-bar{height:6px;border-radius:6px;background:rgba(255,255,255,.1);margin:10px 0 14px;overflow:hidden}.g3-bar i{display:block;height:100%;border-radius:6px;background:var(--acc,#4fd1c5);transition:width .5s ease}
  .g3-steps{display:flex;align-items:center;list-style:none;margin:0;padding:0}.g3-steps li{display:flex;align-items:center;flex:1}.g3-steps li:last-child{flex:none}.g3-steps li:not(:last-child):after{content:"";flex:1;height:2px;margin:0 6px;border-radius:2px;background:rgba(255,255,255,.14)}.g3-steps li[data-s=done]:not(:last-child):after{background:var(--acc,#4fd1c5)}
  .g3-steps li i{width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:600 12px/1 inherit;font-style:normal;border:2px solid rgba(255,255,255,.2);color:var(--mute,#8b98ab);flex:none;transition:background .3s,border-color .3s}
  .g3-steps li[data-s=work] i{border-color:var(--acc,#4fd1c5);color:var(--acc,#4fd1c5);animation:g3ring 1.4s ease-out infinite}.g3-steps li[data-s=done] i{background:var(--acc,#4fd1c5);border-color:var(--acc,#4fd1c5);color:#04101a}
  @keyframes g3ring{0%{box-shadow:0 0 0 0 rgba(79,209,197,.5)}100%{box-shadow:0 0 0 10px rgba(79,209,197,0)}}
  .g3-prog .g3-msg{margin:12px 0 0;font-size:13px;color:var(--mute,#8b98ab)}
  @keyframes g3pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.5)}}
  #g3Stage #g3Final{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000;z-index:5;border-radius:inherit}#g3Stage[data-film] .g3-ctl,#g3Stage[data-film] .g3-big{display:none !important}.g3-filmnote{margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.g3-filmnote b{font-size:15px}.g3-filmnote a,.g3-filmnote button{color:var(--acc,#4fd1c5)}
  .g3-result{margin-top:14px;padding:12px;border-radius:14px;border:1px solid var(--line2,#2a3358);background:rgba(10,14,30,.5)}.g3-result b{display:block;margin-bottom:8px}.g3-result video{margin-top:0}
  .g3-stage{box-shadow:0 18px 40px -18px rgba(0,0,0,.6);border-radius:16px}
  #g3Panel textarea:focus-visible{outline:2px solid var(--acc,#4fd1c5);outline-offset:1px}
  .g3-step{animation:g3in .35s ease-out both}.g3-step:nth-of-type(2){animation-delay:.06s}.g3-step:nth-of-type(3){animation-delay:.12s}@keyframes g3in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
  @media (prefers-reduced-motion:reduce){.g3-step,.g3-steps li i{animation:none}.g3-big,.g3-steps li i,.g3-bar i{transition:none}}
  .g3-stage{position:relative;border-radius:12px;overflow:hidden;background:#0a0d1c;aspect-ratio:16/9}
  .g3-stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
  .g3-bar{display:flex;gap:10px;align-items:center;margin-top:8px}
  .g3-bar input[type=range]{flex:1;min-width:0}
  .g3-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:8px}
  .g3-card{border:1px solid var(--line2,#2a3358);border-radius:12px;padding:10px;background:rgba(10,14,30,.5)}
  .g3-card .pics{display:grid;grid-template-columns:1fr 1fr;gap:6px}
  .g3-card figure{margin:0;position:relative}
  .g3-card figcaption{font-size:11px;opacity:.7;margin-top:2px}
  .g3-card img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;display:block;background:#0a0d1c}
  .g3-card .empty{aspect-ratio:16/9;border-radius:8px;border:1px dashed var(--line2,#2a3358);display:grid;place-items:center;font-size:12px;opacity:.6;text-align:center;padding:4px}
  .g3-card .row{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-top:8px;flex-wrap:wrap}
  .g3-card label.ok{display:flex;gap:6px;align-items:center;font-size:13px}
  .g3-models{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:8px}
  .g3-models label{border:1px solid var(--line2,#2a3358);border-radius:12px;padding:10px;display:block;cursor:pointer}
  .g3-models label:has(input:checked){border-color:var(--acc,#00e5ff);box-shadow:0 0 0 1px var(--acc,#00e5ff) inset}
  .g3-models b{display:block} .g3-models .meta{display:block;margin-top:2px}
  #g3Panel .g3-dice{all:unset !important;box-sizing:border-box !important;position:absolute !important;right:2px !important;top:50% !important;bottom:auto !important;transform:translateY(-50%) !important;width:34px !important;height:34px !important;min-height:0 !important;margin:0 !important;border-radius:0 !important;display:grid !important;place-items:center !important;color:var(--acc,#4fd1c5) !important;cursor:pointer !important;overflow:visible !important}#g3Panel .g3-ideabox.has-text .g3-dice{top:auto !important;bottom:2px !important;transform:none !important}#g3Panel .g3-dice:focus-visible{outline:2px solid #fff;outline-offset:-2px}
  #g3Panel .g3-ideabox textarea{padding-right:34px !important}
  #g3Panel .g3-dice svg{width:22px !important;height:22px !important;display:block}
  .g3-sendrow{display:flex;justify-content:center;margin-top:10px}.g3-sendrow:has(#g3Send[hidden]){display:none}
  .g3-send svg{transition:transform .2s ease}.g3-send:hover svg{transform:translateY(-2px)}.g3-send.go svg{animation:g3nudge .35s ease-out}@keyframes g3nudge{0%{transform:translateY(0)}40%{transform:translateY(-5px)}100%{transform:translateY(0)}}
  #g3Panel .g3-send[data-busy]:disabled{opacity:1}.g3-send .g3-tick{stroke-dasharray:24;stroke-dashoffset:24;animation:g3draw .35s ease-out forwards}@keyframes g3draw{to{stroke-dashoffset:0}}
  @media (prefers-reduced-motion:reduce){.g3-send svg,.g3-regen svg{animation:none !important;transition:none !important}}
  .g3-scenebox{margin-top:12px}.g3-scenebox[hidden]{display:none}
  #g3Panel .g3-lab2{margin:0 0 8px;font-size:15px;font-weight:700;color:var(--text,#e9eef5)}#g3Panel .g3-lab2 span{font-weight:400;color:var(--mute,#8b98ab);font-size:12px;margin-left:8px}
  .g3-scenewrap{position:relative}.g3-scenebox textarea{min-height:96px !important;max-height:340px;line-height:1.5;overflow-y:auto;border-color:rgba(79,209,197,.45) !important;resize:none !important;padding-bottom:48px !important}
  #g3Panel .g3-regen{all:unset !important;box-sizing:border-box !important;position:absolute !important;right:36px !important;bottom:2px !important;width:34px !important;height:34px !important;display:grid !important;place-items:center !important;color:var(--acc,#4fd1c5) !important;cursor:pointer !important}#g3Panel .g3-regen[hidden]{display:none !important}#g3Panel .g3-regen svg{width:20px;height:20px;transition:transform .35s ease}#g3Panel .g3-regen:hover svg{transform:rotate(-90deg)}#g3Panel .g3-regen[data-busy] svg{animation:g3spin .9s linear infinite}#g3Panel .g3-regen:disabled{opacity:1;cursor:default}#g3Panel .g3-regen:focus-visible{outline:2px solid #fff;outline-offset:-2px}@keyframes g3spin{to{transform:rotate(360deg)}}
  #g3Panel .g3-ideabox.has-text textarea{padding-right:0 !important;padding-bottom:30px !important}
  #g3Panel .g3-link{all:unset !important;cursor:pointer;color:var(--acc,#4fd1c5) !important;font-size:14px !important;font-weight:600;min-height:44px;display:flex !important;align-items:center;padding:0 6px !important}#g3Panel .g3-link:hover{text-decoration:underline}#g3Panel .g3-link:focus-visible{outline:2px solid #fff;outline-offset:2px;border-radius:4px}#g3Panel .g3-link:disabled{opacity:.4;cursor:default}
  /* one-line bar at rest, grows as you type; the box button shows only while there is an idea to turn into a scene */
  .g3-ideabox{position:relative;display:flex;align-items:flex-end;gap:8px;background:#0a0f16;border:1px solid var(--line2,#1f2a38);border-radius:14px;padding:6px 16px;transition:border-color .2s,box-shadow .2s}.g3-ideabox:focus-within{border-color:var(--acc,#4fd1c5);box-shadow:0 0 0 3px rgba(79,209,197,.15)}
  #g3Panel .g3-ideabox textarea{flex:1;min-width:0;min-height:36px !important;max-height:160px;height:36px;border:0 !important;background:transparent !important;padding:8px 0 !important;margin:0;resize:none !important;outline:none !important;box-shadow:none !important;overflow-y:auto;line-height:1.4;font-size:16px}
  .g3-ideabox .g3-send[hidden]{display:none}
  #g3Panel .g3-send{flex:none;width:48px;height:44px;min-height:0;padding:0;border-radius:10px;border:0;background:var(--acc,#4fd1c5);color:#04101a;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:filter .2s,transform .2s,opacity .2s}#g3Panel .g3-send:hover{filter:brightness(1.1)}#g3Panel .g3-send:active{transform:scale(.93)}#g3Panel .g3-send:disabled{opacity:.45;cursor:default}#g3Panel .g3-send:focus-visible{outline:2px solid #fff;outline-offset:2px}
  #g3Panel textarea{width:100%;min-height:92px;box-sizing:border-box;font-size:15px;line-height:1.45;resize:vertical}
  .g3-h{margin:0 0 12px}
  .g3-step{margin:0 0 20px}
  .g3-lab{display:flex;align-items:center;gap:8px;margin:0 0 10px;font-weight:700;font-size:14px;text-transform:none;letter-spacing:0}
  .g3-lab i{font-style:normal;display:grid;place-items:center;flex:none;width:22px;height:22px;border-radius:50%;background:var(--acc,#4fd1c5);color:#04101a;font-size:12px}
  .g3-lab .meta{font-weight:400;font-size:12px}
  .g3-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.g3-chips button{all:unset;cursor:pointer;padding:6px 11px;border-radius:999px;border:1px solid var(--line2,#2a3358);font-size:12.5px;opacity:.85}.g3-chips button:hover{opacity:1;border-color:var(--acc,#4fd1c5)}.g3-chips button:focus-visible{outline:2px solid var(--acc,#4fd1c5)}
  .g3-big{all:unset;cursor:pointer;position:absolute;left:50%;top:50%;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;display:grid;place-items:center;background:rgba(8,12,24,.6);color:#fff;backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.3);transition:opacity .2s,transform .2s}.g3-big:hover{transform:scale(1.06)}.g3-big:focus-visible{outline:2px solid #fff}
  .g3-ctl{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;gap:10px;padding:22px 12px 10px;background:linear-gradient(transparent,rgba(5,8,18,.78));z-index:2}.g3-ctl button{all:unset;cursor:pointer;display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:50%;color:#fff;background:rgba(255,255,255,.16)}.g3-ctl button:hover{background:rgba(255,255,255,.28)}.g3-ctl button:focus-visible{outline:2px solid #fff}.g3-ctl input[type=range]{flex:1;min-width:0}.g3-ctl span{font-size:12px;color:#fff;opacity:.9;min-width:34px;text-align:right}
  .g3-big{opacity:0;pointer-events:none;width:58px;height:58px;margin:-29px 0 0 -29px}.g3-stage[data-idle] .g3-big{opacity:1;pointer-events:auto}
  .g3-stage canvas{cursor:pointer}
  .g3-ctl input[type=range]{-webkit-appearance:none;appearance:none;height:4px;border-radius:4px;background:linear-gradient(to right,var(--acc,#4fd1c5) var(--p,0%),rgba(255,255,255,.28) var(--p,0%));outline:none;cursor:pointer}.g3-ctl input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 0 0 4px rgba(79,209,197,.35)}.g3-ctl input[type=range]::-moz-range-thumb{width:14px;height:14px;border:0;border-radius:50%;background:#fff}
  .g3-ctl span{min-width:72px}
  #g3Panel .g3-go .btn:disabled{opacity:1 !important;background:#142231 !important;color:var(--acc,#4fd1c5) !important;border:1px solid rgba(79,209,197,.35) !important;box-shadow:none !important;cursor:default}
  .g3-go{margin:4px 0 0}.g3-go[hidden]{display:none !important}.g3-go2{margin-top:12px}.g3-go .btn{width:100%;padding:15px 18px;font-size:16px}
  .g3-cameo{display:flex;gap:12px;overflow-x:auto;padding:4px 2px 6px;margin:0;scrollbar-width:none}.g3-cameo::-webkit-scrollbar{display:none}.g3-cameo button{all:unset;cursor:pointer;flex:none;width:64px;text-align:center;font-size:12px;opacity:.75}.g3-cameo img,.g3-cameo .none{display:block;width:56px;height:56px;margin:0 auto 4px;border-radius:50%;object-fit:cover;border:2px solid transparent;background:#0a0d1c;display:grid;place-items:center;box-sizing:border-box;outline:1px solid var(--line2,#2a3358)}.g3-cameo button[aria-checked=true]{opacity:1;font-weight:700}.g3-cameo button[aria-checked=true] img,.g3-cameo button[aria-checked=true] .none{border-color:var(--acc,#4fd1c5);box-shadow:0 0 0 3px rgba(79,209,197,.3)}.g3-cameo button:focus-visible{outline:2px solid var(--acc,#4fd1c5);outline-offset:2px}
  .g3-out video{width:100%;border-radius:12px;margin-top:10px;background:#000}
  .g3-note{margin:8px 0 0}
  #g3Panel #g3Strip{display:none !important}
  #g3Stage #g3Box{position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;z-index:0}#g3Stage:not([data-world]) #g3Box{display:none}#g3Stage[data-world] #g3Canvas{display:none}#g3Stage #g3Tap{display:none;position:absolute;inset:0;z-index:1}#g3Stage[data-world] #g3Tap{display:block}#g3Stage[data-world] #g3Tap[hidden]{display:block}
  .g3-rendrow{margin-top:12px}#g3Panel .g3-rendrow .btn{width:100% !important;min-height:48px;display:flex !important;align-items:center;justify-content:center;gap:8px;background:rgba(79,209,197,.12) !important;color:var(--acc,#4fd1c5) !important;border:1px solid rgba(79,209,197,.45) !important;box-shadow:none !important;font-weight:700}#g3Panel .g3-rendrow .btn:hover{background:rgba(79,209,197,.2) !important}
  .g3-review{margin-top:18px}.g3-review[hidden]{display:none}
  .g3-car{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding:2px 0;scroll-behavior:smooth}.g3-car::-webkit-scrollbar{display:none}
  .g3-slide{flex:0 0 88%;scroll-snap-align:center;margin:0}.g3-slide img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:12px;background:#0a0d1c;border:1px solid var(--line2,#1f2a38)}.g3-slide figcaption{margin-top:6px;font-size:13px;color:#9fb0c4}
  .g3-dots{display:flex;justify-content:center;gap:6px;margin:10px 0 4px}.g3-dots i{width:7px;height:7px;border-radius:50%;background:#2a3646;transition:background .2s,width .2s}.g3-dots i.on{background:var(--acc,#4fd1c5);width:18px;border-radius:4px}
  .g3-redo{text-align:center;margin-top:6px}#g3Panel .g3-redo .g3-link{min-height:44px;padding:0 12px}
  @media (prefers-reduced-motion:reduce){.g3-car{scroll-behavior:auto}}
  .g3-strip{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}.g3-strip:empty{display:none}.g3-strip figure{margin:0}.g3-strip img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;display:block}.g3-strip figcaption{font-size:11px;opacity:.7;margin-top:2px}
  /* the player bar: a glass pill over the picture; the app's own range styling is reset so the accent progress shows */
  .g3-ctl{left:10px !important;right:10px !important;bottom:10px !important;padding:4px 14px 4px 4px !important;gap:10px !important;border-radius:999px;background:rgba(8,12,24,.62) !important;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.16)}
  .g3-ctl button{width:40px !important;height:40px !important;background:var(--acc,#4fd1c5) !important;color:#04101a !important}.g3-ctl button:hover{filter:brightness(1.1)}
  .g3-ctl input[type=range]{-webkit-appearance:none !important;appearance:none !important;flex:1;min-width:0;height:6px !important;min-height:0 !important;padding:0 !important;margin:0 !important;border:0 !important;border-radius:6px !important;box-shadow:none !important;background:linear-gradient(to right,var(--acc,#4fd1c5) var(--p,0%),rgba(255,255,255,.25) var(--p,0%)) !important;outline:none;cursor:pointer}
  .g3-ctl input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:16px;height:16px;border-radius:50%;background:#fff;border:0;box-shadow:0 1px 6px rgba(0,0,0,.5)}.g3-ctl input[type=range]::-moz-range-thumb{width:16px;height:16px;border:0;border-radius:50%;background:#fff}
  .g3-ctl input[type=range]:focus-visible{outline:2px solid #fff;outline-offset:4px}
  .g3-ctl span{font-variant-numeric:tabular-nums;font-size:12px !important;min-width:68px !important}
  .g3-big{width:52px !important;height:52px !important;margin:-26px 0 0 -26px !important}
  .g3-thumbs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:8px}.g3-thumbs:empty{display:none}
  .g3-thumbs button{all:unset;cursor:pointer;display:block;min-width:0;border-radius:10px;overflow:hidden;border:2px solid transparent;opacity:.7;transition:opacity .2s,border-color .2s;position:relative}.g3-thumbs button:hover{opacity:1}.g3-thumbs button[aria-current=true]{opacity:1;border-color:var(--acc,#4fd1c5)}.g3-thumbs button:focus-visible{outline:2px solid var(--acc,#4fd1c5);outline-offset:2px}
  .g3-thumbs img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;background:#0a0d1c}.g3-thumbs span{display:block;padding:3px 5px;font-size:10.5px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:rgba(8,12,24,.8);color:#fff}
  /* story-style player: label and play in the top corners, four shot segments along the bottom */
  .g3-top{position:absolute;left:10px;right:10px;top:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;z-index:2;pointer-events:none}
  .g3-shotname{pointer-events:none;font-size:12px;font-weight:600;color:#fff;background:rgba(8,12,24,.6);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border-radius:999px;padding:6px 12px;min-height:0 !important;min-width:0 !important;max-width:70%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .g3-top button{pointer-events:auto;width:44px !important;height:44px !important;border-radius:50%;background:rgba(8,12,24,.6) !important;color:#fff !important;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,.2);margin:-6px -6px 0 0}.g3-top button:hover{background:rgba(8,12,24,.8) !important}
  #g3Stage .g3-ctl{left:10px !important;right:10px !important;bottom:6px !important;padding:0 !important;gap:5px !important;background:none !important;border:0 !important;border-radius:0 !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important}
  #g3Stage #g3Segs button{all:unset !important;flex:1 !important;height:30px !important;width:auto !important;min-width:0 !important;display:flex !important;align-items:center !important;cursor:pointer;position:relative !important;background:none !important;border:0 !important;filter:none !important}
  #g3Stage #g3Segs button i{display:block;height:4px;border-radius:2px;width:0;background:#fff;position:relative;z-index:1;transition:none}
  #g3Segs button:before{content:"";position:absolute;left:0;right:0;height:4px;border-radius:2px;background:rgba(255,255,255,.38)}
  #g3Segs button[aria-current=true]:before{background:rgba(255,255,255,.55)}#g3Segs button:focus-visible{outline:2px solid #fff;outline-offset:-2px;border-radius:4px}
  .g3-big,.g3-top{display:none !important}
  /* the mode row: the chosen card sits on the left with a sliver of the card before it showing, and every card (the last ones too) can be scrolled to there, from either side */
  #lookBar .xp-looks{scroll-padding-left:var(--peek) !important;scroll-behavior:smooth;scroll-snap-type:x proximity}
  #lookBar .xp-looks::after{content:"";grid-column:span 2;pointer-events:none}#g3Canvas{cursor:pointer}
  @media (max-width:600px){.g3-grid,.g3-models{grid-template-columns:1fr}}`;
  document.head.appendChild(css);

  const panel = document.createElement('section');
  panel.id = 'g3Panel'; panel.className = 'panel'; panel.hidden = true;
  wrap.prepend(panel);

  let cfg = null, scene3d = null, loading = null;
  const guide = {}, stills = {}, busy = {}; // guide[id] = data URL of the 3D frame; stills[id] = { image, approved }
  let model = 'muse', seconds = 5, film = null, playing = false, t0 = 0, curFrame = 0, raf = 0;

  const api = async (path, body) => {
    const r = await fetch('/api/guide3d' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ')');
    return j;
  };

  // the "3D guide" card sits in the mode row (Story mode / 2.5D clips / ...), right after AI film; the row is rebuilt on redraws, so it is put back when missing
  const ART = '<defs><linearGradient id="g-g3d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2c38b"/><stop offset=".6" stop-color="#c9855a"/><stop offset="1" stop-color="#5a3a2c"/></linearGradient></defs><rect width="160" height="90" fill="url(#g-g3d)"/><circle cx="120" cy="24" r="10" fill="#fff1c9" opacity=".95"/><path d="M0 62C30 40 60 56 92 44S140 52 160 58V90H0Z" fill="#a8643f"/><path d="M0 76C40 60 80 78 124 64S150 70 160 70V90H0Z" fill="#6b3f2b"/><g transform="translate(58 50)" fill="#1a0f0b"><path d="M0 12 8 4 24 4 30 0 34 6 30 8 28 14 26 22 24 14 14 14 12 22 10 14 4 22Z"/><circle cx="16" cy="-3" r="3"/></g><path d="M14 20h18M14 27h26" stroke="#fff" stroke-opacity=".6" stroke-width="1.6" stroke-linecap="round"/><path d="M120 56l4-4 4 4-4 4z" fill="#00e5ff" opacity=".9"/>';
  let was = null;
  const onGuide = () => document.body.classList.contains('guide-mode');
  function ensureTile() {
    const strip = document.querySelector('#lookBar .xp-looks'); if (!strip) return;
    let tile = strip.querySelector('[data-look="guide3d"]');
    if (!tile) {
      tile = document.createElement('button'); tile.type = 'button'; tile.setAttribute('role', 'radio'); tile.dataset.look = 'guide3d';
      tile.innerHTML = '<svg class="xp-thumb" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + ART + '</svg><i class="xp-tick"><svg class="ic" aria-hidden="true"><use href="#i-circle-check"></use></svg></i><b>3D guide</b><small>3D animation first</small>';
      const film = strip.querySelector('[data-look="film"]');
      if (film) film.after(tile); else strip.prepend(tile);
    }
    tile.setAttribute('aria-checked', String(onGuide()));
    if (onGuide()) { // the guide is the chosen card: remember the one that was chosen so leaving puts it back
      strip.querySelectorAll('[data-look]:not([data-look="guide3d"])').forEach((x) => { if (x.getAttribute('aria-checked') === 'true') { was = x.dataset.look; x.setAttribute('aria-checked', 'false'); } });
    } else if (was) { const x = strip.querySelector('[data-look="' + was + '"]'); if (x) x.setAttribute('aria-checked', 'true'); was = null; }
    const bar = document.getElementById('lookBar'); if (bar && panel.previousElementSibling !== bar) bar.after(panel);
  }
  // like the other cards: the row glides so the chosen card is the first one in view
  function glide(key, tries = 0) {
    const strip = document.querySelector('#lookBar .xp-looks'), on = strip && strip.querySelector('[data-look="' + key + '"]'); if (!on) return;
    if (!strip.clientWidth && tries < 20) return void setTimeout(() => glide(key, tries + 1), 50); // not laid out yet
    const peek = parseFloat(getComputedStyle(strip).getPropertyValue('--peek')) || 0;
    const to = Math.min(strip.scrollWidth - strip.clientWidth, Math.max(0, on.offsetLeft - strip.firstElementChild.offsetLeft - peek)), from = strip.scrollLeft;
    cancelAnimationFrame(strip.__g3raf);
    if (Math.abs(to - from) < 2 || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) { strip.scrollLeft = to; return; }
    const snap = strip.style.scrollSnapType, beh = strip.style.scrollBehavior; strip.style.scrollSnapType = 'none'; strip.style.scrollBehavior = 'auto';
    const t0 = performance.now(), D = 450, ease = (u) => (u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
    const step = (now) => { const u = Math.min(1, (now - t0) / D); strip.scrollLeft = from + (to - from) * ease(u); if (u < 1) strip.__g3raf = requestAnimationFrame(step); else { strip.scrollLeft = to; strip.style.scrollSnapType = snap; strip.style.scrollBehavior = beh; } };
    strip.__g3raf = requestAnimationFrame(step);
  }
  // however the row got scrolled (a page change, a stale position), the chosen card ends up on the left unless you are scrolling it yourself
  let touched = false;
  function alignChosen(force) {
    const strip = document.querySelector('#lookBar .xp-looks'); if (!strip || (touched && !force) || !strip.clientWidth) return;
    const on = strip.querySelector('[aria-checked=true]'); if (!on) return;
    const to = Math.min(strip.scrollWidth - strip.clientWidth, Math.max(0, on.offsetLeft - strip.firstElementChild.offsetLeft - (parseFloat(getComputedStyle(strip).getPropertyValue('--peek')) || 0)));
    if (Math.abs(strip.scrollLeft - to) > 2) glide(on.dataset.look);
  }
  const alignSoon = (force) => [150, 700, 1600].forEach((ms) => setTimeout(() => alignChosen(force), ms));
  [600, 1500, 3000].forEach((ms) => setTimeout(() => alignChosen(), ms));
  // a tapped card, or this page shown again inside the shell (its size goes from nothing to full): put the chosen card back on the left
  document.addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('#lookBar .xp-looks')) touched = true; }, true);
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#lookBar .xp-looks button')) { touched = false; alignSoon(true); } }, true);
  window.addEventListener('resize', () => alignSoon(false));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) alignSoon(false); });
  function setMode(guideOn) {
    document.body.classList.toggle('guide-mode', guideOn);
    panel.hidden = !guideOn;
    ensureTile();
    if (guideOn) glide('guide3d');
    if (guideOn) start(); else stop();
    try { sessionStorage.setItem('storyMode', guideOn ? 'guide' : 'story'); } catch (e) {}
  }
  // clicks on the row: the guide card opens the guide; any other card leaves it (AI film = back to the Story form, the rest go to their own page as before)
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('#lookBar [data-look]'); if (!b) return;
    if (b.dataset.look === 'guide3d') { e.preventDefault(); e.stopPropagation(); if (!onGuide()) setMode(true); return; }
    if (onGuide()) {
      const base = was; // the card that was chosen before the guide: film on the Story page, another look on the 2.5D page
      setMode(false);
      if (b.dataset.look === 'film' && (!base || base === 'film')) { // already the Story page: no navigation, just show the card
        e.stopPropagation();
        const strip = document.querySelector('#lookBar .xp-looks'); if (strip) { strip.querySelectorAll('[data-look]').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.look === 'film'))); }
        setTimeout(() => glide('film'), 30);
      }
    }
  }, true);
  let tileTimer = 0;
  new MutationObserver(() => { clearTimeout(tileTimer); tileTimer = setTimeout(ensureTile, 60); }).observe(wrap, { childList: true, subtree: true });
  ensureTile();

  async function start() {
    if (!cfg) {
      panel.innerHTML = '<p class="meta">Loading…</p>';
      try { cfg = await api(''); } catch (e) {
        panel.innerHTML = '<p class="err" style="display:block">' + esc(e.message) + '</p><p class="meta">If the server was just updated, restart it, then try again.</p><button class="btn" type="button" id="g3Retry">Try again</button>';
        $('#g3Retry').onclick = start; return;
      }
      cfg.models = cfg.models.filter((m) => m.id === 'muse'); seconds = cfg.defaultSeconds || 10;
      draw();
    }
    await loadScene();
  }

  const PLAY = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>', PAUSE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>';
  function draw() {
    const sc = cfg.scenes.find((x) => !x.generic && x.id === 'dunes') || cfg.scenes[0];
    panel.innerHTML = `
      <section class="g3-step"><div class="g3-lab"><i>1</i>Your idea <span class="meta">optional</span></div>
        <div class="g3-ideabox"><textarea id="g3Idea" rows="1" maxlength="300" placeholder="Describe the scene, e.g. a stormy dusk…" title="Say '5 sec' for a shorter film. Default is 10 sec." aria-label="Your idea"></textarea><button type="button" id="g3Dice" class="g3-dice" aria-label="Give me a random idea" title="Give me a random idea">${window.dice ? window.dice.markup() : '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8.5" cy="8.5" r="1.4" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/></svg>'}</button></div>
        <div class="g3-rendrow"><button type="button" class="btn" id="g3Draw"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>Render the 3D</button></div>
        <div class="g3-scenebox" id="g3SceneBox" hidden><div class="actions g3-go g3-go2"><button class="btn primary" type="button" id="g3Render">Render the film</button></div></div></section>
      <div class="g3-auto" id="g3AutoLog" aria-live="polite"></div>
      <div class="err" id="g3Err" style="display:none"></div>
      <div class="g3-out" id="g3Out" aria-live="polite"></div>
      <div class="g3-strip" id="g3Strip"></div>
      <section class="g3-step"><div class="g3-lab"><i>2</i>The 3D render <span class="meta">the camera and the gallop</span></div>
        <div class="g3-stage" id="g3Stage"><canvas id="g3Canvas" width="1280" height="720" aria-label="3D guide animation: ${esc(sc.name)}"></canvas><div id="g3Tap" hidden></div><button type="button" class="g3-big" id="g3Big" aria-label="Play the 3D render"><svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg></button>
          <div class="g3-top"><span class="g3-shotname" id="g3Time">Low side tracking</span><button type="button" id="g3Play" aria-label="Play">${PLAY}</button></div>
          <div class="g3-ctl" id="g3Segs" role="group" aria-label="Camera shots"></div></div>
        <p class="meta g3-note" id="g3Fail" hidden></p></section>
      <section class="g3-step" id="g3CameoBox" hidden><div class="g3-lab"><i>3</i>Cameo <span class="meta">your influencer is the rider</span></div><div class="g3-cameo" id="g3Cameo" role="radiogroup" aria-label="Cameo"></div></section>
      <div class="actions g3-go"><button class="btn primary" type="button" id="g3Auto">Make the film</button></div>
      <section class="g3-step g3-review" id="g3Review" hidden><div class="g3-lab"><i>4</i>Pictures for your film <span class="meta">swipe to look, then accept</span></div><div class="g3-car" id="g3Car" role="region" aria-label="Pictures for the film" tabindex="0"></div><div class="g3-dots" id="g3CarDots" aria-hidden="true"></div><div class="actions g3-go"><button class="btn primary" type="button" id="g3Accept">Accept and make the film</button></div><div class="g3-redo"><button type="button" class="g3-link" id="g3Redo">Make new pictures</button></div></section>
`;
    $('#g3Big').onclick = () => (playing ? pause() : play());
    $('#g3Canvas').onclick = () => (playing ? pause() : play());
    $('#g3Tap').onclick = () => (playing ? pause() : play());
    $('#g3Play').onclick = () => (playing ? pause() : play());
    $('#g3Dice').onclick = roll;
    $('#g3Auto').onclick = go;
    $('#g3Draw').onclick = drawNow;
    $('#g3Accept').onclick = acceptFilm; $('#g3Redo').onclick = () => autoAll();
    $('#g3Car').addEventListener('scroll', () => { const c = $('#g3Car'), n = c.children.length; if (!n) return; const i = Math.round(c.scrollLeft / (c.scrollWidth / n)); document.querySelectorAll('#g3CarDots i').forEach((d, j) => d.classList.toggle('on', j === i)); }, { passive: true });
    $('#g3Render').onclick = go;
    $('#g3Idea').addEventListener('input', () => { if (written && !idea()) { written = false; seed = ''; } if (reviewReady && !busy.auto && !busy.film) hideReview(); ideaUi(); clearTimeout(moodTimer); moodTimer = setTimeout(() => applyMood(), 350); }); ideaUi();
    $('#g3Idea').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !busy.scene && !busy.auto) { e.preventDefault(); go(); } });
    loadCameos();
    grid(); refresh();
  }

  async function loadScene() {
    if (scene3d || loading) return loading;
    const fail = (msg) => { const f = $('#g3Fail'); if (f) { f.hidden = false; f.textContent = msg; } };
    loading = (async () => {
      try {
        const mod = await import('/guide3d/dunes.js');
        const canvas = $('#g3Canvas');
        scene3d = dunes3d = mod.createDunesScene(canvas, 1280, 720);
        for (const sh of mod.SHOTS) { scene3d.renderFrame(sh.frame); guide[sh.id] = canvas.toDataURL('image/jpeg', 0.95); sh.url = guide[sh.id]; }
        window.__g3Shots = window.__g3DunesShots = mod.SHOTS;
        grid(); show(10); refresh(); applyMood(true);
      } catch (e) { fail('The 3D guide needs WebGL, and this browser could not start it (' + e.message + ').'); }
      loading = null;
    })();
    return loading;
  }

  const dunesCfg = () => cfg.scenes.find((x) => x.id === 'dunes') || cfg.scenes[0];
  const shots = () => (window.__g3Shots || []).map((s) => (kind === 'world' ? s : { ...s, label: (dunesCfg().shots.find((x) => x.id === s.id) || {}).label || s.label }));
  const clock = (sec) => Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0');
  const shotAt = (f) => (f < 40 ? 0 : f < 100 ? 1 : f < 180 ? 2 : 3);
  // four story-style segments, one per camera shot: tap one to jump there, the fill shows where you are
  function segs() {
    const box = $('#g3Segs'); if (!box) return; const list = shots(); if (!list.length) return;
    if (box.children.length !== list.length) {
      box.innerHTML = list.map((x) => '<button type="button" data-f="' + x.frame + '" aria-label="' + esc(x.label) + '"><i></i></button>').join('');
      box.onclick = (e) => { const b = e.target.closest('button'); if (b) { pause(); show(+b.dataset.f); } };
    }
    const n = scene3d ? scene3d.FRAMES : 240;
    [...box.children].forEach((b, i) => {
      const a = list[i].frame, z = i + 1 < list.length ? list[i + 1].frame : n;
      b.firstChild.style.width = (Math.max(0, Math.min(1, (curFrame - a) / (z - a))) * 100) + '%';
      b.setAttribute('aria-current', String(curFrame >= a && curFrame < z));
    });
    const cur = list.filter((x) => curFrame >= x.frame).pop() || list[0];
    const nm = $('#g3Time'); if (nm) nm.textContent = cur.label;
  }
  function show(i) {
    if (!scene3d) return; curFrame = Math.max(0, Math.min(scene3d.FRAMES - 1, i)); scene3d.renderFrame(curFrame);
    segs();
    const st = $('#g3Stage'); if (st) { if (!playing && (curFrame < 12 || curFrame >= scene3d.FRAMES - 2)) st.setAttribute('data-idle', ''); else st.removeAttribute('data-idle'); }
  }
  // the 3D valley takes the mood of the story (night, storm, sunrise, ...), and the guide pictures sent to the film model follow it
  let mood = 'dusk', looping = false, moodTimer = 0;
  const moodOf = (t) => { t = (t || '').toLowerCase(); if (/sand\s?storm|dust\s?storm|haze/.test(t)) return 'sandstorm'; if (/night|moon|midnight|stars?\b/.test(t)) return 'night'; if (/storm|thunder|lightning|dark cloud/.test(t)) return 'storm'; if (/rain|drizzle|overcast|grey|gray|mist|fog/.test(t)) return 'rain'; if (/sunrise|dawn|morning|first light/.test(t)) return 'sunrise'; if (/noon|midday|bright|sunny|afternoon|heat/.test(t)) return 'noon'; return 'dusk'; };
  function applyMood(force) {
    if (kind === 'world') return;
    const next = moodOf(idea()); if (!scene3d || (!force && next === mood)) return; mood = next;
    const canvas = $('#g3Canvas'), keep = curFrame; scene3d.setMood(mood);
    for (const sh of (window.__g3Shots || [])) { scene3d.renderFrame(sh.frame); guide[sh.id] = canvas.toDataURL('image/jpeg', 0.95); sh.url = guide[sh.id]; }
    show(keep);
  }
  // ---- a 3D world for any idea: an AI writes the Three.js code, it runs ONLY in a locked sandbox frame (no cookies, no storage, no network) ----
  let dunes3d = null, world = null, kind = 'dunes';
  const DUNES_WORDS = /\b(horses?|riders?|gallop\w*|desert|dunes?|sands?|camels?|stallion|mare|pony|steed|canter)\b/i;
  const needsWorld = () => !!idea() && !DUNES_WORDS.test(idea());
  const waiters = {};
  window.addEventListener('message', (e) => { const f = $('#g3Box'); if (!f || e.source !== f.contentWindow) return; const m = e.data || {}; const keys = m.type === 'error' ? ['ready', 'captured'] : [m.type]; keys.forEach((key) => (waiters[key] || []).splice(0).forEach((fn) => fn(m))); if (m.type === 'tick' && kind === 'world' && m.ended) { /* the loop in this page drives playback */ } });
  const waitFor = (type, ms = 20000) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('The 3D scene took too long to start.')), ms); (waiters[type] = waiters[type] || []).push((m) => { clearTimeout(t); if (m.type === 'error') rej(new Error('The 3D scene could not run: ' + m.message)); else res(m); }); });
  function boxFrame() {
    const st = $('#g3Stage'); let f = $('#g3Box');
    if (!f) { f = document.createElement('iframe'); f.id = 'g3Box'; f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('title', '3D scene made for your idea'); f.src = '/guide3d/box.html'; st.insertBefore(f, st.firstChild); }
    return f;
  }
  async function useWorld(w) {
    const st = $('#g3Stage'), f = boxFrame(); pause();
    await new Promise((res) => { if (f.__loaded) return res(); f.addEventListener('load', () => { f.__loaded = true; res(); }, { once: true }); });
    const ready = waitFor('ready'); f.contentWindow.postMessage({ cmd: 'load', code: w.code }, '*'); await ready;
    const got = waitFor('captured', 30000); f.contentWindow.postMessage({ cmd: 'capture', ts: [1, 3.5, 6, 8.5] }, '*'); const c = await got;
    ['s1', 's2', 's3', 's4'].forEach((id, i) => { guide[id] = c.urls[i]; });
    window.__g3Shots = ['s1', 's2', 's3', 's4'].map((id, i) => ({ id, frame: [24, 84, 144, 204][i], label: w.labels[i], url: guide[id] }));
    scene3d = { FPS: 24, FRAMES: 240, renderFrame: (i) => f.contentWindow.postMessage({ cmd: 'seek', t: i / 24 }, '*'), setMood() {}, moods: [] };
    kind = 'world'; st.setAttribute('data-world', '1'); drawCameos(); show(0);
  }
  function useDunes() {
    if (kind === 'dunes' || !dunes3d) return;
    kind = 'dunes'; const st = $('#g3Stage'); if (st) st.removeAttribute('data-world'); pause(); scene3d = dunes3d;
    window.__g3Shots = (window.__g3DunesShots || window.__g3Shots); applyMood(true); drawCameos(); show(0);
  }
  // the right 3D scene for the idea: the built-in horse valley for horse and desert ideas (free, instant), otherwise one written by AI (a few cents, asked first)
  async function ensureScene() {
    if (!needsWorld()) { useDunes(); return true; }
    if (world && world.for === idea()) { if (kind !== 'world') await useWorld(world); return true; }
    const ok = await S.confirmSpend({ title: 'Build a 3D scene for your idea?', total: cfg.worldCost || 0.03, rows: [['3D scene', 'An AI writes a 3D scene for: ' + idea().slice(0, 70)]], note: 'About three cents. The scene is drawn free in your browser. If it fails you are told and nothing else is spent.' });
    if (!ok) return false;
    busy.scene = true; refresh(); const d = $('#g3Draw'), dt = d ? d.lastChild.textContent : ''; if (d) d.lastChild.textContent = 'Building the 3D scene…';
    try { const w = await api('/world', { idea: idea() }); world = { for: idea(), code: w.code, labels: w.labels }; await useWorld(world); return true; }
    catch (e) { err(e.message); return false; }
    finally { busy.scene = false; if (d) d.lastChild.textContent = dt; refresh(); }
  }
  // "Render the 3D": the Three.js animation for this story plays from the start (free, nothing is sent)
  async function drawNow() {
    await loadScene(); if (!scene3d) return; hideFilm(); if (!(await ensureScene())) return; applyMood(true); pause(); looping = false; curFrame = 0; show(0); play();
    const st = $('#g3Stage'); if (st) st.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' });
  }
  function play() { if (!scene3d) return; playing = true; { const pb = $('#g3Play'); pb.innerHTML = PAUSE; pb.setAttribute('aria-label', 'Pause'); } const st = $('#g3Stage'); if (st) st.setAttribute('data-playing', ''); const from = curFrame >= scene3d.FRAMES - 1 ? 0 : curFrame; t0 = performance.now() - (from / scene3d.FPS) * 1000; const tick = () => { if (!playing) return; const f = Math.floor(((performance.now() - t0) / 1000) * scene3d.FPS); if (f >= scene3d.FRAMES) { if (looping) { t0 = performance.now(); show(0); raf = requestAnimationFrame(tick); return; } show(scene3d.FRAMES - 1); pause(); return; } show(f); raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); }
  function pause() { playing = false; cancelAnimationFrame(raf); const st = $('#g3Stage'); if (st) st.removeAttribute('data-playing'); const b = $('#g3Play'); if (b) { b.innerHTML = PLAY; b.setAttribute('aria-label', 'Play'); } }
  function stop() { pause(); }

  // Cameo: pick one of the saved influencers as the rider. Their face pictures go with every still, and the check compares the result to them.
  let infs = [], cameo = null; // cameo = { id, name, desc, images: [data URLs] }
  const toData = (url) => fetch(url).then((r) => r.blob()).then((b) => createImageBitmap(b)).then((bm) => {
    const k = Math.min(1, 1280 / Math.max(bm.width, bm.height)), c = document.createElement('canvas'); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
    c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.92);
  });
  function drawCameos() {
    const box = $('#g3CameoBox'), row = $('#g3Cameo'); if (!box || !row) return;
    box.hidden = !infs.length || kind === 'world'; if (!infs.length) return;
    row.innerHTML = '<button type="button" role="radio" data-id="" aria-label="Default rider" title="Default rider" aria-checked="' + (!cameo) + '"><span class="none">—</span></button>' + infs.map((p) => '<button type="button" role="radio" data-id="' + esc(p.id) + '" aria-label="' + esc(p.name) + '" title="' + esc(p.name) + '" aria-checked="' + (!!cameo && cameo.id === p.id) + '"><img src="' + esc(p.image) + '" alt=""></button>').join('');
    row.querySelectorAll('button').forEach((b) => b.onclick = () => pickCameo(b.dataset.id));
  }
  async function pickCameo(id) {
    if (!id) { cameo = null; drawCameos(); return; }
    const p = infs.find((x) => x.id === id); if (!p) return;
    const urls = [p.image, p.views && p.views.front, p.views && p.views.half, p.views && p.views.left].filter(Boolean).filter((u, i, a) => a.indexOf(u) === i).slice(0, 3);
    const row = $('#g3Cameo'); if (row) row.style.opacity = '.5';
    try { cameo = { id: p.id, name: p.name, desc: p.desc || '', images: await Promise.all(urls.map(toData)) }; } catch (e) { cameo = null; err('Could not load that influencer\'s pictures.'); }
    if (row) row.style.opacity = ''; drawCameos();
  }
  async function loadCameos() { try { const j = await (await fetch('/api/influencers')).json(); infs = (j.influencers || []).filter((p) => p.image); } catch (e) { infs = []; } drawCameos(); }
  const cameoBody = () => (cameo && kind !== 'world' ? { name: cameo.name, desc: cameo.desc, images: cameo.images } : undefined);
  const idea = () => (($('#g3Idea') || {}).value || '').trim();
  const subject = () => (kind === 'world' ? '' : dunesCfg().subject);
  const sceneId = () => (kind === 'world' ? 'world' : 'dunes');
  const err = (m) => { const e = $('#g3Err'); if (!e) return; e.style.display = m ? 'block' : 'none'; e.textContent = m || ''; if (m) e.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
  const need = () => (cfg.models.find((m) => m.id === model) || { needs: [] }).needs;
  // the pictures show here as they are made
  function grid() {
    const car = $('#g3Car'); if (!car) return;
    const have = shots().filter((x) => stills[x.id]);
    car.innerHTML = have.map((x, i) => `<figure class="g3-slide" data-i="${i}"><img src="${stills[x.id].image}" alt="${esc(x.label)}"><figcaption>${esc(x.label)} · ${i + 1} of ${shots().length}</figcaption></figure>`).join('');
    const dots = $('#g3CarDots'); if (dots) dots.innerHTML = have.map((x, i) => '<i' + (i === 0 ? ' class="on"' : '') + '></i>').join('');
  }
  // the idea can ask for a length ("5 sec"); with no ask the film is the default 10 s
  const askedSeconds = () => { const m = idea().match(/\b(\d{1,2})\s*(?:-\s*)?(?:sec(?:ond)?s?|s)\b/i); if (!m) return cfg.defaultSeconds || 10; const n = +m[1], lo = cfg.seconds[0], hi = cfg.seconds[cfg.seconds.length - 1]; return Math.max(lo, Math.min(hi, n)); };
  const autoEstimate = () => {
    const m = cfg.models.find((x) => x.id === model), pics = need().length * (cfg.stillCost + (cfg.checkCost || 0)), film = m.perSecond * seconds, redo = need().length * cfg.stillCost;
    return { total: pics + film, max: pics + film + redo, redo, m };
  };
  // the scene written from the idea is what the pictures and the film use, once the director has read it and approved
  // one text field: the idea, which becomes the detailed scene in the same box once it is written
  let written = false, seed = '';
  const sceneOn = () => written && !!idea();
  // what is sent for the pictures and the film: the idea made richer in the background (the text in the box stays exactly as typed)
  let better = { for: '', text: '' };
  const ideaText = () => (better.for && better.for === idea() ? better.text : idea());
  async function improveIdea() {
    const from = idea(); if (!from || kind === 'world') return;
    if (better.for === from) return;
    let text = from;
    try { const r = await api('/scene', { idea: from, cameo: cameoBody() }); if (r && r.scene && !r.unwritten) text = r.scene; } catch (e) { /* the film is still made from the idea as typed */ }
    better = { for: from, text };
  }
  function ideaUi() {
    const c = $('#g3Cnt'); if (c) { c.textContent = idea().length + ' / 300'; if (idea().length) c.removeAttribute('data-empty'); else c.setAttribute('data-empty', ''); }
    const write = !!idea() && !sceneOn();
    const bx0 = document.querySelector('#g3Panel .g3-ideabox'); if (bx0) bx0.classList.toggle('has-text', !!idea());
    const ta = $('#g3Idea'); if (ta) { ta.maxLength = written ? 900 : 300; ta.style.height = '36px'; ta.style.height = Math.min(ta.scrollHeight, written ? 340 : 160) + 'px'; }
    const sb = $('#g3SceneBox'); if (sb) sb.hidden = !sceneOn(); const rg = $('#g3Again'); if (rg) rg.hidden = !sceneOn();
    const bx1 = document.querySelector('#g3Panel .g3-ideabox'); if (bx1) bx1.classList.toggle('wrote', sceneOn());
    const bt = $('#g3Send'); if (bt && !bt.dataset.done) bt.hidden = !write; // only while there is an idea to turn into a scene; the big button below makes the film
    const goRow = document.querySelector('#g3Panel > .g3-go:not(.g3-go2)'); if (goRow) goRow.hidden = sceneOn();
    const a = $('#g3Auto'); if (a && !busy.auto && !busy.film && !busy.scene) a.textContent = 'Make the film';
  }
  const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // the dice: a ready-made idea, free, never the same one twice in a row
  const IDEAS = ['A stormy dusk, the rider races to reach the village before the sandstorm', 'Sunrise over the dunes, a lone rider crosses the ridge and the horse slows to a walk', 'A sandstorm rolls in and the rider pushes the horse to a gallop towards a rock shelter', 'Golden hour, the rider guides the horse along a razor-thin ridge above the valley', 'Night under a huge moon, the rider crosses the silver dunes slowly, breath steaming', 'A rider chases the last light across the desert, dust glowing behind the horse', 'Heat haze at noon, the horse wades through soft sand and the rider shields their eyes', 'After the rain, the rider splashes through a shallow desert stream at a trot'];
  let lastIdea = -1;
  function roll() {
    const t = $('#g3Idea'), b = $('#g3Dice'); if (!t) return;
    let i; do { i = Math.floor(Math.random() * IDEAS.length); } while (i === lastIdea && IDEAS.length > 1);
    lastIdea = i; written = false; seed = ''; t.value = IDEAS[i]; t.dispatchEvent(new Event('input', { bubbles: true })); t.focus();
    clearTimeout(moodTimer); moodTimer = setTimeout(() => applyMood(), 50);
    if (b && window.dice) { window.dice.start(b); setTimeout(() => window.dice.stop(b), 700); } err('');
  }
  async function writeScene() {
    err(''); const b = $('#g3Send'), a = $('#g3Auto'), ag = $('#g3Again'), bx = $('#g3SceneBox');
    busy.scene = true; [b, a, ag].forEach((x) => x && (x.disabled = true)); if (a) a.textContent = 'Writing the scene…'; if (ag) ag.setAttribute('data-busy', '');
    if (b) { if (!b.__arrow) b.__arrow = b.innerHTML; b.classList.remove('go'); void b.offsetWidth; b.classList.add('go'); b.setAttribute('data-busy', ''); } // only the arrow icon moves
    try {
      const from = written && seed ? seed : idea(); seed = from;
      let r; try { r = await api('/scene', { idea: from, cameo: cameoBody() }); } catch (e1) { r = { scene: from, unwritten: true }; }
      $('#g3Idea').value = r.scene || from; written = true;
      if (r.unwritten) err('The detailed scene could not be written just now (the app may need a restart), so your own words are used. Try the refresh icon again, or press Render the film.');
      ideaUi(); $('#g3Idea').scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'nearest' });
    } catch (e) { err(e.message); }
    busy.scene = false; if (ag) ag.removeAttribute('data-busy'); [b, a, ag].forEach((x) => x && (x.disabled = false)); refresh();
    // the arrow turns into a tick for a moment (the scene is there), then the button steps aside
    if (b && sceneOn()) { b.removeAttribute('data-busy'); b.dataset.done = '1'; b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path class="g3-tick" d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'; setTimeout(() => { b.innerHTML = b.__arrow; delete b.dataset.done; b.classList.remove('go'); ideaUi(); }, calm() ? 300 : 1100); }
    else { if (b) { b.removeAttribute('data-busy'); b.classList.remove('go'); } ideaUi(); }
  }
  // one tap: write the scene first when there is an idea without one, otherwise make the film
  function go() { return autoAll(); }
  function refresh() {
    if (!cfg || !$('#g3Auto')) return;
    const off = !!busy.film || !!busy.auto || !!busy.scene;
    $('#g3Auto').disabled = off; const rb = $('#g3Render'); if (rb) rb.disabled = off;
    const sd = $('#g3Send'); if (sd) sd.disabled = off;
    const dw = $('#g3Draw'); if (dw) dw.disabled = off; const ac = $('#g3Accept'); if (ac) ac.disabled = off || !reviewReady; const rd = $('#g3Redo'); if (rd) rd.disabled = off;
  }
  // step 1: four detailed pictures (each checked, redone once if it fails) that you look at in a carousel. Step 2, once you accept them: the film.
  const mkSay = (prog, log) => (t) => {
      const ids2 = need(), L = (id) => (shots().find((x) => x.id === id) || {}).label || id;
      const all = ids2.concat('film'), done = all.filter((k) => prog[k] === 'done').length, cur = all.findIndex((k) => prog[k] === 'work'), pct = Math.round((done + (cur >= 0 ? .5 : 0)) / all.length * 100);
      const head = cur < 0 ? 'Getting ready' : all[cur] === 'film' ? 'Making your film' : 'Picture ' + (cur + 1) + ' of ' + ids2.length + ' · ' + L(all[cur]);
      log.innerHTML = '<div class="g3-prog" role="status" aria-live="polite"><div class="g3-prog-top"><b>' + esc(head) + '</b><span>' + pct + '%</span></div><div class="g3-bar"><i style="width:' + pct + '%"></i></div><ol class="g3-steps" aria-hidden="true">' + all.map((k, n) => '<li data-s="' + (prog[k] || 'wait') + '"><i>' + (prog[k] === 'done' ? '\u2713' : (k === 'film' ? '\u25B6' : n + 1)) + '</i></li>').join('') + '</ol><p class="g3-msg">' + esc(t) + '</p></div>';
  };
  let reviewReady = false;
  function hideReview() { reviewReady = false; Object.keys(stills).forEach((id) => delete stills[id]); grid(); const r = $('#g3Review'); if (r) r.hidden = true; }
  async function autoAll() {
    err(''); seconds = askedSeconds();
    if (!(await ensureScene())) return;
    const a = autoEstimate(), ids = need(), log = $('#g3AutoLog'), prog = {}, say = mkSay(prog, log);
    const pics = ids.length * (cfg.stillCost + (cfg.checkCost || 0));
    const ok = await S.confirmSpend({ title: 'Make the pictures?', total: pics, rows: [['Pictures', `${ids.length} detailed pictures, each checked (about ${money(cfg.stillCost)} each)`]], note: `You look at them first. A picture that shows two horses or a bad shape is redone once, at most ${money(a.redo)} more. The ${seconds} s film (about ${money(a.total - pics)}) is only made after you accept the pictures.` });
    if (!ok) return;
    hideReview(); hideFilm(); $('#g3Out').innerHTML = '';
    busy.auto = true; refresh(); applyMood(true); looping = true; if (scene3d && !playing) play(); { const lg = $('#g3AutoLog'); if (lg) lg.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' }); } const goBtn = $('#g3Auto'), goTxt = goBtn.textContent; goBtn.textContent = 'Working…';
    try {
      if (idea()) { say('Making your idea richer…'); await improveIdea(); }
      for (const id of ids) {
        const label = (shots().find((s) => s.id === id) || {}).label;
        let fix = '', good = false;
        for (let tryN = 0; tryN < 2 && !good; tryN++) {
          prog[id] = 'work'; say(label + (tryN ? ': making it again…' : ': making a detailed picture…'));
          const r = await api('/still', { scene: sceneId(), shot: id, frame: guide[id], subject: subject(), fix, idea: ideaText(), cameo: cameoBody() });
          stills[id] = { image: r.image, approved: false };
          say(label + ': checking it…');
          const c = await api('/check', { image: r.image, scene: sceneId(), idea: ideaText(), face: cameo && kind !== 'world' ? cameo.images[0] : undefined });
          good = !!c.ok; fix = c.problems || 'exactly one horse and one rider, normal anatomy';
        }
        if (!good) throw new Error(label + ' still looks wrong after two tries, so no film was made. Press the button to try again.');
        stills[id].approved = true; prog[id] = 'done'; grid();
      }
      reviewReady = true; log.innerHTML = '';
      const rv = $('#g3Review'); if (rv) { rv.hidden = false; const c = $('#g3Car'); if (c) c.scrollLeft = 0; rv.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' }); }
    } catch (e) { err(e.message); log.innerHTML = ''; }
    busy.auto = false; looping = false; pause(); goBtn.textContent = goTxt; refresh(); ideaUi();
  }
  // step 2: the accepted pictures go to the film model
  async function acceptFilm() {
    if (!reviewReady) return; err(''); seconds = askedSeconds();
    const a = autoEstimate(), ids = need(), log = $('#g3AutoLog'), prog = {}, say = mkSay(prog, log);
    const pics = ids.length * (cfg.stillCost + (cfg.checkCost || 0));
    const ok = await S.confirmSpend({ title: 'Make the film?', total: a.total - pics, rows: [['Film', `${seconds} s at ${a.m.resolution}`]], note: 'Your accepted pictures and the 3D guide go to the film model.' });
    if (!ok) return;
    ids.forEach((id) => { prog[id] = 'done'; }); prog.film = 'work';
    busy.auto = true; refresh(); looping = true; if (scene3d && !playing) play(); { const lg = $('#g3AutoLog'); if (lg) lg.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' }); } say('Sending the pictures to the film model…');
    try { const done = await runFilm(); log.innerHTML = ''; if (done) { const r = $('#g3Review'); if (r) r.hidden = true; } } catch (e) { err(e.message); log.innerHTML = ''; }
    busy.auto = false; looping = false; if (!$('#g3Final')) pause(); refresh(); ideaUi();
  }


  // the finished film plays in the same player the 3D preview was in
  function showFilm(id) {
    const st = $('#g3Stage'); if (!st) return; pause(); hideFilm();
    const v = document.createElement('video'); v.id = 'g3Final'; v.controls = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.src = '/api/guide3d/' + id + '/final.mp4';
    st.appendChild(v); st.setAttribute('data-film', '1'); st.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' }); v.play().catch(() => {});
  }
  function hideFilm() { const v = $('#g3Final'), st = $('#g3Stage'); if (v) { v.pause(); v.remove(); } if (st) st.removeAttribute('data-film'); }
  async function runFilm() {
    err('');
    busy.film = true; refresh(); let finished = false;
    const out = $('#g3Out'); out.innerHTML = '<p class="meta">Starting…</p>'; hideFilm();
    try {
      const sel = {}; need().forEach((id) => { sel[id] = stills[id].image; });
      const r = await api('/video', { model, scene: sceneId(), seconds, subject: subject(), stills: sel, idea: ideaText(), cameo: cameo && kind !== 'world' ? { name: cameo.name, desc: cameo.desc } : undefined });
      film = r.id;
      for (;;) {
        await new Promise((s) => setTimeout(s, 4000));
        const j = await api('/' + film);
        if (j.status === 'failed') throw new Error(j.error || 'The film failed.');
        if (j.status === 'done') { finished = true; showFilm(film); out.innerHTML = `<div class="g3-filmnote"><b>Your film is ready, playing above</b><span class="meta"><a href="/api/guide3d/${film}/final.mp4?download" download>Download</a>${j.cost ? ' · cost ' + money(j.cost) : ''} · also in your Videos list · <button type="button" class="g3-link" id="g3Prev">3D preview</button></span></div>`; const pv = $('#g3Prev'); if (pv) pv.onclick = hideFilm; break; }
        out.innerHTML = `<p class="meta">${esc(j.step || 'Working')}…</p>`;
      }
    } catch (e) { out.innerHTML = ''; err(e.message); }
    busy.film = false; refresh(); return finished;
  }

  try { if (sessionStorage.getItem('storyMode') === 'guide' && !/[?&]format=/.test(location.search)) { const t = setInterval(() => { if (document.querySelector('#lookBar .xp-looks') || ++n > 40) { clearInterval(t); setMode(true); } }, 150); let n = 0; } } catch (e) {}
})();
