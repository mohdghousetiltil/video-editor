// Premiere Night easter egg: the first time a film finishes in this browser, the lights go down, curtains open, the
// title lights up on a marquee and the film plays. "Save poster" makes a picture from the frame on screen. Costs
// nothing (no AI). Follows the easter-egg switch; no moving curtains when the system asks for reduced motion.
(function () {
  const KEY = "premierePlayed";
  const seen = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return !!window.__premiered; } };
  const mark = () => { window.__premiered = true; try { localStorage.setItem(KEY, "1"); } catch {} };
  const CSS = `
  .pn{position:fixed;inset:0;z-index:200;background:#02030a;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:calc(16px + env(safe-area-inset-top,0px)) 16px calc(16px + env(safe-area-inset-bottom,0px));animation:pn-dim .6s ease both}
  .pn-mq{max-width:min(560px,100%);padding:12px 20px;text-align:center;border:4px dotted #ffd36b;background:#14060f;color:#fff2cc;font:800 20px/1.25 Orbitron,Rajdhani,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;overflow-wrap:anywhere;text-shadow:0 0 14px #ffb830;animation:pn-bulbs 1.2s steps(2) infinite}
  .pn-mq small{display:block;font-size:11px;letter-spacing:.3em;color:#ff2e93;margin-bottom:6px}
  .pn video{width:auto!important;max-width:100%;height:62vh!important;margin:0;min-height:0;flex:0 1 auto;object-fit:contain;background:#000;box-shadow:0 0 50px rgba(255,211,107,.25)}
  .pn-acts{display:flex;gap:10px;flex-wrap:wrap;justify-content:center}
  .pn-acts button{min-height:44px;padding:0 18px;border:1px solid #00e5ff;background:#0e1328;color:#e8f1ff;font:700 14px Rajdhani,system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;cursor:pointer}
  .pn-cur{position:absolute;top:0;bottom:0;width:51%;z-index:2;pointer-events:none;background:repeating-linear-gradient(90deg,#4a0613 0,#a3122c 22px,#4a0613 44px);box-shadow:0 0 30px #000;animation:pn-open 1.8s cubic-bezier(.7,0,.25,1) .7s forwards}
  .pn-cur.l{left:0;--to:-102%}.pn-cur.r{right:0;--to:102%}
  @keyframes pn-dim{from{opacity:0}}
  @keyframes pn-open{to{transform:translateX(var(--to));visibility:hidden}}
  @keyframes pn-bulbs{50%{border-color:#7a5b1e}}
  @media(prefers-reduced-motion:reduce){.pn,.pn-mq{animation:none}.pn-cur{display:none}}`;

  // the title broken into lines that fit the poster's width
  function wrap(text, fits) {
    const out = [];
    for (const w of String(text).trim().split(/\s+/)) {
      const last = out[out.length - 1];
      if (last !== undefined && fits(last + " " + w)) out[out.length - 1] = last + " " + w; else out.push(w);
    }
    return out.slice(0, 4);
  }
  function savePoster(video, title) {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return false;
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d"), size = Math.round(Math.min(w, h) * 0.085), pad = Math.round(w * 0.07);
    g.drawImage(video, 0, 0, w, h);
    const fade = g.createLinearGradient(0, h * 0.5, 0, h);
    fade.addColorStop(0, "rgba(0,0,0,0)"); fade.addColorStop(1, "rgba(0,0,0,.92)");
    g.fillStyle = fade; g.fillRect(0, h * 0.5, w, h * 0.5);
    g.font = `800 ${size}px Orbitron, Rajdhani, system-ui, sans-serif`; g.textAlign = "center"; g.fillStyle = "#fff";
    const lines = wrap(title.toUpperCase(), (s) => g.measureText(s).width <= w - pad * 2);
    lines.forEach((l, i) => g.fillText(l, w / 2, h - pad - (lines.length - 1 - i) * size * 1.2, w - pad * 2));
    c.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "poster.png"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, "image/png");
    return true;
  }
  // returns true when the premiere is shown
  function show(url, title) {
    if (!url || document.documentElement.classList.contains("fx-off") || seen() || document.querySelector(".pn")) return false;
    mark();
    const name = String(title || "").trim() || "Untitled story", before = document.activeElement;
    const el = document.createElement("div");
    el.className = "pn"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Premiere night");
    el.innerHTML = `<style>${CSS}</style><div class="pn-mq"><small>Premiere night</small><span></span></div><video controls loop playsinline></video><div class="pn-acts"><button type="button" data-poster>Save poster</button><button type="button" data-close>Close</button></div><i class="pn-cur l"></i><i class="pn-cur r"></i>`;
    el.querySelector(".pn-mq span").textContent = name;
    const v = el.querySelector("video"), close = el.querySelector("[data-close]");
    v.src = url;
    document.querySelectorAll("video").forEach((x) => x.pause());
    document.body.appendChild(el);
    const done = () => { v.pause(); el.remove(); removeEventListener("keydown", key); before && before.focus && before.focus(); };
    const key = (e) => { if (e.key === "Escape") done(); };
    addEventListener("keydown", key);
    close.onclick = done;
    el.querySelector("[data-poster]").onclick = (e) => { if (!savePoster(v, name)) e.target.textContent = "Wait for the film to load"; else e.target.textContent = "Poster saved"; };
    close.focus();
    // browsers may refuse sound without a recent tap: then it starts muted, and the controls turn sound on
    setTimeout(() => { if (el.isConnected) v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); }, 900);
    return true;
  }
  const api = { show, wrap };
  if (typeof module === "object" && module.exports) module.exports = api; else window.premiereNight = api;
})();
