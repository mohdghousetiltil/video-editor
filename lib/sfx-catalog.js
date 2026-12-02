// The popular, general sound effects VD0 uses (the kind every YouTube / TikTok editor reaches for), not game sounds.
// name -> [what to search on Freesound, longest it may be (s), what it is (shown to the Orchestrator), where it sits]
// where: 0 = starts on its moment, 1 = ends on its moment (a build-up into a cut). Files live in assets/sfx/pop/<name>.ogg,
// fetched once by scripts/fetch-sfx.js from Freesound (Creative Commons 0 only: free for commercial use, no credit).
const CATALOG = {
  // movement and transitions
  whoosh: ["whoosh", 1.5, "a whoosh on a move or transition"], swoosh: ["swoosh", 1.2, "a quick swoosh"],
  "whoosh-fast": ["fast whoosh", 0.8, "a very fast whoosh, a whip pan"], swipe: ["swipe", 0.8, "a light swipe, text or a card sliding in"],
  "whoosh-deep": ["deep whoosh", 2, "a heavy deep whoosh, something huge passes"], "zoom-in": ["zoom whoosh", 1.5, "a zoom-in rush"],
  rewind: ["rewind", 2, "a rewind, time going back"], "tape-stop": ["tape stop", 1.5, "a tape stop, everything halts"],
  "record-scratch": ["record scratch", 1.2, "a record scratch, a sudden stop or 'wait, what?'"],
  // hits and booms
  boom: ["cinematic boom", 3, "a cinematic boom on a reveal"], "bass-drop": ["bass drop", 3, "a bass drop"],
  "sub-drop": ["sub drop", 3, "a deep sub drop"], braam: ["braam", 4, "a huge cinematic braam"], impact: ["cinematic hit", 3, "a hard cinematic hit"],
  "hit-soft": ["soft hit", 1.5, "a soft punchy hit"], punch: ["punch", 1, "a punch"], slap: ["face slap", 1, "a slap"],
  thud: ["thud", 1.5, "a heavy thud, something falls"], "body-fall": ["body fall", 2, "a body falling"],
  explosion: ["explosion", 4, "an explosion"], "glass-shatter": ["glass shatter", 2.5, "glass shattering"],
  "door-slam": ["door slam", 2, "a door slammed"], "metal-clang": ["metal clang", 2, "a metal clang"],
  // tension and reveals
  riser: ["riser", 4, "a build-up that ends on the cut", 1], "tension-riser": ["tension riser", 5, "a tense build-up into a reveal", 1],
  "reverse-cymbal": ["reverse cymbal", 3, "a reverse cymbal into the cut", 1], "drum-roll": ["drum roll", 4, "a drum roll before a reveal", 1],
  "suspense-sting": ["suspense sting", 3, "a short suspense sting"], "horror-sting": ["horror sting", 3, "a horror stinger, a scare"],
  "dramatic-sting": ["dramatic sting", 3, "a dramatic 'dun dun dun'"], heartbeat: ["heartbeat", 4, "a tense heartbeat"],
  "clock-tick": ["clock ticking", 4, "a clock ticking, time running out"], "timer-tick": ["timer tick", 3, "a countdown timer"],
  // social media and UI
  pop: ["pop", 0.6, "a pop, something appears"], "bubble-pop": ["bubble pop", 0.6, "a bubble pop"], ding: ["ding", 2, "a ding, an idea or the right answer"],
  "bell-ding": ["bell chime", 2.5, "a bright bell"], notification: ["notification", 1.5, "a phone notification"],
  "message-sent": ["message sent", 1.2, "a message sent swoosh"], "phone-buzz": ["phone vibrate", 2, "a phone vibrating"],
  "phone-ring": ["phone ringing", 4, "a phone ringing"], "camera-shutter": ["camera shutter", 1, "a camera taking a photo"],
  click: ["click", 0.5, "a click"], "mouse-click": ["mouse click", 0.5, "a mouse click"], typing: ["keyboard typing", 4, "someone typing on a keyboard"],
  "cash-register": ["cash register", 2, "a cash register, money, a sale"], coins: ["coins", 2, "coins dropping"],
  "success-chime": ["success chime", 2.5, "a success chime, it worked"], "error-buzz": ["error buzzer", 1.5, "a wrong-answer buzzer"],
  glitch: ["glitch", 1.5, "a digital glitch"], static: ["tv static", 2, "TV static"], beep: ["beep", 0.8, "a beep"],
  "countdown-beep": ["countdown beep", 4, "countdown beeps"], alarm: ["alarm clock", 4, "an alarm clock ringing"],
  "magic-sparkle": ["magic sparkle", 2.5, "a magic sparkle, something transforms"], "fairy-chime": ["chime shimmer", 3, "a soft shimmering chime"],
  // people
  "crowd-gasp": ["crowd gasp", 2.5, "a crowd gasping"], "crowd-cheer": ["crowd cheer", 4, "a crowd cheering"], applause: ["applause", 4, "applause"],
  "evil-laugh": ["evil laugh", 3, "a sinister laugh, a villain"], "crowd-laugh": ["crowd laughing", 4, "a crowd laughing"], "awkward-laugh": ["awkward laughter", 3, "awkward laughter, an embarrassing moment"],
  "crowd-aww": ["crowd aww", 3, "a crowd going 'aww'"], gasp: ["woman gasp", 1.5, "a single gasp"], scream: ["scream", 2.5, "a scream"],
  sigh: ["sigh", 2, "a sigh"], breathing: ["heavy breathing", 4, "heavy nervous breathing"], clap: ["single clap", 1, "one clap"],
  kiss: ["kiss", 1, "a kiss"], gulp: ["gulp", 1, "a nervous gulp"],
  // everyday actions
  footsteps: ["footsteps", 4, "footsteps"], "footsteps-heels": ["high heels footsteps", 4, "high heels walking"], running: ["running footsteps", 4, "someone running"],
  "door-knock": ["door knock", 2.5, "knocking on a door"], "door-open": ["door open", 2.5, "a door opening"], "door-creak": ["door creak", 3, "a creaking door"],
  keys: ["keys jingle", 2, "keys jingling"], zipper: ["zipper", 1.5, "a zipper"], "paper-rustle": ["paper rustle", 2, "paper rustling"],
  "page-turn": ["page turn", 1.2, "a page turning"], writing: ["pencil writing", 3, "writing with a pen"], "water-pour": ["water pour", 3, "pouring a drink"],
  "can-open": ["soda can open", 1.5, "a can opening"], crunch: ["crunch eating", 2, "a crunchy bite"], "car-start": ["car engine start", 4, "a car starting"],
  "car-horn": ["car horn", 2, "a car horn"], "car-pass": ["car pass by", 4, "a car driving past"], "tires-screech": ["tires screech", 3, "tyres screeching"],
  siren: ["police siren", 4, "a siren"], "helicopter": ["helicopter", 4, "a helicopter"],
  // nature and places
  thunder: ["thunder", 5, "thunder"], "rain-burst": ["heavy rain", 5, "a burst of rain"], wind: ["wind gust", 4, "a gust of wind"], birds: ["birds chirping", 5, "birds"],
  crickets: ["crickets", 5, "crickets, an awkward silence"], waves: ["ocean waves", 5, "ocean waves"], fire: ["fire crackling", 5, "fire crackling"],
  "dog-bark": ["dog bark", 2, "a dog barking"], "cat-meow": ["cat meow", 2, "a cat meowing"], rooster: ["rooster", 3, "a rooster, morning"],
  "church-bell": ["church bell", 4, "a church bell"], "city-traffic": ["city traffic", 5, "city traffic"],
  // comedy
  boing: ["boing", 1.5, "a cartoon boing"], "sad-trombone": ["sad trombone", 3, "a sad trombone, a fail"], rimshot: ["rimshot", 2, "a rimshot after a joke"],
  "slide-whistle": ["slide whistle", 2, "a slide whistle, something falls"], "cartoon-pop": ["bloop", 1, "a cartoon bloop"],
};

module.exports = { CATALOG };
