// The Agent's knowledge of the app itself (read-only) and its one way of teaching Intelligence: a suggestion that
// waits for the owner's approval. Nothing here changes a video, a setting, a social account or an approved rule.
const fs = require("fs"), os = require("os"), path = require("path");
const short = (s, n) => String(s == null ? "" : s).slice(0, n);
const money = (v) => +(Number(v) || 0).toFixed(4);

const TOOLS = [
  { type: "function", function: { name: "my_videos", description: "The videos and clips this app has made, newest first (title, kind, model, cost, status, rating). Use it to see what the owner already made and what they rated well.",
    parameters: { type: "object", properties: { query: { type: "string" }, kind: { type: "string", enum: ["clip", "story", "short", "influencer", "ugc", "motion"] }, limit: { type: "integer", minimum: 1, maximum: 15 } } } } },
  { type: "function", function: { name: "my_influencers", description: "The owner's personas with their bio (gender, age, ethnicity, skin, hair, eyes, build), read from the pictures and edited by the owner in Identity. Use it whenever they ask to see, list or find personas (male, female, a look), or you need to pick one. It shows a card with the pictures in the chat.",
    parameters: { type: "object", properties: { remake: { type: "boolean", description: "true when they want to remake a video they shared: the card then lets them pick who stars in their version" }, own_video: { type: "boolean", description: "with remake: true only when the owner said the shared video is their OWN and they are the person in it; the card then also offers to swap the persona into that video" }, video_link: { type: "string", description: "with own_video: the link of their video, if they shared a link" },  gender: { type: "string", enum: ["male", "female"], description: "only personas of this gender" }, query: { type: "string", description: "words to look for in the name or bio, like 'beard' or 'red hair'" } } } } },
  { type: "function", function: { name: "my_spend", description: "What the owner has spent this month, in total and by feature and provider.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "intel_overview", description: "CORE's picture of how the app's videos are going: its score, totals, the best model for each task and how many lessons it holds.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "ask_intelligence", description: "Ask CORE whether something like this has failed before, and what was learnt: it remembers every mistake any agent made (Nova, the writer, the Director, clip checks, effects, video models), what fixed it, and the lessons that stop it happening again. Call it before a task that failed before or that costs money, and follow what it says. Also when the owner asks what the app learnt, what went wrong lately, or which bugs keep happening.",
    parameters: { type: "object", properties: { question: { type: "string", description: "what is about to be done or asked, in plain words, e.g. 'Kling video of a hand holding a perfume bottle'" }, agent: { type: "string", enum: ["", "core", "writer", "video", "effects", "ugc-shots"], description: "only one agent's mistakes (optional)" }, report: { type: "boolean", description: "true for yesterday's report: failures, new lessons, what got better, bugs" } }, required: ["question"] } } },
  { type: "function", function: { name: "intel_lessons", description: "Lessons CORE has learnt from the owner's own shots (what to avoid or prefer for each model), with their status.",
    parameters: { type: "object", properties: { status: { type: "string", enum: ["pending", "approved"] } } } } },
  { type: "function", function: { name: "list_competitors", description: "The competitor names and channels the owner watches.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "competitor_scan", description: "Look up one competitor's recent popular posts on TikTok and YouTube (uses part of a limited daily budget): what they post, how it performs. Name defaults to the first watched competitor.",
    parameters: { type: "object", properties: { name: { type: "string" } } } } },
  { type: "function", function: { name: "core_reports", description: "The intelligence reports the team sent CORE and what CORE made of each finding (validated into a lesson or skill, still being investigated, already known, rejected, or waiting for the owner because it touches money, approvals or safety). Set decide only when the owner's own message says yes or no to a finding waiting for them.",
    parameters: { type: "object", properties: { outcome: { type: "string", enum: ["", "open", "validated", "investigate", "existing", "rejected", "owner"] }, decide: { type: "string", description: "id of a finding waiting for the owner" }, yes: { type: "boolean" } } } } },
  { type: "function", function: { name: "suggest_lesson", description: "Teach CORE something you found (a pattern in viral posts, a competitor habit). It is saved as a suggestion that the owner must approve before it is used. Give evidence. At most 3 per answer; only for useful, specific, repeatable findings.",
    parameters: { type: "object", properties: { text: { type: "string", description: "one specific, reusable lesson" }, evidence: { type: "string", description: "which posts or numbers show it" } }, required: ["text", "evidence"] } } },
  { type: "function", function: { name: "analyse_references", description: "Free first look at reference videos the owner wants a film or ad to learn from: length, frame rate, size, sound, every cut, cuts per minute, average shot and hook length, and the pace. Works on their own videos in the app (ids from my_videos). A link is only used when it comes from their own connected account; otherwise the answer says to upload the file, and you ask them to. It never downloads anyone else's video, and a reference is for research only, never footage. It also says what the two paid steps (transcript, vision look) would cost; those are not run here.",
    parameters: { type: "object", properties: { ids: { type: "array", items: { type: "string" }, description: "ids of the owner's videos, from my_videos (up to 10)" }, links: { type: "array", items: { type: "string" }, description: "links they shared" } } } } },
  { type: "function", function: { name: "production_status", description: "Where the owner's films and ads stand right now, from their production records: the stage each is at, whether it waits for one of their three approvals (A concept, B plan and budget, C final cut), what changed and must be redone, the money (spent, spent on attempts that failed, left of the approved budget) and any hold. Use it when they ask how production is going or what a film or ad is waiting for. Answer in plain words, no ids.",
    parameters: { type: "object", properties: { query: { type: "string", description: "words from a title, to pick one production; leave out for the latest few" } } } } },
];
// credits are shown as "cr": 1 credit = one cent
const cr = (usd) => (usd == null ? null : require("./money").creditsExact(usd)); // 1 credit = A$0.01
TOOLS.push(
  { type: "function", function: { name: "watch_link_video", description: "Watch a video the owner shared as a link (TikTok, Instagram, YouTube, X, Reddit or a direct video file): it is downloaded for free, six frames across it are looked at with its length, and you get back what it is, its hook and why it works. Costs about 1 cent. Use it whenever their message carries a link to a video, then explain it to them and say honestly whether a similar video with one of their personas is worth making.",
    parameters: { type: "object", properties: { link: { type: "string", description: "the video's web address, as they shared it" } }, required: ["link"] } } },
  { type: "function", function: { name: "my_credits", description: "How many credits the owner has left right now (their live OpenRouter balance), what they used today, this week and this month, and how much of the daily trend-search budget is left. 1 credit = 1 cent. Use it before suggesting anything expensive and whenever they ask about credits, balance or cost.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "check_video", description: "Check that one of the owner's finished videos is really valid and healthy: the file exists and plays to the end, its real length and size, whether it has sound, frozen or black stretches, damaged parts. It reads the file with free tools (no cost). Pass the id from my_videos, or words from its title.",
    parameters: { type: "object", properties: { id: { type: "string" }, query: { type: "string" } } } } },
);
TOOLS.push(
  { type: "function", function: { name: "project_note", description: "Write one line in the running record of an ongoing piece of work (a campaign, a persona's look, a product's research, a series), so you can carry it on in any later chat. Use it when something is decided, a problem is left open, an open problem is solved, or a useful fact comes up. Name the project the same way each time. Free.", parameters: { type: "object", properties: { project: { type: "string", description: "its name, e.g. Backpack campaign" }, text: { type: "string", description: "one short line" }, type: { type: "string", enum: ["note", "decision", "open", "resolved"] }, kind: { type: "string", enum: ["campaign", "influencer", "product", "series", "other"] } }, required: ["project", "text"] } } },
  { type: "function", function: { name: "project_open", description: "Read the full record of one ongoing project (its decisions, open problems and notes) before carrying on with it. Free.", parameters: { type: "object", properties: { project: { type: "string" } }, required: ["project"] } } },
);
TOOLS.push({ type: "function", function: { name: "recall_chats", description: "Search the owner's earlier chats with you (the last 30 days) for work, decisions and ideas from before: a script, an ad idea, a model choice, a problem left open. Use it when they point back (last time, the one we made, Tuesday) or when continuing earlier work would help. Give the words to look for and, if they named a time, when (for example 'last Tuesday', 'yesterday', '3 days ago'). Free.", parameters: { type: "object", properties: { query: { type: "string" }, when: { type: "string" } }, required: ["query"] } } });
TOOLS.push(
  { type: "function", function: { name: "remember", description: "Save one lasting fact about the owner so you never have to ask again: their channel or niche, audience, language, style, characters, what they like or never want, a rule they gave. Only when THEY told you, never a guess; one short plain sentence. Not for one-off requests.", parameters: { type: "object", properties: { fact: { type: "string" }, section: { type: "string", enum: ["about", "attitude", "works", "avoid", "rules"], description: "where it goes in the brain file: about them, how they like to work with you (their attitude and tone), what works, what to avoid, or a rule to always follow" } }, required: ["fact"] } } },
  { type: "function", function: { name: "forget", description: "Remove one remembered fact when the owner asks you to forget it. Pass its number from the remembered list, or words from it.", parameters: { type: "object", properties: { which: { type: "string" } }, required: ["which"] } } },
  { type: "function", function: { name: "review_video", description: "Watch one of the owner's finished videos (by id from my_videos, or words from its title) and give an honest edit review: six frames across it are looked at with the file checks. Costs about 1 cent. Use it when they ask what to fix in a film that is already made.", parameters: { type: "object", properties: { id: { type: "string" }, query: { type: "string" } } } } },
  { type: "function", function: { name: "cheaper_options", description: "Price a story film and the cheaper ways to make it (480p with free Enhance, a shorter cut, no picture-first, a lower budget), using the real model prices, in credits. Free to run. Use it whenever cost matters or before you recommend a film.", parameters: { type: "object", properties: { seconds: { type: "number" }, scenes: { type: "integer" }, aspect: { type: "string", enum: ["9:16", "16:9", "1:1"] } }, required: ["seconds"] } } },
);
TOOLS.push(
  { type: "function", function: { name: "suggest_voice_music", description: "Pick narrator voices and a music bed that fit a story, from the voices and music moods this app can really use. Free. Use it when they ask about voice, narrator, music or sound, and offer it with a finished script.", parameters: { type: "object", properties: { genre: { type: "string", description: "cozy, fantasy, horror, thriller, comedy, romance, drama, documentary, kids, motivation, scifi" }, narrator_gender: { type: "string", enum: ["female", "male", "any"] }, language: { type: "string", description: "English or Hindi" }, seconds: { type: "number" } }, required: ["genre"] } } },
  { type: "function", function: { name: "compare_competitors", description: "Compare the owner's own videos with a competitor's recent posts: length, views, how often they post, titles, and what the owner could copy in structure. Uses the saved competitor list unless a name is given. Uses a live trend search (counts against the daily search budget), so call it once.", parameters: { type: "object", properties: { name: { type: "string" } } } } },
);
TOOLS.push(
  { type: "function", function: { name: "ask_orchestrator", description: "Hand a finished script to the app's ORCHESTRATOR (the planner that turns a story into shots, edits, titles, sound effects, music and a narrator) and read back its production plan. Costs a few cents and takes up to a minute, so only when the owner wants to see how the story would be made, or before you recommend making it. Pass the spoken story lines and the length.", parameters: { type: "object", properties: { script: { type: "string", description: "the story: its spoken lines in order, plus any VISUAL: lines" }, seconds: { type: "number" }, aspect: { type: "string", enum: ["9:16", "16:9", "1:1"] } }, required: ["script", "seconds"] } } },
  { type: "function", function: { name: "propose_film", description: "After you wrote the full story, asked the Orchestrator (ask_orchestrator) and asked the Director WITH the owner's credit budget (ask_director), put a 'Make it' card in the chat so the owner can approve building this film. Nothing is made or charged until they tap it. Only call it after ask_director fitted the budget. Never say the film has started.", parameters: { type: "object", properties: { budget_credits: { type: "number", description: "the most the owner agreed to spend, in credits" }, seconds: { type: "number" } }, required: ["budget_credits", "seconds"] } } },
  { type: "function", function: { name: "ask_director", description: "Ask the app's DIRECTOR which video model, length and resolution to use for each shot of a plan, within a budget, and what it will cost. Call it after ask_orchestrator (it uses that plan's shots automatically). Costs about 1 cent.", parameters: { type: "object", properties: { budget_credits: { type: "number", description: "optional spending cap in credits (1 credit = 1 cent)" } } } } },
);
TOOLS.push(
  { type: "function", function: { name: "film_record", description: "Read the shared record of one of the owner's story films (the newest one, or by words from its title): what each shot was meant to show, every take with its cost, what the Director thought of it, what was made again and why, and what was spent. Free. Use it before you judge, explain or plan changes to a film that was made in the background.",
    parameters: { type: "object", properties: { query: { type: "string", description: "words from the film's title; leave out for the newest film" } } } } },
);
TOOLS.push(
  { type: "function", function: { name: "explainer_video", description: "Plan a narrated EXPLANATION VIDEO about a topic, in one of three kinds, and you always choose the kind yourself, in this order: map (a Map film) when countries are involved: the story moves between countries, borders, routes, journeys, wars or trade across places; explainer (charts and plots) when the story is carried by a lot of data: numbers, statistics, comparisons, prices, rankings; archive (an Archive film, old photos and documents) for every other story, which is the usual choice. Explainer pictures are free and only the voice costs a few cents; map films cost the voice; archive films cost the voice and their pictures. It does NOT make the video: a card with the kind, the price and a Make video button appears and the owner taps it. Use it when they ask you to explain something, or said yes to 'want a video explanation?'. Give it every fact and number you want shown, and only real ones.",
    parameters: { type: "object", properties: { topic: { type: "string", description: "what the video explains, in a few words (becomes the title)" }, points: { type: "string", description: "the facts, figures, steps or comparisons the video should show and say, plain text, up to about 1500 characters; only real facts and numbers" }, seconds: { type: "integer", description: "length in seconds, 30 to 90; default 45" }, aspect: { type: "string", enum: ["16:9", "9:16", "1:1"], description: "16:9 for YouTube, 9:16 for Shorts and TikTok; default 16:9 (explainer only)" }, kind: { type: "string", enum: ["explainer", "map", "archive"], description: "the kind you chose: map when countries are involved, explainer when it is carried by a lot of data, archive for every other story" }, why: { type: "string", description: "one short line on why this kind fits, shown on the card" } }, required: ["topic", "kind"] } } },
);
TOOLS.push(
  { type: "function", function: { name: "prepare_life_video", description: "Start a UGC LIFE video for the owner (a creator talks to the audience, shows their day, gets ready, works out; no product): it makes a Life project in UGC Studio, sets the kind of video, topic and places, and has the writer draft a hook and three scripts (about 1 to 3 credits). It does NOT make the video: a card in the chat opens the project in UGC Studio, where the owner picks a script, sees every shot's price and approves it. Use it when they ask for a life video, a talking video, a vlog, a day in my life, a gym or get-ready video made from the chat.",
    parameters: { type: "object", properties: { format: { type: "string", enum: ["hi_guys", "chat", "day_in_life", "gym", "grwm", "showcase", "storytime"], description: "hi_guys: a short hello; chat: talk to the audience; day_in_life; gym; grwm: get ready with me; showcase: a mood piece; storytime" }, topic: { type: "string", description: "what it is about, in a few words (their idea)" }, places: { type: "array", items: { type: "string" }, description: "optional places: bedroom, kitchen, living_room, bathroom_mirror, desk, cafe, street, park, car, gym, locker_room, studio, beach, travel, shop" }, creator: { type: "string", description: "optional: the name of one of their creators" } }, required: ["format"] } } },
  { type: "function", function: { name: "track_video", description: "Follow a video the owner has POSTED (a YouTube or TikTok link they paste). Its public views, likes and comments are read now, at about 1 day and at about 7 days, and the 7-day result is saved as a suggestion for CORE that the owner approves. Use it when they paste a link and say they posted it or want it tracked.",
    parameters: { type: "object", properties: { url: { type: "string" }, title: { type: "string", description: "optional: what they call the video" } }, required: ["url"] } } },
  { type: "function", function: { name: "my_tracked", description: "The posted videos the owner follows with their numbers (views, likes, comments now, at day 1 and day 7). Set refresh to read the newest numbers first (uses a little of the daily data budget). Use it when they ask how their posts are doing.",
    parameters: { type: "object", properties: { refresh: { type: "boolean" } } } } },
  { type: "function", function: { name: "save_week_plan", description: "Save this week's posting schedule: 3 to 7 videos, each with a title, a one-line hook, the reason it should work (a trend or something that worked for them), a length in seconds, and the day and time to make it (in the next 7 days, on different days). Use it when they ask for a plan for the week or what to make this week, AFTER you looked at search_trends, my_best or my_videos, and already_made. They appear day by day on the Schedule card at the top of the page, all switched off; each has its own Turn on button, so do not call schedule_video for them and do not start any film yourself. It replaces the earlier planned videos that were never turned on.",
    parameters: { type: "object", properties: { summary: { type: "string", description: "one line: the theme of the week" }, ideas: { type: "array", items: { type: "object", properties: { title: { type: "string" }, hook: { type: "string" }, why: { type: "string" }, seconds: { type: "number" }, date: { type: "string", description: "YYYY-MM-DD" }, time: { type: "string", description: "HH:MM, 24-hour" } }, required: ["title", "hook", "why", "date", "time"] } } }, required: ["ideas"] } } },
);
const skills = require("./agent-skills");
TOOLS.push(
  { type: "function", function: { name: "make_product_ad", description: "Make a finished UGC VIDEO AD for a product from a product LINK (any shop or brand page on the web) or a product PHOTO the owner attached. " +
    "Use it whenever they paste a product link or send a product photo and want an ad, a UGC video, a promo or a review-style video for it. It does not start anything: it shows a 'Make the ad' card with the price. " +
    "When they tap it, the Ad Maker reads the page, researches on the web what already sells this kind of product, builds the product sheet from the real photo, picks a creator, writes three voice-note scripts and keeps the best, films every shot, checks the spoken words and joins the ad, all inside the budget on the card. " +
    "Do not write the script yourself and do not call ask_orchestrator or propose_film for a product ad.",
    parameters: { type: "object", properties: { link: { type: "string", description: "the product page link, exactly as they sent it; empty when they only sent a photo" }, seconds: { type: "integer", enum: [10, 15, 20, 30], description: "the ad's length; 15 unless they asked for another" },
      creator: { type: "string", description: "the persona's name if they named one" },
      style: { type: "string", enum: ["hybrid", "first_impressions", "demo", "problem_solution"], description: "the ad style, only if they said it: hybrid = story ad, first_impressions, demo = demonstration, problem_solution" },
      unreal: { type: "boolean", description: "true only when they ask for a cartoon, anime, 3D, fantasy or other not-real persona; real-looking personas are shown otherwise" },
      for: { type: "string", enum: ["men", "women", "everyone"], description: "who the product is for, only when they sent a photo with no link and it is plain" } } } } },
  { type: "function", function: { name: "recommend_products", description: "Find REAL products of a kind on the web and show them in the chat as product cards (the real product photo, name and one line each, in a row they swipe through). " +
    "Use it whenever they ask you to recommend, suggest, find or compare products to buy, try or make an ad for ('recommend a moisturizer for dry skin', 'best budget earbuds', 'a gift for a runner') and they did not send a link. " +
    "Tapping a product starts a UGC ad for it. One web search, a few cents. Never name products or links from memory instead.",
    parameters: { type: "object", properties: { need: { type: "string", description: "the kind of product and any must-haves, in their words (budget, skin type, country)" },
      count: { type: "integer", minimum: 3, maximum: 6, description: "how many products, 4 unless they said" } }, required: ["need"] } } },
);
// join anyway: only when the owner asks, after an ad was stopped by its checks (lib/ad-maker.js force)
TOOLS.push({ type: "function", function: { name: "join_ad_anyway", description: "Join an ad that the checks stopped (a failed ad run) from the clips that were already filmed, WITHOUT passing the checks. " +
  "ONLY when the owner asks for it in this message (\"join it anyway\", \"force stitch\", \"give me the video anyway\"); never on your own, and never offer it as a default. " +
  "It is free: it films nothing, and shots that were never filmed are left out. The result is marked as not passing the checks, with what failed. " +
  "With no id it takes the owner's newest ad that did not finish.",
  parameters: { type: "object", properties: { id: { type: "string", description: "The ad run id (a + 12 hex), if known" } } } } });
TOOLS.push({ type: "function", function: { name: "make_effect", description: "Make one short EFFECT clip from a named, tested recipe. Use it whenever the owner asks for a visual effect on a product, a person or a scene: explode, spin, freeze, splash, float, zoom out to space, crash zoom, morph or turn into, outfit change, day to night, hair flip and the like. Pick the closest recipe yourself; never ask them to choose from a list. A quick example or sample shot of a product (\"make a 4 second shot of it\", \"show me one shot first\") is showcase: one 4-second shot of the product only, never a whole ad. " +
    "It does not start anything: it shows a 'Make it' card with the price. Effects with a person use only the owner's own personas, never a real person's photo. Recipes: showcase (Product example shot, 4 s, needs the product), explode (Product explosion, needs the product), spin (360° spin, needs the product), freeze_spin (Freeze-frame spin), splash (Splash drop, needs the product), levitate (Levitate and glow, needs the product), unbox (Unboxing burst, needs the product), macro (Macro sweep, needs the product), pour (Slow-motion pour, needs the product), shrink (Shrink into hand, needs the product), dissolve (Dissolve into particles), zoom_space (Zoom out to space), crash_zoom (Crash zoom), crane_reveal (Crane up reveal), whip (Whip transition), vertigo (Dolly zoom), orbit (Hero orbit), morph (Morph), outfit (Outfit swap, needs the person), before_after (Before and after), day_night (Day to night), walk_in (Hero walk-in, needs the person), hair_flip (Slow-motion hair flip, needs the person), look_push (Look and push-in, needs the person).",
  parameters: { type: "object", properties: { effect: { type: "string", enum: ["showcase","explode","spin","freeze_spin","splash","levitate","unbox","macro","pour","shrink","dissolve","zoom_space","crash_zoom","crane_reveal","whip","vertigo","orbit","morph","outfit","before_after","day_night","walk_in","hair_flip","look_push"] }, link: { type: "string", description: "the product page link if they sent one, exactly as sent" },
    subject: { type: "string", description: "what is in the clip in a few words, e.g. 'white running shoe'" }, target: { type: "string", description: "for morph, outfit, before and after and whip: what it turns into or lands on" },
    creator: { type: "string", description: "the persona's name if they named one" } }, required: ["effect"] } } });
TOOLS.push(...skills.TOOLS);
const coreDb = require("./core-db"), coreSocial = require("./core-social"), coreAuto = require("./core-auto");
TOOLS.push(...coreDb.TOOLS, ...coreSocial.TOOLS, ...coreAuto.TOOLS);
const AUTO_NAMES = new Set(coreAuto.TOOLS.map((t) => t.function.name));
const DB_NAMES = new Set(coreDb.TOOLS.map((t) => t.function.name)), SOCIAL_NAMES = new Set(coreSocial.TOOLS.map((t) => t.function.name));
const NAMES = new Set(TOOLS.map((t) => t.function.name));
const { execFile } = require("child_process");
const frameAt = (ff, file, at) => new Promise((resolve) => execFile(ff, ["-v", "error", "-ss", String(at), "-i", file, "-frames:v", "1", "-vf", "scale=512:-2", "-f", "image2pipe", "-vcodec", "mjpeg", "-"], { encoding: "buffer", maxBuffer: 4e6, timeout: 20000 }, (e, out) => resolve(!e && out && out.length > 500 ? "data:image/jpeg;base64," + out.toString("base64") : null)));
// the finished file of a history record, fetched from this same server into a temp file (never kept)
const self = (deps) => (deps.headers ? deps.headers() : {}); // our own sign-in, for calls back into this server
async function fetchVideo(rec, deps) {
  const url = String(rec.url || ""); if (!/^\/api\//.test(url)) throw new Error("This record has no video file.");
  const r = await fetch((deps.base || "http://127.0.0.1:3000") + url, { headers: self(deps), signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error("The video file could not be read (" + r.status + ").");
  const len = Number(r.headers.get("content-length")) || 0; if (len > 150e6) throw new Error("The video is too large to check here.");
  const file = path.join(os.tmpdir(), "vd0-check-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7) + ".mp4");
  const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > 150e6) throw new Error("The video is too large to check here.");
  fs.writeFileSync(file, buf); return { file, bytes: buf.length };
}

async function run(name, a, deps, state = {}) {
  const { history, intel, spend, trends, notes } = deps;
  if (skills.NAMES.has(name)) return skills.run(name, a, deps);
  if (AUTO_NAMES.has(name)) return deps.auto ? deps.auto.run(name, a, deps.extras) : { error: "Reminders and schedules are not available here." };
  if (DB_NAMES.has(name)) return deps.coreDb ? deps.coreDb.run(name, a) : { error: "The database is not available here." };
  if (SOCIAL_NAMES.has(name)) return deps.social ? deps.social.run(name, a, deps.extras) : { error: "Posting and private analytics are not available here." };
  if (name === "analyse_references") {
    const A = require("./reference/analyse"), I = require("./reference/ingest");
    const ids = (Array.isArray(a.ids) ? a.ids : []).slice(0, 10).map(String), links = (Array.isArray(a.links) ? a.links : []).slice(0, 10).map(String);
    if (!ids.length && !links.length) return { error: "Say which videos: ids from my_videos, or links they shared." };
    const connected = deps.connected ? await Promise.resolve(deps.connected()).catch(() => []) : [];
    const out = [];
    for (const l of links) { const r = I.routeFor(l, { connected, own: true }); out.push({ link: short(l, 200), route: r.route, note: r.why }); }
    for (const id of ids) {
      const rec = history.get(id); if (!rec) { out.push({ id, error: "No video with that id." }); continue; }
      let tmp;
      try { tmp = await fetchVideo(rec, deps); const x = await A.analyse(tmp.file, { FFMPEG: deps.FFMPEG || "ffmpeg" });
        out.push({ id, title: short(rec.title, 90), seconds: x.facts.duration, size: x.facts.width && `${x.facts.width}x${x.facts.height}`, fps: x.facts.fps, sound: x.facts.audio,
          shots: x.rhythm.count, average_shot_seconds: x.rhythm.averageShot, cuts_per_minute: x.rhythm.cutsPerMinute, hook_seconds: x.rhythm.hookSeconds, pace: x.rhythm.pace,
          paid_next: x.paid.filter((p) => !p.skip).map((p) => ({ step: p.what, credits: p.credits })) });
      } catch (e) { out.push({ id, error: short(e.message, 160) }); } finally { if (tmp) try { fs.unlinkSync(tmp.file); } catch {} }
    }
    return { references: out, note: "Measured with free checks only. Say what the cutting tells you (pace, hook length) and that it is evidence, not a guarantee. Offer the paid transcript or vision look only with its price, and only run it on a yes." };
  }
  if (name === "production_status") {
    if (!deps.productions) return { error: "Production records are not available here." };
    const P = require("./production"), who = deps.who || "owner", q = short(a.query, 80).toLowerCase().trim();
    let list = deps.productions.list(who);
    if (q) list = list.filter((r) => String(r.title || "").toLowerCase().includes(q));
    if (!list.length) return { note: q ? "No film or ad matches those words." : "There are no productions yet." };
    const credits = (u) => cr(u);
    return { productions: list.slice(0, q ? 1 : 4).map((r) => ({ title: r.title || "Untitled", kind: r.kind, stage: r.stage, status: r.status, summary: P.statusLine(r, credits), money: P.budgetCard(r, credits),
      approvals: ["concept", "plan", "final"].map((m) => ({ approval: P.MILESTONES[m], for: m === "plan" ? "plan and budget" : m === "final" ? "final cut" : "concept", given: P.isApproved(r, m) })),
      redo: P.staleOf(r), held: r.holds.filter((h) => !h.released).map((h) => h.reason), updated: new Date(r.updatedAt).toISOString() })) };
  }
  if (name === "film_record") {
    if (!deps.film) return { error: "Film records are not available here." };
    const f = deps.film(a.query); if (!f) return { error: "There is no film record for that yet. Films made with the Director's check on, or in the background, have one." };
    return { title: f.title, goal: short(f.goal, 300), status: f.status, director: f.mode, video_credits: cr(f.spent.video), check_credits: cr(f.spent.checks), director_limit_credits: cr(f.limit),
      shots: f.shots.slice(0, 20).map((s) => ({ shot: s.no, meant_to_show: short(s.want, 160), takes: s.takes.map((t) => ({ in_the_film: t.id === s.chosen, made_by: t.by === "director" ? "the Director's remake" : "first take", cost_credits: cr(t.cost), verdict: t.verdict, score: t.score ?? null, summary: short(t.summary, 140), fix: t.fix ? short(t.fix, 160) : undefined })) })),
      log: f.log.slice(-12).map((l) => l.text) };
  }
  if (name === "track_video") {
    if (!deps.tracker) return { error: "Tracking is not available here." };
    const r = await deps.tracker.add({ url: a.url, title: a.title });
    if (!r.ok) return { error: r.reason };
    return { following: true, already: !!r.already, video: r.video, reading: r.reading || undefined, note: "Its numbers are read again at about 1 day and 7 days. The 7-day result becomes a suggestion for CORE." };
  }
  if (name === "my_tracked") {
    if (!deps.tracker) return { error: "Tracking is not available here." };
    let refreshed = null; if (a.refresh) { try { refreshed = (await deps.tracker.checkDue({ force: true })).length; } catch (e) { refreshed = "failed: " + short(e.message, 80); } }
    const list = deps.tracker.list();
    return { count: list.length, refreshed, videos: list.slice(0, 15), note: list.length ? undefined : "Nothing is followed yet. Ask the owner to paste the link of a video they posted." };
  }
  if (name === "save_week_plan") {
    if (!deps.plan) return { error: "Planning is not available here." };
    const r = deps.plan.save(a.ideas, { why: a.summary });
    if (!r.ok) return { error: r.reason };
    if (deps.extras) deps.extras.plan_saved = r.ideas;
    const week = deps.auto ? deps.auto.planWeek(deps.plan.current().ideas) : [];
    return { saved: true, week: r.week, ideas: r.ideas, schedule: week.map((x) => ({ title: x.title, when: x.when, spends_up_to: x.credits })),
      note: week.length ? "They are on the Schedule card at the top of the page, all switched OFF. Nothing is made until the owner taps Turn on for it. Tell the owner your top pick in one line and why, and to turn on the ones they want; do not start a film."
        : "The ideas are saved. The Schedule card at the top of the page has a button that puts them on days. Do not start a film." };
  }
  if (name === "explainer_video") {
    const base = deps.base || "http://127.0.0.1:3000", H = { "Content-Type": "application/json", ...self(deps) };
    const call = async (method, p, body) => {
      const r = await fetch(base + "/api/estudio" + p, { method, headers: H, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(110000) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(short(j.error || (j.errors && j.errors[0]) || "Explainer Studio answered " + r.status, 200)); return j;
    };
    // a Map or Archive film: the script is researched and written for that kind, then planned by its own maker (routes/mapdoc.js,
    // routes/archive.js), which gives the price. Writing and planning cost a few cents; the film is made only from the card.
    const storyKind = async (kind, topic, why) => {
      const api = kind === "map" ? "/api/mapdoc" : "/api/archive", ask = async (method, p, body) => {
        const r = await fetch(base + p, { method, headers: H, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(110000) });
        const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(short(j.error || "it answered " + r.status, 200)); return j;
      };
      const info = await ask("GET", api);
      if (!info.available) return { error: `This server cannot draw ${kind} films (Python with numpy, opencv and pillow is missing). Offer an explainer video with charts instead.` };
      const seconds = Math.max(30, Math.min(120, Math.round(Number(a.seconds) || 60)));
      const w = await ask("POST", "/api/explainer/script", { look: kind, research: true, seconds, idea: (topic + ". " + short(a.points, 1800)).trim() });
      if (!w.script) return { error: "The script could not be written. Try again." };
      const planned = await ask("POST", api + "/plan", { script: w.script, title: w.title || topic });
      const beats = (planned.plan && planned.plan.beats) || [], pics = kind === "archive" ? (planned.pictures || 0) * (planned.pictureEach || 0) : 0;
      const voices = Array.isArray(info.voices) && info.voices.length ? info.voices : [undefined], voice = voices[Math.floor(Math.random() * voices.length)];
      const cost = (planned.cost || 0) + pics, title = short(w.title || planned.plan.title || topic, 90);
      if (deps.extras) deps.extras.explainer = { kind, why, title, seconds, scenes: beats.length, aspect: "16:9", voice, voiceName: voice ? String(voice).replace(/^./, (c) => c.toUpperCase()) : "", cost, plan: planned.plan, state: "ready" };
      return { card_shown: true, kind, title, seconds, scenes: beats.length, price_credits: cr(cost),
        note: `A card for a ${kind === "map" ? "Map" : "Archive"} film with a Make video button is in the chat. Nothing is made or charged until the owner taps it; it costs about ${require("./money").fmt(cost)}${pics ? " (the voice and its pictures)" : " (the voice)"}. Tell them in one or two lines what it covers, that you chose a ${kind} film and why, and the price. Never say it has started.` };
    };
    try {
      const topic = short(a.topic, 120).trim(); if (topic.length < 4) return { error: "Say what the video should explain." };
      const kind = ["map", "explainer"].includes(a.kind) ? a.kind : "archive", why = short(a.why, 140); // a general story is an Archive film
      if (kind !== "explainer") return await storyKind(kind, topic, why);
      const info = await call("GET", "");
      if (!info.available) return { error: "This server cannot draw video scenes (no Chrome for Explainer Studio). Say so plainly." };
      if (!info.gemini) return { error: "Explainer Studio's Director needs GEMINI_API_KEY (Google Gemini, free tier) in .env. Say so plainly." };
      const brief = (topic + ". " + short(a.points, 1800)).trim();
      const aspect = ["16:9", "9:16", "1:1"].includes(a.aspect) ? a.aspect : "16:9", seconds = Math.max(30, Math.min(90, Math.round(Number(a.seconds) || 45)));
      const plan = await call("POST", "/plan", { brief, aspect, seconds });
      if (!plan.ok || !plan.manifest) return { error: "The Director could not plan it: " + short((plan.errors || [])[0], 160) };
      // the narrator is picked at random from the English ElevenLabs voices; never asked for
      const pool = require("./voices").VOICES.filter((v) => /elevenlabs/.test(v.model)), v = pool[Math.floor(Math.random() * pool.length)];
      const voice = v.model + "|" + v.voice, est = await call("POST", "/estimate", { manifest: plan.manifest, voice });
      const total = plan.manifest.scenes.reduce((t, s) => t + (Number(s.dur) || 0), 0);
      if (deps.extras) deps.extras.explainer = { title: short(plan.manifest.title || topic, 90), seconds: Math.round(total), scenes: plan.manifest.scenes.length, aspect: plan.manifest.aspect, voice, voiceName: v.label, cost: est.cost, manifest: plan.manifest, state: "ready", kind, why };
      return { card_shown: true, title: plan.manifest.title, seconds: Math.round(total), scenes: plan.manifest.scenes.length, narrator: v.label, narration_price_credits: cr(est.cost),
        note: "A card with a Make video button is in the chat. Nothing is made or charged until the owner taps it; the pictures are free and only the narration costs about " + require("./money").fmt(est.cost) + ". Tell them in one or two lines what the video covers and the price. Never say it has started." };
    } catch (e) { return { error: short(e.message, 220) }; }
  }
  if (name === "make_effect") {
    const fx = require("./effects");
    const id = fx.RECIPES[a.effect] ? a.effect : fx.pick([a.effect, a.subject].join(" "));
    if (!id) return { error: "No effect matches that. Pick the closest one from the list." };
    if (deps.guest) return { error: "Guests can't have effects made. They need to sign in." };
    const link = short(a.link, 2000).trim();
    if (link && !require("./fetchlink").isPublicUrl(link)) return { error: "That is not a public web link." };
    const token = deps.adPhoto && deps.adMaker ? deps.adMaker.hold(deps.adPhoto) : null, r = fx.RECIPES[id];
    if (r.needs === "product" && !link && !token) return { error: `${r.name} needs the product. Ask them to send its link or a photo.` };
    const e = fx.estimate(id, deps.effectModels ? await deps.effectModels() : {}, { startPicture: !!(link || token) || r.needs === "person" });
    if (!e || !e.model) return { error: "No video model can make this effect right now." };
    if (deps.extras) deps.extras.ad = { kind: "effect", effect: id, name: e.name, model: e.modelName, seconds: e.seconds, estimate: e.estimate, cap: e.cap, link, subject: short(a.subject, 80), target: short(a.target, 160), creator: short(a.creator, 60), ...(token ? { photoToken: token } : {}) };
    return { card_shown: true, effect: e.name, model: e.modelName, seconds: e.seconds, estimated_credits: e.estimate, budget_credits: e.cap,
      note: "A 'Make it' card is now in the chat with this price. Nothing has started. Say it the way you would tell a friend: which effect you picked and why it suits their shot, in a line. Never say it has started." };
  }
  // UGC personas: only the ones that look like a real person, unless a not-real one was asked for (by kind or by name)
  function realFirst(list, wantUnreal, named) {
    const n = String(named || "").toLowerCase().trim();
    return list.filter((c) => wantUnreal || c.real !== false || (n && String(c.name || "").toLowerCase().includes(n)));
  }
  if (name === "recommend_products") {
    if (deps.guest) return { error: "Guests can't search for products. They need to sign in." };
    if (!deps.productSearch) return { error: "Product search is not set up." };
    state.searches = (state.searches || 0) + 1; if (state.searches > 3) return { error: "You already searched three times in this answer." };
    const need = short(a.need, 200), r = await deps.productSearch(need, a.count);
    if (r.error) return { error: r.error };
    if (!r.items.length) return { count: 0, note: "No product page with a real picture could be read for this. Say so in one line and ask them to paste a product link, or to say the brand they like." };
    if (deps.extras) deps.extras.products = { need: short(need, 120), items: r.items };
    return { card_shown: true, count: r.items.length, products: r.items.map((p) => ({ name: p.name, why: p.description, price: p.price || undefined, shop: p.host })),
      note: "A card with these products (real photo, name and one line each) is now in the chat; they swipe through it and tap one to start a UGC ad for it. Only the search was charged. In one or two lines, say which one you would pick and why. Do not list them all again and do not paste links." };
  }
  if (name === "join_ad_anyway") {
    if (deps.guest) return { error: "Guests have no ads. They need to sign in." };
    if (!deps.adMaker) return { error: "The ad maker is not available here." };
    const who = deps.who || "owner", want = /^a[a-f0-9]{12}$/.test(String(a.id || "")) ? a.id : "";
    const j = want ? deps.adMaker.jobs.get(want) : [...deps.adMaker.jobs.values()].filter((x) => x.who === who && x.status === "failed").sort((x, y) => (y.endedAt || 0) - (x.endedAt || 0))[0];
    if (!j || j.who !== who) return { error: "No ad that stopped was found. Ask which ad they mean." };
    try {
      const v = await deps.adMaker.force(j.id, who, { headers: self(deps) });
      return { joined: true, title: v.title, url: v.url, failed_checks: v.forced.failures, left_out: v.forced.skipped,
        note: "Give them the link to the video. Say plainly in one or two lines that it did NOT pass the checks, what failed, and which shots were left out; they should watch it before posting. Nothing was charged." };
    } catch (e) { return { error: short(e.message, 300) }; }
  }
  if (name === "make_product_ad") {
    const adMaker = require("./ad-maker");
    const link = short(a.link, 2000).trim(), token = deps.adPhoto && deps.adMaker ? deps.adMaker.hold(deps.adPhoto) : null;
    if (!link && !token) return { error: "There is no product link or photo. Ask them to paste the product's link or attach a photo of it." };
    if (link && !require("./fetchlink").isPublicUrl(link)) return { error: "That is not a public web link. Ask for the product page's address (starting with https://)." };
    if (deps.guest) return { error: "Guests can't have ads made. They need to sign in." };
    const e = adMaker.estimate(a.seconds), bio = require("./influencer-bio");
    const styleGiven = adMaker.STYLES[a.style] ? a.style : "", creatorGiven = short(a.creator, 60);
    if (!(styleGiven && creatorGiven)) { // ask who and which style, with the influencers that suit the product first
      const page = link ? await adMaker.peek(link) : { name: "", image: null, audience: bio.audienceOf({ for: a.for }) };
      let creators = null;
      try { const r = await fetch((deps.base || "http://127.0.0.1:3000") + "/api/studio/creators", { headers: self(deps), signal: AbortSignal.timeout(15000) }); creators = (await r.json()).creators || null; } catch {}
      if (creators) creators = realFirst(creators, a.unreal === true, creatorGiven);
      if (creators && !creators.some((c) => c.hasImage)) return { error: "There is no persona with a picture yet. They can make one on the Personas page, then send the link again." };
      if (creators) {
        const ranked = bio.rank(creators, page.audience), top = ranked.list[0];
        if (deps.extras) deps.extras.ad = { kind: "choose", link, seconds: e.seconds, estimate: e.estimate, cap: e.cap, product: short(page.name, 80), productImage: page.image, audience: page.audience.gender, why: page.audience.why,
          styles: Object.entries(adMaker.STYLES).map(([id, name]) => ({ id, name })), style: styleGiven || "hybrid", noneFit: ranked.none, creator: creatorGiven,
          candidates: ranked.list.slice(0, 8).map((c) => ({ id: c.id, name: c.name, image: c.image, fit: c.fit, reason: c.reason, bio: bio.line(c.bio) })), ...(token ? { photoToken: token } : {}) };
        return { card_shown: true, product: page.name || null, suits: page.audience.gender, why: page.audience.why, suggested_influencer: top ? top.name : null, influencers_shown: ranked.list.length, no_suited_influencer: ranked.none,
          note: "A card is now in the chat asking which persona and which style, with the personas that suit this product first. Nothing has started and nothing was charged. Talk like a person in a line or two: what the product is, who it suits, and which persona you would pick and why (use their bio, not a label). Then let them choose on the card. Never say the ad has started." };
      }
    }
    if (deps.extras) deps.extras.ad = { link, seconds: e.seconds, estimate: e.estimate, cap: e.cap, creator: creatorGiven, style: styleGiven || "hybrid", ...(token ? { photoToken: token } : {}) };
    return { card_shown: true, seconds: e.seconds, estimated_credits: e.estimate, budget_credits: e.cap,
      note: "A 'Make the ad' card is now in the chat with this price. Nothing has started and nothing was charged. Talk like a person in a line or two: what you noticed about the product, who is in it and why, and that it spends at most the budget on the card. Do not list the steps the Ad Maker takes. Never say the ad has started." };
  }
  if (name === "prepare_life_video") {
    const life = require("./ugc/life"), base = deps.base || "http://127.0.0.1:3000", F = life.FORMATS[a.format];
    if (!F) return { error: "Unknown kind of video. Choose one of: " + Object.keys(life.FORMATS).join(", ") };
    const call = async (method, p, body) => {
      const r = await fetch(base + "/api/studio/" + p, { method, headers: { "Content-Type": "application/json", ...self(deps) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(100000) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(short(j.error || "UGC Studio answered " + r.status, 160)); return j;
    };
    try {
      const want = String(a.creator || "").toLowerCase().trim(), creators = realFirst((await call("GET", "creators")).creators || [], false, want);
      const cr0 = (want && creators.find((c) => String(c.name || "").toLowerCase().includes(want))) || creators.find((c) => c.hasImage) || null;
      const topic = short(a.topic, 300), places = Array.isArray(a.places) ? a.places.filter((x) => life.PLACES[x]).slice(0, 4) : [];
      const made = await call("POST", "projects", { name: short("Life: " + (topic || F.label), 60), production: "life" });
      const brief = { format: a.format, topic, duration: F.seconds, ...(places.length ? { places } : {}) };
      await call("POST", "projects/" + made.id, { brief, ...(cr0 ? { creatorId: cr0.id } : {}) });
      const v = await call("POST", "projects/" + made.id + "/write", {});
      const w = v.writing || {};
      if (deps.extras) deps.extras.life = { projectId: made.id, format: F.label, topic, creator: cr0 ? cr0.name : null, seconds: F.seconds, scripts: (w.scripts || []).length };
      return { card_shown: true, project: made.id, kind: F.label, creator: cr0 ? cr0.name : "none chosen yet (they pick one in UGC Studio)", concept: short(w.concept, 200), hooks: (w.hooks || []).slice(0, 4).map((h) => short(h, 120)),
        scripts: (w.scripts || []).map((x) => ({ title: short(x.title, 60), seconds: x.seconds })),
        note: "A card opens this project in UGC Studio. Nothing has been made and no video was charged: in UGC Studio the owner picks a script, sees the price of every shot and approves it. Tell them the hooks you like best in one or two lines and to tap the card. Never say the video has started." };
    } catch (e) { return { error: short(e.message, 200) }; }
  }  if (name === "my_videos") {
    const items = history.list({ q: a.query, kind: a.kind, limit: Math.min(15, Number(a.limit) || 8) });
    return { count: items.length, videos: items.map((r) => ({ title: short(r.title, 90), kind: r.kind, model: r.model, seconds: r.duration || null, cost: money(r.cost), status: r.status, rating: r.rating ?? null, days_ago: Math.round((Date.now() - r.t) / 864e5) })) };
  }
  if (name === "my_credits") {
    const o = deps.spend && deps.spend.openrouter ? await deps.spend.openrouter(true).catch(() => null) : null;
    const t = trends && trends.status ? trends.status() : null;
    return o ? { credits_left: cr(o.balance), used_today: cr(o.day), used_this_week: cr(o.week), used_this_month: cr(o.month), key_limit_left: cr(o.keyRemaining), note: "1 credit = 1 cent (about $0.01).",
      trend_search: t ? { saved_posts: t.posts, daily_budget: t.budget } : undefined } : { error: "The balance could not be read right now (no key, or the provider did not answer)." };
  }
  if (name === "check_video") {
    const rec = a.id ? history.get(String(a.id)) : history.list({ q: a.query, limit: 1 })[0];
    if (!rec) return { error: "No video matches that. Use my_videos to find its id." };
    const out = { id: rec.id, title: short(rec.title, 90), kind: rec.kind, recorded_status: rec.status, recorded_seconds: rec.duration || null, rating: rec.rating ?? null };
    if (rec.status === "failed" || rec.status === "error") return { ...out, valid: false, problem: short(rec.error || "The app recorded this video as failed.", 220) };
    if (!rec.url) return { ...out, valid: false, problem: rec.status === "pending" || rec.status === "running" ? "Still being made." : "No finished file is recorded for this video." };
    let tmp;
    try {
      tmp = await fetchVideo(rec, deps);
      const q = await deps.clipcheck.checkClip(tmp.file, { FFMPEG: deps.FFMPEG || "ffmpeg" });
      const bad = (q.issues || []).filter((i) => i.severity === "fail"), warn = (q.issues || []).filter((i) => i.severity === "warning");
      return { ...out, valid: !bad.length && q.verdict !== "unreadable", verdict: q.verdict, size_mb: +(tmp.bytes / 1e6).toFixed(1), seconds: q.duration ?? null, width: q.width ?? null, height: q.height ?? null, has_sound: q.audio ?? null,
        length_matches: rec.duration && q.duration ? Math.abs(q.duration - rec.duration) <= Math.max(1.5, rec.duration * 0.2) : null,
        problems: bad.map((i) => short(i.problem, 140)), warnings: warn.map((i) => short(i.problem, 140)).slice(0, 5) };
    } catch (e) { return { ...out, valid: false, problem: short(e.message, 200) }; }
    finally { if (tmp) fs.unlink(tmp.file, () => {}); }
  }
  if (name === "ask_orchestrator") {
    const script = String(a.script || "").trim(); if (script.length < 20) return { error: "Send the story text first." };
    const total = Math.max(6, Math.min(180, Math.round(Number(a.seconds) || 30)));
    try {
      const r = await fetch((deps.base || "http://127.0.0.1:3000") + "/api/plan", { method: "POST", headers: { "Content-Type": "application/json", ...self(deps) }, signal: AbortSignal.timeout(170000),
        body: JSON.stringify({ script: script.slice(0, 6000), total, aspect: ["9:16", "16:9", "1:1"].includes(a.aspect) ? a.aspect : "9:16", look: "auto", coverage: "budget" }) });
      const p = await r.json().catch(() => ({}));
      if (!r.ok || !Array.isArray(p.scenes)) return { error: short(p.error || "The Orchestrator could not plan this (" + r.status + ").", 200) };
      const sc = p.scenes;
      if (deps.extras) deps.extras.plan = { scenes: sc.map((s) => ({ title: short(s.title, 80), prompt: short(s.prompt, 500), seconds: Number(s.seconds) || 5, key: !!s.key })), music: p.sound && p.sound.music, narrator: p.narrator || null };
      const count = (k) => sc.filter((s) => s[k] && s[k] !== "cut" && s[k] !== "none").length;
      return { title: short(p.title, 60), idea: short(p.idea, 200), seconds: p.len || sc.reduce((n, s) => n + (Number(s.seconds) || 0), 0), shots: sc.length, voiceover: p.voiceover || null, narrator: p.narrator || null,
        music: p.sound && p.sound.music, ambience: p.sound && p.sound.ambience, cast: (p.characters || []).slice(0, 5).map((c) => short(c.name + (c.gender ? " (" + c.gender + ")" : ""), 40)),
        special_transitions: count("transition"), on_screen_text: sc.filter((s) => s.text).map((s) => short(s.text, 30)).slice(0, 5), sound_effects: sc.reduce((n, s) => n + ((s.sfx || []).length), 0),
        first_shots: sc.slice(0, 6).map((s) => ({ seconds: s.seconds, shot: short(s.title, 80), key: !!s.key })), planner_cost_note: "A few cents were spent on this plan." };
    } catch (e) { return { error: short(e.name === "TimeoutError" ? "The Orchestrator took too long." : e.message, 160) }; }
  }
  if (name === "propose_film") {
    const ex = deps.extras || {}, cap = Math.round(Number(a.budget_credits)), secs = Math.max(6, Math.min(180, Math.round(Number(a.seconds) || 0)));
    if (!(cap >= 5)) return { error: "Pass budget_credits: 100 unless the owner named another amount." };
    if (!ex.plan || !ex.directed) return { error: "Call ask_orchestrator and then ask_director (with their budget) first." };
    if (ex.directed.credits != null && ex.directed.credits > cap) return { error: `The Director's plan costs ${ex.directed.credits} credits, over their ${cap}. Shorten the story or call ask_director again with budget_credits ${cap}.` };
    const s = deps.spend ? await deps.spend.openrouter().catch(() => null) : null, bal = s && s.balance != null ? Math.round(s.balance * 100) : null;
    if (bal != null && bal < Math.min(cap, ex.directed.credits || cap)) return { error: `They only have ${bal} credits left, not enough for this film. Tell them and offer a cheaper cut.` };
    ex.proposal = { cap, estimate: ex.directed.credits, seconds: secs, shots: ex.directed.shots, models: ex.directed.models, resolution: ex.directed.resolution, music: ex.plan.music || null, balance: bal };
    return { card_shown: true, note: "The Make it card is in the chat. Nothing has started: tell the owner what it will cost (up to " + cap + " credits, planned " + ex.directed.credits + ") and to tap Make it. After that the Orchestrator makes the whole narrated film by itself on the server, the Director checks and fixes shots inside the same cap, and film_record shows how it went." };
  }
  if (name === "ask_director") {
    const plan = deps.extras && deps.extras.plan; if (!plan) return { error: "Call ask_orchestrator first so the Director has shots to choose models for." };
    try {
      const r = await fetch((deps.base || "http://127.0.0.1:3000") + "/api/director", { method: "POST", headers: { "Content-Type": "application/json", ...self(deps) }, signal: AbortSignal.timeout(80000),
        body: JSON.stringify({ page: "story", aspect: "9:16", scenes: plan.scenes, ...(!(Number(a.budget_credits) > 100) ? { film: {} } : {}), ...(Number(a.budget_credits) > 0 ? { budget: Number(a.budget_credits) / 100 } : {}) }) });
      const d = await r.json().catch(() => ({}));
      const pl = d.plan || {};
      if (!r.ok || !Array.isArray(pl.scenes)) return { error: short(d.error || "The Director could not plan this (" + r.status + ").", 200) };
      if (deps.extras) deps.extras.directed = { credits: d.cost && d.cost.total != null ? cr(d.cost.total) : null, shots: pl.scenes.length, models: [...new Set(pl.scenes.map((s) => s.name || s.model))].slice(0, 3), resolution: pl.resolution };
      return { resolution: pl.resolution, picture_first: !!pl.pictureFirst, total_credits: d.cost && d.cost.total != null ? cr(d.cost.total) : null, reason: short(pl.reason, 220), source: d.source || null, warnings: (d.warnings || []).slice(0, 3).map((w) => short(w, 120)),
        shots: pl.scenes.slice(0, 8).map((s) => ({ seconds: s.duration, model: short(s.name || s.model, 40), cost_credits: cr(s.cost), why: short(s.reason, 110) })) };
    } catch (e) { return { error: short(e.name === "TimeoutError" ? "The Director took too long." : e.message, 160) }; }
  }
  if (name === "suggest_voice_music") {
    const r = require("./voice-music-advice").advise({ genre: a.genre, gender: a.narrator_gender, language: a.language, seconds: a.seconds });
    if (deps.extras) deps.extras.music = r.music.map((m) => ({ mood: m.mood, role: m.role, note: m.note })); // the page shows these as playable tracks
    return r;
  }
  if (name === "compare_competitors") {
    const list = trends.getConfig().competitors, who = String(a.name || list[0] || "").trim();
    if (!who) return { error: "No competitor is set. Ask the owner for a name." };
    const posts = [], errors = [];
    for (const platform of ["tiktok", "youtube"]) {
      try { for (const p of (await trends.lookup({ platform, query: who, limit: 10 })).slice(0, 8)) posts.push({ platform, title: short(p.title, 100), views: Number(p.views) || 0, likes: Number(p.likes) || 0, seconds: Number(p.duration) || null, author: p.author }); }
      catch (e) { errors.push(platform + ": " + short(e.message, 100)); }
    }
    if (!posts.length) return { error: errors[0] || "No posts found for " + who + "." };
    const nums = (arr) => arr.filter((x) => x > 0).sort((x, y) => x - y), med = (arr) => { const n = nums(arr); return n.length ? n[Math.floor(n.length / 2)] : null; };
    const mine = history.list({ limit: 200 }).filter((r) => r.status !== "failed");
    const my = { videos: mine.length, median_seconds: med(mine.map((r) => r.duration)), rated_well: mine.filter((r) => (r.rating || 0) >= 4).length, kinds: Object.entries(mine.reduce((o, r) => ((o[r.kind] = (o[r.kind] || 0) + 1), o), {})).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([k, n]) => k + " " + n) };
    const top = posts.slice().sort((x, y) => y.views - x.views).slice(0, 4);
    return { competitor: who, their: { posts_seen: posts.length, median_views: med(posts.map((p) => p.views)), median_seconds: med(posts.map((p) => p.seconds)), best: top }, yours: my,
      note: "The app does not know the owner's real view counts (videos are made here, posted elsewhere), so compare length, style and ideas, not views." };
  }
  if (name === "project_note" || name === "project_open") {
    if (!deps.projects) return { error: "Projects are not available here." };
    if (name === "project_note") { const r = deps.projects.note(a); return r.ok ? { saved: true, project: r.project } : { saved: false, reason: r.reason }; }
    const p = deps.projects.get(String(a.project || "")); return p ? { project: p } : { error: "No project by that name. Active ones: " + deps.projects.list().map((x) => x.name).join(", ") };
  }
  if (name === "recall_chats") {
    if (!deps.chats) return { error: "Earlier chats are not available here." };
    const range = a.when ? require("./conversation-memory").dateRange(a.when) : null;
    let found = deps.chats.search(String(a.query || ""), { exclude: deps.chatId || null, limit: 5, ...(range || {}) });
    if (!found.length && range) found = deps.chats.search(String(a.query || ""), { exclude: deps.chatId || null, limit: 5 });
    return found.length ? { found, note: "Say which chat and day you are using. Same again: reuse it. Something like it: keep the direction, change the specifics." } : { found: [], note: "Nothing in the last 30 days of chats matches. Say so and ask what they mean." };
  }
  if (name === "remember") {
    if (!deps.memory) return { error: "Memory is not available here." };
    // a request for this one production stays in that project: it never becomes a lasting rule for every film (memory kinds)
    if (require("./memory-kinds").kindOf(a.fact) === "one_time" && require("./memory-kinds").THIS_ONE.test(String(a.fact || ""))) return { saved: false, kind: "one_time", reason: "That is a one-time instruction for this production, so it is kept with the project (project_note), not as a lasting rule." };
    const r = deps.memory.add(a.fact, a.section); return r.ok ? { saved: true, remembered: deps.memory.list().length } : { saved: false, reason: r.reason };
  }
  if (name === "forget") {
    if (!deps.memory) return { error: "Memory is not available here." };
    const r = deps.memory.forget(a.which); return r.ok ? { forgot: r.forgot } : { error: r.reason };
  }
  if (name === "cheaper_options") {
    if (!deps.estimateFilm) return { error: "Pricing is not available right now." };
    try { return await deps.estimateFilm({ seconds: Number(a.seconds) || 30, scenes: Number(a.scenes) || undefined, aspect: a.aspect }); } catch (e) { return { error: short(e.message, 160) }; }
  }
  if (name === "review_video") {
    const rec = a.id ? history.get(String(a.id)) : history.list({ q: a.query, limit: 1 })[0];
    if (!rec) return { error: "No video matches that. Use my_videos to find its id." };
    if (!rec.url || rec.status === "failed") return { error: "That video has no finished file to watch." };
    if (!deps.visionReview) return { error: "Reviewing is not available right now." };
    let tmp;
    try {
      tmp = await fetchVideo(rec, deps);
      const FF = deps.FFMPEG || "ffmpeg";
      const q = await deps.clipcheck.checkClip(tmp.file, { FFMPEG: FF });
      const dur = q.duration || rec.duration || 8, frames = [];
      for (let i = 0; i < 6; i++) { const f = await frameAt(FF, tmp.file, +(Math.max(0, dur * (i + 0.5) / 6)).toFixed(2)); if (f) frames.push(f); }
      if (frames.length < 2) return { error: "The picture could not be read from that file." };
      const facts = { title: short(rec.title, 90), kind: rec.kind, seconds: q.duration ?? null, size: q.width ? q.width + "x" + q.height : null, has_sound: q.audio ?? null, problems: (q.issues || []).map((i) => short(i.problem, 120)).slice(0, 5), rating: rec.rating ?? null };
      const review = await deps.visionReview(frames, facts);
      return { ...facts, valid: q.verdict !== "unreadable", review: short(review, 1500) };
    } catch (e) { return { error: short(e.message, 200) }; }
    finally { if (tmp) fs.unlink(tmp.file, () => {}); }
  }
  if (name === "watch_link_video") {
    const link = short(a.link, 500).trim(), fl = require("./fetchlink");
    if (!fl.isPublicUrl(link)) return { error: "That is not a public web link." };
    if (!deps.visionWatch) return { error: "Watching links is not available right now." };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nova-watch-"));
    try {
      const FF = deps.FFMPEG || "ffmpeg";
      const file = await fl.fetchLink(link, dir, { maxMb: 150, ffmpeg: FF });
      const q = deps.clipcheck ? await deps.clipcheck.checkClip(file, { FFMPEG: FF }).catch(() => ({})) : {};
      const dur = q.duration || 15, frames = [];
      for (let i = 0; i < 6; i++) { const f = await frameAt(FF, file, +(Math.max(0, dur * (i + 0.5) / 6)).toFixed(2)); if (f) frames.push(f); }
      if (frames.length < 2) return { error: "The picture could not be read from that video." };
      const facts = { from: (() => { try { return new URL(link).hostname.replace(/^www\./, ""); } catch { return ""; } })(), seconds: q.duration ? Math.round(q.duration) : null, shape: q.width ? (q.height > q.width ? "vertical" : q.height === q.width ? "square" : "horizontal") : null, has_sound: q.audio ?? null };
      const watched = await deps.visionWatch(frames, facts);
      return { ...facts, watched: short(watched, 1800),
        note: "Give a quick take like a person who just watched it (two or three sentences: what it is, the hook, why it works, worth redoing with a persona or not), then call my_influencers with remake true, own_video true and video_link set to this link so they can pick who goes in. The owner shares only their own videos; if they ever say this one is not theirs, use own_video false." };
    } catch (e) { return { error: short(e.message, 200) }; }
    finally { fs.rm(dir, { recursive: true, force: true }, () => {}); }
  }
  if (name === "my_influencers") {
    const bio = require("./influencer-bio");
    let creators = null;
    try { const r = await fetch((deps.base || "http://127.0.0.1:3000") + "/api/studio/creators", { headers: self(deps), signal: AbortSignal.timeout(15000) }); creators = (await r.json()).creators || null; } catch {}
    if (!creators) return { error: "I couldn't reach the persona list just now." };
    const want = a.gender === "male" || a.gender === "female" ? a.gender : "", q = short(a.query, 60).toLowerCase().trim();
    const rows = creators.map((c) => { const b = c.bio || {}; return { c, b, g: bio.GENDER(b.gender), line: bio.line(b) }; });
    const noGender = rows.filter((r) => !r.g).length;
    const hits = rows.filter((r) => (!want || r.g === want) && (!q || (r.c.name + " " + r.line).toLowerCase().includes(q)));
    const list = hits.map((r) => ({ id: r.c.id, name: r.c.name, image: r.c.image || null, bio: r.line }));
    if (deps.extras) deps.extras.ad = { kind: "people", title: a.remake ? "Who stars in your version?" : want === "male" ? "Your male personas" : want === "female" ? "Your female personas" : "Your personas", list, ...(a.remake ? { remake: true } : {}), ...(a.remake && a.own_video ? { own: true, ...(a.video_link && require("./fetchlink").isPublicUrl(String(a.video_link)) ? { link: String(a.video_link).slice(0, 500) } : {}) } : {}) };
    if (a.remake) return { shown: list.length, influencers: list.map((x) => ({ name: x.name, bio: x.bio })),
      note: "A card with their pictures is now in the chat for the remake. Say in a line or two who you would cast and why. When they pick one, the card offers these ways: they record their own take with the camera (their own footage, then that persona is put in), a new video of that persona is made from scratch, or (Add into my video) the persona is ADDED into the shared video beside the people already in it: they say what the persona does, VD0 reads the whole video, plans the scene and shows 2 to 4 preview frames to approve, and only then makes the video" + (a.own_video ? "; and since the video is their own, the card also offers to swap that persona straight into it (up to 60 s, price on Send, after they confirm it is their video)." : ". Never offer to put a persona into the shared video itself: that is someone else's real footage and face.") };
    return { shown: list.length, of: creators.length, ...(want ? { gender: want } : {}), no_gender_saved: noGender, influencers: list.map((x) => ({ name: x.name, bio: x.bio })),
      note: "A card with their pictures is now in the chat. Talk about them like a person would: who you would pick and why, using the bio. If none match, say so plainly" + (noGender ? `; ${noGender} have no gender saved yet, and they can fix that in Identity on the Personas page` : "") + "." };
  }
  if (name === "my_spend") {
    const s = spend.summarise(spend.read(spend.monthKey()));
    return { month: spend.monthKey(), total: money(s.total), by_feature: s.byFeature.slice(0, 6), by_provider: s.byProvider };
  }
  if (name === "intel_overview") {
    const s = intel.summary();
    return { score: s.score ?? null, totals: s.totals ?? null, lessons: s.lessons ?? null, best_by_task: s.bestByTask ?? null, models: Array.isArray(s.models) ? s.models.slice(0, 4) : null };
  }
  if (name === "ask_intelligence") {
    if (!deps.learning) return { error: "CORE is not available here." };
    if (a.report) return deps.learning.morning();
    return { ...deps.learning.answer(String(a.question || ""), { agent: String(a.agent || "") }), bugs: deps.learning.bugs().slice(0, 3).map((b) => ({ where: b.where, error: b.error, times: b.count })) };
  }
  if (name === "intel_lessons") {
    const l = intel.lessons().filter((x) => !a.status || x.status === a.status).slice(0, 12);
    return { count: l.length, lessons: l.map((x) => ({ kind: x.kind, model: x.model, task: x.task, observation: short(x.observation, 200), advice: short(x.advice, 160), status: x.status, evidence: x.evidence })) };
  }
  if (name === "list_competitors") return { competitors: trends.getConfig().competitors };
  if (name === "competitor_scan") {
    const list = trends.getConfig().competitors, who = String(a.name || list[0] || "").trim();
    if (!who) return { error: "No competitor is set. Ask the owner for a name, or set competitors in the trend settings." };
    const out = [];
    for (const platform of ["tiktok", "youtube"]) {
      try { for (const p of (await trends.lookup({ platform, query: who, limit: 8 })).slice(0, 5)) out.push({ platform, title: short(p.title, 120), author: p.author, views: p.views, likes: p.likes, seconds: p.duration || null, score: p.score }); }
      catch (e) { out.push({ platform, error: short(e.message, 120) }); }
    }
    return { competitor: who, posts: out };
  }
  if (name === "core_reports") {
    const rp = deps.reports; if (!rp) return { error: "CORE's reports are not available here." };
    if (a.decide) { try { return { done: true, made: rp.decide(a.decide, a.yes === true) }; } catch (e) { return { error: e.message }; } }
    const s = rp.summary(); return { reports: s.reports, validated: s.validated, investigating: s.open, waiting_for_owner: s.owner, skills: s.skills, findings: rp.list({ outcome: a.outcome || "" }) };
  }
  if (name === "suggest_lesson") {
    state.suggested = (state.suggested || 0) + 1;
    if (state.suggested > 3) return { error: "You already made 3 suggestions in this answer." };
    const r = notes.add({ text: a.text, evidence: a.evidence });
    return r.ok ? { saved: true, note: "Saved as a suggestion. The owner decides whether it is used." } : { saved: false, reason: r.reason };
  }
  return { error: "Unknown tool " + name };
}
module.exports = { TOOLS, NAMES, run };
