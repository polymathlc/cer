(() => {
'use strict';
const $=s=>document.querySelector(s),app=$('#app'),modal=$('#modal');
const {badge,icon,pedestal}=ArenaArt,R=ArenaRobots,B=ArenaBattle;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const host=new URLSearchParams(location.search).get('host')==='1';
const url=new URL('./',location.href).href;
const endpoint='https://asia-southeast1-mathgen--app.cloudfunctions.net/robotArena';
const btn=(op,label,value='',cls='quiet',extra='')=>`<button type="button" class="${cls}" data-op="${op}" data-v="${esc(value)}" ${extra}>${label}</button>`;
const part=k=>B.parts.find(x=>x.id===k);
const names={shield:'Force shield',scatter:'Scatter',dash:'Dash',guard:'Guard',spark:'Spark'};
const name=k=>names[k]||part(k)?.name;
const effects={rail:'Pierce armour in a line',rocket:'Blast, burn and push back',laser:'Sweep a line of rivals',arc:'Chain between nearby rivals',
 shield:'Block all incoming shots',armour:'Reduce damage by 70%',repair:'Restore hull points',barrier:'Repel nearby robots',
 drone:'Hunt the weakest rival',pulse:'Stun nearby rivals',thruster:'Dash towards your aim',scope:'Boost attack damage'};
const clock=ms=>{const s=Math.max(0,Math.ceil(ms/1000));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
let revision=0,auth,check,user,view,tests=[],catalog={},draft=[],draftName='',source='science',query='',grade='',busy=false,loading=false;
let stop,screen='',stamp='',timer,notice,offset=0,uidEpoch=0,lastWatch=0,lastError='',nextPoll=0,lab='shield',testId='',prefs={mode:'royale',seconds:120,bots:0,play:true,level:''};
const now=()=>Date.now()+offset;
const mine=()=>view?.players?.find(p=>p.id===view.me);
const label=(s)=>`<div class="kicker">${s}</div>`;
const pilot=(seat=0)=>({team:0,seat,parts:['rail','rocket','rocket','rocket','rocket','scope','thruster','drone','armour','armour']});
const hero=()=>`<section class="showcase"><h1 class="brand">Robot <em>Arena</em></h1><p class="tagline">Answer questions. Upgrade your robot. Enter the arena.</p><div id="hero">${pedestal(pilot())}</div></section>`;
function tell(s){ const t=$('#toast');t.textContent=s;t.hidden=false;clearTimeout(notice);notice=setTimeout(()=>t.hidden=true,4200); }
function show(key,html,tools=''){
  if(stop){stop();stop=null;}
  const change=screen!==key;screen=key;
  app.innerHTML=`<header><div class="wordmark">${badge} POLYMATH <em>LIVE</em></div><div class="tools">${tools}
    ${user&&(!view?.round)?btn('signout','Sign out','','textButton'):''}</div></header><main class="${key}">${html}</main>`;
  if(change)scrollTo(0,0);
}
const homeLink=()=>btn('home',icon('back')+' Game setup');
function popup(html,wide=false){modal.className=wide?'wide':'';modal.innerHTML=html; if(!modal.open)modal.showModal();}
function login(message=''){
  show('joining',`<div class="welcome">${hero()}<form class="panel form" id="login">
    ${label(host?'Teacher sign-in':'Student entrance')}<h2>Sign in to play</h2>
    <p class="small">Use your Polymath account. You will join automatically when your teacher opens a game.</p>
    ${btn('google','Sign in with Google','','primary')}
    <label for="email">Username or email</label><input required id="email" autocomplete="username">
    <label for="pass">Password</label><input type="password" id="pass" autocomplete="current-password" required>
    <button class="quiet">Sign in</button><div role="alert" id="error">${esc(message)}</div>
    <a href="/student/" target="_blank" rel="noopener">Account help</a></form></div>`);
}
async function call(op,data={}){
  const u=user,round=view?.round;
  if(!u)throw Error('Sign in again.');
  const [id,proof]=await Promise.all([u.getIdToken(),check.getToken(false)]);
  if(user!==u)throw Error('Account changed.');
  const response=await fetch(endpoint,{method:'POST',cache:'no-store',signal:AbortSignal.timeout(op==='move'?3500:45000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+id,'X-Firebase-AppCheck':proof.token},
    body:JSON.stringify({op,host,round,...data})});
  const result=await response.json().catch(()=>({error:'The arena is reconnecting.'}));
  if(!response.ok||result.error)throw Object.assign(Error(result.error||'Try again.'),{status:response.status});
  if(u!==user)throw Error('Account changed.');
  return result;
}
function wait(full=false){
  if(screen==='waiting'&&stamp===String(full))return;
  stamp=String(full);
  show('waiting',`<section class="showcase"><h1 class="brand">Robot <em>Arena</em></h1><div id="hero">${pedestal(pilot(2))}</div>
  <div class="liveTag"><i></i>${full?'Lobby full':'Standing by'}</div><h2>${full?'Waiting for a free place':'Waiting for your teacher'}</h2>
  <p class="tagline">Keep this page open. You’ll join the next available game automatically.</p></section>`);
}
function remember(){
  if(!$('#setup'))return;
  testId=$('#test').value;prefs={mode:$('#mode').value,seconds:+$('#seconds').value,bots:+$('#bots').value,play:$('#play').checked,level:$('#level').value};
}
function home(){
  stamp='';view=null;
  if(!tests.some(t=>t.id===testId))testId=tests[0]?.id||'';
  const opts=(values,value)=>values.map(([v,s])=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(s)}</option>`).join('');
  show('host',`<div class="welcome">${hero()}
  <form class="panel form" id="setup"><div class="between"><h2>Host a game</h2>${btn('lab','Parts workshop','','textButton')}</div>
  <label for="mode">Battle mode</label><select id="mode">${opts([['royale','Battle Royale · Manual'],['team','Team battle · Automatic']],prefs.mode)}</select>
  <div class="between"><label for="test">Saved test</label>${btn('edit',icon('deck',16)+' Build a test','','textButton')}</div>
  <select id="test">${tests.length?opts(tests.map(t=>[t.id,t.name+' · '+t.refs.length+' questions']),testId):'<option value="">Build your first test</option>'}</select>
  <div class="split"><label>Class<select id="level">${opts([['','All eligible levels'],...[1,2,3,4,5,6].map(x=>['P'+x,'P'+x])],prefs.level)}</select></label>
  <label>Build time (sec)<input type="number" required min="10" max="900" id="seconds" value="${prefs.seconds}"></label></div>
  <div class="split"><label>Practice bots<input type="number" id="bots" min="0" max="47" required value="${prefs.bots}"></label>
  <label class="check"><input type="checkbox" id="play" ${prefs.play?'checked':''}> Play along</label></div>
  <button class="primary" ${testId?'':'disabled'}>Host class game ${icon('arrow')}</button>
  ${btn('practice',icon('bot')+' Private test with bots')}
  <p class="small">Private tests use your selected test or a fixed practice set. Open the student link on a second computer with your account to play against yourself.</p>
  <div class="between"><a href="${url}" rel="noopener" target="_blank">Student link ↗</a>${testId?btn('reuse','View or copy test','','textButton'):''}</div>
  </form></div>`);
}
function workshop(){
  const model=part(lab);
  show('workshop',`<div class="between">${homeLink()}<h2>Parts workshop</h2></div>
    <section class="lab"><div class="inventory">${B.parts.map(p=>btn('inspect',R.part(p.id,{still:true})+'<span>'+name(p.id)+'</span>',p.id,'slot '+(lab===p.id?'active':''))).join('')}</div>
    <div class="panel"><h2>${name(lab)}</h2><p class="tip">Battle Royale · ${effects[lab]}</p><p class="small">Team battle · ${model.description}</p>
    <div class="tiers">${[1,2,3,4].map(n=>`<div class="lv${n}">${R.part(lab,{level:n})}<h3>Level ${n}</h3></div>`).join('')}</div>
    </div></section>`);
}
function editor(){
  show('editor',`<div class="between">${homeLink()}<h2>Test builder</h2></div>
   <div class="workbench"><section class="panel form"><div class="between"><h3>Question bank</h3>
   <select id="source" aria-label="Question bank"><option value="science">Science · CER</option><option value="math">Maths · Polymath</option></select></div>
   <div class="filter"><input type="search" id="search" placeholder="Topic, title, #number or ID" aria-label="Search questions" value="${esc(query)}">
   <select id="year" aria-label="Filter by level"><option value="">Any level</option>${[1,2,3,4,5,6].map(n=>`<option>P${n}</option>`).join('')}</select></div>
   <p id="count" class="small"></p><div id="bank"></div></section>
   <section class="panel form"><label for="title">Test name</label><input id="title" maxlength="80" placeholder="P4 Plant Systems" value="${esc(draftName)}">
   <h3 id="total"></h3><p class="small">Pupils receive these questions in order. Preview a title to check its diagrams. Written answers wait for your review.</p>
   <div id="chosen"></div>${btn('save','Save new test','','primary')}</section></div>`);
  $('#source').value=source;$('#year').value=grade;
  chosen();return loadBank();
}
const describe=q=>`<strong>${esc(q.title)}</strong><small>${esc([q.bank==='math'?'Maths':'CER',q.number?'#'+q.number:'',q.level,q.topic].filter(Boolean).join(' · '))}</small>`;
const same=(a,b)=>a.id===b.id&&a.bank===b.bank;
async function loadBank(){
  const k=source;found=[];$('#bank').textContent='Opening the bank…';
  if(!catalog[k])catalog[k]=(await call('bank',{bank:k})).items;
  if(screen==='editor'&&source===k)filter();
}
let found=[];
function filter(){
  const words=query.trim().toLowerCase().split(/\s+/);
  found=(catalog[source]||[]).filter(q=>(!grade||q.level===grade)&&words.every(w=>/^#\d+$/.test(w)?q.number===Number(w.slice(1)):
    [q.title,q.topic,q.level,q.id,q.number].join(' ').toLowerCase().includes(w))).sort((a,b)=>b.number-a.number);
  $('#count').textContent=found.length+' matches'+(found.length>150?' · Showing the first 150. Narrow your search to see more.':'');
  $('#bank').innerHTML=found.slice(0,150).map((q,i)=>`<div class="row">${btn('preview',describe(q),i,'entry')}
    ${draft.some(a=>same(a,q))?'<span class="ok">Added</span>':btn('add','+ Add',i,'quiet compact')}</div>`).join('');
}
function chosen(){
  $('#total').textContent=draft.length+' / 40 questions';
  $('#chosen').innerHTML=draft.map((q,i)=>`<div class="row"><span>${i+1}</span>${btn('view',describe(q),i,'entry')}
  ${i?btn('up','↑',i,'quiet compact','aria-label="Move up"'):''}${i<draft.length-1?btn('down','↓',i,'quiet compact','aria-label="Move down"'):''}
  ${btn('delete','×',i,'quiet compact','aria-label="Remove question"')}</div>`).join('');
}
function lines(rows){
  return rows.map(row=>row.map(r=>{
    if(r.img)return `<img src="${esc(r.img)}" alt="Question illustration" referrerpolicy="no-referrer">`;
    return (r.f||'').split(' ').filter(f=>['b','i','u','sub','sup'].includes(f)).reduce((s,k)=>'<'+k+'>'+s+'</'+k+'>',esc(r.x));
  }).join('')).join('<br>');
}
function paper(card,preview=false){
  const parts=card.parts.map(p=>{
    if(p.t==='img')return `<figure><img src="${esc(p.src)}" style="max-width:${100*(p.w||1)}%" alt="Question diagram" referrerpolicy="no-referrer"><figcaption>${esc(p.caption)}</figcaption></figure>`;
    if(p.t==='table')return '<div class="scroll"><table>'+p.rows.map(row=>'<tr>'+row.map(c=>`<td rowspan="${c.rs||1}" colspan="${c.cs||1}" style="background:${esc(c.bg||'white')};color:${esc(c.fg||'#112036')};text-align:${c.al||'center'};font-weight:${c.b?800:500}">${lines(c.lines)}</td>`).join('')+'</tr>').join('')+'</table></div>';
    return '<p>'+(p.title?'<strong>'+esc(p.title)+'</strong><br>':'')+lines(p.lines)+'</p>';
  }).join('');
  const options=card.options.map((a,i)=>btn('answer',`<span class="keycap">${card.letters?'ABCDEFGH'[i]:i+1}</span><span>${lines(a)}</span>`,i,'answer',preview?'disabled':'')).join('');
  return `<div class="paper">${parts}</div>`+(card.written?preview?'<p>Written answer · teacher review</p>':
    '<form id="written" class="form"><label for="response">Your answer · label each part</label><textarea id="response" required maxlength="1600" rows="4"></textarea><button class="primary">Send to teacher</button></form>':
    `<div class="answers">${options}</div>`);
}
function roster(){
  return `<div class="pilots">${view.players.map(p=>`<article class="seat team${p.team} ${view.me===p.id?'self':''}">
   <div class="tinyBot">${R.bot(p,{mini:true,still:true})}</div><div><h3>${esc(p.name)}${p.id===view.me?' · You':''}</h3>
   <small>${view.mode==='team'?(p.team?'Flare · ':'Tide · '):''}${p.cpu?'Simulated':'Pilot'}${view.phase==='lobby'?'':p.answered!=null?' · '+p.answered+'/'+view.size+' answered · '+p.won+' correct':' · '+p.parts.length+' parts'}</small></div>
   ${host&&view.phase==='lobby'&&p.id!==view.me?btn('remove','×',p.id,'iconButton','aria-label="Remove '+esc(p.name)+'"'):''}</article>`).join('')}</div>`;
}
const closing=()=>host?btn('end','End game','','quiet compact'):'';
const modeName=()=>view.mode==='royale'?'Battle Royale':'Team battle';
function lobby(){
  const n=view.players.length;
  show('lobby',`<div class="roomHead panel"><div>${label((view.private?'Private test':'Class game')+' · '+modeName()+' · '+(view.level||'All levels'))}
   <h2>${esc(view.name)}</h2><p class="tagline">${view.size} questions · ${clock(view.seconds*1000)} build time</p></div>
   ${host?`<div class="linkbox"><a target="_blank" rel="noopener" href="${url}">${esc(url)}</a>${btn('copy',icon('link')+' Copy student link')}</div>`:'<span class="liveTag"><i></i> Joined</span>'}</div>
   <div class="between"><h2>${n} / 48 pilots</h2>${host?btn('bot',icon('plus')+' Simulate student','','quiet',n>=48?'disabled':''):''}</div>
   ${roster()}<div class="ready">${host?btn('start','Send questions '+icon('arrow'),'','primary',n<2?'disabled':''):'<h3>Waiting for your teacher to send the questions</h3>'}
   <p class="tip">${host&&view.private?'Only your account can enter this test. Use the student link on your second computer. ':''}${view.mode==='royale'?'Move with WASD or the arrow keys. Aim and click to fire. Press 1–4 to use your skills.':'Robots fight automatically after the build timer ends.'}</p></div>`,closing());
}
function reviews(){
  if(!view.reviews?.length)return '';
  return `<div class="panel grading"><h3>Review written answers</h3>${view.reviews.map((r,i)=>`<article><strong>${esc(r.name)} · Q${r.index+1} · ${esc(r.title)}</strong>
    <p>${esc(r.text)}</p>${btn('yes','Correct',i,'quiet compact')}${btn('no','Incorrect',i,'quiet compact')}</article>`).join('')}</div>`;
}
function build(){
  const p=mine(),v=view;
  let content='';
  if(!p)content=roster();
  else {
    const fitted=[...new Set(p.parts)],level=k=>p.parts.filter(x=>x===k).length;
    const message=v.last==='wrong'?'<p class="bad">Incorrect</p>':v.last==='correct'?'<p class="ok">Correct!</p>':'';
    const body=v.options?`<h2>Choose an upgrade</h2><p class="small">${v.mode==='royale'?'Your first four different parts take slots 1–4. Pick the same part to level it up.':'Choose a part for the automatic battle.'}</p>
    <div class="shop">${v.options.map(k=>btn('fit',`<div class="partArt">${R.part(k,{level:level(k)+1,team:p.team})}</div><strong>${name(k)}</strong><span>Lv ${level(k)+1}</span><small>${v.mode==='royale'?effects[k]:part(k).description}</small>`,k,'gear lv'+(level(k)+1))).join('')}</div>`:
    v.question?`${label('Question '+(p.answered+1)+' of '+v.size)}${paper(v.question)}`:
    `<h2>${v.last==='review'?'Sent for teacher review':v.phase==='mark'?'Teacher review in progress':'Robot ready'}</h2><p class="tip">Stay here. The battle starts automatically.</p>`;
    content=`<div class="buildGrid"><div class="builder">${pedestal(p)}<h3>${esc(p.name)} · ${p.won} correct</h3>
      <div class="fitted">${fitted.map((k,i)=>`<span>${R.part(k,{level:level(k),still:true})}<small>${level(k)}</small></span>`).join('')}</div>
      ${v.mode==='royale'?fitted.map((k,i)=>`<span class="small"> ${i+1} · ${name(k)} </span>`).join(''):''}</div>
      <section class="panel challenge" aria-live="polite">${message}${body}</section></div>`;
  }
  const old=$('#response'),keep=old&&old.dataset.key===v.round+'-'+p?.answered?old.value:null,focus=old&&document.activeElement===old;
  show('quiz',`<div class="clockRow"><div class="between"><h3>${esc(v.name)}</h3><span class="clock" id="time"></span></div><div class="track"><div id="bar"></div></div></div>
    ${reviews()}${content}`,(host&&v.phase==='build'?btn('finish','Battle now','','quiet compact',v.reviews.length?'disabled':''):'')+closing());
  if($('#response')){$('#response').dataset.key=v.round+'-'+p.answered;if(keep!=null)$('#response').value=keep;if(focus)$('#response').focus();}
  countdown();
}
function countdown(){
  if(!$('#time'))return;
  const left=view.end-now();$('#time').textContent=view.phase==='mark'?'Review':clock(left);
  $('#bar').style.width=Math.max(0,Math.min(100,100*left/(view.seconds*1000)))+'%';
}
function battle(){
  const v=view;
  if(v.mode==='team'){
    const sim=B.simulate(v.players,v.auto.seed);
    show('combat',`<h3 class="centre">Tide vs Flare · Automatic battle</h3><div class="field"><div id="arena"></div><div id="intro"><h2>Robots ready</h2></div></div>`,closing());
    const intro=$('#intro');
    stop=ArenaView.mount($('#arena'),v.players,sim,{myId:v.me,now:()=>Math.max(0,now()-v.auto.start),sound:()=>false,onTick:()=>{intro.hidden=now()>=v.auto.start;}});
    return;
  }
  const self=v.frame.units.find(u=>u.id===v.me);
  show('combat',`<div class="between"><h3>Battle Royale · <span id="alive"></span></h3><strong id="status"></strong></div>
  <div class="field"><div id="arena" aria-label="Battle Royale"></div><div id="intro"><h2>Get ready</h2></div></div>
  ${self?`<div id="skills">${self.skills.map((k,i)=>btn('skill',`<span class="keycap">${i+1}</span>${part(k)?R.part(k,{level:self.levels[i],still:true}):icon(['bolt','arrow','shield','fire'][i])}<span>${name(k)}<small></small></span>`,i,'skill')).join('')}</div>
  <p class="foot">Move with WASD or arrows · Click or hold to fire · Skills 1–4 · On touch, drag left to move and tap right to aim and fire.</p>`:'<p class="foot">Spectating · You can play in the next round.</p>'}`,closing());
  stop=mountRoyale({v,now,send:input=>call('move',{input}),resync:()=>{nextPoll=0;},tell});
}
function results(){
  const v=view;
  const rows=v.auto?v.auto.ranking:v.frame.units.slice().sort((a,b)=>Number(b.hp>0)-Number(a.hp>0)||b.dead-a.dead||b.hp-a.hp||b.damage-a.damage);
  const winner=v.auto?['Tide','Flare'][v.auto.winner]:v.players.find(p=>p.id===rows[0].id).name;
  show('report',`<section class="panel">${label(modeName()+' · Final standings')}<h2>${esc(winner)} wins</h2>
  <div class="board"><div class="boardRow labels"><span>#</span><span>Pilot</span><span>KOs</span><span>Damage</span></div>
   ${rows.map((q,i)=>`<div class="boardRow ${v.me===q.id?'ok':''}"><span>${i+1}</span><span>${esc(v.players.find(p=>p.id===q.id).name)} ${v.me===q.id?'· You':''}</span><span>${q.kills}</span><span>${q.damage}</span></div>`).join('')}</div>
   ${host?btn('again',icon('redo')+' Rematch','','primary'):'<p class="small">Stay here for the next game.</p>'}</section>`,closing());
}
async function render(v){
  if(v.waiting||v.full){
    if(modal.open)modal.close();
    const prior=view;view=null;
    if(host){
      if(prior||screen!=='host'){tests=(await call('tests')).tests;home();}
    }else wait(v.full);
    return;
  }
  view=v;offset=v.now-Date.now();
  if(v.unavailable){show('guide','<h2>A saved question is no longer available. End the game to review the test.</h2>',closing());return;}
  const p=mine();
  const hash=JSON.stringify([v.round,v.phase,v.end,v.me,p?.answered,p?.parts,v.last,v.reviews,
    v.phase==='lobby'||!p&&v.phase==='build'?v.players:null]);
  if(hash===stamp)return;
  stamp=hash;
  if(v.phase==='lobby')lobby();
  if(['build','mark'].includes(v.phase))build();
  if(v.phase==='battle')battle();
  if(v.phase==='results')results();
}
function error(e){
  const message=e.name==='TimeoutError'?'The connection timed out. Trying again…':e.message;
  if(!user){if($('#error'))$('#error').textContent='Sign-in failed. Check your account and try again.';return;}
  if(!view?.round&&(!screen||screen==='blocked'||screen==='connecting'||[401,403].includes(e.status))){
    show('blocked',`<section class="panel form"><h2>Could not open the arena</h2><p>${esc(message)}</p>${btn('retry','Try again')}${host?'<a href="./">Student entrance</a>':''}</section>`);
  }else if(lastError!==message||Date.now()-lastWatch>5000)tell(message);
  lastError=message;lastWatch=Date.now();
}
async function watch(){
  if(!user||busy||loading||['host','editor','workshop'].includes(screen))return;
  loading=true;
  const epoch=uidEpoch,version=revision;
  try{
    const v=await call('watch');
    if(!busy&&epoch===uidEpoch&&version===revision)await render(v);
    lastError='';
  }catch(e){if(epoch===uidEpoch)error(e);}
  finally{loading=false;nextPoll=Date.now()+(lastError?4200:screen==='waiting'?1800:screen==='combat'?1800:1150);}
}
async function action(op,data={}){
  const v=await call(op,data);
  await render(v);nextPoll=Date.now()+650;
}
async function act(op,value){
  const i=Number(value);
  if(op==='google')return auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
  if(op==='signout')return auth.signOut();
  if(op==='retry')return location.reload();
  if(op==='dismiss')return modal.close();
  if(op==='home')return home();
  if(op==='lab'){remember();return workshop();}
  if(op==='inspect'){lab=value;return workshop();}
  if(op==='copy'){try{await navigator.clipboard.writeText(url);tell('Student link copied.');}catch{prompt('Student link',url);}return;}
  if(op==='edit'||op==='reuse'){
    remember();const t=op==='reuse'&&tests.find(t=>t.id===testId);
    draft=t?[...t.refs]:[];draftName=t?.name||'';query='';grade='';
    return editor();
  }
  if(op==='view'||op==='preview'){
    const q=op==='view'?draft[i]:found[i];
    const v=await call('preview',{bank:q.bank,id:q.id});
    return popup(`<div class="between"><h3>${esc(q.title)}</h3>${btn('dismiss','Close')}</div>${paper(v.card,true)}`,true);
  }
  if(['add','up','down','delete'].includes(op)){
    if(op==='add'){
      if(draft.length>=40)return tell('This test has 40 questions.');
      if(!draft.some(q=>same(q,found[i])))draft.push(found[i]);
    }else if(op==='delete')draft.splice(i,1);
    else{const j=op==='up'?i-1:i+1;[draft[i],draft[j]]=[draft[j],draft[i]];}
    chosen();filter();return;
  }
  if(op==='save'){
    const refs=draft.map(({bank,id})=>({bank,id}));
    const {test}=await call('save',{name:$('#title').value,refs});
    tests.unshift(test);testId=test.id;home();return tell('Test saved in your account.');
  }
  if(op==='practice'||op==='create'){
    if(!$('#setup').reportValidity())return;
    remember();const practice=op==='practice';
    return action('create',{...prefs,private:practice,bots:practice?prefs.bots||5:prefs.bots,test:testId||'practice'});
  }
  if(op==='remove')return action(op,{id:value});
  if(op==='answer')return action(op,{index:mine().answered,choice:i});
  if(op==='fit')return action(op,{index:mine().parts.length,part:value});
  if(op==='yes'||op==='no'){
    const {id,index}=view.reviews[i];return action('grade',{id,index,correct:op==='yes'});
  }
  if(op==='end'||op==='finish')return popup(`<h2>${op==='end'?'End this game?':'Start the battle now?'}</h2>
    <p>${op==='end'?'All pilots will leave the room. Your saved test stays available.':'This closes the questions for everyone. Unused upgrades will be fitted automatically.'}</p>
    <div class="actions">${btn('dismiss','Cancel')}${btn(op==='end'?'close':'launch','Confirm','','primary')}</div>`);
  if(op==='launch'||op==='close'){modal.close();return action(op==='launch'?'finish':'close');}
  if(['again','start','bot'].includes(op))return action(op);
}
async function run(fn){
  if(busy)return;
  revision++;busy=true;app.setAttribute('aria-busy','true');
  try{await fn();}catch(e){error(e);nextPoll=0;}finally{app.removeAttribute('aria-busy');busy=false;}
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-op]');
  if(b&&!e.target.matches('.answer img')&&b.dataset.op!=='skill')run(()=>act(b.dataset.op,b.dataset.v));
  if(e.target.matches('.paper img,.answer img')){
    if(modal.open)return;
    popup(`<img class="enlarged" src="${esc(e.target.src)}" alt="Diagram">${btn('dismiss','Close')}`,true);
  }
},true);
document.addEventListener('change',e=>{
  if(e.target.id==='source'){source=e.target.value;loadBank().catch(error);}
  if(e.target.id==='year'){grade=e.target.value;filter();}
});
document.addEventListener('input',e=>{if(e.target.id==='search'){query=e.target.value;filter();}});
document.addEventListener('submit',e=>{
  e.preventDefault();
  run(async()=>{
    if(e.target.id==='setup')return act('create');
    if(e.target.id==='written')return action('answer',{index:mine().answered,text:$('#response').value});
    if(e.target.id==='login'){
      const raw=$('#email').value.trim().toLowerCase(),pass=$('#pass').value;
      const list=raw.includes('@')?[raw]:Array.from({length:9},(_,i)=>raw+(i?'.r'+(i+1):'')+'@students.sciencequest.app');
      for(const email of list)try{return await auth.signInWithEmailAndPassword(email,pass);}
      catch(err){if(!['auth/user-not-found','auth/invalid-credential','auth/wrong-password','auth/invalid-login-credentials'].includes(err.code))throw err;}
      throw Error('Check your username or email and password.');
    }
  });
});
function init(){
  if(!window.firebase||!firebase.auth||!firebase.appCheck){show('guide','<h2>Could not load Polymath sign-in</h2>'+btn('retry','Reload'));return;}
  firebase.initializeApp(FIREBASE_CONFIG);
  auth=firebase.auth();check=firebase.appCheck();check.activate('6Le98gwtAAAAAAzkjJTZXFM5D8tpjx_P4rtRuhuH',false);
  auth.onAuthStateChanged(u=>{
    uidEpoch++;modal.close();user=u&&!u.isAnonymous?u:null;
    view=null;catalog={};draft=[];tests=[];stamp='';screen='';nextPoll=0;
    if(!user)return login();
    show('connecting','<p class="wait">Connecting to Robot Arena…</p>');watch();
  });
  timer=setInterval(()=>{countdown();if(Date.now()>=nextPoll)watch();},200);
}
const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyAUSI3Uh28IeqASEp0JhH4QPaVt-O3meBo',
    authDomain: 'mathgen--app.firebaseapp.com',
    projectId: 'mathgen--app',
    storageBucket: 'mathgen--app.firebasestorage.app',
    messagingSenderId: '165654161198',
    appId: '1:165654161198:web:16c8bd60eb3a2aa7edbcbf'
  };
init();
})();
