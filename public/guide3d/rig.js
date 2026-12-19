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
export { rigCamera };
