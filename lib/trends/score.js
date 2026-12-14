// How strongly a post took off. Not views alone: how fast it gathered them for its age, and how much the
// people who watched did something (liked, commented, shared). Compared only with posts of the same run and platform.
const HOUR = 36e5;
function raw(p, now = Date.now()) {
  const ageH = Math.max(6, p.postedAt ? (now - p.postedAt) / HOUR : 24 * 14); // unknown age counts as two weeks old
  const velocity = Math.log10(1 + p.views / ageH); // views per hour, on a log scale
  const engagement = Math.min(0.25, (p.likes + 2 * p.comments + 3 * p.shares) / Math.max(p.views, 1));
  const reach = Math.log10(1 + p.views);
  return +(0.5 * velocity + 0.2 * reach + 0.3 * engagement * 20).toFixed(4);
}
// 0-100 by rank inside each platform of the batch (a lone post gets 50)
function rank(posts, now = Date.now()) {
  for (const p of posts) p.raw = raw(p, now);
  const by = {};
  for (const p of posts) (by[p.platform] ||= []).push(p);
  for (const list of Object.values(by)) {
    const sorted = [...list].sort((a, b) => a.raw - b.raw);
    list.forEach((p) => { p.score = sorted.length < 2 ? 50 : Math.round((sorted.indexOf(p) / (sorted.length - 1)) * 100); });
  }
  return posts;
}
module.exports = { raw, rank };
