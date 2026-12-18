// The student link and host page use the real renderer, with isolated Firebase
// and HTTP stand-ins. No live class, account or question bank is contacted.
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';

export async function checkArena(browser,root,screenshots){
  const errors=[],inputs=[];
  const question={parts:[{t:'text',lines:[[{x:'Which part takes in water?'}]]}],
    options:[[[{x:'Roots'}]],[[{x:'Flower'}]]],written:false};
  const tests=[],items=[{id:'leaf',topic:'Plant Systems',number:4,title:'Leaf',level:'P4',bank:'science'}];
  const players=[{id:'p0',seat:0,team:0,name:'Pilot 01',parts:[],answered:0,won:0},
    {id:'p1',seat:1,team:1,name:'Bot 02',parts:[],cpu:true}];
  let phase='',match='royale',launch=0,offer=false;
  const frame=()=>({time:1000,radius:550,left:80000,fx:[],units:players.map((p,i)=>({
    id:p.id,x:i?800:200,y:300,face:i?-1:1,hp:200,max:240,guard:i?0:3000,seq:1,
    skills:['shield','dash','guard','spark'],levels:[1,0,0,0],ready:[0,0,0,0]
  }))});
  const request=b=>{
    if(b.op==='tests')return {tests};
    if(b.op==='bank')return {items};
    if(b.op==='save'){
      tests.push({name:b.name,refs:b.refs,id:'fixture'});
      return {test:tests[0]};
    }
    if(b.op==='create'){phase='lobby';match=b.mode;}
    if(b.op==='start')phase='build';
    if(b.op==='answer')offer=true;
    if(b.op==='fit'){players[0].parts=[b.part];players[0].answered=1;players[0].won=1;offer=false;}
    if(b.op==='finish'){phase='battle';launch=Date.now()-200;}
    if(b.op==='move')return {round:'round',frame:frame()};
    if(!phase)return {waiting:true};
    const view={name:'Practice',mode:match,phase,round:'round',host:b.host,me:'p0',players,
      seconds:90,now:Date.now(),end:Date.now()+90000,size:1,reviews:[],private:true};
    if(phase==='build'){
      if(offer){view.last='correct';view.options=['shield','rail','armour'];}
      else if(!players[0].answered)view.question=question;
    }
    if(phase==='battle'){view.launch=launch;view.frame=frame();}
    return view;
  };
  async function open(host,width,height){
    const page=await browser.newPage({viewport:{width,height}});
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
    await page.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.hostname==='www.gstatic.com'){
        const stub='window.firebase={initializeApp(){},auth:()=>({onAuthStateChanged(fn){fn({getIdToken:async()=>"mock"})}}),appCheck:()=>({activate(){},getToken:async()=>({token:"mock"})})}';
        return route.fulfill({contentType:'application/javascript',body:stub});
      }
      if(u.hostname==='asia-southeast1-mathgen--app.cloudfunctions.net'){
        const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization, Content-Type, X-Firebase-AppCheck'};
        if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
        const body=req.postDataJSON();
        if(body.op==='move'&&!host&&width===1150){
          inputs.push(body.input);
          // Exercise rapid combinations over a delayed connection.
          await new Promise(resolve=>setTimeout(resolve,180));
        }
        return route.fulfill({headers,json:request(body)});
      }
      if(u.hostname==='polymathlc.com.sg'&&u.pathname.startsWith('/arena/')){
        const file=path.join(root,'arena',u.pathname==='/arena/'?'index.html':path.basename(u.pathname));
        if(fs.existsSync(file))return route.fulfill({path:file});
      }
      return route.fulfill({status:404,body:''});
    });
    await page.goto('https://polymathlc.com.sg/arena/'+(host?'?host=1':''));
    return page;
  }
  const host=await open(true,1366,940),student=await open(false,1150,860),mobile=await open(false,390,844);
  const shot=async(p,k)=>{
    if(screenshots)await p.screenshot({path:path.join(screenshots,'arena-'+k+'.png'),fullPage:true});
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth+2),k+' too wide');
  };
  const click=(page,op)=>page.locator('[data-op='+op+']').first().click();
  try{
    await host.waitForSelector('#setup');await shot(host,'setup');await mobile.waitForSelector('.waiting');await shot(mobile,'waiting');
    await click(host,'lab');
    const ids=await host.locator('[data-op=inspect]').evaluateAll(nodes=>nodes.map(n=>n.dataset.v));
    assert.equal(ids.length,12);
    for(const id of ids){
      await host.locator('[data-v='+id+']').click();
      assert.equal(await host.locator('.tiers svg').count(),4);
    }
    await shot(host,'workshop');await click(host,'home');
    await click(host,'edit');await host.fill('#title','P4 Plant Systems');await click(host,'add');await click(host,'save');
    await host.waitForSelector('#setup');assert.equal(tests[0].refs[0].id,'leaf');
    await click(host,'practice');await student.waitForSelector('.lobby');await click(host,'start');
    await mobile.waitForSelector('.answers');await shot(mobile,'question');await click(student,'answer');
    await student.locator('[data-v=shield]').click();await student.waitForSelector('text=Robot ready');
    await click(host,'finish');await click(host,'launch');await student.waitForSelector('#skills');
    await student.bringToFront();
    const observe=async (predicate,description)=>{
      const deadline=Date.now()+10000;
      while(!predicate()&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,40));
      assert.ok(predicate(),description);
    };
    await student.keyboard.down('d');await student.locator('#arena').click({position:{x:240,y:140}});
    await observe(()=>inputs.some(i=>i?.dx>0&&i.tap),'move and fire');
    await student.keyboard.up('d');
    for(const key of ['1','2','3','4'])await student.keyboard.press(key);
    const slots=()=>inputs.filter(i=>Number.isInteger(i?.slot)).map(i=>i.slot);
    await observe(()=>slots().length>=4,'all four inputs delivered');
    assert.deepEqual(slots(),[0,1,2,3]);
    await shot(student,'royale');
    assert.deepEqual(errors,[]);console.log('Robot Arena • student auto-entry, test builder, 48 models, motion, fire and four skills passed');
  }finally{
    await Promise.all([host.close(),student.close(),mobile.close()]);
  }
}
