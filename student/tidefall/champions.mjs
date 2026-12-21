// Original Tidefall crew. Limb pivots, layered armour, cloth, weapon,
// and fruit-specific anatomy are baked into a single skinned mesh.
import {Forge,TAU,METAL,LIT,FIRE,mix,bright} from './forge.mjs';
import {FRUITS} from './engine.mjs';
const gold=0xe9b75f, pale=0xffeba5, bronze=0x8a5737, leather=0x543426,
  ink=0x101822, steel=0x536578, silver=0xc7d8dc, iron=0x26374b;
const crew=[
  [0x087e83,0x102135,0xc87f50,0x211b1a],
  [0xb8314a,0x3e1b32,0x965036,0x461e25],
  [0x6644a0,0x171737,0xe4aa7a,0xd0d2e4],
  [0xd18224,0x402634,0x723e31,0x201c24]
];
const signs=[-1,1];
function boots(b,S,side,boot,cloak) {
  const x=S*.182;
  b.joint('thigh'+side,'pelvis',[x,1.02,0]);
  b.rod([x,1,0],[x,.55,.045],.151,.111,ink);
  b.ball([x,.8,.015],[.155,.245,.155],boot);
  b.rod([x,.675,.048],[x,.71,.044],.147,.15,bronze,METAL);
  b.joint('leg'+side,'thigh'+side,[x,.57,.06]);
  b.ball([x,.57,.091],[.151,.15,.13],iron,nullRotation,METAL);
  b.leaf([x,.42,.18],[x,.74,.2],.127,steel,METAL);
  b.leaf([x,.51,.21],[x,.69,.224],.066,gold,METAL);
  b.shell([[.09,.125,.145,x,.002],[.28,.119,.14,x],[.487,.155,.15,x,.025],[.52,.16,.155,x,.03]],[leather,boot,gold],.24,8);
  b.box([x,.36,.15],[.035,.24,.027],gold,[.16,0,0],METAL);
  b.band([x,.238,0],.132,.019,bronze);
  b.joint('foot'+side,'leg'+side,[x,.14,.02]);
  b.shell([[.022,.141,.225,x,.08],[.085,.151,.23,x,.08],[.16,.137,.199,x,.06],[.216,.12,.126,x,0]],[ink,leather,boot],.24,10);
  b.ball([x,.109,.213],[.128,.072,.105],steel,nullRotation,METAL);
  b.band([x,.196,.02],.14,.018,cloak);
}
const nullRotation=[0,0,0];
function armour(b,S,side,cloth,base,c,trim,w) {
  const x=S*.377;
  b.joint('arm'+side,'chest',[x,1.645,0]);
  b.rod([x,1.635,.012],[S*.5,1.326,0],.131,.105,cloth);
  b.ball([x,1.622,0],[.22,.169,.214],base,nullRotation,.46);
  for(let j=0;j<3;j++){
    const y=1.49+j*.094, r=.19-j*.009, xx=x+S*(.07-j*.035);
    b.shell([[y,r,.214,xx],[y+.031,r+.008,.22,xx],[y+.11,r*.89,.187,xx-S*.035]],[j===1?trim:gold,j===2?base:iron],METAL,9);
  }
  b.ball([x,1.769,0],[.195,.08,.18],steel,nullRotation,METAL);
  b.stone([x+S*.038,1.654,.204],[.082,.101,.054],gold,[0,0,Math.PI/4],METAL);
  b.stone([x+S*.038,1.654,.239],[.059,.074,.032],c,nullRotation,LIT);
  b.joint('fore'+side,'arm'+side,[S*.5,1.325,.014]);
  b.ball([S*.5,1.32,.01],[.111,.116,.11],leather);
  b.rod([S*.5,1.329,.02],[S*.532,1.034,.198],.134,.097,iron,METAL);
  for(let j=0;j<3;j++){
    const y=1.26-j*.086,z=.059+j*.05;
    b.rod([S*.516,y,z],[S*.516,y-.038,z+.022],.136-j*.008,.135-j*.008,j===1?bronze:gold,METAL);
  }
  b.leaf([S*.6,1.061,.23],[S*.655,1.426,.025],.08,base,METAL,[S,0,0]);
  b.joint('hand'+side,'fore'+side,[S*.53,1.035,.207]);
  b.ball([S*.526,1.01,.215],[.107,.125,.136],leather,[-.4,0,0]);
  for(let j=0;j<4;j++) b.ball([S*.506,1.068-j*.034,.305],[.075,.022,.055],j===1?gold:iron,nullRotation,.33,6);
  if(w==='fists') {
    b.ball([S*.542,1.022,.24],[.225,.214,.225],c,[0,0,.1],.25);
    b.rod([S*.54,1.2,.075],[S*.54,1.155,.121],.158,.2,gold,METAL);
    for(let j=0;j<4;j++)b.band([S*.54,1.201-j*.055,.1+j*.041],.18+j*.009,.015,trim,[.81,0,0]);
  }
}
function weapon(b,S,w,c,t) {
  const h=[.527*S,.999,.237];
  b.group(h,[.69,-.13*S,-.45*S],1,()=>{
    const long=w==='staff'||w==='spear', r=long?.033:.045;
    b.rod([0,long?-.97:-.25,0],[0,long?1.14:.35,0],r,r,leather,.2);
    for(let k=-2;k<=2;k++) b.band([0,k*.064,0],r*1.05,.011,k%2?bronze:gold);
    b.stone([0,long?-.98:-.29,0],[r*1.65,.087,r*1.65],gold,nullRotation,METAL);
    if(long) {
      b.rod([0,.24,0],[0,1.13,0],.037,.043,steel,METAL);
      for(let k=0;k<4;k++) b.rod([0,.93+k*.06,0],[0,.973+k*.06,0],.056,.045,k%2?c:gold,k%2?LIT:METAL);
      if(w==='spear'){
        b.leaf([0,1.1,0],[0,1.94,0],.109,silver,METAL);
        b.leaf([0,1.14,.039],[0,1.88,.035],.048,c,LIT);
        for(const a of signs)b.leaf([0,1.12,0],[a*.184,1.58,-.04],.051,gold,METAL);
      } else {
        b.band([0,1.34,0],.213,.023,gold,[0,0,0]);
        for(const a of signs)b.curve([[0,1.06,0],[a*.161,1.22,0],[a*.22,1.45,0],[a*.14,1.65,0]],.047,.004,[bronze,gold,pale],METAL);
        b.stone([0,1.36,0],[.128,.184,.103],c,nullRotation,LIT);
        b.stone([0,1.36,.056],[.069,.11,.08],t,nullRotation,FIRE);
      }
    } else if(w==='hammer') {
      b.rod([0,0,0],[0,.94,0],.056,.057,steel,METAL);
      b.box([0,.825,0],[.63,.33,.296],iron,nullRotation,METAL);
      for(const a of signs){
        b.box([a*.3,.825,0],[.095,.39,.351],gold,nullRotation,METAL);
        b.box([a*.21,.825,0],[.031,.356,.306],c,nullRotation,LIT);
      }
      b.stone([0,.825,.16],[.137,.168,.061],t,nullRotation,LIT);
    } else {
      const end=w==='twin'?1.05:1.46;
      for(const a of signs) b.curve([[0,.203,0],[a*.16,.197,0],[a*.248,.279,0]],.048,.014,gold,METAL);
      b.stone([0,.228,.056],[.069,.072,.049],t,nullRotation,LIT);
      b.face([[-.068,.22,0],[.081,.22,0],[.108,end*.76,0],[-.12,end,0],[-.012,end*.73,0]],silver,METAL);
      b.face([[-.06,.22,.007],[.01,.22,.047],[.027,end*.738,.05],[-.113,end,.008]],bright(c,.72),LIT);
      b.curve([[.07,.25,0],[.089,end*.65,0],[.063,end*.803,0],[-.12,end,0]],.022,.003,[c,t,t],FIRE,9,5);
      b.curve([[0,.26,.045],[.031,end*.68,.046],[-.122,end,0]],.016,.002,c,FIRE);
    }
  });
}
function head(b,who,cloth,base,c) {
  const [, ,skin,hair]=crew[who];
  b.joint('head','chest',[0,1.83,0]);
  b.ball([0,2.014,.008],[.221,.272,.218],skin,[0,0,0],0,14);
  b.ball([0,2.099,-.059],[.259,.255,.253],hair,nullRotation,0,14);
  for(const S of signs){
    b.ball([S*.211,1.997,0],[.044,.083,.04],skin);
    b.band([S*.228,1.932,.014],.033,.009,gold,[0,0,0]);
    b.ball([S*.082,2.016,.211],[.055,.023,.018],ink,[0,S*.16,S*.17]);
    b.ball([S*.081,2.018,.228],[.034,.012,.009],c,[0,S*.16,S*.17],LIT);
    b.leaf([S*.016,2.047,.227],[S*.174,2.09,.165],.019,hair);
    b.curve([[S*.176,2.211,.009],[S*.232,2.104,.03],[S*.229,1.946,-.021]],.072,.024,hair);
  }
  // Layered high scarf and gilt breath guard.
  b.shell([[1.755,.149,.144],[1.83,.265,.234,0,.016],[1.93,.222,.263,0,.024],[1.979,.203,.245,0,.023]],[base,cloth,bright(cloth,1.32)],.1,14);
  b.leaf([0,1.787,.232],[0,2.008,.253],.123,base,METAL);
  for(const S of signs)b.rod([0,1.838,.282],[S*.18,1.958,.162],.012,.009,gold,METAL);
  if(who===0) {
    for(let j=-3;j<=3;j++) {
      const x=j*.063;
      b.curve([[x,2.139,.123],[x+.061,2.304,.044],[x-.044,2.364-j*j*.009,-.158],[x-.103,2.28,-.32]],.094,.005,[hair,hair,bright(hair,1.55)],.1,6,6);
    }
  } else if(who===1) {
    b.ball([0,2.325,-.154],[.174,.16,.16],hair);
    b.band([0,2.356,-.129],.171,.014,gold);
    for(const S of signs)for(let j=0;j<6;j++)
      b.ball([S*(.217+j*.017),2.106-j*.105,-.123-j*.026],[.088,.113,.085],j===4?gold:hair);
  } else if(who===2) {
    b.shell([[1.945,.264,.244,0,-.099],[2.14,.303,.318,0,-.039],[2.332,.221,.255,0,-.067],[2.421,.068,.063,0,-.23]],[base,cloth,base],.15,12);
    b.curve([[-.229,1.927,.155],[-.243,2.103,.205],[0,2.214,.31],[.243,2.103,.205],[.229,1.927,.155]],.019,.018,gold,METAL,18);
  } else {
    for(let j=0;j<14;j++) {
      const a=j*TAU/14;
      b.ball([.209*Math.sin(a),2.211+.05*Math.cos(a*3),.197*Math.cos(a)],[.106,.118,.117],hair);
    }
    b.band([0,2.144,0],.25,.052,cloth);
  }
  b.curve([[-.233,2.101,.08],[0,2.139,.245],[.233,2.101,.08]],.026,.019,gold,METAL);
  b.stone([0,2.14,.253],[.048,.07,.037],c,nullRotation,LIT);
}
function cape(b,cloth,base,trim) {
  for(let i=0;i<4;i++) {
    const y=1.73-i*.35, z=-.21-i*.15, w=.31+i*.046;
    b.joint('cape'+i,i?'cape'+(i-1):'chest',[0,y,z]);
    for(let j=-4;j<4;j++){
      const pt=(k,step)=>[(w+.046*step)*k/4,y-step*.36-(i===3&&step?.09*Math.cos(k*4):0),
        z-step*.16-.052*Math.sin(k*1.9)+.08*k*k/16];
      b.face([pt(j,0),pt(j+1,0),pt(j+1,1),pt(j,1)],j===3||j===-4?base:cloth);
      if(j===3||j===-4)b.rod(pt(j===3?4:-4,0),pt(j===3?4:-4,1),.012,.011,trim,METAL,4);
      if(i===3)b.rod(pt(j,1),pt(j+1,1),.009,.009,gold,METAL,4);
    }
    if(i===1){
      b.band([0,y-.17,z-.146],.137,.011,gold,[0,0,0]);
      for(let k=0;k<8;k++){
        const a=TAU*k/8;
        b.leaf([0,y-.155,z-.152],[.182*Math.cos(a),y-.155+.182*Math.sin(a),z-.152],.032,k%2?bronze:gold,METAL);
      }
    }
  }
}

function wing(b,S,side,c,t,bat=false,big=false) {
  const at=big?[S*.37,1.29,-.04]:[S*.285,1.69,-.206];
  b.joint('wing'+side,big?'body':'chest',at);
  const size=big?1.96:1;
  const pt=(x,y,z)=>[at[0]+S*x*size,at[1]+y*size,at[2]+z*size];
  const rib=[pt(0,0,0),pt(.43,.54,-.12),pt(.83,.72,-.31),pt(1.41,.48,-.53)];
  b.curve(rib,.074,.01,[bright(c,.4),c,t],.32);
  if(bat) {
    let last=rib[3];
    for(let j=0;j<5;j++){
      const end=pt(1.31-j*.257,.165-.79*Math.sin((j+1)*.53),-.68-j*.093);
      const mid=last.map((v,i)=>(v+end[i])*.5+(i===1?.13*size:0));
      const col=mix(c,0x1c1233,.31+j*.055);
      b.face([rib[1],last,mid],col,.15);
      b.face([rib[1],mid,end],col,.15);
      if(!j)b.face([rib[1],rib[2],last],bright(c,.58));
      b.curve([rib[1],end.map((v,i)=>(v+rib[1][i])/2+(i===1?.1:0)),end],.042*size,.007,[bright(c,.3),t],.26);
      last=end;
    }
    b.face([rib[0],rib[1],last],bright(c,.63));
    b.rod(rib[1],pt(.39,.749,-.09),.057,.001,t,METAL);
  } else {
    for(let j=0;j<10;j++){
      const a=pt(.08+.062*j,.061*j,-.089-.022*j);
      const end=pt(.5+j*.135,-.82+Math.pow(j/9,1.47)*1.42,-.81+.03*j);
      b.leaf(a,end,.128,mix(c,t,.085*j),j%3?0:-.45,[0,.32,1],.079);
      b.leaf(a,end.map((v,i)=>v*.7+a[i]*.3),.091,j%2?gold:bright(c,.55),.16);
    }
  }
}

function features(b,i,c,t) {
  const deep=bright(c,.27);
  // Silhouette changes per fruit are visible even with colour filters on.
  for(const S of signs) {
    const side=S>0?'R':'L';
    const spike=(start,end,r=.064,col=c)=>b.rod(start,end,r,.001,col,.44,6);
    b.use('head');
    if([2,4,6,10,11,13,15,17,19,21,22,23,25].includes(i)){
      const curl=[2,6,22,25].includes(i);
      const length= i===22||i===25?.66:.39;
      b.curve([[.162*S,2.118,.004],[.274*S,2.278,-.06],[S*(curl?.442:.254),2.335+length*.27,-.135],
        [S*(curl?.32:.245),2.228+length,-.249]],.087,.003,[deep,c,t],.37);
    }
    b.use('chest');
    switch(i){
      case 0: // Forked lightning, raised over the shoulders.
        for(let j=0;j<2;j++){
          const p=[.43*S,1.72,-.04-j*.13];
          b.face([p,[.587*S,2.066-j*.13,-.082],[.65*S,1.967-j*.13,-.074],[.872*S,2.102-j*.13,-.126],
            [.571*S,1.792-j*.12,-.1]],j?t:c,j?-.46:LIT);
        }
        break;
      case 1:
        for(let j=0;j<4;j++) {
          const r=.041+j*.019;
          b.ball([S*(.417+.048*j),1.77+.11*(j%2),-.088*j],[r,r,r],j%2?c:t,nullRotation,.56);
        }
        b.use('head');b.band([.103*S,2.017,.222],.073,.014,gold,[0,0,0]);
        break;
      case 2: case 6:
        for(let j=0;j<4;j++) {
          const x=S*(.4+j*.06);
          b.curve([[S*.38,1.705,-.04],[x,1.824,-.13],[x+S*.163,1.894+.14*j,-.23],[x+S*.111,1.98+.14*j,-.31]],.044,.008,[deep,c,t]);
          if(i===2)b.leaf([x,1.815,-.14],[x+S*.28,1.874+.14*j,-.14],.08,c);
          else b.ball([x+S*.111,1.98+.14*j,-.31],[.04,.04,.04],t,nullRotation,LIT);
        }break;
      case 3: case 21:
        for(let j=0;j<6;j++){
          const a=TAU*j/6;
          b.leaf([S*.391,1.693,.021],[S*(.586+.21*Math.sin(a)),1.9+Math.cos(a)*.169,-.2*Math.sin(a)],.082,j%2?c:t,j%2?LIT:.22);
        }
        if(i===21)b.rod([S*.3,1.84,-.18],[S*.44,2.51,-.25],.03,.012,gold,METAL);
        break;
      case 4: case 10: case 16:
        for(let j=0;j<5;j++){
          const pt=[S*(.422+j*.061),1.891+.032*j,-j*.07];
          b.stone(pt,[.089,.208,.087],j%2?t:c,[.14,0,-S*(.18+j*.218)],j%2?.48:-.46);
        }
        if(i===16)wing(b,S,side,c,t);
        break;
      case 5: case 20:
        wing(b,S,side,c,t);break;
      case 7: case 14:
        for(let k=0;k<6;k++){
          const a=k*TAU/6;
          b.leaf([S*.38,1.71,0],[S*(.422+.24*Math.sin(a)),1.765+(i===7?.155:.348)*Math.cos(a),-.132],.126,k%2?c:t);
        }
        b.stone([.44*S,1.775,.084],[.087,.092,.093],i===7?t:c,nullRotation,LIT);
        break;
      case 8:
        b.joint('wing'+side,'chest',[S*.169,1.684,-.16]);
        for(const h of [-1,1]){
          const start=[S*.09,1.59,-.21],end=[S*(h>0?1.34:.873),1.6+h*.956,-.423];
          b.leaf(start,end,.5,deep);
          b.leaf([S*.14,1.59,-.182],[end[0]*.94,1.59+h*.85,-.345],.421,c,-.56);
          b.ball([S*.72,1.59+h*.528,-.137],[.129,.176,.039],t,[0,0,-S*h*.73],LIT);
          b.ball([S*.72,1.59+h*.528,-.105],[.074,.107,.031],deep,[0,0,-S*h*.73]);
        }
        b.use('head');b.curve([[.079*S,2.213,.036],[.154*S,2.482,.144],[.298*S,2.532,.243]],.023,.009,gold);
        break;
      case 9: case 17:
        for(let k=0;k<3;k++) b.band([S*.47,1.729,-.033],.146+k*.057,.014,k===2?t:c,[0,Math.PI*.5,S*.45],LIT);
        break;
      case 11:
        b.use('fore'+side);
        for(const j of [-1,1])b.curve([[S*.519,1.08,.212],[S*(.51+.199*j),1.104,.376],[S*(.54+j*.042),1.226,.601]],.065,.001,[deep,c,gold]);
        break;
      case 12:
        b.box([S*.463,1.722,-.022],[.38,.246,.45],iron,[0,0,-.26*S],METAL);
        for(let j=0;j<3;j++)b.box([S*(.36+j*.093),1.724,.207],[.038,.153,.016],c,[0,0,-.26*S],FIRE);
        break;
      case 13: case 15: case 18:
        for(let k=0;k<3;k++)b.curve([[.23*S,1.75,-.104],[S*(.509+k*.1),1.843,-.284],[S*(.609+k*.126),1.497,-.672],
          [S*(.695+k*.13),.835,-1.083],[S*(.902+k*.115),.92+.15*k,-1.291]],.068,.001,[c,c,t],-.47,10,5);
        break;
      case 19:
        for(let k=0;k<3;k++) {
          b.joint('tendril'+side+k,'chest',[S*.219,1.5,-.215]);
          b.curve([[S*.219,1.5,-.215],[S*.58,1.795,-.341],[S*(.71+.19*k),1.76-.32*k,-.23],
            [S*(.887+.157*k),1.473-.22*k,.131],[S*(.707+.172*k),1.352-.22*k,.38]],.106,.009,[deep,c,t],.23,12);
        }break;
      case 22:wing(b,S,side,c,t,true);break;
      case 23:
        for(let k=0;k<4;k++)b.leaf([S*.273,1.58,-.14],[S*(.44+k*.21),2.493-k*.167,-.31],.125,k%2?deep:c,k%2?.48:-.32);
        break;
      case 24:
        b.use('fore'+side);
        for(let k=0;k<5;k++)b.band([.514*S,1.41-.062*k,.057+.031*k],.155,.026,k%2?t:c,[-.38,0,0],.42);
        break;
      case 25:
        b.use('head');
        for(let j=0;j<3;j++)spike([.253*S,2.304+j*.106,-.13],[S*(.463+j*.05),2.541+j*.09,-.243],.046,t);
        b.curve([[S*.105,1.941,.232],[S*.366,1.94,.372],[S*.539,2.132,.365],[S*.636,2.115,.46]],.023,.004,t,LIT);
        break;
    }
  }
  if([9,14,16,17,18,21,23,24].includes(i)){
    b.use('chest');
    const radius=i===23?.684:.463;
    b.band([0,2.057,-.263],radius,.022,i===23?c:t,[0,0,0],LIT,32);
    for(let j=0;j<12;j++){
      const a=j*TAU/12,x=radius*Math.sin(a),y=2.057+radius*Math.cos(a);
      b.stone([x,y,-.265],[.039,j%3?.061:.129,.039],j%3?gold:c,[0,0,-a],j%3?METAL:LIT);
    }
  }
}

export function captain(i,who=0) {
  const b=new Forge(), {color:c,accent:t,weapon:w}=FRUITS[i];
  const [cloth,base]=crew[who], mantle=mix(cloth,c,.36);
  b.joint('pelvis','base',[0,.977,0]);
  b.shell([[.701,.34,.21],[.942,.299,.184],[1.116,.249,.184]],[base,ink],.12,12);
  b.rod([0,.986,0],[0,1.105,0],.291,.277,leather,.2,12);
  b.box([0,1.046,.274],[.165,.131,.036],gold,nullRotation,METAL);
  b.stone([0,1.051,.289],[.059,.056,.026],t,nullRotation,LIT);
  for(const S of signs){
    const side=S>0?'R':'L';
    b.use('pelvis');
    for(let j=0;j<3;j++)b.box([S*(.331-j*.027),.75+.095*j,.025],[.1,.137,.295],j===2?bronze:steel,[0,0,S*.22],METAL);
    boots(b,S,side,base,cloth);
  }
  b.joint('chest','pelvis',[0,1.11,0]);
  b.shell([[1.085,.242,.173],[1.253,.265,.197],[1.521,.35,.235],[1.674,.37,.202],[1.79,.172,.143]],[iron,base,iron,cloth],.48,12);
  for(let j=0;j<3;j++){
    const y=1.127+j*.103;
    b.shell([[y,.263+.02*j,.197+j*.01],[y+.019,.273+.02*j,.218+j*.01],[y+.081,.272+.026*j,.211+j*.012]],[bronze,steel],METAL,10);
  }
  for(const S of signs){
    const side=S>0?'R':'L';
    b.use('chest');
    b.face([[0,1.26,.236],[S*.302,1.476,.169],[S*.361,1.672,.117],[0,1.622,.255]],base,METAL);
    b.curve([[0,1.314,.248],[S*.256,1.48,.193],[S*.344,1.697,.124]],.027,.02,gold,METAL);
    b.curve([[0,1.523,.268],[S*.219,1.654,.203],[S*.277,1.728,.074]],.032,.018,bronze,METAL);
    armour(b,S,side,mantle,base,c,t,w);
    if((S>0||w==='twin')&&w!=='fists')weapon(b,S,w,c,t);
    else if(w!=='fists') {
      b.band([S*.541,1.07,.316],.122,.018,gold,[0,0,0]);
      b.stone([S*.541,1.07,.322],[.089,.089,.061],c,nullRotation,LIT);
    }
  }
  b.use('chest');
  b.band([0,1.537,.283],.128,.015,gold,[0,0,0]);
  b.stone([0,1.537,.298],[.079,.124,.034],c,nullRotation,FIRE);
  for(let k=0;k<8;k++) {
    const a=k*TAU/8, r=k%2?.103:.176;
    b.leaf([0,1.537,.338],[r*Math.cos(a),1.537+r*Math.sin(a),.313],.025,pale,METAL);
  }
  cape(b,mantle,base,gold);
  head(b,who,cloth,base,c);
  features(b,i,c,t);
  const root=b.build();
  root.name=FRUITS[i].form;
  return root;
}


// Nidhogg is a heavy, four-legged western dragon. Dragon is a long jade
// river spirit. Both are cosmetic transformations with the same hitbox.
export function dragon(i) {
  const western=i===22;
  const {color:c,accent:t}=FRUITS[i], hide=western?0x203d36:0x116667;
  const glint=western?0x94b749:0x38d9a2, horn=western?gold:0xffdb91;
  const b=new Forge();
  b.joint('body','base',[0,1.08,0]);
  b.ball([0,1.095,0],western?[.514,.529,.971]:[.294,.32,.831],hide,[-.14,0,0],.35,16);
  b.ball([0,.945,.129],western?[.444,.423,.858]:[.269,.273,.729],bronze,[-.165,0,0],.26,14);
  for(let k=-4;k<=4;k++) {
    const z=k*.164, y=1.055+(western?.419:.278)+z*.126-z*z*.22;
    b.leaf([0,y,z],[0,y+.244,z-.204],.119,glint,METAL,[1,0,0]);
    for(const S of signs){
      const x=S*(western?.41:.24)*(1-k*k*.015);
      b.stone([x,y-.28,z],[.081,.24,.148],k%2?hide:glint,[.31,0,S*.233],.47);
    }
  }
  for(let k=0;k<(western?8:14);k++) {
    const y=1.005+.019*k, z=-.558-k*.279,r=(western?.31:.245)-.016*k;
    b.joint('tail'+k,k?'tail'+(k-1):'body',[0,y,z]);
    b.rod([0,y,z+.032],[0,y+.02,z-.33],r,r-.02,k%2?hide:bright(hide,1.26),.32,10);
    b.leaf([0,y+r*.75,z-.024],[0,y+r+.193,z-.273],.091,k%2?c:glint,.36,[1,0,0]);
    if(k===(western?7:13))for(const S of signs)b.leaf([0,y,z],[S*.174,y+.221,z-.633],.16,c,LIT,[0,1,0]);
  }
  for(const S of signs){
    const side=S>0?'R':'L';
    if(western)wing(b,S,side,glint,t,true,true);
    for(const k of [0,1]){
      const z=k?.424:-.52,x=S*(western?.372:.223);
      b.joint('haunch'+side+k,'body',[x,1.041,z]);
      b.ball([x, .877,z],[.219,.389,.215],hide,[k?.326:-.44,0,S*.14],.24);
      b.joint('claw'+side+k,'haunch'+side+k,[x,.669,z]);
      b.rod([x,.724,z],[S*.482,.206,z+.125],.166,.106,glint,.27);
      b.ball([S*.485,.171,z+.179],[.163,.126,.25],hide);
      for(let j=-1;j<=1;j++)b.rod([S*.485+.086*j,.167,z+.321],[S*.485+.098*j,.083,z+.553],.059,.002,horn,METAL);
    }
  }
  b.joint('neck','body',[0,1.217,.532]);
  b.curve([[0,1.156,.423],[0,1.398,.705],[0,1.778,.828],[0,1.962,1.179]],.337,.222,[hide,glint,hide],.3,10,12);
  for(let j=0;j<4;j++)b.rod([0,1.397+.126*j,.563+.097*j],[0,1.54+.135*j,.236+.115*j],.127,.001,glint,METAL);
  b.joint('skull','neck',[0,1.931,1.074]);
  b.ball([0,1.992,1.183],[.347,.304,.399],hide,[0,0,0],.39,12);
  b.ball([0,1.936,1.501],[.256,.167,.361],glint,[.127,0,0],.39,10);
  b.stone([0,2.207,1.358],[.135,.102,.182],horn,[-.23,0,0],METAL);
  for(const S of signs) {
    b.curve([[S*.2,2.126,1.065],[S*.376,2.35,.828],[S*.492,2.465,.541],[S*.448,2.633,.44]],.117,.003,[bronze,horn,pale],METAL);
    b.leaf([S*.107,2.105,1.519],[S*.625,2.182,.904],.124,horn,METAL,[0,1,0]);
    b.ball([S*.235,2.061,1.432],[.092,.047,.061],t,[.03,S*.51,S*.26],FIRE);
    b.ball([S*.12,1.994,1.778],[.041,.03,.048],ink);
    for(let j=0;j<4;j++) {
      const x=S*(.177+.016*j),z=1.72-j*.078;
      b.rod([x,1.869,z],[x,1.744+.022*(j%2),z+.012],.035,.001,pale);
      if(!western)b.leaf([S*.244,1.914+j*.086,1.144],[S*(.77-.039*j),1.761+.214*j,.68],.113,c,.4);
    }
    if(!western)b.curve([[S*.137,1.951,1.72],[S*.52,1.89,1.93],[S*.814,1.927,1.6],[S*.877,1.439,1.42],[S*1.05,1.182,1.751]],.027,.003,horn,LIT,22);
  }
  b.joint('jaw','skull',[0,1.833,1.28]);
  b.ball([0,1.772,1.51],[.221,.086,.323],hide);
  b.ball([0,1.823,1.52],[.181,.049,.275],c,nullRotation,LIT);
  const root=b.build();
  root.name=western?'Worldroot wyrm':'Jade dragon';
  root.userData.dragon=true;
  return root;
}

// Collectible fruit sculptures, also used to render the inventory thumbnails.
// Each seed has a recognisable outline in the vault, even in greyscale.
// The crown, etching and rind are fused into the same draw call.
function crown(b,i,c,t) {
  const low=bright(c,.27), cool=0x86eefa;
  const petal=(a,z,r,h,w,hue,base=.15)=>b.leaf(
    [Math.sin(a)*r*.56,base,Math.cos(a)*r*.56],
    [Math.sin(a)*r,h,Math.cos(a)*r],w,hue,.31,[Math.sin(a),z,Math.cos(a)],.099);
  function halo(n,detail) {
    for(let j=0;j<n;j++)b.group([0,0,0],[0,j/n*TAU,0],1,()=>detail(j));
  }
  const torn=(sign,size,hue,feathers=4)=>{
    for(let j=0;j<feathers;j++) {
      const u=j/feathers;
      b.leaf([sign*.46,.08,-.16],[sign*(size-u*.18),.89-u*1.31,-.228],.141,
        j%2?t:hue,j%2?.54:LIT,[0,.19,1],.081);
    }
  };
  switch(i) {
    case 0:
      halo(5,j=>{
        b.face([[-.14,.23,.64],[.093,.8,.63],[.055,.502,.72],[.202,.525,.713],
          [-.114,-.306,.79],[-.058,.211,.805]],j%2?gold:t,-.72);
      });break;
    case 1:
      halo(7,j=>{
        const r=j%2?.138:.09;
        b.ball([0,j%2?.431:-.32,.714],[r,r,r],j%2?t:cool,nullRotation,.65);
        b.ball([-.024,j%2?.49:-.288,.714+r*.9],[.024,.024,.024],0xfffeff,nullRotation,LIT);
      });break;
    case 2:
      halo(9,j=>{
        b.rod([0,.1,.642],[0,j%2?.47:.26,.916],.115,.003,j%2?0x317337:0xf7e47b,.36,6);
        b.leaf([0,.35,.52],[.197,j%2?.91:1,.74],.132,0x4ea535,.26);
      });break;
    case 3:
      halo(8,j=>{
        b.curve([[-.05,-.22,.652],[.132,.212,.79],[.016,.538,.691],[.142,j%2?.89:1.02,.512]],
          .111,.002,[0xb52011,0xff7818,0xffca37],-.65,12);
      });break;
    case 4: case 10: case 16:
      halo(i===10?6:8,j=>{
        const hue=i===16?[0xff5d73,0xfaac21,0xffe960,0x50da9a,0x7af9ff,0x5aaaff,0xa878ff,0xf872c3][j]:j%2?c:t;
        b.stone([0,.459,.69],[.133,.441,.128],hue,[.33,0,.12],-.12);
        if(i===10)for(const S of signs)b.rod([0,.5,.69],[S*.201,.735,.755],.033,.01,0xd0f9ff,-.41,5);
        else b.rod([0,.03,.733],[0,.86,.798],.024,.006,pale,.53);
      });break;
    case 5:
      for(const S of signs)torn(S,1.08,0x56ded1);
      b.band([0,-.1,0],.891,.032,t,[1.27,.015,.214],-.62,32);break;
    case 6:
      halo(5,j=>{
        b.curve([[0,-.28,.56],[.06,.023,.805],[0,.37,.789],[.059,.537,.851]],
          .074,.039,[0xaa1f48,c,t],.26,9);
        b.rod([0,.15,.81],[-.216,.39,.81],.055,.032,c);
        b.ball([-.216,.39,.81],[.053,.053,.053],t,nullRotation,LIT);
      });break;
    case 7:
      for(const S of signs){
        b.leaf([0,.771,.02],[S*.83,-.068,.51],.244,0x4a9d36,.19,[0,.2,1],.154);
        b.curve([[0,.802,.03],[S*.42,.529,.529],[S*.826,-.064,.512]],.024,.009,0xb9ea43,.16);
      }break;
    case 8:
      for(const S of signs)for(const j of [0,1]){
        const x=(j?.76:.85)*S,y=j?-.177:.4;
        b.ball([x,y,-.135],[.286,j?.28:.478,.085],low,[0,0,-.49*S],.41);
        b.ball([x,y,-.069],[.205,j?.191:.391,.064],j?c:t,[0,0,-.49*S],.32);
        b.ball([x,y,-.01],[.089,.1,.044],pale,nullRotation,LIT);
      }break;
    case 9:
      for(let k=-1;k<=1;k++)b.band([0,k*.228,0],.937-Math.abs(k)*.051,.04,k?c:t,[1.58,.276,.015],k?.52:LIT,36);
      break;
    case 11: case 12:
      for(const sign of signs)b.band([0,.162*sign,0],.753,.044,i===11?gold:steel,[1.57,0,0],METAL,20);
      halo(12,j=>{
        if(i===12){
          b.box([0,0,.755],[.203,.402,.14],j%2?iron:steel,[0,0,0],METAL);
          b.stone([0,0,.843],[.061,.087,.056],j%2?gold:c,nullRotation,j%2?METAL:LIT);
        }else b.stone([0,0,.75],[.144,.176,.049],j%2?0x953a23:gold,nullRotation,.51);
      });break;
    case 13: case 21:
      for(let j=0;j<10;j++){
        const a=j*TAU/10;
        b.leaf([.51*Math.sin(a),.53*Math.cos(a),-.33],
          [1.04*Math.sin(a),1.03*Math.cos(a),-.43],j%2?.078:.132,j%2?t:c,-.35);
      }
      if(i===13)b.band([0,0,0],.941,.04,t,[.7,.27,.64],LIT,36);
      break;
    case 14:
      for(let j=0;j<14;j++)petal(j*TAU/14,-.45,j%2?.91:.79,j%2?.213:.626,.238,j%2?0xff81ba:0xffc3d0,-.61);
      break;
    case 15:
      halo(6,j=>{
        b.curve([[-.237,-.46,.614],[.083,.021,.778],[.248,.509,.677],[.05,.742,.744]],
          .094,.017,[c,0x725af3,t],-.41,11);
        b.stone([.06,.806,.726],[.052,.137,.057],t,nullRotation,LIT);
      });break;
    case 17: case 18:
      for(let j=0;j<3;j++)b.band([0,j*.114-.143,0],.892,.042,i===17?(j%2?0x210f40:t):[t,0x4de6f4,0xbd7dff][j],
        [1.13+j*.28,.66-j*.5,j*.57],j%2?.27:LIT,32);
      break;
    case 19:
      halo(8,j=>{
        b.curve([[.08,-.094,.658],[.089,-.551,.838],[-.074,-.79,.769],[-.139,-.72,.919],
          [-.136,-.572,.901]],.131,.022,[low,c,t],.27,16,7);
        for(let k=0;k<3;k++)b.ball([.066-k*.05,-.49-k*.105,.927],[.044,.042,.038],t,nullRotation,-.43);
      });break;
    case 20:
      for(const S of signs)torn(S,1.13,0xff6a18,7);
      halo(6,j=>b.leaf([0,.062,.662],[.23,.937,.517],.15,j%2?t:0xff5231,-.22));
      break;
    case 22: case 25:
      for(const S of signs){
        b.curve([[.317*S,.43,.165],[.67*S,.635,.143],[.765*S,.859,.065],[.591*S,1.105,.046]],
          .165,.002,[low,i===22?0x303338:gold,t],.57,14);
        if(i===22){
          const top=[1.086*S,.558,-.237], base=[.49*S,.36,-.088];
          b.rod(base,top,.063,.026,ink);
          for(let j=0;j<3;j++){
            const end=[(1.059-j*.171)*S,-.04-j*.143,-.19];
            b.face([base,top,end],low,.31);
            b.rod(top,end,.021,.004,t,.45);
          }
        }else{
          b.curve([[.14*S,.162,.71],[.49*S,.084,.629],[.9*S,.197,.53],[.92*S,.476,.413]],
            .031,.006,gold,METAL,14);
          for(let j=0;j<4;j++)b.leaf([.512*S,j*.161-.441,.008],[.904*S,j*.207-.2,-.171],.14,j%2?c:gold,.49);
        }
      }break;
    case 23:
      b.band([0,.03,-.256],.947,.093,0x3e1a63,[0,0,0],.45,38);
      b.band([0,.03,-.249],.967,.038,t,[0,0,0],LIT,38);
      halo(7,j=>b.stone([0,.331,.657],[.142,.31,.133],j%2?low:0x41154e,[.081,0,.12],.41));
      break;
    case 24:
      for(const S of signs){
        const a=Array.from({length:28},(_,k)=>[S*(.671+.351*k/27),.025+.257*Math.cos(k*.78),.257*Math.sin(k*.78)]);
        b.curve(a,.061,.038,[gold,c,t],.48,42);
        b.ball([S*.97,.081,.002],[.146,.26,.237],0xe44772,nullRotation,.312);
      }break;
  }
}


export function seedFruit(i) {
  const b=new Forge(false),{color:c,accent:t}=FRUITS[i],rind=mix(c,0x171522,.31);
  const lobes=[7,5,10,7,6,4,7,4,8,6,5,8,6,4,8,7,6,5,7,9,6,8,5,8,6,8][i];
  const tall=[4,7,11,13,15,17,20,23,25].includes(i);
  const wide=i===1||i===9||i===12||i===24;
  const size=tall?.93:wide?.625:.76;
  b.group([0,-.11,0],[0,0,i===7?.38:0],[wide?1.17:1,size/.76,1],()=>{
    b.ball([0,0,0],[.631,.692,.64],rind,nullRotation,.235,20);
    for(let j=0;j<lobes;j++){
      const a=j/lobes*TAU;
      b.group([0,0,0],[0,a,0],1,()=>{
        const shade=mix(c,rind,j%2?.12:.22);
        if([4,10,16,21].includes(i))b.stone([0,.083,.375],[.326,.78,.394],shade,[-.182,0,.175],.41);
        else b.ball([0,0,.375],[.94/lobes+.177,.715,.361],shade,[.111,0,-.129],.32,12);
        b.curve([[-.044,-.624,.33],[-.142,-.311,.643],[-.14,.12,.696],[.04,.316,.685],[.123,.191,.711],[.027,.134,.745]],
          .022,.011,[gold,t,t],-.44,14,5);
        b.stone([0,-.24,.725],[.044,.092,.028],t,[0,0,.267],LIT);
        if([0,2,3,6,12,18,20,22,25].includes(i)) {
          b.leaf([0,.223,.604],[.12,.874,.614],.166,j%2?t:gold,.53);
        }
        if([1,5,8,9,14,19,24].includes(i)) b.band([0,.387,.638],.115,.023,t,[0,0,0],.36,12);
      });
    }
    crown(b,i,c,t);
    b.band([0,.609,0],.311,.045,gold);
    b.rod([0,.433,0],[0,.784,0],.162,.084,bronze);
    b.curve([[0,.66,0],[.083,.996,.013],[.343,1.099,.071],[.43,.937,.021],[.269,.884,.032]],.073,.012,[bronze,gold,pale],METAL,17,8);
    b.leaf([-.014,.767,0],[-.739,1.039,.096],.219,i===2?0x91ef69:0x438860,.29);
    b.leaf([.024,.722,-.03],[.653,.848,-.197],.151,mix(c,0x57842d,.7),.37);
  });
  return b.build();
}

// Distinct poses for an aimed cast, a ward, a lunge and a finishing blow.
// Values are in radians relative to the bind pose. Use absolute time within
// the simulated action so dropped render frames do not stretch the gesture.
//             lean   twist   open   lift  recoil    hop
const gestures={
  arc:    [ .27,  1.34,  .32,  1.32,  .38, .04],
  bolt:   [ .13,   .57,  .08,  1.44,  .35,   0],
  chain:  [-.15,   .63,  .64,  1.91,  .38, .03],
  fan:    [ .17,  1.12, 1.13,  1.22,  .36, .06],
  lance:  [ .41,   .12,  .07,  1.19,  .57,   0],
  beam:   [ .12,   .09, -.23,  1.68,  .29,   0],
  rush:   [ .56,  -.46,  .45,   .66,  .14, .09],
  wave:   [ .32,   .29,  .86,  1.31,  .62,   0],
  field:  [-.29,  -.22,  .78,  2.44,  .24, .12],
  guard:  [ .24,   .35, -.18,   .97,  .18,   0],
  orbit:  [-.04,  1.96, 1.29,   .72,  .07, .09],
  blink:  [ .27, -1.44,  .73,   .49,  .24, .28],
  renew:  [-.18,    .1,  .55,  1.77,  .15, .14],
  nova:   [-.12,  1.63, 1.26,  1.32,  .76, .14],
  meteor: [ .54,   .46,  .34,  2.53,  .91, .37],
  rift:   [ .52,  1.26,  .42,  2.47,  .77, .21],
  storm:  [-.32,  -.66,  .47,  2.58,  .58, .18],
  swarm:  [-.16,   .97,  .97,  1.82,  .36, .08],
  vortex: [-.25,  2.16, 1.22,  1.52,  .38, .23]
};


export function poseCaptain(root,h,time,move,attack,hurt=0) {
  const b=root.bones, swing=h.combo===2?-1:1;
  const stride=h.stride*3.2;
  const walk=Math.sin(stride)*move;
  const air=Math.sin(time*2.75);
  const dash=h.dash>0;
  const arcing=Math.sin(attack*Math.PI);
  const stance=h.cast&&gestures[h.action];
  const crouch=stance?.[0]??.209;
  const twist=stance?.[1]??1.05;
  const drive=Math.sin(Math.PI*attack**.72);
  const thrust=stance?.[3]??1.97;
  const recoil=stance?stance[4]*drive*(.47-attack):0;
  const lift=stance?stance[5]*Math.max(0,Math.sin(attack*Math.PI*1.36)):0;
  const braced=h.action==='guard'||h.action==='beam';
  const slam=h.action==='meteor'||h.action==='rift';
  const spiral=h.action==='orbit'||h.action==='vortex'||h.action==='nova';
  const sweep=spiral?TAU*(attack**2*(3-2*attack)):0;
  if(root.userData.dragon) {
    b.body.position.y=b.body.home.y+lift+air*.046+Math.abs(walk)*.1;
    b.body.rotation.x=(crouch-.34)*arcing+.055*air-.12*(dash?1:0);
    b.body.rotation.y=twist*(attack-.5)*arcing+sweep;
    b.neck.rotation.x=arcing*(slam?.64:.42)-.122*air-recoil;
    b.skull.rotation.y=Math.sin(time*1.77)*.111-walk*.084;
    b.jaw.rotation.x=.122+arcing*(braced?.71:.51)+.064*air;
    for(let j=0;b['tail'+j];j++){
      b['tail'+j].rotation.y=.186*Math.sin(time*3.2-.46*j);
      b['tail'+j].rotation.x=.064*Math.cos(time*2.3-.33*j);
    }
  } else {
    b.pelvis.position.y=b.pelvis.home.y-.019+lift-(braced?.082*arcing:0)+(.066*Math.abs(Math.cos(stride))-.057)*move+air*.014-(dash?.16:0);
    b.pelvis.rotation.y=-walk*.188;
    b.chest.rotation.x=move*.168+air*.016+arcing*crouch-hurt*.28+(dash?.39:0)-recoil;
    b.chest.rotation.y=walk*.329+swing*arcing*(attack-.51)*2.31*twist;
    b.pelvis.rotation.y+=sweep;
    b.pelvis.rotation.x=dash?.24:0;
    b.head.rotation.x=-move*.086-air*.041-arcing*.092;
    b.head.rotation.y=-b.chest.rotation.y*.46+Math.sin(time*1.36)*.105*(1-move);
    for(let j=0;j<4;j++) {
      const bone=b['cape'+j];
      bone.rotation.x=(j===0?.34*move:0)+.115*Math.sin(time*(3+move*3)-j*.88)+move*.069+(j===0?arcing*.24:0);
      bone.rotation.z=.08*Math.sin(time*2.27-j*.67);
    }
  }
  for(const S of signs) {
    const side=S>0?'R':'L';
    if(b['wing'+side]){
      const wing=b['wing'+side];
      wing.rotation.y=S*(.184+Math.sin(time*(4.1+move*1.7))*.415);
      wing.rotation.z=S*(.047+.128*Math.cos(time*4.1)+arcing*.33+lift*.67);
    }
    if(root.userData.dragon) {
      for(let j=0;j<2;j++) {
        b['haunch'+side+j].rotation.x=S*(j?1:-1)*walk*.694;
        b['claw'+side+j].rotation.x=.16+Math.max(0,S*(j?1:-1)*walk)*.55;
      }
    } else {
      const v=S*walk;
      b['thigh'+side].rotation.x=v*.718-.121-(dash&&S>0?.75:0)-lift*(S>0?1.36:.78)-(braced?.19*arcing:0);
      b['thigh'+side].rotation.z=S*(braced?.29*arcing:lift*.39);
      b['leg'+side].rotation.x=.149+Math.max(0,Math.sin(stride-1)*S)*move*.851+lift*1.63+(braced?.36*arcing:0);
      b['foot'+side].rotation.x=-.09-v*.164;
      const arm=b['arm'+side], fore=b['fore'+side], hand=b['hand'+side];
      const weight=S>0?1:!stance?.29:braced||spiral?.96:slam?.87:.56;
      const raise=slam?Math.max(0,1-attack*1.15)*thrust:thrust;
      arm.rotation.x=-.187-v*.64+air*.048-weight*arcing*raise-recoil;
      arm.rotation.z=S*(.133+weight*arcing*(stance?.[2]??.34));
      arm.rotation.y=(attack-.5)*arcing*swing*(stance?twist*1.44:3.55)*weight;
      if(braced)arm.rotation.y+=S*arcing*.36;
      fore.rotation.x=-.149-move*.228-arcing*(braced?1.022:.56);
      hand.rotation.x=arcing*(braced?.85:1.938)*weight+.085*air;
      hand.rotation.z=-S*.312-arcing*swing*1.174;
      for(let j=0;j<3;j++) if(b['tendril'+side+j]){
        b['tendril'+side+j].rotation.x=.44*Math.sin(time*2.51+S+j*.77);
        b['tendril'+side+j].rotation.z=S*(.23*Math.cos(time*2.72+j)+arcing*.49);
      }
    }
  }
}
