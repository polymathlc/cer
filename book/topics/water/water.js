/* =====================================================================
   WATER AND ITS THREE STATES, P5 Science.

   The notes are Polymath's own (concepts/p5/water-cycle/notes.json) in the
   words Zhi Kai chose for his video: definite and indefinite shape and
   volume; steam, or water vapour; water gains heat or loses heat; the
   temperature stays constant. Keep to those words.
   (interactive-textbook/water-states is a published textbook, word for
   word. Nothing from it belongs here.)

   A page: { id, title, kind: 'notes' | 'app' | 'video', html, mount(element) }
     toc: false   leave it off the printed contents page
     bare: true   no heading line or page number (a page that is all picture)
   Pages are bound in this order. Keep an even number, so that the next
   topic also starts on a left-hand page.
   ===================================================================== */
import * as apps from './apps.js?v=1.0.1';
import { film } from '../../film.js?v=1.0.1';

const media = name => new URL(`media/${name}`, import.meta.url).href;

export const water = {
  id: 'water',
  title: 'Water and its three states',
  level: 'P5 Science',
  cover: media('ice.jpg'),
  pages: [
    {
      id: 'start', kind: 'notes', bare: true, title: 'Chapter opening', toc: false,
      html: `<div class="opener"><img src="${media('frost.jpg')}" alt="Ice crystals spreading over cold water">
        <div class="words"><p>P5 Science</p><h2>Water and its three states</h2><p>Ice, water and water vapour are all the same substance. When it gains heat or loses heat, it changes its state.</p></div></div>`
    },
    {
      id: 'three-states', kind: 'app', title: 'Three states of water',
      html: `<h2>Three states of water</h2>
        <p>The ice in your drink, the water from the tap and the water vapour in the air around you are all <b>water</b>. Only the <b>state</b> is different.</p>
        <div class="play grow" data-hold id="jar"></div>`,
      mount: element => apps.jar(element.querySelector('#jar'))
    },

    {
      id: 'shape-and-volume', kind: 'notes', title: 'Definite or indefinite?',
      html: `<h2>Definite or indefinite?</h2>
        <p>Pour a glass of water into a bowl. Its shape changes, but you still have the same amount of water.</p>
        <table><thead><tr><th>State</th><th>Shape</th><th>Volume</th></tr></thead><tbody>
          <tr><th>Solid<br><span class="small">ice</span></th><td><b>Definite.</b> It keeps its own shape.</td><td><b>Definite</b></td></tr>
          <tr><th>Liquid<br><span class="small">water</span></th><td><b>Indefinite.</b> It takes the shape of its container.</td><td><b>Definite</b></td></tr>
          <tr><th>Gas<br><span class="small one-line">water vapour</span></th><td><b>Indefinite.</b> It fills its container.</td><td><b>Indefinite</b></td></tr>
        </tbody></table>
        <figure class="picture grow strip"><img src="${media('ice-close.jpg')}" alt="Blocks of ice on a wet surface"></figure>
        <div class="keep"><p><b>Definite</b> means it stays the same. <b>Indefinite</b> means it can change.</p></div>`
    },
    {
      id: 'containers', kind: 'app', title: 'Change the container', toc: false,
      html: `<h2>Change the container</h2>
        <p>Choose a state, then move it from one container to another. What stays the same?</p>
        <div class="play grow" data-hold id="containers"></div>`,
      mount: element => apps.containers(element.querySelector('#containers'))
    },

    {
      id: 'heat', kind: 'notes', title: 'Gaining and losing heat',
      html: `<h2>Gaining and losing heat</h2>
        <p>Water changes its state when it <b>gains heat</b> or <b>loses heat</b>.</p>
        <div class="two-ways">
          <div class="way gains"><h3>Gains heat</h3><p><b>Melting</b><br>ice to water</p><p><b>Boiling</b> and <b>evaporation</b><br>water to water vapour</p></div>
          <div class="way loses"><h3>Loses heat</h3><p><b>Freezing</b><br>water to ice</p><p><b>Condensation</b><br>water vapour to water</p></div>
        </div>
        <p>Heat flows from a <b>hotter</b> place to a <b>colder</b> place. An ice cube melts on your palm because it gains heat from your warmer hand.</p>
        <figure class="picture grow strip"><img src="${media('freezing.jpg')}" alt="Ice spreading across water as it freezes"></figure>
        <div class="keep"><p>A change of state is <b>reversible</b>. Water from melted ice can freeze into ice again.</p></div>`
    },
    {
      id: 'changes', kind: 'app', title: 'Name every change', toc: false,
      html: `<h2>Name every change</h2>
        <p>Start with ice. Make it gain heat or lose heat, and see what each change is called.</p>
        <div class="play grow" data-hold id="changes"></div>`,
      mount: element => apps.changes(element.querySelector('#changes'))
    },

    {
      id: 'temperatures', kind: 'notes', title: 'Three temperatures to know',
      html: `<h2>Three temperatures to know</h2>
        <div class="degrees">
          <div><strong>0°C</strong><span><b>Melting point</b> of ice</span></div>
          <div><strong>0°C</strong><span><b>Freezing point</b> of water</span></div>
          <div><strong>100°C</strong><span><b>Boiling point</b> of water</span></div>
        </div>
        <figure class="picture grow"><img src="${media('beaker.jpg')}" alt="Ice melting in a beaker on a hot plate" style="object-position: 50% 62%"></figure>
        <p>While ice melts, it is still <span class="gain"><b>gaining heat</b></span>, yet its <b>temperature stays constant</b> at 0°C. The heat gained is used to change its state. The same happens at 100°C while water boils.</p>
        <p>While water freezes, it is <span class="lose"><b>losing heat</b></span>, yet its temperature stays constant at 0°C.</p>`
    },
    {
      id: 'graph', kind: 'app', title: 'Heat the ice', toc: false,
      html: `<h2>Heat the ice</h2>
        <p>Drag along the graph to let the ice gain heat. Where does the line go flat?</p>
        <div class="play grow" data-hold id="graph"></div>`,
      mount: element => apps.graph(element.querySelector('#graph'))
    },

    {
      id: 'film', kind: 'video', title: 'Watch it happen',
      html: `<h2>Watch it happen</h2>
        <div class="film" data-hold id="film"></div>
        <p>Tap a moment to go straight to it. The molecules in it are extra for P5.</p>
        <div class="moments" id="moments"></div>`,
      mount: element => film(element.querySelector('#film'), {
        source: media('water-and-its-three-states.mp4'), poster: media('film-poster.jpg'), title: 'Water and its three states', length: '2:54',
        moments: element.querySelector('#moments'),
        list: [[13.7, 'Three states'], [31.7, 'Ice melts'], [68.7, 'Water boils'], [92.7, 'Steam and mist'], [105.7, 'It condenses'], [112.7, 'Water freezes'], [122.9, 'It evaporates'], [132.7, 'The water cycle']]
      })
    },
    {
      id: 'mist', kind: 'app', title: 'The steam you cannot see',
      html: `<h2>The steam you cannot see</h2>
        <p><b>Steam, or water vapour,</b> is an invisible gas. So what is the white mist above a kettle? Tap the letters.</p>
        <div class="kettle" id="kettle"></div>
        <div class="keep rest"><p>If you can see it, it is not water vapour. Clouds and mist are made of <b>tiny water droplets</b>, which are liquid.</p></div>`,
      mount: element => apps.kettle(element.querySelector('#kettle'), media('kettle.jpg'))
    },

    {
      id: 'boiling-evaporation', kind: 'notes', title: 'Boiling and evaporation',
      html: `<h2>Boiling and evaporation</h2>
        <p>In both, water <span class="gain"><b>gains heat</b></span> and changes into water vapour. They happen in different ways.</p>
        <table><thead><tr><th></th><th>Boiling</th><th>Evaporation</th></tr></thead><tbody>
          <tr><th>When</th><td>Only at <b>100°C</b></td><td>At <b>any temperature</b></td></tr>
          <tr><th>Where</th><td><b>Throughout</b> the water</td><td>Only at the <b>surface</b></td></tr>
          <tr><th>Bubbles</th><td>Yes, of water vapour</td><td>No</td></tr>
          <tr><th>Speed</th><td>Fast</td><td>Slow</td></tr>
        </tbody></table>
        <figure class="picture grow strip"><img src="${media('boiling.jpg')}" alt="Bubbles of water vapour all through boiling water" style="object-position: 50% 40%"></figure>
        <div class="keep"><p><b>Evaporation causes cooling.</b> Water on your skin gains heat from your skin and evaporates. Your skin loses heat, so it feels cool.</p></div>`
    },
    {
      id: 'faster', kind: 'app', title: 'Dry the towel faster', toc: false,
      html: `<h2>Dry the towel faster</h2>
        <p>Both towels hold the same amount of water. Change something for towel B, then start.</p>
        <div class="play grow" data-hold id="towels"></div>`,
      mount: element => apps.towels(element.querySelector('#towels'))
    },

    {
      id: 'condensation', kind: 'notes', title: 'Condensation',
      html: `<h2>Condensation</h2>
        <figure class="picture grow"><img src="${media('droplets.jpg')}" alt="Water droplets on a cold surface"></figure>
        <p>Water vapour touches a cooler surface, <span class="lose"><b>loses heat</b></span> and <b>condenses</b> into tiny water droplets.</p>
        <h3>Say three things in your answer</h3>
        <ol class="numbered">
          <li>Where the <b>water vapour</b> comes from.</li>
          <li>The <b>cooler surface</b> it touches.</li>
          <li>It <b>loses heat and condenses</b> into tiny water droplets.</li>
        </ol>
        <p class="small">A cold glass does not leak. The droplets come from water vapour in the air around it.</p>`
    },
    {
      id: 'glass', kind: 'app', title: 'Which side gets wet?', toc: false,
      html: `<h2>Which side gets wet?</h2>
        <p>The air in this room is at 30°C. Change the temperature of the drink and look for the droplets.</p>
        <div class="play grow" data-hold id="glass"></div>`,
      mount: element => apps.glass(element.querySelector('#glass'))
    },

    {
      id: 'water-cycle', kind: 'notes', title: 'The water cycle',
      html: `<h2>The water cycle</h2>
        <figure class="picture grow"><img src="${media('cycle.jpg')}" alt="Model of a coast with sea, a river, mountains and clouds" style="object-position: 72% 30%"></figure>
        <ol class="numbered">
          <li>Water in seas and rivers <span class="gain"><b>gains heat</b></span> from the Sun and <b>evaporates</b>.</li>
          <li>The water vapour rises. The air up there is cooler, so it <span class="lose"><b>loses heat</b></span> and <b>condenses</b> into tiny water droplets. They form clouds.</li>
          <li>The droplets join, grow heavier and fall as <b>rain</b>.</li>
        </ol>
        <div class="keep"><p>The water cycle gives living things a <b>continuous supply of fresh water</b>. We must still conserve water and keep it clean.</p></div>`
    },
    {
      id: 'round-trip', kind: 'app', title: 'Follow one drop', toc: false,
      html: `<h2>Follow one drop</h2>
        <p>Drag the drop along the path, from the sea and all the way back.</p>
        <div class="trip" data-hold id="trip"></div>`,
      mount: element => apps.trip(element.querySelector('#trip'), media('cycle.jpg'))
    },

    {
      id: 'explain', kind: 'app', title: 'Explain it in full',
      html: `<h2>Explain it in full</h2>
        <p>Say your answer aloud first. Then open it one part at a time.</p>
        <div class="explain grow" id="explain"></div>`,
      mount: element => apps.explain(element.querySelector('#explain'), [
        {
          name: 'Cold glass',
          ask: 'A glass of iced water is left on a table. After a while, water droplets form on the outer surface of the glass. Why?',
          parts: [
            ['Where is the water vapour from?', 'Water vapour in the <b>surrounding air</b>'],
            ['What does it touch?', 'touches the <b>cooler outer surface</b> of the glass,'],
            ['What happens to it?', '<b>loses heat and condenses</b> into tiny water droplets.']
          ]
        },
        {
          name: 'Wet towel',
          ask: 'Two identical wet towels hang side by side. One is folded in half and one is spread out. Why does the one that is spread out dry first?',
          parts: [
            ['What is different?', 'The towel that is spread out has a <b>larger exposed surface area</b>'],
            ['In contact with what?', 'in contact with the <b>surrounding air</b>,'],
            ['So what happens?', 'so the water in it <b>evaporates faster</b>.']
          ]
        }
      ])
    },
    {
      id: 'words', kind: 'app', title: 'Key words',
      html: `<h2>Key words</h2>
        <p>What does each word mean? Say it, then tap the word to check.</p>
        <div class="words-page grow" id="words"></div>`,
      mount: element => apps.words(element.querySelector('#words'), [
        ['Melting', 'The change from ice to water when ice gains heat.'],
        ['Freezing', 'The change from water to ice when water loses heat.'],
        ['Boiling', 'Water changing into water vapour at 100°C, with bubbles forming throughout the water.'],
        ['Evaporation', 'Water changing into water vapour at its surface, at any temperature.'],
        ['Condensation', 'The change from water vapour to water when water vapour loses heat.'],
        ['Water vapour', 'Water as a gas. It is also called steam. It cannot be seen.'],
        ['Definite volume', 'The amount of space it takes up stays the same, whatever container it is in.'],
        ['Exposed surface area', 'The area of water that is in contact with the surrounding air.'],
        ['Humidity', 'The amount of water vapour in the air.'],
        ['Water cycle', 'The continuous movement of water between the Earth’s surface and the air.']
      ])
    },

    {
      id: 'one-page', kind: 'notes', title: 'The chapter on one page',
      html: `<h2>The chapter on one page</h2>
        <dl class="recap">
          <div><dt>Three states</dt><dd>Solid (ice), liquid (water), gas (water vapour).</dd></div>
          <div><dt class="gain">Gains heat</dt><dd>Melting, boiling, evaporation.</dd></div>
          <div><dt class="lose">Loses heat</dt><dd>Freezing, condensation.</dd></div>
          <div><dt>Constant</dt><dd>Temperature stays at 0°C while ice melts or water freezes, and at 100°C while water boils.</dd></div>
          <div><dt>Evaporates faster</dt><dd>Higher temperature, stronger wind, larger exposed surface area, lower humidity.</dd></div>
          <div><dt>Condenses</dt><dd>Water vapour touches a cooler surface, loses heat and becomes tiny water droplets.</dd></div>
          <div><dt>Water cycle</dt><dd>Evaporation, condensation, rain. A continuous supply of fresh water.</dd></div>
        </dl>`
    },
    {
      id: 'finish', kind: 'notes', title: 'Before you close the book', toc: false,
      html: `<h2>Before you close the book</h2>
        <p>Ask somebody at home to listen. Can you explain these without turning back?</p>
        <ol class="numbered roomy">
          <li>Why does the temperature stay constant while ice melts?</li>
          <li>Why can you see mist, but not water vapour?</li>
          <li>Why does a wet floor dry faster under a fan?</li>
          <li>Where do the droplets on a cold can come from?</li>
          <li>How does water from the sea become rain?</li>
        </ol>
        <p class="rest"><a class="more" href="../concepts/p5/water-cycle/">More practice on this topic</a></p>`
    }
  ]
};
