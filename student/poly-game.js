/* Poly Fruits · a shared, disposable game dialog for My Polymath and Live Lesson.
   Only the teacher's lesson service can change a wallet or a class boss.
   Practice battles are local, with all four moves open for experimentation. */
(function (win) {
  'use strict';

  // Four techniques and a practice speciality for each fruit, in server order.
  const fruit = [
    ['Spark',   'Volt Jab',     'Arc Step',       'Coil Shield',    'Thunder Crown',  'shock'],
    ['Foam',    'Bubble Pop',   'Jet Stream',     'Pearl Veil',     'Tidal Palace',   'heal'],
    ['Briar',   'Thorn Flick',  'Root Snare',     'Bramble Guard',  'Wildwood Rush',  'sting'],
    ['Cinder',  'Fire Snap',    'Ember Volley',   'Ash Cloak',      'Inferno Ring',   'burn'],
    ['Quartz',  'Gem Shard',    'Crystal Lance',  'Geode Shell',    'Diamond Rift',   'guard'],
    ['Gale',    'Wind Cut',     'Kite Dash',      'Slipstream',     'Sky Cyclone',    'gust'],
    ['Reef',    'Coral Pike',   'Surge Kick',     'Shell Wall',     'Lagoon Crush',   'guard'],
    ['Mango',   'Seed Shot',    'Juice Burst',    'Sun Ripen',      'Golden Harvest', 'heal'],
    ['Moth',    'Dust Flap',    'Silk Bind',      'Cocoon Dance',   'Moon Swarm',     'sting'],
    ['Echo',    'Ping Strike',  'Twin Pulse',     'Sound Barrier',  'Sonic Boom',     'shock'],
    ['Frost',   'Ice Dart',     'Glacier Glide',  'Snow Shelter',   'Polar Night',    'gust'],
    ['Dune',    'Sand Jab',     'Dust Devil',     'Mirage Twist',   'Buried City',    'sting'],
    ['Forge',   'Iron Tap',     'Anvil Drop',     'Molten Armour',  'Titan Hammer',   'guard'],
    ['Comet',   'Star Fleck',   'Meteor Dive',    'Orbit Guard',    'Cosmic Crash',   'burn'],
    ['Lotus',   'Petal Cut',    'Blossom Spin',   'Spring Water',   'Sacred Bloom',   'heal'],
    ['Tempest', 'Rain Needle',  'Squall Lunge',   'Storm Eye',      'Sky Splitter',   'shock'],
    ['Prism',   'Light Beam',   'Spectrum Rush',  'Mirror Dance',   'Rainbow Flare',  'gust'],
    ['Vortex',  'Spiral Slice', 'Gravity Well',   'Void Step',      'Event Horizon',  'shock'],
    ['Aurora',  'Glow Arrow',   'Ribbon Wave',    'Northern Light', 'Dawn Chorus',    'heal'],
    ['Kraken',  'Ink Jet',      'Tentacle Slam',  'Deep Dive',      'Trench Terror',  'sting'],
    ['Phoenix', 'Feather Dart', 'Blazing Wings',  'Rebirth',        'Solar Flight',   'heal'],
    ['Nova',    'Plasma Bolt',  'Starfall',       'Solar Halo',     'Galaxy Burst',   'burn'],
    ['Nidhogg', 'Fang Strike',  'Dragon Coil',    'Scale Guard',    'Worldroot Roar', 'guard'],
    ['Imu',     'Ink Needle',   'Black Tide',     'Shadow Mantle',  'Total Eclipse',  'gust']
  ];
  const gates = [0,30,90,180];
  const power = (i,j) => [15,24,33,48][j] + (i*7+j*3)%6;
  const effects = {
    shock: { block:12, label:'Block 12' }, heal:{ heal:12, label:'Heal 12' },
    sting:{ venom:3, label:'Poison for 3 turns' }, burn:{ bonus:11, label:'Burn +11' },
    guard:{ block:17, label:'Block 17' }, gust:{ evade:true, label:'Dodge' }
  };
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
  let current;
  function close(){ if (current) current.close(); }
  function open(options) {
    close();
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
    let live = options.live || !!w.live;
    let tab = live && !w.raid ? 'shop' : 'fight';
    let selected = w.equipped, preview = w.hero || 0, practice, busy = false;
    let confirm = '', message = '', animation = null, frame, paintAt = 0, canvas;
    let queued = null, reveal = false;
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
    function reset(boss) {
      const max = 88 + 15*boss;
      practice = {boss, max, hp:max, health:110, focus:1, venom:0, turn:0, damage:0};
    }
    reset(0);
    const battle = () => w.raid || practice;
    const skill = i => (w.mastery && w.mastery[i]) || 0;
    const incoming = () => [9,16,7,24][(practice.turn+practice.boss)%4] + practice.boss;
    const mastery = i => {
      const xp = skill(i), next = gates.find(g => g > xp);
      return '<div class="pfg-mastery">Mastery '+xp+'<span>'+(next?'Next move at '+next:'All moves unlocked')+'</span></div>'+bar(xp,next || xp || 1);
    };
    function header() {
      const tabs = [['fight','Battle'],['shop','Fruits'],['hero','Crew']];
      top.innerHTML = '<div class="pfg-title">'+icon('helm')+' Poly Fruits</div><div class="pfg-nav">'+
        tabs.map(([k,name])=>button(k,icon(k)+name,'',busy,'aria-pressed="'+(k===tab)+'"')).join('')+
        '</div><div class="pfg-cash">'+coin+w.balance+' Beli</div>'+button('close',icon('close'),'pfg-close',false,'aria-label="Close Poly Fruits"');
    }
    function board() {
      return '<div class="pfg-scene"><canvas aria-hidden="true" width="1000" height="460"></canvas><b class="pfg-hit"></b></div>';
    }
    function fighter(name,hp,max) {
      return '<div><b>'+name+'</b><span>'+hp+' / '+max+' HP</span>'+bar(hp,max)+'</div>';
    }
    function moves() {
      const i = w.equipped, b = battle();
      return gates.map((g,j) => {
        const locked = w.raid && skill(i)<g;
        const noCharge = w.raid ? !b.charges : b.focus<j;
        const effect = ['+1 focus',effects[fruit[i][5]].label,'Block 20','Burst +18'][j];
        const details = locked ? icon('lock')+'Mastery '+g :
          power(i,j)+' damage'+(w.raid ? '' : ' · '+effect);
        return button('move-'+j,'<span class="pfg-number">'+(j+1)+'</span><span><b>'+fruit[i][j+1]+'</b><small>'+details+'</small></span>'+
          (w.raid || !j ? '' : '<span class="pfg-cost" aria-label="'+j+' focus">'+('◆'.repeat(j))+'</span>'),
          'pfg-move',busy || locked || noCharge || !b.hp || b.health===0);
      }).join('');
    }
    function arena() {
      if (!w.raid && live) return '<div class="pfg-empty">'+icon('helm')+'<b>Waiting for a class boss</b>Keep answering questions. Your teacher can start a battle.</div>';
      const b = battle(), i = w.equipped;
      const end = !b.hp || b.health===0;
      const name = art.bosses[b.boss];
      const info = w.raid ?
        '<b>'+b.charges+' attack'+(b.charges===1?'':'s')+' left</b> · One correct answer earns one attack.' :
        '<b>Focus '+b.focus+' / 3</b> · '+(end?'Battle over':name+' will hit for '+incoming()+'.');
      const status = !b.hp ? (w.raid?'Class victory!':'You won!') : 'Try again!';
      return '<div class="pfg-layout"><div class="pfg-stage"><div class="pfg-row"><strong>'+
        (w.raid?'Class boss':'Practice · '+(b.boss+1)+' / 8')+'</strong>'+
        (w.raid?'<span>Your damage '+b.damage+'</span>':button('prev',icon('left'),'',busy,'aria-label="Previous opponent"')+
          button('next',icon('right'),'',busy,'aria-label="Next opponent"'))+'</div>'+
        '<div class="pfg-bars">'+(w.raid?'':fighter(art.heroes[w.hero||0],b.health,110))+fighter(name,b.hp,b.max)+'</div>'+
        board()+'<div class="pfg-brief">'+(end?'<strong>'+status+'</strong>'+(w.raid?' · Your damage '+b.damage:
          button('retry','Rematch','pfg-gold',busy)+button('next','Next boss','',busy)):info)+'</div>'+
        '<div class="pfg-tip">'+(w.raid?'Each attack uses one charge. Deal damage to unlock moves on your equipped fruit.':
          'Try all four moves here. Diamonds show the focus cost. Earn Beli and mastery in live lessons.')+'</div></div>'+
        '<div class="pfg-side"><div class="pfg-current">'+art.icon(i)+'<strong>'+fruit[i][0]+'</strong>'+button('shop','Swap','',busy)+'</div>'+
        mastery(i)+'<div class="pfg-skills">'+moves()+'</div></div></div>';
    }
    function crew() {
      const colours = ['#29d5bf','#f05254','#b28dfd','#f7be53'];
      return '<div class="pfg-layout"><div class="pfg-stage"><div class="pfg-row"><strong>'+art.heroes[preview]+'</strong> Crew preview</div>'+board()+
        '<div class="pfg-brief">Your avatar is on the left. Pick a sailor to see them on deck.</div></div><div class="pfg-side"><strong>Choose your sailor</strong>'+
        art.heroes.map((name,j)=>button('sailor-'+j,'<i style="background:'+colours[j]+'"></i>'+name+
          ((w.hero||0)===j?'<small>Equipped</small>':''),'pfg-sailor',busy,'aria-pressed="'+(j===preview)+'"')).join('')+
        button('heroSet','Use '+art.heroes[preview],'pfg-gold',busy || preview===(w.hero||0))+'</div></div>';
    }
    function market() {
      const i = selected, owned = w.owned.includes(i), count = fruit.length - w.owned.length;
      const draw = confirm === 'draw', cost = draw ? w.drawCost : w.prices[i];
      const action = i===w.equipped ? 'Equipped' : owned ? 'Equip '+fruit[i][0] : 'Buy for '+cost+' Beli';
      const card = '<div class="pfg-detail'+(reveal?' pfg-reveal':'')+'">'+art.icon(i)+
        '<div><small>'+['Coastal','Ocean','Sky','Mythic'][Math.floor(i/6)]+' fruit</small><strong>'+fruit[i][0]+'</strong></div></div>';
      const list = gates.map((g,j)=>'<div class="pfg-tech"><b>'+fruit[i][j+1]+'</b><small>'+power(i,j)+
        ' damage · '+(skill(i)>=g?'Ready':'Mastery '+g)+'</small></div>').join('');
      return '<div class="pfg-layout pfg-market"><div class="pfg-stage"><div class="pfg-row"><strong>Fruit market</strong>'+
        '<span>'+w.owned.length+' / '+fruit.length+' owned</span></div><div class="pfg-grid">'+
        fruit.map(([name],j)=>button('fruit-'+j,art.icon(j)+'<b>'+name+'</b><small>'+
          (j===w.equipped?'Equipped':w.owned.includes(j)?'Owned':coin+w.prices[j])+'</small>','pfg-card',busy,
          'aria-pressed="'+(j===i)+'" style="--tint:'+art.colors[j]+'"')).join('')+'</div></div>'+
        '<div class="pfg-side">'+card+mastery(i)+'<div class="pfg-list">'+list+'</div>'+
        (confirm?'<div class="pfg-confirm">Spend '+cost+' Beli on '+(draw?'a random new fruit':fruit[i][0])+'? '+
          (draw?'Each of the '+count+' remaining fruits has the same chance. ':'')+'It will be equipped immediately.</div>'+
          button('yes','Spend '+cost+' Beli','pfg-gold',busy||w.balance<cost)+button('cancel','Cancel','',busy):
          button(owned?'equip':'buy',action,'pfg-gold',busy||i===w.equipped||(!owned&&cost>w.balance))+
          button('draw',icon('dice')+(count?'Random draw · '+w.drawCost+' Beli':'Collection complete'),'pfg-draw',busy||!count||w.balance<w.drawCost)+
          '<div class="pfg-tip">'+w.reward+' Beli per confirmed correct answer. Random draws always give a new fruit.</div>')+
        (w.adjustment?'<small>Mark correction · '+w.adjustment+' Beli will come from future earnings.</small>':'')+'</div></div>';
    }
    function render(focus) {
      const active = focus || document.activeElement?.dataset?.do;
      const scroll = main.scrollTop;
      const gridScroll = main.querySelector('.pfg-grid')?.scrollTop || 0;
      header();
      notice.textContent = message;
      main.innerHTML = tab==='shop'?market():tab==='hero'?crew():arena();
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
      const b = battle(), anim = animation;
      const t = anim ? Math.min(1,(now-anim.start)/anim.duration) : 0;
      art.paint(canvas, {hero:tab==='hero'?preview:w.hero||0, boss:b.boss, fruit:w.equipped,
        move:anim ? anim.move : -1, progress:t, time:reduced.matches?0:now,
        won:tab==='fight'&&!b.hp, lost:tab==='fight'&&b.health===0});
      if (anim && t>=.65 && !anim.hit) {
        anim.hit = true;
        const hit = main.querySelector('.pfg-hit');
        hit.classList.toggle('pfg-in',anim.move===4);
        hit.textContent = anim.dmg?'−'+anim.dmg:'Blocked!';
        hit.classList.add('pfg-show');
      }
      if (anim && t>=1) {
        animation = null;
        main.querySelector('.pfg-hit').classList.remove('pfg-show');
        anim.done();
      }
    }
    function tick(now) {
      if (current!==self) return;
      if (canvas && !reduced.matches && now-paintAt>=1000/(animation?50:24)) {
        paintAt = now; paint(now);
      } else if (animation && reduced.matches) {
        const a=animation; animation=null; a.done();
      }
      frame=win.requestAnimationFrame(tick);
    }
    function animate(move,dmg) {
      if (reduced.matches || !canvas) return Promise.resolve();
      return new Promise(done=>{animation={move,dmg,start:performance.now(),duration:move===3?1250:920,done};});
    }
    async function duel(j) {
      const b = practice, i = w.equipped;
      const fx = [{},effects[fruit[i][5]],{block:20},{bonus:18}][j];
      if (fx.venom) b.venom = fx.venom;
      const damage = Math.min(b.hp,power(i,j)+(fx.bonus||0)+(b.venom?5:0));
      await animate(j,damage);
      if (current!==self) return;
      b.hp -= damage;
      b.health = Math.min(110,b.health+(fx.heal||0));
      b.venom = Math.max(0,b.venom-1);
      b.focus = Math.min(3,b.focus+(j===0?1:-j));
      const retaliation = fx.evade ? 0 : Math.max(0,incoming()-(fx.block||0));
      message = fruit[i][j+1]+' dealt '+damage+' damage.';
      if (!b.hp) return;
      render();
      await animate(4,retaliation);
      b.health = Math.max(0,b.health-retaliation);
      b.turn++;
      message += retaliation?' You took '+retaliation+' damage.':' You blocked the counterattack.';
    }
    function update(next) {
      if (current!==self || !next) return;
      if (next.locked) return dispose();
      if (busy) { queued=next; return; }
      const liveChanged = typeof next.live === 'boolean' && next.live !== live;
      if (liveChanged) {
        live=next.live; reset(0);
        if (tab==='fight' && live && !next.raid) tab='shop';
      }
      const changed = next.equipped!==w.equipped;
      if (changed || next.hero!==w.hero || (!!next.raid!==!!w.raid)) {
        selected=next.equipped; preview=next.hero||0;
        reset(0); confirm=''; reveal=false;
      }
      if (next.raid && !w.raid && live) {
        tab='fight'; confirm=''; message='A class boss has appeared!';
      }
      if (w.balance<next.balance) message='You earned '+(next.balance-w.balance)+' Beli!';
      const redraw = liveChanged || next.revision!==w.revision || JSON.stringify(next.raid)!==JSON.stringify(w.raid);
      w=next;
      if (redraw) render();
    }
    async function act(op,index) {
      busy=true;
      const i=w.equipped;
      message=op==='practice'?'':'Saving…';
      const active=document.activeElement?.dataset?.do;
      render();
      try {
        if (op==='practice') await duel(index);
        else {
          const result=await options.request(op,index);
          if (current!==self) return;
          if (!result || result.locked) return dispose();
          // The response supersedes any poll received before this point.
          queued=null;
          if (op==='attack') {
            message='';
            const dmg=Math.max(0,result.raid?.damage-w.raid.damage)||Math.min(power(i,index),w.raid.hp);
            await animate(index,dmg);
            if (current!==self) return;
            message=fruit[i][index+1]+' dealt '+dmg+' damage.';
            gates.forEach((g,j)=>{
              if (skill(i)<g && result.mastery[i]>=g) message+=' '+fruit[i][j+1]+' unlocked!';
            });
          } else if (op==='hero') message=art.heroes[result.hero]+' joined your crew!';
          else {
            reveal=op==='draw'||op==='buy';
            message=(reveal?'New fruit! ':'')+fruit[result.equipped][0]+' equipped.';
            selected=result.equipped;
            reset(practice.boss);
          }
          w=result;
        }
      } catch (e) {
        message=e?.message || 'Could not save. Try again.';
      } finally {
        busy=false; confirm='';
        if (current===self) {
          if (queued) update(queued);
          queued=null;
          render(active);
        }
      }
    }
    dialog.addEventListener('click',event=>{
      event.stopPropagation();
      const el=event.target.closest('[data-do]');
      if (!el || el.disabled) return;
      const [op,raw]=el.dataset.do.split('-'), index=Number(raw);
      if (op==='close') return dispose();
      if (busy) return;
      reveal=false; message='';
      const order=confirm; confirm='';
      let focus;
      if (['fight','shop','hero'].includes(op)) {
        tab=op; preview=w.hero||0; selected=w.equipped;
        main.scrollTop=0;
      } else if (op==='fruit') selected=index;
      else if (op==='sailor') preview=index;
      else if (op==='buy'||op==='draw') { confirm=op; focus='cancel'; }
      else if (op==='yes' && order) return act(order,order==='buy'?selected:undefined);
      else if (op==='equip') return act('equip',selected);
      else if (op==='heroSet') return act('hero',preview);
      else if (op==='move') return act(w.raid?'attack':'practice',index);
      else if (['next','prev','retry'].includes(op)) {
        reset((practice.boss+8+(op==='retry'?0:op==='next'?1:-1))%8);
      }
      render(focus);
      if (op==='fruit'||confirm) main.querySelector('.pfg-side').scrollIntoView({block:'nearest'});
    });
    render();
    dialog.showModal();
    frame=win.requestAnimationFrame(tick);
  }
  win.PolyGame = { open,close,update:wallet=>current?.update(wallet) };
})(window);
