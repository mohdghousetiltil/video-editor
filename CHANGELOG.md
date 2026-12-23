# VD0 releases

The version lives in `public/app.js` (`VERSION`). Each release raises the last number by one and gets a line here.
v1.0 is kept for the first public release.

## Unreleased
- Money is in Australian dollars: 1 credit = A$0.01 (one Australian cent). Costs stay recorded in US dollars exactly as providers bill them, and lib/money.js turns them into credits and A$ at a USD to AUD rate read twice a day from a free public source (kept on disk, last known rate if offline, FX_RATE pins it). Pages, Settings caps, Core's tools and its instructions all show credits or A$; the plans read A$9, A$29 and A$79.
- Hybrid UGC, the automatic format for product ads: one natural voice tells a small story (hook, reveal, hands-on demonstration, everyday use, details, call to action) while the picture cuts every 2 to 3 seconds to the shot that shows each phrase: the creator, hands using a real feature, the product alone, everyday use. The reveal and details use the real product photo, named on screen; filmed shots are silent, so a 30 second ad costs about $1.20 on Veo 3.1 Lite.
- Product ads tell a story: hook, the need, the product named on screen from its real photo, one or two facts each shown as a product card with a label beside the creator, why it matters, a clear call to action and an end card with the name and where to get it. Camera directions are never spoken (a real ad said "I am holding it facing the camera now"). Every other filmed shot is pushed in so cuts read as camera changes, joins keep a short breath instead of half a second of silence, captions are larger.
- Ads from a product link: fixed "No video model could price these shots" (a cheaper 480p plan on a model with no 480p came back unpriced and was kept). The video study has a time limit and can never block an ad; slow writing is waited for instead of failing. Each ad stage shows completed, warning, failed or skipped. Product memory: a product made before is recognised by its link or name, its facts, photo and ad research are reused, and every ad (its hook, what went wrong) is kept on the product for the next writer. Core learns how the owner usually works (length, frame, look, model, budget per kind of video, with how sure it is) from what they made, uses it as a default only, and says when it knows a pasted product.
- Model router: one place picks the cheapest model good enough for each shot (capabilities, confirmed price, task quality kept apart from price). Effects now use it and finish at 720p (all 23 effects about 900 credits, down from about 3,964). Story films are recorded beside the Director in shadow mode. Model Intelligence on the Intelligence page. With no budget the Story director no longer puts every scene on Veo 3.1.

- The Intelligence page is simple now. At the top: the score and experience, four big numbers (mistakes this week against last week, fixed, lessons learnt, bugs to fix), then the agents, a knowledge map (VD0 in the middle, each agent with a ring for how often its work came out right, its lessons around it, the fix that worked, lines between lessons on the same topic, and a list of the latest lessons), and a radar of each agent this week against last week. The map builds once when the page opens and then stays still. Every older table and control is under Full analytics. New: GET /api/intel/learning.
- Intelligence now learns from every agent (lib/intelligence/agent-learning.js). Every attempt and failure is recorded: Core's tools, your corrections in chat, the writer (and when you rewrite its script), video models, the Director's checks, the clip check, effects and server errors. A failure is kept with the fix that worked. Each night one small AI call per agent turns repeated failures (two or more, grouped by meaning with embeddings) into lessons. Before acting, Core, the writer, video requests and effects get the lessons closest to their task, and Core can ask Intelligence directly. Every lesson is measured: kept if it cuts mistakes, retired if it changes nothing, rolled back if it makes things worse, each change a version you can undo. Server errors seen twice become bug reports. A morning card in Core shows yesterday's mistakes, new lessons, what got better and the bugs
- UGC Studio researches before it writes: it finds 5 to 10 real TikTok and YouTube videos that already sell the product's kind (their words too, when YouTube has them), keeps their structure and never their lines, and the writer builds on that. The web is asked when no trend source is set up. Kept on the product for 14 days (lib/ugc/research.js)
- A check on every ad clip: a vision model compares frames with the creator's and the product's pictures (hands, face, label, action, motion) and with what was heard against the script, then makes the smallest fix: a bad last second is cut for free, otherwise one remake with one added sentence, checked again and reported if still wrong (lib/ugc/clip-look.js)
- Faster: an ad's shots are filmed three at a time. Effects make two cheap low-resolution drafts at the same time when that costs at most half a final, and only the winner is made at full quality
- Core: effects. Say "make my shoe explode" or "zoom out to space" and Core picks one of 23 named recipes (lib/effects.js) and shows a Make it card with the price. Each recipe is a commercial shot brief (timed beats, set, lens, light, what to avoid) on the best model for it, at 1080p where priced. The finished clip is checked for the camera move, freezing and, by a vision model, for a matching, real-looking product or person, and remade once if it fails. People effects use only your own influencers. Ads open on a fitting effect
- Core ad card: Download and Studio buttons on one line with icons; shorter notes
- Core: paste a product link from any shop (or send a product photo) and Core offers a Make the ad card with the price. The Ad Maker reads the page (or finds the product on the web when the page is blocked), researches what already sells that kind of product, builds the product sheet from the real photo, picks a creator, writes three voice-note scripts and keeps the best, films each shot, checks the spoken words (one remake at most) and joins the ad, all inside one budget (lib/ad-maker.js, /api/ad/run)
- Core camera: closing the camera pauses it instead of switching it off, so reopening within 3 minutes does not ask for permission again; on iPhone a one-time tip says where to set the camera to Allow (public/core-camera.js).
- Influencers: the pose sheet now matches a real character sheet: full body front, side and back, the face from the front and turned slightly left and right, and half body. The face poses are no longer full side profiles, which changed the face shape (lib/identity-prompt.js).
- UGC: video prompts follow the phone-video template (what the picture is for, one continuous phone shot, the exact words with nothing added, hold at the end, phone-mic sound); scripts sound like a voice note with five hook angles; a new Realistic influencer starts from a phone-video frame (lib/ugc/director.js, server.js).
- Core camera: the camera AI loads in the background when the app starts, so it is ready when the camera opens (public/core-camera.js).
- Core camera: on-device camera AI (MediaPipe, runs on the phone, no server cost). Open palm starts and stops recording, a face mesh shows framing, auto-framing and trimming, and takes go straight to R2 (public/camera-ai.js, public/core-camera.js).
- Story: the Director can check every finished shot (Off, Check, Check and fix). Check says which shots to remake and why; Check and fix remakes them itself, at most twice each, inside a credit limit you set, and keeps the best take. Every film has one shared record (shots, takes, scores, money) that Core's agents can read (lib/shot-director.js, lib/film-record.js, lib/bgrun.js).
- Core chooses the kind of explanation video itself: a Map film when countries are involved, an Explainer with charts when the story has a lot of data, and an Archive film for every other story. The card says which and why, and shows the price.
- The Orchestrator makes a whole film by itself from Core's Make it card: script, shots, pictures, models, remakes, join and a last check, all inside one credit budget (lib/film-producer.js). Scheduled films use the same maker, so the Director checks them too. A shot that fails twice is staged more simply and can go to another model.
- Stickman: simulated resisting load, figure placed from it, new actions and expressions, story camera shots, parallax, safe-margin chapter titles, motion QC (free), per-beat camera/story from the Director. See docs/stickman-quality-diagnosis.md.

## 0.0.014631 (2026-12-10)
- Stickman is now one Studio with Quick Create and Full Story Studio on the same project: an idea (with the dice), a script or a ready-made animation in, a film out; edit every scene's words, timing, camera and transitions, and switch modes without losing work. Stickman scenes are drawn by code, so a film is free; only an optional narrator or generated pictures cost money, and only after you accept the price. Unchanged scenes and already-bought pictures are never made or paid for twice. Story pictures and Ink Motion open in the Studio from their own pages.
- New engine (lib/studio): one manifest for procedural stickman, generated illustration, chart and diagram, explanation card and hybrid scenes; the three Ink Motion templates as native scenes for 16:9, 9:16 and 1:1; one assembly with sound effects, captions and a film check.
- Prices are now shown in credits, $1 = 100 credits; typed caps and budgets are in credits and saved in dollars.
- Interface: Stickman mode picker and settings tidied, the look cards switch pages without a reload, new mode pictures, a small bounce on the look row, the idea label reads just Idea, and the Story panel has the normal border.
- Map film (map picker, zoom, character portraits), UGC Studio Quick Create and Full Campaign on one model, and the Zelva-style cinematic phases from other sessions are in the same tree.

## 0.0.014630 (2026-12-09)
- Interface: the look picker on the 2.5D page shows two cards and slides one at a time; the phone tab bar shows icons only; Play / Pause moved out of the More menu to the bottom right; a new script types itself out and sits above the Write button; the dice rolls while it thinks; the Story page gets the same idea box, dice and Write the script, with a two-column settings grid.
- New look on the 2.5D page, Illustrated: a narrated film made of still illustrations (stickman, comic, hand-drawn, cinematic or
  infographic) for stories of up to four minutes. No video model: one text plan, only the pictures the story needs, ElevenLabs
  narration and slow camera moves put together with FFmpeg. The script sets the scene order and timing; the model only writes
  what each picture shows. A character sheet keeps the hero the same. The cost is shown before anything is bought, a failed
  picture keeps the others, and Finish the film buys only what is missing. A scene timeline can be downloaded.
- Optional animation: Draw pictures first, then tick the scenes that should move. The planner suggests scenes where something
  physically happens; each ticked scene becomes a short video clip started from its own picture, with your existing video
  models (cheapest first, price per scene shown before buying). Scenes you leave unticked stay stills with a camera move,
  and a clip that fails keeps its still. Pictures and narration are never bought twice.
- Explanation cards: a big number, key points, steps, a comparison, a definition or a title card slides over the picture while
  the narrator says it, drawn free by FFmpeg (no model call, no Chrome). The planner suggests at most one in four scenes; a card
  is kept only if every figure on it is in that scene’s narration, so a card can never add a fact. On or Off in the settings.
- Story mode (Illustrated look setting): the script is written as a story with a hook, a twist and a callback ending, scenes are
  cut every 2.3 s instead of 3, scene 1 shows the hook and scene 2 is always a new picture, the narration is levelled to -14 LUFS,
  and a free Story check beside the finished film reports scene length, time on one picture, hook length, numbers, callback ending
  and call to action. Rules adapted from a measured study of short story videos.
- New page, Ink Motion (/ink): 22-second 1080 x 1920 stickman films drawn entirely in code, free to make. A skeleton with two-bone
  limbs acts out one of three scenes (a comfort zone on melting ice, two mindsets against one wall, a ladder with a slip) with
  counters, particles, glow lighting and sound effects made on the server. An optional text request (about 0.01 cr) chooses the
  scene and its words for a topic; you can edit every word before rendering. Needs no image or video model.
- UGC Studio now has two modes on one project model: Quick Create (one clip from your own prompt: start picture, four concepts, movement plan, model, length, sound; you approve the price when you press Generate) and Full Campaign (the existing six stages). A Quick project can be made a Full Campaign without losing its product, creator, picture, clip or costs. Quick clips use the same generation, reuse-by-fingerprint, assembly, QC, export and History as campaigns. Projects now carry a schema version; older projects open as Full Campaigns. UGC Review and UGC Studio are now one page, UGC Studio (/ugc-studio): numbered Product, Influencer, Prompt and Settings sections like the old Review page, no stage tabs, and a small project menu. /ugc redirects there (the old page is kept as ugc-classic.html). A campaign's six stages appear only after you choose Add more shots, or when you open an older campaign. Each campaign shot with a clip has a Download this clip link.

## 0.0.014629 (2026-12-09)
- New page, UGC Studio: creator, product, creative director, production, post-production, then review and export.
  Creator reference packs, product facts with a claim check, three scripts, a shot plan you approve before anything is
  generated, captions, grading, quality checks, variations and export (docs/ugc-studio.md).
- It writes with OpenRouter, with Gemini as the fallback, like the rest of the app. No connected provider can lip-sync
  to a separate voice, and real paid generation from this page has not been tried yet.

## 0.0.014628 (2026-12-09)
- 2.5D has a second look, Map documentary: the same idea and sourced script become a 9:16 film on an engraved paper
  map, with cut-outs, an ElevenLabs narrator and a soft theme made in code. No video model is used.
- Spending: the monthly cap (30 by default) now resets on the 9th and the weekly video limit (10) on Wednesday at
  12:00 am. Typing 0verride in the Monthly cap box allows up to 2 cr past the caps for 10 minutes. It replaces the
  hidden five-tap reset.
- Poses: a tidier new-look card with Save to looks. Saved looks are kept on the influencer, shown on the Influencers
  page, and can be reused for another pose pack without paying for the picture again.
- Clipper is one flow: add videos (links or files) once, then choose Best moment (a Short from one video) or Keep
  everything (join and restyle). Pictures stay their own source.
- Clipper -> Link -> Restyle & compile (new, beside Make a Short): up to 8 links or files, reorder / remove, Keep my order or
  Intelligent edit with a timeline to check first, the original sound kept as recorded, one background track that sits near 18% of
  it, rises in gaps and ducks under sound, technical checks, saved to History. The picture is changed either by free local Filters
  (named for what they do) or by paid AI restyling, which is switched off: no model has passed
  yet (docs/restyle-qualification.md, scripts/bench-restyle.js); an AI style is never replaced by a filter.
  Two new generated music moods: ambient and retro.
- Design drift: storyboard pictures that show the print are now drawn after the first picture that shows it (discovery or
  test), and are given that picture plus the design spec as a reference to copy, instead of being drawn from words alone.
- Final story and motion refinement: a flash-forward is only allowed when marked (`fb`) with a motivated way back (checks
  `preview` and `return`); the accident carries 3-6 physical steps (`cs`) that its shot must show in order with the contact
  point and the result (`steps`, `contact`); discovery, decision, test (`experiment`) and production are separate beats; one
  design spec (`ds`: shape, colour, orientation, size, position, details) is repeated in every shot that shows the print
  (`design`, plus a note in each shot's state); the payoff needs 6 s and a long accident up to 10 s (capacity and a `short`
  check, and the budget split now keeps those floors when the budget affords them).
- Story check adds claims: accident causes the print, discovery follows it, experiment precedes production, final product
  keeps the design (needs the AI review or your "Same design" / "Different"), and the presentation occurs with >= 5 s on screen.
  All stay "not known" until verified; no new paid calls, nothing regenerated or rewritten.
- Story events are now a causal chain: every beat lists what it depends on (`dp`), the visual evidence the camera must show
  (`vi`), whether it is optional (`op`), whether it may share a shot (`cm`) and a shot can tell extra beats (`bs`).
  Free checks flag an event shown before its cause, a result shown before the event that makes it, a gap in an object's
  change, two beats squeezed into one shot, and a last shot that is not the payoff.
- The length asked is checked against the story: if the essential events cannot fit (4 s each), the plan says which would be
  lost and suggests a longer film, with a "Plan it again at N s" button. Nothing is removed silently; prices are shown as before.
- The Story check no longer counts a beat tag as proof. Each event keeps planned / assigned / made / seen-on-screen. "Seen"
  comes only from the optional AI story review (same single call, now also asked to confirm each event from the footage) or
  from you (Seen / Not shown buttons, free). Otherwise it says "not checked". New questions: order, essential events, object changes.
  The AI answers are shown with the seconds and the reviewer's own words, labelled a model's reading, and a listed difference
  from the plan counts as "partly". A cheap vision model can still say yes to a film a person would fault; you can always overrule it.
- Story planning: the planner now writes the story's beats first (hook, situation, goal, incident, escalation, turn,
  consequence, payoff, resolution; each with its event, motivation, action, prop, what the audience learns, the feeling
  and the objects that change from one state to another), then one shot per beat. Nothing is invented that the script
  does not establish, and the ending has to resolve the premise.
- New free story checks before any video is paid for (`lib/narrative.js`, no AI call): missing incident, unclear
  motivation, no consequence, repeated beats, a beat no shot shows, an unexplained scene change, a close-up that shows
  nothing, a cut whose start does not match the last end, vague or static motion, a title promise never shown. It only
  reports; it never rewrites the plan.
- Shots remember the story (`lib/story-state.js`): each shot's prompt now says where the last one ended, what each
  tracked object looks like now (before and after), what already happened and what the next shot must set up.
  Shots that carry the incident, discovery, turn or payoff are never cut by the budget.
- Motion: every shot prompt must give a start pose, the main action with its path, the reaction and an end pose.
  Vague phrases like "reacts" or "moves around" are flagged.
- Sound: one sound effect at most per scene, never the same twice in a row; video clips are asked for no music
  or effects, those are added at the final merge.
- New Story check under the finished film (`lib/story-review.js`): eight yes/partly/no/unknown answers measured from the
  render (motion in the beginning, middle and end of each shot) and the plan. Free, kept apart from the technical score,
  the AI review and your ratings. It never remakes anything by itself.

## 0.0.014627

- Text and vision calls go to Google Gemini first when `GEMINI_API_KEY` is set, with OpenRouter as the fallback.
- Intelligence page: two captions removed.
- Clipper results are a short summary with warnings; everything else is under Details.
- Clipper timeline: compact cards that open on tap, drag to reorder, a Smart order button, and a two-handle trim bar instead of number boxes.
- Clipper, Keep everything: new **Colour grading** section (free, on this server): 20 editable presets, manual controls, gentle shot matching, .cube LUTs, your own presets, before/after preview with real scopes, per-shot or whole-film, and an Original quality export. New **No effect** look. HDR clips are refused for grading.
- All motion presets (Natural presence, Fashion movement, Full-body action, Custom and the rest), eight camera moves, and a Photo style (Natural, Professional creator, Editorial) on Influencers, UGC and Poses.
- Movement controls beyond Influencers: UGC can plan and edit the movement, Poses has Movement and Camera, and the talking influencer clips in Clipper Pictures use calm talking movement.

## 0.0.014626

- Clipper looks, version 2: all ten filters reworked (palette Pixelate, halftone Print, highlight-only bloom, VHS jitter and date stamp, and more), each with its own settings, presets and a free 3-second before/after preview. The video keeps its own frame rate. Glitch can follow the beat.
- UGC prompts fit the product's size (a car or lamp is never held or unboxed) and the creator speaks on camera.
- Influencers: Identity panel with extra photos, one analysis of what the pictures show (cached), and approve or reject per generated view.
- Animate: plan the movement and edit it, choose the start picture, and pick from every model that can do the clip.
- Motion behaviours on UGC and Animate: Creator talk, Natural walking, Product interaction, Lifestyle motion, with intensity and camera.

## 0.0.014625
- New: full background run. Tick "Keep going if I leave" on the Story page and the server makes the whole film (every
  scene, then the stitch), so you can lock your phone or close the page; reopen the story and it shows where the run is.
  Your spending cap and the Stop button still apply, and a restart never pays for a scene twice.
- New: "Notify me when it is ready" sends a phone notification when a background run finishes or fails (needs your
  permission from that tap; on iPhone, add VD0 to the Home Screen first, iOS 16.4 or later).

## 0.0.014624
- 2.5D page: the plain script box is gone; the idea is an editable box and the dice asks the text model for fresh ideas
  (five per small request, never repeating the ones shown). Quality moved under the other settings.
- 2.5D Explainer: diagram parts appear on their spoken word with the current part highlighted, labels are cut at a word and
  larger, frozen shots get a slow free drift, the report flags still and repeated shots, and the plan asks for varied
  shots and a discovery-showing ending.
- New: 2.5D Story Explainer, its own page under the Story tab (the sparkles beside the title): a sourced script, a
  shot plan with its own reference pictures, and cuts, captions and sound made in the edit. It sounds like a quiet
  documentary: narration first, one soft music bed, a sound effect only for a physical event seen on screen. Captions
  are short, with one highlighted word and slide in. It can explain on top of the picture: rings, arrows, labels,
  magnified windows, lines, titles, counting numbers and steps, timed to the narration, with a Visual direction
  setting (Cinematic, Educational, Balanced). Anything that points is drawn only where you place it, and costs no new
  video. Animated diagrams (gears turning together, orbits, timelines) explain an idea in a panel, and captions sit on
  one soft shade. Characters walk in along the floor instead of dropping in; sizes step gradually, and places are not
  shown from the same side twice. Not yet proven with new generations: a first real test film showed picture
  faults that the new picture rules aim at.
- AI judge: requests made together can't pass the monthly cap; a request that was sent and never priced is held as
  possibly charged; a saved answer belongs to its clip, model and rubric.
- A saved file recovered after damage no longer brings back deleted entries, and a file you removed stays removed.
- Auto length says so when a script's words need more than 180 s.
- A second PostgreSQL (`DATABASE_URL_MIRROR`, e.g. Railway beside your local `DATABASE_URL`) gets a copy of the
  Intelligence records; either one being down never stops the other, and it catches up later. The render queue stays
  on `DATABASE_URL` only.
- The Director and Analyse's budget count the price of sound for shots that keep their own, so the budget matches the
  total you confirm.
- Changing tab is a short cross-fade: the page you leave stays until the next one is ready, so no more dark flash.
- Auto length is whatever the story needs (23 s, 43 s, 52 s...), no longer snapped to 15/30/45/60.
- Shots are timed one by one (4 to 12 s) by what happens in them; trimming keeps long shots long.
- Narration is decided per story: none for acted stories, first-person lines for POV, a narrator only where it fits.
- Music follows the story's mood; a film is left without only when the script asks for that.
- Choosing a budget in Analyse asks the Director to fit the story into the seconds it pays for.

## 0.0.014623
- More menu: the background circle sits 3 mm lower; the buttons stay where they were.
- Intelligence V2: every finding shows its sample size and how far it can be trusted; nothing is ranked on fewer than
  5 judged shots, and free technical checks are never mixed with your ratings.
- Dashboard: best models by kind of shot and by look, motion lines and failed actions, remakes, costs, prompt versions
  with comparison, and stills / Clipper / face swaps counted apart. Clipper renders, pictures and face-swap settings
  are now recorded.
- Hindi and Hinglish actions are understood for motion and continuity; your words are left as written. Continuity
  questions name the shots and the words behind them, and changes you meant are left alone.
- Saved records survive damaged files, failed writes and database outages. No new paid AI calls; nothing is remade.
- Intelligence: an optional AI judge (off by default) can look at unjudged shots from a button, after showing the cost.

## 0.0.014622
- Intelligence: Recent shots and Shots that worked say why in words: the provider's error for a failed generation,
  your rating and note, what the free or film check found, or that the shot was made again.

## 0.0.014621
- Story: "Keep each shot's own sound" is the new default for who speaks the lines. The finished film uses each clip's
  own voices and effects, evened in loudness; the cast voice only fills in a clip that came silent, and a warning
  names it. New shots are asked for with sound wherever the model has the choice (some models charge more for it).
- Intelligence: a film rated 1 or 2 stars no longer marks every shot in it as failed.
- Intelligence: an optional AI judge (off by default) for shots that are "Not judged". Its button shows the estimated
  cost and asks first, then the vision model from Settings gives each shot a verdict with reasons. Each clip is paid
  for once, the monthly cap applies, and nothing is ever remade.

## 0.0.014620
- VD0 now learns from its own productions (new Intelligence page): every generated shot is remembered, you can rate
  shots and films, lessons need your approval and can be rolled back, and the Director uses measured model results.
  No AI calls, nothing regenerated automatically.
- Story action shots get a timed motion plan and keep state within a scene; a scene breakdown with story checks sits
  above the shots.
- Fixed: a failed video render could crash the server, and Fixed shot was not applied to tracking and push-in shots
  when they were sent.
- The Quality Control report shows as a score card; a click opens the full report in a pop-up. The Make my video
  buttons are tidier.
- Quality Control scores each finished film 0-100 from measurements, sorts findings into Critical, Warning and Note,
  tells camera movement apart from movement in the picture, finds short stops, leaves quiet shots alone, rechecks only
  a remade shot and the cuts beside it, and shows what checking cost.
- Quality Control: every clip and finished film is checked for free with ffmpeg (readable, length, size, frame rate,
  black, frozen or still, repeated frames, damage, sound), neighbouring clips are compared, and a report with Passed /
  Warning / Failed shows under the film and in History. Results are kept by the clip's content.
- Nothing is remade automatically any more: the "Redo still / frozen clips" setting is gone; a clip with a problem is
  stitched as it is and named in the report. A black clip no longer stops the stitch; only an unreadable file does.
- The AI review of the finished film is now optional and off by default (Settings, Quality control): at most one request
  per film, and reused when only the sound mix changes.
- Lip-sync (fal.ai) is removed from Story and Clipper cameos. Clips keep the mouth movements they were made with.
- Story: Fixed shot now really holds the camera (a hidden "Cinematic camera moves" box and the look's own camera words
  were overriding it), and Moving shot always moves. The Fixed / Moving cards are the only camera control.
- Story page tidied: one Make my video button at a time, the consistency boxes are under Advanced settings,
  the duplicate Neon glitch box is gone, History shows the last 2 saved stories (older ones stay saved), a clearer
  character sheet and storyboard, voice and sound fold away, and Premiere Night is removed.
- Story: Analyse moved to the top of the Script box. The repeated Director spending cap, Budget mode box, total length,
  resolution and model boxes are gone; Advanced settings keeps consistency, chaining and aspect. Quality "Budget" shows
  its own amount, and the "Custom" choice is gone.

## 0.0.014619
- Scripts fit the length asked for: a length typed in the message ("15 sec") wins over the Length box, spoken words and
  shots are sized to the seconds (about 2.3 words a second, shots of 4 s or more), and a script that comes back too long
  is rewritten once, then cut. The length carries over to Story.
- Length now offers 15 and 45 s too.
- New story ideas, each with a person, a goal, a catch and a twist; "New" asks the writer for fresh ones (about 1 cent).
- Scripts: the Genre, Length and Format card sits in even rows, also on a phone.

## 0.0.014618
- Films are planned as scenes made of shots: each shot has a camera view, where bodies start and end, how a line is
  performed (voice, face, body) and how the listener reacts. All of it is now written into the video prompt (the planner
  was also still telling it that nobody talks on screen).
- A shot with two speakers is split into one shot per speaker, so every line can be lip-synced; every shot has room for
  its words; shot lengths are trimmed to the film length asked for, with a note when they can't fit.
- Lip-sync now also works on shots that have narration plus one speaker.
- The video model's own voices can be tried: each clip is listened to, and the cast voice replaces it if the words are
  wrong (no new video). Automatic mode only trusts a model after 3 measured shots. Capabilities say where they are known
  from.
- Review: free measured checks (stops moving, repeated picture, line missing or cut off, clipping) and a watch of the
  whole film with sound.
- Budget friendly by default: "Shots: Fewer shots" asks the planner for lean coverage and, if the shots still can't
  fit the length, drops extra silent angles (never speech, opening, ending or key shots). "More camera angles" keeps all.
- A line quoted in the script can no longer disappear from the plan: a lost line is put back in order, to the speaker
  the script names, and the plan says so.
- Fixed: with "Connect scenes" on, a shot animated toward the next shot's picture even when that was a different camera
  view, which morphed one angle into the other (and could put a line on the wrong face). Different views are now cuts.
- Fixed: lip-sync could move the listener's mouth. A speaking shot is now framed on the speaker alone, and at stitch
  time every shot is checked first: if it shows more than one face (or can't be checked) it is not lip-synced, and the
  film says so.
- Invented characters are drawn with clear, even skin and no dark circles; Indian and South Asian characters are
  fair-skinned unless the script says otherwise. People from your own photos keep their own look.
- New Quality setting "Low cost talking": Grok Imagine 1.5 Lite at 480p speaks the lines itself (about $1.50 a minute,
  estimated). Each character's voice is described the same way in every shot.
- Recorded lofi music (three CC0 tracks) for the Indie, 35mm Film, Anime, Travel Film, Luxury, Comic & Ink,
  Surreal and Retro VHS looks, and recorded rain for the rain ambience.
- Spoken lines get a warm voice finish when stitching (less sharp, more even; on by default, free), and each
  character's pitch can be moved deeper or higher without changing the timing.
- The voice finish has a little room echo again, made as a real room reverb in place of the single short echo that
  sounded metallic.
- Fixed: pages could not be scrolled with a mouse wheel at narrow widths in newer Chrome. Scrollbars stay hidden.
- Easter egg, Director's Mood: hold the "Director's analysis" heading for a blunt one-line verdict on your script.
  Written in advance, so free; follows the easter-egg switch in Settings.
- Premiere Night easter egg: the first finished film opens behind curtains under a marquee, with Save poster.
- Per shot: change camera view, movement, delivery, start and end; remake one shot and switch back to earlier takes;
  earlier finished versions stay linked.

## 0.0.014617
- Fixed blank films: "cuts" were sub-frame cross-fades that froze ffmpeg (black after the first scene) and the output
  was 4:4:4 (blank on phones). Joining is now frame-exact and yuv420p; every clip and the finished film are checked,
  a bad render is redone safely or reported as failed (clips kept, free to stitch again; narration is never bought twice).
- Character dialogue: the Director writes a screenplay with a cast and each character's lines (shot / reverse shot);
  distinct voices per character, editable lines; conversations get no narration; single-speaker shots are lip-synced
  (fal.ai, optional).
- Director review of the finished film (continuity, motion, transitions, story) with "Remake scene N".
- Analyse (under the script) shows the plan, its cost and a budget slider; nothing changes until Apply.
- Change the character: refine the character sheet, compare, accept or discard, remake only chosen scenes.
- Longer scenes (5-10 s), no black opening or fade to black, no ghosting cross-fades between places, narrator voice
  only from the script's narrator.

## 0.0.014616
- Single clip has its own icon (a clapperboard with play), no longer the same as the logo.
- Text that arrives URL-encoded (%20 instead of spaces, also doubly encoded) turns back into normal text on copy and
  paste everywhere; links and ordinary "50% off" are left alone.

## 0.0.014615
- Story: changing the Look or the Length after planning is only remembered; the plan is revised once, when Generate is
  pressed (one call however many settings you try, and nothing is charged before then).
- The Clipper icon is a square frame with play.

## 0.0.014614
- Story: the Director picks the Look and (Length: Auto, the new default) the length from the script. Changing the Look
  or the length afterwards quietly revises the plan (same story and wording, only what the change needs), as long as no
  clip has been made yet.
- A saved influencer picked as main character is the story's real hero (their name and exact look in the bible and in
  every clip; the character sheet keeps their face). An influencer without a description gets one from their picture once.
- Stop button while scenes are generating: scenes not sent yet are never paid; fal.ai clips are cancelled; OpenRouter
  clips (no documented cancel) finish and are kept.
- Finished videos on Story show only real stories (test stitches removed). Shorts is renamed Clipper.

## 0.0.014613
- Real motion: every clip asks for a complete action with whole-body movement, follow-through and a moving background
  (the old rule kept backgrounds still and only characters moving). Story scene prompts and Single clip prompts follow
  an 8-part motion structure; Fixed shot = fixed camera, living scene; Moving shot = one motivated camera move.
- Clip validation (lib/clipcheck.js): every finished clip is measured (motion, stalled second half, freezes, black
  frames, fps, size, sound); Story redoes a static / frozen / black clip with a stronger motion prompt (Settings: 0-2,
  once by default), within the spending caps.
- Audio after the merge: clips are joined silent, the narration is laid on the merged timeline as one track, then
  effects, music ducked under the voice, fades and a -14 LUFS master. Never a silent film (music is added when there is
  no narration and the clips are silent).
- Silent models: Story switches narration on when a scene's model has no sound; a Single clip on a silent model gets an
  Orchestrator-written voiceover and music before it is marked done.
- "Continue without passcode" removed again (guest sign-in switched off on the server and Cloudflare).

## 0.0.014612
- Guest mode: "Continue without passcode" on the password screen. Guests get their own empty space (History, Stories,
  Influencers, their own Look / character / camera) and never see the owner's saves; Settings, the system reset and the
  spend dashboard stay the owner's. All guests together share a daily spending cap (Settings, $1 by default, 0 = no guest
  spending). The role is part of the signed sign-in, and behind Cloudflare the backend only trusts it with PROXY_KEY.

## 0.0.014611
- Single clip: the Orchestrator writes the whole prompt in the background from your idea, the chosen Look, the
  character and the camera choice (one cohesive prompt instead of long rule blocks glued on). Your subject and action
  stay exactly as written. About $0.0015 and a few seconds per clip; the finished prompt is kept in History. Falls back
  to the old prompt if it fails. Story scenes are already written by the Orchestrator and are left as they are.

## 0.0.014610
- Sound effects: 107 popular, general effects (whooshes, booms, risers, braams, pops, dings, notifications, camera
  shutter, typing, cash register, crowd gasps and cheers, applause, footsteps, doors, phones, sirens, thunder, rain,
  comedy stings...), each a hand-picked Creative Commons 0 recording from Freesound, trimmed and levelled
  (assets/sfx/pop, credits in CREDITS.json, refetch with scripts/fetch-sfx.js). They replace the game-style Kenney set;
  older plans' effect names map to the new sounds. Build-ups (riser, reverse cymbal, drum roll) end on their moment.
- The app opens on Story mode; Single clip lives at /single (in the + menu).

## 0.0.014609
- Orchestrator: one AI brain (GPT-5.6 Luna Pro by default, changeable in Settings) plans the whole Story: script, scenes,
  title and hook, music and ambience, sound effects per scene, the transition into every shot and on-screen titles and
  captions. The Director still picks the video models. About $0.004 a plan (reasoning off, cached instructions, a
  compact answer).
- The stitcher carries the edit out: cut, fade, dissolve, whip, zoom, white flash, dip to black and glitch transitions,
  animated titles and captions, a fade out at the end, effects on the cut, middle or end of a scene. Each scene card
  shows and lets you change its transition and text.
- 130 recorded sound effects (Kenney Impact Sounds, CC0) as 27 named effects (footsteps on five floors, running, door
  knocks, glass, metal, wood, plates, punches, thuds, a bell, digging) on top of the 8 synthesised ones.
- Every invented character is good-looking and true to their ethnicity and age (a real person's own photo keeps its face).
- Poses & motion: Copy motion and Face swap are one "Use a video" tool; swipe between Same scene (the default) and
  New scene. Face swaps keep the original video's sound.
- Story History: saved stories as status cards with progress, the last 4 finished videos in one row with posters,
  and More / See all into History.
- Phone tab bar: Story, Shorts, +, Poses, Influencers (Single clip is in +). "Studio access" is off the password screen.

## 0.0.014608
- The password is asked every time the app is opened (the sign-in ends when the browser or app closes, 12 hours at
  most). Earlier 30-day sign-ins no longer count, so every device sees the password screen again.
- Camera cards show just Fixed shot / Moving shot (the explanation is in the tooltip).

## 0.0.014607
- Password screen: VD0 opens with its own sign-in page in the app's look (instead of the browser's grey prompt), on the
  local server and on Cloudflare. Signed in for 30 days per device, Sign out in Settings, a pause after 8 wrong tries.
- Entry screen: a futuristic HUD intro (VD0, progress bar, "Access granted / Loading studio / Ready") plays once right
  after signing in, and never together with the hourly home-screen boot screen.
- Looks: the master Look library, 20 full style prompts in 5 groups (Cinematic, 35mm Film, Luxury, Indie, 3D Animation,
  Anime, Classic Toon, Painterly, Comic & Ink, Game Cinematic, Horror, Fantasy, Epic, Action, Documentary, Handheld Cam,
  Travel Film, Brainrot, Surreal, Retro VHS). Old saved looks map to the closest new one.
- Every clip ends with strict continuity rules (subject, objects, place, motion, no flicker or morphing).
- Camera choice under the Look: Fixed shot (one angle, only the characters move) or Moving shot (the look's own camera).

## 0.0.014606
- The app name reads VD0 everywhere: the sidebar logo said VD-0, and History, Scripts and How it works now give the
  home-screen app the same name.

## 0.0.014605
- Scripts: rom-com, comedy, kids and new-gen are the main genres (thriller, suspense and horror too), with a Genre
  box and matching ideas. The story is shown on its own, with the shot list folded underneath, instead of mixed line
  by line. The writer is told to keep stories easy to follow.

## 0.0.014604
- The original glowing app icon is back.

## 0.0.014603
- Cleaner app icon: the same corner brackets and play arrow, flat on a plain dark tile, in every size.

## 0.0.014602
- Your own prompt standard (identity preservation, adaptive reference analysis, side / back / full-body views,
  photographic realism) is built in word for word, with pronouns matched to the person and drawn or 3D characters
  kept in their style. It drives the poses, Realistic look, cameo, look change, UGC start frame, new portraits,
  clips that start from an influencer's picture, and the Enhance prompt and character writers.
- Many more voices: 32 Kokoro (US, UK, Hindi) and 21 ElevenLabs in Shorts, Story and the influencer's voice.

## 0.0.014601
- History: the card's Download button shows just its icon.

## 0.0.014600
- History cards keep just a large Download and a small ✕ to delete. Redo, Enhance and Add background music moved into the
  details view (tap the title). Titles take two lines at most. The Find filters fold away (tap Find); the header shows how many are on.
- Once a full story is made, its scene clips are no longer listed on their own: tap the story's title to play or
  download them. Choosing "Story scenes" under Kind still lists them all.

## 0.0.014599
- History: Play sits in the middle of each video's picture, and the whole thumbnail is shown, not a crop. Tapping a
  title opens its details: the large thumbnail, model, cost, date, ID, prompt (and for Shorts the description,
  hashtags and voiceover), with buttons to download the video or the thumbnail.

## 0.0.014598
- History is a two-column grid of cards (picture on top, details and buttons below), four to a screen on a phone,
  where the buttons show as icons and the model and job ID are tucked away.

## 0.0.014597
- The nav bar stays fixed in place: on the iPhone home-screen app, pulling past the top or bottom of a page no longer
  stretches the page (the rubber-band bounce) and drags the bar with it. Lists and dialogs inside a page scroll as before.

## 0.0.014596
- Face swap: the people search can no longer hang forever. Phones (iOS Safari above all) never loaded the hidden
  video, so it waited indefinitely; the video is now started muted so frames arrive. Every step has a limit
  (detector download 90 s, video 30 s, each frame 10-20 s, gender check 20 s); a frame that gets stuck is skipped,
  and if the search fails the page says why, with Try again, and the swap still works on the whole video.
- While the detector gets ready, a live "N s so far" counter shows it is still working.

## 0.0.014595
- Face swap: "Looking for people in the video" shows a progress bar and roughly how long is left, measured from
  this device's own speed. Getting the face detector ready (10-30 s the first time, a few seconds after) is its own
  step, so the estimate stays honest; a typical video then takes a few seconds.

## 0.0.014594
- Shorts cameo: face, hands and speech now match. The influencer's lips are synced to their own voice line
  (fal.ai Sync Lipsync 2.0, ~$0.05 a second), and the AI's direction is timed to the words: each expression and
  gesture is tied to the exact words it belongs to and fits their tone. Without a fal.ai key, or if syncing fails,
  the talking clip is used unsynced and the Short says so. A cameo now costs about $0.33 (picture + ~4 s clip + sync).

## 0.0.014593
- Shorts cameo is now filmed like a real short-form creator: the green-screen format (the picture large behind them,
  waist-up, eye contact, creator lighting), punchy delivery, and gestures that show the idea instead of random waving.
- The AI that writes the Short also directs every line (expression, energy, 1-2 specific gestures); the hook is played
  to stop the scroll and the last line as the payoff.

## 0.0.014592
- Influencers: once someone is animated, their card's button becomes Meet, which plays the clip. Animate again is in the
  ⋯ menu and replaces it. A new main picture clears the old clip.
- Influencers have their own voice (Edit → Voice). When one is picked as a Shorts cameo, the whole Short is spoken in it.
- Shorts maker → Pictures: the cameo now comes alive. The drawn picture becomes a short silent clip (Grok Imagine Lite,
  ~$0.03 a second) of the influencer explaining to camera with hand gestures, under their voice. If a clip can't be
  made, the still picture stays and the Short says so. The estimate and confirmation include the clips.

## 0.0.014591
- Shorts maker → Pictures: optional influencer cameo. A saved influencer is drawn into up to 3 of your pictures,
  presenting and pointing at what is being explained; each opens on the cameo, then shows your original.
- The cameo's estimated price is in the cost line and the confirmation, and each picture drawn is logged as Shorts
  spend under the picture model chosen in Settings. With no influencer picked, nothing changes.

## 0.0.014590
- Settings → "Little easter-egg glitches" now switches off every glitch effect (title tearing, sweeping beam,
  scanlines, moving grid) as well as the easter eggs, and takes effect without a reload.
- The switch starts off for everyone. Ticking it is remembered in that browser only.

## 0.0.014589
- The app is now called VD0 (for now) and shows its version in every page footer.
- Netrunner mode: a screen-break easter egg on the first tap of the + button, with 3D glass shards and
  computed spatial glass sound.
