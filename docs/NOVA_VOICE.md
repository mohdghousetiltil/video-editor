# Nova Voice

Status: releases 1 and 2 built 27 December 2026. Wake word not built.

One Nova. Voice is another way into the same chat: same conversation, memory, tools and permissions. No new page and no settings.

## How it works
- The chat page has a microphone button (public/nova-voice.js). Tap it to talk; tap again, say "goodbye Nova" or "stop listening", or leave the page to stop.
- The page finds the start and end of speech itself (noise-tracking level check, 0.8 s of quiet ends a turn, 60 s at most). Nothing is uploaded until you speak.
- What you said goes to POST /api/core/voice/hear: ElevenLabs Scribe v2 through OpenRouter, from a 16 kHz mono WAV.
- The text is sent through the normal chat send() with voice: true, so Nova answers in one to three spoken sentences (a script is still written in full).
- The reply is spoken by POST /api/core/voice/say: Eleven Flash v2.5 through OpenRouter, voice "matilda". It goes sentence by sentence: the first is asked for at once and the next while one plays. At most about 600 characters are read, then "The rest is on screen."
- Talking over Nova stops it at once: playback stops, the queue is cleared and a turn number drops any late sentence.
- A spoken "post", "delete" or "spend" only ever shows the usual card; the tap is still the confirmation.

## Cost (OpenRouter, passed through)
- Listening: about US$0.40 an hour of speech, about 0.7 cents a minute.
- Speaking: US$0.04 per 1,000 characters, so a three-sentence answer (about 250 characters) is about 1 cent.
- Both are logged as spend, and both stop once a spending limit has less than 2 cents of room left.

## Not built
- The "Hey Nova" wake word: Porcupine needs a Picovoice account and AccessKey.
- Streaming transcription: OpenRouter's Scribe is request-based. A turn costs about one round trip after you stop talking.
- Voice tables in Postgres: spend is logged, and transcripts live in the chat as usual.
