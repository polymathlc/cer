import {BUILD,FRUITS} from './engine.mjs';
import {soundscape} from './audio.mjs';
import {display} from './display.mjs';
import {battle} from './battle.mjs';
import * as ui from './interface.mjs';

const preferences='poly-tide-settings-1';
function localSettings(){
  let stored;
  try{stored=JSON.parse(localStorage.getItem(preferences));}catch{}
  return {quality:['low','high','map'].includes(stored?.quality)?stored.quality:'auto',
    reduced:typeof stored?.reduced==='boolean'?stored.reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,
    auto:stored?.auto===true,dragon:stored?.dragon!==false,sound:false,region:-1,boss:-1};
}
const opTitle={
  clear:'Checking victory & preparing science…',answer:'Checking your answer…',start:'Charting your shore…',
  ask:'Loading CER Science…',release:'Checking student access…',relic:'Binding relic…',
  reset:'Preparing your test wallet…',spin:'Opening treasure…',lucky:'Opening treasure…'
};
const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));

export function open({modal,wallet,content,request,quit}){
  const settings=localSettings(),admin=wallet.tide.preview,live=wallet.live;
  const audio=soundscape();
  const listeners=new AbortController();
  const on=(el,key,fn)=>el.addEventListener(key,fn,{signal:listeners.signal});
  let w=wallet,screen,round,model,tab='home',previous='home',intent,confirmFrom;
  let busy=false,closed=false,generation=0,i=w.equipped,mode='hero',toastTimer,question,result,choice,prize,failed;
  let returning='home',rememberY=0,waiting=null,deferred;
  modal.innerHTML=`<div class="tf-root" tabindex="-1"></div>
    <div class="tf-loading" hidden><div>${ui.mark}<div role="status"></div></div></div>
    <div class="tf-toast" role="status" aria-live="polite" hidden></div>`;
  const root=modal.querySelector('.tf-root'),message=modal.querySelector('.tf-toast'),mask=modal.querySelector('.tf-loading');
  const top=document.createElement('div'),status=document.createElement('div');
  top.className='pfg-top';
  status.className='pfg-notice';status.setAttribute('role','status');
  // Use the same native dialog, DOM hierarchy and poly-game.css as /student/.
  // Do not let any of the Tidefall theme reach a CER question or verdict.
  function studentScreen(active){
    if(active){
      modal.className='pf-game';
      modal.setAttribute('aria-label','Poly Fruits');
      root.className='pfg-main';root.removeAttribute('tabindex');
      top.innerHTML=content.navigation(w,'fight');
      status.textContent='';
      modal.replaceChildren(top,status,root);
    }else if(modal.classList.contains('pf-game')){
      modal.className='tf-shell';
      modal.classList.toggle('tf-reduced',settings.reduced);
      modal.setAttribute('aria-label','Poly Fruits · Tidefall');
      root.className='tf-root';root.tabIndex=-1;
      modal.replaceChildren(root,mask,message);
    }
  }
  modal.classList.toggle('tf-reduced',settings.reduced);
  function save(){
    const {quality,reduced,auto,dragon}=settings;
    try{localStorage.setItem(preferences,JSON.stringify({quality,reduced,auto,dragon}));}catch{}
  }
  function notice(s){
    if(closed)return;
    clearTimeout(toastTimer);message.textContent=s;message.hidden=false;
    toastTimer=setTimeout(()=>{message.hidden=true;},4400);
  }
  function lock(text=''){
    busy=!!text;mask.hidden=!busy;
    mask.querySelector('[role=status]').textContent=text;
    root.setAttribute('aria-busy',String(busy));
    root.classList.toggle('tf-busy',busy);
    if(modal.classList.contains('pf-game')){
      status.textContent=busy?(tab==='science'?'Saving…':'Loading CER Science…'):'';
      for(const button of modal.querySelectorAll('button[data-do]:not([data-do=close])'))button.disabled=busy;
    }
  }
  function graphics(){
    return screen??=display(settings,notice,async()=>{
      if(closed)return;
      notice('Graphics interrupted. Switched to tactical mode.');
      if(round){
        lock('Recovering battle…');
        try{await round.restore();}catch{go('home');notice('Reopen this shore to try again.');}
        finally{lock();}
      }else if(tab==='atlas')go('atlas');
    });
  }
  function unload(){
    generation++;
    model?.close();model=null;
    round?.close();round=null;
  }
  function close(){
    if(closed)return;
    closed=true;listeners.abort();clearTimeout(toastTimer);
    unload();screen?.close();audio.close();
  }
  function current(next){
    return !!next?.tide && !next.locked && next.tide.build===BUILD && next.tide.preview===admin &&
      (admin||next.tide.published===true) && (admin||!!next.live===!!live);
  }
  async function command(op,fields={}){
    const next=await request('tide',{...fields,op,preview:admin,build:BUILD});
    if(closed)return;
    if(!current(next)){quit();return;}
    return w=next;
  }
  function go(target,keep=false){
    if(closed)return;
    const old=tab,scroll=keep?root.scrollTop:0;
    const focus=keep?document.activeElement?.dataset?.action:null;
    unload();tab=target;
    studentScreen(tab==='science'||tab==='result');
    root.dataset.tab=tab;
    const page=html=>ui.section(w,settings,html);
    switch(tab) {
      case 'home':root.innerHTML=ui.home(w,settings);break;
      case 'atlas':{
        root.innerHTML=ui.ledger(w,i,mode,settings);
        const view=root.querySelector('[data-stage]');
        const instance=generation;
        graphics().show(view,i,w.hero,mode).then(next=>{
          if(instance!==generation||closed)next?.close();else model=next;
        }).catch(()=>notice('Model unavailable. You can still choose fruit and crew.'));
        break;
      }
      case 'guide':root.innerHTML=page(ui.guide(w));break;
      case 'bestiary':root.innerHTML=page(ui.bestiary());break;
      case 'bag':root.innerHTML=page(ui.bag(w));break;
      case 'test':root.innerHTML=page(ui.testPanel(w,settings));break;
      case 'options':root.innerHTML=page(ui.options(settings));break;
      case 'confirm':root.innerHTML=page(ui.confirmAction(intent,w,i));break;
      case 'science':root.innerHTML=content.quiz(w,question);break;
      case 'result':root.innerHTML=ui.receipt(w,result,question,content,choice);break;
      case 'relic':root.innerHTML=page(ui.relics(w));break;
      case 'reveal':root.innerHTML=page(ui.reveal(w,prize));break;
      case 'failed':root.innerHTML=page(ui.panel('Could not sync','Connection to Poly Fruits',
        `<p>${ui.esc(failed)}</p><p>${waiting?'Keep this window open and reconnect to submit your victory.':'Refresh your progress to check what was saved.'}</p>
          ${ui.button('sync',waiting?'Retry submission':'Refresh progress','tf-gold')}`));break;
      default:throw Error('Unknown view');
    }
    root.scrollTop=scroll;
    let active;
    if(focus)active=[...root.querySelectorAll('button')].find(b=>b.dataset.action===focus&&!b.disabled);
    if(tab==='science')active=root.querySelector('.pfg-stem,h3');
    if(tab==='result')active=root.querySelector('.pfg-result');
    if(tab==='confirm')active=root.querySelector('.tf-pair button[data-action=back]');
    (active||root).focus({preventScroll:true});
    if(old!==tab&&tab==='atlas')audio.play('open');
  }

  async function fight(encounter) {
    unload();tab='fight';root.dataset.tab=tab;root.scrollTop=0;
    const instance=generation;
    lock('Raising the island…');await nextFrame();
    if(closed||instance!==generation)return;
    const next=await battle({root,encounter,settings,screen:graphics(),audio,save,
      onClear(input){waiting=input;act('clear',input);},
      onLost(){if(!closed){settings.quality='map';round?.pause();go('home');notice('Graphics interrupted. Retry in tactical mode.');}}
    });
    if(closed||instance!==generation){next.close();return;}
    round=next;
  }
  function study(){
    question=w.question;
    go('science');
  }
  async function recover(){
    const next=await command('view');
    if(!next)return;
    if(w.tide.phase==='question'){
      waiting=null;
      if(await command('ask'))study();
    }else if(waiting&&w.tide.phase==='retry'){
      if(await command('clear',waiting)){waiting=null;study();}
    }else{
      waiting=null;
      go(w.tide.phase==='relic'?'relic':'home');
    }
  }
  async function act(op,fields={}){
    if(busy||closed)return;
    lock(opTitle[op]||'Updating progress…');
    try{
      if(op==='sync'){await recover();return;}
      const old=w;
      const next=await command(op,fields);
      if(!next)return;
      switch(op){
        case 'start':await fight(next.encounter);break;
        case 'clear':waiting=null;study();break;
        case 'ask':study();break;
        case 'answer':
          result=next.result;choice=fields.choice;
          go('result');audio.play(result.correct?'reward':'open');break;
        case 'relic':
          go('home');audio.play('reward');notice('Relic bound for this voyage.');break;
        case 'release':
          go('home');notice(w.tide.published?'Tidefall is open to students.':'Students have returned to Classic.');break;
        case 'reset':
          i=w.equipped;mode='hero';go('home');notice('Your test wallet has been reset.');break;
        case 'spin':case 'lucky':case 'buy':
          prize=next.spin||(old.owned.length<next.owned.length?{fruit:next.equipped}:null);
          i=prize?.fruit??next.equipped;mode='hero';go('reveal');audio.play('reward');break;
        case 'equip':case 'hero':
          go('atlas',true);audio.play('open');notice(op==='hero'?'Crew updated.':FRUITS[i].name+' equipped.');break;
      }
    }catch(e){
      if(!closed){
        failed=e?.message||'Check your connection and try again.';
        go('failed');
      }
    }finally{
      lock();
      if(deferred&&!closed){
        // Polling hosts normally serialize requests. Discard older snapshots.
        const snapshot=deferred;deferred=null;
        if(snapshot.revision===w.revision)update(snapshot);
      }
    }
  }
  function start(){
    if(w.tide.phase==='question'||w.tide.phase==='refresh')return act('ask');
    if(w.tide.phase==='relic')return go('relic');
    const {boss,region}=settings;
    return act('start',admin?{boss,region}:{});
  }
  function update(next){
    if(closed)return;
    if(!current(next)){quit();return;}
    if(busy){deferred=next;return;}
    const old=w;
    w=next;
    const changed=old.tide.phase!==w.tide.phase||old.equipped!==w.equipped||
      old.hunt?.day!==w.hunt?.day||old.raid?.boss!==w.raid?.boss||old.raid?.hp>0&&!(w.raid?.hp>0);
    if(changed&&['fight','science','confirm','relic'].includes(tab)){
      waiting=null;go('home');notice('The encounter changed. Check the current shore.');return;
    }
    const balance=root.querySelector('[data-balance]');
    if(balance)balance.textContent=String(w.balance);
    if((tab==='home'||tab==='bag'||tab==='atlas')&&
      (changed||old.revision!==w.revision||old.raid?.hp!==w.raid?.hp||old.raid?.charges!==w.raid?.charges))
      go(tab,true);
  }

  function back(){
    if(closed)return;
    if(busy){if(tab!=='fight')quit();return;}
    if(tab==='fight'&&round?.back())return;
    if(tab==='home'){quit();return;}
    if(tab==='options'){go(returning);root.scrollTop=rememberY;return;}
    if(tab==='confirm'){go(confirmFrom);return;}
    if(tab==='bestiary'){go('guide');return;}
    if(tab==='bag'||tab==='atlas'){
      const target=previous;previous='home';
      go(target===tab?'home':target);return;
    }
    if(tab==='failed'&&waiting){
      if(!window.confirm('Leave without submitting your victory? This shore may need to be replayed.'))return;
      waiting=null;
    }
    go('home');
  }
  function toggleSound(){
    settings.sound=audio.enable(!settings.sound);
    const node=root.querySelector('[data-action=sound]');
    if(node){
      const name=settings.sound?'Mute sound':'Turn on sound';
      node.title=name;node.setAttribute('aria-label',name);node.innerHTML=ui.icon(settings.sound?'sound':'mute');
    }
    if(settings.sound)audio.play('open');
  }
  function confirm(){
    if(tab!=='confirm')return;
    if(intent==='publish'){
      if(!admin||!w.tide.canPublish)return;
      return act('release',{published:!w.tide.published,expected:w.tide.release});
    }
    if(['full','starter','raid'].includes(intent))return act('reset',{
      starter:intent==='starter',raid:intent==='raid',boss:settings.boss
    });
    if(intent==='spin'||intent==='lucky')return act(intent);
    if(intent==='buy')return act('buy',{id:i});
  }
  on(modal,'click',e=>{
    e.stopPropagation();
    if(closed)return;
    const target=e.target.closest('button');
    if(!target||target.disabled)return;
    if(target.dataset.do==='close'){quit();return;}
    if(busy||content.zoomPicture(e.target))return;
    let action=target.dataset.action||target.dataset.do;
    if(target.dataset.do){
      if(action==='fight')action='home';
      if(action==='shop'||action==='hero')action='atlas';
    }
    if(!action)return;
    if(action!=='sound')audio.play('press');
    const [op,arg]=action.split('-');
    const id=Number(arg);
    switch(op){
      case 'quit':quit();break;
      case 'back':back();break;
      case 'home':case 'guide':case 'bestiary':go(op);break;
      case 'start':start();break;
      case 'sync':act('sync');break;
      case 'atlas':
        if(tab!=='reveal')i=w.equipped;
        previous=tab==='bag'?'bag':'home';mode='hero';go('atlas');
        if(target.dataset.do==='hero')root.querySelector('.tf-crew')?.scrollIntoView({block:'nearest'});
        break;
      case 'bag':previous=tab==='atlas'?'atlas':'home';go('bag');break;
      case 'test':if(admin)go('test');break;
      case 'options':
        if(tab==='options'){back();break;}
        returning=tab;rememberY=root.scrollTop;go('options');break;
      case 'sound':toggleSound();break;
      case 'publish':case 'starter':case 'full':case 'raid':
        if(!admin||op==='publish'&&!w.tide.canPublish)return;
        intent=op;confirmFrom=tab;go('confirm');break;
      case 'buy':case 'spin':case 'lucky':
        intent=op;confirmFrom=tab;go('confirm');break;
      case 'confirm':confirm();break;
      case 'fruit':
        i=id;if(mode==='dragon'&&!ui.dragon(i))mode='hero';
        go('atlas',true);break;
      case 'form':mode=arg;go('atlas',true);break;
      case 'hero':
        mode='hero';if(id===w.hero)go('atlas',true);else act('hero',{id});break;
      case 'equip':act('equip',{id:i});break;
      case 'pause':round?.pause();break;
      case 'resume':round?.resume();break;
      case 'abandon':round?.leave();break;
      case 'stay':round?.stay();break;
      case 'morph':round?.morph();break;
      case 'answer':
        if(tab==='science')act('answer',{token:question.token,choice:id});
        break;
      case 'relic':
        if(tab==='relic')act('relic',{id});break;
      case 'continue':
        if(w.tide.phase==='relic')go('relic');
        else if(result.mode==='refresh'&&w.tide.phase==='refresh')act('ask');
        else go('home');
        break;
    }
  });
  on(root,'change',e=>{
    const node=e.target,key=node.dataset.setting;
    if(busy||!key||!Object.hasOwn(settings,key))return;
    settings[key]=node.type==='checkbox'?node.checked:['region','boss'].includes(key)?Number(node.value):node.value;
    if(['quality','reduced'].includes(key)){screen?.close();screen=null;}
    modal.classList.toggle('tf-reduced',settings.reduced);
    save();
  });
  on(window,'blur',()=>round?.pause());
  on(document,'visibilitychange',()=>{
    if(document.hidden)round?.pause();
    audio.quiet(document.hidden);
  });
  on(window,'resize',()=>round?.resize());
  on(window,'pagehide',()=>quit());
  go('home');
  return {close,back,update};
}
