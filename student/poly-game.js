/* Daily hunts and charged class battles. All decisions and loot settle on the service. */
(function (win) {
  'use strict';

  // Four techniques for each fruit, in server order.
  const fruit = [
    ['Spark',   'Volt Jab',     'Arc Step',       'Coil Shield',    'Thunder Crown'],
    ['Foam',    'Bubble Pop',   'Jet Stream',     'Pearl Veil',     'Tidal Palace'],
    ['Briar',   'Thorn Flick',  'Root Snare',     'Bramble Guard',  'Wildwood Rush'],
    ['Cinder',  'Fire Snap',    'Ember Volley',   'Ash Cloak',      'Inferno Ring'],
    ['Quartz',  'Gem Shard',    'Crystal Lance',  'Geode Shell',    'Diamond Rift'],
    ['Gale',    'Wind Cut',     'Kite Dash',      'Slipstream',     'Sky Cyclone'],
    ['Reef',    'Coral Pike',   'Surge Kick',     'Shell Wall',     'Lagoon Crush'],
    ['Mango',   'Seed Shot',    'Juice Burst',    'Sun Ripen',      'Golden Harvest'],
    ['Moth',    'Dust Flap',    'Silk Bind',      'Cocoon Dance',   'Moon Swarm'],
    ['Echo',    'Ping Strike',  'Twin Pulse',     'Sound Barrier',  'Sonic Boom'],
    ['Frost',   'Ice Dart',     'Glacier Glide',  'Snow Shelter',   'Polar Night'],
    ['Dune',    'Sand Jab',     'Dust Devil',     'Mirage Twist',   'Buried City'],
    ['Forge',   'Iron Tap',     'Anvil Drop',     'Molten Armour',  'Titan Hammer'],
    ['Comet',   'Star Fleck',   'Meteor Dive',    'Orbit Guard',    'Cosmic Crash'],
    ['Lotus',   'Petal Cut',    'Blossom Spin',   'Spring Water',   'Sacred Bloom'],
    ['Tempest', 'Rain Needle',  'Squall Lunge',   'Storm Eye',      'Sky Splitter'],
    ['Prism',   'Light Beam',   'Spectrum Rush',  'Mirror Dance',   'Rainbow Flare'],
    ['Vortex',  'Spiral Slice', 'Gravity Well',   'Void Step',      'Event Horizon'],
    ['Aurora',  'Glow Arrow',   'Ribbon Wave',    'Northern Light', 'Dawn Chorus'],
    ['Kraken',  'Ink Jet',      'Tentacle Slam',  'Deep Dive',      'Trench Terror'],
    ['Phoenix', 'Feather Dart', 'Blazing Wings',  'Rebirth',        'Solar Flight'],
    ['Nova',    'Plasma Bolt',  'Starfall',       'Solar Halo',     'Galaxy Burst'],
    ['Nidhogg', 'Fang Strike',  'Wing Tempest',   'Scale Guard',    'Worldroot Roar'],
    ['Imu',     'Ink Needle',   'Black Tide',     'Shadow Mantle',  'Total Eclipse'],
    ['Gear 5 Rubber','Coil Punch','Bounce Barrage','Spring Guard','Sky Rebound'],
    ['Dragon','Jade Fang','Dragon Breath','Scale Wall','Heavenly Torrent']
  ];
  const gates = [0,30,90,180];
  const power = (i,j) => [15,24,33,48][j] + (i*7+j*3)%6 + ([22,23,24].includes(i)?10:i===25?6:0);
  const glyph = {
    helm:'M12 2v20M2 12h20M5 5l14 14M5 19 19 5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    fight:'M3 3l5 1 12 12-4 4L4 8zM14 18l6-6M17 17l5 5M14 8l4-4 4-1-1 5-4 4M3 21l6-6M4 13l7 7',
    shop:'M5 10v11h14V10M2 9l3-6h14l3 6c0 4-5 4-5 1-1 3-4 3-5 0-1 3-4 3-5 0-1 3-5 3-5-1M10 21v-6h4v6',
    hero:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2c0-7 16-7 16 0v2z',
    close:'M6 6l12 12M18 6 6 18', left:'M15 5l-7 7 7 7', right:'M9 5l7 7-7 7',
    dice:'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3M8 8v.6M16 16v.6M12 12v.6M8 16v.6M16 8v.6',
    lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 15v2'
  };
  function icon(key) {
    return '<svg class="pfg-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="'+glyph[key]+'"/></svg>';
  }
  const coin = '<span class="pfg-coin" aria-hidden="true">B</span>';
  const disabled = yes => yes ? ' disabled' : '';
  function button(action,label,cls='',off=false,extra='') {
    return '<button type="button" class="'+cls+'" data-do="'+action+'"'+disabled(off)+' '+extra+'>'+label+'</button>';
  }
  function bar(value,max) {
    return '<div class="pfg-track"><i style="width:'+Math.min(100,value*100/max)+'%"></i></div>';
  }
  const percent = p => Math.round((p || 0) * 100) + '%';
  const tier = i => win.PolyArt.rarity(i).name;
  // A small coloured label with stars, so the rarity reads at a glance.
  const pill = i => {
    const r=win.PolyArt.rarity(i);
    return '<span class="pfg-rarity" data-rarity="'+r.key+'"><i aria-hidden="true">'+'★'.repeat(r.stars)+'</i>'+r.name+'</span>';
  };
  // A one-time card that celebrates a newly gained fruit in its rarity colour.
  function revealCard(id) {
    if(id==null||!fruit[id])return '';
    const r=win.PolyArt.rarity(id);
    return '<div class="pfg-new" data-rarity="'+r.key+'" role="status"><span class="pfg-burst" aria-hidden="true"></span>'+
      win.PolyArt.badge(id)+'<span><small>New '+r.name+' fruit!</small><b>'+fruit[id][0]+'</b>'+pill(id)+'</span></div>';
  }
  function luckyHello(w) {
    return 'Top scorer! You have '+(w.lucky>1?w.lucky+' free lucky draws':'a free lucky draw')+' waiting.';
  }
  // The daily top scorer's prize: a free draw with twice the normal chance of a Rare or better.
  function luckyPanel(w,confirm,busy) {
    if (!(w.lucky > 0)) return '';
    const odds = w.luckyOdds || {normal:0,lucky:0};
    const complete = !w.ids.some((_,k)=>![22,23,24].includes(k)&&!w.owned.includes(k));
    const last = (w.luckyDays||[]).slice(-1)[0];
    const when = last ? new Date(last+'T00:00:00+08:00').toLocaleDateString('en-SG',{weekday:'short',day:'numeric',month:'short',timeZone:'Asia/Singapore'}) : '';
    const words = complete ? 'You own every market fruit, so this draw pays '+w.drawCost+' Beli instead.' :
      'Rare or better: <b>'+percent(odds.lucky)+'</b> (normal draw '+percent(odds.normal)+'). Free, and equipped immediately.';
    return '<div class="pfg-lucky" role="group" aria-label="Lucky draw">'+
      '<div class="pfg-row"><strong>'+icon('dice')+' Lucky draw'+(w.lucky>1?' × '+w.lucky:'')+'</strong><span>Top scorer'+(when?' · '+when:'')+'</span></div>'+
      '<small>'+words+'</small><div class="pfg-luckybtns">'+
      (confirm==='lucky' ? button('yes',complete?'Claim '+w.drawCost+' Beli':'Draw now','pfg-gold',busy)+button('cancel','Cancel','',busy) :
        button('lucky',complete?'Claim '+w.drawCost+' Beli':'Use free lucky draw','pfg-gold',busy))+'</div></div>';
  }
  const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  // A /cer bank question arrives as data (functions/poly-cer-rich.js): lines
  // of text runs, diagrams, data tables and picture options, drawn here with
  // every word escaped. Only https and inline picture data become an image,
  // and only plain colour values reach a table cell.
  const attr=s=>esc(s).replaceAll('"','&quot;').replaceAll("'",'&#39;');
  const safeSrc=s=>typeof s==='string'&&(/^https:\/\/[^\s"'<>\\]+$/.test(s)||
    /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(s))?s:'';
  const safeColour=c=>typeof c==='string'&&/^(?:#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i.test(c)?c:'';
  const marks={b:'b',i:'i',u:'u',sub:'sub',sup:'sup'};
  function run(r) {
    if(r?.img){const src=safeSrc(r.img);return src?'<img class="pfg-inline" src="'+attr(src)+'" alt="" loading="lazy">':'';}
    let html=esc(r?.x);
    for(const f of String(r?.f||'').split(' ').reverse())if(marks[f])html='<'+marks[f]+'>'+html+'</'+marks[f]+'>';
    return html;
  }
  const lines=rows=>(Array.isArray(rows)?rows:[]).map(row=>(Array.isArray(row)?row:[]).map(run).join('')).join('<br>');
  function figure(p) {
    const src=safeSrc(p.src);
    if(!src)return '';
    const w=Number(p.w)>0&&Number(p.w)<1?' style="max-width:'+Math.round(p.w*100)+'%"':'';
    return '<figure class="pfg-fig"><button type="button" class="pfg-zoom" data-zoom aria-label="Enlarge picture">'+
      '<img src="'+attr(src)+'" alt="'+attr(p.caption||'Diagram')+'"'+w+'></button>'+
      (p.caption?'<figcaption>'+esc(p.caption)+'</figcaption>':'')+'</figure>';
  }
  function table(p) {
    return '<div class="pfg-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="pfg-table"><tbody>'+
      (p.rows||[]).map(row=>'<tr>'+(row||[]).map(c=>{
        const span=(c.rs>1?' rowspan="'+Math.min(24,c.rs|0)+'"':'')+(c.cs>1?' colspan="'+Math.min(10,c.cs|0)+'"':'');
        const bg=safeColour(c.bg),fg=safeColour(c.fg),al=['left','center','right'].includes(c.al)?c.al:'';
        const style=(bg?'background:'+bg+';':'')+(fg?'color:'+fg+';':'')+(al?'text-align:'+al+';':'')+(c.b?'font-weight:800;':'');
        return '<td'+span+(style?' style="'+attr(style)+'"':'')+'>'+lines(c.lines)+'</td>';
      }).join('')+'</tr>').join('')+'</tbody></table></div>';
  }
  function part(p) {
    if(p?.t==='text')return '<div class="pfg-text">'+lines(p.lines)+'</div>';
    if(p?.t==='img')return figure(p);
    if(p?.t==='table')return table(p);
    if(p?.t==='box')return '<div class="pfg-box"><b>'+esc(p.title)+'</b><div>'+lines(p.lines)+'</div></div>';
    return '';
  }
  function choices(q,busy=false) {
    const rich=q.rich, grid=rich?.grid;
    const cols=grid&&Array.isArray(grid.head)&&grid.rows?.length===q.options.length?grid.head.length:0;
    const cells=list=>'<span class="pfg-cells" style="--n:'+cols+'">'+list.map(c=>'<span>'+esc(c)+'</span>').join('')+'</span>';
    return (cols?'<div class="pfg-ohead" aria-hidden="true"><span class="pfg-number"></span>'+cells(grid.head)+'</div>':'')+
      q.options.map((choice,k)=>button('answer-'+k,'<span class="pfg-number">'+(k+1)+'</span>'+
        (cols?cells(grid.rows[k]||[]):'<span>'+(rich?.options?.[k]?lines(rich.options[k]):esc(choice))+'</span>'),
        rich?'pfg-rich':'',busy,cols?'aria-label="'+attr('Option '+(k+1)+': '+choice)+'"':'')).join('');
  }
  // Classic and Tidefall deliberately share one CER screen, including the
  // game header, topic, move, zoomable figures, options, back button and mark.
  function navigation(w,tab,busy=false) {
    const tabs = [['fight','Battle'],['shop','Fruits'],['hero','Crew']];
    return '<div class="pfg-title">'+win.PolyArt.wordmark('game')+'</div><div class="pfg-nav">'+
      tabs.map(([k,name])=>button(k,icon(k)+name,'',busy,'aria-pressed="'+(k===tab||(k==='shop'&&tab==='reels'))+'"')).join('')+
      '</div><div class="pfg-cash">'+coin+w.balance+' Beli</div>'+button('close',icon('close'),'pfg-close',false,'aria-label="Close Poly Fruits"');
  }
  function quiz(w,q,busy=false) {
    const extra=q.mode==='refresh', n=w.hunt?.extra||0;
    const parts=content.stem(q);
    return '<div class="pfg-question"><div class="pfg-row"><strong>'+esc(q.topic)+'</strong><span>CER Science</span></div>'+
      '<small>'+(extra?'New set · Question '+(n+1)+' of 10':fruit[w.tide?.fruit??w.equipped][q.move+1]+' · Correct ×3 / Incorrect ×¼')+'</small>'+
      (parts?'<div class="pfg-stem" tabindex="-1">'+parts+'</div>':'<h3 tabindex="-1">'+esc(q.stem)+'</h3>')+
      '<div class="pfg-choices">'+choices(q,busy)+'</div>'+button('back','Back to battle','',busy)+'</div>';
  }
  // Keep the verdict at the top, including during the attack and counter.
  // For a picture choice keep the actual option next to its number.
  function verdict(feedback) {
    if(!feedback)return '';
    const {correct,solution,explain,mode,picture,choice}=feedback;
    return '<div class="pfg-result" data-correct="'+correct+'" role="status" aria-atomic="true" tabindex="-1">'+
      '<div class="pfg-grade"><strong>'+(correct?'✓ Correct!':'✕ Wrong')+'</strong>'+
      (mode==='refresh'?'':(correct?'3× damage':'¼ damage'))+'</div>'+
      '<div>'+(correct?'':'You chose option '+(choice+1)+'. Correct answer · ')+esc(solution)+
      (picture?'<div class="pfg-answer-art">'+picture+'</div>':'')+
      (explain?'<small>'+esc(explain)+'</small>':'')+'</div></div>';
  }
  const content = {
    navigation, quiz, verdict, button, zoomPicture,
    stem(q) { return Array.isArray(q.rich?.parts) ? q.rich.parts.map(part).join('') : ''; },
    picture(q,k) {
      const rows=q.rich?.options?.[k];
      return rows?.some(row=>row.some(part=>part.img)) ? lines(rows) : '';
    }
  };
  function zoomPicture(target) {
    const zoom=target.closest('[data-zoom]');
    if(!zoom)return false;
    const big=zoom.closest('.pfg-fig').classList.toggle('pfg-big');
    zoom.setAttribute('aria-label',big?'Shrink picture':'Enlarge picture');
    return true;
  }
  // Keep the existing page and the old service fully interoperable. No new
  // renderer, fonts, imagery or sound are requested without a server grant.
  const source=document.currentScript?.src || document.baseURI;
  function tideAccess(w){
    return w?.tide?.build==='tidefall-1' && (w.tide.published===true || w.tide.preview===true);
  }
  function openTide(options){
    const modal=document.createElement('dialog');
    modal.className='tf-shell';
    modal.setAttribute('aria-label','Poly Fruits · Tidefall');
    modal.innerHTML='<div style="padding:2rem">Loading Tidefall… <button type="button">Close</button></div>';
    ((options.live && document.querySelector('#vcWin')) || document.body).append(modal);
    let game, wallet=options.wallet;
    const self=current={close:dispose, update(next){
      if(!next || current!==self)return;
      if(next.locked || !!next.live!==!!wallet.live || !tideAccess(next) ||
        next.tide.preview!==wallet.tide.preview)return dispose();
      wallet=next;game?.update(next);
    }};
    function dispose(){
      if(current!==self)return;
      current=null;
      game?.close();
      if(modal.open)modal.close();
      modal.remove();
      options.onClose?.();
    }
    modal.querySelector('button').onclick=dispose;
    modal.addEventListener('close',dispose);
    modal.addEventListener('cancel',e=>{e.preventDefault(); if(game)game.back();else dispose();});
    for(const key of ['keydown','keyup','keypress'])modal.addEventListener(key,e=>e.stopPropagation());
    modal.showModal();
    const styles=new Promise((resolve,reject)=>{
      let link=document.getElementById('tf-style');
      if(link?.sheet)return resolve();
      if(!link){
        link=document.createElement('link');link.rel='stylesheet';link.id='tf-style';
        link.href=new URL('tidefall/tide.css?v=1',source).href;
        document.head.append(link);
      }
      link.addEventListener('load',resolve,{once:true});
      link.addEventListener('error',()=>{link.remove();reject(Error('Style failed to load.'));},{once:true});
    });
    Promise.all([import(new URL('tidefall/game.mjs?v=1',source).href),styles]).then(([mod])=>{
      if(current===self)game=mod.open({modal,wallet,content,request:options.request,quit:dispose});
    }).catch(error=>{
      if(current!==self)return;
      console.error('Tidefall could not start',error);
      modal.innerHTML='<div style="margin:auto;padding:2rem">Tidefall could not load. Check your connection and reopen the game. <button type="button">Close</button></div>';
      modal.querySelector('button').onclick=dispose;
    });
  }
  let current;
  function close(){ if (current) current.close(); }
  function open(options) {
    close();
    if(tideAccess(options.wallet))return openTide(options);
    const art = win.PolyArt;
    const dialog = document.createElement('dialog');
    dialog.className = 'pf-game';
    dialog.setAttribute('aria-label','Poly Fruits');
    dialog.innerHTML = '<div class="pfg-top"></div><div class="pfg-notice" role="status"></div><div class="pfg-main"></div>';
    ((options.live && document.querySelector('#vcWin')) || document.body).append(dialog);
    const top = dialog.querySelector('.pfg-top');
    const notice = dialog.querySelector('.pfg-notice');
    const main = dialog.querySelector('.pfg-main');
    const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
    let w = options.wallet;
    const live = options.live || !!w.live;
    // A waiting lucky draw opens the fruit market first.
    let tab = (live || w.lucky > 0) && !w.raid ? 'shop' : 'fight';
    let selected = w.equipped, preview = w.hero || 0, busy = false;
    let confirm = '', message = w.lucky > 0 && !w.raid ? luckyHello(w) : '', animation = null, frame, paintAt = 0, canvas;
    let queued = null;
    const self = current = { close: dispose, update };
    function dispose() {
      if (current !== self) return;
      current = null;
      win.cancelAnimationFrame(frame);
      if (animation) { animation.done(); animation=null; }
      if (dialog.open) dialog.close();
      dialog.remove();
      if (options.onClose) options.onClose();
    }
    dialog.addEventListener('close',dispose);
    for (const key of ['keydown','keypress','keyup']) {
      dialog.addEventListener(key,e=>e.stopPropagation());
    }
    const mastery = i => {
      const xp = skill(i), next = gates.find(g => g > xp);
      return '<div class="pfg-mastery">Mastery '+xp+'<span>'+(next?'Next move at '+next:'All moves unlocked')+'</span></div>'+bar(xp,next || xp || 1);
    };
    function header() { top.innerHTML=navigation(w,tab,busy); }
    function board() {
      return '<div class="pfg-scene"><canvas aria-hidden="true" width="1000" height="460"></canvas></div>';
    }
    function fighter(name,hp,max) {
      return '<div><b>'+name+'</b><span>'+hp+' / '+max+' HP</span>'+bar(hp,max)+'</div>';
    }
    let target=0, question=null, full=false, mask=false, feedback=null, fresh=null;
    const beast=i=>i===22 || i===25;
    const skill=i=>w.mastery?.[i]||0;
    const foes=()=>w.raid?[w.raid]:w.hunt?.enemies||[];
    const alive=()=>Math.max(0,foes().findIndex(b=>b.hp));
    function formButton(i) {
      return beast(i)?button('form',full?'Return to hybrid':'Transform into dragon','pfg-form',busy):'';
    }
    function moves() {
      const i=w.equipped, raid=w.raid;
      return gates.map((g,j)=>{
        const locked=skill(i)<g, focus=!raid&&w.hunt.focus<j;
        const style=raid?'Boss':['Single · +1 focus','All enemies','Single · Block','All enemies'][j];
        const details=locked?icon('lock')+'Mastery '+g:style+' · '+power(i,j)*3+' on correct';
        return button('move-'+j,'<span class="pfg-number">'+(j+1)+'</span><span><b>'+fruit[i][j+1]+'</b><small>'+details+'</small></span>'+
          (raid||!j?'':'<span class="pfg-cost" aria-label="'+j+' focus">'+'◆'.repeat(j)+'</span>'),
          'pfg-move',busy||locked||focus||!!(raid&&(!raid.hp||!raid.charges)));
      }).join('');
    }
    function resultCard() {
      if(!feedback||busy)return '';
      const {drops,counter,recovered,mode}=feedback;
      return '<div class="pfg-rewards">'+
        (mode==='hunt'&&counter!=null?'<small>'+(recovered?'Recovered · Focus reset':counter?'Counterattack −'+counter+' HP':'Counterattack blocked')+'</small>':'')+
        drops.map(({beli,item,fruit:id,duplicate})=>{
          const piece=w.hunt.bag[item];
          return '<div class="pfg-loot">'+coin+' +'+beli+(piece?' · '+piece.name+' ('+piece.rarity+')':'')+
            (id!=null?' · '+fruit[id][0]+' unlocked!'+revealCard(id):'')+
            (duplicate!=null?' · Duplicate '+fruit[duplicate][0]+' converted':'')+'</div>';
        }).join('')+'</div>';
    }
    function arena() {
      if(question)return quiz(w,question,busy);
      const h=w.hunt,raid=w.raid,i=w.equipped;
      if(!raid&&!h)return verdict(feedback)+'<div class="pfg-empty">'+icon('helm')+'<b>'+(live?'Waiting for a class boss':'Battles are updating')+'</b>'+
        (live?'Your teacher can start a battle.':'Please reopen Poly Fruits shortly.')+'</div>';
      if(!foes()[target]?.hp)target=alive();
      const done=h?.kills===5;
      const stats=raid?'<div class="pfg-bars">'+fighter(art.bosses[raid.boss],raid.hp,raid.max)+'</div>':
        '<div class="pfg-targets">'+h.enemies.map((e,k)=>button('target-'+k,'<span>'+(k+1)+'. '+art.bosses[e.boss]+'</span><small>'+
          (e.hp?e.hp+' / '+e.max+' HP':'Defeated')+'</small>'+bar(e.hp,e.max),'',busy||!e.hp,'aria-pressed="'+(target===k&&e.hp>0)+'"')).join('')+'</div>';
      const title=raid?'Class boss':done?'Set cleared!':'Daily hunt · Set '+h.set;
      const score=raid?'Your damage '+raid.damage:h.kills+' / 5 defeated';
      const info=raid?(!raid.hp?'Class victory!':raid.charges+' attacks left · Earn charges in your lesson.'):
        done?'New enemies at midnight in Singapore, or answer ten more questions.':
        '<b>'+art.heroes[w.hero||0]+' · '+h.health+' HP</b><span>Focus '+h.focus+' / 3</span><span>Wave '+(h.enemies.length-1)+' / 2</span>';
      const controls=done?'<div class="pfg-restore"><strong>Another five?</strong>'+
        '<p>Answer 10 extra CER questions. Every answer counts.</p>'+bar(h.extra,10)+
        button('refresh',(h.extra?'Continue':'Refresh')+' · '+h.extra+' / 10','pfg-gold',busy)+'</div>':
        '<div class="pfg-skills">'+moves()+'</div>';
      return verdict(feedback)+'<div class="pfg-layout"><div class="pfg-stage"><div class="pfg-row"><strong>'+title+'</strong><span>'+score+'</span></div>'+
        stats+board()+'<div class="pfg-brief">'+info+'</div>'+resultCard()+'</div>'+
        '<div class="pfg-side"><div class="pfg-current">'+art.badge(i)+'<span><strong>'+fruit[i][0]+'</strong>'+pill(i)+'</span>'+button('shop','Swap','',busy)+'</div>'+
        formButton(i)+mastery(i)+controls+
        (done?'':'<div class="pfg-tip">'+(raid?'':'Pick a target and a move. Diamonds cost focus. ')+'Answer a CER question to strike. Correct ×3 · Incorrect ×¼.</div>')+'</div></div>';
    }
    function crew() {
      const colours=['#29d5bf','#f05254','#b28dfd','#f7be53'];
      const bag=w.hunt?.bag;
      return '<div class="pfg-layout"><div class="pfg-stage"><div class="pfg-row"><strong>'+art.heroes[preview]+'</strong>'+art.names[w.equipped]+'</div>'+board()+
        (bag?'<strong>Treasure chest</strong><div class="pfg-bag">'+bag.map(({name,rarity,count},j)=>
          '<div><span style="color:'+['#c9d6e3','#84f899','#45b8ff','#b57bff','#ffc23a'][j]+'">'+rarity+'</span><b>'+name+'</b> × '+count+'</div>').join('')+'</div>'+
          '<small>Enemies drop Beli and can also drop a collectible or fruit. Duplicate fruits give 15 extra Beli.</small>':'')+
        '</div><div class="pfg-side"><strong>Choose your sailor</strong>'+
        art.heroes.map((name,j)=>button('sailor-'+j,'<i style="background:'+colours[j]+'"></i>'+name+
          ((w.hero||0)===j?'<small>Equipped</small>':''),'pfg-sailor',busy,'aria-pressed="'+(j===preview)+'"')).join('')+
        button('heroSet','Use '+art.heroes[preview],'pfg-gold',busy||preview===(w.hero||0))+formButton(w.equipped)+'</div></div>';
    }
    // Rarity key above the atlas: tap-free, colour plus stars.
    function legend() {
      return '<div class="pfg-legend" aria-label="Rarity colours">'+art.rarities.map(r=>
        '<span class="pfg-rarity" data-rarity="'+r.key+'"><i aria-hidden="true">'+'★'.repeat(r.stars)+'</i>'+r.name+'</span>').join('')+'</div>';
    }
    // The service supplies the prize. The three strips only illustrate it.
    let prize=null;
    function spinRoom() {
      const missing=w.ids.filter((_,i)=>!w.owned.includes(i)&&!w.dropOnly.includes(i)).length;
      const mythical=w.dropOnly.filter(i=>!w.owned.includes(i)).length;
      const complete=!missing&&!mythical;
      const {denominator,refund}=w.spinRules;
      const odds=(100*mythical/denominator).toFixed(1);
      const space=complete?'You own every fruit.':mythical?
        'Each missing mythical has a 1 in '+denominator.toLocaleString('en-SG')+' chance. '+odds+'% in total.':
        'All mythicals collected.';
      const fallback=missing?'Other spins give a new market fruit. Each of the '+missing+' remaining has an equal chance.':
        'All market fruits collected. Other spins give a duplicate worth '+refund+' Beli.';
      const result=prize?'<div class="pfg-prize" role="status">'+pill(prize.fruit)+
        '<strong>'+fruit[prize.fruit][0]+'</strong><span>'+(prize.duplicate?'Already owned · '+prize.refund+' Beli returned':'New fruit equipped!')+'</span></div>':'';
      return '<section class="pfg-arcade"><div class="pfg-machine"><div class="pfg-sign">Fruit spin</div>'+
        '<div class="pfg-drums" aria-hidden="true">'+[3,25,8].map(id=>
          '<div class="pfg-reel"><div class="pfg-strip">'+art.icon(prize?.fruit??id)+'</div></div>').join('')+'</div>'+
        result+'<p>'+space+'</p>'+(complete?'':'<small>'+fallback+' New fruits equip automatically.</small>')+
        (complete?'':button('spin',busy?'Spinning…':'Spin · '+w.drawCost+' Beli','pfg-gold',busy||w.balance<w.drawCost))+
        (w.balance<w.drawCost&&!complete?'<small>Earn '+(w.drawCost-w.balance)+' more Beli to spin.</small>':'')+
        button('shop','Back to Fruit atlas','',busy)+'</div></section>';
    }
    async function rollStrips(id) {
      if(reduced.matches)return;
      await Promise.all(Array.from(main.querySelectorAll('.pfg-strip'),(el,k)=>{
        if(!el.animate)return;
        const n=10+3*k;
        for(let j=1;j<=n;j++)el.insertAdjacentHTML('beforeend',art.icon(j===n?id:(j*7+5*k+id)%w.ids.length));
        // Each strip has a single symbol's height. Stagger the brakes.
        const stop=-100*n;
        const run=el.animate([
          {transform:'translateY(0)',easing:'cubic-bezier(.20,.42,.42,1)'},
          {transform:'translateY('+(stop-6)+'%)',offset:.93},
          {transform:'translateY('+stop+'%)'}
        ],{duration:1150+k*370,fill:'forwards'});
        return run.finished.catch(()=>{});
      }));
    }
    function market() {
      const i=selected,owned=w.owned.includes(i),only=k=>[22,23,24].includes(k);
      const count=w.ids.filter((_,k)=>!only(k)&&!w.owned.includes(k)).length;
      const spinButton=w.spinRules?button('reels',icon('dice')+' Fruit spin · '+w.drawCost+' Beli','pfg-draw',busy):'';
      const draw=confirm==='draw',cost=draw?w.drawCost:w.prices[i];
      const action=i===w.equipped?'Equipped':owned?'Equip '+fruit[i][0]:only(i)?(w.spinRules?'Mythical · Hunts & spins':'Mythical · Hunt drop'):'Buy for '+cost+' Beli';
      const list=gates.map((g,j)=>'<div class="pfg-tech"><b>'+fruit[i][j+1]+'</b><small>'+power(i,j)+
        ' base · '+(skill(i)>=g?'Ready':'Mastery '+g)+'</small></div>').join('');
      const deal=confirm&&confirm!=='lucky'?'<div class="pfg-confirm">Spend '+cost+' Beli on '+(draw?'a random new market fruit':fruit[i][0])+'? '+
          (draw?'Each of the '+count+' remaining market fruits has the same chance. Mythicals excluded. ':'')+'It will be equipped immediately.</div>'+
          button('yes','Spend '+cost+' Beli','pfg-gold',busy||w.balance<cost)+button('cancel','Cancel','',busy):
          button(owned?'equip':'buy',action,'pfg-gold',busy||i===w.equipped||(!owned&&(only(i)||cost==null||cost>w.balance)))+
          (spinButton?'':button('draw',icon('dice')+(count?'Random draw · '+w.drawCost+' Beli':'Market complete'),'pfg-draw',busy||!count||w.balance<w.drawCost));
      return '<div class="pfg-layout pfg-market"><div class="pfg-stage"><div class="pfg-row"><strong>Fruit atlas</strong>'+
        '<span>'+w.owned.length+' / '+w.ids.length+' owned</span>'+spinButton+'</div>'+legend()+'<div class="pfg-grid">'+
        art.order.filter(j=>j<w.ids.length&&fruit[j]).map(j=>{
          const r=art.rarity(j);
          return button('fruit-'+j,art.badge(j)+'<b>'+fruit[j][0]+'</b><i class="pfg-stars" aria-label="'+r.name+'">'+'★'.repeat(r.stars)+'</i><small>'+
            (j===w.equipped?'Equipped':w.owned.includes(j)?'Owned':only(j)?'Mythical':coin+w.prices[j])+'</small>','pfg-card',busy,
            'aria-pressed="'+(j===i)+'" data-rarity="'+r.key+'" style="--tint:'+art.colors[j]+'"');
        }).join('')+'</div></div>'+
        '<div class="pfg-side">'+luckyPanel(w,confirm,busy)+(fresh===i?revealCard(i):'')+
        '<div class="pfg-row"><strong>'+fruit[i][0]+'</strong>'+pill(i)+'</div>'+board()+
        '<div class="pfg-formline">'+(owned?button('mask',mask?'Show avatar':'Silhouette','',busy):'<small>Silhouette</small>')+
        formButton(i)+'</div><b>'+(full?'Full dragon':art.names[i])+'</b>'+mastery(i)+'<div class="pfg-list">'+list+'</div>'+
        deal+'<small>'+(only(i)?'1 in 10,000 per enemy. ':i===25?'1 in 5,000 per enemy. ':'')+(w.spinRules?'Mythicals drop in daily hunts and Beli spins.':'Mythicals drop in daily hunts.')+' You cannot buy them directly.</small>'+
        (w.adjustment?'<small>Mark correction · '+w.adjustment+' Beli will come from future earnings.</small>':'')+'</div></div>';
    }
    function render(focus) {
      const active = focus || document.activeElement?.dataset?.do;
      const scroll = main.scrollTop;
      const gridScroll = main.querySelector('.pfg-grid')?.scrollTop || 0;
      header();
      notice.textContent = message;
      main.innerHTML = tab==='reels'&&w.spinRules?spinRoom():tab==='shop'?market():tab==='hero'?crew():arena();
      main.scrollTop = scroll;
      const grid = main.querySelector('.pfg-grid');
      if (grid) grid.scrollTop = gridScroll;
      canvas = main.querySelector('canvas');
      if (canvas) paint(performance.now());
      if (active) {
        const target = Array.from(dialog.querySelectorAll('[data-do]')).find(el=>el.dataset.do===active&&!el.disabled);
        if (target) target.focus({preventScroll:true});
        else if (dialog.open && !busy) dialog.querySelector('.pfg-nav [aria-pressed=true]').focus({preventScroll:true});
      }
    }
    function paint(now) {
      const a=animation, p=a?Math.max(0,Math.min(1,(now-a.start)/a.duration)):0;
      const i=tab==='shop'?selected:w.equipped;
      art.paint(canvas,{hero:tab==='hero'?preview:w.hero||0,fruit:i,
        enemies:foes(),target:a?.target??target,preview:tab!=='fight',full,
        mask:tab==='shop'&&(mask||!w.owned.includes(i)),hits:a?.hits||[],correct:a?.correct,
        move:a?.move??-1,progress:p,time:reduced.matches?0:now,
        won:tab==='fight'&&(w.hunt?.kills===5||w.raid?.hp===0)});
      if(a&&p>=1){animation=null;a.done();}
    }
    function tick(now) {
      if(current!==self)return;
      if(canvas&&!reduced.matches&&now-paintAt>=1000/(animation?56:26)){
        paintAt=now;paint(now);
      }else if(animation&&reduced.matches){
        const a=animation;animation=null;a.done();
      }
      frame=win.requestAnimationFrame(tick);
    }
    function animate(move,hits=[],correct=true,aim=target) {
      if(reduced.matches||!canvas)return Promise.resolve();
      return new Promise(done=>{animation={move,hits,correct,target:aim,start:performance.now(),
        duration:move===3?1230:move===4?560:move===5?950:850,done};});
    }
    function update(next) {
      if(current!==self||!next)return;
      if(next.locked||!!next.live!==live||tideAccess(next))return dispose();
      if(busy){queued=next;return;}
      const changed=next.revision!==w.revision||next.hunt?.day!==w.hunt?.day;
      const redraw=changed||JSON.stringify(next.raid)!==JSON.stringify(w.raid);
      if(!redraw)return;
      if(next.equipped!==w.equipped||next.hero!==w.hero){
        selected=next.equipped;preview=next.hero||0;full=mask=false;
      }
      if(changed){confirm='';question=null;if(next.hunt?.day!==w.hunt?.day)feedback=null;}
      if(next.raid&&!w.raid){tab='fight';message='A class boss has appeared!';}
      if(w.balance<next.balance)message='You earned '+(next.balance-w.balance)+' Beli!';
      if((next.lucky||0)>(w.lucky||0)&&!next.raid){tab='shop';message=luckyHello(next);}
      w=next;render();
    }
    async function act(op,index) {
      busy=true;
      const i=w.equipped;
      const active=document.activeElement?.dataset?.do;
      const attempted=question;
      if(op==='spin'){prize=null;main.scrollTop=0;}
      message=op==='spin'?'':op==='challenge'?'Loading CER Science…':op==='form'?'':'Saving…';
      render();
      try {
        if(op==='form'){
          full=!full;await animate(5);return;
        }
        const next=await options.request(op,index);
        if(current!==self)return;
        if(!next||next.locked)return dispose();
        queued=null;message='';
        if(op==='challenge'){
          question=next.question;feedback=null;
          main.scrollTop=0;
        }else if(op==='resolve'){
          const r=next.result;
          question=null;
          const picture=content.picture(attempted,r.key);
          feedback={...r,choice:index.choice,picture};
          main.scrollTop=0;
          if(r.mode!=='refresh'){
            render();
            await animate(attempted.move,r.hits,r.correct);
            if(current!==self)return;
            if(r.counter){
              w={...w,hunt:{...w.hunt,enemies:next.hunt.enemies}};
              if(!foes()[target]?.hp)target=alive();
              await animate(4);
              if(current!==self)return;
            }
            message=r.hits.reduce((n,h)=>n+h.damage,0)+' damage';
            if(r.drops.length)message+=' · +'+r.drops.reduce((n,d)=>n+d.beli,0)+' Beli';
            gates.forEach((g,j)=>{if(skill(i)<g&&next.mastery[i]>=g)message+=' · '+fruit[i][j+1]+' unlocked!';});
          }else message=next.hunt.extra?'Refresh · '+next.hunt.extra+' of 10 answered':'Five new enemies unlocked!';
        }else if(op==='spin'){
          await rollStrips(next.spin.fruit);
          if(current!==self)return;
          prize=next.spin;
          selected=next.equipped;full=mask=false;
        }else if(op==='hero')message=art.heroes[next.hero]+' joined your crew!';
        else if(op==='lucky'){
          if(next.owned.length>w.owned.length){
            message='Lucky draw! '+tier(next.equipped)+' · '+fruit[next.equipped][0]+' equipped.';
            selected=fresh=next.equipped;full=mask=false;
          }else message='Lucky draw · +'+(next.balance-w.balance)+' Beli.';
        }
        else {
          message=(op==='equip'?'':'New '+tier(next.equipped)+' fruit! ')+fruit[next.equipped][0]+' equipped.';
          selected=next.equipped;full=mask=false;
          if(op!=='equip')fresh=next.equipped;
        }
        w=next;
      }catch(e){
        message=e?.message||'Could not save. Try again.';
        if(op==='resolve')question=null;
        if(op!=='form'&&current===self){
          try { const synced=await options.request('view'); if(synced&&!synced.locked)queued=synced; } catch {}
        }
      }finally{
        busy=false;confirm='';
        if(current===self){
          if(queued)update(queued);
          queued=null;
          render(active);
          if(op==='resolve'&&feedback)main.querySelector('.pfg-result')?.focus({preventScroll:true});
          if(question)main.querySelector('.pfg-stem,h3')?.focus({preventScroll:true});
        }
      }
    }
    dialog.addEventListener('click',event=>{
      event.stopPropagation();
      // Tap a diagram to see it full width, tap again to fit it back.
      if(zoomPicture(event.target))return;
      const el=event.target.closest('[data-do]');
      if(!el||el.disabled)return;
      const [op,raw]=el.dataset.do.split('-'),index=Number(raw);
      if(op==='close')return dispose();
      if(busy)return;
      message='';fresh=null;
      const order=confirm;confirm='';
      let focus;
      if(['fight','shop','hero'].includes(op)){
        tab=op;preview=w.hero||0;selected=w.equipped;
        mask=full=false;question=null;main.scrollTop=0;
      }else if(op==='reels'){tab='reels';prize=null;main.scrollTop=0;focus='spin';}
      else if(op==='spin'&&tab==='reels')return act('spin');
      else if(op==='fruit'){selected=index;mask=full=false;}
      else if(op==='sailor')preview=index;
      else if(op==='mask')mask=!mask;
      else if(op==='form')return act('form');
      else if(op==='target')target=index;
      else if(op==='back'){question=null;main.scrollTop=0;}
      else if(op==='answer'&&question)return act('resolve',{choice:index,token:question.token});
      else if(op==='buy'||op==='draw'||op==='lucky'){confirm=op;focus='cancel';}
      else if(op==='yes'&&order)return act(order,order==='buy'?selected:undefined);
      else if(op==='equip')return act('equip',selected);
      else if(op==='heroSet')return act('hero',preview);
      else if(op==='move'||op==='refresh')return act('challenge',{move:op==='refresh'?-1:index,target});
      render(focus);
      if(op==='fruit'||confirm)main.querySelector('.pfg-side').scrollIntoView({block:'nearest'});
    });
    render();
    dialog.showModal();
    frame=win.requestAnimationFrame(tick);
  }
  win.PolyGame={open,close,update:wallet=>current?.update(wallet)};
})(window);
