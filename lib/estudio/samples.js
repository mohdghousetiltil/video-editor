// Example manifests (illustrative numbers, not facts): used by tests, the Studio's "try an example" and quality checks.
const scenes = [
  { id: "rank", type: "chart", dur: 7, data: { kind: "bar", kicker: "Example data", title: "Which topics pay the most per 1,000 views?", subtitle: "Average revenue per 1,000 views, by topic", prefix: "$", decimals: 1, source: "Illustrative numbers",
    items: [{ label: "Personal finance", value: 12.4 }, { label: "Software and AI", value: 8.2 }, { label: "Education", value: 6.1 }, { label: "Gaming", value: 3.9 }, { label: "Vlogs", value: 2.6 }, { label: "Music", value: 1.4 }] } },
  { id: "growth", type: "chart", dur: 8, data: { kind: "line", kicker: "Growth", title: "Subscribers in the first year", subtitle: "Month-end total", source: "Illustrative numbers", locale: "in",
    items: [["Jan", 120], ["Feb", 260], ["Mar", 540], ["Apr", 980], ["May", 1700], ["Jun", 2900], ["Jul", 4300], ["Aug", 6900], ["Sep", 11800], ["Oct", 19400], ["Nov", 31000], ["Dec", 48200]].map(([label, value]) => ({ label, value })),
    annotations: [{ index: 8, text: "First viral video" }] } },
  { id: "versus", type: "money", dur: 7, data: { mode: "versus", kicker: "Cost comparison", title: "Rent a camera or buy one?", subtitle: "Three years of shooting, two videos a week", prefix: "₹", locale: "in",
    items: [{ label: "Rent every shoot", value: 312000 }, { label: "Buy once", value: 94000 }] } },
  { id: "stack", type: "money", dur: 8, data: { mode: "stack", kicker: "Budget", title: "Where the money goes each month", prefix: "₹", locale: "in", totalLabel: "Monthly budget", source: "Illustrative numbers",
    items: [{ label: "Rent", value: 38000 }, { label: "Food", value: 21000 }, { label: "Transport", value: 9000 }, { label: "Savings", value: 30000 }, { label: "Fun", value: 12000 }, { label: "Other", value: 10000 }] } },
  { id: "line", type: "timeline", dur: 9, data: { kicker: "Timeline", title: "From idea to first sale", subtitle: "A made-up product launch",
    events: [{ date: "Jan 2024", label: "The idea", detail: "A sketch on a napkin" }, { date: "Mar 2024", label: "First prototype", detail: "Three weekends in a garage" }, { date: "Jul 2024", label: "Private beta", detail: "40 testers, 600 bug reports" }, { date: "Nov 2024", label: "Public launch" }, { date: "Feb 2025", label: "First 1,000 customers", detail: "Mostly word of mouth" }] } },
  { id: "week", type: "chart", dur: 6, data: { kind: "column", title: "Views by weekday", subtitle: "Thousands of views, last 28 days", suffix: "K", decimals: 0, highlight: 5, source: "Illustrative numbers",
    items: [["Mon", 42], ["Tue", 51], ["Wed", 47], ["Thu", 58], ["Fri", 66], ["Sat", 94], ["Sun", 81]].map(([label, value]) => ({ label, value })) } },
  { id: "route", type: "map", dur: 9, data: { kicker: "Route", title: "A package from Chennai to Delhi", subtitle: "Three stops, one week", source: "Illustrative route",
    places: [{ name: "Chennai", lat: 13.08, lon: 80.27, note: "Packed" }, { name: "Hyderabad", lat: 17.38, lon: 78.48, note: "Sorted" }, { name: "Nagpur", lat: 21.15, lon: 79.09 }, { name: "Delhi", lat: 28.61, lon: 77.21, note: "Delivered" }] } },
  { id: "world", type: "map", dur: 8, data: { kicker: "Supply chain", title: "From design to doorstep", subtitle: "Where a phone travels", source: "Illustrative route",
    places: [{ name: "California", lat: 37.4, lon: -122.1, note: "Designed" }, { name: "Taiwan", lat: 24.8, lon: 121, note: "Chip" }, { name: "Shenzhen", lat: 22.54, lon: 114.06, note: "Assembled" }, { name: "Mumbai", lat: 19.07, lon: 72.88, note: "Sold" }] } },
  { id: "arch", type: "arch", dur: 9, data: { kicker: "Architecture", title: "How one request is served", subtitle: "Reads hit the cache, writes go through a queue", source: "Illustrative system",
    nodes: [{ id: "app", label: "Mobile app", kind: "client", sub: "120K users" }, { id: "gw", label: "API gateway", kind: "gateway", sub: "12K req/s" }, { id: "api", label: "Web servers", kind: "service", sub: "×3" }, { id: "cache", label: "Redis cache", kind: "cache", sub: "99% hits" }, { id: "q", label: "Write queue", kind: "queue", sub: "48K/s" }, { id: "db", label: "Postgres", kind: "database", sub: "primary" }],
    links: [{ from: "app", to: "gw" }, { from: "gw", to: "api" }, { from: "api", to: "cache", label: "reads" }, { from: "api", to: "q", label: "writes" }, { from: "q", to: "db" }] } },
];
const sample = (aspect = "16:9", theme = "midnight", ids) => ({ title: "Example film", aspect, theme, seed: 7, scenes: ids ? scenes.filter((s) => ids.includes(s.id)) : scenes });
module.exports = { scenes, sample };
