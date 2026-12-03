// Director's Mood easter egg: hold the "Director's analysis" heading and the Director says what they really think of
// the script, in one blunt line. The lines are written here, so it costs nothing. Follows the easter-egg switch.
(function () {
  // [applies to these facts, lines]; the first group that applies wins, the last always does
  const MOODS = [
    [(f) => !f.shots, ["There is no film here. Bring me shots."]],
    [(f) => f.lines === 0 && f.narrated > f.shots / 2, ["A narrator explaining everything. Did your characters lose their voices?", "This is an audiobook with pictures. Let someone speak."]],
    [(f) => f.lines === 0, ["Not one word of dialogue. Brave, or forgetful?", "Silent film, is it? The pictures had better be brilliant."]],
    [(f) => f.words / Math.max(1, f.lines) > 14, ["People don't talk in paragraphs. Cut every line in half.", "Lovely speeches. Now make them sound like people."]],
    [(f) => f.people > 3, ["That's a crowd, not a cast. Who am I supposed to care about?"]],
    [(f) => f.shots > 12, ["So many shots. Your wallet has asked me to step in.", "You've planned an epic. You have a short's budget."]],
    [(f) => f.shots < 4, ["Short and sweet. Mostly short."]],
    [() => true, ["Not bad. I've seen worse, mostly from you yesterday.", "It works. Don't let it go to your head.", "I'd watch it. Once.", "Good bones. Now surprise me at the end.", "Fine. But the first two seconds decide everything."]],
  ];
  function facts(plan) {
    const s = (plan && plan.scenes) || [], said = s.reduce((a, x) => a.concat(x.lines || []), []);
    return { shots: s.length, lines: said.length, words: said.reduce((n, l) => n + String(l.text || "").trim().split(/\s+/).length, 0),
      narrated: s.filter((x) => String(x.narration || "").trim()).length, people: ((plan && plan.characters) || []).length };
  }
  // the same plan always gets the same verdict
  function verdict(plan) {
    const f = facts(plan), lines = MOODS.find(([when]) => when(f))[1];
    const seed = [...String((plan && plan.title) || "")].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, f.shots);
    return lines[seed % lines.length];
  }
  function arm(head, plan) {
    let timer = 0, x = 0, y = 0;
    const cancel = () => { clearTimeout(timer); timer = 0; };
    const say = () => {
      timer = 0;
      let out = head.parentNode.querySelector(".dr-mood");
      if (!out) { out = document.createElement("p"); out.className = "dr-mood"; out.setAttribute("role", "status"); head.after(out); }
      out.textContent = "Director, off the record: " + verdict(plan);
      try { navigator.vibrate && navigator.vibrate(30); } catch {}
      clearTimeout(out.gone); out.gone = setTimeout(() => out.remove(), 6000);
    };
    head.style.cssText += ";user-select:none;-webkit-user-select:none;-webkit-touch-callout:none";
    head.addEventListener("pointerdown", (e) => {
      if (e.button || document.documentElement.classList.contains("fx-off")) return;
      cancel(); x = e.clientX; y = e.clientY; timer = setTimeout(say, 900);
    });
    // a finger that starts scrolling or slides away is not holding
    head.addEventListener("pointermove", (e) => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 12) cancel(); });
    ["pointerup", "pointercancel", "pointerleave"].forEach((t) => head.addEventListener(t, cancel));
    head.addEventListener("contextmenu", (e) => e.preventDefault());
  }
  const api = { arm, verdict };
  if (typeof module === "object" && module.exports) module.exports = api; else window.directorMood = api;
})();
