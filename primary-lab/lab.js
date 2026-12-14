/* Polymath Learning Centre • Primary 4 Science. No accounts or data collection. */
'use strict';
(() => {
const $=id=>document.getElementById(id);
const menu={
 matter:['Matter','Is the cup empty?','Lower a cup with dry tissue inside. Predict what happens if the air can escape.','Inverted cup','mass',cup],
 mass:['Matter','Does air have mass?','Use the same rigid ball before and after adding air. Which reading will be greater?','Electronic balance','measure',mass],
 states:['Matter','What stays the same?','Change the space inside a sealed chamber. Watch the outline and volume of the sample.','Shape and volume','matter',states],
 measure:['Matter','Read the water level','Read the bottom of the curved surface. How far will it rise when a solid sinks?','Measuring cylinder','states',cylinder],
 body:['Human systems','Your body in action','Choose a system. Look for the part that moves and decide what job it does.','Body model','digestion',body],
 digestion:['Human systems','A bite of toast','Follow the food through five parts. Where does digested food enter the blood?','Digestive system','body',digestion],
 plants:['Plant systems','From root to leaf','Change the light or water supply. What can the plant still do?','Plant model','observe',plant],
 observe:['Plant systems','Plant detective','Choose a part to magnify. Describe one detail you can see before you explain its job.','Hand lens','plants',observe]
};
let current,animation,turn=0;
const br='#174858',green='#076859',blue='#1879b9',ocean='#83d4ea',pink='#b13063',amber='#e9972e';
const svgNS='http://www.w3.org/2000/svg';
const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
const cap=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const smooth=t=>{t=cap(t);return t*t*(3-2*t)};
const lerp=(a,b,t)=>a+(b-a)*t;
const pp=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
const path=(d,f='none',c=br,w=2.4,more='')=>'<path d="'+d+'" fill="'+f+'" stroke="'+c+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round" '+more+'/>';
const oval=(x,y,w,h,f,c='none',z=2)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+w+'" ry="'+h+'" fill="'+f+'" stroke="'+c+'" stroke-width="'+z+'"/>';
const dot=(x,y,r,f,c='none',w=2)=>oval(x,y,r,r,f,c,w);
const box=(x,y,w,h,r,f,c='none',sw=2)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+f+'" stroke="'+c+'" stroke-width="'+sw+'"/>';
const label=(x,y,s,k='',al='middle')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+al+'" class="'+k+'">'+s+'</text>';
const arrow=(x,y,u,v,c=br)=>path('M'+x+' '+y+'L'+u+' '+v,'none',c,2,'marker-end="url(#head)"');
const dashed=(a,b,c,d,col=br)=>path('M'+a+' '+b+'L'+c+' '+d,'none',col,1.7,'stroke-dasharray="4 5"');
const g=(t,contents,op=1)=>'<g transform="'+t+'" opacity="'+op+'">'+contents+'</g>';
const at=(x,y,content,op)=>g('translate('+x+' '+y+')',content,op);
const drop=(x,y,r=1,c=blue)=>g('translate('+x+' '+y+') scale('+r+')',path('M0 -11 Q13 2 5 7 A8 8 0 0 1 -5 7 Q-13 2 0 -11Z',c,br,1.1)+path('M-4 1Q-6 4 -2 6','none','#fff',1.7));
function motionDot(d,t,r=5,col=blue){
 const route=document.createElementNS(svgNS,'path');
 route.setAttribute('d',d);
 const pt=route.getPointAtLength(route.getTotalLength()*cap(t));
 return dot(pt.x,pt.y,r,col,'white',1.65);
}
function picture(s,desc){
 $('view').innerHTML='<svg viewBox="0 0 400 300" role="img" aria-labelledby="pic"><title id="pic">'+desc+'</title><defs>'+
 '<linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#b1e8ef"/><stop offset="1" stop-color="#74c9e2"/></linearGradient>'+
 '<linearGradient id="orb" x2="0.85" y2="0.7"><stop stop-color="#e0f8f1"/><stop offset=".65" stop-color="#68c7bb"/><stop offset="1" stop-color="#31a292"/></linearGradient>'+
 '<marker id="head" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto-start-reverse"><path d="M0 0L6 3L0 6Z" fill="'+br+'"/></marker></defs>'+s+'</svg>';
}
function animate(duration,render,done){
 cancelAnimationFrame(animation);
 const ticket=++turn;let start,prev=-99;
 function loop(t){
  if(ticket!==turn)return;
  if(start===undefined)start=t;
  const frac=motion.matches||!duration?1:Math.min(1,(t-start)/duration);
  if(t-prev>26||frac===1){render(frac);prev=t}
  if(frac===1){if(done)done();return}
  animation=requestAnimationFrame(loop)
 }
 if(!duration||motion.matches){render(1);if(done)done()}else animation=requestAnimationFrame(loop)
}
const set=(id,txt)=>{$(id).textContent=txt};
function feedback(heading,notice,reason,challenge){
 set('result',heading);set('notice',notice);set('explain',reason);set('try',challenge)
}
function row(title=''){
 let div=document.createElement('div');if(title){let l=document.createElement('span');l.className='controlname';l.textContent=title;div.append(l)}
 let controls=document.createElement('div');controls.className='row';div.append(controls);$('controls').append(div);return controls
}
function add(parent,txt,call,cls=''){
 let b=document.createElement('button');b.type='button';b.textContent=txt;b.onclick=call;b.className=cls;parent.append(b);return b
}
function choose(title,items,sel,change){
 const r=row(title);
 const boxes=items.map((txt,i)=>add(r,txt,()=>{mark(i);change(i)}));
 function mark(i){boxes.forEach((b,n)=>b.setAttribute('aria-pressed',String(i===n)))}
 mark(sel);return mark
}
function slider(title,min,max,step,value,text,onchange){
 const div=document.createElement('div');div.className='slide';
 const id='range'+$('controls').children.length;
 div.innerHTML='<label for="'+id+'">'+title+'<span></span></label><input id="'+id+'" type="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'">';
 const el=div.querySelector('input');const display=div.querySelector('span');
 const val=()=>{display.textContent=text(+el.value);el.setAttribute('aria-valuetext',display.textContent)};
 el.oninput=()=>{val();onchange(+el.value)};val();$('controls').append(div);
 return el
}
function open(){
 let id=location.hash.slice(1);
 if(!Object.hasOwn(menu,id))id='matter';
 const [group,title,prompt,tool,related,run]=menu[id];
 current=id;turn++;cancelAnimationFrame(animation);
 document.title=title+' · Polymath Science';
 set('category',group);set('num',String(Object.keys(menu).indexOf(id)+1).padStart(2,'0')+' / 08');
 set('title',title);set('prompt',prompt);set('instrument',tool);$('jump').value=id;
 $('controls').replaceChildren();$('think').open=false;$('related').innerHTML='<a class="link" href="#'+related+'"><span>Try next</span>'+menu[related][1]+'</a>';
 run()
}
function cup(){
 let depth=0,leak=0;
 const r=row(),lower=add(r,'Lower cup',()=>move(depth<.5?1:0,leak),'run'),vent=add(r,'Open air hole',()=>move(depth,1));
 function draw(d,h){
  let top=22+135*d,bottom=top+102,level=147;
  // A little water enters as trapped air is compressed. Opening the vent allows the cup to flood.
  let w=Math.min(bottom,lerp(bottom-Math.max(0,bottom-level)*.063,level,h));
  let p=oval(200,275,159,11,'#cfdfdf')+box(37,115,326,151,9,'#ebf5f5')+box(37,level,326,266-level,8,'url(#water)')+
  path('M37 112V255Q37 266 48 266H352Q363 266 363 255V112','none',br,3)+path('M37 147H363','none',blue,2);
  p+=box(143,top,114,Math.max(0,w-top),3,'#fff7dd')+path('M143 '+bottom+'V'+(top+6)+'Q143 '+top+' 150 '+top+'H224M246 '+top+'H250Q257 '+top+' 257 '+(top+6)+'V'+bottom,'none',br,4);
  if(h<.08)p+=box(222,top-5,26,8,2,pink,br,1.7);
  const wet=h>.91&&d>.9;
  p+=at(184,top+18,path('M-36 -13L-20 -10L-5 -13L8 -10L34 -13L33 11L23 8L8 14L-12 9L-25 13L-34 8Z',wet?'#5b95d2':'white','#6f8499',1.4)+path('M-25 0L-8 4L4 -2L21 2','none',wet?'#215b93':'#a5bdc6',1.3));
  p+=label(82,top+23,wet?'Wet tissue':'Tissue','small')+arrow(119,top+20,145,top+18);
  if(w>top+60)p+=label(200,top+65,'Air');
  if(h>.09&&h<.98)p+=pp(8,i=>{let t=cap((h-.085-i*.051)*2.1);return t>0&&t<1?dot(235+Math.sin(t*6+i)*3,top+7-19*t,3+2*t,'white',blue,1.4):''});
  if(h>.05&&d>.9)p+=label(299,107,'Air escapes','small','middle')+arrow(257,114,238,142);
  else if(h<.05)p+=label(302,top+(d>.7?-24:-1),'Closed','small')+arrow(267,top+(d>.7?-23:-5),252,top-3);
  p+=label(306,237,'Water')+path('M52 159V237','none','#d9f7ff',5);
  picture(p,wet?'Water reaches the tissue through the open bottom as air escapes.':d>.7?'The cup is under water. A pocket of air protects the tissue.':'Cup with tissue fixed inside it, above a water tank.')
 }
 function status(){
  lower.disabled=leak>0;lower.textContent=depth?'Lift cup':'Lower cup';
  vent.disabled=!depth||leak>0;vent.textContent=leak?'Hole open':'Open air hole';
  feedback(leak?'Water reaches the tissue':depth?'The tissue stays dry':'Make a prediction',leak?'Bubbles left the submerged cup. Water entered through its open bottom. Tap Reset to repeat.':depth?'Air is trapped above the water. Open the air hole at the top while the cup is submerged.':'The cup is upside down. Its bottom edge is open and its tiny top hole is blocked.',leak?'Air occupied space in the cup. As air escaped, water filled the space it left.':'A small amount of water pushes in and squeezes the trapped air. That air still occupies most of the space, so water cannot reach the tissue.','How could you let the air out without making a hole?')
 }
 function move(d,h){const old=depth,from=leak;
  lower.disabled=true;vent.disabled=true;
  animate(d===old?1700:1150,t=>draw(lerp(old,d,smooth(t)),lerp(from,h,smooth(t))),()=>{depth=d;leak=h;status()})
 }
 draw(0,0);status()
}
function mass(){
 let sample=0,n=0,zero=0,shown=140;
 const names=['Air in a ball','Stones in a tray'],base=[140,65],each=[2,40],unit=['pumpful','stone'];
 const tray=()=>sample===1;
 choose('What will you measure?',names,0,i=>{if(sample===i)return;turn++;cancelAnimationFrame(animation);sample=i;n=0;zero=0;shown=base[i];draw(1,0);status()});
 const controls=row(),more=add(controls,'Add air',()=>step(n+1),'run'),less=add(controls,'Remove',()=>step(n-1)),tare=add(controls,'Zero',()=>{zero=base[sample];shown=0;draw(1,0);status()});
 function status(){
  more.textContent=tray()?'Add stone':'Add air';more.disabled=n===3;
  less.textContent=tray()?'Lift one out':'Let air out';less.disabled=n===0;
  tare.textContent=zero?'Zeroed':'Zero';tare.disabled=n!==0||zero>0;
  feedback(shown+' g'+(zero?' added':' in total'),(n===0?'Start with the '+(tray()?'tray.':'rigid ball.'):'You added '+n+' '+unit[sample]+(n===1?'':'s')+'.')+' '+(zero?'The display leaves out the starting mass.':'The starting mass is '+base[sample]+' g.'),tray()?'The balance reads the mass of everything on it. Zero the empty tray first, or subtract its mass from the total to find the mass of just the stones.':'The ball has a fixed outer volume. Each measured pumpful in this model adds 2 g of air. The reading rises because air has mass.',tray()?'Can you find the mass of two stones in two different ways?':'Predict the change after two equal pumpfuls. Check it on the balance.')
 }
 function step(count){
  const from=n,old=shown;const dest=base[sample]+count*each[sample]-zero;
  more.disabled=less.disabled=tare.disabled=true;
  animate(950,t=>{shown=Math.round(lerp(old,dest,smooth((t-.5)*2)));draw(t,count-from)},()=>{n=count;shown=dest;draw(1,0);status()})
 }
 function draw(t,dir){
  let a=oval(200,267,142,12,'#c9dddd')+box(85,191,230,73,14,'#478b87',br,3)+box(79,179,242,20,6,'#a9d8ce',br,3)+box(133,210,134,42,6,'#ebf4cc',br,2)+label(200,239,shown+' g','mono')+dot(106,229,9,'#ffcc84',br)+dot(291,229,9,'#eaf5f3',br);
  if(tray()){
   a+=path('M75 142L84 172Q85 178 95 178H305Q315 178 316 172L325 142Z','#f8c580',br)+label(200,166,'Tray · 65 g','small');
   for(let i=0;i<Math.max(n,n+dir);i++){
    let y=122;if(i===n&&dir===1)y=lerp(20,122,smooth(t*1.4));if(i===n-1&&dir===-1)y=lerp(122,-40,smooth(t));
    a+=at(133+67*i,y,path('M-25 17Q-31 4 -18 -10Q-9 -23 8 -17L23 -8Q36 11 17 19L-6 20Z','#97abc0',br,2.4)+path('M-14 -4Q-8 -12 5 -10','none','#cfdfeb',4))
   }
   a+=label(200,55,'Identical stones')
  }else{
   a+=dot(200,110,69,'url(#orb)',br,3)+path('M145 101Q152 69 184 58','none','white',5)+box(194,32,12,12,3,'#f1ce8a',br,2);
   a+=label(200,107,'Rigid ball')+label(200,130,'Start · 140 g','small');
   if(dir){
    const k=dir===1?t:1-t;
    a+=pp(4,i=>{let u=cap((k-i*.07)*1.27);return dot(200+Math.sin(u*3.14)*34,6+66*u,3.5,blue,'white',1.2)})
   }
   a+=label(72,78,'Air added','small')+label(72,101,(n+(t>.7?dir:0))*2+' g','mark')
  }
  picture(a,(tray()?'Tray':'Rigid ball')+' on a balance reading '+shown+' g.')
 }
 draw(1,0);status()
}
function states(){
 let state=1,vol=200,shown=200;
 const names=['Solid','Liquid','Gas'];
 choose('Choose a sample',names,state,i=>{state=i;shown=vol;animate(380,t=>draw(shown,.5+.5*t));status()});
 const input=slider('Space available',200,400,50,200,x=>x+' ml',x=>resize(x,240));
 let a=row();add(a,'Make narrow',()=>resize(200,1100));add(a,'Make wide',()=>resize(400,1100));
 function resize(n,ms){
  const start=shown;vol=n;input.value=n;input.setAttribute('aria-valuetext',vol+' ml');input.previousElementSibling.querySelector('span').textContent=vol+' ml';
  animate(ms,t=>{shown=lerp(start,vol,smooth(t));draw(shown)},status)
 }
 function status(){
  const amount=state===2?vol:100;
  feedback(names[state]+' volume · '+amount+' ml',[
   'This block keeps its shape and its volume when the wall moves.',
   'The liquid takes the shape of the lower part of the chamber. Its volume stays at 100 ml.',
   'The same gas fills all the space available. Its shape and volume change with the chamber.'
  ][state],'The coloured region shows the sample. No sample is added or removed. A wall slides to change the space. The uncoloured space is left out of this model.',state===2?'Would the gas have a smaller mass in a narrower chamber?':'Try all three. Which one changes both shape and volume?')
 }
 function draw(v,op=1){
  const w=v*.52,h=164,b=236,x=79,top=b-h,sampleArea=.52*100*h;
  let a=oval(212,251,172,10,'#d7e8e4')+box(59,58,258,186,5,'#dce8e6',br,2)+box(x,top,w,h,1,'#fff',br,2);
  a+=box(x+w,top-3,14,h+6,3,'#718c9b',br,2)+box(x+w+14,141,364-x-w-14,20,3,'#9cb6bf',br)+box(358,119,15,64,7,'#efae68',br);
  if(state===0){
   const side=Math.sqrt(sampleArea);
   a+=at(x+5,b-side,box(0,0,side,side,4,'#efae68',br,2.2)+path('M8 25Q36 16 83 26M7 61Q39 50 85 61M11 72Q28 66 48 70','none','#bb6e2e',2),op);
  }
  if(state===1){
   let depth=sampleArea/w;
   a+=at(x,b-depth,box(0,0,w,depth,1,'url(#water)',blue,1.8)+path('M0 0H'+w,'none',blue,2.5),op)
  }
  if(state===2){a+=at(x,top,box(0,0,w,h,1,'#efe1f5',pink,1.6),op)}
  let y=state===2?top+h*.5:state===1?b-sampleArea/w*.5:b-46;
  a+=label(x+(state===0?51:w*.5),y+5,(state===2?Math.round(v):100)+' ml','mark')+label(x+w*.5,40,Math.round(v)+' ml')+dashed(x,53,x+w,53)+path('M'+x+' 49v8M'+(x+w)+' 49v8');
  a+=label(200,280,names[state]+' sample')+label(352,83,'Sliding','small')+label(352,100,'wall','small')+arrow(342,105,x+w+8,90);
  picture(a,names[state]+' in a chamber with '+Math.round(v)+' ml of space. Sample volume '+(state===2?Math.round(v):100)+' ml.')
 }
 draw(vol);status()
}
function cylinder(){
 let base=40,stone=0,fraction=0,settled=true,shown=40;
 const rocks=[0,12,24];
 choose('Choose what to put in the water',['Nothing','Stone A','Stone B'],0,k=>{select(k)});
 const input=slider('Starting liquid',30,60,10,base,x=>x+' ml',v=>{base=v;update()});
 const show=add(row(),'Check my reading',()=>{revealed=!revealed;show.textContent=revealed?'Hide reading':'Check my reading';draw();status()},'run');
 let revealed=false;
 function select(k){
  if(k===stone&&settled)return;
  const old=stone,from=fraction,st=shown;
  settled=false;revealed=false;show.textContent='Check my reading';show.disabled=true;
  animate(old&&k?1800:1200,t=>{
    const mid=old&&k?.5:old?1:0;
    if(t<mid){stone=old;fraction=from*(1-smooth(t/mid))}else{stone=k;fraction=k?smooth((t-mid)/(1-mid)):0}
    shown=lerp(st,base,smooth(t));draw()
  },()=>{stone=k;fraction=k?1:0;shown=base;settled=true;show.disabled=false;draw();status()})
 }
 function update(){const from=shown;revealed=false;show.textContent='Check my reading';stone=[...$('controls').querySelectorAll('button')].findIndex(b=>b.getAttribute('aria-pressed')==='true');fraction=stone?1:0;
  animate(450,t=>{shown=lerp(from,base,smooth(t));draw()},()=>{settled=true;show.disabled=false;status()})
 }
 function status(){
  const n=rocks[stone];
  feedback(revealed?(base+n)+' ml on the scale':'Read at eye level',revealed&&stone?'The water level rises by '+n+' ml. That is the volume of the fully submerged stone.':revealed?'The bottom of the curve is at the '+base+' ml mark.':'Each small step is 2 ml. Read where the dotted line meets the scale, then check.',stone?'A fully submerged stone takes up space. The rise in the reading is the volume of water it pushes aside. The amount of liquid stays the same.':'Read the lowest point of the curve from the side. Looking from above or below can give an incorrect reading.','Change the starting liquid. Does the same stone cause the same rise?')
 }
 function draw(){
  const x=143,b=254,scale=2.08,w=112,n=rocks[stone];
  const sh=n===24?84:n===12?48:0,sy=lerp(-90,b-sh-2,fraction),end=b-sh-2;
  const h=cap((sy+sh-(b-shown*scale))/(sh-n*scale||1)),level=shown+n*h,y=b-level*scale;
  let a=oval(200,282,116,8,'#d1e1e0')+box(118,262,162,13,6,'#8fb8bf',br,2)+path('M143 32V252Q143 262 152 262H246Q255 262 255 252V32L268 23','white',br,3)+path('M143 '+(y-8)+' Q150 '+y+' 161 '+y+' H237 Q248 '+y+' 255 '+(y-8)+'V252Q255 261 246 261H152Q143 261 143 252Z','url(#water)',blue,1.9);
  a+=label(197,26,'ml','small');
  if(stone&&sy+sh>0)a+=at(201,sy,g('scale('+(stone===1?.9:1.05)+' '+sh/80+')',path('M-27 77Q-42 60 -31 23Q-21 0 1 0Q27 1 34 40Q41 64 22 78Q0 84 -27 77Z','#8194ac',br,2)+path('M-22 27Q-14 10 1 11','none','#dce8ea',4)+label(0,47,stone===1?'A':'B','light')));
  for(let i=0;i<=100;i+=2){
   const yy=b-i*scale,major=i%10===0;
   a+=path('M143 '+yy+'h'+(major?21:10),'none',br,major?2:1.25);
   if(major)a+=label(134,yy+5,i,'small','end')
  }
  a+=dashed(142,y,325,y,pink)+dot(198,y,3.6,pink);
  a+=at(340,y,path('M-19 0Q0 -20 19 0Q0 20 -19 0Z','#fff',br,1.75)+dot(0,0,6.5,br)+dot(-2,-2,1.75,'white'));
  if(revealed&&settled)a+=label(323,y-19,Math.round(level)+' ml','mark');
  else a+=label(337,y+28,'Eye level','small');
  if(stone&&settled)a+=label(66,177,'Before','small')+label(66,197,base+' ml','mark');
  picture(a,stone?'The bottom of the curved water surface is '+Math.round((level-base)/2)+' small steps above '+base+' ml.':'A cylinder contains '+base+' ml of water.')
 }
 draw();status()
}
function body(){
 let id=0;
 const jobs=[
  ['Skeletal','Support and protection','The shape of your rib cage supports your chest. The ribs surround your heart and lungs.','Your skeleton gives your body shape, supports it and protects organs. Your skull protects your brain.','Which organs would be less protected if you had no rib cage?'],
  ['Muscular','Making a movement','A muscle shortens and pulls on a bone. The forearm moves at the elbow.','Muscles work with the skeleton to move body parts. The muscle is joined to bones. In this model only one contracting muscle is shown.','Watch the elbow as the hand moves. Is the bone getting shorter?'],
  ['Respiratory','Taking air in and out','Air moves down the windpipe into the lungs, then out again.','Your respiratory system takes in oxygen and removes carbon dioxide. Oxygen from air in the lungs enters the blood.','What would you expect to happen to your breathing after a fast run?'],
  ['Circulatory','Moving blood','The heart pumps blood to other parts of the body. Blood returns to the heart.','Blood carries oxygen and digested food to body parts and takes away wastes such as carbon dioxide. The diagram follows one route from the heart and back.','Which system brings oxygen into the body before the blood carries it?'],
  ['Digestive','Breaking food down','Teeth cut and crush food. The tongue helps mix it with saliva.','Digestion breaks food into simpler substances that can be absorbed. It begins in the mouth and continues in the stomach and small intestine.','Follow the toast in the next activity. Where is most digested food absorbed?']
 ];
 choose('',jobs.map(x=>x[0]),id,i=>{id=i;play()});
 add(row(),'Play action',play,'run');
 const torso=()=>path('M165 39V62L115 80Q88 85 85 117L83 251H124L130 204L140 279H260L270 204L276 251H317L314 117Q312 85 285 80L235 62V39','#e6f2ef','#88b7b0',2.4);
 const heart=(x,y,r)=>g('translate('+x+' '+y+') scale('+r+')',path('M0 -12C-26 -46 -69 -4 0 39C69 -4 26 -46 0 -12Z','#e8687b','#85254e',3)+path('M-21 -9Q-16 -17 -9 -11','none','#ffdfd1',4));
 const lungs=(r=1)=>{
  let s=path('M200 31V115L165 147M200 115L235 147','none',br,17)+path('M200 31V115L165 147M200 115L235 147','none','#8fd3d9',11);
  for(let i of [-1,1])s+=g('translate(200 115) scale('+(r*i)+' '+r+')',path('M18 -11Q21 -37 40 -19Q74 9 74 89Q76 113 54 110L16 97Q3 94 6 69Z','#f3a7a2','#933e5d',2.5)+path('M-1 1L36 34L52 69M36 34L54 40M36 34L31 65','none','#b65e6a',4));
  return s
 };
 function draw(k){
  let a='',r=Math.pow(Math.sin(k*Math.PI),2);
  if(id===0){
   a=torso()+lungs(.86)+heart(215,169,.7);
   a+=g('',path('M201 72V250','none',br,21)+path('M201 72V250','none','#f1d9ae',16)+pp(7,i=>{
    const h=78+i*24;
    return [-1,1].map(f=>{
     const d='M201 '+(h+18)+'Q'+(201+f*(108-i))+' '+(h+22)+' '+(201+f*(77-i))+' '+(h+10)+'Q'+(201+f*66)+' '+(h-2)+' 201 '+h;
     return path(d,'none',br,12)+path(d,'none','#fff1cf',7)
    }).join('')
   })+path('M201 89V218','none',br,19)+path('M201 89V218','none','#fce4b7',14),.12+.88*smooth(k*2));
   a+=label(64,70,'Ribs')+arrow(79,76,134,109)+label(201,286,'Chest · front view','small')
  }else if(id===1){
   const phi=(-6-65*r)*Math.PI/180,x=149,y=215,h=139,fx=x+h*Math.cos(phi),fy=y+h*Math.sin(phi);
   a+=path('M121 43L149 215L'+fx+' '+fy,'none','#cde8df',54);
   const bone=(x,y,u,v)=>path('M'+x+' '+y+'L'+u+' '+v,'none',br,19)+path('M'+x+' '+y+'L'+u+' '+v,'none','#ffdfa2',13)+dot(x,y,12,'#ffdfa2',br)+dot(u,v,12,'#ffdfa2',br);
   a+=bone(115,45,149,215)+bone(149,215,fx,fy)+dot(fx+Math.cos(phi)*18,fy+Math.sin(phi)*18,19,'#f1c7af',br);
   const ux=x+49*Math.cos(phi),uy=y+49*Math.sin(phi);
   a+=path('M118 53Q'+(187+12*r)+' 103 '+ux+' '+uy,'none','#802758',13+15*r)+path('M118 53Q'+(187+12*r)+' 103 '+ux+' '+uy,'none','#ee7888',9+15*r);
   a+=label(61,236,'Elbow')+arrow(95,228,130,218)+label(65,143,'Bone')+arrow(88,137,114,139)+label(145,20,'Muscle')+arrow(149,26,148,70)+label(200,279,'Arm · side view','small');
  }else if(id===2){
   a=torso()+lungs(.84+.22*r)+label(118,40,'Windpipe')+arrow(162,36,186,36)+label(205,267,'Lungs');
   for(let i of [-1,1]){
    let d='M200 25V115L'+(200+i*34)+' 149L'+(200+i*52)+' 184';
    for(let j=0;j<3;j++)a+=motionDot(d,k===1?.14+j*.065:cap((k>.5?1-k:k)*2.5-j*.11),5.6,blue)
   }
   a+=label(342,39,k<.5?'Air in':'Air out','mark')+(k<.5?arrow(249,27,249,64):arrow(249,64,249,27))
  }else if(id===3){
   const d='M182 91C47 92 50 216 156 234Q198 244 245 233C338 215 357 92 219 91';
   a+=box(121,214,158,44,15,'#f6e1d2','#d48c56',2)+path(d,'none','#982452',19)+path(d,'none','#fac6cf',14);
   a+=pp(6,i=>motionDot(d,(k+i/6)%1,6.8,'#c44163'))+heart(200,87,.95+.12*Math.sin(k*8*Math.PI));
   a+=label(200,40,'Heart')+label(200,285,'Body parts')+label(200,174,'Blood','mark')+arrow(58,121,58,187)+arrow(345,187,345,121)
  }else{
   const lift=-20*r;
   a+=oval(200,147,132,111,'#f7aba8','#913d5d',3)+oval(200,149,112,87,'#762f48');
   a+=oval(200,196+lift,85,35,'#ef7f99','#8c3a58',2);
   for(let i=0;i<6;i++)a+=box(112+i*30,66,27,47,8,'#fff8e9',br,1.7)+box(112+i*30,177+lift,27,41,8,'#fff8e9',br,1.7);
   const z=smooth(k*1.9);
   a+=pp(6,i=>box(167+(i%3)*(19+z*15)-z*14,119+Math.floor(i/3)*(19+z*6),20-z*9,19-z*9,5,'#f8b454','#984a27',1.6));
   a+=label(200,25,'Teeth')+arrow(200,31,200,62)+label(200,284,'Food in the mouth','small')
  }
  picture(a,jobs[id][0]+' system. '+jobs[id][2])
 }
 function play(){feedback(...jobs[id].slice(1));animate([1600,2800,3600,3600,2000][id],t=>draw(t))}
 play()
}
function digestion(){
 const track=[
  ['Mouth','Teeth break food into smaller pieces. Saliva starts the digestion of some food.'],
  ['Gullet','The gullet pushes the swallowed food towards the stomach.'],
  ['Stomach','Food is churned and mixed with digestive juices. Digestion continues.'],
  ['Small intestine','Digestion is completed. Most digested food is absorbed into the blood here.'],
  ['Large intestine','More water is absorbed from the undigested material. The remaining waste leaves the body later.']
 ];
 const points=[
  'M136 48L154 48Q190 48 190 76',
  'M190 76V111Q190 128 202 129Q227 98 243 130Q251 158 217 158',
  'M217 158Q181 146 176 168Q176 174 208 177Q241 181 220 193H183Q158 193 170 208H222',
  'M222 208Q239 215 220 223H174Q159 223 148 231L148 173Q148 158 164 158H253Q264 158 264 177V240Q264 249 249 249H211Q200 249 200 268'
 ];
 let idx=0;
 const mark=choose('Choose a stop',track.map(x=>x[0]),0,i=>move(i));
 const actions=row();const back=add(actions,'Back',()=>move(idx-1));const next=add(actions,'Follow the food',()=>move(idx===4?0:idx+1),'run');
 function draw(id,t=1,prev=id){
  let a=path('M189 10Q143 5 137 38L126 47L135 51Q132 79 165 79L165 91Q118 95 107 137V275H287V136Q286 104 221 92V71Q245 36 216 16Z','#e8f4f1','#98beb7',2)+dot(154,32,3,br);
  const strokes=(d,c,w=13)=>path(d,'none','#854669',w+4)+path(d,'none',c,w);
  a+=strokes('M137 48L156 48Q190 48 190 76V111Q190 128 202 129','#f5b6a1',11);
  a+=path('M194 124Q202 123 211 115Q241 99 248 134Q256 166 223 167Q191 153 181 164L172 162Q175 146 195 140Z','#f89991','#854669',2.5);
  a+=strokes('M207 153Q176 146 176 168Q176 174 208 177Q241 181 220 193H183Q158 193 170 208H222Q239 215 220 223H174Q159 223 148 231','#ffc88e',9.8);
  a+=strokes('M148 232L148 173Q148 158 164 158H252Q264 158 264 177V236Q264 249 249 249H211Q200 249 200 268','#da78a0',13);
  const calls=[[67,34,125,47],[298,64,201,75],[310,111,253,129],[75,184,185,200],[331,217,272,222]];
  calls.forEach(([x,y,u,v],i)=>{
   let left=x<150,q=i===3||i===4;
   const str=q?track[i][0].split(' '):[track[i][0]];
   a+=label(x,y,str[0],id===i?'mark':'small')+(q?label(x,y+16,str[1],id===i?'mark':'small'):'');
   a+=arrow(x+(left?34:-33),y+(q?5:-1),u,v)
  });
  if(id===3&&t>.55)a+=pp(4,i=>motionDot('M225 208Q255 188 297 165H370',cap((t-.55)*3.2-i*.17),4.6,pink))+label(332,151,'To blood','small mark');
  if(id===4&&t>.52)a+=drop(282,237,.69)+drop(300,244,.62)+label(338,251,'Water','small');
  if(prev===id||id===prev+1){
   if(id===0)a+=dot(136,48,8,amber,'#773808',1.6);
   else a+=motionDot(points[id-1],prev===id?1:smooth(id===3?t*1.65:t),7.5,amber)
  }else a+=motionDot(points[id]||points[3],1-smooth(t),7.5,amber);
  picture(a,track[id][0]+'. '+track[id][1])
 }
 function move(i){
  if(i<0||i>4)return;
  const old=idx;idx=i;mark(i);back.disabled=idx===0;next.textContent=i===4?'Start again':'Follow the food';
  feedback((i+1)+' of 5 · '+track[i][0],track[i][1],'The orange dot traces the route. Digested food can enter the blood. Undigested material continues to the large intestine. Pink dots at the small intestine show digested food entering the blood.','Can you name the five parts in order with your eyes closed?');
  const near=Math.abs(i-old)===1;
  animate(near?i===3?2500:1700:0,t=>draw(i,t,near?old:i))
 }
 move(0)
}
const leaf=(x,y,f,size=1,ang=-22,colour='#66bb86')=>g('translate('+x+' '+y+') scale('+f*size+' '+size+') rotate('+ang+')',
 path('M0 0Q25 -52 92 -8Q57 41 0 0Z',colour,'#166d54',2.3)+
 path('M0 0Q42 -6 88 -8M27 -3L39 -18M46 -4L63 -15M27 -3L49 10M50 -5L65 5','none','#166d54',1.75));
const roots=['M201 191Q199 215 201 239L190 271','M201 196Q180 211 152 217L129 236','M201 198Q221 215 247 218L277 245','M200 229L175 245L155 267','M202 220L225 241L241 271','M242 217L253 239L256 252','M173 211L150 208L143 210','M158 217L153 232L149 241','M225 241L248 253','M199 244L206 259L204 272','M177 244L162 247L153 244'];
function sprout(healthy=true){
 const colour=healthy?'#69bf83':'#9ebd71';
 return box(20,192,360,95,16,'#f4dfc1')+
 path('M20 199Q114 187 196 194T380 199','none','#c69159',3)+
 pp(22,i=>oval(36+(67*i)%325,209+33*i%70,3+i%3,1.8,'#ddbd91'))+
 roots.map((d,i)=>path(d,'none','#94582f',Math.max(1.8,5-i*.44))).join('')+
 path('M201 195Q195 133 201 55','none',green,12)+path('M201 195Q195 133 201 55','none','#5bb477',7)+
 leaf(199,149,-1,.98,healthy?-18:10,colour)+leaf(200,112,1,1.03,healthy?-25:9,colour)+leaf(200,80,-1,.78,healthy?-33:3,colour)+leaf(200,61,1,.61,healthy?-43:-6,colour);
}
const sunshine=(x,y,t)=>at(x,y,pp(10,i=>g('rotate('+(i*36+t*32)+')',path('M0 -30V-39','none',amber,3.6)))+dot(0,0,22,'#ffdd7a','#dc8c2b',2));
function plant(){
 let sun=true,water=true;
 choose('Light',['Light on','Darkness'],0,k=>{sun=k===0;play()});
 choose('Water at the roots',['Water available','Dry soil'],0,k=>{water=k===0;play()});
 add(row(),'Watch the plant',play,'run');
 function draw(t){
  let a=sprout(water);
  if(sun)a+=sunshine(66,63,t)+pp(3,i=>motionDot('M95 62L159 48',cap((t*1.1+i/3)%1),4.5,amber));
  else a+=box(18,10,364,180,14,'#22375422')+label(74,38,'No light','mark');
  if(water){
   a+=drop(105,239,.9)+drop(293,256,.9)+drop(86,262,.6);
   a+=pp(6,i=>motionDot(i%2?'M284 250L247 218Q221 215 201 198Q195 140 200 112L270 74':'M121 243L152 217Q180 211 201 196L199 149L121 117',cap((t*1.48+i/6)%1),4.5,blue))
  }
  if(sun&&water&&t>.38)a+=g('',pp(3,i=>motionDot('M262 77L224 98L200 112Q194 155 201 192L200 225',((t-.38)*1.62+i/3)%1,4.7,'#be2c75')),smooth((t-.38)*8));
  a+=label(326,52,'Leaf')+arrow(305,54,280,66)+label(303,142,'Stem')+arrow(277,143,215,143)+label(325,227,'Roots')+arrow(301,228,267,228);
  a+=dot(55,170,5.6,blue)+label(68,175,'Water','small','start')+dot(258,170,5.6,'#be2c75')+label(271,175,'Food','small','start');
  picture(a,(water?'Water moves up the stem. ':'Dry soil. ')+(sun&&water?'Leaves make food.':'The plant cannot keep making food.'))
 }
 function play(){
  feedback(water?(sun?'Water goes up. Food moves out.':'Water is available. Light is missing.'):'The roots run short of water.',water?(sun?'Blue dots show water entering the roots. Pink dots show food moving from a leaf to other parts.':'The roots can still take in water. Without light the leaves cannot make food.'):sun?'There is light, but the plant cannot keep making food without water. Over time it may wilt.':'With no light or water the plant cannot make food. Over time it may wilt.','Roots anchor the plant and take in water. The stem supports the leaves and carries water and food. Green leaves need light, water and carbon dioxide from the air to make food. This model always has air.','Keep water available. Switch only the light. What changed?');
  animate(5100,draw)
 }
 play()
}
function observe(){
 let idx=0;
 const details=[
  ['Leaf','I see a flat blade with branching lines.','The broad leaf surface helps the plant receive light to make food. The branching lines are veins.'],
  ['Stem','I see a long upright part with leaves joined to it.','The stem supports the plant and carries water and food between its parts.'],
  ['Root','I see a thicker root with many thinner branches.','Roots hold the plant in the soil and take in water and mineral salts.']
 ];
 choose('Look closely at the',details.map(x=>x[0]),0,i=>{idx=i;play()});
 const zoom=slider('Magnification',1,3,1,2,x=>x+'×',v=>{turn++;cancelAnimationFrame(animation);draw(1)});
 function draw(t){
  const pts=[[238,89],[200,127],[223,219]],x=pts[idx][0]*.78-56,y=pts[idx][1]*.78+36;
  const u=lerp(x,282,smooth(t)),v=lerp(y,128,smooth(t)),r=lerp(19,86,smooth(t));
  const sc=lerp(.78,.78*(+zoom.value),smooth(t));
  let a=g('translate(-56 36) scale(.78)',sprout())+box(0,5,8,285,0,'#f9fdfd')+
    dashed(x,y,u-20,v)+dot(x,y,19,'#ffffff33',pink,3)+
    '<defs><clipPath id="lens"><circle cx="'+u+'" cy="'+v+'" r="'+r+'"/></clipPath></defs>'+
    path('M'+(u+r*.69)+' '+(v+r*.69)+'l40 44','none',br,26)+path('M'+(u+r*.69)+' '+(v+r*.69)+'l40 44','none','#f0a553',16)+
    dot(u,v,r,'#f5fdfc')+'<g clip-path="url(#lens)">'+g('translate('+u+' '+v+') scale('+sc+') translate('+(-pts[idx][0])+' '+(-pts[idx][1])+')',sprout())+'</g>'+dot(u,v,r,'none',br,6)+dot(u,v,r-4,'none','#8bcdc4',3);
  a+=label(273,26,details[idx][0]+' · '+zoom.value+'×','mark')+label(82,283,'Whole plant','small');
  picture(a,details[idx][1])
 }
 function play(){feedback('Look at the '+details[idx][0].toLowerCase(),details[idx][1],details[idx][2],'Look for this feature on a real plant. Sketch what you see without picking a leaf or pulling the plant up.');animate(870,draw)}
 play()
}
for(const [id,v] of Object.entries(menu)){
 const op=document.createElement('option');op.value=id;op.textContent=v[0]+' · '+v[1];$('jump').append(op)
}
$('jump').addEventListener('change',e=>{if(current!==e.target.value)location.hash=e.target.value});
$('restart').onclick=()=>{open();$('restart').focus({preventScroll:true})};
window.addEventListener('hashchange',()=>{open();window.scrollTo(0,0)});
open();
})();
