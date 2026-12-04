// The optional word on a shot or a film, which the app remembers (lib/intelligence). Never asked for, never required,
// and it only records: nothing is remade because of it.
(function () {
  const RATINGS = [['excellent', 'Excellent'], ['acceptable', 'Acceptable'], ['needs', 'Needs improvement'], ['incorrect', 'Incorrect result']];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const post = async (url, method, body) => {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Could not save');
    return j;
  };
  const shell = (summary) => {
    const d = document.createElement('details');
    d.className = 'fb';
    d.innerHTML = `<summary>${esc(summary)}</summary><div class="fb-body"><span class="meta">Loading…</span></div>`;
    d.addEventListener('click', (e) => e.stopPropagation());
    return d;
  };

  window.shotFeedback = function (id) {
    const box = shell('Rate this shot (optional)'), body = box.querySelector('.fb-body');
    let loaded = false;
    const paint = (x) => {
      const now = x.feedback && x.feedback.rating, m = x.motion;
      body.innerHTML = `<div class="fb-row">${RATINGS.map(([k, l]) => `<button type="button" class="btn${now === k ? ' primary' : ''}" data-r="${k}" aria-pressed="${now === k}">${l}</button>`).join('')}</div>
        <input type="text" maxlength="300" placeholder="Why? (optional, e.g. only the camera moved)" aria-label="Reason" value="${esc((x.feedback && x.feedback.reason) || '')}">
        <p class="meta" data-note>${now ? 'Saved. Press the same button again to take it back.' : 'Only remembered, to learn what works. Nothing is remade or charged.'}</p>
        ${m && m.mode === 'action' ? `<p class="meta">Motion plan: ${(m.timeline || []).map((t) => `${esc(t.from)}–${esc(t.to)} s ${esc(t.what)}`).join(' → ')}</p>` : ''}`;
      const input = body.querySelector('input');
      const save = async (rating) => {
        try { const j = await post('/api/intel/feedback', 'POST', { id, rating, reason: input.value }); paint({ ...x, ...j }); }
        catch (e) { body.querySelector('[data-note]').textContent = e.message; }
      };
      body.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => save(b.dataset.r === now ? null : b.dataset.r)));
      input.onchange = () => { if (now) save(now); };
    };
    box.addEventListener('toggle', async () => {
      if (!box.open || loaded) return;
      loaded = true;
      try {
        const x = await (await fetch('/api/intel/shot/' + encodeURIComponent(id))).json();
        if (!x.found) body.innerHTML = '<span class="meta">No record of this clip (made before the app started remembering, or remembering is off).</span>';
        else paint(x);
      } catch { loaded = false; body.innerHTML = '<span class="meta">Could not load. Close and open to try again.</span>'; }
    });
    return box;
  };

  // 1 to 5 for a finished film: kept with its History record and counted for each shot in it
  window.filmRating = function (historyId, current) {
    const box = document.createElement('div');
    box.className = 'fb film';
    const paint = (n) => {
      box.innerHTML = `<span class="meta">Rate this film (optional)</span><div class="fb-row">${[1, 2, 3, 4, 5].map((k) => `<button type="button" class="btn${n === k ? ' primary' : ''}" data-n="${k}" aria-pressed="${n === k}" aria-label="${k} out of 5">${k}</button>`).join('')}</div>`;
      box.querySelectorAll('[data-n]').forEach((b) => (b.onclick = async (e) => {
        e.stopPropagation();
        try { await post('/api/history/' + encodeURIComponent(historyId), 'PATCH', { rating: +b.dataset.n }); paint(+b.dataset.n); }
        catch (err) { box.querySelector('.meta').textContent = err.message; }
      }));
    };
    paint(current || 0);
    return box;
  };
})();
