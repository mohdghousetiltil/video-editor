"use strict";
const test = require("node:test");
const assert = require("node:assert");
const D = require("../lib/director");
const modelsLib = require("../lib/models");

const live = (id, durs, res, audio) => ({ id, supported_durations: durs, supported_resolutions: res, supported_aspect_ratios: ["9:16", "16:9"], supported_frame_images: ["first_frame"], ...(audio ? { generate_audio: true } : {}) });
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const LIVE = [live("bytedance/seedance-2.0-mini", range(4, 15), ["480p", "720p"], true), live("bytedance/seedance-2.0-fast", range(4, 15), ["480p", "720p"], true), live("x-ai/grok-imagine-video-1.5-lite", range(1, 15), ["480p", "720p"], false)];
const PRICES = { "bytedance/seedance-2.0-mini": { "480p": 0.0336, "720p": 0.0756, audio: { "480p": 0.0336, "720p": 0.0756 } }, "bytedance/seedance-2.0-fast": { "480p": 0.0538, "720p": 0.121, audio: { "480p": 0.0538, "720p": 0.121 } }, "x-ai/grok-imagine-video-1.5-lite": { "480p": 0.02, "720p": 0.03 } };
const catalog = () => modelsLib.merge(LIVE, PRICES);
const avail = (m) => m.live !== false;
const nobrain = async () => { throw new Error("no brain"); };
const scenes = [
  { prompt: "Dev walks along the corridor and looks around the quiet school", seconds: 5, key: false },
  { prompt: "Close-up: Dev says he is sorry to the Deputy Head", seconds: 5, key: true, speaking: true },
  { prompt: "She looks out of the window at the playground", seconds: 5, key: false },
  { prompt: "Dev answers her quietly", seconds: 5, key: true, speaking: true },
];
const plan = (budget, sc = scenes) => D.decide({ page: "story", aspect: "9:16", budget, scenes: sc }, { catalog: catalog(), available: avail, callBrain: nobrain });

test("a budget that covers Seedance puts every scene on Seedance at its planned length", async () => {
  const out = await plan(2);
  assert.equal(out.plan.policy.mode, "seedance");
  assert.ok(out.plan.scenes.every((s) => /seedance/.test(s.model)));
  assert.ok(out.plan.scenes.every((s) => s.duration === 5), "nothing is cut");
  assert.equal(out.plan.policy.videoVoice, true);
  assert.ok(out.cost.total <= 2 + 1e-9);
});

test("too small for all of Seedance: speaking scenes stay on Seedance, walking and looking go to Grok", async () => {
  const out = await plan(1.3);
  assert.equal(out.plan.policy.mode, "seedance+grok", JSON.stringify(out.plan.policy));
  const by = (i) => out.plan.scenes[i].model;
  assert.ok(/seedance/.test(by(1)) && /seedance/.test(by(3)), "speaking scenes on Seedance");
  assert.ok(/grok/.test(by(0)) && /grok/.test(by(2)), "silent scenes on Grok");
  assert.ok(out.plan.scenes.every((s) => s.duration === 5), "nothing is cut");
  assert.equal(out.plan.policy.videoVoice, true);
  assert.ok(out.cost.total <= 1.3 + 1e-9, "inside the budget: " + out.cost.total);
});

test("too small even for the speaking scenes on Seedance: everything on Grok, silent, video voice off", async () => {
  const out = await plan(0.9);
  assert.equal(out.plan.policy.mode, "grok");
  assert.ok(out.plan.scenes.every((s) => /grok/.test(s.model)));
  assert.equal(out.plan.policy.videoVoice, false);
  assert.match(out.plan.policy.note, /narrator/i);
  assert.ok(out.plan.scenes.every((s) => s.duration === 5), "nothing is cut");
});

test("a budget nothing fits warns and still never shortens a scene", async () => {
  const out = await plan(0.05);
  assert.ok(out.plan.scenes.every((s) => s.duration === 5));
  assert.ok(out.warnings.some((w) => /over your/.test(w)));
});

test("the plan lists what each way would cost, cheapest last", async () => {
  const out = await plan(2), o = Object.fromEntries(out.plan.policy.options.map((x) => [x.mode, x.total]));
  assert.ok(o.seedance > o["seedance+grok"] && o["seedance+grok"] > o.grok, JSON.stringify(o));
});
