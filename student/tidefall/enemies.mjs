// Six lesser species and eight guardian silhouettes. Variants inherit the
// simulation's aspect, scale and gait. These are all in-engine 3D meshes.
import {Forge,TAU,METAL,LIT,FIRE,mix,bright} from './forge.mjs';
import {KINDS, GUARDIANS, ASPECTS} from './engine.mjs';
const dark=0x182130,ink=0x0a0f18,brass=0xb88649,gold=0xffca67,ivory=0xffecc1;
const skin=[
  [0xc3443c,0xffce61],[0x3b4867,0x89ffe8],[0x5c6e87,0xff8a48],
  [0x643648,0xff5244],[0x35877d,0x84ffc9],[0x674578,0xf99aff],
  [0xe45c43,0x60fffb],[0xc48040,0xffb74f],[0x9ceaff,0xc4fcff],
  [0x038d76,0x80ffb3],[0xe5402d,0xffca47],[0x474ea1,0x61daff],
  [0x533881,0xea81ff],[0x753544,0xff5b1d]
];
const aspectColor=[0,0x90ffbe,0xffcd44,0xff611f,0x69e4ff,0xfc4b99];
const signs=[-1,1],flat=[0,0,0];

function crab(b,boss,c,t) {
  b.joint('body','base',[0,.57,0]);
  b.ball([0,.62,-.062],[.563,.351,.574],dark,flat,.29);
  b.shell([[.48,.513,.46],[.62,.666,.595],[.794,.602,.536],[.976,.352,.354],[1.056,.108,.149]],
    [brass,c,bright(c,.79),c],.34,12);
  for(let j=0;j<3;j++)b.rod([0,.99-j*.122,.273+j*.099],[0,1.033-j*.122,.304+j*.099],.095,.064,t,LIT,6);
  for(const S of signs) {
    b.use('body');
    for(let j=0;j<4;j++) {
      const z=.31-.207*j, x=S*(.466+.1*Math.sin(j));
      b.rod([x,.71,z],[x+S*.23,.903,z-.11],.091,0,boss?gold:c,METAL);
      b.joint('leg'+S+j,'body',[x,.524,z]);
      const knee=[x+S*.306,.536,z+.21-j*.143];
      b.rod([x,.507,z],knee,.086,.067,dark,.49);
      b.ball(knee,[.083,.086,.082],brass,flat,METAL,7);
      b.rod(knee,[x+S*.406,.026,z+.342-j*.229],.091,.013,c,.52);
    }
    b.use('body');
    b.rod([S*.218,.725,.336],[S*.27,.891,.522],.087,.055,dark);
    b.ball([S*.268,.887,.518],[.112,.105,.108],ink,flat,.18,8);
    b.ball([S*.273,.892,.587],[.071,.078,.058],t,flat,FIRE,8);
    b.joint('pincer'+S,'body',[S*.439,.626,.31]);
    b.rod([S*.439,.617,.309],[S*.72,.634,.791],.106,.135,brass,METAL);
    b.ball([S*.658,.668,.863],[.251,.26,.292],c,[.41,S*.31,0],.49,10);
    b.curve([[S*.697,.753,.986],[S*.645,.889,1.167],[S*.403,.795,1.312]],.156,.006,[c,c,ivory],.37);
    b.joint('lower'+S,'pincer'+S,[S*.617,.593,.964]);
    b.curve([[S*.617,.593,.964],[S*.481,.464,1.142],[S*.337,.593,1.269]],.097,.009,[c,ivory],.38);
  }
  if(boss){
    b.use('body');
    for(let j=0;j<11;j++){
      const a=TAU*j/11,x=Math.cos(a)*.384,z=Math.sin(a)*.315;
      const end=[x*1.2,1.42+.247*Math.cos(3*a),z*1.67];
      b.curve([[x,.808,z],[x*1.41,1.17,z],[x*1.04,1.267,z*1.61],end],.079,.027,[c,brass,t],.41,7);
      b.ball(end,[.047,.05,.051],t,flat,LIT,6);
    }
    b.band([0,1.221,0],.417,.04,gold);
    b.stone([0,1.332,0],[.197,.274,.175],t,flat,FIRE);
  }
}

function hound(b,boss,c,t) {
  const hide=bright(c,.42);
  b.joint('body','base',[0,.819,0]);
  b.ball([0,.765,0],[.342,.349,.662],hide,[.19,0,0],.16);
  b.ball([0,.967,.323],[.406,.401,.438],c,flat,.25);
  for(let k=0;k<5;k++) {
    const z=.435-k*.251;
    b.leaf([0,.93,z],[0,1.61-k*.124,z-.384],.14,k%2?hide:c,METAL,[1,0,0]);
  }
  for(const S of signs){
    for(let j=0;j<2;j++){
      const z=j?.389:-.482, x=S*.217;
      b.joint('haunch'+S+j,'body',[x,.772,z]);
      b.ball([x,.614,z],[.171,.281,.174],hide,[j?.23:-.27,0,0],.22,8);
      b.joint('leg'+S+j,'haunch'+S+j,[x,.423,z]);
      b.rod([x,.504,z],[x,.136,z+.078],.114,.075,c,.38);
      b.ball([x,.117,z+.114],[.115,.092,.164],dark,flat,.3,8);
      for(let k=-1;k<=1;k++)b.rod([x+.066*k,.094,z+.202],[x+.084*k,.06,z+.34],.035,.003,ivory);
    }
    b.use('body');
    for(let k=0;k<4;k++){
      const x=S*(.193+k*.041);
      b.leaf([x,.953,.462],[S*(.559-k*.027),1.38-k*.181,-.183],.159,k%2?c:brass,.34,[S,.18,0]);
    }
  }
  b.joint('tail','body',[0,.729,-.461]);
  b.curve([[0,.781,-.457],[0,.736,-.83],[0,1.012,-1.237],[0,1.313,-1.32]],.113,.01,[hide,c,t],.24);
  b.joint('skull','body',[0,1.062,.52]);
  b.ball([0,1.094,.681],[.302,.305,.335],hide,[-.211,0,0],.22,12);
  b.ball([0,1.001,.982],[.196,.146,.27],c);
  b.stone([0,1.04,1.194],[.134,.094,.1],dark);
  for(const S of signs){
    b.leaf([S*.074,1.135,.625],[S*.395,1.743,.406],.155,c,.35);
    b.leaf([S*.106,1.165,.634],[S*.382,1.663,.433],.099,hide);
    b.ball([S*.174,1.132,.92],[.082,.041,.053],t,[.122,S*.413,S*.358],FIRE,8);
    b.curve([[S*.163,.884,1.072],[S*.265,.945,1.266],[S*.317,1.202,1.198]],.059,.002,ivory,.32);
    for(let j=0;j<4;j++)b.rod([S*.154,.928,.967+j*.056],[S*.149,.831,.989+j*.056],.023,.001,ivory);
    if(boss){
      b.curve([[S*.19,1.231,.584],[S*.473,1.522,.445],[S*.559,1.716,.205],[S*.42,1.879,.01]],.097,.006,[brass,c,t],.31);
      for(let j=0;j<4;j++)b.stone([S*(.153+j*.103),1.412-j*.064,.41-j*.232],[.159,.382,.135],j%2?c:t,[-.71,0,-S*.353],.23);
    }
  }
  b.joint('jaw','skull',[0,.865,.781]);
  b.ball([0,.829,.935],[.165,.081,.258],c);
}
function wraith(b,boss,c,t) {
  b.joint('body','base',[0,1.14,0]);
  b.shell([[.534,.169,.187],[.858,.31,.242],[1.326,.418,.32],[1.523,.223,.222]], [dark,c,brass],.3);
  b.band([0,1.053,.218],.21,.027,brass,[0,0,0]);
  b.stone([0,1.064,.291],[.139,.182,.134],t,flat,FIRE);
  for(let j=0;j<8;j++){
    const a=j*TAU/8,x=.234*Math.cos(a),z=.21*Math.sin(a);
    b.joint('veil'+j,'body',[x,.826,z]);
    b.curve([[x,.868,z],[x*1.21,.601,z*1.281],[x,.419,z-.094],[x*1.78,.151+.121*Math.cos(j),z-.216]],.081,.001,[c,dark,t],.3,6,5);
  }
  b.joint('skull','body',[0,1.454,0]);
  b.ball([0,1.692,0],[.334,.412,.321],c);
  b.ball([0,1.621,.111],[.277,.322,.254],ink);
  for(const S of signs) {
    b.use('skull');
    b.leaf([S*.033,1.652,.371],[S*.201,1.72,.316],.037,t,FIRE);
    b.curve([[S*.263,1.505,.144],[S*.241,1.826,.112],[0,1.985,.217]],.034,.029,brass,METAL);
    b.joint('arm'+S,'body',[S*.422,1.361,0]);
    b.stone([S*.465,1.362,.087],[.223,.24,.294],dark,flat,METAL);
    b.rod([S*.469,1.366,.121],[S*.636,1.096,.366],.114,.119,c,.46);
    b.ball([S*.64,1.058,.419],[.133,.143,.154],t,flat,LIT);
    for(let j=0;j<3;j++) b.curve([[S*.63,1.122,.441],[S*(.506+j*.154),1.053,.516],[S*.623,.986,.627]],.047,.002,brass,METAL,5);
  }
  b.use('body');
  b.band([0,1.758,-.152],.523,.025,gold,[0,0,0]);
  if(boss) {
    for(let j=0;j<12;j++) {
      const a=j*TAU/12;
      b.stone([Math.cos(a)*.634,1.711+Math.sin(a)*.634,-.183],[.088,j%3?.176:.326,.154],j%3?c:t,[0,0,a+Math.PI*.5],j%3?METAL:LIT);
    }
  }
}


function soldier(b,k,c,t) {
  const archer=k===5, priest=k===4, queen=k===10, tank=k===13, admiral=k===7, ronin=k===9;
  const heavy=tank||k===2||k===12;
  const size=heavy?1.24:archer?.88:1;
  const armour=bright(c,.46);
  b.joint('body','base',[0,.925,0]);
  b.shell([[.714,.326,.247],[.937,.269,.183],[1.17,.278,.187],[1.465,.397*size,.271],[1.596,.313,.229]],
    [armour,brass,dark,c],.53,10);
  for(let j=0;j<4;j++){
    const y=.99+j*.105;
    b.shell([[y,.286+j*.029,.206+j*.02],[y+.027,.287+j*.029,.216+j*.02],[y+.095,.296+j*.027,.211+j*.018]],[brass,armour],METAL,8);
  }
  b.stone([0,1.379,.261],[.127,.182,.084],t,[.137,0,0],LIT);
  if(priest||queen)b.shell([[.1,.512,.414],[.193,.521,.406],[.927,.286,.237],[1.033,.249,.203]],[brass,c,dark],.22,12);
  if(queen||admiral||k===12) {
    b.face([[-.324,1.533,-.21],[.324,1.533,-.21],[.609,.289,-.466],[0,.111,-.532],[-.609,.289,-.466]],armour);
  }
  for(const S of signs){
    b.joint('leg'+S,'body',[S*.164,.889,0]);
    b.rod([S*.164,.936,0],[S*.213,.392,.039],.129,.145,dark);
    b.rod([S*.212,.51,.036],[S*.236,.111,.046],.162,.104,c,.44);
    b.stone([S*.211,.501,.178],[.133,.157,.056],brass,flat,METAL);
    b.box([S*.227,.104,.118],[.254,.193,.389],dark,flat,.46);
    const x=S*.399*size;
    b.joint('arm'+S,'body',[x,1.497,0]);
    b.rod([x,1.503,.004],[S*.568*size,1.031,.128],.124,.107,dark);
    const r=heavy?.269:.184;
    b.stone([x,1.508,.032],[r,r*.896,r],armour,flat,METAL,1);
    b.band([x,1.485,.029],r,.023,brass);
    for(let j=0;j<(heavy?4:2);j++){
      const a=j*TAU/4;
      b.rod([x+.123*Math.cos(a),1.58,.123*Math.sin(a)],[x*1.37+.148*Math.cos(a),1.901-.053*j,.18*Math.sin(a)],.077,.002,j%2?c:gold,.38,6);
    }
    b.joint('hand'+S,'arm'+S,[S*.549*size,1.141,.087]);
    b.rod([S*.55*size,1.221,.094],[S*.561*size,.946,.293],.158,.119,armour,METAL);
    b.ball([S*.567*size,.931,.307],[.136,.145,.141],brass,flat,.4,8);
    b.group([S*.567*size,.931,.307],[.351,0,-S*.371],1,()=>{
      if(tank){
        b.box([0,.016,.043],[.481,.469,.469],dark,[.36,0,.214],METAL);
        b.stone([0,.076,.311],[.177,.182,.098],t,flat,FIRE);
        for(let j=-1;j<=1;j++)b.rod([j*.148,.196,.116],[j*.177,.413,.202],.067,.003,gold,METAL);
      } else if(admiral&&S>0){
        b.rod([0,0,-.16],[0,0,.816],.195,.145,armour,METAL,12);
        for(let j=0;j<3;j++)b.band([0,0,.338+j*.224],.186-j*.015,.034,gold,flat);
        b.rod([0,0,.804],[0,0,.831],.136,.136,ink,0,12);
        b.rod([0,0,.834],[0,0,.85],.081,.089,t,FIRE);
      } else if(archer&&S>0) {
        b.curve([[0,-.762,.048],[0,0,.286],[0,.837,.048]],.047,.025,[gold,c,gold],METAL);
        b.rod([0,-.762,.048],[0,.837,.048],.011,.011,t,LIT,4);
        b.rod([0,0,-.45],[0,0,.625],.021,.016,brass);
        b.rod([0,0,.586],[0,0,.784],.081,.003,t,LIT);
      } else if(queen) {
        for(let j=0;j<6;j++)b.leaf([0,.023,.013],[.185*Math.cos(j),.47+.223*Math.sin(j*2),.196*Math.sin(j)],.127,j%2?c:t,j%2?LIT:FIRE);
      } else if((priest||k===12)&&S>0){
        b.rod([0,-1,0],[0,1.269,0],.036,.041,brass,METAL);
        for(let j=-1;j<=1;j++)b.curve([[0,.846,0],[j*.214,1.072,0],[j*.173,1.439-.07*Math.abs(j),.067]],.051,.005,[brass,t],METAL);
        b.stone([0,1.118,0],[.111,.162,.064],t,flat,FIRE);
      } else if((heavy&&S<0)||k===2&&S<0) {
        b.stone([0,.105,.176],[.373,.599,.126],c,[0,0,S*.147],METAL,1);
        b.stone([0,.101,.237],[.291,.459,.14],dark,flat,.54);
        b.leaf([0,-.233,.375],[0,.552,.375],.151,gold,METAL);
        b.stone([0,.137,.428],[.053,.109,.048],t,flat,LIT);
      } else if(!archer&&!priest) {
        b.rod([0,-.248,0],[0,.334,0],.048,.043,brass,METAL);
        b.box([0,.197,0],[.356,.048,.098],gold,flat,METAL);
        if(ronin||admiral){
          b.curve([[0,.208,0],[.076,.687,0],[.009,1.054,0],[-.18,1.422,0]],.077,.009,[ivory,ivory,t],METAL,11,4);
        }else{
          b.rod([0,.207,0],[0,.926,0],.047,.034,brass,METAL);
          b.leaf([0,.419,0],[.438,.996,.018],.229,c,METAL);
          b.rod([0,.896,0],[0,1.179,0],.064,.002,t,LIT);
        }
      }
    });
    if(queen){
      b.joint('wing'+S,'body',[S*.287,1.517,-.171]);
      for(let j=0;j<9;j++) {
        b.leaf([S*.27,1.406,-.241],[S*(.686+.633*Math.sin(.36*j)),.429+.227*j,-.584],.184,j%2?c:0xff7f25,-.58);
        b.leaf([S*.27,1.406,-.23],[S*(.564+.429*Math.sin(.36*j)),.721+.168*j,-.401],.136,t,LIT);
      }
    }
  }
  b.joint('skull','body',[0,1.594,0]);
  b.ball([0,1.783,0],[.264,.304,.246],ink,flat,.33,10);
  b.shell([[1.779,.296,.257],[1.831,.287,.263],[1.995,.254,.224],[2.097,.132,.134]],[brass,armour,c],METAL);
  for(const S of signs){
    b.leaf([S*.022,1.754,.257],[S*.234,1.789,.171],.034,t,FIRE);
    b.face([[S*.019,1.48,.203],[S*.182,1.553,.224],[S*.25,1.756,.175],[S*.022,1.664,.294]],armour,METAL);
    if(ronin||heavy||priest) {
      b.curve([[S*.183,1.921,.016],[S*.34,2.016,.018],[S*.466,2.204,-.124],[S*.394,2.383,-.143]],.104,.002,[brass,gold,ivory],METAL);
      if(ronin)b.curve([[0,1.94,.282],[S*.299,2.068,.207],[S*.546,2.451,.137]],.063,.004,gold,METAL);
    }
  }
  b.leaf([0,1.576,.295],[0,2.019,.241],.065,brass,METAL);
  if(admiral){
    b.ball([0,2.018,-.024],[.553,.059,.411],dark);
    b.face([[-.518,2.221,.046],[0,1.989,.351],[.518,2.221,.046],[0,2.337,.089]],armour,METAL);
    b.stone([0,2.18,.226],[.091,.114,.06],gold,flat,METAL);
    b.curve([[-.21,2.083,0],[-.377,2.437,-.06],[-.264,2.62,-.11]],.091,.006,[c,t]);
  }
  if(tank||queen||k===12||priest) {
    b.band([0,1.954,0],.271,.039,gold);
    for(let j=0;j<9;j++){
      const a=j*TAU/9,x=Math.sin(a)*.244,z=Math.cos(a)*.236;
      b.leaf([x,1.925,z],[x*1.42,j%3?2.206:2.491,z*1.4],.08,j%3?brass:t,j%3?METAL:LIT,[Math.sin(a),0,Math.cos(a)]);
    }
  }
}

export function monster(f) {
  const b=new Forge(), k=f.kind, boss=k>=6;
  const [hue,light]=skin[k], glint=aspectColor[f.aspect]||light;
  const c=mix(hue,glint,(f.aspect?.18:.02)+f.variation*.088);
  if(k===0||k===6)crab(b,boss,c,glint);
  else if(k===3||k===8)hound(b,boss,c,glint);
  else if(k===1||k===11)wraith(b,boss,c,glint);
  else soldier(b,k,c,glint);
  if(f.aspect){
    b.use('body');
    const y=k===0||k===6?.65:k===3||k===8?.862:1.23;
    for(const S of signs)b.stone([S*.313,y+.096,.221],[.074,.146,.106],glint,[.362,0,-S*.623],LIT);
  }
  const mesh=b.build();
  mesh.name=(ASPECTS[f.aspect]?ASPECTS[f.aspect]+' ':'')+(boss?GUARDIANS[k-6]:KINDS[k]);
  mesh.userData.scale=(boss?(k===6?1.65:k===8?1.48:k===13?1.54:1.33):k===0?.92:k===3?.9:.827)*(.942+.121*f.variation);
  mesh.scale.setScalar(mesh.userData.scale);
  return mesh;
}
export function poseMonster(root,f,time,walk,hit) {
  const b=root.bones,phase=f.stride*3.4+f.variation*6.28, w=walk*Math.sin(phase);
  const breath=Math.sin(time*3.46+f.variation*6.28);
  const wind=f.attacking?Math.sin((1-f.attacking.t/f.attacking.duration)*Math.PI/2):0;
  const attack=Math.sin(f.attack/12*Math.PI);
  b.body.position.y=b.body.home.y+breath*(b.veil0?.088:.023)+Math.abs(w)*.066;
  b.body.rotation.x=(b.tail?.043:.114)*walk-.249*wind+.338*attack-hit*.263;
  b.body.rotation.z=.032*breath+(f.stagger?.061*Math.sin(time*31):0);
  if(b.skull) b.skull.rotation.y=.18*breath+.14*w;
  if(b.jaw) b.jaw.rotation.x=.054+.096*breath+wind*.436+attack*.283;
  if(b.tail)b.tail.rotation.y=.674*Math.sin(time*4.1);
  for(const S of signs) {
    if(b['arm'+S]){
      const arm=b['arm'+S];
      arm.rotation.x=-.132-S*w*.63-wind*1.761+attack*.542;
      arm.rotation.z=S*(.158+.081*breath+wind*.521);
      arm.rotation.y=attack*S*1.284;
      if(b['hand'+S]) b['hand'+S].rotation.x=attack*1.376-.33*wind;
      if(b['leg'+S])b['leg'+S].rotation.x=w*S*.83;
    }
    if(b['wing'+S]) b['wing'+S].rotation.y=(.27+Math.sin(time*4.33)*.327)*S;
    if(b['pincer'+S]){
      b['pincer'+S].rotation.x=-.128-.15*breath-.92*wind+.61*attack;
      b['pincer'+S].rotation.y=S*.288*wind;
      b['lower'+S].rotation.x=.243*breath+.446*wind-.612*attack;
    }
    for(let k=0;k<4;k++){
      if(b['haunch'+S+k])b['haunch'+S+k].rotation.x=S*(k?1:-1)*w*.8;
      if(b['leg'+S+k])b['leg'+S+k].rotation.x=S*walk*.59*Math.cos(phase+k*1.81);
    }
  }
  if(b.veil0)for(let j=0;j<8;j++)b['veil'+j].rotation.x=.224*Math.sin(time*4+j*.864);
}
