import {FRUITS,GATES,GUARDIANS,SHORES,SAILORS,SIGILS,MOVES,EFFECTS,HZ,KINDS} from './engine.mjs';

export const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
const glyphs={
  sound:'M3 9h4l5-5v16l-5-5H3z M15 8q4 4 0 8 M18 5q7 7 0 14',
  mute:'M3 9h4l5-5v16l-5-5H3z M16 9l6 6m0-6-6 6',
  close:'M5 5l14 14M5 19 19 5',
  pause:'M6 4h4v16H6z M14 4h4v16h-4z',
  go:'M3 12h18 M14 5l7 7-7 7',
  back:'M21 12H3m7 7-7-7 7-7',
  lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  tick:'M3 12l6 6L21 5',
  focus:'M12 1l8 12a8 8 0 1 1-16 0zM8 14q0 4 4 4',
  helm:'M2 12h20M12 2v20M4.5 4.5l15 15m0-15-15 15M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  book:'M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15M5 8l4 1M5 12l4 1',
  chest:'M3 8l3-4h12l3 4v12H3zM3 10h18M10 10v4h4v-4M7 4v6M17 4v6M7 14v6m10-6v6',
  fruit:'M12 8C-1 2 1 22 12 21 23 22 25 2 12 8ZM12 8Q11 3 6 2q0 5 6 6 1-6 6-6M8 12q-1 2 1 4',
  sword:'M6 14 17 3h4v4L10 18zM4 12l8 8M8 16l-5 5M2 20l2 2',
  shield:'M12 2q4 3 9 3c0 9-2 13-9 17C5 18 3 14 3 5q5 0 9-3zM8 12l3 3 5-6',
  sail:'M12 2v15M4 15 10 5v10z M15 6l5 9h-5zM2 18h20l-4 3H6z',
  star:'M12 1l2 8 8 3-8 2-2 9-2-9-8-2 8-3z',
  adjust:'M3 6h7m4 0h7M3 12h3m4 0h11M3 18h11m4 0h3M10 4h4v4h-4zM6 10h4v4H6zM14 16h4v4h-4z',
  spin:'M4 9a8 8 0 0 1 15-2l1 3m-5-1 5 1 1-5M20 15a8 8 0 0 1-15 2l-1-3m5 1-5-1-1 5',
  pearl:'M12 1 22 9l-10 14L2 9z M2 9h20M12 2 8 9l4 13 4-13z',
  wind:'M2 8h11a3 3 0 1 0-3-3M1 12h18a3 3 0 1 0-2-5M3 16h10a3 3 0 1 1-3 3',
  hour:'M5 3h14M5 21h14M7 3v5l10 8v5M17 3v5L7 16v5',
  moon:'M20 16A9 9 0 0 1 8 4a9 9 0 1 0 12 12Z',
  heart:'M12 21C-5 9 5-1 12 7 19-1 29 9 12 21z',
  bolt:'M15 1 4 14h7l-2 9L20 9h-7z'
};
export const icon=k=>`<svg class="tf-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${glyphs[k]}"/></svg>`;
export const button=(action,label,cls='',disabled=false,extra='')=>
  `<button type="button" class="tf-btn ${cls}" data-action="${action}"${disabled?' disabled':''} ${extra}>${label}</button>`;
export const tool=(action,k,name)=>button(action,icon(k),'tf-tool',false,`aria-label="${name}" title="${name}"`);
export const portrait=i=>`<i class="tf-portrait" aria-hidden="true" style="background-position:${i%8*100/7}% ${Math.floor(i/8)*20}%"></i>`;
export const art=(i,j)=>`<i class="tf-art" aria-hidden="true" data-sheet="${Math.floor(i/4)}" style="background-position:${j*100/3}% ${i%4*100/3}%"></i>`;
export const coin=`<i class="tf-coin" aria-hidden="true">B</i>`;
export const mark=`<svg class="tf-mark" aria-hidden="true" viewBox="0 0 94 96">
  <g fill="none" stroke="currentColor"><circle cx="47" cy="48" r="33"/><circle cx="47" cy="48" r="30" stroke-dasharray="1 4"/>
  <path d="M17 18l30 12 30-12-12 30 12 30-30-12-30 12 12-30z"/>
  <path d="M47 1 55 40 93 48 55 56 47 95 39 56 1 48 39 40Z"/></g>
  <path fill="currentColor" d="M47 1 47 48 39 40ZM93 48 47 48 55 40ZM47 95 47 48 55 56ZM1 48 47 48 39 56Z"/>
  <path fill="#123636" stroke="currentColor" stroke-width="2" d="M47 35 57 48 47 61 37 48Z"/><path fill="#94fff7" d="M47 40 52 48 47 56 42 48Z"/></svg>`;
export const rod=`<div class="tf-rod" aria-hidden="true"><i></i>${icon('star')}<i></i></div>`;
export const dragon=i=>i===22||i===25;
export const keys=['Q','E','R','F'];
const relicGlyph=['sword','moon','hour','wind','heart','bolt','star','shield'];
const relicArt=[[26,0],[10,3],[4,0],[5,0],[14,3],[0,1],[21,1],[22,2]];
const nextName=w=>({relic:'Choose relic',refresh:'Study with CER',question:'Answer CER',retry:'Retry shore'})[w.tide.phase]||
  (w.live?'Join class raid':w.hunt.kills?'Next shore':'Begin voyage');
const waiting=w=>w.live&&(!w.raid?.hp||!w.raid.charges);
export function top(w,settings,back=true){
  return `<div class="tf-top">${back?button('back',icon('back')+'<span>Return</span>','tf-plain'):''}
    <div class="tf-spacer"></div><div class="tf-balance" title="Beli balance" aria-label="${w.balance} Beli">${coin}<b data-balance>${w.balance}</b> Beli</div>
    ${tool('sound',settings.sound?'sound':'mute',settings.sound?'Mute sound':'Turn on sound')}
    ${tool('options','adjust','Settings')}${tool('quit','close','Close Poly Fruits')}</div>`;
}
export function dust(){
  return '<div class="tf-dust" aria-hidden="true">'+Array.from({length:30},(_,i)=>
    `<i style="left:${(i*83)%100}%;bottom:${(i*37)%48}%;animation-delay:-${(i*7)%17}s;animation-duration:${7+i%9}s"></i>`).join('')+'</div>';
}
function track(h){
  return `<div class="tf-route" aria-label="${h.kills} of 5 shores complete">${Array.from({length:5},(_,i)=>
    `<i class="${i<h.kills?'tf-done':i===h.kills?'tf-here':''}"></i>`).join('')}</div>`;
}
function admin(w) {
  if(!w.tide.preview)return '';
  return `<div class="tf-admin">${icon('shield')}<div><b>Admin preview</b><span>Students play ${w.tide.published?'Tidefall':'Classic'}</span></div>
    ${button('test','Test setup','tf-slim')}${w.tide.canPublish?button('publish',w.tide.published?'Restore Classic':'Publish to students','tf-slim tf-publish'):''}</div>`;
}
export function home(w,settings){
  const {hunt:h,raid:r,tide:t}=w;
  const label=w.live?(!r?'Awaiting a class raid':r.hp===0?'Class raid complete':!r.charges?'Earn a class attack':nextName(w)):nextName(w);
  const sub=w.live?(r?`${GUARDIANS[r.boss]} · ${r.hp} / ${r.max} HP · ${r.charges} attacks`:'Wait for your teacher to assign a guardian.') :
    t.phase==='refresh'?`All five shores cleared · ${h.extra} / 10 CER answers`:
    `Voyage ${String(h.set).padStart(2,'0')} &nbsp; / &nbsp; Shore ${Math.min(h.kills+1,5)} of 5`;
  const note=waiting(w)?(t.preview?'Reset the private raid in Test setup to play again.':'Your correct class answers earn attacks.'):
    t.phase==='refresh'?'Answer 10 more science questions to sail again, or return tomorrow.':
    t.phase==='question'?'Your victory is saved. Answer the science question to collect your rewards.':
    t.phase==='relic'?'Choose a boon to carry through the rest of your voyage.':
    'Defeat the guardian and answer a CER science question to claim your reward.';
  return `<div class="tf-landing">${dust()}${top(w,settings,false)}
    <div class="tf-port">
      <div class="tf-brand"><div class="tf-crest">${mark}</div>
        <div class="tf-series">Poly Fruits</div>
        <h1>Tidefall</h1>${rod}</div>
      <div class="tf-itinerary"><strong>${sub}</strong>${h&&t.phase!=='refresh'?track(h):''}</div>
      <p class="tf-hook">${note}</p>
      ${button('start',icon('sail')+label+icon('go'),'tf-gold tf-embark',waiting(w))}
      <div class="tf-pair">${button('atlas',icon('fruit')+'Fruits & crew','tf-black')}
      ${button('guide',icon('book')+'Field guide','tf-black')}</div>
      <div class="tf-equipped">${button('atlas',portrait(w.equipped)+`<span>${SAILORS[w.hero]} &nbsp; · &nbsp; ${FRUITS[w.equipped].name}</span>`,'tf-plain')}
      ${button('bag',icon('chest')+(w.lucky?'Free draw × '+w.lucky:'Treasury'),'tf-plain')}</div>
    </div>${admin(w)}</div>`;
}
export function ability(i,j,mastery) {
  const k=FRUITS[i].skills[j], unlocked=mastery>=GATES[j];
  return `<div class="tf-skill ${unlocked?'':'tf-locked'}">
    <div>${art(i,j)}<kbd>${keys[j]}</kbd></div><div>
      <strong>${k.name}</strong>
      <small>${unlocked?`${k.cost||'No'} focus · ${Math.round(k.cd/HZ*100)/100}s`:`${icon('lock')} ${GATES[j]} mastery`}</small>
      <p>${MOVES[k.kind]}${k.effect?' · '+EFFECTS[k.effect]:''}</p></div></div>`;
}
export function ledger(w,i,mode,settings) {
  const f=FRUITS[i],v=w.mastery[i],owned=w.owned.includes(i);
  const {name,color}=window.PolyArt.rarity(i), equipped=i===w.equipped;
  const price=w.prices[i];
  const action=equipped?'Equipped':owned?'Equip '+f.name:w.dropOnly.includes(i)?'Found in hunts or spins':`Buy for ${coin} ${price}`;
  const form=(k,title)=>button('form-'+k,title,'tf-tab',false,`aria-pressed="${mode===k}"`);
  return `<div class="tf-sub">${top(w,settings)}
    <div class="tf-ledger">
      <div class="tf-shelf">
        <div class="tf-row"><h2>Fruit vault</h2><span>${w.owned.length} / ${FRUITS.length}</span></div>
        <div class="tf-cells">${window.PolyArt.order.map(n=>{
          const {name,color}=window.PolyArt.rarity(n);
          const has=w.owned.includes(n);
          return button('fruit-'+n,portrait(n)+(n===w.equipped?icon('tick'):!has?icon('lock'):''),
            'tf-cell',false,`style="--tint:${color}" aria-pressed="${i===n}" title="${FRUITS[n].name} · ${name}" aria-label="${FRUITS[n].name} · ${name} · ${has?'Owned':'Locked'}"`);
        }).join('')}</div>
        <div class="tf-row"><h3>Choose crew</h3></div>
        <div class="tf-crew">${SAILORS.map((name,j)=>button('hero-'+j,portrait(26+j)+'<span>'+name+'</span>',
          'tf-cell',false,`aria-pressed="${j===w.hero}"`)).join('')}</div>
        ${button('bag',icon('chest')+(w.lucky?'Free draw × '+w.lucky:'Treasury & spins'),'tf-plain')}
      </div>
      <div class="tf-display">
        <div class="tf-showcase" data-stage><span>${mark}Loading model…</span></div>
        <div class="tf-tabs">${form('hero','Captain')}${form('fruit','Fruit')}${dragon(i)?form('dragon','Dragon'):''}</div>
        <small>${icon('spin')} Drag to rotate</small>
      </div>
      <div class="tf-sheet">
        <div class="tf-row"><span class="tf-over" style="color:${color}">${name}</span><span>${owned?'Owned':'Uncollected'}</span></div>
        <h2>${f.name}</h2><div class="tf-form">${f.form} &nbsp; · &nbsp; ${f.weapon}</div>
        <div class="tf-meter"><i style="width:${Math.min(100,v/1.8)}%"></i></div>
        <div class="tf-row"><span>${v} mastery</span><span>${GATES.filter(m=>v>=m).length} / 4 skills</span></div>
        <div class="tf-moves">${f.skills.map((_,j)=>ability(i,j,v)).join('')}</div>
        ${button(owned?'equip':'buy',action,'tf-gold',equipped||(!owned&&(price==null||w.balance<price)))}
        ${!owned&&price!=null&&w.balance<price?`<small>Earn ${price-w.balance} more Beli to unlock.</small>`:''}
      </div>
    </div>
  </div>`;
}

export function panel(title,caption,body,cls=''){
  return `<section class="tf-panel ${cls}"><div class="tf-over">${caption}</div><h2>${title}</h2>${rod}${body}</section>`;
}
export function section(w,s,inner){
  return `<div class="tf-sub">${top(w,s)}<div class="tf-center">${inner}</div></div>`;
}
export function bag(w) {
  const complete=!w.ids.some((_,k)=>!w.dropOnly.includes(k)&&!w.owned.includes(k));
  return panel('The treasury','Cargo & rewards',`
    <div class="tf-purse">${art(27,2)}
      <div><h3>${coin} ${w.balance} Beli</h3><p>Earn ${w.reward} Beli per correct live lesson answer. A shore yields 4–10 Beli and a chance of treasure.</p>
      ${w.adjustment?`<p>${w.adjustment} Beli in corrections will be deducted from future earnings.</p>`:''}</div>
    </div>
    ${w.hunt?`<div class="tf-items">${w.hunt.bag.map((it,n)=>`<div>${icon(['pearl','helm','sword','shield','star'][n])}<b>${it.count}</b><small>${esc(it.name)}</small></div>`).join('')}</div>`:
      `<p>Class damage &nbsp; ${w.raid?.damage||0} &nbsp; · &nbsp; Attacks left &nbsp; ${w.raid?.charges||0}</p>`}
    ${w.lucky?`<div class="tf-lucky"><strong>Top scorer · ${w.lucky} free draw${w.lucky===1?'':'s'}</strong><p>${complete?'All market fruits collected. Claim '+w.drawCost+' Beli.':
      'A free market fruit with a '+Math.round(w.luckyOdds.lucky*100)+'% chance of Rare or better.'}</p>${button('lucky','Use free draw','tf-gold')}</div>`:''}
    <div class="tf-pair">${button('atlas','Fruit vault','tf-black')}${button('spin',icon('spin')+'Spin for '+coin+w.drawCost,'tf-gold',w.balance<w.drawCost||w.ids.length===w.owned.length)}</div>
    <p class="tf-fine">Each unowned Mythical has a 1 in ${w.spinRules.denominator} chance per spin. Otherwise, you draw an unowned market fruit while available. A duplicate returns ${w.spinRules.refund} Beli.</p>
    ${w.tide.relics.length?`<h3>Voyage relics</h3><div class="tf-tags">${w.tide.relics.map(i=>`<span>${icon(relicGlyph[i])} ${SIGILS[i][0]}</span>`).join('')}</div>`:''}`);
}
export function guide(w){
  return panel('Field guide','Poly Fruits',`
    <div class="tf-instructions">
      <div>${art(27,0)}<div><h3>Move and aim</h3>Use WASD, arrow keys or the left stick. Click or tap a place to walk there, or an enemy to follow and attack. Hold Shift to aim with your pointer.</div></div>
      <div>${art(26,0)}<div><h3>Break the line</h3>Hold J or the blade for a three-hit combo. Hold Q, E, R, F or 1–4 for techniques. They aim at the nearest foe. Melee restores blue focus.</div></div>
      <div>${art(26,1)}<div><h3>Watch the ground</h3>Move out of red warnings. Press Space or the leap icon to dodge. Green wells heal once below 78% life. Walk over a gold chest (the gold diamond on your map) to refill focus and reset cooldowns. Escape pauses combat. Scroll to zoom.</div></div>
      <div>${art(27,3)}<div><h3>Study between shores</h3>Clear every wave and answer a CER science question. Correct answers give 60 mastery and more relic choices. Other answers give 20 mastery. Skills open at 30, 90 and 180. Relics last one voyage.</div></div>
    </div>
    <p>${w.live?'Each class raid needs one attack from your teacher’s lesson. Correct CER answers deal 105 class damage, other attempts deal 9.':'After five shores, answer ten extra questions to sail again or wait until midnight in Singapore.'}</p>
    <div class="tf-pair">${button('bestiary','Bestiary','tf-black')}${button('home','To harbour','tf-gold')}</div>`,'tf-wide');
}
const tips=[
  'Back away before it snaps.','Dodge the line of fire.','Step past its heavy strike.',
  'Sidestep its rush.','Interrupt its ranged pressure.','Approach between shots.',
  'Watch both claws.','Circle his cannon.','Dodge sideways to clear the charge.',
  'Stay clear of the blade.','Keep moving between blasts.','Escape the storm circles.',
  'Dash past the shield.','Save a dodge for the second phase.'
];
export function bestiary(){
  return panel('Bestiary','Foes of the four shores',`<div class="tf-bestiary">${[...KINDS,...GUARDIANS].map((f,i)=>
    `<div>${portrait(30+i)}<div><b>${f}</b><small>${tips[i]}</small></div></div>`).join('')}</div>
    <p>Swift foes move faster. Gilded foes have extra life. Volatile foes explode when defeated. Frostbound hits slow you, and Leeching hits heal the attacker.</p>
    ${button('guide','Field guide','tf-black')}`,'tf-wide');
}
const select=(key,label,list,value)=>`<label class="tf-toggle">${label}<select data-setting="${key}">${list.map(([id,name])=>
  `<option value="${id}"${id===value?' selected':''}>${name}</option>`).join('')}</select></label>`;
const check=(key,label,on)=>`<label class="tf-toggle">${label}<input type="checkbox" data-setting="${key}" ${on?'checked':''}></label>`;
export function options(s) {
  return panel('Settings','This device',`
    ${select('quality','Graphics',[['auto','Adaptive'],['high','High'],['low','Battery saver'],['map','Tactical 2D']],s.quality)}
    ${check('reduced','Reduce motion',s.reduced)}${check('auto','Swing automatically in melee range',s.auto)}
    ${check('dragon','Use full dragon forms',s.dragon)}
    <p class="tf-fine">These preferences stay on this browser. Sound starts off each time you open the game.</p>
    ${button('back','Done','tf-gold')}`);
}
export function testPanel(w,s){
  const list=values=>[[-1,'Random'],...values.map((n,i)=>[i,n])];
  const t=w.tide;
  return panel('Test setup','Private admin wallet',`
    <p>Only your test progress changes. Students currently play <b>${t.published?'Tidefall':'Classic'}</b>.</p>
    ${select('region','Next new shore',list(SHORES),s.region)}
    ${select('boss','Next new guardian',list(GUARDIANS),s.boss)}
    <p class="tf-fine">${t.phase==='retry'?'A retry keeps its original shore and guardian. Reset the test to start fresh.':'These choices apply to new encounters until you close the preview.'}</p>
    <h3>Reset the test wallet</h3>
    <p>Starter gives you Spark and a lucky draw. Full access unlocks all 104 skills. Each preset includes 500 test Beli.</p>
    <div class="tf-pair">${button('starter','Starter','tf-black')}${button('full','Full access','tf-black')}</div>
    ${button('raid',icon('sword')+'Private raid · 3 test attacks','tf-black')}
    ${button('back','Done','tf-gold')}`);
}
export function confirmAction(type,w,id) {
  const restore=w.tide.published;
  const details={
    starter:['Reset to Starter?','This clears your preview progress and test purchases. Students and your personal wallet are unaffected.','Reset preview'],
    raid:['Start a private raid?','This replaces your test progress with all fruits, a 200 HP guardian and three class attacks. Your live classroom and its scores stay untouched.','Start test raid'],
    full:['Unlock every fruit?','This clears your preview progress and restores all fruits at 180 mastery. Student accounts are unaffected.','Reset preview'],
    publish:restore?['Restore Classic?','This switches students back to Classic on the dashboard and in live lessons. Open battles close on their next access check. Earned Beli, fruit and mastery stay in place.','Yes, restore Classic']:
      ['Publish Tidefall?','This replaces Classic for students on the dashboard and in live lessons. Your preview progress stays private. Students keep their own Beli, fruit and mastery. You can restore Classic here.','Yes, publish to students'],
    spin:['Spin for a fruit?','Spend '+w.drawCost+' Beli on one random fruit. New fruit is equipped immediately. A duplicate returns '+w.spinRules.refund+' Beli.','Spend '+w.drawCost+' Beli'],
    lucky:['Use free draw?','Use one top scorer reward. A new fruit is equipped immediately. If you own the full market, receive '+w.drawCost+' Beli.','Claim reward'],
    buy:['Buy '+FRUITS[id].name+'?','Spend '+w.prices[id]+' Beli to unlock and equip this fruit.','Buy & equip']
  };
  const [title,body,ok]=details[type];
  return panel(title,type==='publish'?'Student access':['full','starter','raid'].includes(type)?'Admin preview':'Treasury',
    `<p>${body}</p><div class="tf-pair">${button('back','Cancel','tf-black')}${button('confirm',ok,'tf-gold')}</div>`);
}

export function science(w,q,content) {
  const extra=q.mode==='refresh';
  return panel(esc(q.topic)||'Science',`CER Science &nbsp; · &nbsp; ${extra?`Extra study ${w.hunt.extra+1} of 10`:
    q.mode==='raid'?'Class raid':`Shore ${w.hunt.kills+1} secured`}`,
    `<div class="pfg-stem">${content.stem(q)||esc(q.stem)}</div>
    <div class="pfg-choices">${content.choices(q)}</div>
    <div class="tf-fine">${extra?'Complete ten answers to start a fresh voyage.':'Answer to claim your reward. You can return to this question later.'}</div>`,'tf-science');
}
export function receipt(w,result,q,content,choice){
  const r=result,correct=r.correct;
  const reward=[];
  const extra=r.mode==='refresh';
  if(r.mastery) reward.push(`${portrait(r.fruit)} +${r.mastery} ${FRUITS[r.fruit].name} mastery`);
  for(const hit of r.hits)reward.push(icon('sword')+hit.damage+' class damage');
  for(const d of r.drops){
    reward.push(coin+'+'+d.beli+' Beli');
    if(d.item!=null)reward.push(icon('chest')+esc(w.hunt.bag[d.item].name));
    if(d.fruit!=null)reward.push(portrait(d.fruit)+'New '+FRUITS[d.fruit].name);
    if(d.duplicate!=null)reward.push('Duplicate '+FRUITS[d.duplicate].name+' converted');
  }
  if(extra)reward.push(w.hunt.kills===5?`${w.hunt.extra} / 10 extra answers`:'New voyage unlocked');
  const unlock=!extra&&FRUITS[r.fruit].skills.filter((_,i)=>GATES[i]>w.mastery[r.fruit]-r.mastery&&GATES[i]<=w.mastery[r.fruit]);
  const next=w.tide.phase==='relic'?'Choose relic':extra&&w.hunt.kills===5?'Next question':'To harbour';
  return panel(correct?'Correct!':'Review the answer','CER Science · '+esc(q.topic),`
    <div class="tf-review">
      ${!correct?`<p>You chose option ${choice+1}.</p>`:''}
      <div><b>Correct answer</b><div>${esc(r.solution)}</div>${content.picture(q,r.key)}</div>
      ${r.explain?`<p>${esc(r.explain)}</p>`:''}
    </div>
    <div class="tf-tags">${reward.map(text=>`<span>${text}</span>`).join('')}</div>
    ${unlock?.length?`<p class="tf-unlock">Skill unlocked &nbsp; · &nbsp; ${unlock.map(k=>k.name).join(' & ')}</p>`:''}
    ${r.clear?`<small>${r.clear.kills} defeated &nbsp; · &nbsp; ${Math.ceil(r.clear.ticks/HZ)} seconds &nbsp; · &nbsp; ${r.clear.hp} life remaining</small>`:''}
    ${button('continue',next+icon('go'),'tf-gold')}`,'tf-result');
}
export function relics(w) {
  return panel('Choose a relic','Shore '+w.hunt.kills+' complete',`<p>Carry one blessing to every remaining shore of this voyage.</p>
    <div class="tf-cards">${w.tide.offers.map(i=>button('relic-'+i,art(...relicArt[i])+`<h3>${SIGILS[i][0]}</h3>
      <span>${SIGILS[i][1]}</span>${icon(relicGlyph[i])}`,'tf-card')).join('')}</div>
    <div class="tf-fine">${w.tide.offers.length===3?'Your correct answer earned an extra choice.':'Correct answers earn an extra choice.'}</div>`,'tf-wide');
}
export function reveal(w,won){
  const i=won?.fruit;
  return panel(i==null?'Beli claimed':FRUITS[i].name,won?.duplicate?'Duplicate':i==null?'Market complete':'New fruit equipped',`
    <div class="tf-reveal">${i==null?art(27,1):portrait(i)}</div>
    <p>${i==null?'+'+w.drawCost+' Beli':won.duplicate?'You own this fruit. '+won.refund+' Beli returned.':FRUITS[i].form+' · '+window.PolyArt.rarity(i).name}</p>
    ${button(i==null?'home':'atlas',i==null?'To harbour':'Inspect fruit','tf-gold')}`);
}
export function shoreCard(spec,paused=false) {
  const i=spec.fruit;
  return panel(paused?'Battle paused':SHORES[spec.region],spec.raid?'Class raid':`Voyage ${spec.set} &nbsp; · &nbsp; Shore ${spec.round} / 5`,
    `<div class="tf-vs">${portrait(26+spec.hero)}<div><strong>${FRUITS[i].name}</strong>${icon('sword')}<strong>${GUARDIANS[spec.boss]}</strong></div>${portrait(36+spec.boss)}</div>
    <p>Move with WASD or the left stick. Hold J to attack. Dodge red warnings with Space. Tap an enemy to chase it.</p>
    <div class="tf-hints">${FRUITS[i].skills.map((k,j)=>spec.mastery<GATES[j]?'':`<span><kbd>${keys[j]}</kbd> ${k.name}</span>`).join('')}</div>
    <div class="tf-pair">${button('abandon','Leave shore','tf-black')}${button('resume',paused?'Resume':'Fight','tf-gold')}</div>`,'tf-ready');
}
