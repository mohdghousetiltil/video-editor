// Nova Film Director, Phase 4: edit list, platform cuts, captions, sound direction, provenance and the delivery package. Free.
const test = require("node:test");
const assert = require("node:assert");
const V = require("../lib/delivery");
const P = require("../lib/production");

test("edit list: every take has a reason, every transition has a reason", () => {
  const rows = V.edl([
    { scene: 1, seconds: 4, take: { id: "t1", passed: true } },
    { scene: 1, seconds: 3, take: { id: "t2", passed: true, remade: true, fix: "real_photo" } },
    { scene: 2, seconds: 5, timeJump: true, take: { id: "t3", passed: true } },
    { scene: 2, seconds: 4, take: { id: "t4", passed: false } },
  ]);
  assert.deepStrictEqual(rows.map((r) => [r.in, r.out]), [[0, 4], [4, 7], [7, 12], [12, 16]]);
  assert.deepStrictEqual(rows.map((r) => r.transition), ["cut", "dissolve", "cut", "fade"]);
  assert.match(rows[1].why, /remade \(real_photo\)/);
  assert.match(rows[3].why, /with a warning/);
  assert.ok(rows.every((r) => r.why && r.transitionWhy));
});

test("platform cuts: three aspects share one edit; narrower crops, wider pads", () => {
  const c = V.cuts("9:16");
  assert.deepStrictEqual(c.map((x) => [x.aspect, x.how]), [["9:16", "master"], ["1:1", "pad"], ["16:9", "pad"]]);
  const w = V.cuts("16:9");
  assert.deepStrictEqual(w.map((x) => [x.aspect, x.how]), [["9:16", "crop"], ["1:1", "crop"], ["16:9", "master"]]);
  assert.strictEqual(w[0].filter, "scale=-2:1920,crop=1080:1920");
});

test("captions: a valid .srt, empty cues left out", () => {
  assert.strictEqual(V.srt([{ start: 0, end: 1.5, text: "Stop scrolling." }, { start: 2, end: 2, text: "x" }, { start: 61.25, end: 63, text: "Tap the link." }]),
    "1\n00:00:00,000 --> 00:00:01,500\nStop scrolling.\n\n2\n00:01:01,250 --> 00:01:03,000\nTap the link.\n");
});

test("sound direction: one voice per character, room sound under every scene, music under dialogue, loudness per platform", () => {
  const s = V.sound({ voices: { Mia: "v1" }, sound: { music: "uplifting", ambience: null }, scenes: [
    { scene: 1, lines: [{ who: "Mia", text: "Hi" }], effects: ["door"] }, { scene: 1, lines: [{ who: "Leo", text: "Hey" }] }, { scene: 2, ambience: "street" },
  ] }, { platform: "youtube" });
  assert.deepStrictEqual(s.voices, { Mia: "v1", Leo: null });
  assert.ok(s.notes.some((n) => /No fixed voice yet for Leo/.test(n)));
  assert.ok(s.notes.some((n) => /Scene 1 has no room sound/.test(n)));
  assert.deepStrictEqual(s.scenes.map((x) => [x.scene, x.ambience, x.dialogue]), [[1, null, true], [2, "street", false]]);
  assert.deepStrictEqual(s.scenes[0].foley, ["door"]);
  assert.strictEqual(s.music.underDialogueDb < s.music.elsewhereDb, true);
  assert.strictEqual(s.loudness.lufs, -14);
});

test("provenance: every asset's source and terms; missing rights is a hard fail", () => {
  const ok = V.provenance([{ kind: "music", name: "bed", terms: "generated" }, { kind: "voice", name: "Mia", terms: "elevenlabs" }, { kind: "product_photo", source: "brand page", terms: "brand_page" }, { kind: "reference", terms: "research_only" }]);
  assert.strictEqual(ok.ok, true);
  const bad = V.provenance([{ kind: "music", name: "hit song", terms: "youtube rip" }, { kind: "reference", name: "viral clip", terms: "research_only", inFilm: true }, { kind: "persona", name: "lookalike", terms: "generated", realPerson: true }, { kind: "stock" }]);
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.hard.length, 4);
  assert.match(bad.hard[1], /research only and is never used as footage/);
  assert.match(bad.hard[2], /consent/);
  assert.match(bad.hard[3], /not recorded/);
});

test("claims: only the product's approved claims may be said", () => {
  const out = V.claimsCheck(["It is clinically proven to calm skin in 7 days.", "Smells lovely.", "Removes 99% of dark spots."], ["Clinically proven to calm skin in 7 days"]);
  assert.deepStrictEqual(out, ['Not an approved claim: "Removes 99% of dark spots."']);
});

test("package: everything listed, and a hard fail, a rights gap or an open hold blocks delivery; it never posts", () => {
  const rec = P.create({ title: "Serum ad" });
  P.putArtefact(rec, "brief", {}); P.putArtefact(rec, "treatment", {}); P.putArtefact(rec, "script", {});
  const prov = V.provenance([{ kind: "music", terms: "generated" }]);
  const good = V.pack(rec, { master: "m.mp4", cuts: V.cuts("9:16"), srt: "1\n...", thumbnail: "t.jpg", qc: { hold: false, hard: [] }, provenance: prov, cost: P.budgetCard(rec) });
  assert.strictEqual(good.deliverable, true);
  assert.ok(good.items.every((i) => i.ready), JSON.stringify(good.items.filter((i) => !i.ready)));
  assert.match(good.publishing, /never posts/);
  assert.match(good.disclosure, /AI/);
  const held = V.pack(rec, { master: "m.mp4", qc: { hold: true, hard: [{ key: "label", why: "The label is wrong" }] }, provenance: V.provenance([{ kind: "music", terms: "ripped" }]) });
  assert.strictEqual(held.deliverable, false);
  assert.deepStrictEqual(held.blockers.map((b) => b.slice(0, 12)), ["The label is", "Rights: musi"]);
  P.hold(rec, "Wrong logo in shot 2");
  assert.match(V.pack(rec, { master: "m.mp4" }).blockers.join(" "), /Wrong logo/);
});
