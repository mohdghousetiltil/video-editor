// Story mode, second mode: "3D guide". A free 3D animation plays in the page, four frames of it become guide pictures, an image model turns each
// into a cinematic still (about $0.07 each), you approve the stills, and a video model makes the film from them. Nothing is bought without the
// confirm card, and the film cannot be made until the stills it needs are approved (the check that stops a wrong horse reaching the video).
(function () {
  const wrap = document.querySelector('.wrap');
  if (!wrap || typeof S === 'undefined') return; // S (studio.js) is a top-level constant, not a window property
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = (n) => S.money(n);
  // the three ways to make the film; each has an icon, a short name and a one-line description (shown under the row)
  const ICON = (p) => '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
  const MODES = () => { const gm = (id, d) => ((cfg && cfg.guideModels) || []).find((x) => x.id === id) || { perSecond: d }; return [
    { id: 'pictures', name: 'Pictures', desc: '4 pictures of the same character, then the film follows the 3D camera', icon: ICON('<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="11" r="1.8"/><path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5"/>') },
    { id: 'guided', name: 'Exact camera', desc: 'Follows the 3D camera · about ' + money(gm('guided', 0.17).perSecond) + ' a second', icon: ICON('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>') },
    { id: 'free', name: 'Free camera', desc: 'Cheaper, picks its own camera · about ' + money(gm('free', 0.1).perSecond) + ' a second', icon: ICON('<path d="M5 19L19 5"/><path d="M14 4l1 2.5L17.5 7.5 15 8.5 14 11l-1-2.5L10.5 7.5 13 6.5z"/><path d="M6 9l.6 1.4L8 11l-1.4.6L6 13l-.6-1.4L4 11l1.4-.6z"/>') },
  ]; };

  const css = document.createElement('style');
  css.textContent = `
  body.guide-mode .wrap>*:not(.pagehead):not(#lookBar):not(#g3Panel){display:none !important}
  #g3Panel h2{margin:0 0 4px} #g3Panel h3{margin:18px 0 6px;font-size:15px}
  .g3-prog{margin-top:14px;padding:14px;border-radius:8px;border:1px solid var(--line2,#2a3358);background:rgba(30,38,55,.5)}
  .g3-prog-top{display:flex;justify-content:space-between;align-items:baseline;gap:10px}.g3-prog-top b{font-size:14px;min-width:0}.g3-prog-top span{font-size:12px;color:var(--mute,#9AA6BC);font-variant-numeric:tabular-nums}
  @keyframes g3ring{0%{box-shadow:0 0 0 0 rgba(66,214,208,.5)}100%{box-shadow:0 0 0 10px rgba(66,214,208,0)}}
  .g3-pbar{height:4px;border-radius:4px;background:rgba(255,255,255,.1);margin:10px 0 14px;overflow:hidden}.g3-pbar i{display:block;height:100%;width:0;border-radius:4px;background:var(--acc,#42D6D0);transition:width .5s ease}
  .g3-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;list-style:none;margin:0;padding:0}
  .g3-cards li{position:relative;aspect-ratio:16/9;min-width:0;overflow:hidden;border-radius:10px;background:#111622;box-shadow:inset 0 0 0 1px var(--line,#2C3750);transition:box-shadow .3s}
  .g3-cards li[data-k=film]{grid-column:1/-1;aspect-ratio:auto;min-height:60px}
  .g3-cards img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.28;filter:grayscale(.7);transition:opacity .6s,filter .6s}.g3-cards li[data-s=work] img{opacity:.5}.g3-cards li[data-made] img{opacity:1;filter:none}
  .g3-cards li::after{content:"";position:absolute;inset:0;border-radius:10px;pointer-events:none}
  .g3-cards li[data-s=work]::after{box-shadow:inset 0 0 0 2px var(--pick,#5AA9FF);background:linear-gradient(100deg,transparent 30%,rgba(255,255,255,.22) 50%,transparent 70%) 160% 0/220% 100% no-repeat;animation:g3sweep 1.6s linear infinite}
  @keyframes g3sweep{to{background-position:-60% 0}}
  .g3-cards em{position:absolute;top:8px;left:8px;z-index:1;width:24px;height:24px;display:grid;place-items:center;border-radius:50%;background:rgba(13,20,32,.78);color:var(--mute,#9AA6BC);font:600 12px/1 var(--face,Jost),sans-serif}.g3-cards li[data-s=work] em{background:var(--pick,#5AA9FF);color:#0D1420}.g3-cards li[data-s=done] em{background:var(--ok,#42C995);color:#0D1420}
  .g3-cards li>div{position:absolute;left:0;right:0;bottom:0;z-index:1;display:flex;flex-direction:column;gap:1px;padding:18px 10px 8px;background:linear-gradient(transparent,rgba(10,14,22,.86))}.g3-cards li[data-k=film]>div{top:0;flex-direction:row;justify-content:space-between;padding:0 14px 0 44px;align-items:center;background:none}.g3-cards li[data-k=film] em{top:50%;left:12px;margin-top:-12px}
  .g3-cards b{font-size:13px;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.g3-cards small{flex:none;font-size:11.5px;color:#C6CFDF}
  @keyframes g3pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.5)}}
  #g3Stage #g3RecPic{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000;z-index:4;border-radius:inherit;pointer-events:none}#g3Stage #g3Final{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000;z-index:5;border-radius:inherit}#g3Stage[data-film] .g3-ctl,#g3Stage[data-film] .g3-big{display:none !important}.g3-filmnote{margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.g3-filmnote b{font-size:15px}.g3-filmnote a,.g3-filmnote button{color:var(--acc,#42D6D0)}
  .g3-result{margin-top:14px;padding:12px;border-radius:8px;border:1px solid var(--line2,#2a3358);background:rgba(30,38,55,.5)}.g3-result b{display:block;margin-bottom:8px}.g3-result video{margin-top:0}
  .g3-stage{box-shadow:0 18px 40px -18px rgba(0,0,0,.6);border-radius:8px}
  #g3Panel textarea:focus-visible{outline:2px solid var(--acc,#42D6D0);outline-offset:1px}
  .g3-step{animation:g3in .35s ease-out both}.g3-step:nth-of-type(2){animation-delay:.06s}.g3-step:nth-of-type(3){animation-delay:.12s}@keyframes g3in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
  @media (prefers-reduced-motion:reduce){.g3-step,.g3-cards li::after{animation:none !important}.g3-big,.g3-cards img,.g3-pbar i{transition:none}}
  .g3-stage{position:relative;border-radius:6px;overflow:hidden;background:#111622;aspect-ratio:16/9}
  .g3-stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
  .g3-bar{display:flex;gap:10px;align-items:center;margin-top:8px}
  .g3-bar input[type=range]{flex:1;min-width:0}
  .g3-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:8px}
  .g3-card{border:1px solid var(--line2,#2a3358);border-radius:6px;padding:10px;background:rgba(30,38,55,.5)}
  .g3-card .pics{display:grid;grid-template-columns:1fr 1fr;gap:6px}
  .g3-card figure{margin:0;position:relative}
  .g3-card figcaption{font-size:11px;opacity:.7;margin-top:2px}
  .g3-card img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;display:block;background:#111622}
  .g3-card .empty{aspect-ratio:16/9;border-radius:8px;border:1px dashed var(--line2,#2a3358);display:grid;place-items:center;font-size:12px;opacity:.6;text-align:center;padding:4px}
  .g3-card .row{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-top:8px;flex-wrap:wrap}
  .g3-card label.ok{display:flex;gap:6px;align-items:center;font-size:13px}
  .g3-models{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:8px}
  .g3-models label{border:1px solid var(--line2,#2a3358);border-radius:6px;padding:10px;display:block;cursor:pointer}
  .g3-models label:has(input:checked){border-color:var(--acc,#42D6D0);box-shadow:0 0 0 1px var(--acc,#42D6D0) inset}
  .g3-models b{display:block} .g3-models .meta{display:block;margin-top:2px}
  #g3Panel .g3-dice{all:unset !important;box-sizing:border-box !important;position:absolute !important;right:2px !important;top:50% !important;bottom:auto !important;transform:translateY(-50%) !important;width:34px !important;height:34px !important;min-height:0 !important;margin:0 !important;border-radius:0 !important;display:grid !important;place-items:center !important;color:var(--acc,#42D6D0) !important;cursor:pointer !important;overflow:visible !important}#g3Panel .g3-ideabox.has-text .g3-dice{top:auto !important;bottom:2px !important;transform:none !important}#g3Panel .g3-dice:focus-visible{outline:2px solid #fff;outline-offset:-2px}
  #g3Panel .g3-ideabox textarea{padding-right:34px !important}
  #g3Panel .g3-dice svg{width:22px !important;height:22px !important;display:block}
  .g3-sendrow{display:flex;justify-content:center;margin-top:10px}.g3-sendrow:has(#g3Send[hidden]){display:none}
  .g3-send svg{transition:transform .2s ease}.g3-send:hover svg{transform:translateY(-2px)}.g3-send.go svg{animation:g3nudge .35s ease-out}@keyframes g3nudge{0%{transform:translateY(0)}40%{transform:translateY(-5px)}100%{transform:translateY(0)}}
  #g3Panel .g3-send[data-busy]:disabled{opacity:1}.g3-send .g3-tick{stroke-dasharray:24;stroke-dashoffset:24;animation:g3draw .35s ease-out forwards}@keyframes g3draw{to{stroke-dashoffset:0}}
  @media (prefers-reduced-motion:reduce){.g3-send svg,.g3-regen svg{animation:none !important;transition:none !important}}
  .g3-scenebox{margin-top:12px}.g3-scenebox[hidden]{display:none}
  #g3Panel .g3-lab2{margin:0 0 8px;font-size:15px;font-weight:700;color:var(--text,#EEF2F8)}#g3Panel .g3-lab2 span{font-weight:400;color:var(--mute,#9AA6BC);font-size:12px;margin-left:8px}
  .g3-scenewrap{position:relative}.g3-scenebox textarea{min-height:96px !important;max-height:340px;line-height:1.5;overflow-y:auto;border-color:rgba(66,214,208,.45) !important;resize:none !important;padding-bottom:48px !important}
  #g3Panel .g3-regen{all:unset !important;box-sizing:border-box !important;position:absolute !important;right:36px !important;bottom:2px !important;width:34px !important;height:34px !important;display:grid !important;place-items:center !important;color:var(--acc,#42D6D0) !important;cursor:pointer !important}#g3Panel .g3-regen[hidden]{display:none !important}#g3Panel .g3-regen svg{width:20px;height:20px;transition:transform .35s ease}#g3Panel .g3-regen:hover svg{transform:rotate(-90deg)}#g3Panel .g3-regen[data-busy] svg{animation:g3spin .9s linear infinite}#g3Panel .g3-regen:disabled{opacity:1;cursor:default}#g3Panel .g3-regen:focus-visible{outline:2px solid #fff;outline-offset:-2px}@keyframes g3spin{to{transform:rotate(360deg)}}
  #g3Panel .g3-ideabox.has-text textarea{padding-right:0 !important;padding-bottom:30px !important}
  #g3Panel .g3-link{all:unset !important;cursor:pointer;color:var(--acc,#42D6D0) !important;font-size:14px !important;font-weight:600;min-height:44px;display:flex !important;align-items:center;padding:0 6px !important}#g3Panel .g3-link:hover{text-decoration:underline}#g3Panel .g3-link:focus-visible{outline:2px solid #fff;outline-offset:2px;border-radius:4px}#g3Panel .g3-link:disabled{opacity:.4;cursor:default}
  /* one-line bar at rest, grows as you type; the box button shows only while there is an idea to turn into a scene */
  .g3-ideabox{position:relative;display:flex;align-items:flex-end;gap:8px;background:#111622;border:1px solid var(--line2,#2C3750);border-radius:8px;padding:6px 16px;transition:border-color .2s,box-shadow .2s}.g3-ideabox:focus-within{border-color:var(--acc,#42D6D0);box-shadow:0 0 0 3px rgba(66,214,208,.15)}
  #g3Panel .g3-ideabox textarea{flex:1;min-width:0;min-height:36px !important;max-height:160px;height:36px;border:0 !important;background:transparent !important;padding:8px 0 !important;margin:0;resize:none !important;outline:none !important;box-shadow:none !important;overflow-y:auto;line-height:1.4;font-size:16px}
  .g3-ideabox .g3-send[hidden]{display:none}
  #g3Panel .g3-send{flex:none;width:48px;height:44px;min-height:0;padding:0;border-radius:6px;border:0;background:var(--acc,#42D6D0);color:#0D1420;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:filter .2s,transform .2s,opacity .2s}#g3Panel .g3-send:hover{filter:brightness(1.1)}#g3Panel .g3-send:active{transform:scale(.93)}#g3Panel .g3-send:disabled{opacity:.45;cursor:default}#g3Panel .g3-send:focus-visible{outline:2px solid #fff;outline-offset:2px}
  #g3Panel textarea{width:100%;min-height:92px;box-sizing:border-box;font-size:15px;line-height:1.45;resize:vertical}
  .g3-h{margin:0 0 12px}
  .g3-step{margin:0 0 20px}
  /* same heading, field and dice as the Script box of the other modes */
  .g3-lab{display:flex;align-items:baseline;gap:4px;margin:0 0 12px;font-weight:700;font-size:11px;line-height:1.5;text-transform:uppercase;letter-spacing:.06em}
  .g3-lab{font-family:Urbanist,Jost,Inter,system-ui,sans-serif;gap:0}.g3-lab i{font-style:normal}.g3-lab i::after{content:" · ";white-space:pre;color:var(--c-text,#EEF2F8)}
  .g3-lab .meta{margin-left:6px;font-weight:400;font-size:12px;text-transform:none;letter-spacing:0}
  #g3Panel .g3-ideabox{display:block;padding:0;border-color:var(--line,#2C3750);border-radius:6px}
  #g3Panel .g3-ideabox textarea,#g3Panel .g3-ideabox.has-text textarea{display:block;width:100%;min-height:168px !important;max-height:340px;padding:12px 16px 48px !important;font-weight:600;line-height:1.4}
  #g3Panel .g3-ideabox .g3-dice,#g3Panel .g3-ideabox.has-text .g3-dice{top:auto !important;right:2px !important;bottom:2px !important;transform:none !important;width:44px !important;height:44px !important}
  #g3Panel .g3-ideabox .g3-dice svg{width:28px !important;height:28px !important}
  .g3-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.g3-chips button{all:unset;cursor:pointer;padding:6px 11px;border-radius:999px;border:1px solid var(--line2,#2a3358);font-size:12.5px;opacity:.85}.g3-chips button:hover{opacity:1;border-color:var(--acc,#42D6D0)}.g3-chips button:focus-visible{outline:2px solid var(--acc,#42D6D0)}
  .g3-big{all:unset;cursor:pointer;position:absolute;left:50%;top:50%;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;display:grid;place-items:center;background:rgba(22,28,42,.6);color:#fff;backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.3);transition:opacity .2s,transform .2s}.g3-big:hover{transform:scale(1.06)}.g3-big:focus-visible{outline:2px solid #fff}
  .g3-ctl{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;gap:10px;padding:22px 12px 10px;background:linear-gradient(transparent,rgba(22,28,42,.78));z-index:2}.g3-ctl button{all:unset;cursor:pointer;display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:50%;color:#fff;background:rgba(255,255,255,.16)}.g3-ctl button:hover{background:rgba(255,255,255,.28)}.g3-ctl button:focus-visible{outline:2px solid #fff}.g3-ctl input[type=range]{flex:1;min-width:0}.g3-ctl span{font-size:12px;color:#fff;opacity:.9;min-width:34px;text-align:right}
  .g3-big{opacity:0;pointer-events:none;width:58px;height:58px;margin:-29px 0 0 -29px}.g3-stage[data-idle] .g3-big{opacity:1;pointer-events:auto}
  .g3-stage canvas{cursor:pointer}
  .g3-ctl input[type=range]{-webkit-appearance:none;appearance:none;height:4px;border-radius:4px;background:linear-gradient(to right,var(--acc,#42D6D0) var(--p,0%),rgba(255,255,255,.28) var(--p,0%));outline:none;cursor:pointer}.g3-ctl input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 0 0 4px rgba(66,214,208,.35)}.g3-ctl input[type=range]::-moz-range-thumb{width:14px;height:14px;border:0;border-radius:50%;background:#fff}
  .g3-ctl span{min-width:72px}
  #g3Panel .g3-go .btn:disabled{opacity:1 !important;background:#1E2637 !important;color:var(--acc,#42D6D0) !important;border:1px solid rgba(66,214,208,.35) !important;box-shadow:none !important;cursor:default}
  .g3-go{margin:4px 0 0}.g3-go[hidden]{display:none !important}.g3-go2{margin-top:12px}.g3-go .btn{width:100%;padding:15px 18px;font-size:16px}
  .g3-cameo{display:flex;gap:12px;overflow-x:auto;padding:4px 2px 6px;margin:0;scrollbar-width:none}.g3-cameo::-webkit-scrollbar{display:none}.g3-cameo button{all:unset;cursor:pointer;flex:none;width:64px;text-align:center;font-size:12px;opacity:.75}.g3-cameo img,.g3-cameo .none{display:block;width:56px;height:56px;margin:0 auto 4px;border-radius:50%;object-fit:cover;border:2px solid transparent;background:#111622;display:grid;place-items:center;box-sizing:border-box;outline:1px solid var(--line2,#2a3358)}.g3-cameo button[aria-checked=true]{opacity:1;font-weight:700}.g3-cameo button[aria-checked=true] img,.g3-cameo button[aria-checked=true] .none{border-color:var(--acc,#42D6D0);box-shadow:0 0 0 3px rgba(66,214,208,.3)}.g3-cameo button:focus-visible{outline:2px solid var(--acc,#42D6D0);outline-offset:2px}
  .g3-out video{width:100%;border-radius:6px;margin-top:10px;background:#000}
  .g3-note{margin:8px 0 0}
  #g3Panel #g3Strip{display:none !important}
  #g3Slides{position:absolute;inset:0;z-index:1;overflow:hidden;background:#000;pointer-events:none}#g3Slides img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .9s ease}#g3Slides img.on{opacity:1;animation:g3kb 3.4s ease-out forwards}@keyframes g3kb{from{transform:scale(1)}to{transform:scale(1.07)}}@media (prefers-reduced-motion:reduce){#g3Slides img.on{animation:none}}
  #g3Stage #g3Box{position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;z-index:0}#g3Stage:not([data-world]) #g3Box{display:none}#g3Stage[data-world] #g3Canvas{display:none}#g3Stage #g3Tap{display:none;position:absolute;inset:0;z-index:1}#g3Stage[data-world] #g3Tap{display:block}#g3Stage[data-world] #g3Tap[hidden]{display:block}
  #g3Stage[data-blank] #g3Canvas,#g3Stage[data-blank] #g3Box{visibility:hidden}#g3Stage[data-blank] .g3-big{display:none !important}
  #g3Panel #g3Draw{position:relative;overflow:hidden;isolation:isolate}
  #g3Panel #g3Draw::before{content:"";position:absolute;left:0;top:0;bottom:0;width:var(--fill,0%);background:linear-gradient(90deg,rgba(66,214,208,.22),rgba(66,214,208,.42));z-index:-1;transition:width .35s ease-out,opacity .3s;opacity:0}
  #g3Panel #g3Draw[data-fill]::before{opacity:1}
  @media (prefers-reduced-motion:reduce){#g3Panel #g3Draw::before{transition:none}}
  #g3Panel .g3-storybar{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:12px;padding:10px 12px;border:1px solid rgba(66,214,208,.4);border-radius:8px;background:rgba(66,214,208,.08)}
  #g3Panel .g3-storybar small{display:block;opacity:.7;font-size:12px;margin-top:2px}
  #g3Panel .g3-storybar button{min-height:44px;padding:0 12px;border-radius:6px;border:1px solid var(--line2,#2a3358);background:transparent;color:inherit;font:inherit;cursor:pointer}
  #g3Panel .g3-edit{margin-top:12px;display:grid;gap:8px}
  #g3Panel .g3-edit label{font-size:13px;font-weight:600}
  #g3Panel .g3-edit textarea{width:100%;min-height:64px;resize:vertical;border-radius:6px;padding:10px 12px;box-sizing:border-box}
  #g3Panel .g3-edit .meta{margin:0}
  #g3Panel .g3-modes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:14px}
  #g3Panel .g3-modes button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;width:100%;min-height:64px;padding:8px 4px;border-radius:8px;border:1px solid var(--line2,#2a3358);background:rgba(255,255,255,.03);color:inherit;font:inherit;cursor:pointer;transition:border-color .2s,background .2s,color .2s}
  #g3Panel .g3-modes button svg{opacity:.75}
  #g3Panel .g3-modes button b{font-size:12.5px;font-weight:600;line-height:1.2;text-align:center}
  #g3Panel .g3-modes button[aria-checked="true"]{border-color:var(--acc,#42D6D0);background:rgba(66,214,208,.07);color:var(--acc,#42D6D0)}
  #g3Panel .g3-modes button[aria-checked="true"] svg{opacity:1}
  #g3Panel .g3-modes button:focus-visible{outline:2px solid var(--acc,#42D6D0);outline-offset:2px}
  #g3Panel .g3-modenote{margin:8px 2px 0;min-height:1.3em}
  @media (prefers-reduced-motion:reduce){#g3Panel .g3-modes button{transition:none}}
  #g3Panel .g3-cams{display:flex;gap:6px;overflow-x:auto;margin-top:12px;padding-bottom:2px;scrollbar-width:none}#g3Panel .g3-cams::-webkit-scrollbar{display:none}#g3Panel .g3-cams button{flex:0 0 auto;min-height:36px;padding:0 14px;border-radius:8px !important;border:1px solid var(--line,#2C3750) !important;background:rgba(255,255,255,.03) !important;color:#9fb0c4 !important;font-size:13px !important;font-weight:600;cursor:pointer}#g3Panel .g3-cams button[aria-checked=true]{color:#42D6D0 !important;border-color:#42D6D0 !important;background:rgba(66,214,208,.1) !important}
  .g3-rendrow{margin-top:12px}#g3Panel .g3-rendrow .btn{width:100% !important;min-height:48px;display:flex !important;align-items:center;justify-content:center;gap:8px;background:rgba(66,214,208,.12) !important;color:var(--acc,#42D6D0) !important;border:1px solid rgba(66,214,208,.45) !important;box-shadow:none !important;font-weight:700}#g3Panel .g3-rendrow .btn:hover{background:rgba(66,214,208,.2) !important}
  .g3-review{margin-top:18px}.g3-review[hidden]{display:none}
  .g3-car{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding:2px 0;scroll-behavior:smooth}.g3-car::-webkit-scrollbar{display:none}
  .g3-slide{flex:0 0 88%;scroll-snap-align:center;margin:0}.g3-slide img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:6px;background:#111622;border:1px solid var(--line2,#2C3750)}.g3-slide figcaption{margin-top:6px;font-size:13px;color:#9fb0c4}
  .g3-dots{display:flex;justify-content:center;gap:6px;margin:10px 0 4px}.g3-dots i{width:7px;height:7px;border-radius:50%;background:#3D4A6B;transition:background .2s,width .2s}.g3-dots i.on{background:var(--acc,#42D6D0);width:18px;border-radius:4px}
  .g3-redo{text-align:center;margin-top:6px}#g3Panel .g3-redo .g3-link{min-height:44px;padding:0 12px}
  @media (prefers-reduced-motion:reduce){.g3-car{scroll-behavior:auto}}
  .g3-strip{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}.g3-strip:empty{display:none}.g3-strip figure{margin:0}.g3-strip img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;display:block}.g3-strip figcaption{font-size:11px;opacity:.7;margin-top:2px}
  /* the player bar: a glass pill over the picture; the app's own range styling is reset so the accent progress shows */
  .g3-ctl{left:10px !important;right:10px !important;bottom:10px !important;padding:4px 14px 4px 4px !important;gap:10px !important;border-radius:999px;background:rgba(22,28,42,.62) !important;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.16)}
  .g3-ctl button{width:40px !important;height:40px !important;background:var(--acc,#42D6D0) !important;color:#0D1420 !important}.g3-ctl button:hover{filter:brightness(1.1)}
  .g3-ctl input[type=range]{-webkit-appearance:none !important;appearance:none !important;flex:1;min-width:0;height:6px !important;min-height:0 !important;padding:0 !important;margin:0 !important;border:0 !important;border-radius:6px !important;box-shadow:none !important;background:linear-gradient(to right,var(--acc,#42D6D0) var(--p,0%),rgba(255,255,255,.25) var(--p,0%)) !important;outline:none;cursor:pointer}
  .g3-ctl input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:16px;height:16px;border-radius:50%;background:#fff;border:0;box-shadow:0 1px 6px rgba(0,0,0,.5)}.g3-ctl input[type=range]::-moz-range-thumb{width:16px;height:16px;border:0;border-radius:50%;background:#fff}
  .g3-ctl input[type=range]:focus-visible{outline:2px solid #fff;outline-offset:4px}
  .g3-ctl span{font-variant-numeric:tabular-nums;font-size:12px !important;min-width:68px !important}
  .g3-big{width:52px !important;height:52px !important;margin:-26px 0 0 -26px !important}
  .g3-thumbs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:8px}.g3-thumbs:empty{display:none}
  .g3-thumbs button{all:unset;cursor:pointer;display:block;min-width:0;border-radius:6px;overflow:hidden;border:2px solid transparent;opacity:.7;transition:opacity .2s,border-color .2s;position:relative}.g3-thumbs button:hover{opacity:1}.g3-thumbs button[aria-current=true]{opacity:1;border-color:var(--acc,#42D6D0)}.g3-thumbs button:focus-visible{outline:2px solid var(--acc,#42D6D0);outline-offset:2px}
  .g3-thumbs img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;background:#111622}.g3-thumbs span{display:block;padding:3px 5px;font-size:10.5px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:rgba(22,28,42,.8);color:#fff}
  /* story-style player: label and play in the top corners, four shot segments along the bottom */
  .g3-top{position:absolute;left:10px;right:10px;top:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;z-index:2;pointer-events:none}
  .g3-takebtn{position:absolute;left:10px;top:10px;z-index:4;width:38px;height:38px;display:none;place-items:center;border-radius:10px;border:1px solid rgba(66,214,208,.45);background:rgba(13,20,32,.62);color:#42D6D0;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);cursor:pointer;padding:0;transition:transform .12s}
  .g3-takebtn:active{transform:scale(.94)} .g3-takebtn:disabled{opacity:.5;cursor:default}
  #g3Stage[data-world] .g3-takebtn{display:grid}
  .g3-takes{margin:8px 0 4px;display:grid;gap:6px}
  .g3-takes[hidden]{display:none}
  .g3-takes h4{margin:0;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#9fb0cc;font-weight:700}
  .g3-take{display:grid;grid-template-columns:18px repeat(4,1fr);align-items:center;gap:4px;padding:4px 5px;border-radius:10px;border:1px solid #2C3750;background:#111622;color:#9fb0cc;cursor:pointer;font:inherit;font-size:12px;font-weight:700}
  .g3-take[aria-pressed="true"]{border-color:#42D6D0;box-shadow:0 0 0 1px #42D6D0 inset}
  .g3-take[aria-pressed="true"]{color:#42D6D0}
  .g3-take img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:4px;display:block;background:#0D1420}
  
  #g3Fx{position:absolute;right:10px;top:10px;z-index:4;pointer-events:none;max-width:calc(100% - 20px);font-size:12px;font-weight:600;color:#fff;background:rgba(22,28,42,.6);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border-radius:10px;padding:6px 10px 7px;transition:opacity .3s}#g3Fx[hidden]{display:block !important;opacity:0}#g3Fx span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:calc(100vw - 60px)}#g3Fx b{display:block;height:3px;margin-top:5px;border-radius:2px;background:rgba(255,255,255,.15);overflow:hidden;min-width:120px}#g3Fx b[hidden]{display:none}#g3Fx b i{display:block;height:100%;width:0;background:var(--acc,#42D6D0);transition:width .15s ease-out}@media (max-width:600px){#g3Fx em{display:none}}
  .g3-shotname{pointer-events:none;font-size:12px;font-weight:600;color:#fff;background:rgba(22,28,42,.6);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border-radius:999px;padding:6px 12px;min-height:0 !important;min-width:0 !important;max-width:70%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .g3-top button{pointer-events:auto;width:44px !important;height:44px !important;border-radius:50%;background:rgba(22,28,42,.6) !important;color:#fff !important;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,.2);margin:-6px -6px 0 0}.g3-top button:hover{background:rgba(22,28,42,.8) !important}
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
  // the 3D scene on show and a paid step still running are kept on this device: changing page, a reload, or the phone closing the
  // tab picks them up again. The server keeps each paid answer for 20 minutes under its id, so it is collected, never paid twice.
  const KEEP = 'g3Keep';
  const keepGet = () => { try { return JSON.parse(localStorage.getItem(KEEP) || 'null') || {}; } catch (e) { return {}; } };
  const keepSet = (o) => { try { localStorage.setItem(KEEP, JSON.stringify(o)); } catch (e) { /* storage full: the scene is still on show */ } };
  const keepWorld = () => { if (!world || !world.code) return; posterOf(world); const k = keepGet(); k.world = world; keepSet(k); };
  // a small picture of the scene (its first guide shot, 480x270) kept with it, so opening 3D shows it without building anything
  function posterOf(w) { const src = guide.s1; if (!src || w.posterOf === src.length) return; const im = new Image(); im.onload = () => { try { const c = document.createElement('canvas'); c.width = 480; c.height = 270; c.getContext('2d').drawImage(im, 0, 0, 480, 270); w.poster = c.toDataURL('image/jpeg', 0.7); w.posterOf = src.length; const k = keepGet(); if (k.world && k.world.code === w.code) { k.world.poster = w.poster; k.world.posterOf = w.posterOf; keepSet(k); } } catch (e) { /* no picture: the player just stays empty */ } }; im.src = src; }
  const mkWorld = (w, forIdea, prev) => ({ for: forIdea, code: w.code, labels: w.labels, library: w.library || [], secs: w.secs || (prev && prev.secs) || 10, season: w.season || (prev && prev.season) || '', weather: w.weather || (prev && prev.weather) || '', sky: w.sky || (prev && prev.sky) || null });
  async function collect(rid) {
    const until = Date.now() + 10 * 60000; let lost = 0;
    while (Date.now() < until) {
      let p = null; try { const r = await fetch('/api/guide3d/result?rid=' + rid, { cache: 'no-store' }); if (r.ok) p = await r.json(); } catch (e) { /* offline for a moment */ }
      if (p && p.done) { if (p.done.code !== 200) throw new Error((p.done.body && p.done.body.error) || 'The 3D step failed.'); return p.done.body; }
      if (p && !p.known && ++lost > 6) throw new Error('The server restarted while it worked on the 3D scene. Try again.');
      await new Promise((r) => setTimeout(r, 1500));
    }
    throw new Error('The 3D scene took too long. Try again.');
  }
  async function paid(path, body, step, extra) {
    const rid = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    { const k = keepGet(); k.pend = { rid, step, at: Date.now(), ...(extra || {}) }; keepSet(k); }
    try {
      try { return await api(path, { ...body, rid }); }
      catch (e) { if (!/fetch|network|load failed|connection/i.test(e.message)) throw e; return await collect(rid); } // the connection dropped: the server still finishes it
    } finally { const k = keepGet(); if (k.pend && k.pend.rid === rid) { delete k.pend; keepSet(k); } }
  }
  async function resumed(p) { try { return await collect(p.rid); } finally { const k = keepGet(); if (k.pend && k.pend.rid === p.rid) { delete k.pend; keepSet(k); } } }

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
    // opening 3D stays light: the panel is drawn at once, the built-in valley is made only when a render or a film needs it (loadScene),
    // and a saved scene is only remembered here (its picture shows) and built when you press Render the 3D
    await resume3d();
    lastFilm();
  }
  // the player is kept for the live 3D view: finished films are in History. Only a film still being made when the page closed is waited for here
  async function lastFilm() {
    try {
      const r = await fetch('/api/guide3d/last').then((x) => (x.ok ? x.json() : {}));
      if (r.making && !busy.auto && !busy.film) { resumeFilm(r.making); return; }
    } catch (e) { /* no last film to show */ }
  }

  // a film that was still being made when the page closed (or the phone crashed): wait for it here, and block another render meanwhile, so nothing is paid twice or lost
  async function resumeFilm(id) {
    const log = $('#g3AutoLog'), out = $('#g3Out'), say = (t) => { if (log) log.innerHTML = '<p class="meta" role="status">' + esc(t) + '</p>'; };
    busy.film = true; refresh(); say('Your film is still being made…');
    try {
      for (;;) {
        const j = await api('/' + id);
        if (j.status === 'failed') throw new Error(j.error || 'The film failed.');
        if (j.status === 'done') { if (log) log.innerHTML = ''; film = id; showFilm(id); if (out) out.innerHTML = '<div class="g3-filmnote"><b>Your film is ready, playing above</b><span class="meta"><a href="/api/guide3d/' + id + '/final.mp4?download" download>Download</a></span></div>'; break; }
        say((j.step || 'Working') + '…'); await new Promise((x) => setTimeout(x, 4000));
      }
    } catch (e) { if (log) log.innerHTML = ''; err(e.message); }
    busy.film = false; refresh();
  }
  const PLAY = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>', PAUSE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>';
  function draw() {
    const sc = cfg.scenes.find((x) => !x.generic && x.id === 'dunes') || cfg.scenes[0];
    panel.innerHTML = `
      ${storyCtx ? `<div class="g3-storybar" id="g3StoryBar"><span><b>Part ${storyCtx.part}</b> of story <span class="mono">${esc(storyCtx.story)}</span><small>Continues the last part: same place, characters and look</small></span><button type="button" id="g3StoryNew">New story</button></div>` : ''}
      <section class="g3-step"><div class="g3-lab"><i>1</i>Script</div>
        <div class="g3-ideabox"><textarea id="g3Idea" rows="6" maxlength="300" placeholder="Describe the scene, e.g. a stormy dusk…" title="Say '5 sec' for a shorter film. Default is 10 sec." aria-label="Script"></textarea><button type="button" id="g3Dice" class="g3-dice" aria-label="Give me a random idea" title="Give me a random idea">${window.dice ? window.dice.markup() : '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8.5" cy="8.5" r="1.4" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/></svg>'}</button></div>
                <div class="g3-modes" id="g3Modes" role="radiogroup" aria-label="Make the film from">${MODES().map((m, i) => `<button type="button" role="radio" data-id="${m.id}" aria-checked="${i === 0}" aria-label="${esc(m.name + ': ' + m.desc)}" title="${esc(m.desc)}">${m.icon}<b>${esc(m.name)}</b></button>`).join('')}</div>
        <p class="g3-modenote meta" id="g3ModeNote" aria-live="polite">${esc(MODES()[0].desc)}</p>
        <div class="g3-rendrow"><button type="button" class="btn" id="g3Draw"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>Render the 3D</button></div>
        <div class="g3-scenebox" id="g3SceneBox" hidden><div class="actions g3-go g3-go2"><button class="btn primary" type="button" id="g3Render">Render the film</button></div></div></section>
      <div class="err" id="g3Err" style="display:none"></div>
      <div class="g3-out" id="g3Out" aria-live="polite"></div>
      <div class="g3-strip" id="g3Strip"></div>
      <section class="g3-step"><div class="g3-lab"><i>2</i>The 3D render</div>
        <div class="g3-stage" id="g3Stage"><canvas id="g3Canvas" width="1280" height="720" aria-label="3D guide animation: ${esc(sc.name)}"></canvas><div id="g3Tap" aria-label="Play or pause"></div><button type="button" class="g3-takebtn" id="g3TakesBtn" aria-label="Try 5 camera takes" title="Try 5 camera takes"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="13" height="10" rx="2"/><path d="m16 11 5-3v8l-5-3"/><path d="M6 4h7"/></svg></button><button type="button" class="g3-big" id="g3Big" aria-label="Play the 3D render"><svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg></button>
          <div class="g3-top"><span class="g3-shotname" id="g3Time">Low side tracking</span><button type="button" id="g3Play" aria-label="Play">${PLAY}</button></div>
          <div class="g3-ctl" id="g3Segs" role="group" aria-label="Camera shots"></div></div>
        <div class="g3-takes" id="g3Takes" hidden aria-live="polite"></div>
        <p class="meta g3-note" id="g3Rec" hidden aria-live="polite"></p>
        <p class="meta g3-note" id="g3Fail" hidden></p>
        <div class="g3-edit" id="g3SceneEdit"><label for="g3SceneText">Edit the 3D scene</label><textarea id="g3SceneText" maxlength="400" rows="2" placeholder="e.g. make it sunset, add a river"></textarea><button type="button" class="btn" id="g3SceneGo">Change the scene</button><p class="meta">The 3D scene is rewritten with your change. About three cents; drawing it stays free. Your words also go to the AI with the exact render, so the pictures and the film match it.</p></div></section>
      <section class="g3-step" id="g3CameoBox" hidden><div class="g3-lab"><i>3</i>Cameo</div><div class="g3-cameo" id="g3Cameo" role="radiogroup" aria-label="Cameo"></div></section>
      <div class="actions g3-go"><button class="btn primary" type="button" id="g3Auto">Make the film</button></div>
      <div class="g3-auto" id="g3AutoLog" aria-live="polite"></div>
      <section class="g3-step g3-review" id="g3Review" hidden><div class="g3-lab"><i>4</i>Pictures for your film <span class="meta">swipe to look, then accept</span></div><div class="g3-car" id="g3Car" role="region" aria-label="Pictures for the film" tabindex="0"></div><div class="g3-dots" id="g3CarDots" aria-hidden="true"></div><div class="actions g3-go"><button class="btn primary" type="button" id="g3Accept">Accept and make the film</button></div><div class="g3-redo"><button type="button" class="g3-link" id="g3Redo">Make new pictures</button></div></section>
`;
    $('#g3Big').onclick = () => (playing ? pause() : play());
    $('#g3Canvas').onclick = () => (playing ? pause() : play());
    $('#g3Tap').onclick = () => (playing ? pause() : play());
    document.querySelectorAll('#g3Cams button').forEach((b) => { b.onclick = () => pickCamera(b.dataset.id); });
    document.querySelectorAll('#g3Styles button').forEach((b) => { b.onclick = () => pickStyle(b.dataset.id); });
    document.querySelectorAll('#g3Modes button').forEach((b) => { b.onclick = () => { filmMode = b.dataset.id; const nt = $('#g3ModeNote'); if (nt) nt.textContent = (MODES().find((x) => x.id === filmMode) || {}).desc || ''; document.querySelectorAll('#g3Modes button').forEach((x) => x.setAttribute('aria-checked', String(x === b))); }; });
    $('#g3Play').onclick = () => (playing ? pause() : play());
    $('#g3Dice').onclick = roll;
    $('#g3Auto').onclick = go;
    $('#g3Draw').onclick = drawNow;
    const sn = $('#g3StoryNew'); if (sn) sn.onclick = () => { storyCtx = null; try { sessionStorage.removeItem('g3Next'); } catch (e) { /* no storage */ } const bar = $('#g3StoryBar'); if (bar) bar.remove(); };
    $('#g3SceneGo').onclick = editScene;
    $('#g3TakesBtn').onclick = makeTakes;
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
        const mod = await import('/guide3d/dunes.js'), breathe = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); /* one step a frame: taps and scrolling keep working */
        const canvas = $('#g3Canvas'); await breathe();
        const made = mod.createDunesScene(canvas, 1280, 720);
        for (const sh of mod.SHOTS) { await breathe(); made.renderFrame(sh.frame); guide[sh.id] = canvas.toDataURL('image/jpeg', 0.92); sh.url = guide[sh.id]; }
        scene3d = dunes3d = made;
        window.__g3Shots = window.__g3DunesShots = mod.SHOTS;
        grid(); show(10); refresh(); applyMood(true);
        { const st = $('#g3Stage'); if (st && !st.hasAttribute('data-shown')) st.setAttribute('data-blank', ''); } // the player stays empty until a render (or the last film)
      } catch (e) { fail('The 3D guide needs WebGL, and this browser could not start it (' + e.message + ').'); }
      loading = null;
    })();
    return loading;
  }

  const dunesCfg = () => cfg.scenes.find((x) => x.id === 'dunes') || cfg.scenes[0];
  const shots = () => (window.__g3Shots || []).map((s) => (kind === 'world' || camStyle !== 'auto' ? s : { ...s, label: (dunesCfg().shots.find((x) => x.id === s.id) || {}).label || s.label }));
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
  window.addEventListener('message', (e) => { const f = $('#g3Box'); if (!f || e.source !== f.contentWindow) return; const m = e.data || {}; const keys = m.type === 'error' ? ['ready', 'captured'] : [m.type]; keys.forEach((key) => (waiters[key] || []).splice(0).forEach((fn) => fn(m))); if (m.type === 'tick' && kind === 'world' && playing && scene3d) { curFrame = Math.max(0, Math.min(scene3d.FRAMES - 1, Math.floor(m.t * scene3d.FPS))); segs(); if (m.ended) pause(); const st = $('#g3Stage'); if (st) { if (!playing && curFrame >= scene3d.FRAMES - 2) st.setAttribute('data-idle', ''); else st.removeAttribute('data-idle'); } } if (m.type === 'fx') fxShow(m); });
  /* the 12 film passes landing one by one on the 3D render: a small bar on the stage, gone shortly after the last one */
  let fxHide = 0;
  const fxEl = () => { const st = $('#g3Stage'); if (!st) return null; let el = $('#g3Fx'); if (!el) { el = document.createElement('div'); el.id = 'g3Fx'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); el.innerHTML = '<span></span><b><i></i></b>'; st.appendChild(el); } return el; };
  /* the live status in the player's corner: what the 3D is doing right now (writing the scene, the vision check, a fix, loading models, drawing the shots, making the film).
     frac (0 to 1) draws a bar when the step can be measured; an empty text hides the chip a moment later, so one step handing to the next does not flicker */
  function g3Say(t, frac) {
    const el = fxEl(); if (!el) return; clearTimeout(fxHide);
    if (!t) { fxHide = setTimeout(() => { el.hidden = true; }, 700); return; }
    el.hidden = false; el.querySelector('span').textContent = String(t).replace(/…?$/, '…');
    const bar = el.querySelector('b'); bar.hidden = !(frac >= 0); if (frac >= 0) el.querySelector('i').style.width = Math.round(Math.min(1, frac) * 100) + '%';
  }
  const fxShow = (m) => {
    const el = fxEl(); if (!el) return;
    clearTimeout(fxHide); el.hidden = false; el.querySelector('b').hidden = false; const n = m.n || 12, i = Math.min(n, m.i || 0), off = Array.isArray(m.off) ? m.off : [], slow = Array.isArray(m.slow) ? m.slow : [];
    el.querySelector('i').style.width = (i / n * 100) + '%';
    el.querySelector('span').innerHTML = 'Film look ' + (m.done ? i - off.length - slow.length : i) + '/' + n + (m.done ? (off.length ? ' · ' + esc(off.join(', ')) + ' off on this device' : '') + (slow.length ? ' · ' + esc(slow.join(', ')) + ' off for speed' : '') : (m.name ? '<em> · ' + esc(m.name) + (m.ok === false ? ' (off on this device)' : '') + '</em>' : ''));
    if (m.done && m.fallback) el.querySelector('span').innerHTML = 'Pictures shown, this phone is too slow for the live view';
    if (m.done) { slideMode = !!m.fallback; slides(); fxHide = setTimeout(() => { el.hidden = true; }, off.length || slow.length || m.fallback ? 5000 : 1800); }
  };
  /* the weakest phones: instead of the live 3D view, the four pictures of the shots play as a slow slideshow, each easing in a little; making the film is the same */
  let slideMode = false, slideT = 0;
  function slides() {
    const st = $('#g3Stage'); let el = $('#g3Slides'); clearInterval(slideT);
    const urls = IDS.map((id) => guide[id]).filter(Boolean);
    if (!slideMode || !st || kind !== 'world' || !urls.length) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'g3Slides'; el.setAttribute('aria-hidden', 'true'); st.appendChild(el); }
    el.innerHTML = urls.map((u) => '<img alt="" src="' + u + '">').join(''); const ims = [...el.querySelectorAll('img')]; let k = 0;
    const show = () => { ims.forEach((im, i) => { im.classList.toggle('on', i === k); }); k = (k + 1) % ims.length; }; show(); slideT = setInterval(show, 3000);
  }
  const waitFor = (type, ms = 20000) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('The 3D scene took too long to start.')), ms); (waiters[type] = waiters[type] || []).push((m) => { clearTimeout(t); if (m.type === 'error') rej(new Error('The 3D scene could not run: ' + m.message)); else res(m); }); });
  function boxFrame() {
    const st = $('#g3Stage'); let f = $('#g3Box');
    if (!f) { f = document.createElement('iframe'); f.id = 'g3Box'; f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('title', '3D scene made for your idea'); f.__page = fetch('/guide3d/box.html').then((r) => { if (!r.ok) throw new Error('Could not load the 3D scene page.'); return r.text(); }).then((t) => { f.srcdoc = t; }); st.insertBefore(f, st.firstChild); }
    return f;
  }
  // camera styles (rig.js moves the camera the same way in the valley and in AI scenes); a new style redraws the four guide pictures, free
  let camStyle = 'auto', rigText = '';
  // the four shots sit at 10%, 35%, 60% and 85% of the scene (1, 3.5, 6, 8.5 s in a 10 s one); AI scenes run 10 to 30 s
  const secsOfScene = () => (scene3d && scene3d.FRAMES ? scene3d.FRAMES / 24 : 10), shotTs = (D = secsOfScene()) => [0.1, 0.35, 0.6, 0.85].map((x) => +(x * D).toFixed(2));
  const CAMF = [24, 84, 144, 204], IDS = ['s1', 's2', 's3', 's4'], camF = () => shotTs().map((x) => Math.round(x * 24));
  const camLabels = () => ((cfg.cameras || []).find((c) => c.id === camStyle) || {}).labels || null;
  // the cinematic shot library (rig.js) picks the four shots of an AI scene; takes 0 to 4 are five different sets. The take on show is what the pictures and the film follow:
  // its four shot names go to the server as the camera, so the AI is told each shot's angle, height, distance and move
  let takeShots = null, takeNow = 0, takes = [];
  const camOut = () => (kind === 'world' && takeShots && takeShots.length === 4 ? takeShots : camStyle);
  async function recapture() {
    const lab = camLabels();
    if (kind === 'world') {
      const f = $('#g3Box'); if (!f || !world) return;
      f.contentWindow.postMessage({ cmd: 'camera', style: camStyle, take: takeNow, t: curFrame / 24 }, '*');
      const got = waitFor('captured', 30000); f.contentWindow.postMessage({ cmd: 'capture', ts: shotTs() }, '*'); const c = await got;
      IDS.forEach((id, i) => { guide[id] = c.urls[i]; }); takeShots = c.shots || null; const lb = c.shots || lab;
      window.__g3Shots = IDS.map((id, i) => ({ id, frame: camF()[i], label: lb ? lb[i] : world.labels[i], url: guide[id] })); if (slideMode) slides();
    } else if (dunes3d) {
      dunes3d.setCamera(camStyle); const cv = $('#g3Canvas');
      window.__g3Shots = (window.__g3DunesShots || []).map((sh, i) => { const fr = camStyle === 'auto' ? sh.frame : CAMF[i]; dunes3d.renderFrame(fr); guide[sh.id] = cv.toDataURL('image/jpeg', 0.95); return { ...sh, frame: fr, label: lab ? lab[i] : sh.label, url: guide[sh.id] }; });
    }
    const sg = $('#g3Segs'); if (sg) sg.innerHTML = ''; segs(); show(curFrame);
  }
  // one style drives the 3D look, the picture prompt and the film prompt (the server builds all three from the same preset)
  let styleId = 'real';
  // continuing a story from History: all its parts share one story value and a part number
  let storyCtx = null; try { const n = JSON.parse(sessionStorage.getItem('g3Next') || 'null'); if (n && /^ST-[0-9A-F]{8}$/.test(n.story)) storyCtx = { story: n.story, part: Math.max(2, Number(n.part) || 2), prev: String(n.idea || '').slice(0, 300) }; } catch (e) { /* no storage */ }
  const storyBody = () => (storyCtx ? { story: storyCtx.story, part: storyCtx.part } : {});
  let sceneNote = '';
  // the look is cinematic unless the idea (or a scene note) names another one
  const curStyle = () => { const t = (($('#g3Idea') || {}).value || '') + ' ' + sceneNote; return /\b(anime|manga|cel[- ]?shad\w*)\b/i.test(t) ? 'anime' : /\b(ps2|ps1|playstation|retro (?:video )?game|low[- ]?poly)\b/i.test(t) ? 'ps2' : /\b(horror|scary|creepy|haunted|nightmare)\b/i.test(t) ? 'horror' : /\b(fantasy|magical|dragon|elves?|wizard|enchanted)\b/i.test(t) ? 'fantasy' : styleId; };
  const lookOf = () => ((cfg.styles || []).find((c) => c.id === curStyle()) || {}).look || null;
  const sendLook = (t) => { const f = $('#g3Box'); if (f && f.contentWindow) f.contentWindow.postMessage({ cmd: 'style', look: lookOf(), t: t || 0 }, '*'); };
  async function pickStyle(id) {
    if (busy.auto || busy.film || busy.scene) return; styleId = id; err('');
    document.querySelectorAll('#g3Styles button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.id === id)));
    pause(); if (reviewReady || Object.keys(stills).length) hideReview();
    if (kind === 'world') { try { const got = waitFor('styled', 15000); sendLook(0); await got; await recapture(); } catch (e) { err(e.message); } }
  }
  // the whole 10 second guide animation as an MP4 (24 fps), made from the frames the page already draws; free, nothing leaves the machine except to our own server
  // draws the guide animation (the first secs seconds) frame by frame, has the server join it into an MP4, and returns its id
  // whole: the full 10 second guide is fitted into the film's length, so all four camera shots are in it however short the film is
  // phones draw 6 frames at a time with a breath between batches (24 at once can run a phone out of memory and crash the page); a batch that fails is tried
  // again, and an export cut off by a crash or reload carries on from the frames the server already has instead of starting over
  async function makeGuideFile(secs, say, whole, still) {
    if (recP && !still) { recGen++; try { await recP; } catch (e) {} } /* the film needs the 3D view: a free MP4 still being made stops first */
    const phone = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || innerWidth < 800, batch = phone ? 6 : 24;
    const FR = (scene3d && scene3d.FRAMES) || 240, total = Math.min(FR, Math.round(secs * 24)), at = (i) => (whole && total > 1 ? Math.round(i * (FR - 1) / (total - 1)) : i);
    const key = [kind, world && world.code ? world.code.length + ':' + world.code.slice(-200) : (sceneId ? sceneId() : ''), secs, !!whole, camStyle, curStyle()].join('|');
    let saved = null; try { saved = JSON.parse(localStorage.getItem('g3Export') || 'null'); } catch (e) {}
    let sid = saved && saved.key === key && /^[a-f0-9]{12}$/.test(saved.sid) ? saved.sid : null, start = 0;
    if (sid) { try { const st = await api('/export', { sid, status: true }); start = Math.min(total, Math.floor((st.have || 0) / batch) * batch); } catch (e) { sid = null; } }
    if (!sid) sid = [...crypto.getRandomValues(new Uint8Array(6))].map((x) => x.toString(16).padStart(2, '0')).join('');
    try { localStorage.setItem('g3Export', JSON.stringify({ key, sid })); } catch (e) {}
    const pauseFor = (ms) => new Promise((x) => setTimeout(x, ms));
    for (let i = start; i < total; i += batch) {
      if (still && !still()) throw Object.assign(new Error('stopped'), { stopped: true });
      say('Drawing ' + Math.round((i / total) * 100) + '%');
      const n = Math.min(batch, total - i);
      for (let tries = 0; ; tries++) {
        try {
          let frames = [];
          if (kind === 'world') { const f = $('#g3Box'), got = waitFor('captured', 60000); f.contentWindow.postMessage({ cmd: 'capture', video: true, ts: Array.from({ length: n }, (_, j) => at(i + j) / 24) }, '*'); const c = await got; if (c.type === 'error') throw new Error(c.message || 'The 3D view stopped.'); frames = c.urls; }
          else { const cv = $('#g3Canvas'); for (let j = 0; j < n; j++) { scene3d.renderFrame(at(i + j)); frames.push(cv.toDataURL('image/jpeg', 0.88)); } }
          await api('/export', { sid, index: i, frames }); if (say.frame) say.frame(frames[frames.length - 1]); frames = null; break;
        } catch (e) { if (tries >= 3) throw e; say('The phone needed a moment, carrying on…'); await pauseFor(1500 * (tries + 1)); }
      }
      if (phone) await pauseFor(120); /* a breath for the phone's graphics and memory */
    }
    say('Joining…'); const r = await api('/export', { sid, done: true });
    try { localStorage.removeItem('g3Export'); } catch (e) {}
    return { sid, url: r.url };
  }
  let filmMode = 'pictures';
  // film straight from the guide video: no pictures to make, the whole 3D animation goes to the video model as a reference video
  async function guideFilm() {
    err(''); seconds = askedSeconds();
    if (!(await ensureScene())) return; unblank();
    const gm = (cfg.guideModels || []).find((x) => x.id === filmMode); if (!gm) { err('That film mode is not available. Restart the server and reload the page.'); return; }
    const total = gm.perSecond * seconds;
    const ok = await S.confirmSpend({ title: 'Make the film from the guide video?', total, rows: [['Film', gm.name + ', ' + seconds + ' seconds (about ' + money(total) + ')']], note: gm.note + ' The guide video is sent to the film model; there are no pictures to approve first.' });
    if (!ok) return;
    const log = $('#g3AutoLog'), out = $('#g3Out'); hideReview(); hideFilm(); out.innerHTML = '';
    busy.film = true; refresh(); let finished = false; const say = (t) => { log.innerHTML = '<p class="meta" role="status">' + esc(t) + '</p>'; g3Say(t); };
    try {
      pause(); const g = await makeGuideFile(seconds, say);
      say('Sending the guide video…');
      const r = await api('/video', { ...storyBody(), guide: g.sid, model: filmMode, seconds, idea: ideaText(), style: curStyle(), camera: camOut() });
      film = r.id;
      for (;;) {
        await new Promise((x) => setTimeout(x, 4000));
        const j = await api('/' + film);
        if (j.status === 'failed') throw new Error(j.error || 'The film failed.');
        if (j.status === 'done') { finished = true; log.innerHTML = ''; showFilm(film); out.innerHTML = `<div class="g3-filmnote"><b>Your film is ready, playing above</b><span class="meta"><a href="/api/guide3d/${film}/final.mp4?download" download>Download</a>${j.cost ? ' · cost ' + money(j.cost) : ''}</span></div>`; break; }
        say((j.step || 'Working') + '…');
      }
    } catch (e) { log.innerHTML = ''; err(e.message); }
    busy.film = false; refresh(); g3Say(''); return finished;
  }
  async function pickCamera(id) {
    if (busy.auto || busy.film || busy.scene) return; camStyle = id; err('');
    document.querySelectorAll('#g3Cams button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.id === id)));
    pause(); if (reviewReady || Object.keys(stills).length) hideReview(); await stopRec(); hideFilm();
    g3Say('Drawing the 4 shots with the new camera'); try { await loadScene(); await recapture(); } catch (e) { err(e.message); } g3Say('');
  }
  async function useWorld(w) {
    const st = $('#g3Stage'), f = boxFrame(), D = Math.max(4, Math.min(30, Math.round(Number(w.secs) || 10))); pause();
    await new Promise((res, rej) => { if (f.__loaded) return res(); f.addEventListener('load', () => { f.__loaded = true; res(); }, { once: true }); f.__page.catch(rej); });
    if (!f.__inited) { const [three, core] = await Promise.all(['/vendor/three/three.module.js', '/vendor/three/three.core.js'].map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error('Could not load Three.js.'); return r.text(); }))); if (!rigText) rigText = await fetch('/guide3d/rig.js').then((r) => r.text()); const [gltf, skel, bgu] = await Promise.all(['loaders/GLTFLoader.js', 'utils/SkeletonUtils.js', 'utils/BufferGeometryUtils.js'].map((u) => fetch('/vendor/three/addons/' + u).then((r) => { if (!r.ok) throw new Error('Could not load the model reader.'); return r.text(); }))); const ini = waitFor('inited'); f.contentWindow.postMessage({ cmd: 'init', three, core, rig: rigText, addons: { gltf, skel, bgu } }, '*'); await ini; f.__inited = true; }
    // the ready-made models the scene asks for (K.model('name')) are fetched here and handed to the frame
    const cat = [...(cfg.models3d || []), ...(w.library || [])], names = [...new Set([...String(w.code).matchAll(/K\.model\(\s*["']([\w-]+)["']/g)].map((x) => x[1]))].filter((n) => cat.some((c) => c.name === n)).slice(0, 16), models = {};
    let got = 0; if (names.length) g3Say('Loading ' + names.length + ' models', 0);
    await Promise.all(names.map(async (n) => { const c = cat.find((x) => x.name === n); try { const r = await fetch(c.url || '/models/' + c.dir + '/' + n + '.glb'); /* library models (lib-...) come from the CC0 asset site */ if (r.ok) models[n] = await r.arrayBuffer(); } catch (e) { /* the frame shows a grey box for a missing model */ } got++; g3Say('Loading models ' + got + '/' + names.length, got / names.length); }));
    let sky = null; if (w.sky && w.sky.url) { g3Say('Lighting with a real sky'); try { const r = await fetch(w.sky.url); if (r.ok) sky = await r.arrayBuffer(); } catch (e) { /* the plain gradient light is used */ } } /* a photographed sky (about 1.3 MB) lights the scene: paint and metal reflect a real sky */
    g3Say('Building the scene'); const ready = waitFor('ready', 40000); f.contentWindow.postMessage({ cmd: 'load', code: w.code, catalog: cat, models, sky, skyName: w.sky ? w.sky.name : '', secs: D, season: w.season || '', weather: w.weather || '' }, '*'); await ready;
    f.contentWindow.postMessage({ cmd: 'style', look: lookOf(), t: 0 }, '*');
    f.contentWindow.postMessage({ cmd: 'camera', style: camStyle, t: 0 }, '*');
    g3Say('Drawing the 4 shots'); const shot = waitFor('captured', 30000); f.contentWindow.postMessage({ cmd: 'capture', ts: shotTs(D) }, '*'); const c = await shot; const lab = c.shots || camLabels(); g3Say('');
    takeShots = c.shots || null; takeNow = 0; takes = []; { const pn = $('#g3Takes'); if (pn) { pn.hidden = true; pn.innerHTML = ''; } }
    ['s1', 's2', 's3', 's4'].forEach((id, i) => { guide[id] = c.urls[i]; });
    window.__g3Shots = ['s1', 's2', 's3', 's4'].map((id, i) => ({ id, frame: Math.round(shotTs(D)[i] * 24), label: lab ? lab[i] : w.labels[i], url: guide[id] }));
    scene3d = { FPS: 24, FRAMES: D * 24, renderFrame: (i) => f.contentWindow.postMessage({ cmd: 'seek', t: i / 24 }, '*'), setMood() {}, moods: [] };
    kind = 'world'; st.setAttribute('data-world', '1'); drawCameos(); show(0);
  }
  // "Try 5 camera takes": the scene is drawn five times, each with its own four shots from the library, side by side; the one you tap is the one the film follows. Free, in the browser.
  async function makeTakes() {
    if (kind !== 'world' || busy.scene || busy.auto || busy.film) return; const f = boxFrame(), pn = $('#g3Takes'), btn = $('#g3TakesBtn'); if (!f || !pn) return;
    if (takes.length === 5 && pn.innerHTML) { pn.hidden = !pn.hidden; return; } /* drawn already: the button just shows or hides them */
    busy.scene = true; refresh(); btn.disabled = true; err(''); pause(); takes = [];
    try {
      for (let i = 0; i < 5; i++) {
        g3Say('Drawing take ' + (i + 1) + ' of 5', i / 5); f.contentWindow.postMessage({ cmd: 'camera', style: 'auto', take: i, t: 0 }, '*');
        const got = waitFor('captured', 30000); f.contentWindow.postMessage({ cmd: 'capture', ts: shotTs() }, '*'); const c = await got;
        takes.push({ i, urls: c.urls, shots: c.shots || [] });
      }
      g3Say('Back to your take', 1); await recapture(); show(curFrame || 0);
      pn.innerHTML = '<h4>Pick a take</h4>' + takes.map((k) => '<button type="button" class="g3-take" data-take="' + k.i + '" aria-pressed="' + (k.i === takeNow) + '" aria-label="Take ' + (k.i + 1) + '"><span>' + (k.i + 1) + '</span>' + k.urls.map((u, j) => '<img src="' + u + '" alt="" title="' + esc(k.shots[j] || '') + '">').join('') + '</button>').join(''); /* simple: four small pictures a take and its number; the shot names still go to the AI */
      pn.hidden = false; pn.querySelectorAll('.g3-take').forEach((b) => { b.onclick = () => chooseTake(Number(b.dataset.take)); });
      pn.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'nearest' });
    } catch (e) { err(e.message); }
    busy.scene = false; btn.disabled = false; refresh(); g3Say('');
  }
  async function chooseTake(i) {
    if (busy.scene || busy.auto || busy.film || kind !== 'world') return; takeNow = i; err('');
    pause(); if (reviewReady || Object.keys(stills).length) hideReview(); await stopRec(); hideFilm();
    document.querySelectorAll('#g3Takes .g3-take').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.take) === i)));
    { const pn = $('#g3Takes'); if (pn) pn.hidden = true; } /* picked: out of the way */
    busy.scene = true; refresh(); g3Say('Drawing take ' + (i + 1)); try { await recapture(); unblank(); show(0); } catch (e) { err(e.message); } busy.scene = false; refresh(); g3Say('');
    const st = $('#g3Stage'); if (st) st.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' });
  }
  function useDunes() {
    if (kind === 'dunes' || !dunes3d) return;
    kind = 'dunes'; const st = $('#g3Stage'); if (st) st.removeAttribute('data-world'); pause(); scene3d = dunes3d;
    dunes3d.setCamera(camStyle); window.__g3Shots = (window.__g3DunesShots || window.__g3Shots); applyMood(true); drawCameos(); recapture();
  }
  // the right 3D scene for the idea: the built-in horse valley for horse and desert ideas (free, instant), otherwise one written by AI (a few cents, asked first)
  // a fill grows inside the "Render the 3D" button while it works: it eases towards 92% over the expected time and snaps to full when done
  let fillT = 0;
  function fillStart(ms) {
    const b = $('#g3Draw'); if (!b) return; clearInterval(fillT); const t0 = Date.now(), tau = Math.max(800, ms / 2.5);
    b.setAttribute('data-fill', ''); b.style.setProperty('--fill', '4%');
    fillT = setInterval(() => b.style.setProperty('--fill', (92 * (1 - Math.exp(-(Date.now() - t0) / tau))).toFixed(1) + '%'), 250);
  }
  function fillEnd(ok) {
    const b = $('#g3Draw'); clearInterval(fillT); if (!b) return;
    if (!ok) { b.removeAttribute('data-fill'); b.style.setProperty('--fill', '0%'); return; }
    b.style.setProperty('--fill', '100%'); setTimeout(() => { if (!fillT || true) { b.removeAttribute('data-fill'); b.style.setProperty('--fill', '0%'); } }, 700);
  }
  // after the render a vision model looks at the four shots. A clear fault (a train with no wagons, an animal nobody can see) gets ONE automatic fix: the scene writer is told what is wrong
  // and the scene is drawn again; the fixed scene is kept only when a second look finds fewer faults, otherwise the first scene stays. It never blocks and never loops.
  // after the 3D render: a vision model scores the four shots and names clear faults, the writer fixes them, and that repeats (at most
  // cfg.fixRounds fixes). A fixed scene is kept only when its look is better (fewer faults, then a higher score); a round that makes it
  // worse ends the checking and the better scene stays. It ends at once when a look finds no fault and scores cfg.goodScore or more.
  // from: a step that was still running when the page was reloaded (a look or a fix): its answer is collected and the checking goes on from there
  async function reviewWorld(label, from) {
    const rounds = cfg.fixRounds || 2, good = cfg.goodScore || 8;
    const done = (x) => !!x && (!!x.unchecked || (x.ok === true && (x.score == null || x.score >= good)));
    const better = (a, b) => { const n = (x) => (x && x.problems ? x.problems.length : 9), s = (x) => (x && x.score != null ? x.score : 5); return n(a) !== n(b) ? n(a) < n(b) : s(a) > s(b); };
    const look = (w, extra) => paid('/review', { idea: w.for, images: ['s1', 's2', 's3', 's4'].map((id) => guide[id]).filter(Boolean), models: w.library || [] }, 'look', extra);
    const fixWords = (lk) => 'Fix these faults seen in the rendered pictures and keep everything else exactly as it is: ' + ((lk && lk.problems && lk.problems.length) ? lk.problems.join('; ') : 'make it look more finished: real materials on every surface, the main subject clear and well lit') + '.';
    let base = world, shown = world, step = from ? String(from.step || '').replace(/\d$/, '') : '', r = from ? Number(from.r) || 0 : 0, baseLook = (from && from.baseLook) || null, next = from && from.next ? from.next : null;
    if (from && from.step === 'look2' && !next) step = ''; /* a reload from before the rounds: start the checking again */
    try {
      if (!baseLook && step !== 'fix' && !(step === 'look' && next)) { label('Checking the 3D scene…'); baseLook = step === 'look' ? await resumed(from) : await look(base, { r }); step = ''; }
      while (step === 'fix' || (step === 'look' && next) || (!done(baseLook) && r < rounds)) {
        if (!next) { label('Fixing the 3D scene…'); const w2 = step === 'fix' ? await resumed(from) : await paid('/world', { idea: base.for, style: curStyle(), edit: fixWords(baseLook), code: base.code, secs: base.secs }, 'fix', { r, baseLook }); step = ''; next = mkWorld(w2, base.for, base); }
        await useWorld(next); shown = next;
        label('Checking the fixed scene…');
        const lk = step === 'look' ? await resumed(from) : await look(next, { r, baseLook, next }); step = ''; r++;
        if (!better(lk, baseLook)) { await useWorld(base); shown = base; break; } /* this round made it worse: the better scene stays */
        world = base = next; keepWorld(); baseLook = lk; next = null;
      }
    } catch (e) { if (shown !== world) { try { await useWorld(world); } catch (x) { /* the scene on show stays */ } } }
  }
  // a new scene that stops with an error while it runs: the writer gets the error and fixes it once (the error counts as the first fault)
  async function useOrRepair(label) {
    try { await useWorld(world); return; } catch (e) {
      const why = String((e && e.message) || e || 'unknown error').slice(0, 300); if (label) label('Fixing an error in the 3D scene…');
      const w2 = await paid('/world', { idea: world.for, style: curStyle(), edit: 'The scene stopped with this error while it ran; fix it and keep everything else exactly as it is: ' + why, code: world.code, secs: world.secs }, 'repair', {});
      world = mkWorld(w2, world.for, world); await useWorld(world);
    }
  }
  const sayStep = (d) => (t) => { if (d) d.lastChild.textContent = t; g3Say(t.replace('Checking the 3D scene', 'Vision check: looking at the 4 shots').replace('Fixing the 3D scene', 'Fixing what the check found').replace('Checking the fixed scene', 'Vision check: the fixed scene')); };
  // on opening 3D mode: the idea, the scene and any paid step still running come back from this device (free; a running step is collected, not paid again)
  let resumedOnce = false;
  async function resume3d() {
    if (resumedOnce) return; resumedOnce = true;
    const k = keepGet(); // the idea itself is kept by the shared script box (story-script.js)
    let p = k.pend || null; if (p && !(Date.now() - p.at < 20 * 60000 && p.rid)) { delete k.pend; keepSet(k); p = null; }
    if (!p && !(k.world && k.world.code)) return;
    if (busy.scene || busy.auto || busy.film) return;
    busy.scene = true; refresh(); const d = $('#g3Draw'), dt = d ? d.lastChild.textContent : '', say = sayStep(d);
    try {
      if (k.world && k.world.code) world = k.world;
      if (p && p.step === 'build') { say('Picking up the 3D scene…'); const w = await resumed(p); world = mkWorld(w, p.idea || idea()); await useOrRepair(say); keepWorld(); await reviewWorld(say); }
      else if (p && p.step === 'repair' && world) { say('Picking up the 3D scene…'); const w = await resumed(p); world = mkWorld(w, world.for, world); await useWorld(world); keepWorld(); await reviewWorld(say); }
      else if (p && p.step === 'edit') { say('Picking up your scene change…'); const w = await resumed(p); world = mkWorld(w, idea(), world); await useWorld(world); keepWorld(); }
      else if (p && world) { g3Say('Loading the 3D scene'); await useWorld(world); await reviewWorld(say, p); }
      else if (world) { showPoster(world); return; } /* built when you press Render the 3D (ensureScene): opening stays instant */
      if (kind === 'world') { unblank(); applyMood(true); pause(); looping = false; curFrame = 0; show(0); }
    } catch (e) { err(e.message); }
    finally { busy.scene = false; if (d) d.lastChild.textContent = dt; refresh(); g3Say(''); }
  }
  async function ensureScene() {
    await loadScene(); if (!scene3d) return false;
    if (!needsWorld()) { useDunes(); return true; }
    if (world && world.for === idea()) { if (kind !== 'world') { await useWorld(world); keepWorld(); /* its picture is saved for the next opening */ } return true; }
    const ok = await S.confirmSpend({ title: 'Build a 3D scene for your idea?', total: (cfg.worldCost || 0.08) * (1 + (cfg.fixRounds || 2)) + (cfg.reviewCost || 0.01) * (1 + (cfg.fixRounds || 2)), rows: [['3D scene', 'An AI writes a 3D scene for: ' + idea().slice(0, 70)], ['Check and fix', 'It scores the four shots and, when it sees a fault or a plain look, fixes the scene up to twice, keeping the best']], note: 'About nine cents when the first look is happy, at most about 27 cents when it fixes the scene twice. You pay only for what it uses. The scene is drawn free in your browser.' });
    if (!ok) return false;
    fillStart(45000);
    busy.scene = true; refresh(); const d = $('#g3Draw'), dt = d ? d.lastChild.textContent : ''; if (d) d.lastChild.textContent = 'Building the 3D scene…'; g3Say('Writing the 3D scene');
    try { const w = await paid('/world', { idea: idea(), style: curStyle() }, 'build', { idea: idea() }); world = mkWorld(w, idea()); await useOrRepair(sayStep(d)); keepWorld(); await reviewWorld(sayStep(d)); return true; }
    catch (e) { err(e.message); return false; }
    finally { busy.scene = false; if (d) d.lastChild.textContent = dt; refresh(); g3Say(''); }
  }
  // "Render the 3D": the Three.js animation for this story plays from the start (free, nothing is sent)
  function unblank() { const st = $('#g3Stage'); if (st) { st.setAttribute('data-shown', ''); st.removeAttribute('data-blank'); st.style.backgroundImage = ''; } }
  // the saved scene's first shot, small, shown in the empty player until it is built again
  function showPoster(w) { const st = $('#g3Stage'); if (st && w && typeof w.poster === 'string' && /^data:image\/jpeg;base64,/.test(w.poster) && !st.hasAttribute('data-shown')) { st.setAttribute('data-blank', ''); st.style.backgroundImage = 'url("' + w.poster + '")'; st.style.backgroundSize = 'cover'; st.style.backgroundPosition = 'center'; } }
  // change the 3D scene by words (the block is a fox, add a river…): the writer gets the current scene code and the change
  async function editScene() {
    if (busy.scene || busy.auto || busy.film || editing) return; err('');
    const t = $('#g3SceneText'), ask = (t.value || '').trim(); if (ask.length < 3) { err('Say what to change first.'); return; }
    await loadScene(); if (!scene3d) return;
    const have = world && world.code && world.for === idea(), base = idea() || 'a short cinematic scene';
    const ok = await S.confirmSpend({ title: 'Change the 3D scene?', total: cfg.worldCost || 0.03, rows: [['Change', ask.slice(0, 90)]], note: 'An AI rewrites the 3D scene with your change. About three cents.' });
    if (!ok) return;
    busy.scene = true; refresh(); const btn = $('#g3SceneGo'), label = btn.textContent; btn.disabled = true; btn.textContent = 'Changing the scene…'; g3Say('Rewriting the scene with your change');
    let good = false;
    try {
      const body = have ? { idea: base, style: curStyle(), edit: ask, code: world.code, secs: world.secs } : { idea: base + '. ' + ask, style: curStyle() };
      const w = await paid('/world', body, 'edit'); await stopRec(); world = mkWorld(w, idea(), world); hideFilm(); await useWorld(world); keepWorld(); unblank(); applyMood(true); pause(); looping = false; curFrame = 0; show(0); good = true; sceneNote = (sceneNote ? sceneNote + '; ' : '') + ask; sceneNote = sceneNote.slice(-380); t.value = '';
    } catch (e) { err(e.message); }
    busy.scene = false; btn.disabled = false; btn.textContent = label; refresh(); g3Say('');
  }
  async function drawNow() {
    let good = false;
    try {
      if (!needsWorld() || (world && world.for === idea())) fillStart(2500);
      await stopRec(); await loadScene(); if (!scene3d) return; hideFilm(); if (!(await ensureScene())) return; unblank(); applyMood(true); pause(); looping = false; curFrame = 0; show(0); good = true;
      const st = $('#g3Stage'); if (st) st.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' });
    } finally { fillEnd(good); }
  }
  function play() { if (!scene3d) return; playing = true; { const pb = $('#g3Play'); pb.innerHTML = PAUSE; pb.setAttribute('aria-label', 'Pause'); } const st = $('#g3Stage'); if (st) st.setAttribute('data-playing', ''); const from = curFrame >= scene3d.FRAMES - 1 ? 0 : curFrame; if (kind === 'world') { const f = $('#g3Box'); if (f && f.contentWindow) f.contentWindow.postMessage({ cmd: 'play', t: from / scene3d.FPS, loop: looping }, '*'); return; } /* the frame runs its own loop: smooth time, paced for phones */ t0 = performance.now() - (from / scene3d.FPS) * 1000; const tick = () => { if (!playing) return; const f = Math.floor(((performance.now() - t0) / 1000) * scene3d.FPS); if (f >= scene3d.FRAMES) { if (looping) { t0 = performance.now(); show(0); raf = requestAnimationFrame(tick); return; } show(scene3d.FRAMES - 1); pause(); return; } show(f); raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); }
  function pause() { const wasPlaying = playing; playing = false; cancelAnimationFrame(raf); if (wasPlaying && kind === 'world') { const f = $('#g3Box'); if (f && f.contentWindow) f.contentWindow.postMessage({ cmd: 'pause' }, '*'); } const st = $('#g3Stage'); if (st) st.removeAttribute('data-playing'); const b = $('#g3Play'); if (b) { b.innerHTML = PLAY; b.setAttribute('aria-label', 'Play'); } }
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
    try { cameo = { id: p.id, name: p.name, desc: p.desc || '', images: await Promise.all(urls.map(toData)) }; } catch (e) { cameo = null; err('Could not load that persona\'s pictures.'); }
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
  // what the user told the scene editor (e.g. "the block is a fox in a jungle") also goes to every picture and film prompt, next to the exact 3D render
  const ideaText = () => { const b = better.for && better.for === idea() ? better.text : idea(); const withNote = sceneNote ? (b ? b + ' ' : '') + 'Note about the 3D reference (its simple shapes are stand-ins): ' + sceneNote : b; return storyCtx && storyCtx.prev ? (withNote ? withNote + ' ' : '') + 'This is part ' + storyCtx.part + ' of one story and continues the previous part (' + storyCtx.prev + '). Keep the same place, characters and look.' : withNote; };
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
    const ta = $('#g3Idea'); if (ta) { ta.maxLength = written ? 900 : 300; ta.style.height = '36px'; ta.style.height = Math.min(ta.scrollHeight, 340) + 'px'; }
    const sb = $('#g3SceneBox'); if (sb) sb.hidden = !sceneOn(); const rg = $('#g3Again'); if (rg) rg.hidden = !sceneOn();
    const bx1 = document.querySelector('#g3Panel .g3-ideabox'); if (bx1) bx1.classList.toggle('wrote', sceneOn());
    const bt = $('#g3Send'); if (bt && !bt.dataset.done) bt.hidden = !write; // only while there is an idea to turn into a scene; the big button below makes the film
    const goRow = document.querySelector('#g3Panel > .g3-go:not(.g3-go2)'); if (goRow) goRow.hidden = sceneOn();
    const a = $('#g3Auto'); if (a && !busy.auto && !busy.film && !busy.scene) a.textContent = 'Make the film';
  }
  const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // saved ideas: used only when the AI cannot be reached
  const IDEAS = ['A stormy dusk, the rider races to reach the village before the sandstorm','Night under a huge moon, the rider crosses the silver dunes slowly, breath steaming','A rider chases the last light across the desert, dust glowing behind the horse','A steam train crosses a snowy mountain bridge at dawn, smoke curling into the pink sky','A small fishing boat rides huge waves toward a lighthouse in a storm at night','A lone astronaut walks across a red dusty planet while two moons rise','A wolf runs through a misty pine forest at first light, breath steaming in the cold','A tiny robot wanders a neon rainy city street and finds one flower','A sailing ship glides through icebergs under green northern lights','A hot air balloon drifts over a patchwork valley at golden hour','A race car speeds along a cliff road by the sea at sunset','A whale rises from calm water beside a small boat in the morning mist','A knight in armour climbs a long stone stair up to a castle above the clouds','A cyclist rides through a field of sunflowers while a storm builds behind','A cable car crosses a deep glacier valley as the sun comes up','A fox leaps through deep snow in a quiet moonlit forest'];
  let lastIdea = -1, rolling = false; const recentIdeas = [];
  // the dice: an idea the AI invented (in batches, a fraction of a cent), never like the ones handed out lately; the saved ideas are only used when the AI cannot be reached
  async function roll() {
    const t = $('#g3Idea'), b = $('#g3Dice'); if (!t || rolling) return; rolling = true; err('');
    if (b && window.dice) window.dice.start(b);
    let text = '';
    try { const r = await Promise.race([api('/idea', { recent: recentIdeas }), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 9000))]); text = r && r.idea ? String(r.idea) : ''; } catch (e) { text = ''; }
    if (!text) { let i; do { i = Math.floor(Math.random() * IDEAS.length); } while (i === lastIdea && IDEAS.length > 1); lastIdea = i; text = IDEAS[i]; }
    recentIdeas.push(text); if (recentIdeas.length > 30) recentIdeas.shift();
    written = false; seed = ''; t.value = text; t.dispatchEvent(new Event('input', { bubbles: true })); t.focus();
    clearTimeout(moodTimer); moodTimer = setTimeout(() => applyMood(), 50);
    if (b && window.dice) window.dice.stop(b); rolling = false;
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
      const head = cur < 0 ? 'Getting ready' : all[cur] === 'film' ? 'Making your film' : 'Picture ' + (cur + 1) + ' of ' + ids2.length + ' · ' + L(all[cur]); g3Say(head, pct / 100);
      // one card per picture: the 3D frame it is made from, a light passing over it while it is being made, then the finished picture. Cards are updated in place, so nothing flickers
      let box = log.querySelector('.g3-prog');
      if (!box) {
        log.innerHTML = '<div class="g3-prog"><div class="g3-prog-top" role="status"><b></b><span></span></div><div class="g3-pbar"><i></i></div><ol class="g3-cards">' + all.map((k, n) => '<li data-k="' + esc(k) + '"><img alt="" hidden><em>' + (k === 'film' ? '' : n + 1) + '</em><div><b>' + esc(k === 'film' ? 'Your film' : L(k)) + '</b><small></small></div></li>').join('') + '</ol></div>';
        box = log.querySelector('.g3-prog');
      }
      box.dataset.now = head + ' · ' + pct + '%'; box.querySelector('.g3-prog-top b').textContent = prog.film ? 'Making your film' : 'Making your pictures'; box.querySelector('.g3-prog-top span').textContent = pct + '%'; box.querySelector('.g3-pbar i').style.width = pct + '%';
      const checking = /checking/i.test(t), again = /again/i.test(t);
      box.querySelectorAll('.g3-cards li').forEach((li) => {
        const k = li.dataset.k, st = prog[k] || 'wait', made = stills[k] && stills[k].image, src = made || (k !== 'film' && guide[k]) || '', im = li.querySelector('img');
        li.dataset.s = st; li.toggleAttribute('data-made', !!made);
        if (src && im.getAttribute('src') !== src) { im.src = src; im.hidden = false; }
        li.querySelector('small').textContent = st === 'done' ? 'Ready' : st !== 'work' ? (k === 'film' ? 'After you accept' : 'Waiting') : k === 'film' ? 'Making it now' : checking ? 'Checking it' : again ? 'Making it again' : 'Making it now';
        li.querySelector('em').textContent = st === 'done' ? '\u2713' : k === 'film' ? '\u25B6' : String(all.indexOf(k) + 1);
      });
  };
  let reviewReady = false;
  function hideReview() { reviewReady = false; Object.keys(stills).forEach((id) => delete stills[id]); grid(); const r = $('#g3Review'); if (r) r.hidden = true; }
  async function autoAll() {
    if (filmMode !== 'pictures') return guideFilm();
    err(''); seconds = askedSeconds();
    if (!(await ensureScene())) return; unblank();
    const a = autoEstimate(), ids = need(), log = $('#g3AutoLog'), prog = {}, say = mkSay(prog, log);
    const pics = ids.length * (cfg.stillCost + (cfg.checkCost || 0));
    const ok = await S.confirmSpend({ title: 'Make the pictures?', total: pics, rows: [['Pictures', `${ids.length} detailed pictures, each checked (about ${money(cfg.stillCost)} each)`]], note: `You look at them first. A picture that shows two horses or a bad shape is redone once, at most ${money(a.redo)} more. The ${seconds} s film (about ${money(a.total - pics)}) is only made after you accept the pictures.` });
    if (!ok) return;
    hideReview(); hideFilm(); $('#g3Out').innerHTML = '';
    busy.auto = true; refresh(); applyMood(true); looping = true; if (scene3d && !playing) play(); { const lg = $('#g3AutoLog'); if (lg) lg.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' }); } const goBtn = $('#g3Auto'), goTxt = goBtn.textContent; goBtn.textContent = 'Working…';
    try {
      if (idea()) { say('Making your idea richer…'); await improveIdea(); }
      // the close picture is made first because it shows the character best; every other picture is then drawn and checked against it
      const order = ids.includes('s2') ? ['s2', ...ids.filter((x) => x !== 's2')] : ids; let look;
      for (const id of order) {
        const label = (shots().find((s) => s.id === id) || {}).label;
        let fix = '', good = false;
        for (let tryN = 0; tryN < 2 && !good; tryN++) {
          prog[id] = 'work'; say(label + (tryN ? ': making it again…' : ': making a detailed picture…'));
          const r = await api('/still', { camera: camOut(), style: curStyle(), scene: sceneId(), shot: id, frame: guide[id], subject: subject(), fix, idea: ideaText(), cameo: cameoBody(), look });
          stills[id] = { image: r.image, approved: false };
          say(label + ': checking it…');
          const c = await api('/check', { image: r.image, scene: sceneId(), idea: ideaText(), face: cameo && kind !== 'world' ? cameo.images[0] : undefined, look });
          good = !!c.ok || (tryN === 1 && !!c.onlyLook); // you still see every picture before the film is made
          fix = c.problems || 'exactly one horse and one rider, normal anatomy';
        }
        if (!good) throw new Error(label + ' still looks wrong after two tries, so no film was made. Press the button to try again.');
        stills[id].approved = true; look = look || stills[id].image; prog[id] = 'done'; grid();
      }
      reviewReady = true; log.innerHTML = '';
      const rv = $('#g3Review'); if (rv) { rv.hidden = false; const c = $('#g3Car'); if (c) c.scrollLeft = 0; rv.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' }); }
    } catch (e) { err(e.message); log.innerHTML = ''; }
    busy.auto = false; g3Say(''); looping = false; pause(); goBtn.textContent = goTxt; refresh(); ideaUi();
  }
  // step 2: the accepted pictures go to the film model
  async function acceptFilm() {
    if (!reviewReady) return; err(''); seconds = askedSeconds();
    const a = autoEstimate(), ids = need(), log = $('#g3AutoLog'), prog = {}, say = mkSay(prog, log);
    const pics = ids.length * (cfg.stillCost + (cfg.checkCost || 0));
    const ok = await S.confirmSpend({ title: 'Make the film?', total: a.total - pics, rows: [['Film', `${seconds} s at ${a.m.resolution}`]], note: 'Your accepted pictures and the 3D guide go to the film model.' });
    if (!ok) return;
    ids.forEach((id) => { prog[id] = 'done'; }); prog.film = 'work';
    busy.auto = true; refresh(); looping = true; if (scene3d && !playing) play(); { const lg = $('#g3AutoLog'); if (lg) lg.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' }); } say('Sending the pictures and the 3D guide…');
    try { const done = await runFilm(); log.innerHTML = ''; if (done) { const r = $('#g3Review'); if (r) r.hidden = true; } } catch (e) { err(e.message); log.innerHTML = ''; }
    busy.auto = false; g3Say(''); looping = false; if (!$('#g3Final')) pause(); refresh(); ideaUi();
  }


  // the finished film plays in the same player the 3D preview was in
  let editing = false;
  function showFilm(id, quiet) {
    const st = $('#g3Stage'); if (!st) return; pause(); hideFilm();
    const v = document.createElement('video'); v.id = 'g3Final'; v.controls = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.src = '/api/guide3d/' + id + '/final.mp4';
    st.appendChild(v); st.setAttribute('data-film', '1'); if (!quiet) { st.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' }); v.play().catch(() => {}); }
  }
  // the live Three.js view stays in the player (no MP4 is made after a render: it took too long). The film pipeline still draws its own guide video when you make a film
  let recP = null, recGen = 0;
  function recSay(html) { const p = $('#g3Rec'); if (!p) return; p.hidden = !html; p.innerHTML = html || ''; }
  function stopRec() { recGen++; const p = recP; recSay(''); return p ? p.catch(() => {}) : Promise.resolve(); }
  function hideFilm() { const eb = $('#g3Edit'); if (eb) eb.remove(); const v = $('#g3Final'), st = $('#g3Stage'); if (v) { v.pause(); v.remove(); } if (st) st.removeAttribute('data-film'); }
  async function runFilm() {
    err('');
    busy.film = true; refresh(); let finished = false;
    const out = $('#g3Out'); out.innerHTML = '<p class="meta">Starting…</p>'; hideFilm();
    try {
      const sel = {}; need().forEach((id) => { sel[id] = stills[id].image; });
      // the 3D animation goes along as a video, so the film follows its camera and movement
      pause(); const g = await makeGuideFile(seconds, (t) => { out.innerHTML = '<p class="meta">3D guide: ' + esc(t) + '</p>'; g3Say('3D guide: ' + t); }, true);
      const r = await api('/video', { ...storyBody(), guide: g.sid, camera: camOut(), style: curStyle(), model, scene: sceneId(), seconds, subject: subject(), stills: sel, idea: ideaText(), cameo: cameo && kind !== 'world' ? { name: cameo.name, desc: cameo.desc } : undefined });
      film = r.id;
      for (;;) {
        await new Promise((s) => setTimeout(s, 4000));
        const j = await api('/' + film);
        if (j.status === 'failed') throw new Error(j.error || 'The film failed.');
        if (j.status === 'done') { finished = true; showFilm(film); out.innerHTML = `<div class="g3-filmnote"><b>Your film is ready, playing above</b><span class="meta"><a href="/api/guide3d/${film}/final.mp4?download" download>Download</a>${j.cost ? ' · cost ' + money(j.cost) : ''} · also in your Videos list · <button type="button" class="g3-link" id="g3Prev">3D preview</button></span></div>`; const pv = $('#g3Prev'); if (pv) pv.onclick = () => { hideFilm(); unblank(); }; break; }
        out.innerHTML = `<p class="meta">${esc(j.step || 'Working')}…</p>`; g3Say(j.step || 'Making your film');
      }
    } catch (e) { out.innerHTML = ''; err(e.message); }
    busy.film = false; refresh(); g3Say(''); return finished;
  }

  try { if (sessionStorage.getItem('storyMode') === 'guide' && !/[?&]format=/.test(location.search)) { const t = setInterval(() => { if (document.querySelector('#lookBar .xp-looks') || ++n > 40) { clearInterval(t); setMode(true); } }, 150); let n = 0; } } catch (e) {}
})();
