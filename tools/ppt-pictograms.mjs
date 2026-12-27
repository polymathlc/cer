// Builds ppt/assets/pictograms.json from the MIT-licensed Phosphor icons.
//   npm pack @phosphor-icons/core && tar xzf phosphor-icons-core-*.tgz
//   node tools/ppt-pictograms.mjs package ppt/assets/pictograms.json
import fs from 'node:fs';
import path from 'node:path';

const GROUPS = {
  Science: 'atom flask test-tube microscope dna magnet magnet-straight lightning battery-full battery-low plug plugs-connected lightbulb lightbulb-filament thermometer thermometer-hot thermometer-cold drop drop-half wind waves fire flame snowflake sun moon planet rocket telescope radioactive biohazard brain heartbeat bone eye ear hand tooth virus pill syringe stethoscope recycle gauge scales timer hourglass speedometer circuitry'.split(' '),
  Nature: 'leaf plant potted-plant tree tree-evergreen tree-palm flower flower-tulip flower-lotus grains carrot acorn cactus clover butterfly bug bug-beetle bird fish fish-simple shrimp cat dog horse cow rabbit paw-print egg feather mountains island cloud cloud-rain cloud-snow cloud-lightning cloud-sun rainbow globe-hemisphere-east globe-hemisphere-west campfire'.split(' '),
  School: 'student graduation-cap chalkboard chalkboard-teacher book book-open books notebook backpack pencil pencil-ruler ruler pen eraser calculator exam certificate medal trophy ranking puzzle-piece palette paint-brush scissors compass-tool globe-stand lectern projector-screen-chart question seal-check star target flag-checkered'.split(' '),
  Mathematics: 'plus minus x divide equals percent pi infinity function sigma math-operations plus-minus not-equals less-than greater-than angle triangle square circle pentagon hexagon cube sphere cylinder polygon chart-bar chart-line-up chart-pie-slice chart-scatter dice-five number-one number-two number-three number-four number-five'.split(' '),
  People: 'user users users-three user-circle person person-simple-walk person-simple-run person-simple-bike person-simple-swim person-arms-spread baby handshake hands-clapping hand-heart hand-pointing thumbs-up thumbs-down smiley smiley-sad smiley-wink smiley-meh chat-circle chat-circle-text chats megaphone'.split(' '),
  Business: 'briefcase buildings building-office storefront factory bank money coins piggy-bank wallet credit-card receipt currency-dollar chart-donut presentation-chart presentation target clipboard-text checks list-checks calendar calendar-check clock envelope phone address-book gavel invoice tag shopping-cart package truck hard-hat key lock shield-check'.split(' '),
  Technology: 'laptop desktop device-mobile device-tablet robot cpu memory hard-drives database cloud-arrow-up wifi-high globe cursor-click keyboard mouse printer camera video-camera microphone headphones speaker-high game-controller code bug gear wrench hammer screwdriver magic-wand sparkle fingerprint qr-code link share-network'.split(' '),
  Places: 'house church mosque hospital castle-turret tent bridge airplane car bus train bicycle boat sailboat traffic-sign map-pin map-trifold compass signpost anchor lighthouse park suitcase fork-knife coffee bowl-food pizza apple-logo cake ice-cream orange cooking-pot'.split(' ').filter(name => name !== 'apple-logo'),
  Signs: 'check check-circle x-circle warning warning-circle info question exclamation-mark prohibit heart star-four sparkle fire arrow-right arrow-left arrow-up arrow-down arrows-clockwise arrows-left-right arrow-fat-right arrow-bend-up-right arrow-u-up-left bell bookmark push-pin crown gift confetti balloon lightning quotes number-circle-one number-circle-two number-circle-three number-circle-four number-circle-five seal'.split(' '),
};

const [, , source, target] = process.argv;
const groups = [];
const missing = [];
for (const [name, names] of Object.entries(GROUPS)) {
  const icons = {};
  for (const icon of names) {
    const file = path.join(source, 'assets/fill', `${icon}-fill.svg`);
    if (!fs.existsSync(file)) { missing.push(icon); continue; }
    const paths = [...fs.readFileSync(file, 'utf8').matchAll(/ d="([^"]+)"/g)].map(match => match[1]);
    icons[icon] = paths.join('');
  }
  groups.push({ name, icons });
}
fs.writeFileSync(target, JSON.stringify({ about: 'Phosphor Icons, https://phosphoricons.com, MIT License, Copyright (c) 2023 Phosphor Icons', size: 256, groups }));
console.log(groups.map(group => `${group.name} ${Object.keys(group.icons).length}`).join(', '), missing.length ? `| not found: ${missing.join(' ')}` : '', fs.statSync(target).size, 'bytes');
