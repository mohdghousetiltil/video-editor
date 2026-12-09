// The Quality Control report. Under a finished story and in History only the score shows; a click opens the full report
// in a pop-up. It only informs: the one button that makes anything is "Remake shot", and only the user presses it.
// window.qcReport(report, { details, onRemake }) -> element
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const WORD = { pass: 'Passed', warning: 'Warning', fail: 'Failed', unchecked: 'Not checked', info: 'Note' };
  const money = (n) => (window.studio ? window.studio.money(n, 4) : '$' + (+n).toFixed(4));
  const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const HEAD = { pass: 'no significant issues', warning: 'minor issues, may be fine', fail: 'needs your attention', unchecked: 'not fully checked' };
  const AREA = { technical: 'Technical quality', continuity: 'Visual continuity', audio: 'Audio quality', story: 'Story consistency' };
  const badge = (s) => `<span class="qc-b ${esc(s)}">${WORD[s] || esc(s)}</span>`;
  const css = `.qc{margin-top:14px;padding:12px 14px;border:1px solid var(--line2,#333);background:var(--panel2,transparent);text-align:left}
.qc h3{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0;font-size:15px}.qc p{margin:8px 0;font-size:13.5px;color:var(--mute,#999)}
.qc-b{font-size:11px;padding:2px 7px;border:1px solid currentColor;text-transform:uppercase;letter-spacing:.04em;white-space:nowrap}
.qc-b.pass{color:#3ddc84}.qc-b.warning{color:#ffb020}.qc-b.fail{color:#ff4d6d}.qc-b.unchecked,.qc-b.info{color:var(--mute,#999)}
.qc-open{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;gap:14px;width:100%;margin-top:14px;padding:10px 14px;border:1px solid var(--line2,#333);background:var(--panel2,transparent);text-align:left}
.qc-open:hover,.qc-open:focus-visible{border-color:var(--acc,#00e5ff)}
.qc-ring{flex:none;display:grid;place-items:center;width:52px;height:52px;border-radius:50%;font-size:18px;font-weight:700;color:var(--text,#fff);border:3px solid currentColor}
.qc-ring.pass{border-color:#3ddc84}.qc-ring.warning{border-color:#ffb020}.qc-ring.fail{border-color:#ff4d6d}.qc-ring.unchecked{border-color:var(--line2,#555)}
.qc-t{flex:1;min-width:0}.qc-t b{display:block;font-size:14.5px;color:var(--text,#fff)}.qc-t span{display:block;font-size:13px;color:var(--mute,#999)}
.qc-go{flex:none;font-size:13px;color:var(--acc,#00e5ff)}
.qc-dlg .qc{margin:0;padding:0;border:0;background:none}
.qc-p{display:grid;grid-template-columns:1fr auto;gap:2px 12px;font-size:13px;margin:6px 0}
.qc-a{display:flex;flex-wrap:wrap;gap:8px 16px;margin-top:10px;font-size:13px}.qc-a>span{display:flex;gap:6px;align-items:center}
.qc ul{margin:6px 0;padding-left:18px;font-size:13.5px}.qc li{margin:3px 0}.qc details{margin-top:8px}.qc summary{cursor:pointer;font-size:13.5px;padding:4px 0}
.qc-c{border-top:1px solid var(--line2,#333);padding:8px 0;font-size:13px}.qc-c>div:first-child{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.qc-c small{display:block;color:var(--mute,#999);margin-top:3px}.qc-c .btn{margin-top:6px}`;
  function style() {
    if (document.getElementById('qc-css')) return;
    const s = document.createElement('style'); s.id = 'qc-css'; s.textContent = css; document.head.append(s);
  }
  const line = (x) => `<li>${x.shot ? `<b>Shot ${+x.shot}</b>: ` : ''}${esc(x.problem)}</li>`;
  const list = (title, items) => (items.length ? `<p><b>${title}</b></p><ul>${items.map(line).join('')}</ul>` : '');
  function clip(c, remake) {
    const facts = [c.duration ? c.duration + ' s' : 'length unknown', c.width ? `${c.width}×${c.height}` : '', c.fps ? c.fps + ' fps' : '', 'motion: ' + c.motion, 'sound: ' + c.audio].filter(Boolean).join(' · ');
    return `<div class="qc-c"><div>${badge(c.status)}<b>Shot ${+c.n}</b> ${esc(c.name)}</div><small>${esc(facts)}</small>` +
      (c.camera ? `<small>Camera: planned ${esc(c.camera.planned)}${c.camera.saw ? ', measured ' + esc(c.camera.saw) : ''} · adherence ${+c.camera.score}/100 (measured from the picture, not an AI opinion)</small>` : '') +
      (c.issues.length ? `<ul>${c.issues.map((x) => `<li>${x.severity === 'info' ? 'Note: ' : x.severity === 'fail' ? '<b>Critical:</b> ' : ''}${esc(x.problem)}</li>`).join('')}</ul>` : '') +
      (c.status === 'warning' || c.status === 'fail' ? `<small>${esc(c.action)}</small>` : '') +
      (remake && c.status !== 'pass' && c.status !== 'unchecked' ? `<button type="button" class="btn" data-qc-remake="${c.n - 1}">Remake shot ${+c.n}</button>` : '') + '</div>';
  }
  // what checking this film cost. Reports made before this was recorded simply don't show it
  function costPart(c) {
    if (!c) return '';
    const t = c.transcription, v = c.review, f = c.free, asked = t.requests + v.requests, kept = t.reused + v.reused + f.clipsReused + f.cutsReused;
    const total = `${money(c.total)}${c.unreported ? ` + ${many(c.unreported, 'request')} with no price reported` : ''}`;
    const paidLine = (name, x) => `<span>${name}: ${many(x.requests, 'request')}${x.reused ? `, ${x.reused} reused (not charged again${x.saved ? `; ${money(x.saved)} when first made` : ''})` : ''}</span><span>${money(x.cost)}</span>`;
    return `<details><summary>QC spend: ${asked ? total : 'nothing new'}${kept ? ` · ${many(kept, 'result')} reused` : ''}</summary><div class="qc-p">` +
      `<span>Free technical checks: ${many(f.clips, 'clip')} measured, ${f.clipsReused} reused; ${many(f.cuts, 'cut')} compared, ${f.cutsReused} reused${f.film ? '; finished film checked' : ''}</span><span>${money(0)}</span>` +
      paidLine('Voice transcription', t) + paidLine('AI vision review', v) + `<b>Added by Quality Control this stitch</b><b>${total}</b></div></details>`;
  }
  function aiPart(ai) {
    if (!ai || ai.state === 'off') return '<p>AI review is off (Settings, Quality control).</p>';
    if (ai.state !== 'done' && ai.state !== 'reused') return `<p>The AI review did not run: ${esc(ai.error || ai.state)}.</p>`;
    return `<p><b>AI observations</b> (a model's opinion, not a measurement${ai.state === 'reused' ? '; reused, not charged again' : ''})</p>` +
      (ai.summary ? `<p>${esc(ai.summary)}</p>` : '') + (ai.issues.length ? `<ul>${ai.issues.map(line).join('')}</ul>` : '<p>No problems noticed.</p>');
  }
  // the small card on the page (the score and one line) and the pop-up that holds the full report
  const MARK = { pass: '✓', warning: '!', fail: '✕', unchecked: '–' };
  function popup(body, { ring, status, line, onRemake, title = 'Quality Control' }) {
    const wrap = document.createElement('div');
    wrap.innerHTML = `<button type="button" class="qc-open" aria-haspopup="dialog"><span class="qc-ring ${esc(status)}">${ring ?? MARK[status] ?? '–'}</span>` +
      `<span class="qc-t"><b>${title} · ${WORD[status] || esc(status)}</b><span>${esc(line)}</span></span><span class="qc-go">View report ›</span></button>` +
      `<dialog class="spend-dlg qc-dlg" aria-label="${title} report"><div class="sd-head"><h2>${title}</h2><button type="button" class="btn sd-x" data-qc-x aria-label="Close">✕</button></div></dialog>`;
    const dlg = wrap.querySelector('dialog');
    dlg.append(body);
    wrap.querySelector('.qc-open').onclick = () => dlg.showModal();
    // these clicks stay inside the report (a page may close its own pop-up on clicks it sees)
    dlg.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === dlg || e.target.closest('[data-qc-x]')) return dlg.close();
      const b = onRemake && e.target.closest('[data-qc-remake]');
      if (b) { dlg.close(); onRemake(+b.dataset.qcRemake); }
    });
    return wrap;
  }
  window.qcReport = (r, { details = true, onRemake } = {}) => {
    if (!r || !r.areas) return null;
    style();
    const box = document.createElement('div'); box.className = 'qc';
    const info = r.info || [], scored = typeof r.score === 'number', parts = r.parts || [];
    const ok = parts.filter((p) => p.points === p.max);
    box.innerHTML = `<h3>${badge(r.status)}<span class="meta">${scored ? `Technical score ${+r.score}/100` : HEAD[r.status] || ''}${parts.length ? ` · ${ok.length} of ${parts.length} checks passed` : ''}</span></h3>` +
      `<div class="qc-a">${Object.keys(AREA).map((k) => `<span>${AREA[k]} ${badge(r.areas[k])}</span>`).join('')}</div>` +
      (r.technical ? '' : '<p>Technical checks are switched off in Settings.</p>') +
      list('Critical issues', r.critical) +
      (r.warnings.length ? `<details${r.critical.length ? '' : ' open'}><summary>Warnings (${r.warnings.length})</summary><ul>${r.warnings.map(line).join('')}</ul></details>` : '') +
      (info.length ? `<details><summary>Notes (${info.length}), not counted against the film</summary><ul>${info.map(line).join('')}</ul></details>` : '') +
      (parts.length ? `<details><summary>Score and passed checks</summary><div class="qc-p">${parts.map((p) => `<span>${p.points === p.max ? '✓ ' : ''}${esc(p.name)}</span><span>${+p.points} / ${+p.max}</span>`).join('')}</div><p>Measured checks only. The AI's opinion never changes the score.</p></details>` : '') +
      aiPart(r.ai) + costPart(r.cost) +
      (details && r.clips.length ? `<details><summary>Shot by shot</summary>${r.clips.map((c) => clip(c, !!onRemake)).join('')}</details>` : '') +
      (details && r.checks.length ? `<details><summary>Checks performed</summary><ul>${r.checks.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : '');
    const found = [r.critical.length && `${r.critical.length} critical`, r.warnings.length && many(r.warnings.length, 'warning')].filter(Boolean).join(' · ');
    return popup(box, { ring: scored ? +r.score : null, status: r.status, line: found || HEAD[r.status] || '', onRemake });
  };
  // one clip on its own (History)
  window.qcClip = (q) => {
    if (!q || !q.status) return null;
    style();
    const box = document.createElement('div'); box.className = 'qc';
    box.innerHTML = clip({ n: 1, name: '', status: q.status, duration: q.duration, width: q.width, height: q.height, fps: q.fps, motion: q.motionStatus, audio: q.audioStatus, issues: q.issues || [], action: q.action }, false).replace('<b>Shot 1</b> ', '<b>This clip</b>');
    const found = (q.issues || []).filter((x) => x.severity !== 'info');
    return popup(box, { ring: null, status: q.status, line: found.length ? found[0].problem : HEAD[q.status] || '' });
  };
})();
