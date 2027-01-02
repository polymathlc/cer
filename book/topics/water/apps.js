/* =====================================================================
   THE SMALL APPS IN THE WATER CHAPTER.
   Each one is a function: give it an element, it draws itself there and
   returns what the book may call ({ hide(), destroy() }) or nothing.
   No scores. Every one answers the finger at once and says in a sentence
   what just happened.
   The facts are in FACTS and the small functions above the apps, where the
   tests can reach them.
   ===================================================================== */

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const between = (value, from, to) => clamp((value - from) / (to - from), 0, 1);
const mix = (from, to, amount) => from + (to - from) * amount;
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The same "random" numbers every time, so a picture never jumps about when it is drawn again. */
export function scatter(count, seed = 7) {
  let value = seed;
  const next = () => { value = (value * 16807) % 2147483647; return value / 2147483647; };
  next(); next();
  return Array.from({ length: count }, () => [next(), next(), next()]);
}

/* ---------- The science, with no page needed ---------- */

/** A slider with room to stop at 0 and at 100, because that is where things happen. */
const STOPS = [[0, -20], [20, 0], [30, 0], [70, 100], [80, 100], [100, 120]];
export function temperatureAt(slider) {
  for (let i = 1; i < STOPS.length; i += 1) {
    const [x0, t0] = STOPS[i - 1];
    const [x1, t1] = STOPS[i];
    if (slider <= x1) return Math.round(mix(t0, t1, (slider - x0) / (x1 - x0)));
  }
  return 120;
}

export function stateAt(temperature) {
  if (temperature < 0) return { ice: 1, water: 0, vapour: 0, name: 'Solid', say: '<b>Ice</b> is water as a <b>solid</b>.' };
  if (temperature === 0) return { ice: 0.5, water: 0.5, vapour: 0, name: 'Solid and liquid', say: 'At 0°C, ice that <b class="gain">gains heat</b> melts, and water that <b class="lose">loses heat</b> freezes.' };
  if (temperature < 100) return { ice: 0, water: 1, vapour: 0, name: 'Liquid', say: '<b>Water</b> here is a <b>liquid</b>.' };
  if (temperature === 100) return { ice: 0, water: 0.7, vapour: 0.5, name: 'Liquid and gas', say: 'At 100°C, water that <b class="gain">gains heat</b> boils. The bubbles are <b>steam, or water vapour</b>.' };
  return { ice: 0, water: 0, vapour: 1, name: 'Gas', say: '<b>Steam, or water vapour,</b> is a <b>gas</b>. You cannot see it, so these dots stand for it.' };
}

/** Heating ice at a steady rate. share is 0 to 1 along the time line. Not to scale in time. */
export const HEATING = [
  { until: 0.14, from: -20, to: 0, name: 'Ice', say: 'The ice <b class="gain">gains heat</b> and its temperature rises.' },
  { until: 0.38, from: 0, to: 0, name: 'Ice and water', say: 'The ice is melting. It is still <b class="gain">gaining heat</b>, but the temperature <b>stays constant at 0°C</b> until all of it has melted.' },
  { until: 0.66, from: 0, to: 100, name: 'Water', say: 'All the ice has melted. The water <b class="gain">gains heat</b> and its temperature rises again.' },
  { until: 1, from: 100, to: 100, name: 'Water and steam', say: 'The water is boiling. It is still <b class="gain">gaining heat</b>, but the temperature <b>stays constant at 100°C</b>.' }
];
export function heatingAt(share) {
  let start = 0;
  for (const part of HEATING) {
    if (share <= part.until || part === HEATING[HEATING.length - 1]) {
      const along = between(share, start, part.until);
      return { ...part, along, temperature: mix(part.from, part.to, along), stage: HEATING.indexOf(part) };
    }
    start = part.until;
  }
  return null;
}

/** How much quicker towel B dries. Every factor helps by the same amount here: it shows which way, not how much. */
export const FACTORS = [
  { id: 'hot', name: 'Hotter place', because: 'The higher the temperature, the faster water evaporates.' },
  { id: 'wind', name: 'Stronger wind', because: 'The stronger the wind, the faster water evaporates.' },
  { id: 'spread', name: 'Spread it out', because: 'The larger the exposed surface area, the faster water evaporates.' },
  { id: 'dry', name: 'Lower humidity', because: 'The lower the humidity, the faster water evaporates.' }
];
export const dryingSpeed = chosen => 1.55 ** chosen.length;
export function towelVerdict(chosen) {
  if (!chosen.length) return 'They dry at the same time, because nothing is different.';
  if (chosen.length === 1) return `<b>B dries first.</b> ${FACTORS.find(factor => factor.id === chosen[0]).because} Only one variable changed, so it is a <b>fair test</b>.`;
  return `<b>B dries first</b>, but which change did it? You changed ${chosen.length} variables. Change only one for a fair test.`;
}

/** The glass with a cover, in a room at 30°C. 0 to 1 = how wet each side is. */
export function dropletsAt(temperature) {
  return { outside: between(temperature, 21, 5), inside: between(temperature, 42, 75) };
}
export function dropletWords(temperature) {
  const { outside, inside } = dropletsAt(temperature);
  if (outside > 0) return '<b>Outer surface of the glass.</b> Water vapour in the <b>surrounding air</b> touches the cooler glass, <b class="lose">loses heat</b> and condenses.';
  if (inside > 0) return '<b>Inner surface of the cover.</b> Water vapour from the <b>hot drink</b> touches the cooler cover, <b class="lose">loses heat</b> and condenses.';
  return 'No droplets to see. The glass and its cover are not much cooler than the water vapour around them.';
}

/** The path of one drop: shares of the way round, and what is happening there. */
export const TRIP = [
  { until: 0.06, name: 'In the sea', say: 'The water in the sea <b class="gain">gains heat</b> from the Sun.' },
  { until: 0.34, name: 'Evaporation', say: 'The water has <b>evaporated</b>. It rises as water vapour, which you cannot see.' },
  { until: 0.56, name: 'Condensation', say: 'The water vapour <b class="lose">loses heat</b> to the cooler air and <b>condenses</b> into tiny water droplets. They form clouds.' },
  { until: 0.7, name: 'Rain', say: 'The droplets join, grow heavier and fall as <b>rain</b>.' },
  { until: 0.985, name: 'Back to the sea', say: 'Rivers carry the water back to the sea.' },
  { until: 1, name: 'In the sea', say: 'The same water is back in the sea, and it all <b>begins again</b>.' }
];
export const tripAt = share => TRIP.find(part => share <= part.until) || TRIP[TRIP.length - 1];

/* ---------- Small helpers for drawing ---------- */

let made = 0;
const fresh = name => `${name}-${made += 1}`;                // two books on a page (printing) must not share ids
const slider = ({ label, value, min = 0, max = 100, step = 1, left, right, plain }) => `<label class="slide${plain ? ' plain' : ''}"><span class="spoken">${label}</span>
  <input type="range" min="${min}" max="${max}" step="${step}" value="${value}"><span class="ends"><span>${left}</span><span>${right}</span></span></label>`;
const setHtml = (node, html) => { if (node.dataset.now === html) return; node.dataset.now = html; node.innerHTML = html; };
const drop = (x, y, size, more = '') => `<path d="M${x} ${y - size * 1.25}c${size * 0.62} ${size * 0.86} ${size * 0.95} ${size * 1.25} ${size * 0.95} ${size * 1.72}a${size * 0.95} ${size * 0.95} 0 0 1 ${-size * 1.9} 0c0 ${-size * 0.47} ${size * 0.33} ${-size * 0.86} ${size * 0.95} ${-size * 1.72}z" ${more}/>`;

/** Where a finger is, in the picture's own units. Worked out from its box on the screen, because Safari's
    getScreenCTM cannot be trusted inside something that is turned or scrolled. */
function pointIn(svg, event) {
  const box = svg.getBoundingClientRect();
  const view = svg.viewBox.baseVal;
  const scale = Math.min(box.width / view.width, box.height / view.height);
  return {
    x: view.x + view.width / 2 + (event.clientX - box.left - box.width / 2) / scale,
    y: view.y + view.height / 2 + (event.clientY - box.top - box.height / 2) / scale
  };
}

/** The part of the 1280 x 720 picture to show in a frame of this shape: always the whole path, then as much more as fits. */
export function tripView(width, height) {
  const shape = width / height;
  const tall = Math.max(440, 820 / shape);
  const wide = tall * shape;
  const place = (middle, size, all) => (size >= all ? (all - size) / 2 : clamp(middle - size / 2, 0, all - size));
  return [place(550, wide, 1280), place(290, tall, 720), wide, tall];
}

/** A block of ice: a rounded cube with two soft faces. */
const iceBlock = (x, y, w, h, turn = 0) => `<g transform="translate(${x} ${y}) rotate(${turn} ${w / 2} ${h / 2})">
  <rect width="${w}" height="${h}" rx="${Math.min(w, h) * 0.16}" fill="#DCEFFA" stroke="#8DBEDC" stroke-width="1.6"/>
  <path d="M${w * 0.16} ${h * 0.62}V${h * 0.26}q0-${h * 0.1} ${w * 0.1}-${h * 0.1}h${w * 0.3}" fill="none" stroke="#FFFFFF" stroke-width="${Math.min(w, h) * 0.1}" stroke-linecap="round"/>
  <path d="M${w * 0.58} ${h * 0.84}h${w * 0.2}q${w * 0.06} 0 ${w * 0.06}-${h * 0.06}v-${h * 0.2}" fill="none" stroke="#B4D8EC" stroke-width="${Math.min(w, h) * 0.06}" stroke-linecap="round"/></g>`;

/* ---------- 1. The jar: one slider, three states ---------- */

export function jar(element) {
  const clip = fresh('jar');
  const dots = scatter(46, 11).map(([x, y, s]) => `<circle cx="${(118 + x * 96).toFixed(1)}" cy="${(16 + y * 132).toFixed(1)}" r="${(1.3 + s * 0.9).toFixed(1)}"/>`).join('');
  const bubbles = scatter(13, 5).map(([x, y, s]) => `<circle cx="${(124 + x * 84).toFixed(1)}" cy="${(112 + y * 40).toFixed(1)}" r="${(2 + s * 3.4).toFixed(1)}"/>`).join('');
  element.innerHTML = `
    <svg class="scene" viewBox="0 0 320 176" role="img" aria-label="A jar of water on a hot plate, with a thermometer">
      <defs><clipPath id="${clip}"><path d="M111 24h110v120q0 12-12 12h-86q-12 0-12-12z"/></clipPath></defs>
      <rect x="96" y="160" width="140" height="9" rx="4.5" fill="#3B4754"/><rect class="plate" x="112" y="157" width="108" height="4" rx="2" fill="#B8401F"/>
      <g clip-path="url(#${clip})">
        <g class="vapour" fill="#5E87A6">${dots}</g>
        <g class="water"><rect x="105" y="92" width="122" height="70" fill="#8FC7E8"/><rect x="105" y="92" width="122" height="4" fill="#5FADD8"/></g>
        <g class="bubbles" fill="#E9F6FD" stroke="#4E9CC8" stroke-width="1">${bubbles}</g>
        <g class="ice">${iceBlock(119, 110, 44, 44, -3)}${iceBlock(168, 109, 45, 45, 4)}${iceBlock(141, 66, 44, 44, 8)}</g>
      </g>
      <path d="M104 20h124M111 22v122q0 12 12 12h86q12 0 12-12V22" fill="none" stroke="#7D8FA0" stroke-width="3" stroke-linecap="round"/>
      <g class="thermometer"><rect x="262" y="18" width="13" height="120" rx="6.5" fill="#FFFFFF" stroke="#7D8FA0" stroke-width="2"/><circle cx="268.5" cy="146" r="12" fill="#B8401F" stroke="#7D8FA0" stroke-width="2"/><rect class="mercury" x="265.5" y="30" width="6" height="112" fill="#B8401F"/>
        <path d="M279 120h7M279 36h7" stroke="#7D8FA0" stroke-width="2"/><text x="290" y="124.500" font-size="12">0</text><text x="290" y="40.500" font-size="12">100</text></g>
      <text class="degrees" x="8" y="42" font-size="26" font-weight="700"></text><text class="state" x="10" y="64" font-size="14"></text>
    </svg>
    <p class="says" aria-live="polite"></p>
    ${slider({ label: 'Temperature of the water', value: 50, left: 'Loses heat', right: 'Gains heat' })}`;
  const at = name => element.querySelector(name);
  const input = at('input');
  const draw = () => {
    const temperature = temperatureAt(Number(input.value));
    const state = stateAt(temperature);
    at('.ice').style.opacity = state.ice ? 1 : 0;
    at('.ice').style.transform = state.ice === 0.5 ? 'translate(18px, 12px) scale(.89)' : '';
    at('.water').style.transform = `translateY(${state.water === 1 ? 0 : state.water === 0.7 ? 14 : state.water ? 30 : 74}px)`;
    at('.bubbles').style.opacity = temperature === 100 ? 1 : 0;
    at('.vapour').style.opacity = state.vapour;
    at('.plate').style.opacity = between(temperature, -20, 100);
    const top = mix(137, 20, between(temperature, -20, 120));
    at('.mercury').setAttribute('y', top.toFixed(1));
    at('.mercury').setAttribute('height', (144 - top).toFixed(1));
    at('.degrees').textContent = `${String(temperature).replace('-', '−')}°C`;
    setHtml(at('.state'), state.name === 'Solid and liquid' ? '<tspan>Solid and</tspan><tspan x="10" dy="18">liquid</tspan>' : state.name === 'Liquid and gas' ? '<tspan>Liquid and</tspan><tspan x="10" dy="18">gas</tspan>' : state.name);
    setHtml(at('.says'), state.say);
    input.setAttribute('aria-valuetext', `${temperature} degrees Celsius, ${state.name}`);
  };
  input.addEventListener('input', draw);
  draw();
}

/* ---------- 2. Ice, water and water vapour in three containers ---------- */

const SAME_WATER = 4200;                                     // the area of water drawn, the same in every container
const CONTAINERS = {
  tall: { name: 'Tall', volume: 240, outline: 'M127 14v150q0 6 6 6h54q6 0 6-6V14', box: [127, 14, 66, 156], area: 66 * 150, ice: [132, 95], inside: (x, y) => [130 + x * 60, 20 + y * 146] },
  round: { name: 'Round', volume: 270, outline: 'M148 20v32.300a60 60 0 1 0 24 0V20', box: [100, 50, 120, 120], ice: [132, 88], inside: (x, y) => { const r = 55 * Math.sqrt(x); const a = y * Math.PI * 2; return [160 + r * Math.cos(a), 111 + r * Math.sin(a)]; } },
  wide: { name: 'Wide', volume: 450, outline: 'M55 80v84q0 6 6 6h198q6 0 6-6V80', box: [55, 80, 210, 90], ice: [132, 95], inside: (x, y) => [59 + x * 202, 86 + y * 80] }
};
/** How high does the same water stand in each container? */
export function waterTop(shape) {
  const [x, , w] = CONTAINERS[shape].box;
  if (shape !== 'round') return 170 - SAME_WATER / w;
  const r = 60; const middle = 111;
  let low = middle - r; let high = middle + r;               // halve the gap until the slice has the right area
  for (let i = 0; i < 40; i += 1) {
    const top = (low + high) / 2;
    const d = clamp((top - middle) / r, -1, 1);
    const below = r * r * (Math.acos(d) - d * Math.sqrt(1 - d * d));
    if (below > SAME_WATER) low = top; else high = top;
  }
  return x ? (low + high) / 2 : 0;
}

export function containers(element) {
  const states = { ice: 'Ice', water: 'Water', vapour: 'Water vapour' };
  let state = 'ice';
  let shape = 'tall';
  const seen = { ice: new Set(), water: new Set(), vapour: new Set() };
  const row = (name, list, now) => `<div class="choices" role="group" aria-label="${name}">${Object.entries(list).map(([id, words]) => `<button type="button" data-id="${id}" aria-pressed="${id === now}">${words}</button>`).join('')}</div>`;
  element.innerHTML = `${row('State', states, state)}
    <svg class="scene" viewBox="40 6 240 172" role="img"></svg>
    <dl class="facts"><div><dt>Shape</dt><dd class="shape-now"></dd></div><div><dt>Volume</dt><dd class="volume-now"></dd></div></dl>
    ${row('Container', { tall: 'Tall', round: 'Round', wide: 'Wide' }, shape)}`;
  const scene = element.querySelector('svg');
  const [stateRow, shapeRow] = element.querySelectorAll('.choices');
  const draw = () => {
    const container = CONTAINERS[shape];
    const clip = fresh('container');
    const closed = shape === 'round' ? 'M148 52.300a60 60 0 1 0 24 0z' : `${container.outline}z`;
    const top = waterTop(shape);
    const inside = {
      ice: iceBlock(container.ice[0], container.ice[1], 56, 75),
      water: `<g clip-path="url(#${clip})"><rect x="40" y="${top.toFixed(1)}" width="240" height="180" fill="#8FC7E8"/><rect x="40" y="${top.toFixed(1)}" width="240" height="3.500" fill="#5FADD8"/></g>`,
      vapour: `<g fill="#5E87A6">${scatter(52, 23).map(([x, y]) => { const [cx, cy] = container.inside(x, y); return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.100"/>`; }).join('')}</g>`
    }[state];
    const [x, , w] = container.box;
    const lid = state === 'vapour' ? `<path d="${shape === 'round' ? 'M142 18h36' : `M${x - 5} ${container.box[1] - 2}h${w + 10}`}" stroke="#3B4754" stroke-width="7" stroke-linecap="round"/>` : '';
    scene.innerHTML = `<defs><clipPath id="${clip}"><path d="${closed}"/></clipPath></defs>${inside}<path d="${container.outline}" fill="none" stroke="#7D8FA0" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${lid}`;
    scene.setAttribute('aria-label', `${states[state]} in a ${container.name.toLowerCase()} container`);
    seen[state].add(shape);
    const moved = seen[state].size > 1;
    setHtml(element.querySelector('.shape-now'), { ice: '<b>Definite.</b> The ice keeps its own shape.', water: '<b>Indefinite.</b> The water takes the shape of the container.', vapour: '<b>Indefinite.</b> The dots stand for water vapour. It fills the container.' }[state]);
    setHtml(element.querySelector('.volume-now'), state === 'vapour' ? `<b>Indefinite.</b> Now ${container.volume} cm³, all the space there is.` : `<b>Definite.</b> ${moved ? 'Still 100 cm³.' : '100 cm³.'}`);
    for (const button of stateRow.children) button.setAttribute('aria-pressed', String(button.dataset.id === state));
    for (const button of shapeRow.children) button.setAttribute('aria-pressed', String(button.dataset.id === shape));
  };
  stateRow.addEventListener('click', event => { const button = event.target.closest('button'); if (button) { state = button.dataset.id; draw(); } });
  shapeRow.addEventListener('click', event => { const button = event.target.closest('button'); if (button) { shape = button.dataset.id; draw(); } });
  draw();
}

/* ---------- 3. Every change of state, named when you make it ---------- */

const CHANGES = {
  'ice+': { to: 'water', arc: 'melting', say: '<b>Melting.</b> Ice <b class="gain">gains heat</b> and changes into water.' },
  'water+': { to: 'vapour', arc: 'boiling', say: '<b>Boiling or evaporation.</b> Water <b class="gain">gains heat</b> and changes into water vapour.' },
  'vapour-': { to: 'water', arc: 'condensation', say: '<b>Condensation.</b> Water vapour <b class="lose">loses heat</b> and changes into water.' },
  'water-': { to: 'ice', arc: 'freezing', say: '<b>Freezing.</b> Water <b class="lose">loses heat</b> and changes into ice.' }
};

export function changes(element) {
  const gainTip = fresh('gain'); const loseTip = fresh('lose');
  const places = { ice: [52, 104], water: [160, 104], vapour: [268, 104] };
  const arcs = {
    melting: 'M58 70C76 34 136 34 152 66', boiling: 'M168 66C186 34 244 34 260 66',
    condensation: 'M260 142C244 176 186 176 168 144', freezing: 'M152 144C136 176 76 176 58 142'
  };
  const label = (arc, x, y, lines, colour) => `<text class="name name-${arc}" x="${x}" text-anchor="middle" font-size="12.500" font-weight="700" style="fill:${colour}">${lines.map((words, i) => `<tspan x="${x}" y="${y + i * 14}">${words}</tspan>`).join('')}</text><text class="ask ask-${arc}" x="${x}" y="${y + (lines.length - 1) * (y < 100 ? 14 : 0)}" text-anchor="middle" font-size="14" font-weight="700">?</text>`;
  element.innerHTML = `
    <svg class="scene" viewBox="0 0 320 208" role="img" aria-label="Ice, water and water vapour, joined by the changes between them">
      <defs><marker id="${gainTip}" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0l10 5-10 5z" fill="#B8401F"/></marker><marker id="${loseTip}" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0l10 5-10 5z" fill="#1D5B9E"/></marker></defs>
      <g fill="none" stroke-width="3" stroke-linecap="round">
        ${Object.entries(arcs).map(([name, d]) => { const gain = name === 'melting' || name === 'boiling'; return `<path class="arc arc-${name}" d="${d}" stroke="${gain ? '#B8401F' : '#1D5B9E'}" marker-end="url(#${gain ? gainTip : loseTip})"/>`; }).join('')}
      </g>
      ${label('melting', 105, 30, ['Melting'], '#B8401F')}${label('boiling', 214, 16, ['Boiling or', 'evaporation'], '#B8401F')}
      ${label('condensation', 214, 190, ['Condensation'], '#1D5B9E')}${label('freezing', 105, 190, ['Freezing'], '#1D5B9E')}
      <circle class="here" r="35" cx="52" cy="104" fill="#FFFFFF" stroke="#16212F" stroke-width="2.500"/>
      ${iceBlock(37, 84, 30, 30)}<path d="M143 91h34l-3.500 26q-.5 4-4.500 4h-18q-4 0-4.500-4z" fill="#FFFFFF" stroke="#7D8FA0" stroke-width="2"/><path d="M144.700 101h30.600l-2.200 16q-.5 3-4 3h-18q-3.500 0-4-3z" fill="#8FC7E8"/>
      <g fill="#5E87A6">${scatter(15, 31).map(([x, y]) => `<circle cx="${(250 + x * 36).toFixed(1)}" cy="${(84 + y * 32).toFixed(1)}" r="1.900"/>`).join('')}</g>
      <g text-anchor="middle" font-size="11.500"><text x="52" y="131">Ice</text><text x="160" y="134">Water</text><text x="268" y="131">Vapour</text></g>
    </svg>
    <p class="says" aria-live="polite">You have ice. Make it <b class="gain">gain heat</b>.</p>
    <div class="choices"><button type="button" class="button cool" data-way="-">Loses heat</button><button type="button" class="button warm" data-way="+">Gains heat</button></div>`;
  const here = element.querySelector('.here');
  const says = element.querySelector('.says');
  const [loses, gains] = element.querySelectorAll('[data-way]');
  let now = 'ice';
  let busy = false;
  const found = new Set();
  const ready = () => { loses.disabled = now === 'ice'; gains.disabled = now === 'vapour'; };
  const move = way => {
    const change = CHANGES[now + way];
    if (!change || busy) return;
    const arc = element.querySelector(`.arc-${change.arc}`);
    const length = arc.getTotalLength();
    now = change.to;
    found.add(change.arc);
    element.querySelector(`.name-${change.arc}`).classList.add('is-known');
    element.querySelector(`.ask-${change.arc}`).classList.add('is-known');
    element.querySelectorAll('.arc').forEach(other => other.classList.toggle('is-now', other === arc));
    setHtml(says, change.say + (found.size === 4 ? ' You have named them all.' : ''));
    ready();
    const end = places[now];
    if (calm()) { here.setAttribute('cx', end[0]); return; }
    busy = true;
    const began = performance.now();
    const from = Number(here.getAttribute('cx'));
    const step = time => {
      const t = clamp((time - began) / 420, 0, 1);
      here.setAttribute('cx', mix(from, end[0], 1 - (1 - t) ** 3).toFixed(1));
      if (t < 1 && length) requestAnimationFrame(step); else busy = false;
    };
    requestAnimationFrame(step);
  };
  loses.addEventListener('click', () => move('-'));
  gains.addEventListener('click', () => move('+'));
  ready();
}

/* ---------- 4. The heating graph, drawn by the finger ---------- */

export function graph(element) {
  const box = { left: 118, right: 308, top: 24, bottom: 150 };
  const x = share => mix(box.left, box.right, share);
  const y = temperature => mix(box.bottom, box.top, between(temperature, -20, 110));
  const corners = [[0, -20], [0.14, 0], [0.38, 0], [0.66, 100], [1, 100]];
  const clip = fresh('graph');
  const beaker = fresh('beaker');
  element.innerHTML = `
    <svg class="scene" viewBox="0 0 320 186" role="slider" tabindex="0" data-arrows aria-label="Time gaining heat" aria-valuemin="0" aria-valuemax="100">
      <defs><clipPath id="${clip}"><rect class="drawn" x="${box.left}" y="0" width="0" height="186"/></clipPath><clipPath id="${beaker}"><path d="M16 62h62v80q0 8-8 8H24q-8 0-8-8z"/></clipPath></defs>
      <text class="degrees" x="10" y="26" font-size="21" font-weight="700"></text><text class="name" x="47" y="174" font-size="11.500" text-anchor="middle"></text>
      <g clip-path="url(#${beaker})"><rect class="water" x="12" y="96" width="70" height="60" fill="#8FC7E8"/><g class="bubbles" fill="#E9F6FD" stroke="#4E9CC8" stroke-width=".8">${scatter(10, 3).map(([a, b, c]) => `<circle cx="${(22 + a * 50).toFixed(1)}" cy="${(112 + b * 34).toFixed(1)}" r="${(1.5 + c * 2.4).toFixed(1)}"/>`).join('')}</g><g class="ice">${iceBlock(21, 121, 25, 25, -4)}${iceBlock(49, 120, 25, 26, 5)}${iceBlock(34, 94, 25, 25, 9)}</g></g>
      <path d="M12 60h70M16 61v81q0 8 8 8h46q8 0 8-8V61" fill="none" stroke="#7D8FA0" stroke-width="2.500" stroke-linecap="round"/><rect x="10" y="153" width="74" height="6" rx="3" fill="#B8401F"/>
      <g stroke="#C4CFDA" stroke-width="1"><path d="M${box.left} ${y(0)}H${box.right}M${box.left} ${y(100)}H${box.right}" stroke-dasharray="3 4"/></g>
      <path d="M${box.left} 12V${box.bottom}H${box.right + 6}" fill="none" stroke="#45525F" stroke-width="2" stroke-linecap="round"/>
      <g font-size="10.500" text-anchor="end"><text x="${box.left - 5}" y="${y(0) + 3.5}">0°C</text><text x="${box.left - 5}" y="${y(100) + 3.5}">100°C</text></g>
      <text x="${box.right}" y="${box.bottom + 15}" font-size="10.500" text-anchor="end">Time gaining heat (not to scale)</text>
      <path d="M${corners.map(([s, t]) => `${x(s).toFixed(1)} ${y(t).toFixed(1)}`).join('L')}" fill="none" stroke="#DFE6ED" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M${corners.map(([s, t]) => `${x(s).toFixed(1)} ${y(t).toFixed(1)}`).join('L')}" clip-path="url(#${clip})" fill="none" stroke="#B8401F" stroke-width="4" stroke-linejoin="round"/>
      <circle class="halo" r="17" fill="#B8401F" opacity=".14"/><circle class="knob" r="8" fill="#FFFFFF" stroke="#B8401F" stroke-width="3.500"/>
    </svg>
    <p class="says" aria-live="polite"></p>`;
  const scene = element.querySelector('svg');
  const at = name => element.querySelector(name);
  let share = 0;
  const draw = () => {
    const now = heatingAt(share);
    const melted = now.stage < 1 ? 0 : now.stage === 1 ? now.along : 1;
    at('.drawn').setAttribute('width', Math.max(0, x(share) - box.left).toFixed(1));
    for (const name of ['.knob', '.halo']) { at(name).setAttribute('cx', x(share).toFixed(1)); at(name).setAttribute('cy', y(now.temperature).toFixed(1)); }
    at('.ice').style.transform = `translate(${(melted * 24).toFixed(1)}px, ${(melted * 62).toFixed(1)}px) scale(${(1 - melted * 0.5).toFixed(3)})`;
    at('.ice').style.opacity = melted >= 1 ? 0 : 1;
    at('.water').setAttribute('y', (152 - 46 * melted + (now.stage === 3 ? now.along * 30 : 0)).toFixed(1));
    at('.bubbles').style.opacity = now.stage === 3 ? 1 : 0;
    at('.bubbles').style.transform = now.stage === 3 ? `translateY(${(now.along * 16).toFixed(1)}px)` : '';
    at('.degrees').textContent = `${String(Math.round(now.temperature)).replace('-', '−')}°C`;
    at('.name').textContent = now.name;
    setHtml(at('.says'), share === 0 ? 'Drag the red circle to the right.' : now.say);
    scene.setAttribute('aria-valuenow', String(Math.round(share * 100)));
    scene.setAttribute('aria-valuetext', `${Math.round(now.temperature)} degrees Celsius, ${now.name}`);
  };
  const point = event => {
    const spot = pointIn(scene, event);
    share = between(spot.x, box.left, box.right);
    draw();
  };
  let held = null;
  scene.addEventListener('mousedown', event => event.preventDefault());        // a mouse near the edge must not scroll the page along
  scene.addEventListener('pointerdown', event => { held = event.pointerId; scene.setPointerCapture(event.pointerId); point(event); });
  scene.addEventListener('pointermove', event => { if (held === event.pointerId) point(event); });
  for (const name of ['pointerup', 'pointercancel']) scene.addEventListener(name, () => { held = null; });
  scene.addEventListener('keydown', event => {
    const by = { ArrowRight: 0.04, ArrowUp: 0.04, ArrowLeft: -0.04, ArrowDown: -0.04 }[event.key];
    if (!by) return;
    event.preventDefault();
    event.stopPropagation();
    share = clamp(share + by, 0, 1);
    draw();
  });
  draw();
}

/* ---------- 5. The kettle: what is at A, B and C? ---------- */

export function kettle(element, picture) {
  const spots = [
    { letter: 'A', at: [15, 54], of: [22, 79], name: 'Inside the kettle', say: '<b>Water, a liquid.</b> It is boiling at 100°C.' },
    { letter: 'B', at: [78, 74], of: [57.8, 63], name: 'The clear gap', say: '<b>Steam, or water vapour, a gas.</b> There is something here, but you cannot see it.' },
    { letter: 'C', at: [88, 32], of: [71, 27], name: 'The white mist', say: '<b>Tiny water droplets, a liquid.</b> The water vapour lost heat to the cooler air and condensed.' }
  ];
  element.innerHTML = `<figure class="picture"><img src="${picture}" alt="Mist above the spout of a kettle, with a clear gap between them">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${spots.map(({ at, of }) => `<path d="M${at[0]} ${at[1]}L${of[0]} ${of[1]}"/>`).join('')}</svg>${spots.map(({ of }) => `<i style="left:${of[0]}%;top:${of[1]}%"></i>`).join('')}
      ${spots.map(({ letter, at, name }, i) => `<button type="button" data-spot="${i}" style="left:${at[0]}%;top:${at[1]}%" aria-label="${letter}, ${name.toLowerCase()}" aria-pressed="false">${letter}</button>`).join('')}</figure>
    <div class="answer" aria-live="polite"><h3>What is in each place?</h3><p>One of them is a gas.</p></div>`;
  const answer = element.querySelector('.answer');
  element.addEventListener('click', event => {
    const button = event.target.closest('[data-spot]');
    if (!button) return;
    const spot = spots[Number(button.dataset.spot)];
    element.querySelectorAll('[data-spot]').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
    setHtml(answer, `<h3>${spot.letter}. ${spot.name}</h3><p>${spot.say}</p>`);
  });
}

/* ---------- 6. Two towels: a fair test ---------- */

export function towels(element) {
  const sheetPath = (left, wide) => `M${left} 38h${wide}v84q-${wide / 4} 6-${wide / 2} 0t-${wide / 2} 0z`;
  element.innerHTML = `
    <svg class="scene" viewBox="0 0 320 166" role="img" aria-label="Two wet towels on a line">
      <path d="M8 38q152 5 304 0" fill="none" stroke="#7D8FA0" stroke-width="2.500"/>
      <g class="sun" fill="none" stroke="#D98A1F" stroke-width="3" stroke-linecap="round"><circle cx="288" cy="18" r="8" fill="#F6C567"/><path d="M288 2v2M272 18h2M302 18h2M277 7l1.500 1.500M299 7l-1.500 1.500M277 29l1.500-1.500M299 29l-1.500-1.500"/></g>
      <g class="wind" fill="none" stroke="#7D9DB8" stroke-width="2.600" stroke-linecap="round"><path d="M166 62h16q8 0 8-7t-7-6M162 78h22M168 94h14q7 0 7 6t-6 6"/></g>
      <g class="damp" fill="#5E87A6">${scatter(26, 41).map(([x, y]) => `<circle cx="${(182 + x * 130).toFixed(1)}" cy="${(46 + y * 92).toFixed(1)}" r="1.600"/>`).join('')}</g>
      <g class="towel towel-a"><path d="${sheetPath(50, 56)}" fill="#F2DFC7" stroke="#B79B76" stroke-width="2" stroke-linejoin="round"/><path class="wet" d="${sheetPath(50, 56)}" fill="#5B93BD"/><path d="M78 40v80" stroke="#B79B76" stroke-opacity=".55" stroke-width="2"/></g>
      <g class="towel towel-b"></g>
      <g font-size="13" font-weight="700" text-anchor="middle"><text x="78" y="156">A</text><text x="243" y="156">B</text></g>
      <g class="done" font-size="12" font-weight="700" text-anchor="middle"><text class="done-a" x="78" y="28">Dry</text><text class="done-b" x="243" y="28">Dry</text></g>
    </svg>
    <p class="says" aria-live="polite"></p>
    <div class="factor-rows">${FACTORS.map(factor => `<button type="button" class="factor" data-factor="${factor.id}" aria-pressed="false">${factor.name}</button>`).join('')}</div>
    <button type="button" class="button main">Start drying</button>`;
  const at = name => element.querySelector(name);
  const chosen = new Set();
  const startButton = at('.button.main');
  let frame = 0;
  let wet = null;
  const setup = () => {
    const spread = chosen.has('spread');
    const left = spread ? 196 : 215;
    const wide = spread ? 94 : 56;
    at('.towel-b').innerHTML = `<path d="${sheetPath(left, wide)}" fill="#F2DFC7" stroke="#B79B76" stroke-width="2" stroke-linejoin="round"/><path class="wet" d="${sheetPath(left, wide)}" fill="#5B93BD"/>${spread ? '' : '<path d="M243 40v80" stroke="#B79B76" stroke-opacity=".55" stroke-width="2"/>'}`;
    at('.sun').style.opacity = chosen.has('hot') ? 1 : 0;
    at('.wind').style.opacity = chosen.has('wind') ? 1 : 0;
    at('.damp').style.opacity = chosen.has('dry') ? 0.12 : 0.62;
  };
  const paint = (a, b) => {
    wet = [a, b];
    at('.towel-a .wet').style.opacity = (a * 0.82).toFixed(3);
    at('.towel-b .wet').style.opacity = (b * 0.82).toFixed(3);
    at('.done-a').style.opacity = a <= 0 ? 1 : 0;
    at('.done-b').style.opacity = b <= 0 ? 1 : 0;
  };
  const reset = () => {
    cancelAnimationFrame(frame);
    setup();
    paint(1, 1);
    startButton.textContent = 'Start drying';
    startButton.disabled = false;
    setHtml(at('.says'), chosen.size === 0 ? 'The dots are water vapour in the air. Now the two towels are just the same.' : chosen.size === 1 ? 'You have changed one thing for towel B.' : `You have changed ${chosen.size} things for towel B.`);
  };
  const run = () => {
    const speed = dryingSpeed([...chosen]);
    const length = calm() ? 1 : 4200;
    const began = performance.now();
    startButton.disabled = true;
    setHtml(at('.says'), 'The water gains heat and evaporates from the surface of each towel.');
    const step = now => {
      const t = clamp((now - began) / length, 0, 1);
      paint(Math.max(0, 1 - t), Math.max(0, 1 - t * speed));
      if (t < 1) { frame = requestAnimationFrame(step); return; }
      setHtml(at('.says'), towelVerdict([...chosen]));
      startButton.textContent = 'Wet them again';
      startButton.disabled = false;
    };
    frame = requestAnimationFrame(step);
  };
  element.querySelector('.factor-rows').addEventListener('click', event => {
    const button = event.target.closest('[data-factor]');
    if (!button) return;
    const { factor } = button.dataset;
    if (chosen.has(factor)) chosen.delete(factor); else chosen.add(factor);
    button.setAttribute('aria-pressed', String(chosen.has(factor)));
    reset();
  });
  startButton.addEventListener('click', () => { if (wet[0] <= 0) reset(); else run(); });
  reset();
  return { hide() { if (wet[0] > 0 && wet[0] < 1) reset(); }, destroy() { cancelAnimationFrame(frame); } };
}

/* ---------- 7. The glass with a cover ---------- */

export function glass(element) {
  // Places on the two sides of the glass, and under its cover.
  const beads = scatter(34, 17);
  const outside = beads.map(([a, b, c], i) => { const side = i % 2; const y = 58 + b * 86; const edge = side ? 205 - (y - 48) * 0.11 : 115 + (y - 48) * 0.11; return { x: edge + (side ? 2 + a * 5 : -2 - a * 5), y, size: 1.7 + c * 2.2 }; });
  const under = scatter(17, 29).map(([a, , c]) => ({ x: 122 + a * 76, y: 49.5, size: 1.8 + c * 2 }));
  const dot = ({ x, y, size }, name) => `<g class="${name}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${size.toFixed(1)}" fill="#3E97CF" stroke="#FFFFFF" stroke-width=".7"/></g>`;
  element.innerHTML = `
    <svg class="scene" viewBox="40 8 240 160" role="img" aria-label="A glass with a cover">
      <text x="48" y="24" font-size="11">Air: 30°C</text>
      <g class="air" fill="#5E87A6">${scatter(30, 53).map(([a, b], i) => `<circle cx="${(i % 2 ? 214 + a * 58 : 46 + a * 56).toFixed(1)}" cy="${(38 + b * 112).toFixed(1)}" r="1.700"/>`).join('')}</g>
      <path d="M120.800 84h78.400L192 150q-1 7-8 7h-48q-7 0-8-7z" fill="#A9D5EE"/><path d="M120.800 84h78.400" stroke="#5FADD8" stroke-width="2.500"/>
      <g class="cubes">${iceBlock(131, 76, 21, 21, -6)}${iceBlock(160, 78, 20, 20, 8)}</g>
      <g class="rising" fill="#5E87A6">${scatter(18, 61).map(([a, b]) => `<circle cx="${(125 + a * 70).toFixed(1)}" cy="${(56 + b * 24).toFixed(1)}" r="1.700"/>`).join('')}</g>
      <path d="M116 46l12 104q1 7 8 7h48q7 0 8-7l12-104" fill="none" stroke="#7D8FA0" stroke-width="3" stroke-linejoin="round"/>
      <path d="M108 43h104M150 36h20" stroke="#3B4754" stroke-width="6" stroke-linecap="round"/>
      ${outside.map(bead => dot(bead, 'out')).join('')}${under.map(bead => dot(bead, 'in')).join('')}
      <text class="degrees" x="160" y="128" font-size="22" font-weight="700" text-anchor="middle"></text>
    </svg>
    <p class="says" aria-live="polite"></p>
    ${slider({ label: 'Temperature of the drink', value: 5, min: 5, max: 80, left: 'Cold drink', right: 'Hot drink' })}`;
  const input = element.querySelector('input');
  const beadsOut = [...element.querySelectorAll('.out circle')];
  const beadsIn = [...element.querySelectorAll('.in circle')];
  const grow = (nodes, amount) => nodes.forEach((node, i) => { node.style.opacity = between(amount * nodes.length, i, i + 1.5).toFixed(2); });
  const draw = () => {
    const temperature = Number(input.value);
    const { outside: out, inside } = dropletsAt(temperature);
    grow(beadsOut, out);
    grow(beadsIn, inside);
    element.querySelector('.cubes').style.opacity = between(temperature, 14, 8);
    element.querySelector('.rising').style.opacity = between(temperature, 32, 60);
    element.querySelector('.degrees').textContent = `${temperature}°C`;
    setHtml(element.querySelector('.says'), dropletWords(temperature));
    input.setAttribute('aria-valuetext', `${temperature} degrees Celsius`);
  };
  input.addEventListener('input', draw);
  draw();
}

/* ---------- 8. One drop, all the way round ---------- */

export function trip(element, picture) {
  const PATH = 'M236 452C150 400 150 250 250 190C360 122 560 96 700 120C800 132 880 130 930 150C960 200 930 300 880 392C840 404 800 410 752 422C690 434 650 424 606 434C560 452 520 478 470 480C430 480 410 470 394 468C340 470 290 474 236 452';
  const tip = fresh('tip');
  element.innerHTML = `
    <svg class="scene" viewBox="110 0 860 620" role="slider" tabindex="0" data-arrows aria-label="The drop, along the water cycle" aria-valuemin="0" aria-valuemax="100">
      <defs><marker id="${tip}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0l10 5-10 5z" fill="#FFFFFF"/></marker></defs>
      <image href="${picture}" x="0" y="0" width="1280" height="720"/>
      <path class="route" d="${PATH}" fill="none" stroke="#FFFFFF" stroke-opacity=".75" stroke-width="5" stroke-dasharray="2 15" stroke-linecap="round"/>
      <path class="done" d="${PATH}" fill="none" stroke="#FFFFFF" stroke-width="7" stroke-linecap="round"/>
      <g class="token"><circle r="56" fill="#FFFFFF" opacity=".2"/><circle r="38" fill="#FFFFFF"/><g class="as-water">${drop(0, 0, 18, 'fill="#3E97CF"')}</g><g class="as-vapour" fill="none" stroke="#3E97CF" stroke-width="4" stroke-dasharray="1 8" stroke-linecap="round">${drop(0, 0, 18)}</g><g class="as-cloud" fill="#3E97CF"><circle cx="-12" cy="-7" r="5"/><circle cx="7" cy="-12" r="4"/><circle cx="14" cy="3" r="5"/><circle cx="-3" cy="5" r="5"/><circle cx="-15" cy="11" r="4"/><circle cx="6" cy="16" r="4"/></g></g>
    </svg>
    <div class="trip-words"><h3 class="name"></h3><p class="says" aria-live="polite"></p><div class="choices"><button type="button" class="button" data-step="-1">Step back</button><button type="button" class="button main" data-step="1">Next step</button></div></div>`;
  const scene = element.querySelector('svg');
  const done = element.querySelector('.done');
  const token = element.querySelector('.token');
  const length = done.getTotalLength();
  const samples = Array.from({ length: 241 }, (_, i) => { const p = done.getPointAtLength(length * i / 240); return [p.x, p.y]; });
  done.style.strokeDasharray = `${length}`;
  let share = 0;
  let frame = 0;
  const draw = () => {
    const spot = done.getPointAtLength(length * share);
    token.setAttribute('transform', `translate(${spot.x.toFixed(1)} ${spot.y.toFixed(1)})`);
    done.style.strokeDashoffset = (length * (1 - share)).toFixed(1);
    const part = tripAt(share);
    const index = TRIP.indexOf(part);
    element.querySelector('.as-water').style.opacity = index === 0 || index >= 3 ? 1 : 0;
    element.querySelector('.as-vapour').style.opacity = index === 1 ? 1 : 0;
    element.querySelector('.as-cloud').style.opacity = index === 2 ? 1 : 0;
    setHtml(element.querySelector('.name'), part.name);
    setHtml(element.querySelector('.says'), part.say);
    element.querySelector('[data-step="-1"]').disabled = index === 0;
    setHtml(element.querySelector('[data-step="1"]'), index === TRIP.length - 1 ? 'Go round again' : 'Next step');
    scene.setAttribute('aria-valuenow', String(Math.round(share * 100)));
    scene.setAttribute('aria-valuetext', part.name);
  };
  const glide = to => {
    cancelAnimationFrame(frame);
    if (calm()) { share = to; draw(); return; }
    const from = share;
    const began = performance.now();
    const step = now => {
      const t = clamp((now - began) / 700, 0, 1);
      share = mix(from, to, t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
      draw();
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };
  const STOPS_ON_THE_WAY = [0, 0.2, 0.5, 0.64, 0.85, 1];
  element.querySelector('.choices').addEventListener('click', event => {
    const button = event.target.closest('[data-step]');
    if (!button) return;
    const index = TRIP.indexOf(tripAt(share));
    if (index === TRIP.length - 1 && button.dataset.step === '1') { share = 0; draw(); return; }
    glide(STOPS_ON_THE_WAY[clamp(index + Number(button.dataset.step), 0, STOPS_ON_THE_WAY.length - 1)]);
  });

  /* The drop keeps to the path. It looks only a little ahead and behind, so it can never jump across the picture. */
  const nearest = (event, reach) => {
    const spot = pointIn(scene, event);
    let best = null;
    samples.forEach(([x, y], i) => {
      const along = i / 240;
      if (Math.abs(along - share) > reach) return;
      const far = Math.hypot(x - spot.x, y - spot.y);
      if (!best || far < best.far) best = { along, far };
    });
    return best;
  };
  let held = null;
  scene.addEventListener('mousedown', event => event.preventDefault());        // a mouse near the edge must not scroll the page along
  scene.addEventListener('pointerdown', event => {
    cancelAnimationFrame(frame);
    if (share > 0.985) share = 0;
    held = event.pointerId;
    scene.setPointerCapture(event.pointerId);
    draw();
  });
  scene.addEventListener('pointermove', event => {
    if (held !== event.pointerId) return;
    // A quick finger gets ahead of the drop, so let it catch up along the path, a short stretch at a time.
    for (let i = 0; i < 4; i += 1) { const best = nearest(event, 0.08); if (best.along === share) break; share = best.along; }
    draw();
  });
  for (const name of ['pointerup', 'pointercancel']) scene.addEventListener(name, () => { held = null; });
  scene.addEventListener('keydown', event => {
    const by = { ArrowRight: 0.03, ArrowUp: 0.03, ArrowLeft: -0.03, ArrowDown: -0.03 }[event.key];
    if (!by) return;
    event.preventDefault();
    event.stopPropagation();
    share = clamp(share + by, 0, 1);
    draw();
  });
  draw();
  const fit = () => { if (scene.clientWidth && scene.clientHeight) scene.setAttribute('viewBox', tripView(scene.clientWidth, scene.clientHeight).map(value => value.toFixed(1)).join(' ')); };
  fit();
  const watcher = new ResizeObserver(fit);
  watcher.observe(scene);
  return { destroy() { cancelAnimationFrame(frame); watcher.disconnect(); } };
}

/* ---------- 9. An answer, one part at a time ---------- */

export function explain(element, questions) {
  let now = 0;
  const open = questions.map(() => 0);
  element.innerHTML = `<div class="choices" role="group" aria-label="Question">${questions.map((question, i) => `<button type="button" data-question="${i}">${question.name}</button>`).join('')}</div><p class="ask-it"></p><ol class="parts"></ol><button type="button" class="button main"></button>`;
  const button = element.querySelector('.button.main');
  const draw = () => {
    const question = questions[now];
    element.querySelectorAll('[data-question]').forEach((other, i) => other.setAttribute('aria-pressed', String(i === now)));
    setHtml(element.querySelector('.ask-it'), question.ask);
    setHtml(element.querySelector('.parts'), question.parts.map(([clue, words], i) => `<li class="${i < open[now] ? 'is-open' : ''}">${i < open[now] ? `<span class="words">${words}</span>` : `<span class="small">${clue}</span>`}</li>`).join(''));
    button.textContent = open[now] < question.parts.length ? (open[now] ? 'Show the next part' : 'Show the first part') : 'Hide the answer';
  };
  element.querySelector('.choices').addEventListener('click', event => { const pick = event.target.closest('[data-question]'); if (pick) { now = Number(pick.dataset.question); draw(); } });
  button.addEventListener('click', () => { open[now] = open[now] < questions[now].parts.length ? open[now] + 1 : 0; draw(); });
  draw();
}

/* ---------- 10. Key words ---------- */

export function words(element, list) {
  element.innerHTML = `<div class="word-list">${list.map(([word], i) => `<button type="button" data-word="${i}" aria-pressed="false">${word}</button>`).join('')}</div><div class="keep meaning rest" aria-live="polite"><p>Its meaning shows here.</p></div>`;
  element.querySelector('.word-list').addEventListener('click', event => {
    const button = event.target.closest('[data-word]');
    if (!button) return;
    element.querySelectorAll('[data-word]').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
    const [word, meaning] = list[Number(button.dataset.word)];
    setHtml(element.querySelector('.meaning'), `<p><b>${word}</b><br>${meaning}</p>`);
  });
}
