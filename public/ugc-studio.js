// UGC Studio page. Everything is saved on the server as you go, so a project can be closed and resumed.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const money = (n) => window.studio.money(n);
  const STAGES = [['creator', 'Creator'], ['product', 'Product'], ['director', 'Creative Director'], ['production', 'Production'], ['post', 'Post-production'], ['review', 'Review and export']];
  // Quick Create has its own short list of stages: the creator and product stages are the same ones the campaign uses
  const QUICK_STAGES = [['creator', 'Creator'], ['product', 'Product'], ['quick', 'Create the clip'], ['post', 'Post-production (optional)'], ['review', 'Review and export']];
  const LIFE_STAGES = [['creator', 'Creator'], ['director', 'Story'], ['production', 'Production'], ['post', 'Post-production'], ['review', 'Review and export']];
  const NEWP = { quick: { name: 'Quick clip', production: 'quick' }, campaign: { name: 'New campaign', production: 'campaign' }, life: { name: 'Life video', production: 'life' } };
  const SHORT = { creator: 'Creator', product: 'Product', director: 'Director', production: 'Produce', post: 'Edit', review: 'Export', quick: 'Clip' };
  const stagesOf = () => (p && p.production === 'quick' ? QUICK_STAGES : p && p.production === 'life' ? LIFE_STAGES : STAGES);
  let QC = { concepts: [], plan: '' };
  let meta, creators = [], products = [], list = [], p = null, stage = 'creator', busy = 0, timer = null, editingProduct = false;

  async function api(url, body, method) {
    const raw = body instanceof Blob;
    const r = await fetch('/api/studio/' + url, { method: method || (body ? 'POST' : 'GET'), headers: body && !raw ? { 'Content-Type': 'application/json' } : {}, body: raw ? body : body && JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || `Request failed (${r.status}). Restart the server if it was just updated.`), j);
    return j;
  }
  const PIC_PRICE = 0.05, ANGLE_KINDS = ['angle', 'packaging', 'detail'], MAX_PICS = 10; // what the product pictures cost each (the server checks the same numbers)
  const missingAngles = (imgs) => ANGLE_KINDS.filter((k) => !imgs.some((i) => i.kind === k)).slice(0, Math.max(0, MAX_PICS - imgs.length));
  // the "let the AI do it" panel (a new product) and the "more pictures" buttons (a saved one)
  const aiDesignPanel = () => `<details class="panel ai-panel"><summary><h2>Or let the AI design one</h2></summary>
    <div data-form="design"><label>Idea (optional)<input type="text" name="idea" maxlength="200" placeholder="e.g. a matte black insulated water bottle"></label></div>
    <div class="row"><button class="btn primary" type="button" data-act="designProduct" data-busy="Designing">Design it for me · ${money(PIC_PRICE)}</button></div></details>`;
  const aiPicturesRow = (pr, canHold) => { const miss = missingAngles(pr.images || []), big = ['table', 'floor', 'vehicle'].includes(pr.place); // a big product is stood beside the creator, a small one is held
    const mk = (a, busy, label, tip, extra = '') => `<button type="button" class="mk" data-act="${a}" data-busy="${busy}" title="${tip}" ${extra}>+ ${label}</button>`;
    return `<div class="miss"><b>Make with AI</b>${miss.length ? mk('productAngles', 'Making pictures', `${miss.length} more angle${miss.length > 1 ? 's' : ''}`, 'Side, back and close-up, made from your own photo') : ''}${canHold ? mk('holding', 'Making the picture', p.holding ? 'Make creator picture again' : big ? 'Show the creator with it' : 'Show the creator holding it', p.creatorId ? 'One picture of your creator and the product' : 'Choose a creator first', p.creatorId ? '' : 'disabled') : ''}</div>${p.holding ? `<div class="tiles"><div class="tile"><img src="${p.holding.url}" alt="Creator with the product"><span>${big ? 'Creator with it' : 'Creator holding it'}</span></div></div>` : ''}`; };
  const MAKEABLE = { side: 'side', upper_body: 'half', full_body: 'full' }, VIEW_PRICE = 0.04; // creator picture slot -> the Influencers body view that fills it
  // Joining on this phone (public/phone-render.js): when the phone can do it, the server only plans the cut and checks the
  // result; anything the phone can't do, or a failure part-way, hands the same video to the server with no tap needed.
  let phonePct = null;
  async function phoneAssemble() {
    if (!('VideoEncoder' in window) || !('OffscreenCanvas' in window)) return false;
    let pr; try { pr = await import('/phone-render.js'); } catch { return false; }
    const id = p.id;
    let plan; try { plan = await api(`projects/${id}/phone`, {}); } catch (e) { if (e.status === 409 || e.status === 400) throw e; return false; }
    const failed = async (why) => { phonePct = null; try { set(await api(`projects/${id}/phone/${plan.job}/failed`, { why })); } catch { set(await api('projects/' + id)); } };
    const can = await pr.canRender(plan.timeline);
    if (!can.ok) { await failed('This phone can\'t join it here (' + can.why + ').'); return true; }
    set(await api('projects/' + id));
    const ac = new AbortController(), hide = () => { if (document.hidden) ac.abort(); }; // a phone pauses a page in the background: the server takes over
    document.addEventListener('visibilitychange', hide);
    try {
      let shown = -1;
      const blob = await pr.renderTimeline(plan.timeline, { signal: ac.signal, onProgress: (x) => {
        const pct = Math.min(97, Math.round(x * 100)); if (pct === shown) return; shown = pct; phonePct = pct;
        const b = document.querySelector('[data-act="assemble"]'); if (b) b.textContent = 'Assembling your video… ' + pct + '%';
      } });
      phonePct = null;
      set(await api(`projects/${id}/phone/${plan.job}`, blob, 'PUT'));
    } catch (e) { await failed(e.name === 'AbortError' ? 'The app went to the background.' : 'The phone stopped: ' + String(e.message || e).slice(0, 120)); }
    finally { document.removeEventListener('visibilitychange', hide); phonePct = null; }
    return true;
  }
  const say = (m) => { $('err').textContent = m || ''; if (m) $('err').scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  async function act(fn, btn) {
    const was = btn && btn.dataset.busy ? btn.innerHTML : null;
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); if (was !== null) btn.innerHTML = btn.dataset.busy + '<span class="wdots" aria-hidden="true"></span>'; }
    busy++; say('');
    try { await fn(); } catch (e) {
      say(e.message);
      if (/creator no longer exists/i.test(e.message) && p) { try { await reloadCreators(); paint(); say('That creator is not in your list any more. The list is updated: pick one of the creators shown.'); } catch {} } // a stale list: refresh it instead of leaving a dead tile
    }
    busy--;
    if (btn && btn.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); if (was !== null) btn.innerHTML = was; }
  }
  const shrink = (file, max = 1600) => new Promise((ok, no) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', .9)); };
    im.onerror = () => { URL.revokeObjectURL(url); no(new Error('Could not read that picture.')); };
    im.src = url;
  });

  // ---------- loading ----------
  // every project is listed, newest first: quick clips and full campaigns side by side, with a button for each kind of new one
  // one switch chooses what you are making; saved projects of that kind sit under it
  async function loadList() {
    list = (await api('projects')).projects;
    const mode = p?.production || 'quick';
    $('modeseg').innerHTML = [['quick', 'Quick clip'], ['campaign', 'Full campaign'], ['life', 'Life']].map(([k, name]) => `<button type="button" role="tab" class="${k === mode ? 'on' : ''}" aria-selected="${k === mode}" data-act="setMode" data-mode="${k}"><b>${name}</b></button>`).join('');
    // a project with progress that is not the one open is offered at the bottom of the screen
    const resume = list.find((x) => !x.empty && x.production === mode && x.id !== p?.id);
    const bar = $('resume');
    bar.hidden = !resume;
    document.body.classList.toggle('has-resume', !!resume);
    if (resume) bar.innerHTML = `<button type="button" data-act="openProject" data-id="${resume.id}"><span><small>Pick up where you left off</small><b>${esc(resume.name)}${resume.cost ? ' · ' + money(resume.cost) + ' spent' : ''}</b></span><i aria-hidden="true">Continue →</i></button>`;
  }
  async function open(id) {
    p = await api('projects/' + id);
    try { localStorage.setItem('ugcStudio', id); } catch {}
    editingProduct = false; $('project').value = id; paint(); loadList().catch(() => {});
  }
  const set = (v) => { p = v; paint(); };
  // keep the findings and decisions, which only the full view carries
  const post = async (path, body) => { await api(`projects/${p.id}/${path}`, body || {}); set(await api('projects/' + p.id)); };
  const patch = async (body) => { await api('projects/' + p.id, body); set(await api('projects/' + p.id)); };

  async function start() {
    [meta, creators, products] = await Promise.all([api('meta'), api('creators').then((x) => x.creators), api('products').then((x) => x.products)]);
    await loadList();
    let id; try { id = localStorage.getItem('ugcStudio'); } catch {}
    let mode = 'quick'; try { const m = localStorage.getItem('ugcMode'); mode = ['campaign', 'life'].includes(m) ? m : 'quick'; } catch {}
    id = list.find((x) => x.production === mode && x.empty)?.id; // the page starts on a blank project; earlier work is offered as Continue
    if (!id) { p = await api('projects', NEWP[mode]); id = p.id; }
    const inf = new URLSearchParams(location.search).get('inf');
    if (inf && creators.some((x) => x.id === inf)) { const v = await api('projects', { name: 'Quick clip', production: 'quick', creatorId: inf }); await loadList(); id = v.id; history.replaceState(null, '', location.pathname); }
    const want = new URLSearchParams(location.search).get('project'); // the Agent opens the project it made
    if (want && list.some((x) => x.id === want)) { id = want; const st = new URLSearchParams(location.search).get('stage'); const prod = list.find((x) => x.id === want).production; p = null; await open(id); if (st && stagesOf().some((x) => x[0] === st)) stage = st; history.replaceState(null, '', location.pathname); paint(); return; }
    await open(id);
  }

  // ---------- small builders ----------
  const opt = (map, cur) => Object.entries(map).map(([k, v]) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');
  const field = (label, name, value, extra = '') => `<label>${label}<input type="text" name="${name}" value="${esc(value)}" ${extra}></label>`;
  const area = (label, name, value, ph = '') => `<label class="wide">${label}<textarea name="${name}" placeholder="${esc(ph)}">${esc(Array.isArray(value) ? value.join('\n') : value)}</textarea></label>`;
  const pick = (label, name, map, cur, extra = '') => `<label>${label}<select name="${name}" ${extra}>${opt(map, cur)}</select></label>`;
  const tick = (label, name, on) => `<label class="check wide"><input type="checkbox" name="${name}"${on ? ' checked' : ''}> <span>${label}</span></label>`;
  const status = (s) => `<span class="st ${s.split(' ')[0]}">${esc(s)}</span>`;
  const values = (root) => Object.fromEntries([...root.querySelectorAll('[name]')].map((el) => [el.name, el.type === 'checkbox' ? el.checked : el.value]));
  const adv = () => p.mode === 'advanced';
  const claimFlags = (claims) => claims.filter((c) => c.severity !== 'info').map((c) => `<div class="flag ${c.severity === 'fail' ? 'fail' : ''}">“${esc(c.sentence)}” — ${esc(c.why)}</div>`).join('');
  const modelMap = () => Object.fromEntries(meta.models.map((m) => [m.id, `${m.name} (${m.route})${m.startPicture ? '' : ' · no start picture'}${m.speaks ? '' : ' · silent'}`]));
  const next = (to, label) => (p.production === 'quick' && ['director', 'production'].includes(to) ? next('quick', 'Next: create the clip') : p.production === 'life' && to === 'product' ? nextRaw('director', 'Next: story') : nextRaw(to, label));
  const nextRaw = (to, label) => {
    const order = stagesOf().map((x) => x[0]), at = order.indexOf(stage), back = at > 0 ? order[at - 1] : null;
    if (!/^Next/.test(label)) return `<div class="stagenav"><button class="btn primary go" type="button" data-act="goto" data-to="${to}">${label}</button></div>`;
    return `<div class="stagenav">${back ? `<button class="btn back" type="button" data-act="goto" data-to="${back}"><span aria-hidden="true">←</span> Back</button>` : ''}<button class="btn primary go" type="button" data-act="goto" data-to="${to}">${label.replace(/^Next:\s*/i, '')} <span aria-hidden="true">→</span></button></div>`;
  };

  // ---------- stage 1: creator ----------
  function creatorStage() {
    const c = p.creator;
    let h = `<div class="panel"><h2>Creator</h2><div class="tiles">${realOnes().map((x) => `<button type="button" class="tile${x.id === p.creatorId ? ' sel' : ''}" data-act="pickCreator" data-id="${x.id}" aria-pressed="${x.id === p.creatorId}">${x.image ? `<img src="${x.image}" alt="" loading="lazy">` : '<span style="height:100px">No picture</span>'}<span>${esc(x.name)}</span></button>`).join('')}</div>
      <details class="newcreator" ${!creators.length || window.__ncOpen ? 'open' : ''} ontoggle="window.__ncOpen=this.open"><summary><h3>${creators.length ? 'Add another creator' : 'Add your first creator'}</h3></summary><div data-form="newCreator">
        <label class="drop small"><span class="dz-hint"><svg class="ic" aria-hidden="true"><use href="#i-box"></use></svg><b>Click or drop a clear photo of the person</b><small>Face visible, good light, no sunglasses</small></span><input type="file" name="file" accept="image/jpeg,image/png,image/webp" data-change="qPreview"></label>
        <div class="namerow">${field('Name', 'name', '', 'maxlength="60" placeholder="e.g. Maya"')}<button class="btn primary" type="button" data-act="addCreator">Save</button></div></div>
        <p class="meta">or <a href="/influencers">generate one in Personas</a></p></details></div>`;
    if (!c) return h;
    const state = { approved: '<span class="st Completed">Approved</span>', unapproved: '<span class="st Waiting">Waiting for approval</span>', changed: '<span class="st Requires">Picture changed since approval</span>', 'no-picture': '<span class="st Requires">No picture</span>' }[c.state];
    const face = c.references[0]?.image;
    const faceLine = (c) => { const e = Object.entries(c.face || {}); if (!e.length) return ''; const n = { front: 'Front', half: 'Half', full: 'Full' }; return `<p class="meta" title="Compared with the real pictures. Above 55% is a strong match.">Face match · ${e.map(([v, m]) => `${n[v] || v} ${m.percent}%${m.verdict === 'strong' ? ' ✓' : m.verdict === 'different' ? ' (weak)' : ''}`).join(' · ')}</p>`; };
    h += `<div class="panel"><div class="chead">${face ? `<img src="${face}" alt="">` : ''}<div class="cinfo"><h2>${esc(c.name)}</h2>${state}
      ${faceLine(c)}${c.state !== 'approved' && c.hasImage ? '<button class="btn primary" type="button" data-act="approveCreator">Approve</button>' : ''}</div></div>
      <h3>Reference pictures</h3><div class="tiles">${c.references.map((r) => `<div class="tile"><img src="${r.image}" alt="${esc(meta.slots[r.slot])}" loading="lazy"><span>${esc(meta.slots[r.slot])}</span>${r.id.startsWith('studio:') ? `<button type="button" class="x" data-act="dropRef" data-id="${r.id.slice(7)}" aria-label="Remove picture">×</button>` : ''}</div>`).join('')}</div>
      ${c.missing.length ? `<div class="miss"><b>Not covered yet</b>${c.missing.map((s) => MAKEABLE[s] && c.hasImage ? `<button type="button" class="mk" data-act="makeView" data-slot="${s}" title="Make this picture from the main one (about ${money(VIEW_PRICE)}). It is saved in the Personas library.">+ ${esc(meta.slots[s])}</button>` : `<span>${esc(meta.slots[s])}</span>`).join('')}</div><p class="meta">Tap a view to make it. It is saved on the Persona too. Product and place pictures are added elsewhere.</p>` : ''}`;
    if (adv()) {
      const pr = c.profile, v = pr.voice;
      h += `<div class="grid" data-form="newRef">${pick('Shows', 'slot', meta.slots, 'holding_product')}<label>Add a reference photo<input type="file" name="file" accept="image/*" data-change="addRef"></label></div>
      <h3>Profile</h3><div data-form="profile"><div class="grid">${['face', 'body', 'wardrobe', 'makeup', 'environments', 'lighting', 'personality', 'gestures'].map((k) => field(k[0].toUpperCase() + k.slice(1), k, pr[k], 'maxlength="400"')).join('')}
      ${pick('Identity lock', 'lock', meta.locks, pr.lock)}
      ${pick('Voice (voiceover shots)', 'voice', { '': 'App default', ...Object.fromEntries(meta.voices.map((x) => [x.voice, x.label])) }, v.voice)}
      ${meta.eleven ? field('ElevenLabs voice ID (re-voices talking clips)', 'elevenId', v.elevenId || '', 'maxlength="40"') : ''}${field('Language', 'language', v.language)}${field('Accent', 'accent', v.accent)}
      <label>Pace (0.8 to 1.25)<input type="number" name="pace" min="0.8" max="1.25" step="0.05" value="${v.pace}"></label>
      ${area('Pronunciation, one per line: word = how to say it', 'pron', v.pronunciation.map((x) => `${x.word} = ${x.say}`), 'Vero = Veh-roh')}</div></div>
      <p class="meta">Identity lock only changes which pictures and instructions are sent. It cannot guarantee an identical face.</p>
      <div class="row"><button class="btn" type="button" data-act="saveProfile">Save profile</button><button class="btn" type="button" data-act="hearVoice">Hear the voice</button></div><div id="voiceOut"></div>`;
    }
    return h + '</div>' + next('product', 'Next: product');
  }

  // ---------- stage 2: product ----------
  function productStage() {
    const pr = editingProduct ? null : p.product;
    const choose = `<div class="grid">${pick('Product', 'productPick', { '': '+ New product', ...Object.fromEntries(products.map((x) => [x.id, x.name])) }, pr?.id || '', 'data-change="pickProduct"')}</div>`;
    const v = pr || { name: '', category: '', description: '', packaging: '', price: '', audience: '', cta: '', place: '', features: [], specs: [], approvedClaims: [], prohibitedClaims: [], unverified: [], links: [], brand: {} };
    const imgs = pr ? pr.images || [] : [], front = imgs.find((i) => i.kind === 'front') || imgs[0];
    let h = (pr ? '' : aiDesignPanel()) + `<div class="panel"><h2>Product</h2>${products.length ? choose : ''}<div data-form="product">
      <label class="drop${front ? ' has' : ''}"><span class="dz-hint"><svg class="ic" aria-hidden="true"><use href="#i-box"></use></svg><b>${front ? 'Change the product photo' : 'Click or drop your product photo'}</b><small>A sharp photo on a plain background works best</small></span>${front ? `<img src="${front.url || front.image}" alt="Product photo">` : ''}<input type="file" name="file" accept="image/jpeg,image/png,image/webp" data-change="qPreview"></label>
      <div class="grid">${field('Name', 'name', v.name, 'maxlength="80"')}${adv() ? field('Category', 'category', v.category) : ''}
      ${area('Description', 'description', v.description, 'What it is and what it does')}`;
    if (adv()) h += `${area('Verified facts and features, one per line (may be stated)', 'features', v.features, '30 hour battery')}
      ${area('Specifications, verified, one per line', 'specs', v.specs)}
      ${area('Your marketing claims you approve, one per line', 'approvedClaims', v.approvedClaims)}
      ${area('Unverified information, one per line (never stated as fact)', 'unverified', v.unverified)}
      ${area('Prohibited claims, one per line', 'prohibitedClaims', v.prohibitedClaims, 'cures acne')}
      ${field('Packaging', 'packaging', v.packaging)}${field('Price', 'price', v.price)}${field('Audience', 'audience', v.audience)}${field('Call to action', 'cta', v.cta)}
      ${pick('Real size', 'place', { '': 'Not set', one_hand: 'Fits in one hand', two_hands: 'Needs both hands', table: 'Stands on a table', floor: 'Stands on the floor', vehicle: 'A vehicle' }, v.place)}
      <label>Brand colour (caption outline)<input type="color" name="color" value="${v.brand?.color || '#000000'}"></label>
      ${area('Brand guidelines', 'guidelines', v.brand?.guidelines || '')}${area('Links, one per line (kept for reference, not opened)', 'links', v.links)}`;
    h += `</div></div><div class="row"><button class="btn primary" type="button" data-act="saveProduct">Save product</button></div>`;
    if (pr) {
      h += `<h3>Real product pictures</h3><p class="meta">These are the truth for packaging. Product close-ups can use them directly, free.</p>
        <div class="tiles">${pr.images.map((i) => `<div class="tile"><img src="${i.url}" alt="" loading="lazy"><span>${esc(meta.imageKinds[i.kind])}</span><button type="button" class="x" data-act="dropFile" data-id="${i.id}" aria-label="Remove picture">×</button></div>`).join('') || '<p class="meta">None yet.</p>'}</div>
        ${aiPicturesRow(pr, true)}
        <div class="grid" data-form="productFile">${pick('Shows', 'kind', meta.imageKinds, pr.images.length ? 'angle' : 'front')}<label>Add pictures<input type="file" accept="image/*" multiple data-change="addImages"></label>
        ${adv() ? '<label>Add a product video (kept for reference)<input type="file" accept="video/*" data-change="addVideo"></label>' : ''}</div>
        ${pr.videos.length ? `<div class="tiles">${pr.videos.map((x) => `<div class="tile"><video src="${x.url}" muted preload="metadata"></video><button type="button" class="x" data-act="dropFile" data-id="${x.id}" aria-label="Remove video">×</button></div>`).join('')}</div>` : ''}`;
    }
    return h + '</div>' + next('director', 'Next: Creative Director');
  }

  // ---------- stage 3: director ----------
  function directorStage() {
    if (p.production === 'life') return lifeStage();
    const b = p.brief, w = p.writing;
    let h = `<div class="panel"><h2>Brief</h2><div data-form="brief"><div class="grid">${pick('Format', 'format', meta.formats, b.format)}${pick('Visual look', 'look', meta.looks, b.look)}
      ${pick('Length', 'duration', Object.fromEntries(meta.durations.map((d) => [d, d + ' s'])), b.duration)}
      ${pick('Who is speaking', 'speaker', { fictional: 'Fictional AI creator', spokesperson: 'Authorised spokesperson' }, b.speaker)}`;
    if (b.format === 'testimonial' || b.experience || adv()) h += area('Authorised experience (real, supplied by you; the only personal experience that may be spoken)', 'experience', b.experience);
    if (adv()) h += `<label>Speaking rate, words a second<input type="number" name="wps" min="1.5" max="3.5" step="0.1" value="${b.wps}"></label>
      ${field('Language', 'language', b.language)}${field('Setting', 'environment', b.environment, 'placeholder="her kitchen, morning"')}
      ${pick('Video model', 'model', { '': 'App default', ...modelMap() }, b.model)}
      ${pick('Resolution', 'resolution', { '480p': '480p', '720p': '720p', '1080p': '1080p' }, b.resolution)}${area('Notes for the writer', 'notes', b.notes)}`;
    h += `</div></div>${p.formatProblem ? `<div class="flag fail">${esc(p.formatProblem)}</div>` : ''}
      <div class="row"><button class="btn primary" type="button" data-act="write" data-busy="Writing">${w ? 'Write again' : 'Write hooks and 3 scripts'}</button></div></div>`;
    h += scriptBlocks(w);
    if (p.plan) h += planView();
    return h;
  }
  // the writer's hooks and scripts, and the box for your own text (shared by product videos and Life)
  function scriptBlocks(w) {
    let h = '';
    if (w) {
      h += `<div class="panel"><h2>Concept</h2><p>${esc(w.concept)}</p><p class="meta">${esc(w.audience)}</p>
        <h3>Opening hook (editable)</h3><label>Pick one<select id="hookPick" data-change="hookPick"><option value="">The script's own opening</option>${w.hooks.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}</select></label>
        <label style="margin-top:8px">Hook used<input type="text" id="hookText" placeholder="Leave empty to keep the script's opening"></label><h3>Scripts</h3>
        ${w.scripts.map((s, i) => `<div class="card"><header><b>${esc(s.title)}</b><span class="meta">about ${s.seconds} s</span></header><p class="meta">${esc(s.angle)}</p>${s.lines.map((l) => `<p style="margin:5px 0">${esc(l.text)}</p>`).join('')}${claimFlags(s.claims)}<div class="row"><button class="btn small" type="button" data-act="useScript" data-i="${i}">Use this script</button></div></div>`).join('')}</div>`;
    }
    h += `<div class="panel"><details${w || p.plan ? '' : ' open'}><summary>Write or edit the script yourself</summary><label>One line per shot<textarea id="ownScript" style="min-height:130px">${esc(p.script?.lines.map((l) => l.text).join('\n') || '')}</textarea></label>
      <div class="row"><button class="btn" type="button" data-act="ownPlan">Plan from this text</button></div></details></div>`;
    return h;
  }
  // ---------- Life: no product; what kind of video, where, and a topic ----------
  function lifeStage() {
    const b = p.brief, w = p.writing, F = meta.life.formats, f = F[b.format] || F.hi_guys, ic = (n) => (window.studio && studio.ic ? studio.ic(n) : '');
    const chosen = b.places && b.places.length ? b.places : f.places, own = !!(b.places && b.places.length);
    const ICON = { hi_guys: 'hand', chat: 'mic', day_in_life: 'coffee', gym: 'flame', grwm: 'shirt', showcase: 'camera', storytime: 'film' };
    const GROUPS = [['At home', ['bedroom', 'kitchen', 'living_room', 'bathroom_mirror', 'desk', 'studio']], ['Out and about', ['cafe', 'street', 'park', 'beach', 'car', 'travel', 'shop']], ['Fitness', ['gym', 'locker_room']]];
    const all = meta.life.places, used = new Set(GROUPS.flatMap((g) => g[1]));
    const groups = GROUPS.map(([n, ks]) => [n, ks.filter((k) => all[k])]).concat([['More', Object.keys(all).filter((k) => !used.has(k))]]).filter((g) => g[1].length);
    const chip = (k) => `<button type="button" class="pl${chosen.includes(k) ? ' on' : ''}" data-act="lifePlace" data-k="${k}" aria-pressed="${chosen.includes(k)}">${chosen.includes(k) ? ic('check') : ''}<span>${esc(all[k])}</span></button>`;
    let h = `<div class="panel life"><h2>What kind of video?</h2><p class="meta">No product needed. The creator talks to the audience or shows a part of their life.</p>
      <div class="pgrid life-formats">${Object.entries(F).map(([k, v]) => `<button type="button" class="pcard fm${k === b.format ? ' on' : ''}" data-act="lifeFormat" data-f="${k}" aria-pressed="${k === b.format}"><span class="fm-top"><span class="fm-ic">${ic(ICON[k] || 'video')}</span><span class="fm-len">${esc(v.seconds)} s</span></span><b>${esc(v.label)}</b><small>${esc(v.blurb)}</small></button>`).join('')}</div></div>
      <div class="panel life"><details class="lp-det"${window.__lpOpen ? ' open' : ''} ontoggle="window.__lpOpen=this.open"><summary class="lp-head"><h2>Where?</h2><span class="lp-count">${chosen.map((k) => esc(meta.life.places[k]?.label || meta.life.places[k] || k)).join(', ')}${own ? '' : ' · suggested'}</span></summary>
      <p class="meta">${own ? 'Your places. Tap to add or remove one. <button type="button" class="lp-reset" data-act="lifeReset">Use suggested</button>' : 'Suggested for this kind of video. Tap to choose your own.'}</p>
      ${groups.map(([n, ks]) => `<div class="lp-group"><span class="lp-name">${n}</span><div class="plc">${ks.map(chip).join('')}</div></div>`).join('')}</details>
      <div data-form="brief"><div class="grid life-form">${field('Topic or idea (optional)', 'topic', b.topic, 'maxlength="400" placeholder="e.g. leg day, my Sunday reset"')}
        ${pick('Length', 'duration', Object.fromEntries(meta.durations.map((d) => [d, d + ' s'])), b.duration)}${pick('Visual look', 'look', meta.looks, b.look)}
        ${adv() ? `<label>Speaking rate, words a second<input type="number" name="wps" min="1.5" max="3.5" step="0.1" value="${b.wps}"></label>${field('Language', 'language', b.language)}
        ${pick('Video model', 'model', { '': 'App default', ...modelMap() }, b.model)}${pick('Resolution', 'resolution', { '480p': '480p', '720p': '720p', '1080p': '1080p' }, b.resolution)}${area('Notes for the writer', 'notes', b.notes)}` : ''}</div></div>
      ${p.formatProblem ? `<div class="flag fail">${esc(p.formatProblem)}</div>` : ''}
      <div class="row life-go"><button class="btn primary" type="button" data-act="write" data-busy="Writing">${ic('sparkles')} ${w ? 'Write again' : 'Write hooks and 3 scripts'}</button></div></div>`;
    h += scriptBlocks(w);
    h += addPanel();
    if (p.plan) h += planView();
    return h;
  }
  // Add Persona (public/add-persona.js): the creator put INTO a video the owner already has, beside the people in it.
  // Its state is kept in this browser per project; the card itself runs every step on the server.
  const apKey = () => 'ugcAdd:' + (p && p.id);
  const apState = () => { try { return JSON.parse(localStorage.getItem(apKey()) || 'null'); } catch { return null; } };
  const apSave = (st) => { try { st ? localStorage.setItem(apKey(), JSON.stringify(st)) : localStorage.removeItem(apKey()); } catch {} };
  function addPanel() {
    if (!window.AddPersona) return '';
    const c = creators.find((x) => x.id === p.creatorId), st = apState();
    const head = `<div class="panel"><h2>Place persona: ${c ? esc(c.name) : 'your creator'} in your own video</h2>`;
    if (!c) return head + '<p class="meta">Choose a creator first. Then upload a video you have, and they are placed into it, beside anyone already there or alone in an empty scene like a park.</p></div>';
    if (!st) return head + `<p class="meta">Upload a video you may use (3 to 15 seconds). Say what ${esc(c.name)} should do in it, approve a few preview frames, and the video is made with them in the scene.</p>
      <label class="drop small"><span class="dz-hint"><svg class="ic" aria-hidden="true"><use href="#i-video"></use></svg><b>Click or drop your video</b><small>MP4 or MOV, up to 15 s is used</small></span><input type="file" accept="video/*" data-change="apVideo"></label></div>`;
    return head + AddPersona.card(st) + `<div class="row"><button class="btn small" type="button" data-act="addReset">Use another video</button></div></div>`;
  }
  // the clip whose movement a shot can copy (Life only)
  function motionPanel() {
    const m = p.motion, wanted = p.shots.filter((s) => s.copyMotion).length;
    return `<div class="panel"><h2>Movement clip (optional)</h2><p class="meta">Upload a clip of someone doing the movement, such as a leg extension at the gym. Shots with "Copy the movement" on take the movement, timing and camera from it and keep your creator's face, hair and clothes. Use your own or licensed footage. Only models that take a video reference can do this.</p>
      ${m ? `<video class="out" src="${m.url}" controls playsinline style="max-width:240px"></video><p class="meta">${m.seconds} s · ${wanted} shot${wanted === 1 ? '' : 's'} copy${wanted === 1 ? 's' : ''} it</p><div class="row"><button class="btn small danger" type="button" data-act="removeMotion">Remove the clip</button></div>` : '<label>Choose a clip (up to 30 s)<input type="file" accept="video/*" data-change="uploadMotion"></label>'}
      ${p.publicUrl ? '' : '<div class="flag">This server has no public address (PUBLIC_URL), so copying a movement is switched off here. It works on the live server.</div>'}
      ${wanted && !m ? '<div class="flag">A shot is set to copy a movement but there is no clip yet.</div>' : ''}</div>`;
  }
  function planView() {
    const pl = p.plan;
    return `<div class="panel"><h2>Shot plan</h2>
      <p><b>${esc(pl.concept || pl.title)}</b></p><p class="meta">Hook: ${esc(pl.hook)}${p.production === 'life' ? '' : ` · CTA: ${esc(pl.cta || 'none set')}`} · Music: ${esc(pl.music)} · about ${pl.totalSeconds} s · to generate ≈ ${money(p.costs.toGo)}</p>
      ${p.production === 'life' ? '' : `<p class="meta">Product: ${esc(pl.productRequirements.join('; '))}</p>`}
      ${pl.warnings.map((x) => `<div class="flag">${esc(x)}</div>`).join('')}${claimFlags(p.claims)}
      ${adv() ? `<div class="grid">${pick('Model for every shot', 'allModel', { '': 'Choose…', ...modelMap() }, '', 'data-change="allModel"')}</div>` : ''}
      ${p.shots.map((s, i) => shotEditor(s, i)).join('')}
      <div class="row">${p.approvedNow ? '<span class="st Completed">Plan approved</span>' : '<button class="btn primary" type="button" data-act="approve">Approve this plan</button><span class="meta">Nothing is generated before you approve.</span>'}</div></div>
      ${p.approvedNow ? next('production', 'Next: production') : ''}`;
  }
  function shotEditor(s, i) {
    const speech = { native: 'Person speaks (the model’s voice)', voiceover: 'Voiceover (your chosen voice)', none: 'No speech' };
    return `<div class="card" data-shot="${s.id}"><header><b>${i + 1}. ${esc(meta.shotTypes[s.type])}</b><span class="meta">${s.duration} s · ${s.source === 'video' ? '≈ ' + money(s.price) : 'free'}</span></header>
      <p style="margin:4px 0">${esc(s.dialogue || s.narration || 'No words')}</p>${s.blockers.map((x) => `<div class="flag fail">${esc(x)}</div>`).join('')}
      <details><summary>Edit shot</summary><div data-form="shot"><div class="grid">${pick('Type', 'type', meta.shotTypes, s.type)}${pick('Made from', 'source', p.production === 'life' ? { video: 'Generated video', upload: 'Your own clip' } : { video: 'Generated video', photo: 'Real product photo (free)', upload: 'Your own clip' }, s.source)}${p.production === 'life' ? pick('Place', 'place', meta.life.places, s.place || '') + tick('Copy the movement from my clip (Production)', 'copyMotion', s.copyMotion) : ''}
      ${pick('Speech', 'speech', speech, s.speech)}<label>Seconds<input type="number" name="duration" min="1" max="${s.maxSeconds || 30}" value="${Math.min(s.duration, s.maxSeconds || 30)}"></label>
      ${area('Dialogue (said on screen)', 'dialogue', s.dialogue)}${area('Narration (voiceover). [pause 0.5s] adds a pause', 'narration', s.narration)}
      ${field('What happens', 'movement', s.movement)}
      ${adv() ? `${pick('Framing', 'framing', { closeup: 'Close-up', medium: 'Upper body', holding: 'Holding the product', full: 'Full body', side: 'Side', environment: 'Environment' }, s.framing)}
        ${['expression', 'body', 'gestures', 'camera', 'productInteraction', 'environment', 'lighting', 'startPose', 'endPose', 'continuity'].map((k) => field({ productInteraction: 'Product interaction', startPose: 'Start pose', endPose: 'End pose' }[k] || k[0].toUpperCase() + k.slice(1), k, s[k])).join('')}
        ${pick('Creator picture', 'creatorRef', { auto: 'Auto', ...Object.fromEntries((p.creator?.references || []).map((r) => [r.id, `${meta.slots[r.slot]} (${r.source})`])) }, s.creatorRef)}
        ${pick('Product photo', 'productRef', { auto: 'Auto', ...Object.fromEntries((p.product?.images || []).map((x, k) => [x.id, `${meta.imageKinds[x.kind]} ${k + 1}`])) }, s.productRef)}
        ${pick('Model', 'model', modelMap(), s.model)}${pick('Resolution', 'resolution', { '480p': '480p', '720p': '720p', '1080p': '1080p' }, s.resolution)}
        ${pick('Joins the shot before with', 'transition', { cut: 'Cut', dissolve: 'Dissolve', fade: 'Fade' }, s.transition)}
        ${tick('Show the real product photo as an insert on this shot', 'insert', s.insert)}
        ${pick('Performance preset', 'perform', { '': 'Keep as written', opening: 'Opening', explaining: 'Explaining', demo: 'Demonstrating', closing: 'Closing' }, '', 'data-change="perform"')}` : ''}</div></div>
      <div class="row"><button class="btn small primary" type="button" data-act="saveShot">Save shot</button><button class="btn small" type="button" data-act="moveShot" data-d="-1">Up</button><button class="btn small" type="button" data-act="moveShot" data-d="1">Down</button>
      <button class="btn small" type="button" data-act="addShot">Add shot after</button><button class="btn small danger" type="button" data-act="removeShot">Remove</button></div></details></div>`;
  }

  // ---------- stage 4: production ----------
  function productionStage() {
    if (!p.plan) return `<div class="panel meta">Make and approve a plan first.</div>${next('director', 'Go to Creative Director')}`;
    let h = p.approvedNow ? '' : `<div class="flag">The plan is not approved (or changed since). Approve it before generating.</div>${next('director', 'Review the plan')}`;
    const needsHolding = p.production !== 'life' && p.shots.some((s) => s.source === 'video' && ['medium', 'holding'].includes(s.framing));
    if (p.production === 'life') h += motionPanel();
    if (needsHolding) h += `<div class="panel"><h2>Creator with your product</h2><p class="meta">One picture of the creator holding or standing with the real product. Talking and demonstration shots start from it. Check the label and size before using it.</p>
      ${p.holding ? `<div class="tiles"><div class="tile"><img src="${p.holding.url}" alt="Creator with the product"></div></div>` : ''}
      <div class="row"><button class="btn" type="button" data-act="holding">${p.holding ? 'Make it again' : 'Make the picture'} · ≈ ${money(p.holdingEstimate)}</button></div></div>`;
    const todo = p.shots.filter((s) => s.source === 'video' && (!s.clip || s.stale) && !s.blockers.length && s.job?.status !== 'Generating');
    h += `<div class="panel"><h2>Shots</h2>
      ${todo.length > 1 && p.approvedNow ? `<div class="row"><button class="btn primary" type="button" data-act="genAll">Generate ${todo.length} shots · ≈ ${money(todo.reduce((a, s) => a + s.price, 0))}</button></div>` : ''}`;
    h += p.shots.map((s, i) => {
      const st = s.job?.status === 'Generating' ? 'Generating' : s.stale ? 'Requires attention' : (s.source === 'photo' || s.clip) ? 'Completed' : s.job?.status || 'Ready';
      const start = s.start ? { holding: 'creator with product', creator: `creator, ${meta.slots[s.start.slot] || 'picture'}`, product: 'real product photo', scene: 'creator in the scene', previous: 'last frame of the shot before' }[s.start.kind] || '' : '';
      return `<div class="card" data-shot="${s.id}"><header><b>${i + 1}. ${esc(meta.shotTypes[s.type])}</b>${status(st)}</header>
        <p style="margin:4px 0">${esc(s.dialogue || s.narration || 'No words')}</p>
        <p class="meta">${s.source === 'video' ? `${s.genSeconds || '?'} s · ${s.resolution} · ≈ ${money(s.price)}` : s.source === 'photo' ? 'Your real product photo, animated free at assembly.' : 'Your own clip.'}${p.costs.perShot[s.id] ? ` · spent ${money(p.costs.perShot[s.id])}` : ''}</p>
        ${s.blockers.map((x) => `<div class="flag fail">${esc(x)}</div>`).join('')}${s.warnings.map((x) => `<div class="flag">${esc(x)}</div>`).join('')}
        ${s.stale ? '<div class="flag">The shot changed after this clip was made. Keep it, or generate again.</div>' : ''}
        ${s.job?.error ? `<div class="flag fail">${esc(s.job.error)}</div>` : ''}${(s.job?.issues || []).map((x) => `<div class="flag">Clip check: ${esc(x)}</div>`).join('')}
        ${s.clipCheck ? (s.clipCheck.ok ? '<div class="flag">Words check: every word was said.</div>' : s.clipCheck.problems.map((x) => `<div class="flag fail">${esc(x)}</div>`).join('')) : ''}${s.clipVoice ? '<div class="flag">Voice: the creator\u2019s ElevenLabs voice.</div>' : ''}
        ${s.clip ? `<video class="out" src="${s.clip}" controls playsinline preload="metadata"></video>` : ''}
        <div class="row">${s.source === 'video' ? `<button class="btn small" type="button" data-act="gen" ${!p.approvedNow || s.blockers.length || st === 'Generating' ? 'disabled' : ''}>${st === 'Generating' ? 'Making this clip…' : s.clip ? 'Generate again' : st === 'Failed' ? 'Try again' : 'Generate'}</button>` : ''}
          ${s.clip ? `<a class="btn small" href="${s.clip}?download=1">Download this clip</a>` : ''}
          ${s.clip && s.speech === 'native' ? `${meta.check ? '<button class="btn small" type="button" data-act="checkWords">Check the words</button>' : ''}${meta.eleven ? `<button class="btn small" type="button" data-act="swapVoice" title="Uses your ElevenLabs credits. The lips stay in sync.">Use the creator's voice</button>${s.clipOriginal ? '<button class="btn small" type="button" data-act="revertVoice">Original voice</button>' : ''}` : ''}` : ''}
          <label class="btn small">Upload a clip<input type="file" accept="video/*" data-change="uploadClip" hidden></label></div>
        ${s.speech === 'voiceover' && s.narration ? `<div class="row"><button class="btn small" type="button" data-act="voice" ${p.approvedNow ? '' : 'disabled'}>${s.voiceTrack ? 'Make voice again' : 'Make voice'}</button>${s.voiceTrack ? `<a class="btn small" href="${s.voiceTrack.url}?download=1">Download audio</a>` : ''}</div>
          ${s.voiceTrack ? `<audio controls preload="none" src="${s.voiceTrack.url}"></audio><p class="meta">${s.voiceTrack.seconds.toFixed(1)} s${s.voiceTrack.stale ? ' · made from an earlier wording' : ''}: ${s.voiceTrack.timing.map((t) => `${t.from.toFixed(1)}–${t.to.toFixed(1)} “${esc(t.text.slice(0, 30))}”`).join(' · ')}</p>` : ''}` : ''}</div>`;
    }).join('');
    return h + '</div>' + next('post', 'Next: post-production');
  }

  // ---------- stage 5: post ----------
  function postStage() {
    if (!p.plan) return '<div class="panel meta">Make a plan first.</div>';
    const o = p.post, c = o.captions, g = o.grade, r = p.render;
    // a voiceover shot with no voice yet stops the assembly: say so here, where the user is, and let them make it
    const noVoice = p.shots.map((s, i) => ({ s, i })).filter(({ s }) => s.speech === 'voiceover' && s.narration && !s.voiceTrack);
    let h = noVoice.map(({ s, i }) => `<div class="panel" data-shot="${s.id}"><div class="flag fail">Shot ${i + 1} (${esc(meta.shotTypes[s.type])}) has no voice yet, so the video can't be assembled.</div><p class="meta">${esc(s.narration)}</p><div class="row"><button class="btn small primary" type="button" data-act="voice" ${p.approvedNow ? '' : 'disabled'}>Make the voice for shot ${i + 1}</button></div></div>`).join('');
    h += `<div class="panel"><h2>Edit settings</h2><div data-form="post"><div class="grid">${pick('Export preset', 'preset', Object.fromEntries(Object.entries(meta.presets).map(([k, v]) => [k, v.label])), o.preset)}
      ${o.preset === 'custom' ? `<label>Width<input type="number" name="width" value="${o.width}"></label><label>Height<input type="number" name="height" value="${o.height}"></label>` : ''}
      ${pick('Music', 'mood', { '': 'As planned', none: 'No music', ...Object.fromEntries(meta.moods.map((m) => [m, m])) }, o.music.mood)}
      ${tick('Captions', 'capOn', c.on)}${tick('Trim silence at the start and end of talking shots (pauses stay)', 'trim', o.trimSilence)}
      ${tick('Colour grade and match shots (never the real product photos)', 'gradeOn', g.on)}${tick('Label it “AI-generated creator” (fictional creators)', 'disclosure', o.disclosure)}`;
    if (adv()) h += `${pick('Caption position', 'position', { bottom: 'Lower third', middle: 'Middle', top: 'Top' }, c.position)}${pick('Caption font', 'font', { Anton: 'Anton (bold)', Arial: 'Arial' }, c.font)}
      <label>Caption size<input type="number" name="size" min="40" max="130" value="${c.size}"></label><label>Safe margin from the edge<input type="number" name="margin" min="120" max="640" value="${c.margin}"></label>
      <label>Caption colour<input type="color" name="color" value="${c.color}"></label><label>Outline colour<input type="color" name="outline" value="${c.outline}"></label>
      ${pick('Grade look', 'look', { '': 'As planned', ...meta.looks }, g.look)}<label>Grade strength<input type="number" name="strength" min="0" max="100" value="${g.strength}"></label>
      <label>Music below the voice (dB)<input type="number" name="below" min="8" max="34" value="${o.music.below}"></label>`;
    h += `</div></div><div class="row split"><button class="btn" type="button" data-act="savePost">Save</button><button class="btn primary" type="button" data-act="assemble" ${r?.status === 'Generating' ? 'disabled' : ''}>${r?.status === 'Generating' ? 'Assembling your video…' + (phonePct != null ? ' ' + phonePct + '%' : '') : (r?.file ? 'Assemble again' : 'Assemble video') + ' · free'}</button></div></div>`;
    if (r) h += `<div class="panel"><h2>Assembly</h2>${status(r.stale ? 'Requires attention' : r.status)}${r.stale ? '<p class="meta">Something changed since this was assembled.</p>' : ''}${r.error ? `<div class="flag fail">${esc(r.error)}</div>` : ''}
      ${r.url ? `<video class="out" src="${r.url}" controls playsinline></video><p class="meta">${r.seconds} s · ${r.width}×${r.height} · ${r.fps} fps · music: ${esc(r.music)} · captions: ${r.captions.count} (${esc(r.captions.level)})</p>${r.notes.map((x) => `<div class="flag">${esc(x)}</div>`).join('')}` : ''}</div>${r.url ? next('review', 'Next: review') : ''}`;
    return h;
  }

  // ---------- stage 6: review and export ----------
  function reviewStage() {
    const q = p.qc;
    if (!q) return `<div class="panel meta">Assemble the video first; it is checked automatically, free.</div>${next('post', 'Go to post-production')}`;
    const r = q.report, d = p.decisions || {};
    let h = `<div class="panel"><h2>Quality check</h2><p><b>${r.score == null ? 'Not scored' : r.score + ' / 100'}</b> · technical: ${esc(r.status)} · ${q.open} open finding(s)</p>
      ${p.render?.url ? `<video class="out" src="${p.render.url}" controls playsinline></video>` : ''}
      ${(p.issues || []).map((i) => `<div class="flag ${i.severity === 'fail' ? 'fail' : i.severity === 'info' ? 'info' : ''}"><b>${esc(i.area)}</b>${i.shot ? ` · shot ${esc(i.shot)}` : ''}: ${esc(i.problem)}${i.fix ? `<br><span class="meta">${esc(i.fix)}</span>` : ''}
        ${i.severity === 'info' ? '' : `<div class="chips" data-key="${i.key}">${['fix', 'accepted', 'ignored'].map((k) => `<button type="button" class="btn small" data-act="decide" data-d="${k}" aria-pressed="${d[i.key] === k}">${d[i.key] === k ? '✓ ' : ''}${{ fix: 'Fix', accepted: 'Accept', ignored: 'Ignore' }[k]}</button>`).join('')}</div>`}</div>`).join('') || '<p class="meta">No findings from the free checks.</p>'}
      <h3>Not checked (watch for these yourself)</h3><ul class="meta">${q.notChecked.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <details><summary>Optional AI check of generated clips (paid, off by default)</summary><p class="meta">Uses the app’s AI judge. Turn it on in <a href="/intelligence">CORE</a>. You see the price first; nothing is remade.</p>
      ${p.shots.filter((s) => s.job?.jobId && s.clip).map((s) => `<div class="row" data-job="${s.job.jobId}"><button class="btn small" type="button" data-act="judge">Judge ${esc(meta.shotTypes[s.type])} (${s.id})</button><span class="meta"></span></div>`).join('') || '<p class="meta">No generated clips.</p>'}</details></div>`;
    h += `<div class="panel"><h2>Export</h2>${p.held ? `<div class="flag fail"><b>Held</b>: ${p.held.map(esc).join('; ')}<br><span class="meta">Not exported or posted until the shot is fixed and joined again, or you watch the ad and release it.</span><div class="row"><button class="btn small" type="button" data-act="release">Release</button></div></div>` : ''}<div class="row"><button class="btn primary" type="button" data-act="export">Export for ${esc(meta.presets[p.post.preset].label)}</button></div>
      ${p.exports.slice().reverse().map((e) => `<div class="card"><header><b>${esc(e.preset)}</b><span class="meta">${new Date(e.t).toLocaleString()}</span></header>
        <p class="meta">${e.seconds} s · ${e.width}×${e.height} · ${e.fps} fps · ${(e.size / 1048576).toFixed(1)} MB · ${e.audio ? 'with sound' : 'no sound'} · QC ${e.qc.score ?? '—'} (${esc(e.qc.status)}, ${e.qc.open} open) · total ${money(e.cost)}</p>
        <p class="meta">Per shot: ${Object.entries(e.perShot).map(([k, v]) => `${k} ${money(v)}`).join(' · ') || 'nothing paid'}</p>
        <div class="row"><a class="btn small" href="${e.url}?download=1">Download MP4</a></div></div>`).join('')}</div>
      <div class="panel"><h2>Variations</h2><p class="meta">A variation keeps every clip and voice you already have. Change the hook, a shot, the captions or the look and only what changed needs paying for.</p>
      <div class="row"><button class="btn" type="button" data-act="duplicate">Make a variation</button><button class="btn" type="button" data-act="compare">Compare</button></div><div id="compare" class="scroll"></div></div>`;
    return h;
  }

  // ---------- Quick Create: one clip, on the same project, product, creator, cost and shot records as a campaign ----------
  const quickBody = (v) => ({ prompt: v.prompt, movement: v.movement || '', model: v.model, duration: +v.duration, resolution: v.resolution, audio: v.audio === 'true', behaviour: v.behaviour });
  async function quickSave() { const el = $('main').querySelector('[data-form="quick"]'); if (el) { await api(`projects/${p.id}/quick`, quickBody(values(el))); set(await api('projects/' + p.id)); } }
  const TYPES = { 'an honest, authentic review': 'Authentic review', 'an unboxing with first impressions': 'Unboxing', 'a demonstration of the product in use': 'Demonstration', "a lifestyle moment where the product is part of the creator's day": 'Lifestyle', 'a product showcase focused on its details': 'Product showcase', 'a problem and solution video: a relatable problem, then the product': 'Problem–solution' };
  const SIZES = { '': 'Auto (AI works it out)', one_hand: 'Fits in one hand', two_hands: 'Needs both hands', table: 'Stands on a table', floor: 'Stands on the floor', vehicle: 'A vehicle' };
  function quickPage() {
    const pr = editingProduct ? null : p.product;
    const picks = { '': '+ New product', ...Object.fromEntries(products.map((x) => [x.id, x.name])) };
    const imgs = pr ? pr.images || [] : [], front = imgs.find((i) => i.kind === 'front') || imgs[0];
    const prod = (pr ? '' : aiDesignPanel()) + `<div class="panel"><h2>1 · Product</h2>
      ${products.length ? `<div class="grid">${pick('Saved product', 'productPick', picks, pr?.id || '', 'data-change="pickProduct"')}</div>` : ''}
      ${imgs.length > 1 ? `<div class="tiles">${imgs.filter((i) => i !== front).map((i) => `<div class="tile"><img src="${i.url || i.image}" alt="" loading="lazy"><span>${esc(meta.imageKinds[i.kind] || i.kind)}</span></div>`).join('')}</div>` : ''}
      <div data-form="qproduct">
        <label class="drop" id="qDrop"><span class="dz-hint"><svg class="ic" aria-hidden="true"><use href="#i-box"></use></svg><b>${imgs.length ? 'Change the product photo' : 'Click or drop your product photo'}</b><small>A sharp photo on a plain background works best</small></span>${front ? `<img src="${front.url}" alt="Product photo">` : ''}<input type="file" name="file" accept="image/jpeg,image/png,image/webp" data-change="qPreview"></label>
        <div class="grid">${field('Product name', 'name', pr?.name || '', 'maxlength="80" placeholder="e.g. Vitamin C Serum"')}
          ${pick('Video type', 'vtype', TYPES, QC.type || Object.keys(TYPES)[0])}${pick('Real size', 'place', SIZES, pr?.place || '')}
          ${area('Key benefits / what to say (optional)', 'description', pr?.description || '', 'Lightweight, absorbs fast, smells amazing…')}</div></div>
      <div class="row"><button class="btn primary" type="button" data-act="qSaveProduct">${pr ? 'Save product' : 'Add product'}</button>
        ${pr ? '<label class="btn">+ More angles<input type="file" accept="image/*" multiple hidden data-change="qAngles"></label>' : ''}</div>${pr ? aiPicturesRow(pr, true) : ''}</div>`;
    const who = `<div class="panel"><h2>2 · Persona</h2><div class="tiles">${realOnes().map((x) => `<button type="button" class="tile${x.id === p.creatorId ? ' sel' : ''}" data-act="pickCreator" data-id="${x.id}" aria-pressed="${x.id === p.creatorId}">${x.image ? `<img src="${x.image}" alt="" loading="lazy">` : '<span style="height:100px">No picture</span>'}<span>${esc(x.name)}</span></button>`).join('') || '<p class="meta">No personas yet.</p>'}</div></div>`;
    return prod + who + quickStage();
  }
  function quickStage() {
    const q = p.quick || {}, st = q.settings || {}, s = p.shots[0], m = meta.models.find((x) => x.id === (st.model || meta.defaultModel)) || meta.models[0];
    const durs = (m?.durations || [6]), dur = durs.includes(st.duration) ? st.duration : durs.includes(6) ? 6 : durs[0];
    const BEH = { talk: 'Creator talking', natural: 'Natural presence', product: 'Product demonstration', lifestyle: 'Lifestyle interaction', walk: 'Walking', fashion: 'Fashion movement', action: 'Full-body action' };
    const missing = !p.creatorId ? 'Choose a creator first.' : !p.productId ? 'Choose or add the product first.' : '';
    let h = `<div class="panel"><h2>3 · Prompt</h2>
      ${missing ? `<div class="flag">${missing}</div>` : ''}
      <h3>Start picture</h3>
      ${p.holding ? `<img src="${p.holding.url}" alt="Creator with the product" style="width:96px;aspect-ratio:9/16;object-fit:cover;border:1px solid var(--line)">` : ''}
      <div class="row"><button class="btn" type="button" data-act="holding" ${p.creatorId && p.productId ? '' : 'disabled'}>${p.holding ? 'Make it again' : 'Make the picture'} · ≈ ${money(p.holdingEstimate)}</button></div>
      <h3>Prompt</h3>
      <label class="wide">Idea (optional)<input type="text" id="qIdea" maxlength="600" placeholder="e.g. a calm morning routine"></label>
      <div class="row"><button class="btn" type="button" data-act="qConcepts" ${p.productId ? '' : 'disabled'}>Give me 4 concepts</button></div>
      ${QC.concepts.map((c, i) => `<div class="card"><header><b>${esc(c.title)}</b><button class="btn small" type="button" data-act="qUse" data-i="${i}">Use this</button></header><p style="margin:4px 0">“${esc(c.hook)}”</p><p class="meta">${esc(c.shots)}</p></div>`).join('')}
      <div data-form="quick"><label class="wide">Final prompt (edit freely, sent as written)<textarea name="prompt" style="min-height:110px" placeholder="What happens in the clip, and what the creator says…">${esc(q.prompt || '')}</textarea></label>
      <details class="settings"${st.model ? '' : ''}><summary><b>4 · Settings</b> <span class="meta">${esc(m?.name || 'Model')} · ${dur} s · ${esc(st.resolution || '720p')} · ${st.audio === false ? 'no sound' : 'sound on'}</span></summary><div class="grid">${pick('Model', 'model', modelMap(), st.model || meta.defaultModel)}${pick('Length', 'duration', Object.fromEntries(durs.map((d) => [d, d + ' s'])), dur)}
        ${pick('Resolution', 'resolution', { '480p': '480p', '720p': '720p', '1080p': '1080p' }, st.resolution || '720p')}${pick('Sound', 'audio', { true: 'On (the creator speaks)', false: 'Off' }, String(st.audio !== false))}
        ${pick('Motion', 'behaviour', BEH, st.behaviour || 'talk')}${pick('Intensity', 'intensity', { low: 'Low', medium: 'Medium', high: 'High' }, 'medium')}${pick('Camera', 'camera', { controlled: 'Controlled', fixed: 'Fixed', handheld: 'Handheld', tracking: 'Tracking' }, 'controlled')}</div>
      <div class="row"><button class="btn" type="button" data-act="qMotion">Plan the movement</button><span class="meta">Free. Adds a start, action and end pose.</span></div></details>
      <label class="wide" id="qMoveWrap" ${s?.movement ? '' : 'hidden'}>Movement plan (edit freely)<textarea name="movement" style="min-height:120px">${esc(s?.movement || '')}</textarea></label></div>
      <div class="total" data-vd="cost" data-label="Cost for this clip" data-value="${esc(s && s.price ? '≈ ' + money(s.price) : 'Save to see the price')}" data-state="${s?.blockers?.length ? 'blocked' : s && s.price ? 'estimate' : 'none'}"><span>Cost for this clip</span><b>${s && s.price ? '≈ ' + money(s.price) : 'Save to see the price'}</b></div>
      ${s?.blockers?.map((x) => `<div class="flag fail">${esc(x)}</div>`).join('') || ''}${(s?.warnings || []).map((x) => `<div class="flag">${esc(x)}</div>`).join('')}
      <div class="row"><button class="btn primary" type="button" data-act="qGenerate" ${missing || s?.job?.status === 'Generating' ? 'disabled' : ''}>${s?.job?.status === 'Generating' ? 'Making your clip…' : s?.clip ? 'Generate again' : 'Generate the clip'}</button></div></div>`;
    if (s?.job?.error) h += `<div class="flag fail">${esc(s.job.error)}</div>`;
    // while it is being made the button itself says so (live-button.js)
    if (s?.clip) h += `<div class="panel"><h2>Result</h2><video class="out" src="${s.clip}" controls playsinline></video>
      <div class="row"><a class="btn" href="${s.clip}?download=1">Download MP4</a>${s.stale ? '<span class="meta">The prompt or settings changed since this clip was made.</span>' : ''}</div>
      ${(s.job?.issues || []).map((x) => `<div class="flag">Clip check: ${esc(x)}</div>`).join('')}
      <div class="row"><button class="btn" type="button" data-act="goto" data-to="post">Add music and captions</button><button class="btn" type="button" data-act="goto" data-to="review">Quality check and export</button><button class="btn" type="button" data-act="promote">Add more shots (Full Campaign)</button></div></div>`;
    return h;
  }

  // ---------- painting ----------
  const VIEWS = { quick: quickStage, creator: creatorStage, product: productStage, director: directorStage, production: productionStage, post: postStage, review: reviewStage };
  function paint() {
    const open = [...document.querySelectorAll('#main [data-shot] details[open]')].map((d) => d.closest('[data-shot]').dataset.shot);
    $('bar').innerHTML = p.production === 'quick' ? `<details class="popts"><summary>Project · spent ${money(p.costs.total)}${p.costs.reused ? ` · reused ${money(p.costs.reused)}` : ''}</summary>
      <div class="row"><input type="text" id="pname" class="grow" value="${esc(p.name)}" maxlength="80" aria-label="Project name" data-change="rename"></div>
      <div class="row"><button class="btn small" type="button" data-act="duplicate">Duplicate</button><button class="btn small danger" type="button" data-act="delete">Delete</button></div></details>` : '';
    const quick = p.production === 'quick';
    if (quick && !['quick', 'post', 'review'].includes(stage)) stage = 'quick';
    if (!quick && stage === 'quick') stage = 'creator';
    $('stages').innerHTML = stagesOf().map(([k, label], i) => `<button type="button" data-act="goto" data-to="${k}" class="${(p.stages[k === 'quick' ? 'production' : k] || '').split(' ')[0]}" title="${esc(label)}: ${esc(p.stages[k === 'quick' ? 'production' : k] || '')}"${k === stage ? ' aria-current="step"' : ''}><i>${i + 1}</i><b>${SHORT[k] || label}</b></button>`).join('');
    $('stages').hidden = quick;
    $('main').innerHTML = quick ? (stage === 'quick' ? quickPage() : `<div class="row"><button class="btn small" type="button" data-act="goto" data-to="quick">← Back to the clip</button></div>${VIEWS[stage]()}`) : `<label class="adv-switch"><input type="checkbox" data-change="advToggle"${adv() ? ' checked' : ''}><i aria-hidden="true"></i><span><b>Advanced controls</b><small>${adv() ? 'Showing every setting' : 'Showing the essentials'}</small></span></label>${VIEWS[stage]()}`;
    // keep the current stage's tab fully in view on a narrow screen (sideways only)
    const tab = $('stages').querySelector('[aria-current]');
    if (tab) $('stages').scrollLeft += tab.getBoundingClientRect().left - $('stages').getBoundingClientRect().left;
    for (const id of open) $('main').querySelector(`[data-shot="${id}"] details`)?.setAttribute('open', '');
    window.VDUI?.hydrate($('main')); // React cost strip (the plain line shows if the script is missing)
    poll();
  }
  // while something is being made, look again every few seconds; never over a field being typed in
  function poll() {
    clearTimeout(timer);
    const going = p.render?.status === 'Generating' || p.jobs.some((j) => j.status === 'Generating');
    if (!going) return;
    timer = setTimeout(async () => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && $('main').contains(document.activeElement);
      if (busy || typing || document.hidden) return poll();
      try { const id = p.id; await api(`projects/${id}/refresh`, {}); const v = await api('projects/' + id); if (p.id === id) { set(v); window.dispatchEvent(new Event('spend-changed')); } } catch { poll(); }
    }, 5000);
  }

  // ---------- actions ----------
  const form = (name) => values($('main').querySelector(`[data-form="${name}"]`));
  // personas that don't look like a real person (cartoon, anime, 3D, fantasy) are left out of the lists; one already chosen for this project stays
  const realOnes = () => creators.filter((x) => x.real !== false || (p && x.id === p.creatorId));
  const reloadCreators = async () => { creators = (await api('creators')).creators; set(await api('projects/' + p.id)); };
  const reloadProducts = async () => { products = (await api('products')).products; set(await api('projects/' + p.id)); };
  const shotId = (el) => el.closest('[data-shot]').dataset.shot;
  async function saveBrief() { const el = $('main').querySelector('[data-form="brief"]'); if (el) await api('projects/' + p.id, { brief: values(el) }); }
  async function generate(s) {
    await post(`shot/${s.id}/generate`, { cost: s.price, again: !!s.clip && !s.stale });
    window.dispatchEvent(new Event('spend-changed'));
  }
  // Life videos: a credits slider on the confirm card. Every step down the slider lowers the picture size of all the shots (480p, 720p, 1080p, never above the plan),
  // so the person decides what to spend before anything starts. Nothing is saved until Confirm.
  const RES_ORDER = ['480p', '720p', '1080p'];
  async function lifeCredits(shots) {
    if (!p || p.production !== 'life' || !shots.length) return null;
    const { map } = await window.studio.models();
    const info = shots.map((s) => ({ s, m: map && map[s.model] }));
    if (info.some((x) => !x.m || !x.m.price || !x.s.genSeconds)) return null;
    const common = info.map((x) => x.m.res || []).reduce((a, b) => a.filter((r) => b.includes(r)));
    const cur = shots[0].resolution;
    if (shots.some((s) => s.resolution !== cur)) return null;
    const opts = RES_ORDER.filter((r) => common.includes(r) && RES_ORDER.indexOf(r) <= RES_ORDER.indexOf(cur));
    const priceAt = (r) => info.reduce((a, { s, m }) => { const row = m.price[r] || []; return a + s.genSeconds * (row[s.speech === 'native' ? 0 : 1] ?? row[0] ?? 0); }, 0);
    if (opts.length < 2 || !opts.includes(cur) || Math.abs(priceAt(cur) - shots.reduce((a, s) => a + s.price, 0)) > 0.01) return null; // only when the card's own numbers agree
    return { opts, priceAt, cur };
  }
  async function confirmShots(shots) {
    const title = shots.length > 1 ? `Generate ${shots.length} shots?` : 'Generate this shot?', note = 'Nothing is retried or switched to another model by itself.';
    const lc = await lifeCredits(shots);
    if (!lc) return (await window.studio.confirmSpend({ title, total: shots.reduce((a, s) => a + s.price, 0), rows: shots.map((s) => [`${meta.shotTypes[s.type]} · ${s.genSeconds} s`, `${s.model} (${s.provider}) ≈ ${money(s.price)}`]), note })) ? { res: null } : false;
    let chosen = lc.cur;
    const at = (r) => ({ total: lc.priceAt(r), rows: shots.map((s) => [`${meta.shotTypes[s.type]} · ${s.genSeconds} s`, `${s.model} (${s.provider})`]).concat([['Picture size', r]]), note: r === lc.cur ? note : `Lower picture size to stay inside your credits. ${note}` });
    const ok = await window.studio.confirmSpend({ title, ...at(chosen), slider: { label: 'Credits to spend', min: +lc.priceAt(lc.opts[0]).toFixed(2), max: +lc.priceAt(lc.cur).toFixed(2), step: 0.01, value: +lc.priceAt(lc.cur).toFixed(2),
      loText: lc.opts[0] + ', smallest picture', hiText: lc.cur + ', as planned',
      update: (v) => { chosen = [...lc.opts].reverse().find((r) => lc.priceAt(r) <= v + 0.005) || lc.opts[0]; return at(chosen); } } });
    return ok ? { res: chosen === lc.cur ? null : chosen } : false;
  }
  // after Confirm: the chosen picture size is saved and the plan approved again (it is the same plan), then the shots are read fresh so the prices match
  async function applyChoice(c, shots) {
    if (c && c.res) { const was = p.approvedNow; await api(`projects/${p.id}/all`, { resolution: c.res }); if (was) await api(`projects/${p.id}/approve`, {}); set(await api('projects/' + p.id)); }
    return shots.map((s) => p.shots.find((x) => x.id === s.id) || s);
  }

  const ACTIONS = {
    goto: async (el) => { stage = el.dataset.to; say(''); paint(); $('stages').scrollIntoView({ block: 'start', behavior: 'smooth' }); },
    newLife: async () => { const v = await api('projects', NEWP.life); await loadList(); stage = 'creator'; await open(v.id); },
    lifeFormat: async (el) => { const f = meta.life.formats[el.dataset.f]; if (!f) return; const sc = el.closest('.life-formats'), left = sc ? sc.scrollLeft : 0; await api('projects/' + p.id, { brief: { format: el.dataset.f, duration: f.seconds, places: [] } }); set(await api('projects/' + p.id)); const nsc = document.querySelector('.life-formats'); if (nsc) nsc.scrollLeft = left; },
    lifeReset: async () => { await api('projects/' + p.id, { brief: { places: [] } }); set(await api('projects/' + p.id)); },
    lifePlace: async (el) => {
      const cur = p.brief.places && p.brief.places.length ? p.brief.places : (meta.life.formats[p.brief.format] || {}).places || [], k = el.dataset.k;
      const nextPlaces = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k].slice(-6);
      await api('projects/' + p.id, { brief: { places: nextPlaces } }); set(await api('projects/' + p.id));
    },
    addReset: async () => { apSave(null); paint(); },
    removeMotion: async () => { await api(`projects/${p.id}/motion`, null, 'DELETE'); set(await api('projects/' + p.id)); },
    new: async () => { const v = await api('projects', { name: 'New campaign', production: 'campaign' }); await loadList(); stage = 'creator'; await open(v.id); },
    designProduct: async () => {
      const idea = ($('main').querySelector('[data-form="design"] [name=idea]') || {}).value || '';
      if (!await window.studio.confirmSpend({ title: 'Design a product with the AI?', total: PIC_PRICE, rows: [['Listing', 'the AI writes the name and description'], ['Picture', 'one front photo of the new product (Gemini image)']] })) return;
      const saved = await api('products/design', { idea, cost: PIC_PRICE });
      window.dispatchEvent(new Event('spend-changed'));
      editingProduct = false; await api('projects/' + p.id, { productId: saved.id }); await reloadProducts();
    },
    productAngles: async () => {
      const miss = missingAngles(p.product?.images || []); if (!miss.length) return;
      if (!await window.studio.confirmSpend({ title: `Make ${miss.length} more picture${miss.length > 1 ? 's' : ''} of your product?`, total: PIC_PRICE * miss.length, rows: [['Pictures', miss.map((k) => meta.imageKinds[k]).join(', ')], ['Made from', 'your own product photo, same item']] })) return;
      await api(`products/${p.productId}/angles`, { cost: PIC_PRICE * miss.length });
      window.dispatchEvent(new Event('spend-changed')); await reloadProducts();
    },
    qSaveProduct: async () => {
      const el = $('main').querySelector('[data-form="qproduct"]'), v = values(el), file = el.querySelector('[name=file]').files[0], old = editingProduct ? null : p.product;
      if (!v.name.trim()) throw new Error('Give the product a name.');
      QC.type = v.vtype;
      const saved = await api('products', { id: old?.id, name: v.name, description: v.description, place: v.place, features: old?.features || [] });
      if (file) { for (const i of (old?.images || []).filter((x) => x.kind === 'front')) await api(`products/${saved.id}/files/${i.id}`, null, 'DELETE'); await api(`products/${saved.id}/image`, { image: await shrink(file), kind: 'front' }); }
      editingProduct = false;
      await api('projects/' + p.id, { productId: saved.id }); await reloadProducts();
    },
    setMode: async (el) => {
      const mode = el.dataset.mode; if (p && p.production === mode) return;
      const have = list.find((x) => x.production === mode && x.empty);
      if (have) { stage = mode === 'quick' ? 'quick' : 'creator'; await open(have.id); }
      else await ACTIONS[mode === 'quick' ? 'newQuick' : mode === 'life' ? 'newLife' : 'new']();
      try { localStorage.setItem('ugcMode', mode); } catch {}
      await loadList();
    },
    openProject: async (el) => { await open(el.dataset.id); await loadList(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
    newQuick: async () => {
      // a blank quick clip is reused instead of piling up empty ones
      if (p && p.production === 'quick' && !p.productId && !p.creatorId && !p.plan) { stage = 'quick'; paint(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      const v = await api('projects', { name: 'Quick clip', production: 'quick' }); await loadList(); stage = 'quick'; QC = { concepts: [], plan: '' }; await open(v.id); },
    promote: async () => { if (!confirm('Make this a Full Campaign? Your product, creator, picture, clip and costs are kept.')) return; await post('promote'); stage = 'director'; paint(); },
    qConcepts: async () => {
      const idea = [QC.type ? 'Video type: ' + (TYPES[QC.type] || QC.type) + '.' : '', $('qIdea')?.value || ''].join(' ').trim();
      if (!await window.studio.confirmSpend({ title: 'Write four concepts?', total: 0.01, rows: [['Writer', 'a small text request (AI credits, free Gemini if it fails)']], note: 'About one cent.' })) return;
      await quickSave(); const j = await api(`projects/${p.id}/quick/concepts`, { idea }); QC.concepts = j.concepts; set(await api('projects/' + p.id)); window.dispatchEvent(new Event('spend-changed'));
    },
    qUse: async (el) => { const c = QC.concepts[+el.dataset.i]; if (!c) return; $('main').querySelector('[name=prompt]').value = `${c.shots} The creator says: "${c.script}"`; },
    qMotion: async () => {
      const v = form('quick');
      const j = await api(`projects/${p.id}/quick/motion`, { behaviour: v.behaviour, intensity: v.intensity, camera: v.camera, seconds: v.duration });
      $('main').querySelector('[name=movement]').value = j.text.trim(); $('qMoveWrap').hidden = false;
    },
    qGenerate: async () => {
      await quickSave();
      const s = p.shots[0];
      if (!s || !s.price) throw new Error(s?.blockers?.[0] || 'There is no price for this model right now.');
      if (s.blockers.length) throw new Error(s.blockers[0]);
      const again = !!s.clip && !s.stale;
      if (!await window.studio.confirmSpend({ title: again ? 'Generate this clip again?' : 'Generate this clip?', total: s.price, rows: [[`${s.genSeconds} s clip`, `${s.model} (${s.provider}) ≈ ${money(s.price)}`]], note: 'Nothing is retried or switched to another model by itself.' })) return;
      const v = form('quick');
      await post('quick/generate', { ...quickBody(v), cost: s.price, again }); window.dispatchEvent(new Event('spend-changed'));
    },
    duplicate: async () => { const v = await api(`projects/${p.id}/duplicate`, {}); await loadList(); await open(v.id); say(''); },
    delete: async () => { if (!confirm(`Delete “${p.name}” and its assembled videos?`)) return; await api('projects/' + p.id, null, 'DELETE'); p = null; await loadList(); if (list[0]) await open(list[0].id); else await ACTIONS.new(); },
    mode: async () => patch({ mode: adv() ? 'simple' : 'advanced' }),
    pickCreator: async (el) => patch({ creatorId: el.dataset.id }),
    addCreator: async () => {
      const el = $('main').querySelector('[data-form="newCreator"]'), name = el.querySelector('[name=name]').value.trim(), file = el.querySelector('[name=file]').files[0];
      if (!name || !file) throw new Error('Give the creator a name and a picture.');
      const r = await fetch('/api/influencers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, image: await shrink(file) }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not save.');
      await api('projects/' + p.id, { creatorId: j.id }); await reloadCreators();
    },
    makeView: async (el) => {
      const slot = el.dataset.slot, view = MAKEABLE[slot], c = p.creator; if (!view || !c) return;
      if (!await window.studio.confirmSpend({ title: `Make the ${meta.slots[slot].toLowerCase()} picture?`, total: VIEW_PRICE, rows: [['Picture', 'one image of the same person, made from the main picture']], note: 'It is saved on this persona, so every project can use it.' })) return;
      const r = await fetch(`/api/influencers/${c.id}/profiles`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ views: [view] }) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `Could not start (${r.status}).`);
      el.textContent = 'Making…';
      for (let i = 0; i < 90; i++) {
        await new Promise((ok) => setTimeout(ok, 2000));
        const q = await (await fetch(`/api/influencers/${c.id}/profiles`)).json().catch(() => ({}));
        if (q.running) continue;
        if (q.error) throw new Error(q.error);
        if (q.failed && q.failed.length) throw new Error(`The picture could not be made: ${q.failed[0].error}`);
        break;
      }
      window.dispatchEvent(new Event('spend-changed')); await reloadCreators();
    },
    approveCreator: async () => { await api(`creators/${p.creatorId}/approve`, {}); await reloadCreators(); },
    dropRef: async (el) => { await api(`creators/${p.creatorId}/refs/${el.dataset.id}`, null, 'DELETE'); await reloadCreators(); },
    saveProfile: async () => {
      const v = form('profile');
      const pronunciation = v.pron.split('\n').map((l) => l.split('=')).filter((x) => x.length === 2).map(([word, s]) => ({ word: word.trim(), say: s.trim() }));
      await api('creators/' + p.creatorId, { ...v, voice: { voice: v.voice, model: meta.voices.find((x) => x.voice === v.voice)?.model || '', language: v.language, accent: v.accent, pace: v.pace, pronunciation, elevenId: v.elevenId ?? (p.creator?.profile?.voice?.elevenId || '') } });
      await reloadCreators();
    },
    hearVoice: async () => {
      const v = form('profile');
      const r = await fetch(`/api/studio/creators/${p.creatorId}/preview`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voice: v.voice }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No sample.');
      const a = new Audio(URL.createObjectURL(await r.blob())); a.controls = true; $('voiceOut').replaceChildren(a); a.play().catch(() => {});
    },
    saveProduct: async () => {
      const v = form('product'), old = editingProduct ? null : p.product;
      const body = { ...v, id: old?.id };
      if (!adv()) body.features = old?.features || []; // the description is only background for the writer; it is never stated as a proven fact
      else body.brand = { color: v.color === '#000000' ? '' : v.color, guidelines: v.guidelines };
      const file = body.file; delete body.file; const saved = await api('products', body);
      const input = $('main').querySelector('[data-form="product"] [name=file]'), pic = input && input.files[0];
      if (pic) { for (const i of (old?.images || []).filter((x) => x.kind === 'front')) await api(`products/${saved.id}/files/${i.id}`, null, 'DELETE'); await api(`products/${saved.id}/image`, { image: await shrink(pic), kind: 'front' }); }
      editingProduct = false;
      await api('projects/' + p.id, { productId: saved.id }); await reloadProducts();
    },
    dropFile: async (el) => { await api(`products/${p.productId}/files/${el.dataset.id}`, null, 'DELETE'); await reloadProducts(); },
    write: async () => { await saveBrief(); await post('write', { fresh: !!p.writing }); },
    useScript: async (el) => { await saveBrief(); await post('plan', { script: +el.dataset.i, hook: $('hookText')?.value || null }); },
    ownPlan: async () => { const text = $('ownScript').value; await saveBrief(); await post('plan', { text }); },
    saveShot: async (el) => { const card = el.closest('[data-shot]'), v = values(card.querySelector('[data-form="shot"]')); delete v.perform; await post('shot/' + card.dataset.shot, v); },
    moveShot: async (el) => post('shot/' + shotId(el), { move: +el.dataset.d }),
    addShot: async (el) => post('shot/' + shotId(el), { add: true }),
    removeShot: async (el) => post('shot/' + shotId(el), { remove: true }),
    approve: async () => {
      try { await post('approve'); } catch (e) {
        if (!e.weakStory) throw e;
        if (!confirm(e.message + '\n\nApprove it anyway and pay for the clips?')) return;
        await post('approve', { weak: true });
      }
    },
    holding: async () => {
      if (!await window.studio.confirmSpend({ title: 'Make the creator-with-product picture?', total: p.holdingEstimate, rows: [['Image model', 'Gemini image, AI credits']] })) return;
      await post('holding', { cost: p.holdingEstimate }); window.dispatchEvent(new Event('spend-changed'));
    },
    gen: async (el) => { const s = p.shots.find((x) => x.id === shotId(el)); const c = await confirmShots([s]); if (c) await generate((await applyChoice(c, [s]))[0]); },
    genAll: async () => {
      const todo = p.shots.filter((s) => s.source === 'video' && (!s.clip || s.stale) && !s.blockers.length && s.job?.status !== 'Generating');
      const c = await confirmShots(todo); if (!c) return;
      for (const s of await applyChoice(c, todo)) await generate(s); // stops at the first refusal
    },
    voice: async (el) => {
      const url = `shot/${shotId(el)}/voice`;
      try { await post(url, {}); } catch (e) {
        if (!e.needsConfirm) throw e;
        if (await window.studio.confirmSpend({ title: 'Make this voice line?', total: e.price, rows: [['Words', 'the narration of this shot']] })) { await post(url, { confirm: true }); window.dispatchEvent(new Event('spend-changed')); }
      }
    },
    checkWords: async (el) => post(`shot/${shotId(el)}/check`),
    swapVoice: async (el) => { if (!confirm('Re-voice this clip with the creator\u2019s ElevenLabs voice? It uses your ElevenLabs credits (the app shows no price for them).')) return; await post(`shot/${shotId(el)}/swap`); },
    revertVoice: async (el) => post(`shot/${shotId(el)}/revert`),
    savePost: async () => savePost(),
    assemble: async () => { await savePost(); if (!(await phoneAssemble())) await post('assemble'); },
    decide: async (el) => {
      const key = el.parentElement.dataset.key, d = el.getAttribute('aria-pressed') === 'true' ? '' : el.dataset.d;
      await post('decide', { key, decision: d });
      if (d === 'fix') say('Marked to fix. Change the shot or settings, then assemble again. Nothing is changed for you.');
    },
    release: async () => {
      if (!confirm('Release the hold? Only do this after watching the ad: the check said ' + (p.held || []).join('; ') + '.')) return;
      await post('release');
      say('Released. This ad can be exported now; a new join is checked again.');
    },
    export: async () => {
      try { await post('export'); } catch (e) {
        if (!e.openFindings || !confirm(e.message + '\n\nExport anyway?')) throw e;
        await post('export', { force: true });
      }
      await loadList();
    },
    compare: async () => {
      const { items } = await api(`projects/${p.id}/compare`);
      $('compare').innerHTML = `<table><tr><th>Version</th><th>Hook</th><th>Length</th><th>Cost</th><th>QC</th></tr>${items.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.hook.slice(0, 60))}</td><td>${x.seconds ?? '—'} s</td><td>${money(x.cost)}</td><td>${x.score ?? '—'}</td></tr>`).join('')}</table>`;
    },
    judge: async (el) => {
      const row = el.closest('[data-job]'), out = row.querySelector('.meta');
      const get = await fetch('/api/intel/judge'), plan = await get.json();
      if (!get.ok) throw new Error(plan.error);
      if (!plan.enabled) return void (out.textContent = 'The AI judge is off. Turn it on in CORE.');
      const hit = plan.shots.find((x) => x.id === row.dataset.job);
      if (!hit) return void (out.textContent = 'Nothing to judge for this clip (already judged, or no longer kept).');
      if (!confirm(`Judge this clip with ${plan.model}? About ${money(hit.cost)}.`)) return;
      const r = await fetch('/api/intel/judge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: hit.id, confirm: true, maxCost: hit.cost }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error);
      out.textContent = `${j.ai?.verdict || j.outcome}: ${j.ai?.summary || ''} (${money(j.charged)})`;
    },
  };
  async function savePost() {
    const v = form('post'), o = p.post;
    const val = (k, d) => (k in v ? v[k] : d);
    await patch({ post: { preset: v.preset, width: val('width', o.width), height: val('height', o.height), trimSilence: v.trim, disclosure: v.disclosure,
      captions: { on: v.capOn, position: val('position', o.captions.position), font: val('font', o.captions.font), size: val('size', o.captions.size), margin: val('margin', o.captions.margin), color: val('color', o.captions.color), outline: val('outline', o.captions.outline) },
      grade: { on: v.gradeOn, match: o.grade.match, look: val('look', o.grade.look), strength: val('strength', o.grade.strength) },
      music: { mood: v.mood, below: val('below', o.music.below) } } });
  }
  const CHANGES = {
    advToggle: async (el) => patch({ mode: el.checked ? 'advanced' : 'simple' }),
    qPreview: async (el) => {
      const f = el.files[0], zone = el.closest('.drop'); if (!f || !zone) return;
      let im = zone.querySelector('img'); if (!im) { im = document.createElement('img'); zone.append(im); }
      im.src = URL.createObjectURL(f); zone.classList.add('has');
      const root = el.closest('[data-form]'), n = root?.querySelector('[name=name]'), d = root?.querySelector('[name=description]');
      // the AI looks at the photo, fills the name and description and saves the product: nothing to type
      const guess = f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').slice(0, 80);
      if (n && !n.value.trim()) n.value = guess;
      if (!root || !['product', 'qproduct'].includes(root.dataset.form)) return;
      say('Reading your photo…');
      let ai = null; try { ai = await api('products/autofill', { image: await shrink(f, 1000) }); } catch (e) { say(''); }
      if (!ai) return;
      say(''); window.dispatchEvent(new Event('spend-changed'));
      if (n && (!n.value.trim() || n.value === guess)) n.value = ai.name;
      if (d && !d.value.trim()) d.value = ai.description;
      const c = root.querySelector('[name=category]'); if (c && !c.value.trim()) c.value = ai.category;
      await (root.dataset.form === 'qproduct' ? ACTIONS.qSaveProduct() : ACTIONS.saveProduct());
    },
    qAngles: async (el) => { for (const f of [...el.files].slice(0, 6)) await api(`products/${p.productId}/image`, { image: await shrink(f), kind: 'angle' }); await reloadProducts(); },
    rename: async (el) => { await patch({ name: el.value }); await loadList(); },
    addRef: async (el) => { const slot = form('newRef').slot; await api(`creators/${p.creatorId}/refs`, { slot, image: await shrink(el.files[0]) }); await reloadCreators(); },
    pickProduct: async (el) => { editingProduct = !el.value; if (el.value) await patch({ productId: el.value }); else paint(); },
    addImages: async (el) => { const kind = form('productFile').kind; for (const f of el.files) await api(`products/${p.productId}/image`, { image: await shrink(f), kind }); await reloadProducts(); },
    addVideo: async (el) => { await api(`products/${p.productId}/video`, el.files[0]); await reloadProducts(); },
    hookPick: async (el) => { $('hookText').value = el.value; },
    perform: async (el) => { if (el.value) await post('shot/' + shotId(el), { perform: el.value }); },
    allModel: async (el) => { if (el.value) await post('all', { model: el.value }); },
    apVideo: async (el) => {
      const f = el.files && el.files[0]; if (!f) return;
      const c = creators.find((x) => x.id === p.creatorId); if (!c) throw new Error('Choose a creator first.');
      const src = await AddPersona.upload(f), costs = await AddPersona.costs(src.duration).catch(() => null);
      apSave({ key: 'ugc-' + p.id, token: src.token, secs: src.duration, who: { id: c.id, name: c.name, image: c.image || '' }, costs, n: costs && costs.previewCount }); paint();
    },
    uploadMotion: async (el) => { await api(`projects/${p.id}/motion`, el.files[0]); set(await api('projects/' + p.id)); },
    uploadClip: async (el) => { await api(`projects/${p.id}/shot/${shotId(el)}/upload`, el.files[0]); set(await api('projects/' + p.id)); },
  };

  for (const ev of ['dragover', 'dragleave', 'drop']) document.addEventListener(ev, (e) => {
    const z = e.target.closest && e.target.closest('.drop'); if (!z) return;
    e.preventDefault();
    z.classList.toggle('over', ev === 'dragover');
    if (ev === 'drop' && e.dataTransfer.files[0]) { const i = z.querySelector('input'); i.files = e.dataTransfer.files; i.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  document.addEventListener('click', (e) => {
    const el = e.target.closest('.wrap [data-act]');
    if (el && ACTIONS[el.dataset.act]) act(() => ACTIONS[el.dataset.act](el), el);
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'project') return void act(async () => { try { await open(el.value); } catch (e) { if (p) $('project').value = p.id; throw e; } }); // a project that can't be opened leaves the page on the one that is shown
    if (el.dataset.change && CHANGES[el.dataset.change]) return void act(() => CHANGES[el.dataset.change](el));
    // the format and the preset change which fields are shown
    if (el.closest('[data-form="brief"]') && el.name === 'format') act(async () => { await saveBrief(); set(await api('projects/' + p.id)); });
    if (el.name === 'preset') act(savePost);
  });

  if (window.AddPersona) { // the Add card: its clicks and typing, and its running plan or video followed, also after a reload
    const upd = (st) => { apSave(st); paint(); };
    AddPersona.bind($('main'), () => apState(), upd);
    AddPersona.follow(() => { const st = p && apState(); return st ? [st] : []; }, upd);
  }
  start().catch((e) => { $('main').innerHTML = ''; say(e.message); });
})();
