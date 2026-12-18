/* Polymath Live · Arena playback. All outcomes are read from the shared timeline.
 * The renderer only interpolates positions, never hit points, scoring or results. */
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const FONT = '"Avenir Next", "Helvetica Neue", system-ui, sans-serif';
  const TEAMS = [
    { main: '#35f0d9', light: '#b4fff2', deep: '#118f98', haze: '#0dc5ee' },
    { main: '#ff8854', light: '#ffdfb2', deep: '#dc4a32', haze: '#f56132' }
  ];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const unit = v => clamp(v, 0, 1);
  const mix = (a, b, t) => a + (b - a) * t;
  const alpha = (colour, opacity) =>
    colour + Math.round(unit(opacity) * 255).toString(16).padStart(2, '0');
  const point = (x, y) => ({ x, y });
  const between = (a, b, k) => point(mix(a.x, b.x, k), mix(a.y, b.y, k));

  // Floor plane in a short-telephoto, elevated perspective. Elevation above the
  // floor is vertical in screen space, scaled by the same projection as the feet.
  const TOP = 109, BOTTOM = 566, FAR = 0.785, NEAR = 0.986;
  function project(x, y) {
    const d = y / 600;
    const k = 1 / mix(1 / FAR, 1 / NEAR, d);
    return { x: 500 + (x - 500) * k, y: TOP + (BOTTOM - TOP) * d * k / NEAR, k };
  }

  function stops(g, colours) {
    colours.forEach((c, i) => g.addColorStop(i / (colours.length - 1), c));
    return g;
  }
  function vertical(ctx, y1, y2, ...colours) {
    return stops(ctx.createLinearGradient(0, y1, 0, y2), colours);
  }
  function box(ctx, x, y, w, h, radius, fill, line, width = 1) {
    const r = Math.min(radius, w / 2, h / 2);
    if (w <= 0 || h <= 0) return;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (line) { ctx.strokeStyle = line; ctx.lineWidth = width; ctx.stroke(); }
  }
  function oval(ctx, x, y, rx, ry, fill, stroke, w = 1, start = 0, end = TAU, angle = 0) {
    if (rx <= 0 || ry <= 0) return;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, angle, start, end);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.stroke(); }
  }
  function path(ctx, points, stroke, width, fill) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    if (fill) { ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
  }
  function line(ctx, a, b, colour, width = 1) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  function text(ctx, value, x, y, size, colour, weight = 700, align = 'center') {
    ctx.fillStyle = colour;
    ctx.font = weight + ' ' + size + 'px ' + FONT;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
  }
  function pool(ctx, x, y, w, h, colour, strength) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(w, h);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    stops(g, [alpha(colour, strength), alpha(colour, strength * 0.36), alpha(colour, 0)]);
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  function randomSequence(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function drawGrandstand(ctx, left, right, top) {
    const rand = randomSequence(8241);
    ctx.fillStyle = vertical(ctx, top, 145, '#020713', '#102948', '#0b1830', '#020a15');
    ctx.fillRect(left, top, right - left, 150 - top);
    // Stadium seating recedes in tiers. Small point lights are spectators' wristbands.
    for (let row = 0; row < 4; row++) {
      const y = -98 + row * 42;
      if (y + 42 < top) continue;
      for (let j = -8; j < 8; j++) {
        const x = 500 + j * 112;
        if (x + 120 < left || x - 8 > right) continue;
        const c = TEAMS[Number(j >= 0)];
        box(ctx, x + 3, y, 106, 36, 5, '#0a1729', '#243954', 1.8);
        for (let k = 0; k < 4; k++) {
          for (let i = 0; i < 17; i++) {
            const px = x + 8 + i * 5.9 + rand() * 2;
            const py = y + 4 + k * 6.6 + rand() * 2;
            const colour = rand() > 0.42 ? c.main : '#c5edff';
            const power = rand() ** 4;
            oval(ctx, px, py, 1.15, 1.7, alpha(colour, 0.05 + power * 0.72));
            if (power > 0.64) pool(ctx, px, py, 5, 5, colour, 0.42);
          }
        }
        box(ctx, x + 7, y + 31, 98, 2, 1, alpha(c.main, 0.53));
      }
    }
    // Back wall, armoured panels and LED ribbons.
    ctx.fillStyle = vertical(ctx, 58, 115, '#3b5577', '#152338', '#051020', '#142741');
    ctx.fillRect(left, 58, right - left, 59);
    for (let j = -9; j < 9; j++) {
      const x = 500 + j * 98, c = TEAMS[Number(j >= 0)];
      box(ctx, x + 1, 59, 96, 42, 7, vertical(ctx, 60, 99,
        '#557994', '#273a53', '#152840', '#13253c'), '#030d1c', 1.5);
      box(ctx, x + 7, 66, 84, 26, 4, '#0b1629', '#3e536c');
      box(ctx, x + 9, 68, 80, 2, 1, c.main);
      box(ctx, x + 9, 70, 80, 17, 1, vertical(ctx, 70, 86, alpha(c.main, 0.27), alpha(c.main, 0)));
      for (let k = 0; k < 3; k++) {
        const s = j >= 0 ? -1 : 1, cx = x + 47 + (k - 1) * 14;
        path(ctx, [point(cx - s * 3, 75), point(cx + s * 2, 79), point(cx - s * 3, 83)],
          alpha(c.main, 0.8 - k * 0.14), 2.7);
      }
      box(ctx, x + 3, 100, 92, 2.5, 1.25, c.main);
      pool(ctx, x + 46, 101, 86, 12, c.haze, 0.23);
    }
    // Floodlight banks, cantilevered over the distant stands.
    for (const x of [133, 328, 672, 867]) {
      const c = TEAMS[Number(x > 500)];
      box(ctx, x - 9, 20, 18, 41, 4, '#091326', '#405672', 2);
      box(ctx, x - 32, 12, 64, 23, 7, '#071427', '#7187a1', 2);
      for (let i = 0; i < 6; i++) {
        box(ctx, x - 27 + i * 9.3, 17, 7.4, 5, 2, '#ecffff');
        box(ctx, x - 27 + i * 9.3, 25, 7.4, 5, 2, c.light);
      }
      pool(ctx, x, 24, 95, 45, c.haze, 0.48);
      pool(ctx, x, 24, 52, 21, '#d8f5ff', 0.54);
    }
  }

  function drawFloor(ctx) {
    const rand = randomSequence(7782);
    ctx.save();
    path(ctx, [project(0, 0), project(1000, 0), project(1000, 600), project(0, 600)],
      null, 0, vertical(ctx, TOP, BOTTOM, '#0c182d', '#263d5a', '#233954', '#152b46'));
    ctx.clip();
    // Narrow panel seams follow the same vanishing point as the barrier.
    for (let y = 0; y < 600; y += 100) {
      for (let x = 0; x < 1000; x += 125) {
        const a = project(x, y), b = project(x + 125, y);
        const c = project(x + 125, y + 100), d = project(x, y + 100);
        path(ctx, [a, b, c, d], '#09162b72', 1.9, alpha('#809cbe', rand() * 0.043));
        line(ctx, project(x + 2, y + 1.7), project(x + 123, y + 1.7), '#bdd9ef18', 1);
        line(ctx, project(x + 1.7, y + 2), project(x + 1.7, y + 98), '#bdd9ef12', 1);
        for (const px of [x + 6, x + 119]) {
          const p = project(px, y + 7);
          oval(ctx, p.x, p.y, 1.55 * p.k, 1.26 * p.k, '#0710217a', '#8db9dc38', 0.7);
        }
      }
    }
    const centre = project(500, 300);
    pool(ctx, 500, centre.y, 456, 323, '#86a9d1', 0.13);
    for (let team = 0; team < 2; team++) {
      const c = TEAMS[team], edge = team * 1000, dir = team ? -1 : 1;
      const map = (x, y) => project(edge + x * dir, y);
      const midfield = map(77, 300);
      pool(ctx, midfield.x, midfield.y, 328, 320, c.haze, 0.19);
      pool(ctx, team ? 786 : 214, 154, 175, 170, c.haze, 0.078);
      for (const y of [17, 583]) {
        line(ctx, map(20, y), map(480, y), alpha(c.main, 0.54), 2.1);
      }
      line(ctx, map(20, 17), map(20, 583), alpha(c.main, 0.58), 2.1);
      for (const x of [20, 42]) {
        line(ctx, map(x, 258), map(x, 344), alpha(c.main, 0.44), 3.5);
      }
      // Team launch bay inlays and field markings.
      ctx.beginPath();
      ctx.moveTo(map(0, 123).x, map(0, 123).y);
      const a = map(201, 123), b = map(201, 477), e = map(0, 477);
      ctx.bezierCurveTo(a.x, a.y, b.x, b.y, e.x, e.y);
      ctx.strokeStyle = alpha(c.light, 0.25);
      ctx.lineWidth = 2.2;
      ctx.stroke();
      for (const x of [76, 101]) {
        path(ctx, [map(x, 272), map(x + 17, 300), map(x, 328)], alpha(c.main, 0.25), 8);
      }
      for (const x of [150, 350]) {
        const p = map(x, 0);
        pool(ctx, p.x, p.y, 108, 37, c.main, 0.08);
      }
    }
    // A recessed brushed-metal rotor sits flush with the floor at midfield.
    const x = centre.x, y = centre.y;
    line(ctx, project(500, 19), project(500, 581), '#a3c9ea5f', 2.2);
    oval(ctx, x, y, 134, 113, null, '#bedcf84f', 2.1);
    oval(ctx, x, y, 103, 87, '#1c3048', '#91b8d256', 3.5);
    oval(ctx, x, y, 98, 82.8, '#142337', '#08182c', 3);
    oval(ctx, x, y, 86, 72.7, vertical(ctx, y - 70, y + 70, '#20364f', '#2a425f', '#223854'), '#415672', 2);
    for (let i = 0; i < 56; i++) {
      const a = TAU * i / 56;
      const c = TEAMS[Number(Math.cos(a) > 0)];
      oval(ctx, x, y, 92, 77.7, null, alpha(c.main, i % 7 ? 0.32 : 0.8), 4.2, a + 0.012, a + 0.085);
    }
    oval(ctx, x, y, 59, 49.8, null, '#7493b077', 1.5);
    // Split magnetic core. No bitmap scaling or hard-edged tessellation.
    for (const team of [0, 1]) {
      const c = TEAMS[team];
      const a = team ? -Math.PI / 2 : Math.PI / 2;
      oval(ctx, x, y, 40, 33.8, null, alpha(c.main, 0.42), 7, a + 0.18, a + Math.PI - 0.18);
      oval(ctx, x, y, 28, 23.7, null, alpha(c.main, 0.25), 4.5, a + 0.58, a + Math.PI - 0.58);
    }
    oval(ctx, x, y, 12, 10.1, '#acc2de65', '#bed0e38f', 1.5);
    ctx.fillStyle = vertical(ctx, TOP, TOP + 32, '#030916bf', '#050e2000');
    ctx.fillRect(0, TOP, 1000, 32);
    // Fine micrograin keeps dark projection surfaces smooth on large displays.
    for (let i = 0; i < 12600; i++) {
      ctx.fillStyle = i % 2 ? '#e1f2ff09' : '#02071a0d';
      ctx.fillRect(rand() * 1000, TOP + rand() * 458, 1.25, 0.82);
    }
    ctx.restore();
  }

  function drawRails(ctx, left, right, bottom) {
    for (const team of [0, 1]) {
      const edge = team * 1000, dir = team ? -1 : 1, c = TEAMS[team];
      const rail = (x, y, z = 0) => {
        const p = project(edge + x * dir, y);
        return point(p.x, p.y - z * p.k);
      };
      const out = team ? right : left;
      path(ctx, [point(out, 58), rail(0, 0, 65), rail(0, 600, 15), point(out, 582)],
        null, 0, vertical(ctx, 58, 582, '#0c172a', '#122843', '#0b1629', '#182c48'));
      for (let i = 0; i < 10; i++) {
        const y = i * 60, z = 63 - i * 5;
        path(ctx, [rail(-64, y, z), rail(-28, y, z), rail(-28, y + 56, z - 5), rail(-64, y + 56, z - 5)],
          '#253953', 1.8, '#091427');
        for (let j = 0; j < 6; j++) {
          const dy = y + j * 8 + 8;
          line(ctx, rail(-57, dy, z), rail(-34, dy, z), alpha(c.main, 0.13 + j * 0.046), 2.5);
        }
      }
      for (let i = 0; i < 8; i++) {
        const y = i * 75, z = 50 - i * 4;
        path(ctx, [rail(0, y), rail(-9, y, z), rail(-9, y + 75, z - 4), rail(0, y + 75)],
          '#071225', 1.5, '#12233b');
        path(ctx, [rail(-9, y, z), rail(-29, y, z), rail(-29, y + 75, z - 4), rail(-9, y + 75, z - 4)],
          '#061224', 2.2, '#354b66');
        line(ctx, rail(-10, y + 4, z), rail(-10, y + 68, z - 4), c.main, 3.4);
        line(ctx, rail(-1, y + 2), rail(-1, y + 73), alpha(c.main, 0.8), 2.1);
        const p = rail(-2, y + 39, z / 2);
        pool(ctx, p.x, p.y, 39, 62, c.haze, 0.20);
      }
    }
    ctx.fillStyle = vertical(ctx, BOTTOM, bottom, '#273955', '#0a1326', '#071020');
    ctx.fillRect(left, BOTTOM, right - left, bottom - BOTTOM);
    line(ctx, point(left, BOTTOM), point(right, BOTTOM), '#080f21', 4);
    for (let j = -8; j < 8; j++) {
      const x = 500 + j * 125, c = TEAMS[Number(j >= 0)];
      box(ctx, x + 1, BOTTOM, 123, 36, 6, vertical(ctx, BOTTOM, BOTTOM + 36,
        '#425a73', '#1b3047', '#0c192e', '#182842'), '#030c19', 2);
      box(ctx, x + 8, BOTTOM + 6, 109, 3.2, 1.6, c.main);
      box(ctx, x + 10, BOTTOM + 16, 105, 10, 5, '#081529', '#30435a');
      for (let i = 0; i < 12; i++) {
        box(ctx, x + 15 + i * 8, BOTTOM + 18, 4, 6, 2, '#20304a');
      }
      pool(ctx, x + 63, BOTTOM + 8, 100, 22, c.haze, 0.18);
    }
  }

  function drawScoreboard(ctx, t, alive, scale) {
    const overtime = t >= 34000;
    const light = overtime ? '#ffcd63' : '#f2f9ff';
    const desc = t >= 56000 ? 'FINAL BURST' : overtime ? 'OVERDRIVE' : 'IN PLAY';
    const compact = scale < 0.62;
    box(ctx, 390, -7, 220, 67, 14, vertical(ctx, 0, 60, '#405773', '#0e1b30', '#668199'), '#030d1a', 3);
    box(ctx, 395, -4, 210, 59, 11, '#050e1d', '#203752', 2);
    for (let team = 0; team < 2; team++) {
      const x = team ? 573 : 427, c = TEAMS[team];
      box(ctx, x - 26, -10, 52, 60, 8, vertical(ctx, 0, 52, alpha(c.haze, 0.38), alpha(c.haze, 0.10)));
      box(ctx, x - 19, 47, 38, 2, 1, c.main);
      if (!compact) text(ctx, team ? 'FLARE' : 'TIDE', x, 11, 11, c.light, 800);
      text(ctx, alive[team], x, compact ? 24 : 32, compact ? 31 : 24, c.main, 800);
    }
    const seconds = Math.floor(t / 1000);
    if (!compact) text(ctx, desc, 500, 12, overtime ? 10.5 : 11.5, light, 800);
    text(ctx, Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'),
      500, compact ? 25 : 34, compact ? 30 : 22, light, 800);
  }

  // Return the first element after t. Seeking and background-tab recovery use
  // the very same path as normal playback and never replay missed effects.
  function upperBound(entries, t) {
    let lo = 0, hi = entries.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (entries[mid].t <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  function smooth(a, b, c, d, u) {
    const v = u * u;
    const p = b + 0.5 * ((c - a) * u + (2 * a - 5 * b + 4 * c - d) * v +
      (3 * b - 3 * c + d - a) * v * u);
    return clamp(p, Math.min(b, c), Math.max(b, c));
  }
  function spriteSizes(frames) {
    let current = 0;
    return frames.map(frame => {
      const alive = frame.bots.reduce((sum, bot) => sum + Number(bot.hp > 0), 0);
      // Gradually enlarge the remaining machines as the field opens up.
      const target = clamp(342 / (Math.sqrt(alive) + 0.45), 50, 139);
      current = current ? mix(current, target, 0.12) : target;
      return current;
    });
  }
  function muzzle(bot, part, mounts) {
    const [x, y] = mounts[part] || mounts.primary;
    return point(bot.x + bot.dir * (x / 512 - 0.5) * bot.size,
      bot.y + (y / 512 - 0.5) * bot.size);
  }

  // All the unit artwork is live, namespaced SVG. Recoiling a barrel moves
  // exactly that assembly and leaves its optics and other animations running.
  function positionSprite(bot, layout, t, reduced) {
    const style = bot.node.style;
    if (bot.faded) {
      if (style.display !== 'none') style.display = 'none';
      return;
    }
    if (style.display === 'none') style.display = '';
    const fade = bot.downed;
    const flash = bot.hit, recoil = bot.kick;
    const sway = reduced ? 0 : Math.sin(t * 0.011 + bot.seat) * bot.speed * 1.5;
    const tilt = reduced ? 0 : (bot.dx * 0.135 - recoil * bot.dir * 4 + sway + fade * bot.dir * 19);
    const size = bot.size / layout.unit * (1 - fade * 0.35);
    const tx = layout.left + layout.scale * (bot.x - bot.dir * recoil * bot.size * 0.03);
    const ty = layout.top + layout.scale * (bot.y + fade * bot.size * 0.13);
    style.transform = 'translate(' + tx + 'px,' + ty + 'px) rotate(' + tilt +
      'deg) scale(' + bot.dir * size + ',' + size + ') translate(-50%,-50%)';
    style.zIndex = String(Math.round(bot.foot.y * 10));
    style.opacity = String(1 - fade);
    if (bot.shieldNode && bot.displayShield !== bot.state.shield) {
      bot.displayShield = bot.state.shield;
      bot.shieldNode.style.opacity = bot.displayShield
        ? String(0.28 + 0.72 * bot.displayShield / bot.maxShield) : '0';
    }
    if (!reduced && (flash || bot.flashing)) {
      style.filter = flash ? 'brightness(' + (1 + flash * 0.9) + ')' : '';
      bot.flashing = !!flash;
    }
    if(bot.feet.length===2) {
      const phase=t*.013+bot.seat*3, stride=bot.speed*(1-fade);
      // Alternating support and swing phases. Feet shorten their stride when slowing.
      for(let i=0;i<2;i++) {
        const wave=phase+i*Math.PI, x=Math.cos(wave)*24*stride, y=-Math.max(0,Math.sin(wave))*19*stride;
        bot.feet[i].style.transform='translate('+x.toFixed(2)+'px,'+y.toFixed(2)+'px)';
      }
    }
    if (bot.firing || bot.wasFiring) {
      for (const [key, g] of bot.groups) {
        const k = bot.firing && bot.firing[key];
        if (k) {
          const strength = key === 'rail' ? 38 : key === 'rocket' ? 21 : 14;
          g.style.transform = 'translate(' + (-k * strength) + 'px,' +
            (k * (key === 'rocket' ? 14 : -4)) + 'px)';
        } else if (g.style.transform) g.style.transform = '';
      }
      bot.wasFiring = !!bot.firing;
    }
  }
  function ground(ctx, bot, t, reduced, mounts) {
    const { x, y } = bot.foot, r = bot.size * 0.43, c = bot.colour;
    ctx.save();
    ctx.globalAlpha = 1 - bot.downed;
    pool(ctx, x + r * 0.12, y + r * 0.03, r * 1.26, r * 0.59, '#000614', 0.83);
    oval(ctx, x, y, r * 0.79, r * 0.31, '#01091e66');
    oval(ctx, x, y, r * 0.86, r * 0.41, null, alpha(c.main, 0.56), 1.8);
    if (bot.focus || bot.mine) {
      const turn = reduced ? 0 : t * 0.002;
      const colour = bot.mine ? '#ffdf82' : '#fffefe';
      for (let j = 0; j < 4; j++) {
        const a = turn + j * Math.PI / 2;
        oval(ctx, x, y, r * 1.07, r * 0.53, null, colour, 2.5, a, a + 1.14);
      }
    }
    if (bot.parts.has('thruster') && !reduced) {
      const p = muzzle(bot, 'thruster', mounts);
      const plume = r * (0.18 + 0.43 * bot.speed + Math.sin(t / 34 + bot.seat) * 0.05);
      const q = point(p.x - plume * bot.dir, p.y + plume * 0.52);
      pool(ctx, p.x, p.y, r * 0.67, r * 0.53, c.haze, 0.71);
      line(ctx, p, q, alpha(c.main, 0.45), r * 0.19);
      line(ctx, p, between(p, q, 0.8), c.light, r * 0.09);
    }
    ctx.restore();
  }
  function protection(ctx, bot, t) {
    const { x, y, size, colour: c, state } = bot;
    if (!bot.parts.has('shield')) return;
    if (state.shield <= 0) {
      if (bot.shatter > 0) {
        const r = size * (0.48 + 0.16 * bot.shatter);
        for (let i = 0; i < 9; i++) {
          const a = TAU * i / 9 + bot.shatter * 0.36;
          oval(ctx, x, y, r, r * 0.96, null, alpha('#b2faff', 1 - bot.shatter),
            2.5, a, a + 0.44 * (1 - bot.shatter));
        }
      }
      return;
    }
    const energy = state.shield / bot.maxShield;
    const w = size * 0.485, h = w * 0.96;
    const a = t / 1100 + bot.seat;
    oval(ctx, x, y, w, h, alpha(c.haze, energy * 0.056), alpha(c.main, 0.25 + energy * 0.42), 1.4);
    oval(ctx, x, y, w, h, null, c.light, 2.2, a, a + 0.53);
    oval(ctx, x, y, w, h, null, c.main, 2.3, a + 2.53, a + 3.61);
    oval(ctx, x, y, w * 0.91, h * 0.91, null, '#e2ffff96', 2.6, 3.75, 4.04);
  }
  function streak(ctx, a, b, colour, width) {
    line(ctx, a, b, alpha(colour, 0.13), width * 4.8);
    line(ctx, a, b, alpha(colour, 0.64), width * 2.2);
    line(ctx, a, b, '#f8ffff', width);
  }
  function electricity(ctx, a, b, t) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const n = Math.max(4, Math.ceil(dist / 13)), pts = [a];
    for (let i = 1; i < n; i++) {
      const p = between(a, b, i / n);
      const shift = Math.sin(i * 3.76 + t * 0.036) * 6 + Math.sin(i * 6.9 - t * 0.021) * 7;
      pts.push(point(p.x - shift * dy / dist, p.y + shift * dx / dist));
    }
    pts.push(b);
    path(ctx, pts, '#9353ff55', 11);
    path(ctx, pts, '#b274ffbf', 5.1);
    path(ctx, pts, '#eef4ff', 2.1);
  }
  function rocket(ctx, a, b, u) {
    // Ballistic arc with exhaust that follows the tangent, including at descent.
    const lift = Math.min(96, (a.y + b.y) / 3, 30 + Math.hypot(b.x - a.x, b.y - a.y) * 0.19);
    function at(k) {
      return point(mix(a.x, b.x, k), mix(a.y, b.y, k) - lift * 4 * k * (1 - k));
    }
    for (let j = 1; j < 9 && u > j * 0.033; j++) {
      const q = at(u - j * 0.033);
      oval(ctx, q.x, q.y, 2 + j, 2 + j, alpha('#e7e9ff', (9 - j) * 0.028));
    }
    const p = at(u), prev = at(u - 0.02);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.y - prev.y, p.x - prev.x));
    pool(ctx, -10, 0, 25, 15, '#ff661d', 0.88);
    oval(ctx, -13, 0, 10, 3.5, '#ff9734');
    oval(ctx, -10, 0, 7.8, 1.8, '#fffbd3');
    box(ctx, -9, -5.3, 6, 10.6, 2, '#fe673a', '#421122', 0.9);
    box(ctx, -8, -4.2, 18, 8.4, 4.2, vertical(ctx, -4, 4, '#ffffff', '#d2e7fa', '#364961'), '#14203b');
    oval(ctx, 7, 0, 4, 3.4, '#ff6940');
    line(ctx, point(4, -2), point(8, -2), '#fff6d6', 1.1);
    ctx.restore();
  }
  function projectile(ctx, shot, u, t, mounts, reduced) {
    const { from, to, weapon } = shot, c = from.colour;
    if (shot.splash) return;
    const q = shot.end, a = shot.origin;
    const b = shot.missed ? point(q.x + from.dir * to.size * 0.7, q.y - to.size * 0.38) : q;
    const p = between(a, b, u);
    if (reduced) {
      line(ctx, a, b, alpha(c.main, 0.64), 2);
      return;
    }
    if (u < 0.62) {
      const fire = muzzle(from, shot.mount, mounts), k = 1 - u / 0.62;
      pool(ctx, fire.x, fire.y, 27 * k, 24 * k, c.main, 0.92);
      oval(ctx, fire.x, fire.y, 6 * k, 5 * k, '#fffff5');
      if ((weapon === 'bolt' || weapon === 'rail') && from.parts.has('scope')) {
        const r = to.size * (0.44 + 0.11 * k);
        for (let i = 0; i < 4; i++) {
          const angle = i * TAU / 4 + u;
          oval(ctx, b.x, b.y, r, r, null, alpha('#ffdf89', k), 2, angle, angle + 0.86);
        }
        const sensor = muzzle(from, 'scope', mounts);
        pool(ctx, sensor.x, sensor.y, 11, 11, '#ffe470', k);
      }
    }
    switch (weapon) {
      case 'rocket':
        rocket(ctx, a, b, u);
        break;
      case 'laser': {
        const theta = Math.atan2(b.y - a.y, b.x - a.x);
        for (const d of [-3.6, 3.6]) {
          const dx = d * Math.sin(theta), dy = -d * Math.cos(theta);
          const start = between(a, b, unit((u - 0.5) * 1.4));
          streak(ctx, point(start.x + dx, start.y + dy), point(p.x + dx, p.y + dy),
            from.team ? '#ff507c' : '#41efff', 1.6);
        }
        break;
      }
      case 'arc': {
        if (!shot.branch) electricity(ctx, a, between(a, b, unit(u * 1.75)), t);
        else if (u > 0.48) electricity(ctx, shot.branch, between(shot.branch, b, (u - 0.48) / 0.52), t + 52);
        break;
      }
      case 'pulse':
        oval(ctx, a.x, a.y, 10 + 59 * u, 9 + u * 47, null, alpha('#9baeff', 1 - u), 3);
        pool(ctx, p.x, p.y, 26, 26, '#8164ff', 0.92);
        oval(ctx, p.x, p.y, 9, 9, '#e3ceff', '#ab87ff', 3);
        oval(ctx, p.x, p.y, 14, 14, null, '#bbafff', 1.6);
        break;
      case 'drone': {
        const d = Math.sin(u * Math.PI) * 20;
        const end = point(p.x, p.y - d);
        const start = between(a, b, unit(u - 0.17));
        streak(ctx, point(start.x, start.y - Math.sin(unit(u - 0.17) * Math.PI) * 20), end, '#88ffb5', 2);
        pool(ctx, end.x, end.y, 14, 14, '#77ff9d', 0.73);
        break;
      }
      case 'rail':
        streak(ctx, between(a, b, unit(u - 0.76)), p, '#ffc55c', 3.8);
        pool(ctx, p.x, p.y, 22, 22, '#ff832f', 0.89);
        oval(ctx, p.x, p.y, 6, 6, '#fffde2');
        break;
      default:
        streak(ctx, between(a, b, unit(u - 0.20)), p, c.main, 2.7);
        pool(ctx, p.x, p.y, 15, 15, c.main, 0.85);
        oval(ctx, p.x, p.y, 4.5, 4.5, '#ffffff');
    }
  }

  function prepareEvents(sim, bots, sizes, mounts) {
    const byId = new Map(bots.map(b => [b.id, b]));
    const shots = new Map(), groups = new Map(), combined = new Map();
    const events = [];
    function anchor(bot, t) {
      const i = Math.max(0, upperBound(sim.frames, t) - 1);
      const frame = sim.frames[i].bots[bot.index];
      const p = project(frame.x, frame.y);
      const size = p.k * sizes[i];
      return { x: p.x, y: p.y - size * 0.36, size };
    }
    for (const e of sim.events) {
      const from = byId.get(e.from), to = byId.get(e.to);
      if (!from || !to) continue;
      const start = anchor(from, e.t), end = anchor(to, e.t + (e.travel || 0));
      start.dir = Math.sign(end.x - start.x) || (from.team ? -1 : 1);
      const fx = { ...e, from, to, end, start };
      const shotKey = [e.t + (e.travel || 0), from.index, to.index, e.weapon].join('/');
      if (e.type === 'shot') {
        const key = [e.t, from.index, e.weapon].join('/');
        const previous = groups.get(key);
        // One missile may have several victims. The coil arcs from its initial
        // point of contact to the secondary target, not back to the shooter.
        if (e.weapon === 'rocket' && previous) fx.splash = true;
        if (e.weapon === 'arc' && previous && e.t < 56000) fx.branch = previous.end;
        fx.mount = e.weapon === 'bolt'
          ? (!from.parts.has('laser') && from.bore++ % 2 ? 'secondary' : 'primary')
          : e.weapon;
        fx.origin = muzzle(start, fx.mount, mounts);
        groups.set(key, fx);
        shots.set(shotKey, fx);
      } else if (e.type === 'miss' && shots.has(shotKey)) {
        shots.get(shotKey).missed = true;
      } else if (e.type === 'hit') {
        const key = e.t + '/' + to.index, other = combined.get(key);
        if (other) {
          other.amount += fx.amount;
          if (fx.weapon === 'rocket') other.weapon = fx.weapon;
          continue;
        }
        combined.set(key, fx);
      } else if (e.type === 'ko') {
        to.ko = e.t;
      }
      events.push(fx);
    }
    return events;
  }

  function sparks(ctx, origin, u, radius, colour, count) {
    const { x, y } = origin;
    for (let i = 0; i < count; i++) {
      const a = i * 2.4 + radius * 0.7;
      const dx = Math.cos(a) * radius * (0.52 + (i % 5) * 0.14);
      const dy = Math.sin(a) * radius * (0.54 + (i % 3) * 0.2);
      const k = Math.sqrt(u), fall = radius * 0.43 * u * u;
      const p = point(x + dx * k, y + dy * k + fall);
      line(ctx, p, point(p.x - dx * 0.12, p.y - dy * 0.12 - fall * 0.24),
        alpha(i % 2 ? colour : '#fffad7', 1 - u), 1.3 + (i % 3) * 0.72);
    }
  }
  function callout(ctx, message, x, y, size, colour) {
    ctx.font = '800 ' + size + 'px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#081427ee';
    ctx.lineWidth = 4;
    ctx.strokeText(message, x, y);
    ctx.fillStyle = colour;
    ctx.fillText(message, x, y);
  }
  function impact(ctx, fx, elapsed, reduced, mounts, crowded) {
    const { to, end, start, weapon, amount, type } = fx;
    const { x, y, size } = end;
    const u = unit(elapsed / (type === 'ko' ? 885 : 645));
    if (u === 1) return;
    const fade = 1 - u * u;
    const label = !crowded || to.mine || to.focus;
    const font = clamp(size * 0.23, 14, 21);
    const rise = (reduced ? 0 : u * 27) + size * 0.33;
    const side = Math.sign(start.x - x) || 1;
    const p = point(x + side * size * 0.24, y - size * 0.05);
    const c = to.colour;
    ctx.save();
    ctx.globalAlpha = fade;
    switch (type) {
      case 'ko':
        if (!reduced) {
          const r = size * (0.12 + Math.sqrt(u) * 0.67);
          pool(ctx, x, y, r * 1.4, r * 1.4, '#ff8931', 1 - u);
          oval(ctx, x, y, r, r * 0.81, null, '#ffc17c', 4 * (1 - u));
          if (u < 0.42) {
            oval(ctx, x, y, r * 0.59, r * 0.59, alpha('#fff2ba', 0.87 - u * 2));
          }
          sparks(ctx, end, u, size * 0.92, '#ff8446', 16);
        }
        callout(ctx, 'KO', x, y - (reduced ? 0 : u * 17), font * 1.23, '#ffe9ae');
        break;
      case 'hit': {
        const rocketHit = weapon === 'rocket';
        if (!reduced && u < 0.76) {
          const v = u / 0.76, w = size * (rocketHit ? 0.75 : 0.43);
          const colour = weapon === 'arc' ? '#bd92ff' : '#ffb94c';
          pool(ctx, p.x, p.y, w, w, colour, 1 - v);
          sparks(ctx, p, v, w, colour, crowded ? 4 : rocketHit ? 14 : 8);
          if (rocketHit) oval(ctx, x, y, v * w, v * w * 0.74, null, alpha('#ff873d', 1 - v), 3.5);
          if (to.parts.has('armour')) {
            const plate = muzzle(to, 'armour', mounts);
            pool(ctx, plate.x, plate.y, size * 0.15, size * 0.14, '#c6e6ff', 1 - v);
          }
        }
        if (label || amount >= 33) {
          callout(ctx, '−' + amount, x + side * size * 0.32, y - rise, font,
            amount >= 33 ? '#ffbe6a' : '#fff5df');
        }
        break;
      }
      case 'heal': {
        const repair = weapon === 'repair';
        const colour = repair ? '#7dffb1' : '#7cecff';
        if (!reduced) {
          const beacon = muzzle(to, weapon, mounts);
          pool(ctx, beacon.x, beacon.y, 21, 21, colour, 0.94);
          for (let i = 0; i < 3; i++) {
            const px = x + Math.cos(i * 2.3) * size * 0.34;
            const py = y + size * (0.25 - (u + i / 3) % 1 * 0.65);
            line(ctx, point(px - 3, py), point(px + 3, py), colour, 2.4);
            line(ctx, point(px, py - 3), point(px, py + 3), colour, 2.4);
          }
        }
        if (label) callout(ctx, '+' + amount, x - size * 0.35, y - rise + (repair ? -16 : 4), font, colour);
        break;
      }
      case 'block': {
        const a = side === 1 ? 0 : Math.PI;
        oval(ctx, x, y, size * 0.48, size * 0.49, null, c.main, 6 * fade, a - 0.8, a + 0.8);
        oval(ctx, x, y, size * 0.48, size * 0.49, null, '#efffff', 2 * fade, a - 0.59, a + 0.59);
        if (!reduced) {
          const deflector = muzzle(to, 'barrier', mounts);
          pool(ctx, deflector.x, deflector.y, 15, 15, c.main, 0.87);
        }
        break;
      }
      case 'miss':
        if (label) callout(ctx, 'DODGE', x, y + size * 0.12 - u * 13, font * 0.85, '#affaff');
        break;
      case 'pulse':
        for (let i = 0; i < 3; i++) {
          oval(ctx, to.x, to.y + size * (i - 1) * 0.16, size * 0.45, size * 0.19, null,
            '#c8a8ff', 2, i + u * TAU, i + u * TAU + 4.2);
        }
        if (label) callout(ctx, 'EMP', x, y + size * 0.18, font * 0.85, '#ddbaff');
        break;
    }
    ctx.restore();
  }

  function drawLabel(ctx, bot, scale, count, bots) {
    const { x, size, state, colour } = bot;
    const special = bot.mine || bot.focus;
    const font = clamp(10.5 / scale, count > 14 ? 11.5 : 13.5, special || count <= 6 ? 25 : 18);
    const roomy = count <= 6 || (size / bot.foot.k * scale > 60 && count <= 18);
    const y = bot.foot.y + size * 0.09;
    const h = font * 1.3;
    // Keep labels out of the face of an approaching robot. Its HP bar remains
    // visible, and tapping a unit still exposes its full name and damage.
    const blocked = roomy && !special && bots.some(other => other !== bot && other.state.hp > 0 &&
      Math.abs(other.x - x) < 0.69 * size && other.y > bot.y &&
      other.y - other.size * 0.31 < y + h + 9);
    const show = special || (roomy && !blocked);
    const barWidth = clamp(size * 0.62, 33, 82);
    const full = bot.focus ? bot.name + ' · ' + state.damage + ' DMG' : bot.mine ? 'YOU' : bot.name;
    ctx.font = '800 ' + font + 'px ' + FONT;
    const max = special ? 280 : Math.max(61, size * 1.1);
    let value = full;
    if (show && ctx.measureText(full).width > max) {
      const letters = Array.from(full);
      while (letters.length > 2 && ctx.measureText(letters.join('') + '…').width > max) letters.pop();
      value = letters.join('') + '…';
    }
    const w = Math.max(barWidth + 7, show ? ctx.measureText(value).width + 14 : 0);
    const cx = clamp(x, w / 2 + 4, 996 - w / 2);
    const height = show ? h + 9 : 10;
    const top = Math.min(y - (blocked ? size * 0.07 : 0), 593 - height);
    const track = top + height - 6.7;
    const outline = bot.mine ? '#ffe391' : bot.focus ? '#ffffff' : '#91b2cc5c';
    box(ctx, cx - w / 2, top, w, height, 6, '#061122ed', outline, special ? 1.7 : 0.8);
    if (show) text(ctx, value, cx, top + h * 0.58, font, bot.mine ? '#ffe391' : '#f0faff', 800);
    box(ctx, cx - w / 2 + 3, track, w - 6, 4, 2, '#384359');
    box(ctx, cx - w / 2 + 3, track, (w - 6) * state.hp / bot.maxHp, 4, 2, colour.main);
    if (state.shield > 0) {
      box(ctx, cx - w / 2 + 3, track - 2.6, (w - 6) * state.shield / bot.maxShield, 1.8, 0.9, '#b5f4ff');
    }
  }

  function soundEffects(options) {
    let context;
    const enabled = () => typeof options.sound === 'function' ? !!options.sound() : options.sound === true;
    function unlock() {
      if (!enabled()) return;
      try {
        const Audio = root.AudioContext || root.webkitAudioContext;
        if (Audio && !context) context = new Audio();
        if (context && context.state === 'suspended') context.resume().catch(() => {});
      } catch (_) { /* Playback remains available on devices without audio. */ }
    }
    function play(fx) {
      if (!enabled()) return;
      if (!context) unlock();
      if (!context || context.state !== 'running') return;
      const ko = fx.type === 'ko';
      const tone = {
        bolt: [480, 114, 0.12], rail: [187, 43, 0.22], rocket: [134, 36, 0.26],
        laser: [990, 225, 0.145], pulse: [160, 760, 0.21], arc: [780, 72, 0.15], drone: [550, 300, 0.11]
      };
      const [f1, f2, seconds] = ko ? [155, 28, 0.34] : (tone[fx.weapon] || tone.bolt);
      const source = context.createOscillator(), volume = context.createGain();
      const at = context.currentTime;
      source.type = ko || fx.weapon === 'rocket' ? 'triangle' : 'sine';
      source.frequency.setValueAtTime(f1, at);
      source.frequency.exponentialRampToValueAtTime(f2, at + seconds);
      volume.gain.setValueAtTime(0.0001, at);
      volume.gain.exponentialRampToValueAtTime(ko ? 0.075 : 0.036, at + 0.011);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
      source.connect(volume);
      volume.connect(context.destination);
      source.start(at);
      source.stop(at + seconds + 0.01);
    }
    root.addEventListener('pointerdown', unlock);
    root.addEventListener('keydown', unlock);
    return {
      play,
      close() {
        root.removeEventListener('pointerdown', unlock);
        root.removeEventListener('keydown', unlock);
        if (context && context.state !== 'closed') context.close().catch(() => {});
      }
    };
  }

  function standings(bots, t, duration, winner, alive) {
    const totals = [0, 0];
    const ranking = bots.map(b => {
      const { damage, kills, hp, shield } = b.state;
      totals[b.team] += damage;
      return { id: b.id, name: b.name, team: b.team, seat: b.seat,
        damage, kills, hp, shield, alive: hp > 0 };
    }).sort((a, b) => b.damage - a.damage || b.kills - a.kills || a.seat - b.seat);
    ranking.forEach((row, i) => {
      row.rank = i && ranking[i - 1].damage === row.damage ? ranking[i - 1].rank : i + 1;
    });
    const done = t >= duration;
    return { t: Math.min(t, duration), duration, alive, totals, ranking, done, winner: done ? winner : null };
  }

  function readFrame(bots, frames, sizes, t, focus, reduced) {
    const i = Math.max(0, upperBound(frames, t) - 1), end = frames.length - 1;
    const a = frames[Math.max(0, i - 1)], b = frames[i];
    const c = frames[Math.min(end, i + 1)], d = frames[Math.min(end, i + 2)];
    const u = unit((t - b.t) / (c.t - b.t || 1));
    const width = mix(sizes[i], sizes[Math.min(end, i + 1)], u);
    const alive = [0, 0];
    for (const bot of bots) {
      const j = bot.index, prev = a.bots[j], state = b.bots[j], next = c.bots[j], more = d.bots[j];
      bot.state = state;
      if (state.hp > 0) alive[bot.team]++;
      bot.downed = state.hp > 0 ? 0 : reduced ? 1 : unit((t - bot.ko) / 355);
      bot.shatter = !reduced && prev.shield > 0 && state.shield === 0 ? (t - b.t) / 250 : 0;
      bot.faded = bot.downed >= 1;
      bot.hit = 0; bot.kick = 0; bot.firing = null;
      bot.focus = bot.id === focus;
      if (bot.faded) continue;
      const x = smooth(prev.x, state.x, next.x, more.x, u);
      const y = smooth(prev.y, state.y, next.y, more.y, u);
      const target = b.bots[bot.indices.get(state.target)];
      if (target && Math.abs(target.x - x) > 13) bot.dir = target.x > x ? 1 : -1;
      bot.dx = mix(state.x - prev.x, next.x - state.x, u);
      bot.speed = unit(Math.hypot(bot.dx, mix(state.y - prev.y, next.y - state.y, u)) / 20);
      bot.foot = project(x, y);
      bot.size = width * bot.foot.k;
      bot.x = bot.foot.x;
      bot.y = bot.foot.y - bot.size * 0.36 -
        (reduced ? 0 : Math.sin(t * 0.013 + bot.seat * 3) * bot.speed * bot.size * 0.016);
    }
    return alive;
  }

  function buildSprites(host, players, frame, options, reduced) {
    const indices = new Map(frame.bots.map((p, i) => [p.id, i]));
    return players.map(player => {
      const { id, seat, team } = player, parts = player.parts || [];
      const index = indices.get(id), state = frame.bots[index];
      const node = document.createElement('div');
      node.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform;display:none';
      // Only trusted artwork markup enters the DOM. Player names are canvas text.
      node.innerHTML = root.ArenaRobots.bot({ seat, team, parts }, { mini: true, still: reduced, crowded: players.length>16 && id!==options.myId });
      const svg = node.firstElementChild;
      svg.style.cssText = 'width:100%;height:100%;display:block;overflow:visible';
      const groups = Array.from(svg.querySelectorAll('[data-part]'), g => [g.getAttribute('data-part'), g]);
      const feet = reduced || players.length>16 ? [] :
        Array.from(svg.querySelectorAll('[data-foot]')).filter(node=>['far','near'].includes(node.getAttribute('data-foot')));
      const shieldNode = groups.find(([key]) => key === 'shield');
      host.appendChild(node);
      return {
        id, seat, team, parts: new Set(parts), name: String(player.name || 'Robot ' + (seat + 1)),
        mine: id === options.myId, dir: team ? -1 : 1, colour: TEAMS[team],
        node, groups, feet, shieldNode: shieldNode && shieldNode[1], index, indices, bore: 0, ko: -Infinity, state,
        maxHp: state.hp, maxShield: state.shield
      };
    });
  }

  function mount(container, players, simulation, options = {}) {
    if (!container || !root.ArenaRobots || !simulation || !simulation.frames.length) {
      throw new Error('Robot Arena needs a stage, robot artwork and a battle timeline.');
    }
    const { frames, duration, winner } = simulation;
    const reduced = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const stage = document.createElement('div');
    stage.className = 'arena-stage';
    stage.setAttribute('role', 'img');
    stage.setAttribute('aria-label', 'Tide and Flare robots in the battle arena');
    stage.style.cssText = 'position:relative;isolation:isolate;overflow:hidden;width:100%;height:100%;' +
      'aspect-ratio:5/3;border-radius:inherit;background:#071327;user-select:none;-webkit-user-select:none';
    function layer(kind) {
      const el = document.createElement(kind);
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
      stage.appendChild(el);
      return el;
    }
    const floor = layer('canvas').getContext('2d', { alpha: false });
    const under = layer('canvas').getContext('2d');
    const host = layer('div');
    host.style.isolation = 'isolate';
    const over = layer('canvas').getContext('2d');
    const bots = buildSprites(host, players, frames[0], options, reduced);
    const mounts = root.ArenaRobots.mounts, sizes = spriteSizes(frames);
    const events = prepareEvents(simulation, bots, sizes, mounts);
    const audio = soundEffects(options);
    const started = root.performance.now();
    const now = typeof options.now === 'function' ? options.now : () => root.performance.now() - started;
    let disposed = false, focus = null, frameHandle, observer, finishedAt = null;
    let layout, last = -1, notified = -Infinity, completed = false;
    container.appendChild(stage);

    function resize() {
      if (disposed) return;
      const { width, height } = stage.getBoundingClientRect();
      if (width < 1 || height < 1) return;
      const ratio = Math.min(3, Math.max(1.25, root.devicePixelRatio || 1), Math.sqrt(3000000 / (width * height)));
      if (layout && width === layout.width && height === layout.height && ratio === layout.ratio) return;
      const scale = Math.min(width / 1000, height / 600);
      const left = (width - 1000 * scale) / 2, top = (height - 600 * scale) / 2;
      const xmin = -left / scale - 2, ymin = -top / scale - 2;
      const xmax = 1000 - xmin, ymax = 600 - ymin;
      const maxSize = Math.max(...sizes);
      // Slight oversampling keeps barrel rings crisp while zooming late in a match.
      const unit = maxSize * 1.23;
      layout = { width, height, ratio, scale, left, top, xmin, ymin, xmax, ymax, unit };
      for (const ctx of [floor, under, over]) {
        ctx.canvas.width = Math.round(width * ratio);
        ctx.canvas.height = Math.round(height * ratio);
        ctx.setTransform(scale * ratio, 0, 0, scale * ratio, left * ratio, top * ratio);
        ctx.lineCap = ctx.lineJoin = 'round';
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
      }
      for (const bot of bots) {
        bot.node.style.width = bot.node.style.height = unit * scale + 'px';
      }
      drawGrandstand(floor, xmin, xmax, ymin);
      drawFloor(floor);
      drawRails(floor, xmin, xmax, ymax);
      if (last >= 0) paint(last);
    }

    function paint(t) {
      const alive = readFrame(bots, frames, sizes, t, focus, reduced);
      const count = alive[0] + alive[1];
      const first = upperBound(events, t - 890), end = upperBound(events, t);
      let sound = null;
      for (let i = first; i < end; i++) {
        const fx = events[i], age = t - fx.t;
        if (fx.t > last && age < 90 && last >= 0 && t - last < 330 &&
            (fx.type === 'ko' || fx.type === 'shot' && !sound)) sound = fx;
        if (reduced) continue;
        if (fx.type === 'hit' && age < 145) fx.to.hit = Math.max(fx.to.hit, 1 - age / 145);
        if (fx.type === 'shot' && age < 210 && !fx.splash) {
          const bot = fx.from, k = (1 - age / 210) ** 2;
          if (!bot.firing) bot.firing = {};
          bot.firing[fx.mount] = k;
          if (fx.weapon !== 'drone') bot.kick = Math.max(bot.kick, k);
        }
      }
      if (sound) audio.play(sound);
      if (layout) {
        const { xmin, ymin, xmax, ymax, scale } = layout;
        under.clearRect(xmin, ymin, xmax - xmin, ymax - ymin);
        over.clearRect(xmin, ymin, xmax - xmin, ymax - ymin);
        drawScoreboard(under, Math.min(t, duration), alive, scale);
        if (t >= 34000) {
          oval(under, 500, project(500, 300).y, 134, 113, null, '#ffb33d91', 3);
        }
        for (const bot of bots) {
          positionSprite(bot, layout, t, reduced);
          if (bot.faded) continue;
          ground(under, bot, t, reduced, mounts);
          protection(over, bot, reduced ? 0 : t);
        }
        for (let i = first; i < end; i++) {
          const fx = events[i], age = t - fx.t;
          if (fx.type === 'shot') {
            if (age < fx.travel) projectile(over, fx, age / fx.travel, t, mounts, reduced);
          } else impact(over, fx, age, reduced, mounts, count > 19);
        }
        for (const bot of bots) {
          if (bot.state.hp && !bot.mine && !bot.focus) drawLabel(over, bot, scale, count, bots);
        }
        for (const bot of bots) {
          if (bot.state.hp && (bot.mine || bot.focus)) drawLabel(over, bot, scale, count, bots);
        }
      }
      last = t;
      if (t < duration) completed = false;
      if (!completed && (t - notified >= 100 || t < notified || t >= duration)) {
        const status = standings(bots, t, duration, winner, alive);
        completed = status.done;
        notified = t;
        stage.setAttribute('aria-label', status.done
          ? (winner === 0 ? 'Tide' : 'Flare') + ' wins the robot battle.'
          : 'Battle in progress. Tide has ' + alive[0] + ' robots left. Flare has ' + alive[1] + '.');
        if (typeof options.onTick === 'function') options.onTick(status);
      }
    }
    function loop(clock) {
      if (disposed) return;
      let t = Math.max(0, Number(now()) || 0);
      if (t >= duration) {
        if (finishedAt === null) finishedAt = clock;
        t = Math.min(duration + 900, Math.max(t, duration + clock - finishedAt));
      } else finishedAt = null;
      if (t !== last) paint(t);
      if (!disposed && t < duration + 900) frameHandle = root.requestAnimationFrame(loop);
    }
    function pick(event) {
      if (!layout || disposed) return;
      const rect = stage.getBoundingClientRect();
      const x = (event.clientX - rect.left - layout.left) / layout.scale;
      const y = (event.clientY - rect.top - layout.top) / layout.scale;
      let nearest = null, best = Infinity;
      for (const bot of bots) {
        if (!bot.state.hp) continue;
        const dist = Math.hypot(x - bot.x, y - bot.y);
        if (dist < best && dist < bot.size * 0.56) { nearest = bot.id; best = dist; }
      }
      focus = nearest;
    }
    function leave(event) { if (event.pointerType !== 'touch') focus = null; }
    stage.addEventListener('pointermove', pick);
    stage.addEventListener('pointerdown', pick);
    stage.addEventListener('pointerleave', leave);
    if (root.ResizeObserver) {
      observer = new root.ResizeObserver(resize);
      observer.observe(stage);
    }
    root.addEventListener('resize', resize);
    resize();
    frameHandle = root.requestAnimationFrame(loop);
    return function cleanup() {
      if (disposed) return;
      disposed = true;
      root.cancelAnimationFrame(frameHandle);
      if (observer) observer.disconnect();
      root.removeEventListener('resize', resize);
      stage.removeEventListener('pointermove', pick);
      stage.removeEventListener('pointerdown', pick);
      stage.removeEventListener('pointerleave', leave);
      audio.close();
      stage.remove();
    };
  }
  root.ArenaView = Object.freeze({ mount, project, drawFloor, drawRails, drawGrandstand, rocket, electricity, sparks, streak });
})(typeof window !== 'undefined' ? window : globalThis);

