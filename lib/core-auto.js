// Core's clock: scheduled runs (a cron job: at the set time Core does the task and messages the result), reminders, videos made (and posted) at a set time, and the low-credit alert.
// A reminder starts as soon as Core sets it. Anything that spends credits or posts waits for the owner to tap Turn on
// on its card, with its price cap, time and privacy shown; after that it runs by itself, on this server.
// A video is made the way the app makes one: an AI film (script -> Orchestrator -> Director inside the cap -> background run)
// or a map documentary (researched script -> map plan -> narrated and drawn). Either way it is checked before it is posted.
const path = require("path");
const crypto = require("crypto");
const { persistentMap } = require("./store");

const short = (s, n) => String(s == null ? "" : s).slice(0, n);
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const NARRATORS = ["sarah", "jessica", "alice", "lily", "george", "brian", "daniel", "will"];
const LATE = 2 * 3600e3; // a paid run this far past its time (the server was off) is skipped, not fired late

function partsIn(tz, t) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(t).map((x) => [x.type, +x.value]));
  return { y: p.year, m: p.month, d: p.day, h: p.hour % 24, min: p.minute };
}
// the moment a wall-clock time happens in a time zone
function zoned(tz, y, m, d, h, min) {
  const want = Date.UTC(y, m - 1, d, h, min);
  let t = want;
  for (let i = 0; i < 3; i++) { const p = partsIn(tz, t); t += want - Date.UTC(p.y, p.m - 1, p.d, p.h, p.min); }
  return t;
}
// the next time a schedule is due after `from`, or null when it is over
function nextRun(when, tz, from) {
  const [h, min] = String(when.time).split(":").map(Number);
  if (when.repeat === "once") { const [y, m, d] = String(when.date).split("-").map(Number), t = zoned(tz, y, m, d, h, min); return t > from ? t : null; }
  const p = partsIn(tz, from);
  for (let i = 0; i < 9; i++) {
    const day = new Date(Date.UTC(p.y, p.m - 1, p.d + i)), t = zoned(tz, day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), h, min);
    if (t > from && (when.repeat === "daily" || when.days.includes(day.getUTCDay()))) return t;
  }
  return null;
}
function readWhen(a, tz, now) {
  const m = String(a.time || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error("Give the time as HH:MM, 24-hour (for example 18:30).");
  const time = m[1].padStart(2, "0") + ":" + m[2], repeat = ["once", "daily", "weekly"].includes(a.repeat) ? a.repeat : "once";
  if (repeat === "daily") return { repeat, time };
  if (repeat === "weekly") {
    const days = [...new Set((Array.isArray(a.days) ? a.days : []).map((d) => DAYS.findIndex((x) => x.toLowerCase() === String(d).slice(0, 3).toLowerCase())).filter((d) => d >= 0))].sort();
    if (!days.length) throw new Error("Say which days, for example [\"Mon\",\"Thu\"].");
    return { repeat, time, days };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(a.date || ""))) throw new Error("Give the date as YYYY-MM-DD.");
  const when = { repeat, time, date: a.date };
  if (!nextRun(when, tz, now)) throw new Error("That date and time have already passed.");
  return when;
}
function whenText(when) {
  if (when.repeat === "daily") return "Every day at " + when.time;
  if (when.repeat === "weekly") return "Every " + when.days.map((d) => DAYS[d]).join(", ") + " at " + when.time;
  const [y, mo, d] = when.date.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d)).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }) + " at " + when.time;
}

function createAuto({ dir, base, headers = () => ({}), runner, push, brain, balance, check = async () => ({ ok: true }), tz = () => "Australia/Sydney", inOwner = (f) => f(), fetchImpl = fetch, now = Date.now, send, readBody, isGuest = () => false, ideas = () => [] }) {
  const items = persistentMap(path.join(dir, "automations.json"), { max: 120 });
  const meta = persistentMap(path.join(dir, "alerts.json"), { max: 10 });
  const busy = new Set(); // items whose video is being started in this process
  const save = (it) => { items.set(it.id, it); items.flush(); };
  const alert = () => ({ below: 70, told: false, ...(meta.get("credits") || {}) });
  // everything Core has to say on its own waits here until the Core page shows it as a message, and goes to the phone too
  const inbox = () => (meta.get("inbox") || { list: [] }).list;
  const tell = (title, body, say = body, cards = {}) => {
    meta.set("inbox", { list: [...inbox(), { id: "n" + crypto.randomBytes(6).toString("hex"), at: now(), text: short(say, 9000), ...cards }].slice(-50) }); meta.flush();
    return push.notify("owner", { title, body: short(body, 160), url: "/scripts" }).catch((e) => console.error("core notification:", e.message));
  };
  const view = (it) => ({ id: it.id, kind: it.kind, title: it.title, when: whenText(it.when), on: !!it.on, next: it.next || null, running: !!it.run,
    last: it.last || null, ...(it.kind === "run" ? { task: it.task } : {}), ...(it.kind === "video" ? { style: it.style || "film", seconds: it.seconds, credits: it.credits, post: it.post || null } : {}) });
  const list = () => [...items.values()].sort((a, b) => a.createdAt - b.createdAt).map(view);

  function create(a) {
    const kind = ["video", "run"].includes(a.kind) ? a.kind : "reminder", when = readWhen(a, tz(), now());
    const title = short(a.title || a.topic || "", 140).trim();
    if (!title) throw new Error(kind === "video" ? "Say what the video is about." : "Say what to remind them of.");
    if ([...items.values()].length >= 100) throw new Error("There are already 100 reminders and schedules. Delete some first.");
    const it = { id: "a" + crypto.randomBytes(6).toString("hex"), kind, title, when, createdAt: now(), on: kind === "reminder" };
    if (kind === "run") {
      it.task = short(a.task, 2000).trim();
      if (!it.task) throw new Error("Say what Core should do on each run.");
    }
    if (kind === "video") {
      it.topic = short(a.topic || title, 1500);
      it.style = a.style === "map" ? "map" : "film";
      const map = it.style === "map";
      it.seconds = Math.max(map ? 20 : 10, Math.min(60, Math.round(Number(a.seconds) || (map ? 45 : 25))));
      it.credits = Math.max(30, Math.min(1000, Math.round(Number(a.credits) || (map ? 50 : 100))));
      if (["youtube", "tiktok"].includes(a.post_to)) it.post = { platform: a.post_to, privacy: ["public", "unlisted", "private"].includes(a.privacy) ? a.privacy : "private" };
    }
    if (it.on) it.next = nextRun(when, tz(), now());
    save(it);
    return view(it);
  }
  function change(id, action) {
    const it = items.get(String(id || "")); if (!it) return null;
    if (action === "delete") { items.delete(it.id); items.flush(); return { id: it.id, deleted: true }; }
    if (action === "off") { it.on = false; it.next = null; }
    else if (action === "on") {
      const next = nextRun(it.when, tz(), now());
      if (!next) throw Object.assign(new Error("That date and time have already passed. Ask Core for a new time."), { status: 400 });
      it.on = true; it.next = next;
    }
    save(it);
    return view(it);
  }

  // a week of ideas becomes a week of videos, one per day, all switched off: nothing is made until the owner turns one on.
  // Planning again replaces only the drafts nobody touched.
  function planWeek(list) {
    const t = now(), p = partsIn(tz(), t), made = [];
    for (const it of [...items.values()]) if (it.draft && !it.on && !it.run && !it.last) items.delete(it.id);
    (Array.isArray(list) ? list : []).slice(0, 7).forEach((x, i) => {
      const time = /^([01]?\d|2[0-3]):[0-5]\d$/.test(x.time || "") ? x.time : "18:00";
      const base = { kind: "video", title: x.title, topic: [x.title, x.hook, x.why].filter(Boolean).join(". "), seconds: x.seconds, repeat: "once", time };
      const spread = new Date(Date.UTC(p.y, p.m - 1, p.d + 1 + i)).toISOString().slice(0, 10);
      let v; try { v = create({ ...base, date: x.date || spread }); } catch { v = create({ ...base, date: spread }); } // a day that has passed or is not a date
      items.get(v.id).draft = true; made.push(v);
    });
    items.flush();
    return made;
  }
  // the next 7 days, each with what happens on it; further off goes to later
  function week() {
    const t = now(), p = partsIn(tz(), t), dayOf = (x) => { const q = partsIn(tz(), x); return new Date(Date.UTC(q.y, q.m - 1, q.d)).toISOString().slice(0, 10); };
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(Date.UTC(p.y, p.m - 1, p.d + i));
      return { date: d.toISOString().slice(0, 10), name: DAYS[d.getUTCDay()], day: d.getUTCDate(), today: i === 0, items: [] };
    });
    const later = [];
    for (const it of items.values()) {
      const v = { ...view(it), time: it.when.time };
      if (it.run) days[0].items.push({ ...v, now: true });
      let at = nextRun(it.when, tz(), t), first = true;
      while (at) {
        const day = days.find((d) => d.date === dayOf(at));
        if (!day) { if (first) later.push({ ...v, at }); break; }
        day.items.push(v); first = false;
        at = it.when.repeat === "once" ? null : nextRun(it.when, tz(), at);
      }
    }
    for (const d of days) d.items.sort((a, b) => (b.now ? 1 : 0) - (a.now ? 1 : 0) || a.time.localeCompare(b.time));
    return { days, later: later.sort((a, b) => a.at - b.at), ideas: ideas().length, time_zone: tz() };
  }

  async function call(method, p, body, ms = 200000) {
    const r = await fetchImpl(base() + p, { method, headers: { "Content-Type": "application/json", ...headers() }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(short(j.error || p + " answered " + r.status, 240));
    return j;
  }
  function finish(it, ok, text, url, say) {
    delete it.run;
    it.last = { at: now(), ok, text: short(text, 300), ...(url ? { url } : {}) };
    if (items.get(it.id)) save(it); // deleted while it ran: it stays deleted
    try { brain.log(`${{ video: "Video", run: "Scheduled run", reminder: "Reminder" }[it.kind]} "${it.title}": ${text}`); } catch (e) { console.error("brain log:", e.message); }
    if (it.kind === "run") return void tell("Core could not finish a scheduled run", it.title + ": " + text, `I couldn't finish your scheduled run "${it.title}": ${text}`);
    if (it.kind === "reminder") return void tell("Reminder", it.title, "Reminder: " + it.title);
    if (say) return void tell("Video posted", say, say + (url && /^https:/.test(url) ? "\n" + url : ""));
    tell(ok ? "Core finished your video" : "Core could not finish a video", it.title + ": " + text, ok ? `Your video "${it.title}" is done: ${text}${url && /^https:/.test(url) ? "\n" + url : ""}` : `I couldn't finish your video "${it.title}": ${text}`);
  }

  // a map documentary: a new true story each time, researched, then narrated and drawn on this server
  async function startMap(it) {
    const made = it.made || [];
    const w = await call("POST", "/api/explainer/script", { look: "map", research: true, seconds: it.seconds,
      idea: `${it.topic}\nTell ONE specific true story that travels between real places.${made.length ? " It must be a different story from these, which were already made: " + made.join(" | ") : ""}\n${brain.promptText()}` });
    if (!w.script) throw new Error("the script could not be written");
    const planned = await call("POST", "/api/mapdoc/plan", { script: w.script, title: w.title });
    const cost = Math.ceil((planned.cost || 0) * 100);
    if (cost > it.credits * 0.9) throw new Error(`the voice alone would cost about ${cost} credits, too close to your ${it.credits} limit. Nothing was made`);
    if (!items.get(it.id) || !items.get(it.id).on) { delete it.run; if (items.get(it.id)) save(it); return; } // switched off while it was planning
    const voice = ["george", "brian", "daniel", "adam", "bill", "sarah", "alice", "lily"][Math.floor(Math.random() * 8)];
    it.run = { at: now(), stage: "submitting" }; save(it); // on disk before the voice is bought
    const out = await call("POST", "/api/mapdoc/render", { plan: planned.plan, voice });
    if (!out.id) throw new Error("the map video could not be started");
    const title = short(w.title || planned.plan.title || it.title, 100);
    it.made = [...made, title].slice(-30);
    it.run = { at: now(), stage: "making", map: out.id, title }; save(it);
  }

  // script, plan, models, then hand the scenes to the background runner. Each paid scene is guarded there.
  async function startVideo(it) {
    busy.add(it.id);
    it.run = { at: now(), stage: "writing" }; save(it);
    try {
      const have = await balance();
      if (have != null && have < it.credits) throw new Error(`only ${Math.floor(have)} credits left and this video may use up to ${it.credits}. Nothing was made`);
      if (it.style === "map") return await startMap(it);
      const w = await call("POST", "/api/scripts", { agent: false, length: it.seconds, messages: [{ role: "user", content:
        `Write a ${it.seconds} second narrated short video script, told by one narrator. Make it new: not one of your earlier scripts. Topic: ${it.topic}\n${brain.promptText()}` }] });
      if (!w.reply) throw new Error("the script could not be written");
      const plan = await call("POST", "/api/plan", { script: w.reply + "\n\nTell it with a narrator: every shot has its narration line.", total: it.seconds, aspect: "9:16", look: "auto", coverage: "budget" });
      const d = await call("POST", "/api/director", { page: "story", aspect: "9:16", budget: it.credits * 0.8 / 100, film: {},
        scenes: plan.scenes.map((s) => ({ title: s.title, prompt: s.prompt, seconds: s.seconds, key: !!s.key })) });
      const picked = d.plan && d.plan.scenes;
      if (!Array.isArray(picked) || !picked.length) throw new Error("the Director could not choose models");
      const cost = d.cost && d.cost.total != null ? Math.ceil(d.cost.total * 100) : null;
      if (cost != null && cost > it.credits * 0.9) throw new Error(`the video would cost about ${cost} credits, too close to your ${it.credits} limit. Nothing was made`);
      const scenes = plan.scenes.slice(0, picked.length), voice = NARRATORS[Math.floor(Math.random() * NARRATORS.length)];
      const title = short(plan.title || it.title, 100);
      if (!items.get(it.id) || !items.get(it.id).on) { delete it.run; if (items.get(it.id)) save(it); return; } // switched off while it was planning
      const run = inOwner(() => runner.start({ title,
        scenes: scenes.map((s, i) => ({ body: { prompt: s.prompt, bible: plan.bible || "", model: picked[i].model, duration: picked[i].duration || s.seconds, resolution: picked[i].resolution || d.plan.resolution || "720p",
          aspect_ratio: "9:16", generate_audio: false, narrated: true, shot: { lines: [] }, title: "Scene " + (i + 1) + ": " + (s.title || "") } })),
        stitch: { title, aspect: "9:16", sound: plan.sound || undefined, prompts: scenes.map((s) => s.prompt), meta: scenes.map((s) => ({ seconds: s.seconds, title: s.title })), extend: true,
          narration: { model: "elevenlabs/eleven-turbo-v2.5", voice, lines: scenes.map((s) => s.narration || "") } },
      }, { who: "owner", headers: {} }));
      it.run = { at: now(), stage: "making", bg: run.id, title }; save(it);
    } catch (e) { finish(it, false, e.message); }
    finally { busy.delete(it.id); }
  }
  // a cron run: Core gets the task as if the owner had typed it, with its tools, and its answer arrives as a message
  async function startRun(it) {
    busy.add(it.id);
    it.run = { at: now(), stage: "working" }; save(it);
    try {
      const out = await call("POST", "/api/scripts", { scheduled: true, web: true, messages: [{ role: "user", content: it.task + "\n\n(This is a scheduled run the owner set up earlier. They are not here to answer questions: do it now and reply with the result.)" }] }, 290000);
      if (!out.reply) throw new Error("Core came back empty");
      delete it.run;
      it.last = { at: now(), ok: true, text: "done" };
      if (!items.get(it.id)) return;
      save(it);
      try { brain.log(`Scheduled run "${it.title}": done`); } catch (e) { console.error("brain log:", e.message); }
      tell(it.title, out.reply, out.reply, { ...(out.social ? { social: out.social } : {}), ...(out.proposal ? { proposal: out.proposal } : {}) });
    } catch (e) { finish(it, false, e.message); }
    finally { busy.delete(it.id); }
  }
  async function checkVideo(it) {
    let id, title = it.run.title;
    if (it.run.map) {
      let r;
      try { r = await call("GET", "/api/mapdoc/" + it.run.map, undefined, 30000); }
      catch (e) { return finish(it, false, "the map video was interrupted and did not finish (" + e.message + "). Check History"); }
      if (r.status === "running") return;
      if (r.status !== "done") return finish(it, false, r.error || "the map video could not be drawn. Check History");
      id = "map-" + it.run.map;
    } else {
      const r = runner.get(it.run.bg, "owner");
      if (!r) return finish(it, false, "the run was lost (the server was reset). Check History");
      if (r.status === "running") return;
      if (r.status !== "done") return finish(it, false, (r.scenes.find((s) => s.error) || {}).error || r.error || "a scene failed. Check History");
      id = "story-" + (runner.runs.get(it.run.bg) || {}).stitchId;
    }
    if (it.run.stage === "posting") return finish(it, false, "the server restarted while it was being posted, so it was not posted again. Check your account first");
    busy.add(it.id);
    try {
      // nothing is posted until the finished file itself has passed its check
      let v;
      try { v = await check(id, { seconds: it.seconds, aspect: "9:16", audio: true }); }
      catch (e) { v = { ok: false, why: "it could not be checked (" + e.message + ")" }; }
      if (!v.ok) return finish(it, false, `the video was made but did not pass the check, so ${it.post ? "I did not post it" : "look at it first"}: ${v.why}. It is in History`);
      if (!it.post) return finish(it, true, "it passed its check and is ready in History", "/history");
      it.run.stage = "posting"; save(it);
      try {
        const out = await call("POST", "/api/core/post", { confirm: true, platform: it.post.platform, privacy: it.post.privacy, id, title, description: it.topic });
        const where = it.post.platform === "tiktok" ? `Video successfully sent to your TikTok: "${title}". Open the TikTok app to post it.` : `Video successfully posted to YouTube (${it.post.privacy}): "${title}"`;
        finish(it, true, `made, checked and posted. ${out.note || ""}`, out.url || null, where);
      } catch (e) { finish(it, false, "the video is ready in History but could not be posted: " + e.message); }
    } finally { busy.delete(it.id); }
  }

  async function checkCredits() {
    const a = alert();
    if (!(a.below > 0)) return;
    const have = await balance().catch(() => null);
    if (have == null) return;
    if (have < a.below && !a.told) {
      meta.set("credits", { ...a, told: true }); meta.flush();
      await tell("Your credits are low", `${Math.floor(have)} credits left (you asked to know below ${a.below}). Top up to keep making videos.`);
    } else if (have >= a.below && a.told) { meta.set("credits", { ...a, told: false }); meta.flush(); }
  }
  function setAlert(below) {
    const n = Math.max(0, Math.min(100000, Math.round(Number(below))));
    if (!Number.isFinite(n)) throw new Error("Give a number of credits.");
    meta.set("credits", { below: n, told: false }); meta.flush();
    return { below: n };
  }

  let ticking = false, lastCredits = 0;
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      for (const it of [...items.values()]) {
        if (busy.has(it.id)) continue;
        if (it.run) {
          if (it.run.bg || it.run.map) await checkVideo(it);
          else finish(it, false, "the server restarted while it was being planned, so it was not started again");
          continue;
        }
        if (!it.on || !it.next || it.next > now()) continue;
        const late = now() - it.next;
        it.next = nextRun(it.when, tz(), now()); if (!it.next) it.on = false;
        save(it); // the next time is on disk BEFORE anything is done, so a crash can never run it twice
        if (it.kind === "reminder") { finish(it, true, "sent"); continue; }
        if (late > LATE) { finish(it, false, "the server was off at that time, so it was skipped"); continue; }
        it.on = true; // a one-off stays on until its video has started
        (it.kind === "run" ? startRun : startVideo)(it).then(() => { if (it.when.repeat === "once" && items.get(it.id)) { it.on = false; save(it); } });
      }
      if (now() - lastCredits > 15 * 60000) { lastCredits = now(); await checkCredits(); }
    } finally { ticking = false; }
  }

  async function handle(req, res, url) {
    if (url.pathname === "/api/core/schedule") {
      if (isGuest()) return send(res, 403, { error: "Sign in please", guest: true }), true;
      if (req.method === "POST") planWeek(ideas()); // the saved ideas, put on days
      else if (req.method !== "GET") return send(res, 405, { error: "Not allowed." }), true;
      return send(res, 200, week()), true;
    }
    const m = url.pathname.match(/^\/api\/core\/(automations)(?:\/(a[a-f0-9]{12}))?$/);
    if (!m) return false;
    if (isGuest()) return send(res, 403, { error: "Sign in please", guest: true }), true;
    try {
      if (!m[2]) {
        if (req.method === "GET") return send(res, 200, { messages: inbox() }), true;
        if (req.method === "POST") {
          const b = await readBody(req, 8000), seen = new Set(Array.isArray(b.seen) ? b.seen : []);
          meta.set("inbox", { list: inbox().filter((x) => !seen.has(x.id)) }); meta.flush();
          return send(res, 200, { ok: true }), true;
        }
      } else if (req.method === "POST") {
        const b = await readBody(req, 4000);
        if (!["on", "off", "delete"].includes(b.action)) return send(res, 400, { error: "Unknown action." }), true;
        const out = change(m[2], b.action);
        return (out ? send(res, 200, out) : send(res, 404, { error: "That reminder or schedule no longer exists." })), true;
      }
    } catch (e) { return send(res, e.status || 500, { error: e.message }), true; }
    return send(res, 405, { error: "Not allowed." }), true;
  }

  function run(name, a, extras) {
    try {
      if (name === "set_reminder") {
        const it = create({ ...a, kind: "reminder" });
        if (extras) extras.auto = it;
        return { set: true, reminder: it, devices_with_notifications: push.count("owner"), note: push.count("owner") ? "It will arrive as a phone notification." : "Notifications are not on for any device yet: the card has a button for that. Tell them to tap it." };
      }
      if (name === "schedule_run") {
        const it = create({ ...a, kind: "run" });
        if (extras) extras.auto = it;
        return { card_shown: true, schedule: it, note: "A card with a Turn on button is in the chat. It does NOT run until the owner taps it. Say in a line or two what you will do and when, and that the result will come to them here in the chat. Each run uses a few credits." };
      }
      if (name === "schedule_video") {
        const it = create({ ...a, kind: "video" });
        if (extras) extras.auto = it;
        return { card_shown: true, schedule: it, note: "A card with a Turn on button is in the chat. NOTHING is scheduled until the owner taps it. Say what it will do, when, the most it can spend per video and where it posts, and to tap Turn on. Never say it is already running." + (it.post && it.post.platform === "tiktok" ? " On TikTok it arrives as a draft they post from the TikTok app." : "") };
      }
      if (name === "my_schedules") {
        if (a.delete || a.pause) {
          const all = list(), key = String(a.delete || a.pause).toLowerCase();
          const hit = all.filter((x) => x.id === key || (key.length >= 3 && x.title.toLowerCase().includes(key)));
          if (hit.length !== 1) return { error: hit.length ? "More than one matches. Ask which." : "Nothing matches that.", schedules: all };
          return { done: change(hit[0].id, a.delete ? "delete" : "off"), title: hit[0].title };
        }
        return { count: list().length, schedules: list(), credit_alert_below: alert().below, time_zone: tz() };
      }
      if (name === "set_credit_alert") return { ...setAlert(a.below), note: "They get one notification when the balance drops under this. 0 switches it off." };
      return { error: "Unknown tool " + name };
    } catch (e) { return { error: short(e.message, 240) }; }
  }
  const nowLine = () => "NOW for the owner: " + new Intl.DateTimeFormat("en-GB", { timeZone: tz(), weekday: "long", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now()) + " (" + tz() + "). Dates for tools are YYYY-MM-DD and times HH:MM in this zone.";

  return { handle, run, tick, list, week, planWeek, inbox, create, change, setAlert, checkCredits, nowLine, items };
}

// may a finished film be posted? q is lib/clipcheck's report on the file
function verdict(q) {
  if (q.status === "unchecked") return { ok: false, why: "the check could not run on this server" };
  const bad = (q.issues || []).filter((x) => x.severity === "fail" || ["black", "frozen", "damaged"].includes(x.code));
  if (bad.length) return { ok: false, why: bad.map((x) => x.problem).join("; ") };
  if (!q.audio || ["missing", "silent"].includes(q.audioStatus)) return { ok: false, why: "it has no sound" };
  return { ok: true };
}

const fn = (name, description, properties = {}, required = []) => ({ type: "function", function: { name, description, parameters: { type: "object", properties, required } } });
const when = { repeat: { type: "string", enum: ["once", "daily", "weekly"] }, time: { type: "string", description: "HH:MM, 24-hour, in the owner's time zone" }, date: { type: "string", description: "YYYY-MM-DD, for once" }, days: { type: "array", items: { type: "string" }, description: "for weekly: Mon, Tue, ..." } };
const TOOLS = [
  fn("set_reminder", "Set a plain nudge where there is nothing for you to do, only something to tell the owner (for example: remind me to post a video at 6pm every day). Free, starts at once. If the job involves doing anything, use schedule_run.", { title: { type: "string", description: "what the notification says, short" }, ...when }, ["title", "repeat", "time"]),
  fn("schedule_run", "Set up a cron job for yourself: at the set time, once or repeating, you run the task with your tools and message the owner the result (for example: every morning at 9 check what is viral and give me 3 ideas; every Sunday look at my YouTube numbers; every evening check my credits). This is what the owner usually means by a reminder that involves doing something. It puts a card in the chat; nothing runs until they tap Turn on. For a video that must be made automatically use schedule_video instead.", { title: { type: "string", description: "short name for the run" }, task: { type: "string", description: "what to do on each run, written as a complete instruction to yourself" }, ...when }, ["title", "task", "repeat", "time"]),
  fn("schedule_video", "Set up a video that VD0 makes by itself at a set time, and optionally posts to YouTube or TikTok. An AI film or a map documentary (style map). The finished file is checked first (plays to the end, right length, has sound, no black or frozen picture) and is not posted if the check fails. It puts a card in the chat; nothing runs until the owner taps Turn on.", { title: { type: "string", description: "short name for the schedule" }, topic: { type: "string", description: "what the videos are about, with any style or rules they gave" }, style: { type: "string", enum: ["film", "map"], description: "map: a narrated documentary told on a map (true stories, routes, history, places). film: an AI story film. Default film" }, seconds: { type: "number", description: "length, default 25 for a film and 45 for a map video, at most 60" }, credits: { type: "number", description: "the most one video may spend, default 100 for a film and 50 for a map video" }, post_to: { type: "string", enum: ["youtube", "tiktok"], description: "leave out to only make it" }, privacy: { type: "string", enum: ["private", "unlisted", "public"], description: "YouTube only; private unless they said otherwise" }, ...when }, ["title", "topic", "repeat", "time"]),
  fn("my_schedules", "List the owner's reminders and scheduled videos with their next time and how the last run went. To stop one, pass pause or delete with words from its title.", { pause: { type: "string" }, delete: { type: "string" } }),
  fn("set_credit_alert", "Change when the owner is notified that their credits are low. Default is below 70 credits; 0 switches it off.", { below: { type: "number" } }, ["below"]),
];

module.exports = { createAuto, verdict, TOOLS, nextRun, zoned, readWhen, whenText };
