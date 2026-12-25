// Influencer bios, who a product suits, the influencer and style card in Core, the product pictures and the slow detail shot.
// Nothing here is paid: the ad run is checked against stand-ins, the rest is pure.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs");
const bio = require("../lib/influencer-bio"), ad = require("../lib/ad-maker"), director = require("../lib/ugc/director");
const read = (f) => fs.readFileSync(__dirname + "/../" + f, "utf8");

test("a bio is read from the description: gender, age, skin, hair, eyes, build", () => {
  const b = bio.fromText("A friendly woman in her mid-20s with warm light-brown skin, shoulder-length wavy dark brown hair, brown eyes, athletic.");
  assert.deepEqual([b.gender, b.age, b.skin, b.hairColor, b.hairStyle, b.eyes, b.build], ["female", "mid 20s", "warm light-brown", "dark brown", "shoulder-length wavy", "brown", "athletic"]);
  const m = bio.fromText("Tall man, 32 year old, black beard, short black hair, white sweater");
  assert.equal(m.gender, "male"); assert.equal(m.age, "32"); assert.equal(m.hairColor, "black");
  assert.equal(m.ethnicity, "", "a colour word is never read as an ethnicity");
  assert.equal(bio.fromText("a Black woman in her 30s").ethnicity, "Black");
  const o = bio.fromText("A man in his late 30s with olive skin, short black hair, athletic build.");
  assert.equal(o.skin, "olive", "the age is not part of the skin"); assert.equal(o.build, "athletic", "short hair is not a short build");
});
test("a saved bio wins, the description fills the blanks, every influencer has one", () => {
  const o = bio.ofInfluencer({ desc: "A woman with red hair", bio: { age: "41", hairColor: "" } });
  assert.equal(o.age, "41"); assert.equal(o.gender, "female"); assert.equal(o.hairColor, "red");
  assert.equal(bio.ofInfluencer({}).gender, "", "nothing is guessed when nothing is said");
  assert.equal(bio.clean({ gender: "Woman" }).gender, "female"); assert.equal(bio.clean({ gender: "man" }).gender, "male");
  assert.match(bio.line({ gender: "female", age: "26", hairColor: "brown" }), /woman, 26 years old, brown hair/);
});
test("who a product suits: men, women or everyone", () => {
  assert.equal(bio.audienceOf({ name: "Beard oil", description: "For men with a beard" }).gender, "male");
  assert.equal(bio.audienceOf({ name: "Matte lipstick" }).gender, "female");
  assert.equal(bio.audienceOf({ name: "Shampoo", description: "For dry hair" }).gender, "any");
  assert.equal(bio.audienceOf({ name: "Shampoo", for: "men" }).gender, "male", "the page reader's own answer comes first");
});
const crew = [{ id: "a", name: "Mia", hasImage: true, desc: "a woman", references: [1, 2, 3] }, { id: "b", name: "Ben", hasImage: true, desc: "a man", references: [1] }, { id: "c", name: "Sam", hasImage: true, desc: "tall", references: [1, 2] }, { id: "d", name: "Gone", hasImage: false, desc: "a man" }];
test("a product for men lists men first and leaves the women out; for women the reverse", () => {
  const men = bio.rank(crew, { gender: "male" }).list.map((x) => x.name);
  assert.deepEqual(men, ["Ben", "Sam"], "the man first, the one with no gender saved after, the woman left out");
  assert.deepEqual(bio.rank(crew, { gender: "female" }).list.map((x) => x.name), ["Mia", "Sam"]);
  assert.equal(bio.rank(crew, { gender: "any" }).list.length, 3, "a product for everyone shows everyone with a picture");
  const only = bio.rank([crew[0]], { gender: "male" });
  assert.equal(only.none, true); assert.equal(only.list.length, 1, "no suited influencer: everyone is shown and the card says so");
});
test("the ad's influencer: the one named stays, else a man for men and a woman for women", () => {
  assert.equal(ad.pickCreator(crew, "mia", { gender: "male" }).name, "Mia", "a named choice is respected");
  assert.equal(ad.pickCreator(crew, "b", { gender: "female" }).name, "Ben", "an id picks exactly");
  assert.equal(ad.pickCreator(crew, "", { gender: "male" }).name, "Sam" /* most poses among the suited */);
  assert.equal(ad.pickCreator(crew, "", { gender: "female" }).name, "Mia");
  assert.equal(ad.pickCreator(crew, "", null).name, "Mia");
});
test("the card price covers the product pictures; the style is one of five", () => {
  assert.ok(ad.estimate(15).estimate >= 15, "pictures are in the planned price");
  assert.equal(ad.styleOf("demo"), "demo"); assert.equal(ad.styleOf("nope"), "hybrid");
  assert.equal(Object.keys(ad.STYLES).length, 5); // talking with the product is the fifth
});
test("the detail shot is a slow close look, and every product shot starts from its own picture", () => {
  const script = { title: "T", music: "ambient", lines: [{ role: "opening", text: "Dull hair ruins a day.", visual: "mirror", shot: "creator" }, { role: "demo", text: "Hyaluronic acid is inside.", visual: "fast whip spin of the label", label: "Hyaluronic Acid", shot: "detail" }, { role: "closing", text: "Try it tonight.", visual: "shelf", shot: "creator" }] };
  const p = director.buildPlan({ script, brief: { format: "hybrid", look: "natural_daylight", duration: "10-15" }, product: { name: "Shampoo", images: [{}] }, hasPhoto: true, model: "m", speaks: true });
  const d = p.shots.find((s) => s.type === "detail");
  assert.match(d.movement, /Slow, steady/); assert.doesNotMatch(d.movement, /whip|spin/i, "a fast move asked for by the writer is dropped");
  const svc = read("lib/ugc/service.js");
  assert.match(svc, /shot\.type === "detail" && product\.images\.find\(\(i\) => i\.kind === "detail"\)/);
  assert.match(svc, /shot\.type === "closeup" && shot\.source === "video"/);
});
test("Core asks for the influencer and the style, then the card becomes the Make the ad card", () => {
  const tool = read("lib/agent-tools.js"), page = read("public/scripts.html");
  assert.match(tool, /kind: "choose"/); assert.match(tool, /bio\.rank\(creators, page\.audience\)/); assert.match(tool, /style: \{ type: "string", enum: \["hybrid"/);
  assert.match(page, /function chooseCard/); assert.match(page, /data-pgo/); assert.match(page, /style:a\.style/);
  assert.match(read("public/influencers.html"), /id="ib_gender"/, "the bio lives in Identity"); assert.match(read("server.js"), /bio: influencerBio\.ofInfluencer\(p\)/);
});

test("Identity: the bio read from the pictures fills the blanks, your edit wins, then the description", () => {
  const idp = require("../lib/identity-package");
  assert.match(idp.ANALYSIS_PROMPT, /"bio" is an object/, "the picture reader is asked for the bio in the same call");
  const seen = bio.fromVision('Sure: {"people":"1","bio":{"gender":"Male","age":"34","skin":"tan","hairColor":"black","eyes":"brown","build":"stocky"}}');
  assert.deepEqual([seen.gender, seen.age, seen.skin, seen.hairColor], ["male", "34", "tan", "black"]);
  assert.deepEqual(bio.fromVision("not json at all"), {}); assert.deepEqual(bio.fromVision('{"people":"1"}'), {});
  const inf = { desc: "A woman with red hair", bioAuto: seen, bio: { age: "40" } };
  const o = bio.ofInfluencer(inf);
  assert.equal(o.age, "40", "what you typed wins"); assert.equal(o.gender, "male", "the pictures beat the description");
  assert.equal(o.hairColor, "black"); assert.equal(bio.ofInfluencer({ desc: "A woman with red hair" }).hairColor, "red", "no pictures read yet: the description");
  const ranked = bio.rank([{ id: "a", name: "Ana", bio: bio.ofInfluencer({ desc: "A woman" }) }, { id: "b", name: "Ben", bio: o }], { gender: "male" });
  assert.deepEqual(ranked.list.map((x) => x.id), ["b"], "a product for men lists the man from the Identity bio");
});
test("the server reads the pictures once, saves your edits, and the Identity page shows and edits the bio", () => {
  const server = read("server.js"), page = read("public/influencers.html"), tools = read("lib/agent-tools.js");
  assert.match(server, /async function analyseInfluencer\(id\)/); assert.match(server, /me\.bioAuto = influencerBio\.fromVision\(content\)/);
  assert.match(server, /analyseInfluencer\(p\.id\)\.catch/, "a new picture is read in the background");
  assert.match(server, /\(identity\|analyse\|bio\|approve/, "the route pattern lets bio through");
  assert.match(server, /if \(what === "bio" && req\.method === "POST"\)/); assert.match(server, /delete p\.bioAuto/, "a new picture forgets the old read");
  for (const k of ["gender", "age", "ethnicity", "skin", "hairColor", "hairStyle", "eyes", "build"]) assert.match(page, new RegExp(`id="ib_${k}"`), k);
  assert.match(page, /id="bioSave"/); assert.doesNotMatch(page, /id="bio_gender"/, "the bio is not in the main form any more");
  assert.match(page, /p\.image&&!p\.analysis&&!tried\.includes\(p\.id\)/, "existing influencers are read once");
  assert.match(tools, /name: "my_influencers"/);
});
test("Core lists influencers by the bio kept in Identity", async () => {
  const tools = require("../lib/agent-tools");
  const creators = [
    { id: "1", name: "Ana", hasImage: true, image: "/i/1", bio: bio.ofInfluencer({ desc: "A woman in her 20s with brown hair" }) },
    { id: "2", name: "Ben", hasImage: true, image: "/i/2", bio: bio.ofInfluencer({ bioAuto: { gender: "male", age: "34", hairColor: "black" } }) },
    { id: "3", name: "Kim", hasImage: true, image: "/i/3", bio: bio.ofInfluencer({}) }];
  const realFetch = global.fetch; global.fetch = async () => ({ ok: true, json: async () => ({ creators }) });
  try {
    const deps = { extras: {}, base: "http://x", headers: () => ({}) };
    const out = await tools.run("my_influencers", { gender: "male" }, deps);
    assert.equal(out.shown, 1); assert.deepEqual(out.influencers.map((x) => x.name), ["Ben"]);
    assert.equal(out.no_gender_saved, 1); assert.match(out.note, /no gender saved/);
    assert.equal(deps.extras.ad.kind, "people"); assert.equal(deps.extras.ad.list[0].image, "/i/2"); assert.match(deps.extras.ad.title, /male influencers/);
    const all = await tools.run("my_influencers", {}, { extras: {}, base: "http://x" }); assert.equal(all.shown, 3);
    const q = await tools.run("my_influencers", { query: "brown hair" }, { extras: {}, base: "http://x" }); assert.deepEqual(q.influencers.map((x) => x.name), ["Ana"]);
  } finally { global.fetch = realFetch; }
});

test("a description gives clean hair words and an age written as a bare number", () => {
  const b = require("../lib/influencer-bio");
  const a = b.fromText("a tall man with short black hair, 36, olive skin");
  assert.equal(a.age, "36"); assert.equal(a.hairColor, "black"); assert.equal(a.hairStyle, "short");
  const c = b.fromText("a 30 year old Black man with curly hair");
  assert.equal(c.hairColor, "", "'Black man' is not black hair"); assert.equal(c.hairStyle, "curly");
  assert.equal(b.fromText("Ben, 36yo male").age, "36");
  assert.equal(b.fromText("he is 5 years old").age, "", "a child's age is not an influencer's");
});

test("the people card from Core is kept by the page, not dropped for lacking an ad link", () => {
  const page = require("fs").readFileSync(require("path").join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.match(page, /j\.ad\.kind===.people.&&Array\.isArray\(j\.ad\.list\)/);
});
