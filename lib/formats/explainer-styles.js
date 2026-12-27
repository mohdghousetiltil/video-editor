// Art styles for the 2.5D Story Explainer. One is picked automatically for each film from its title, category and script
// (no picker, no option): the same film always gets the same style, and different topics get different looks.
// Every style keeps the format's rules: the characters are flat 2D drawings (never 3D, never real people) and the
// pictures hold no text. "flat" styles draw the world in the same flat style as the characters instead of a 3D-looking one.
// Pure data and functions, no network.

const FLAT_BLEND = "The flat 2D characters and the world are drawn in one matching style; the characters stand clearly in front with a soft contact shadow and stay flat 2D drawings: never repainted as 3D or as real people";

// character looks, shared by several styles
const C = {
  house: "VD0 house character design: flat 2D cartoon, slightly bean-shaped head, small solid eyes with expressive brows, thick even ink-navy outline, flat solid colours with one warm accent, simplified limbs, a readable silhouette; no realistic skin shading, no gradients, no textures",
  storybook: "storybook character design: flat 2D figures painted in opaque gouache, soft rounded shapes, dot eyes and gentle brows, a fine warm-brown outline, flat colours with a little brush texture inside the shapes; no realistic skin shading",
  paper: "paper cut-out character design: flat 2D figures built from layered coloured paper, visible clean cut edges, tiny shadows between paper layers, simple dot eyes, no outline; no realistic skin shading, no gradients",
  comic: "comic-book character design: flat 2D figures with bold confident black ink lines of varying weight, strong silhouettes, expressive faces, flat solid colours; no halftone dots, no realistic skin shading",
  neon: "neon-line character design: flat 2D figures in dark solid colours edged with one thin glowing neon line, simple faces with bright eyes, a readable silhouette; no realistic skin shading",
  chalk: "chalk character design: flat 2D figures drawn in thick coloured chalk lines with dusty edges, simple round faces, filled with light chalk shading strokes; no realistic skin shading",
  line: "technical line character design: flat 2D figures drawn in clean white outline with a single accent colour fill, simple geometric heads and limbs; no realistic skin shading",
  wash: "watercolour character design: flat 2D figures in loose watercolour washes kept inside a fine dark ink outline, soft colour edges, simple expressive faces; no realistic skin shading",
  retro: "mid-century cartoon character design: flat 2D figures with angular geometric heads, thin limbs, small dot eyes, a limited palette of turquoise, mustard, coral and cream, no outline or a thin one; no realistic skin shading",
  pixel: "pixel-art character design: flat 2D figures made of crisp, clearly visible square pixels, a limited palette, simple readable faces of a few pixels; no blur, no smooth shading",
  woodblock: "woodblock-print character design: flat 2D figures with carved-looking ink lines, flat areas of muted indigo, rust and cream colour, slight paper grain; no realistic skin shading",
  fresco: "ancient wall-painting character design: flat 2D figures drawn in profile, bold outline, flat ochre, terracotta, turquoise and black colours, stylised poses; no realistic skin shading",
  manuscript: "illuminated-manuscript character design: flat 2D figures with fine dark outlines, flat rich colours of lapis blue, vermilion and leaf green, small touches of gold; no realistic skin shading",
  poster: "travel-poster character design: flat 2D figures as bold simple silhouettes with a few flat colour shapes for clothes and faces, crisp edges; no outline, no realistic skin shading",
  riso: "risograph-print character design: flat 2D figures printed in two or three bright inks that overlap slightly out of register, visible print grain, simple faces; no realistic skin shading",
  vector: "clean vector character design: flat 2D figures from simple geometric shapes, rounded corners, no outline, a calm modern palette, tiny dot eyes; no realistic skin shading, no gradients",
};

// worlds that are 3D-looking (the format's usual) and worlds drawn flat
const W3 = (s) => "richly detailed cinematic 3D-rendered environment: " + s + ", atmospheric depth, distinct foreground, middle ground and background, gentle depth of field, a strong sense of scale";

// id, name, what the topic looks like (tested against title, category and script), character look, world, flat world?
const STYLES = [
  ["house", "House 2.5D", null, C.house, "richly detailed cinematic 3D-rendered environment: real materials with wear and imperfections, warm practical light from windows, lamps, candles or torches, atmospheric depth, distinct foreground, middle ground and background, gentle depth of field, a strong sense of scale"],
  ["storybook", "Storybook gouache", /folk|fairy|legend|myth|fable|village|bedtime|children|kids/i, C.storybook, "hand-painted gouache storybook world with visible brush texture, soft warm light, rounded hills and cosy buildings, a gentle sense of depth", true],
  ["papercraft", "Papercraft diorama", /craft|invent|how it works|origami|toy|paper|ancient invention/i, C.paper, W3("a layered papercraft diorama, every surface cut from coloured card with clean edges, soft studio light and real shadows between the paper layers")],
  ["comic", "Graphic novel", /crime|heist|mystery|detective|spy|murder|escape|prison|war|battle|soldier/i, C.comic, "graphic-novel world drawn in bold ink with heavy black shadows, dramatic angles, flat strong colours and deep night blues", true],
  ["neon", "Neon night", /future|cyber|hack|robot|\bai\b|artificial intelligence|computer|internet|crypto|night|tokyo|city of the future/i, C.neon, W3("a rain-soaked night city of glowing neon signs without letters, wet streets with long colour reflections, magenta and cyan light, haze")],
  ["chalk", "Chalkboard", /math|equation|formula|physics|lesson|school|teacher|theorem|number|calculus|geometry/i, C.chalk, "a world drawn in coloured chalk on a dark green-black slate, dusty chalk texture, simple sketched buildings and objects, a few smudges", true],
  ["blueprint", "Blueprint", /engineer|machine|bridge|build|blueprint|architect|mechanism|engine|tunnel|dam|tower/i, C.line, "a technical blueprint world of fine white drafting lines on deep blue paper, measured outlines of machines and buildings, faint grid", true],
  ["watercolour", "Watercolour", /nature|garden|flower|season|travel diary|poem|poet|painter|art|bird|tree|river/i, C.wash, "a soft watercolour world on textured paper, gentle bleeding washes of colour, light pencil lines, airy skies", true],
  ["retro", "Mid-century", /195\d|196\d|retro|vintage|advert|space race|cold war|diner|atomic|television|tv/i, C.retro, W3("a mid-century modern set with atomic-age shapes, boomerang patterns, turquoise and mustard walls, warm studio light")],
  ["pixel", "Pixel art", /game|gaming|arcade|8-bit|video game|console|nintendo|pixel|meme|online/i, C.pixel, "a detailed pixel-art world in crisp square pixels, parallax layers of background, a limited bright palette, no blur", true],
  ["woodblock", "Woodblock print", /japan|samurai|edo|shogun|kyoto|tea ceremony|wave|ninja|geisha/i, C.woodblock, "a woodblock-print landscape of carved-looking lines, stylised waves, clouds and mountains, muted indigo and rust on cream paper grain", true],
  ["fresco", "Ancient fresco", /egypt|pharaoh|pyramid|nile|mummy|sphinx|mesopotamia|babylon|sumer/i, C.fresco, W3("sun-baked sandstone temples and tombs with painted wall patterns that hold no writing, warm torchlight and golden desert light")],
  ["marble", "Classical marble", /greek|greece|athens|sparta|rome|roman|caesar|olympi|gladiator|philosoph/i, C.fresco, W3("white marble temples, columns and forums in warm Mediterranean sun, olive trees, deep blue sea and sky")],
  ["manuscript", "Illuminated", /medieval|knight|castle|plague|crusade|monk|king arthur|middle ages|cathedral/i, C.manuscript, W3("stone castle halls and timber villages lit by candles and torches, banners, tapestries and illuminated colours of blue, red and gold")],
  ["poster", "Travel poster", /travel|railway|train|ocean liner|voyage|explorer|journey|tourism|airline|flight/i, C.poster, "a vintage travel-poster world of flat colour bands, bold simple landscapes, big skies at sunset, crisp shapes without texture", true],
  ["riso", "Riso print", /music|band|indie|zine|fashion|culture|street art|skate|youth|festival/i, C.riso, "a risograph-printed world in two or three bright overlapping inks slightly out of register, visible grain, bold simple shapes", true],
  ["vector", "Clean vector", /business|money|economy|startup|finance|bank|market|app|company|brand|price|inflation|data/i, C.vector, "a clean flat-vector world in an isometric view, simple geometric buildings and objects, soft pastel colours, generous empty space", true],
  ["lowpoly", "Low poly", /mountain|island|geograph|climate|planet earth|volcano|continent|map|weather/i, C.vector, W3("a low-poly world of faceted terrain, mountains and water made of clean flat-shaded triangles, bright daylight")],
  ["space", "Deep space", /space|planet|star|nasa|moon|mars|galaxy|rocket|astronaut|black hole|universe|orbit/i, C.house, W3("cinematic deep space: glowing nebulae, ringed planets, starship interiors with soft panel light, cold blue and warm engine light")],
  ["ocean", "Under the sea", /ocean|sea|shark|whale|reef|submarine|titanic|diver|octopus|coral|shipwreck/i, C.house, W3("a sunlit underwater world with light rays from the surface, coral reefs, drifting particles, deep blue fading into darkness")],
  ["jungle", "Jungle expedition", /jungle|amazon|rainforest|lost city|expedition|maya|aztec|inca|temple ruin/i, C.comic, W3("a lush rainforest with giant leaves, hanging vines, mist and shafts of sunlight, moss-covered stone ruins")],
  ["desert", "Desert epic", /desert|sahara|caravan|oasis|silk road|dune|bedouin|camel/i, C.poster, W3("vast golden dunes at golden hour, long shadows, caravanserai walls, heat haze over the horizon")],
  ["arctic", "Polar", /arctic|antarctic|polar|glacier|iceberg|everest|expedition to the pole|snow|ice age/i, C.house, W3("an icy polar world of blue glaciers, snowfields and a pale sky with green aurora, cold crisp light")],
  ["steampunk", "Brass and steam", /victorian|steam|industrial|factory|188\d|189\d|18\d\d|clockwork|telegraph/i, C.comic, W3("brass-and-iron workshops full of gears, pipes and gaslight, steam drifting through warm amber light")],
  ["deco", "Art deco", /192\d|jazz|skyscraper|new york|prohibition|roaring|hollywood|cinema|empire state/i, C.retro, W3("art deco interiors and skylines with gold geometric patterns, polished black marble, warm glamorous light")],
  ["noir", "Film noir", /194\d|noir|gangster|mafia|mob|detective agency|private eye|smuggl/i, C.comic, "a black-and-white 1940s city drawn in ink and grey wash, hard light through venetian blinds, wet streets, one deep red accent", true],
  ["lab", "Bright lab", /medicine|virus|vaccine|disease|doctor|hospital|brain|dna|gene|chemistry|biology|drug|cure/i, C.vector, W3("a bright modern laboratory of white surfaces, glassware and screens without text, soft daylight, clean reflections")],
  ["micro", "Micro world", /cell|bacteria|atom|molecule|immune|microscop|protein|tiny|quantum|germ/i, C.vector, W3("a microscopic world where cells and molecules are landscapes, translucent shapes, soft glowing light, floating particles")],
  ["kitchen", "Cosy kitchen", /food|cook|recipe|coffee|chocolate|bread|spice|tea|restaurant|chef|sugar/i, C.storybook, W3("warm homely kitchens and cafes with wooden counters, copper pots, steam and morning light through the window")],
  ["arena", "Floodlit arena", /sport|football|soccer|cricket|olympic|race|match|athlete|tennis|basketball|stadium|world cup/i, C.poster, W3("a stadium under bright floodlights, a packed crowd as a soft blur, green turf, evening sky")],
  ["farm", "Golden fields", /farm|crop|agricultur|harvest|rice|wheat|cattle|famine|potato|corn/i, C.storybook, W3("rolling farmland with golden fields, hedgerows and a red barn, low warm sun and long shadows")],
  ["metro", "Modern city", /city|traffic|urban|transport|metro|subway|commute|housing|rent|street/i, C.vector, W3("a busy modern city of glass towers, crossings and trams in clear daylight, reflections in windows")],
  ["prehistoric", "Stone age", /prehistoric|stone age|caveman|neanderthal|mammoth|evolution|first humans|cave painting/i, C.fresco, W3("firelit caves with rough rock walls, a wide valley with mammoths far away, smoke and warm firelight")],
  ["dino", "Dinosaur world", /dinosaur|jurassic|cretaceous|t-rex|fossil|extinct|asteroid/i, C.comic, W3("a prehistoric jungle of giant ferns, a smoking volcano far away, humid haze and warm sunlight")],
  ["dynasty", "Misty mountains", /china|chinese|dynasty|great wall|emperor|silk|kung fu|confucius|tibet/i, C.woodblock, W3("misty mountains with pagodas and pine trees, layered ridges fading into fog, soft morning light")],
  ["palace", "Sandstone palace", /mughal|taj|maharaja|india|rajasthan|sultan|persia|ottoman|bazaar/i, C.manuscript, W3("sandstone palaces with carved screens, domes, courtyards and fountains, warm afternoon light and coloured glass")],
  ["viking", "Northern fjords", /viking|norse|scandinav|odin|longship|iceland|saga/i, C.comic, W3("dark fjords with steep cliffs, timber longhouses, longships on grey water, cold light breaking through clouds")],
  ["pirate", "High seas", /pirate|treasure|navy|sail|captain|galleon|caribbean|buccaneer|mutiny/i, C.storybook, W3("tall sailing ships on a rolling sea, a tropical port with palm trees, dramatic clouds and bright sun")],
  ["frontier", "Frontier town", /wild west|cowboy|gold rush|frontier|outlaw|sheriff|railroad|saloon/i, C.retro, W3("a dusty frontier town of timber buildings, wide main street, red rocks and a huge sky at sunset")],
  ["civic", "Grand halls", /law|court|judge|election|vote|government|parliament|constitution|president|revolution|treaty|empire/i, C.manuscript, W3("grand halls of government with tall columns, wooden benches, flags without symbols, light from high windows")],
  ["library", "Old library", /book|library|writer|author|language|literature|alphabet|word|printing|newspaper/i, C.wash, W3("an old library of towering shelves, ladders, reading lamps and dust in the light from tall windows")],
  ["stage", "Concert stage", /concert|song|album|guitar|piano|orchestra|singer|opera|rock|composer/i, C.neon, W3("a concert stage with coloured spotlights cutting through haze, instruments and amplifiers, a dark hall beyond")],
  ["dream", "Dreamscape", /dream|sleep|mind|psycholog|memory|imagination|brain trick|illusion|emotion|happiness/i, C.wash, W3("a surreal dreamscape of floating islands, soft pastel skies, oversized everyday objects and gentle glowing light")],
].map(([id, name, fits, character, world, flat]) => ({ id, name, fits, character, world, flat: !!flat }));

const BY_ID = Object.fromEntries(STYLES.map((s) => [s.id, s]));
const artStyle = (id) => BY_ID[id] || BY_ID.house;

// a small stable hash, so the same film always lands on the same style
function hash(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

// title, category and script -> a style id. The title and category say most about the look, so they are tried first;
// a topic that fits nothing gets one of the general styles.
function pickStyle({ title = "", category = "", script = "" } = {}) {
  const head = `${title} ${category}`, seed = hash(`${title}|${category}|${String(script).slice(0, 400)}`);
  let fit = STYLES.filter((s) => s.fits && s.fits.test(head));
  if (!fit.length) fit = STYLES.filter((s) => s.fits && s.fits.test(String(script).slice(0, 2000)));
  if (!fit.length) fit = STYLES.filter((s) => ["house", "papercraft", "storybook", "watercolour", "vector", "comic"].includes(s.id));
  return fit[seed % fit.length].id;
}

module.exports = { STYLES, artStyle, pickStyle, FLAT_BLEND, CHARACTER_LOOKS: C };
