/* Original vector set pieces for the hangar, team pennants and trophy. */
(function () {
  'use strict';
  const paths={
    lock:'M6 10h12a2 2 0 012 2v8a2 2 0 01-2 2H6a2 2 0 01-2-2v-8a2 2 0 012-2ZM7 10V7a5 5 0 0110 0v3M12 15v2',
    sound:'M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 010 8M19 5a10 10 0 010 14',
    mute:'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',
    arrow:'M4 12h16m-7-7 7 7-7 7',back:'M20 12H4m7-7-7 7 7 7',
    play:'M6 5a1.5 1.5 0 012.25-1.3L20 10.7a1.5 1.5 0 010 2.6L8.25 20.3A1.5 1.5 0 016 19Z',
    clock:'M21 13a9 9 0 11-18 0 9 9 0 0118 0ZM12 8v5l4 2M9 1h6',
    crew:'M14 21v-2a5 5 0 00-5-5H7a5 5 0 00-5 5v2M12 7a4 4 0 11-8 0 4 4 0 018 0ZM17 4a4 4 0 010 7M22 20v-2a5 5 0 00-4-4',
    load:'M14 2a8 8 0 00-8 10L2 16a3 3 0 004 4l5-5a8 8 0 0010-8l-5 4-4-4 4-5z',
    shield:'M12 2 3 6v5c0 6 4 9 9 11 5-2 9-5 9-11V6zM8 12l3 3 5-6',
    deck:'M2 4c4-1 7-1 10 1 3-2 6-2 10-1v15c-4-1-7-1-10 1-3-2-6-2-10-1zM12 5v15',
    bolt:'M14 2 4 14h7l-1 8 10-12h-7z', cross:'M6 6l12 12M18 6 6 18',plus:'M12 5v14M5 12h14',
    link:'M9 15l6-6M10 6l2-2a5.7 5.7 0 0 1 8 8l-2 2M14 18l-2 2a5.7 5.7 0 0 1-8-8l2-2',
    check:'M3 12l6 6L21 5', redo:'M3 10a9 9 0 119 11 9 9 0 01-7-3M3 4v6h6',
    trophy:'M6 3h12v5c0 7-3 8-6 8s-6-1-6-8zM6 5H2v2a6 6 0 005 6m11-8h4v2a6 6 0 01-5 6M12 16v5m-5 0h10',
    spin:'M3 8c4-6 14-6 18 0m0-5v5h-5M21 16c-4 6-14 6-18 0m0 5v-5h5',
    up:'M5 12l7-7 7 7M5 20l7-7 7 7', wave:'M3 10q4-6 9 0t9 0M3 16q4-6 9 0t9 0',
    fire:'M12 2c1 6 7 7 7 13a7 7 0 11-14 0c0-4 3-7 3-7s0 4 2 4c3-3 2-10 2-10Z',
    bot:'M5 7h14a3 3 0 013 3v7a3 3 0 01-3 3H5a3 3 0 01-3-3v-7a3 3 0 013-3ZM12 7V3m-1 0h2m-6 9v3m10-3v3',
    info:'M22 12a10 10 0 11-20 0 10 10 0 0120 0ZM12 11v6M12 7v.3'
  };
  const icon=(id,size=20)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[id]}"/></svg>`;
  const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
  const badge=`<svg class="badge" viewBox="0 0 60 56" aria-hidden="true"><defs>
    <linearGradient id="crown" x2="0" y2="1"><stop stop-color="#ecffff"/><stop offset=".4" stop-color="#66ffe7"/><stop offset="1" stop-color="#0fa99f"/></linearGradient></defs>
    <g transform="translate(4 1) skewX(-8)"><rect x="1" y="16" width="57" height="19" rx="7" fill="#26a5b1"/><path d="M8 18Q9 4 27 4h6q18 0 19 14v15q0 10-12 13l-10 3-11-3Q8 43 8 33Z" fill="url(#crown)"/>
    <rect x="12" y="16" width="36" height="22" rx="10" fill="#06172b"/><path stroke="#69fff3" stroke-width="5" stroke-linecap="round" d="M22 24v5m16-5v5"/></g></svg>`;
  function platform(team=0) {
    const light=team?'#ff8853':'#51ffec', low=team?'#9d3947':'#04728d', uid='dock'+team;
    return `<svg class="dock" aria-hidden="true" viewBox="0 0 600 540"><defs>
      <radialGradient id="${uid}glow"><stop stop-color="${light}" stop-opacity=".38"/><stop offset="1" stop-color="${low}" stop-opacity="0"/></radialGradient>
      <linearGradient id="${uid}steel" x2="0" y2="1"><stop stop-color="#314863"/><stop offset=".5" stop-color="#192e4d"/><stop offset="1" stop-color="#071328"/></linearGradient>
      <linearGradient id="${uid}band"><stop stop-color="#020c1e"/><stop offset=".28" stop-color="#365470"/><stop offset=".55" stop-color="#11243b"/><stop offset=".8" stop-color="#28415f"/><stop offset="1" stop-color="#091126"/></linearGradient>
      </defs>
      <ellipse cx="300" cy="270" rx="295" ry="270" fill="url(#${uid}glow)"/>
      <g fill="none" stroke="${light}" transform="translate(300 238)" opacity=".55">
      <circle r="206" opacity=".23"/><circle r="214" stroke-dasharray="1 10.2" stroke-width="6"/>
      <g class="dial"><circle r="222" stroke-width="3" stroke-linecap="round" stroke-dasharray="136 103 260 60 8 19 100 11" opacity=".55"/>
      <circle r="200" stroke-width="7" stroke-dasharray="5 20 5 20 5 350" opacity=".5"/></g>
      ${repeat(4,i=>`<g transform="rotate(${90*i+45})"><path d="M-8 -230l8 9 8-9M0 -241v-10" stroke-width="4" stroke-linejoin="round"/></g>`)}</g>
      <g transform="translate(300 431)"><ellipse rx="295" ry="91" cy="26" fill="url(#${uid}glow)"/>
      <path d="M-239 0v22a239 62 0 0 0 478 0V0" fill="url(#${uid}band)" stroke="#07142a" stroke-width="4"/>
      <path d="M-236 12a236 60 0 0 0 472 0" fill="none" stroke="${light}" stroke-width="4" stroke-dasharray="33 12 106 25 199 22 51 11"/>
      <ellipse rx="240" ry="62" stroke="#7294ac" stroke-width="2" fill="url(#${uid}steel)"/>
      <ellipse rx="212" ry="52" fill="#09182b" stroke="${low}" stroke-width="7"/>
      <ellipse rx="205" ry="51" stroke="${light}" stroke-width="2" fill="url(#${uid}glow)"/>
      <ellipse rx="157" ry="35" stroke="${light}" stroke-width="1.5" stroke-dasharray="4 9" fill="none" opacity=".7"/>
      <ellipse rx="116" ry="25" fill="#040b19" opacity=".56"/></g>
      ${repeat(15,i=>`<circle cx="${50+(i*137)%510}" cy="${80+(i*181)%362}" r="${i%3+1}" fill="${light}" class="mote" style="animation-delay:-${i*.78}s"/>`)}
    </svg>`;
  }
  const pedestal=(p,opts={})=>`<div class="pod team${p.team}">${platform(p.team)}<div class="float">${ArenaRobots.bot(p,{hero:true,...opts})}</div></div>`;
  window.ArenaArt={icon,badge,pedestal,repeat};
})();

