// Round pictures for the six video modes, drawn for a circle (100 x 100, everything important inside the middle 76).
(function () {
  const g = (id, a, b, c) => `<linearGradient id="ma-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/>${c ? `<stop offset=".55" stop-color="${b}"/><stop offset="1" stop-color="${c}"/>` : `<stop offset="1" stop-color="${b}"/>`}</linearGradient>`;
  const bg = (id) => `<rect width="100" height="100" fill="url(#ma-${id})"/>`;
  // a bar with three faces, standing on (x, y)
  window.VD0_MODE_ART = {
    // a hero and a child on a ridge in front of a huge low sun
    film: `<defs>${g('f', '#4B2A7B', '#D9587F', '#FFB05E')}${g('fs', '#FFF3C9', '#FFC36B')}</defs>${bg('f')}
      <circle cx="50" cy="50" r="25" fill="url(#ma-fs)"/><path d="M0 56h100M0 62h100" stroke="#FFD89A" stroke-width="1.6" opacity=".35"/>
      <path d="M0 66 20 54 36 66 60 58 80 50 100 62V100H0Z" fill="#7A2F73"/><path d="M0 78C22 66 38 72 52 70S84 72 100 80V100H0Z" fill="#2A1642"/>
      <g fill="#1B0E2E"><circle cx="46" cy="42.5" r="4.6"/><path d="M40 72V54c0-4 2.500-6 6-6s6 2 6 6v6l5 4-1.500 2L50 62v10Z"/><circle cx="60.500" cy="56" r="3.600"/><path d="M56.500 72V64c0-2.600 1.500-4 4-4s4 1.400 4 4v8Z"/></g>`,
    // a solid cube on a perspective grid, with a camera path around it
    guide3d: `<defs>${g('g', '#0F2A4A', '#123F5C', '#0B1B30')}</defs>${bg('g')}
      <g stroke="#42D6D0" stroke-width="1" opacity=".45" fill="none"><path d="M0 66H100M0 74H100M0 86H100M50 60 50 100M40 60 18 100M60 60 82 100M30 60-14 100M70 60 114 100"/></g>
      <ellipse cx="50" cy="75" rx="27" ry="7" fill="#06121F" opacity=".6"/>
      <path d="M50 24 73 36 50 48 27 36Z" fill="#9AF3EE"/><path d="M27 36 50 48V76L27 63Z" fill="#2FB4B5"/><path d="M73 36 50 48V76L73 63Z" fill="#17777F"/>
      <path d="M14 52C18 22 76 8 88 44" stroke="#FFB454" stroke-width="2.600" stroke-linecap="round" stroke-dasharray="1 6" fill="none"/><path d="M83 42 89 50 93 40Z" fill="#FFB454"/>`,
    // flat layers floating one behind the other: sky, mountain, trees
    clips: `<defs>${g('c', '#312A78', '#5B4BC4')}${g('cs', '#8FB9FF', '#C9DCFF')}</defs>${bg('c')}
      <g stroke-linejoin="round"><path d="M38 18 84 26V62L38 54Z" fill="url(#ma-cs)"/><circle cx="68" cy="36" r="6" fill="#FFE39B"/>
      <path d="M27 28 73 36V72L27 64Z" fill="#1F2E6B" opacity=".28"/><path d="M27 58 39 40 47 52 58 42 73 62V72L27 64Z" fill="#4568D8"/><path d="M39 40 43 46 39 48 35.500 45.500ZM58 42 62.500 48 58 49 54 45.800Z" fill="#F2F6FF"/>
      <path d="M16 38 62 46V82L16 74Z" fill="#141B45" opacity=".25"/><path d="M16 66 62 74V82L16 74Z" fill="#1B8A78"/><path d="M27 48 35 70 19 67ZM46 54 54 73.500 38 70.500Z" fill="#2CC3A2"/><path d="M27 48 35 70 27 68.600ZM46 54 54 73.500 46 72Z" fill="#1E9C85"/></g>`,
    // a globe with a route and a pin
    map: `<defs>${g('m', '#0C3A45', '#0F5A5A')}${g('ms', '#5FC6E8', '#2478B5')}<clipPath id="ma-mc"><circle cx="50" cy="54" r="30"/></clipPath></defs>${bg('m')}
      <circle cx="50" cy="54" r="30" fill="url(#ma-ms)"/><g clip-path="url(#ma-mc)"><path d="M18 40C28 30 40 28 46 36S38 48 42 54 34 70 26 66 14 52 18 40Z" fill="#63D29A"/><path d="M58 24C70 24 84 36 84 50S76 72 68 70 66 56 60 52 48 26 58 24Z" fill="#63D29A"/><path d="M40 76C48 70 60 76 62 86H38Z" fill="#63D29A"/><path d="M50 24A30 30 0 0 1 50 84 42 42 0 0 0 50 24Z" fill="#06283A" opacity=".16"/></g>
      <path d="M31 62C36 44 50 40 63 45" stroke="#fff" stroke-width="2.600" stroke-linecap="round" stroke-dasharray="1 5.500" fill="none"/><circle cx="31" cy="62" r="3.600" fill="#fff"/>
      <path d="M65 48C56 37 53 32 53 26.500a12 12 0 0 1 24 0C77 32 74 37 65 48Z" fill="#FF7185"/><circle cx="65" cy="26.500" r="4.600" fill="#fff"/>`,
    // a film reel and an old photograph
    archive: `<defs>${g('a', '#5A4028', '#2E1F14')}${g('ap', '#EBCF9C', '#B98D55')}</defs>${bg('a')}
      <g transform="rotate(-9 42 56)"><rect x="18" y="32" width="46" height="44" rx="2" fill="#F6E9CF"/><rect x="22" y="36" width="38" height="31" fill="url(#ma-ap)"/><path d="M22 60 33 49 41 57 49 50 60 61V67H22Z" fill="#7A5630"/><circle cx="50" cy="43.500" r="4" fill="#FFF3D6"/></g>
      <circle cx="65" cy="61" r="19" fill="#1D1510"/><circle cx="65" cy="61" r="16.500" fill="#C9CED8"/><g fill="#1D1510"><circle cx="65" cy="51.500" r="4"/><circle cx="74" cy="58" r="4"/><circle cx="70.600" cy="68.700" r="4"/><circle cx="59.400" cy="68.700" r="4"/><circle cx="56" cy="58" r="4"/><circle cx="65" cy="61" r="2"/></g>`,
    // a ring chart with rising bars in front
    estudio: `<defs>${g('e', '#3A2C86', '#1E1A4E')}</defs>${bg('e')}
      <g fill="none" stroke-width="9"><circle cx="50" cy="45" r="24" stroke="#4B3FA3"/><path d="M50 21A24 24 0 1 1 28.600 56" stroke="#42D6D0"/><path d="M28.600 56A24 24 0 0 1 33 28" stroke="#FFB454"/></g>
      <g><rect x="27" y="62" width="11" height="18" rx="2" fill="#B9A8FF"/><rect x="44.500" y="53" width="11" height="27" rx="2" fill="#E4DCFF"/><rect x="62" y="42" width="11" height="38" rx="2" fill="#fff"/><path d="M20 81.500H80" stroke="#8D7BEA" stroke-width="2.600" stroke-linecap="round"/></g>`,
  };
})();
