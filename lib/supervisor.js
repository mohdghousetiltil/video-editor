// Live supervision (Nova Film Director blueprint, Phase 3, Advanced Studio P0): while a production runs, after every shot
// the supervisor looks at the numbers and says what happens next, in plain words. It never pays for anything itself;
// the run asks it and does what it says. Rules only.
//
//   continue   the shot passed
//   fix        a failed shot gets the next different fix (lib/recovery.js), free fixes first
//   hold       a critical fault (hard fail) stops delivery until the owner has watched it
//   pause      money: the spend is running past the plan (projected over the approved total), so Nova asks before going on
//   escalate   the recovery rules hand the shot to the owner (limit, contingency, every fix tried)
//   stop       a safety refusal or a spending cap

const recovery = require("./recovery");

/**
 * state: { shots: n planned, done: [{ shot, passed, cls, tried, remakes, hard }], budget: { totalUsd, spentUsd, failedUsd }, perShotUsd }
 * shot:  the one just checked: { shot, passed, error, status, qc, tried, remakes, hard: [keys] }
 */
function after(state = {}, shot = {}) {
  const b = state.budget || {};
  const doneN = (state.done || []).length + 1, planned = Math.max(doneN, Number(state.shots) || doneN);
  const used = (Number(b.spentUsd) || 0) + (Number(b.failedUsd) || 0);
  // the pace of spending: what the rest will cost at the rate so far
  const projected = used + (used / doneN) * (planned - doneN);
  const room = b.totalUsd == null || used + (Number(state.perShotUsd) || 0) <= b.totalUsd + 1e-9;
  if (shot.hard && shot.hard.length) return { action: "hold", why: `Shot ${shot.shot}: ${shot.hard.join(", ")}. Delivery waits until you have watched it.` };
  if (shot.passed) {
    if (b.totalUsd != null && doneN < planned && projected > b.totalUsd * 1.0001) return { action: "pause", why: `Spending is ahead of plan: at this rate the film would cost ${Math.round(projected * 100)} credits of the ${Math.round(b.totalUsd * 100)} approved. Nova asks before going on.` };
    return { action: "continue" };
  }
  const cls = recovery.classify({ error: shot.error, status: shot.status, qc: shot.qc });
  const n = recovery.next({ cls, tried: shot.tried || [], remakes: shot.remakes || 0, room });
  return { ...n, cls };
}

/** A one-line progress report for Nova: what is done, what it cost, anything waiting. */
function progress(state = {}) {
  const done = state.done || [], b = state.budget || {};
  const passed = done.filter((d) => d.passed).length, waiting = done.filter((d) => d.hard && d.hard.length).length;
  const bits = [`${passed} of ${state.shots || done.length} shots passed`];
  if (b.totalUsd != null) bits.push(`${Math.round(((b.spentUsd || 0) + (b.failedUsd || 0)) * 100)} of ${Math.round(b.totalUsd * 100)} credits used`);
  if (waiting) bits.push(`${waiting} waiting for you to watch`);
  return bits.join(", ") + ".";
}

module.exports = { after, progress };
