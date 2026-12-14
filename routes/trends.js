// Trend routes: what is going viral (collected from the social provider), a refresh, the topics to watch, and a probe.
module.exports = function trendRoutes(ctx) {
  const { send, readBody, trends } = ctx;
  return async function handle(req, res, url) {
    if (!url.pathname.startsWith("/api/trends")) return false;
    const p = url.pathname, q = Object.fromEntries(url.searchParams);
    try {
      if (req.method === "GET" && p === "/api/trends") return send(res, 200, { posts: trends.list({ platform: q.platform, niche: q.niche, minScore: +q.minScore || 0, sort: q.sort, limit: q.limit, q: q.q }) }), true;
      if (req.method === "GET" && p === "/api/trends/status") return send(res, 200, trends.status()), true;
      if (req.method === "GET" && p === "/api/trends/runs") return send(res, 200, { runs: trends.runs() }), true;
      if (req.method === "GET" && p === "/api/trends/config") return send(res, 200, trends.getConfig()), true;
      if (req.method === "PUT" && p === "/api/trends/config") return send(res, 200, trends.setConfig((await readBody(req)) || {})), true;
      if (req.method === "POST" && p === "/api/trends/refresh") { const b = (await readBody(req)) || {}; return send(res, 202, trends.start(typeof b.niche === "string" ? b.niche : null)), true; }
      if (req.method === "POST" && p === "/api/trends/probe") return send(res, 200, await trends.probe((await readBody(req)) || {})), true;
    } catch (e) { return send(res, e.status && e.status >= 400 && e.status < 600 ? e.status : 502, { error: e.message }), true; }
    return false;
  };
};
