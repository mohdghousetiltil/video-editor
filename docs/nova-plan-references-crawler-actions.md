# Three plans: reference links, the poster and ad crawler, and real-world actions in generation

2 January 2027. These are plans only: nothing here is built yet. (The label small-print fix is built and tested separately.)

Your rule for all three: **nothing is kept.** A video or picture is held only while it is analysed and deleted straight after. What stays is the written breakdown and the source URL.

---

## Plan A: reference videos by link (main) or upload, trends, and shot-by-shot analysis

### What you asked for

You ask Nova something like *"how are ads for this product made in the real world?"* She:

1. Finds real example ads.
2. Analyses every shot of each one.
3. Gives you the URL of each example she used.
4. Builds the same kind of shot plan for your product, without copying any of them.

Links are the main way in; uploads still work.

### How each link is analysed, without keeping anything

| Source | Route | What it can analyse | Terms |
|---|---|---|---|
| **YouTube** | Google's own video understanding: the public YouTube URL goes straight to Gemini, and **nothing is downloaded by us**. Gemini reads the video at 1 frame a second, with its audio. | Every shot, the cuts (to about 1 second), camera moves, framing, on-screen text, what is said, pacing, hook and call to action | Authorised by Google. Public videos only (not private or unlisted). The feature is in preview and free today; Google says pricing may change |
| **TikTok / Instagram** | **You** save the video with the platform's own save button and share it to VD0 from your phone. It is analysed and deleted at once. | The same as YouTube, plus exact cut times from our free ffmpeg pass | Within their terms: the platform's own save feature, used by you |
| TikTok / Instagram by link only | Their official embed gives the title, creator, caption and thumbnail. It does not give the video itself. | The caption, hook text and creator only; no shots | Within their terms |
| Your own connected account | The official API | Everything | Within their terms |
| Any other file | Upload | Everything | Yours to give |

**What I won't build:** a server that downloads TikTok or Instagram videos from a link by itself, or anything that gets around YouTube's download protection. Their terms forbid automated downloading, even when the file is deleted straight away, and the risk falls on your accounts and the app. The routes above cover what you asked for. TikTok and Instagram just need the one extra tap of sharing the saved video.

**Deletion is enforced in code:**
- The temporary file lives in one work folder and is removed in a `finally` step, whether the analysis passes or fails.
- A sweep on every start clears anything left over, for example after a crash.
- The stored breakdown holds no frames, no audio and no transcript longer than a few quoted words.

### Finding examples and trends

- **YouTube:** the official YouTube Data API search (by product, category and "ad"/"commercial"/"review"), sorted by views. Its free daily quota is about 100 searches.
- **TikTok / Instagram:** the trend pipeline you already have (`lib/trends`, the social provider already paid for) returns popular posts with their URLs. Nova lists them with the URL and asks you to share the ones to study in full.
- **Ads specifically:** the Meta Ad Library API, which is official, gives real ads with their snapshot links. For ordinary commercial ads it only covers ads shown in the EU and UK, so coverage is partial.

### What Nova keeps and uses

- One **shot breakdown** per example: the source URL, platform, length, and for each shot the start and end time, size, angle, move, action, product moment, on-screen text, and sound or voice.
- Plus the hook, structure, pace, call to action and what makes it work.
- This feeds the Production DNA and the fusion step already built: mix 3 or more references into an original shot plan. The originality check stops copied shot sequences, lines or a real creator's face or voice.
- In chat, Nova shows a short table (example, URL, why it works), then the shot plan for your product with the reason for each shot.

### What is built on

`lib/reference/ingest.js`, `analyse.js`, `dna.js` and `fusion.js` (Phases 5 and 6). The `analyse_references` tool becomes link-first, and collections get wired to chat. **No new pages.**

### Cost

- **To build:** nothing. About 2 days.
- **To run:**
  - A YouTube analysis is free while Google's preview lasts; after that, about 1 to 2 credits for a 30-second ad.
  - A shared TikTok or Instagram video costs about 1 to 3 credits (vision plus the paid transcript step already priced).
  - Search is free within quota.
- A typical "how are these ads made" question covering 5 examples: **about 5 to 15 credits**, priced before it runs.

---

## Plan B: a crawler that studies famous posters and ads

### What "training" means here

It doesn't retrain an AI model; that would cost thousands and isn't needed. It builds **Nova's technique library**: written, checked lessons such as *"a single product on a flat colour field with one line of copy, the headline at the top third"*. Each lesson comes with its evidence and the source URLs. The writer and the Director read these when they plan. Lessons start as *experimental* and become *validated* only once they help real ads pass QC and your approvals, which is the memory rule already in the blueprint.

### Where it crawls (open sources first)

1. **Open-licence collections:** Wikimedia Commons (poster and advertisement categories), the Library of Congress Prints and Photographs (posters), and museum open-access APIs such as the Met and the Rijksmuseum.
2. **Curated award sites and ad archives:** only where their robots.txt and terms allow automated reading. Otherwise they're left out, or used as links for you to open.
3. **Video ads:** through Plan A's routes, never scraped.

**Rules in code:**
- robots.txt is read and obeyed.
- One request every few seconds per site, under a named user agent.
- Each picture is held in memory for the vision call and then dropped.
- What is kept: the lesson, a short description, the source URL and licence.

### What it learns from each piece

Layout and grid, type hierarchy, colour palette, where the product sits, copy length and tone, the single idea, use of negative space, the era and style. Over many pieces it learns the patterns that repeat, for each product category.

### Testing Nova on it

Every lesson gets a small **quiz**: given a new brief, does Nova's plan use the right technique, checked against held-back examples? The quiz score decides whether a lesson is promoted, and it runs free on text.

### Cost

- **To build:** nothing. About 1.5 days.
- **To run:** each poster analysis is one small vision call, about 0.3 to 0.5 credits.
- A first library of **200 posters is about 60 to 100 credits**, run in batches with a hard cap you set, and only with your yes.
- Adding to it later costs the same per poster.

---

## Plan C: real-world actions made right in generation

You want generation itself to get physical actions right, with the check as the backstop.

### 1. An action library (direction written into every shot)

One entry per action the ads use, grouped by product kind:

- pump a cleanser or soap
- squeeze a tube
- dropper serum
- spray
- apply foundation, lipstick or mascara
- lather and rinse the face
- eat, bite, sip, pour
- open a box or jar
- run, walk, lift
- put on a garment
- use a phone or laptop
- pet food into a bowl
- …

Each entry holds:

- **The physical truth:** where the product comes out and how.
  - *Pump:* the nozzle points down, the foam or gel lands on the palm or fingertips under the nozzle, and the pump head goes down and springs back.
  - *Foam:* it builds when wet hands rub together, and is white and soft, never liquid water.
  - *Running:* arms swing opposite to the legs, the foot lands under the body, there is a natural stride and the hair and clothes move.
  - *Eating:* the bite marks stay, the food gets smaller, the mouth closes to chew, and nothing passes through the face.
- **The beats in order,** so a 4-second shot shows a complete action (reach, press, receive, use).
- **Hands:** which hand holds the product, the grip, and the fingers visible and correct (five, no merging).
- **What must never happen:** liquid flowing upward, foam from the wrong place, the product passing through skin, the product changing size mid-shot, extra fingers.
- **How to film it:** the framing and speed that read best (a close-up of the hands for a pump, 50% slow motion for a pour).

The shot specification (Phase 2) gains an **action line** taken from the library. Every video prompt is written from it, with the physical truth and the beats in plain words. Nothing is left for the model to guess.

### 2. Start and end frames that already show the action

For hard actions the start picture shows the moment *before* (the hand under the pump, the fork at the lips) and, on models that take one, the end picture shows the moment *after* (the foam in the palm, the bite taken). The model only has to fill in the motion between two correct frames. This is the biggest single gain for liquids and hands.

### 3. The model picker chooses models by action

The video model router gets new needs: **hands, liquids and pours, eating, fast motion and running, application to skin.**

- Each shot's action sets its needs.
- The router prefers models whose measured results on that need are strong, using per-need scores from QC results (Phase 3 model independence).
- Before the measurements exist, it uses the starting tiers, marked unverified.
- A model weak at what a shot needs is skipped **before paying**.

### 4. The vision check is the backstop

The clip check gets the same action entry: *"this shot should show foam coming from the pump onto the palm; fail if the foam comes from anywhere else, flows upward, or the hand has the wrong number of fingers."* A failed action is classed **"motion"** in the recovery rules, so the fix order is:

1. a shorter shot or a trim, which is free;
2. then a remake with the action's "never" list added;
3. then a model stronger at that need.

### Cost

- **To build:** nothing. About 2 to 3 days. The action library starts with about 40 actions covering the product kinds the Ad Maker already knows.
- **To run:** the same as today per shot. The prompts are longer but text is cheap. Start and end frames use pictures the ads already make. The stronger checks add about 1 cent per shot.

---

## Suggested order

1. **Plan C**, because it makes every ad better and adds no new running cost.
2. **Plan A**, so Nova can study real ads by link with URLs.
3. **Plan B**, whose first library run is about 60 to 100 credits, with your yes.
4. Then the real ad test (about 100 credits, with your yes). It shows the budget fix, the new writer, the label fix and the action library on real footage at once.
