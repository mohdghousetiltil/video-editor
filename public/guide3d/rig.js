// Camera styles for the 3D guide: where the camera stands and looks for a moving subject, in plain numbers (no Three.js here), so the horse valley and the
// AI-written scenes use the same moves. t is seconds 0 to 10 (four shots of 2.5 s); P is the middle of the subject, dir its heading on the ground
// (unit x and z), r its size. Distances are in units of r. Returns the camera position, the point it looks at and the field of view.
function rigCamera(style, t, P, dir, r) {
  const k = Math.min(3, Math.floor(t / 2.5)), u = Math.min(1, (t - k * 2.5) / 2.5), s = u * u * (3 - 2 * u);
  const fx = dir.x, fz = dir.z, sx = fz, sz = -fx; // forward and right-hand side on the ground
  const at = (f, sd, y) => ({ x: P.x + (fx * f + sx * sd) * r, y: P.y + y * r, z: P.z + (fz * f + sz * sd) * r });
  const mix = (a, b) => ({ x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s, z: a.z + (b.z - a.z) * s });
  const aim = (f, sd, y) => at(f, sd, y);
  let pos, look = aim(0.15, 0, 0.1), fov = 34;
  if (style === 'chase') {
    const A = [[-3.0, -1.4, 0.0, -2.4, -1.2, 0.1, 40], [0.2, -2.4, -0.05, 0.8, -2.1, 0.0, 34], [2.4, 0.9, -0.2, 1.9, 0.8, -0.1, 34], [-3.0, 0.5, 1.5, -6.0, 1.0, 3.0, 42]][k];
    pos = mix(at(A[0], A[1], A[2]), at(A[3], A[4], A[5])); fov = A[6]; if (k === 0 || k === 3) look = aim(1.0, 0, 0.1);
  } else if (style === 'orbit') {
    const a = (t / 10) * Math.PI * 1.5 + 0.55, rad = 2.5 + 0.5 * Math.sin(t * 0.6), h = 0.35 + 0.55 * (t / 10);
    pos = { x: P.x + (fx * Math.cos(a) + sx * Math.sin(a)) * rad * r, y: P.y + h * r, z: P.z + (fz * Math.cos(a) + sz * Math.sin(a)) * rad * r }; fov = 34;
  } else if (style === 'crane') {
    const A = [[-1.6, -2.6, 0.05, -1.5, -2.5, 0.4, 38], [-1.5, -2.3, 0.4, -1.3, -2.0, 1.3, 34], [-2.0, -1.5, 2.0, -1.6, -1.1, 3.2, 36], [-0.6, -0.5, 5.0, -0.5, -0.3, 8.0, 40]][k];
    pos = mix(at(A[0], A[1], A[2]), at(A[3], A[4], A[5])); fov = A[6]; look = k === 0 ? aim(0.4, 0, 0.9) : aim(0.2, 0, 0);
  } else if (style === 'handheld') {
    const A = [[-2.1, -1.2, 0.35, -1.8, -1.2, 0.35], [0.2, -2.1, 0.2, 0.7, -2.0, 0.2], [2.5, 0.8, 0.0, 2.2, 0.9, 0.05], [-2.2, 0.6, 1.1, -2.5, 0.7, 1.3]][k];
    pos = mix(at(A[0], A[1], A[2]), at(A[3], A[4], A[5])); fov = 32;
    const sh = 0.025 * r; pos.x += sh * Math.sin(t * 7.3) + sh * 0.6 * Math.sin(t * 13.1); pos.y += sh * Math.sin(t * 9.1 + 1); pos.z += sh * Math.sin(t * 8.2 + 2);
    look = { x: look.x + sh * 0.8 * Math.sin(t * 5.1), y: look.y + sh * 0.6 * Math.sin(t * 6.3), z: look.z + sh * 0.8 * Math.sin(t * 4.7) };
  } else if (style === 'drone') {
    const A = [[-8, -5, 3.0, -5, -3, 2.2, 46], [-2, -4, 2.4, 3, -2, 2.4, 40], [6, 4, 3.0, 4, 3, 2.4, 38], [-4, 6, 5.0, -10, 8, 8.0, 48]][k];
    pos = mix(at(A[0], A[1], A[2]), at(A[3], A[4], A[5])); fov = A[6]; look = aim(0.6, 0, 0);
  } else { return null; } // 'auto': the scene's own camera
  return { px: pos.x, py: pos.y, pz: pos.z, lx: look.x, ly: look.y, lz: look.z, fov };
}

// ---- The cinematic shot library: every shot is a shot size x a camera height x an angle round the subject x a camera move, each with a real name
// ("Low-angle close-up, front three-quarter left, slow push-in"). Combinations that make no sense (a top-down extreme close-up) are left out, which leaves
// well over a thousand shots. cinePlan picks four that fit the four shot roles (an opening wide, a close tracking shot, a side angle, a reveal) and the
// subject (small or big, still or moving), the same four for the same scene; cineCamera moves the camera for one of them. Plain numbers, no Three.js.
const CINE_SIZES = [['ecu', 'Extreme close-up', 0.85, 22], ['cu', 'Close-up', 1.25, 28], ['ms', 'Medium shot', 1.9, 34], ['fs', 'Full shot', 2.9, 40], ['ws', 'Wide shot', 3.6, 44], ['ews', 'Extreme wide shot', 5.6, 50]];
const CINE_HEIGHTS = [['worm', "Worm's-eye", -0.05, 0.45], ['low', 'Low-angle', 0.2, 0.25], ['eye', 'Eye-level', 0.55, 0.1], ['high', 'High-angle', 1.5, 0], ['top', "Bird's-eye", 0, 0]];
const CINE_ANGLES = [[0, 'front'], [35, 'front three-quarter left'], [90, 'left profile'], [145, 'rear three-quarter left'], [180, 'from behind'], [215, 'rear three-quarter right'], [270, 'right profile'], [325, 'front three-quarter right']];
const CINE_MOVES = [['still', 'locked off'], ['push', 'slow push-in'], ['pull', 'pull-back'], ['truck', 'lateral tracking'], ['arc', 'arc'], ['up', 'crane up'], ['down', 'crane down'], ['vertigo', 'dolly zoom'], ['hand', 'handheld'], ['dutch', 'dutch tilt'], ['lead', 'leading dolly']];
const CINE = (() => { const out = [];
  for (const s of CINE_SIZES) for (const h of CINE_HEIGHTS) for (const a of CINE_ANGLES) for (const m of CINE_MOVES) {
    if (h[0] === 'top' && (s[0] === 'ecu' || s[0] === 'cu' || a[0] !== 0 || ['truck', 'vertigo', 'dutch', 'lead', 'up', 'down'].includes(m[0]))) continue; /* top-down: one angle, wide enough, simple moves */
    if (h[0] === 'worm' && (s[0] === 'ews' || m[0] === 'down')) continue;
    if (m[0] === 'vertigo' && (s[0] === 'ews' || s[0] === 'ecu')) continue;
    if ((m[0] === 'up' || m[0] === 'down') && s[0] === 'ecu') continue;
    if (m[0] === 'lead' && a[0] !== 0 && a[0] !== 35 && a[0] !== 325) continue; /* a leading dolly is in front of the subject, backing away */
    const name = h[0] === 'top' ? h[1] + ' ' + s[1].toLowerCase() + ', ' + m[1] : h[1] + ' ' + s[1].toLowerCase() + ', ' + a[1] + ', ' + m[1];
    out.push({ id: [s[0], h[0], a[0], m[0]].join('-'), name: name.charAt(0).toUpperCase() + name.slice(1), size: s, height: h, angle: a[0], move: m[0] }); }
  return out; })();
// which shots suit each of the four roles
const CINE_ROLES = [
  { sizes: ['ws', 'ews', 'fs'], heights: ['eye', 'high', 'top', 'low'], moves: ['still', 'pull', 'down', 'arc', 'truck', 'push'] }, // 1 opening: the place, the subject in it
  { sizes: ['cu', 'ms', 'ecu'], heights: ['low', 'eye', 'worm'], moves: ['push', 'truck', 'hand', 'arc', 'lead', 'still', 'vertigo'] }, // 2 close: alongside the subject
  { sizes: ['ms', 'fs', 'cu'], heights: ['low', 'eye', 'high', 'worm'], moves: ['truck', 'arc', 'dutch', 'vertigo', 'hand', 'push', 'lead'] }, // 3 another angle, at least a quarter turn away
  { sizes: ['ws', 'ews', 'fs'], heights: ['high', 'top', 'eye'], moves: ['up', 'pull', 'arc', 'still'] }, // 4 the reveal: rising or pulling away
];
const cineHash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
function cinePlan(seed, info) {
  info = info || {}; let h = cineHash(String(seed || 'scene')); const rnd = () => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0; return ((h ^= h >>> 16) >>> 0) / 4294967296; };
  const picks = [];
  CINE_ROLES.forEach((R, k) => {
    let list = CINE.filter((c) => R.sizes.includes(c.size[0]) && R.heights.includes(c.height[0]) && R.moves.includes(c.move));
    if (info.moving) list = list.filter((c) => c.move !== 'vertigo' || k === 2); /* a dolly zoom needs a fairly still subject, once at most */
    if (!info.moving) list = list.filter((c) => c.move !== 'lead'); /* nothing to lead */
    if (info.big) list = list.filter((c) => c.size[0] !== 'ecu' && c.height[0] !== 'worm'); /* a train or a house: not from under its wheels */
    const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180); /* degrees between two angles round the subject */
    if (k === 2 && picks[1]) { const a1 = picks[1].angle; list = list.filter((c) => turn(c.angle, a1) >= 90 && c.height[0] !== 'top'); } /* 90 degrees or more round from shot 2 */
    if ((k === 1 || k === 3) && picks[k - 1]) { const other = list.filter((c) => c.height[0] === 'top' || picks[k - 1].height[0] === 'top' || turn(c.angle, picks[k - 1].angle) >= 35); if (other.length) list = other; } /* the next shot sees it from another side */
    if (k === 3 && picks[0]) list = list.filter((c) => c.id !== picks[0].id);
    const used = new Set(picks.map((p) => p.move)); const fresh = list.filter((c) => !used.has(c.move)); if (fresh.length) list = fresh; /* four different moves */
    /* weighted: each role's usual sizes, heights and moves come first in its lists and are picked more often; the rare ones (a worm's-eye, a dolly zoom) now and then */
    const wt = (c) => 1 / ((1 + R.sizes.indexOf(c.size[0]) * 0.8) * (1 + R.heights.indexOf(c.height[0]) * 0.7) * (1 + R.moves.indexOf(c.move) * 0.25));
    let sum = 0; for (const c of list) sum += wt(c); let x = rnd() * sum, pick = list[0] || CINE[0]; for (const c of list) { x -= wt(c); if (x <= 0) { pick = c; break; } }
    picks.push(pick); });
  return picks;
}
// t: 0 to 10 (four shots of 2.5 s); P, dir, r as rigCamera (r: the subject's size for framing); returns the camera, the look point, the lens and a roll (dutch)
function cineCamera(plan, t, P, dir, r) {
  if (!plan || !plan.length) return null;
  const k = Math.min(3, Math.floor(t / 2.5)), u = Math.max(0, Math.min(1, (t - k * 2.5) / 2.5)), s = u * u * (3 - 2 * u), c = plan[k], size = c.size, ht = c.height;
  let d = size[2] * r, fov = size[3], a = (c.angle * Math.PI) / 180, y = ht[2] * r, side = 0, roll = 0;
  const d0 = d;
  switch (c.move) {
    case 'still': d *= 1 - 0.03 * s; break; /* a breath of movement so the frame is never dead */
    case 'push': d *= 1.25 - 0.4 * s; break;
    case 'pull': d *= 0.85 + 0.5 * s; break;
    case 'truck': side = (-0.55 + 1.1 * s) * d * 0.6; break;
    case 'arc': a += ((-25 + 50 * s) * Math.PI) / 180; break;
    case 'up': y += s * Math.max(1.2 * r, d * 0.7); break;
    case 'down': y += (1 - s) * Math.max(1.2 * r, d * 0.7); break;
    case 'vertigo': d *= 0.75 + 0.75 * s; fov = (2 * Math.atan((Math.tan((size[3] * Math.PI) / 360) * d0) / d) * 180) / Math.PI; break; /* the subject stays the same size, the world behind it stretches */
    case 'dutch': roll = (k % 2 ? -1 : 1) * 0.2; d *= 1.08 - 0.08 * s; break;
    case 'lead': d *= 1.05 - 0.12 * s; break;
    default: break;
  }
  const fx = dir.x, fz = dir.z, ca = Math.cos(a), sa = Math.sin(a), ox = fx * ca - fz * sa, oz = fz * ca + fx * sa; /* the way from the subject to the camera: its front turned by the angle */
  let pos, look;
  if (ht[0] === 'top') { const hh = d * 1.15; pos = { x: P.x - fx * d * 0.12, y: P.y + hh, z: P.z - fz * d * 0.12 }; look = { x: P.x, y: P.y, z: P.z }; }
  else { pos = { x: P.x + ox * d + oz * side, y: P.y + y, z: P.z + oz * d - ox * side }; look = { x: P.x + fx * 0.15 * r, y: P.y + ht[3] * r, z: P.z + fz * 0.15 * r }; }
  if (c.move === 'hand') { const sh = 0.025 * r; pos.x += sh * Math.sin(t * 7.3) + sh * 0.6 * Math.sin(t * 13.1); pos.y += sh * Math.sin(t * 9.1 + 1); pos.z += sh * Math.sin(t * 8.2 + 2); look = { x: look.x + sh * 0.8 * Math.sin(t * 5.1), y: look.y + sh * 0.6 * Math.sin(t * 6.3), z: look.z + sh * 0.8 * Math.sin(t * 4.7) }; }
  return { px: pos.x, py: pos.y, pz: pos.z, lx: look.x, ly: look.y, lz: look.z, fov, roll, name: c.name };
}
export { rigCamera, cinePlan, cineCamera, CINE };
