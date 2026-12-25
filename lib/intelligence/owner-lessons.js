// Lessons the owner taught from real tests, added to Intelligence when the server starts (agent-learning.js teach()).
// Each one is added once; the owner can retire it on the Intelligence page like any other lesson.
// The code fix for each is in place too: these lines also reach the agents' briefs, so a model that is not covered by the fix still hears it.
module.exports = [
  // the Cetaphil Daily Facial Cleanser 10 s ad, filmed shot by shot with the owner's approval (25 Dec 2026)
  { seen: "2026-12-25", agent: "ugc-shots", task: null, when: "a shot of 3 to 4 seconds",
    do: "Show ONE unhurried action (about 3 s each). Split a routine over several shots, or keep the step that proves it works.",
    mistake: "Shot 3 was asked to massage foam onto the face, rinse and pat dry in 3 s: the model rushed it and showed no foam or water.", why: "Owner: it is rushed." },
  { seen: "2026-12-25", agent: "ugc-shots", task: "talking_head", when: "the voice-over line describes the problem",
    do: "The face shows the problem for the whole clip: bothered, a small frown, never a smile, not even at the end.",
    mistake: "Shot 1 'Face feels tight after washing' ended with a smile, which undercut the problem.", why: "The video model was never told the line." },
  { seen: "2026-12-25", agent: "ugc-shots", task: "closeup", when: "a product shot's line names something done to it (pumps, pours, foams)",
    do: "Show that moment (a hand pressing the pump, the gel coming out), not only a slow turn of the product.",
    mistake: "Shot 2 said 'pumps clear gel' while the video only turned the bottle.", why: "Picture and words disagreed." },
  { seen: "2026-12-25", agent: "ugc-shots", task: "closeup", when: "a start picture is not 9:16 (a 3:4 product picture)",
    do: "Make it 9:16 before filming: extend a plain studio background in its own colour, blur-fill anything else.", type: "precheck",
    mistake: "Shot 2 came back from Veo with black bars above and below: its 3:4 start picture was padded with black.", why: "Black bars look broken in a phone ad." },
  { seen: "2026-12-25", agent: "ugc-shots", task: "ad pictures", when: "a beauty product is shown being used",
    do: "Its texture is clearly seen: a cleanser's foam white and thick in the hands and on the skin with real water, a cream's swirl on the fingertips.",
    mistake: "The face-wash shot showed hands on a dry face: no foam, no water, so the cleanser was never seen working.", why: "The texture is what sells a beauty product." },
  { seen: "2026-12-25", agent: "writer", task: "ugc script", when: "the notes list how to show the product in several steps",
    do: "Each line's visual is ONE step; when there are more steps than lines, keep the step that proves it works and leave out the rest.",
    mistake: "The four showcase steps of a face wash were packed into one 3 s visual.", why: "One step per shot is what a 3 s clip can hold." },
  { seen: "2026-12-25", agent: "video", task: "body profile", when: "making an influencer's poses",
    do: "Take the hair only from the photo (same parting, length, forehead); never from the written description.",
    mistake: "Alina's description wrongly said 'a full fringe', so her front, right, half and full poses all got a fringe her photo does not have.", why: "The picture model trusts the words over the photo." },
];
