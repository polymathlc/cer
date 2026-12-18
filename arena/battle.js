/* Robot Arena. Shared, deterministic battle rules. No network or clock access. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ArenaBattle = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Parts stack. Each additional copy raises the effect without multiplying it.
  const parts = Object.freeze([
    ['rail', 'Rail cannon', 'Hit harder with every main shot.', 'weapon'],
    ['rocket', 'Rocket pod', 'Launch a rocket that also hits nearby rivals.', 'weapon'],
    ['laser', 'Twin laser', 'Fire an extra beam every other shot.', 'weapon'],
    ['arc', 'Arc coil', 'Chain electricity through enemy robots.', 'weapon'],
    ['shield', 'Bubble shield', 'Start with an energy shield that recharges.', 'defence'],
    ['armour', 'Hull plating', 'Add extra hull strength to survive more hits.', 'defence'],
    ['repair', 'Repair beacon', 'Mend damaged hull every four seconds.', 'defence'],
    ['barrier', 'Deflector', 'Reduce damage from incoming hits.', 'defence'],
    ['drone', 'Attack drone', 'Send a drone after a weakened enemy.', 'skill'],
    ['pulse', 'EMP pulse', 'Zap a rival and weaken its next shot.', 'skill'],
    ['thruster', 'Jet pack', 'Move faster and dodge incoming fire.', 'skill'],
    ['scope', 'Target scanner', 'Land critical hits for double damage.', 'skill']
  ].map(([id, name, description, type]) => Object.freeze({ id, name, description, type })));
  const ids = new Set(parts.map(p => p.id));
  const STEP = 250;
  const MAX_PLAYERS = 48;

  // Randomness here is for reproducible gameplay only. The server chooses the seed.
  function random(seed) {
    let state = 2166136261;
    const s = String(seed);
    for (let i = 0; i < s.length; i++) state = Math.imul(state ^ s.charCodeAt(i), 16777619);
    return limit => {
      state = (state + 0x6D2B79F5) | 0;
      let x = Math.imul(state ^ (state >>> 15), state | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return Math.floor(((x ^ (x >>> 14)) >>> 0) * limit / 4294967296);
    };
  }
  function shuffle(list, rand) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
  function checkSeat(seat) {
    if (!Number.isInteger(seat) || seat < 0 || seat >= MAX_PLAYERS) throw new RangeError('Invalid robot seat');
  }

  // Orthogonal four-by-four patterns and three independent sensor fittings.
  // Every seat has a unique machine. Each group of four gets all frame and gun types.
  function starter(seat) {
    checkSeat(seat);
    const i = seat % 4, k = Math.floor(seat / 4) % 4;
    const chassis = [1, 2, 3, 0][i ^ k], gun = i ^ [0, 2, 3, 1][k], style = seat % 3;
    const name = [
      ['Nova', 'Apex', 'Echo'][style],
      ['Bolt', 'Flux', 'Ion', 'Volt'][gun],
      ['Scout', 'Ranger', 'Defender', 'Tank'][chassis]
    ].join(' ');
    return { id: seat, chassis, gun, style, name };
  }

  // Each four correct answers offer every part once. The index is zero-based.
  function offers(seed, seat, index) {
    checkSeat(seat);
    if (!Number.isSafeInteger(index) || index < 0) throw new RangeError('Invalid upgrade number');
    const rand = random('offers/' + seed + '/' + seat + '/' + Math.floor(index / 4));
    return [0, 4, 8].map(base => parts[base + shuffle([0, 1, 2, 3], rand)[index % 4]].id);
  }
  function stats(player) {
    const { chassis, gun, style } = starter(player.seat);
    const upgrades = player.parts === undefined ? [] : player.parts;
    if (!Array.isArray(upgrades)) throw new TypeError('Robot parts must be a list');
    const n = Object.create(null);
    for (const part of upgrades) {
      if (!ids.has(part)) throw new TypeError('Unknown robot part');
      n[part] = (n[part] || 0) + 1;
    }
    // A new subsystem is particularly valuable. Repeated levels still add
    // power, and every installed part reinforces the hull by at least 3 HP.
    const level = id => {
      const count = n[id] || 0;
      return 0.8 * Math.sqrt(count) + 0.2 * count;
    };
    const resist = (id, limit) => Math.min(limit, Math.round(100 * level(id) / (5.6 + level(id))));
    // All starters have 240 combined durability and 8 base damage per second.
    // Pair the faster and the heavier variants across alternating team seats.
    const interval = [8, 10, 10, 8][gun];
    const power = (id, amount) => Math.round(amount * interval / 8 * level(id));
    return {
      hp: 210 + 10 * chassis + 3 * upgrades.length + Math.round(55 * level('armour')),
      shield: 30 - 10 * chassis + Math.round(38 * level('shield')),
      damage: 2 * interval + power('rail', 4),
      speed: Math.min(156, Math.round(84 - 4 * chassis + 13 * level('thruster'))),
      cooldown: interval * STEP, style, rail: !!n.rail,
      rocket: power('rocket', 10), laser: power('laser', 7), arc: power('arc', 12),
      drone: Math.round(6 * level('drone')), pulse: power('pulse', 6),
      weaken: Math.min(85, Math.round(36 * level('pulse'))),
      repair: Math.round(7 * level('repair')), recharge: Math.round(3 * level('shield')),
      block: resist('barrier', 65),
      dodge: resist('thruster', 55),
      critical: Math.min(95, Math.round(19 * level('scope')))
    };
  }

  const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
  const distance = (a, b) => Math.round(Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2));
  const living = bot => bot.hp > 0;

  function simulate(players, seed) {
    if (!Array.isArray(players) || players.length < 2 || players.length > MAX_PLAYERS) {
      throw new RangeError('A battle needs 2 to 48 players');
    }
    const seen = new Set(), seats = new Set();
    const order = players.map(p => {
      if ((!Number.isSafeInteger(p.id) && (typeof p.id !== 'string' || !p.id)) ||
          seen.has(String(p.id)) || seats.has(p.seat) || (p.team !== 0 && p.team !== 1)) {
        throw new TypeError('Invalid player ID, team or seat');
      }
      seen.add(String(p.id));
      seats.add(p.seat);
      return { id: p.id, name: p.name, team: p.team, seat: p.seat, s: stats(p) };
    });
    // Sorting all decisions by seat also makes snapshots with a different list order equivalent.
    const bots = order.slice().sort((a, b) => a.seat - b.seat);
    const teams = [0, 1].map(i => bots.filter(b => b.team === i));
    const count = teams.map(team => team.length);
    if (!count[0] || !count[1]) throw new RangeError('Both teams need a robot');
    const rand = random('battle/' + seed);
    const bigger = Math.max(...count);
    // In an odd class, the smaller side has less concentrated fire. Factor in the
    // number of opponents still firing as each is eliminated. Cap unusual custom rosters.
    const healthScale = count.map(n => {
      if (n === bigger) return 1;
      // Small squads lose extra time when they split fire between opponents.
      const splitFire = n === 2 ? 1.06 : n === 3 ? 1.02 : 1;
      const advantage = splitFire * bigger * (bigger + 1) / (n * (n + 1)) - 1;
      // Larger teams can divide incoming fire across more defenders.
      const compensation = n >= 6 ? 0.87 : n >= 4 ? 0.94 : 1;
      return Math.min(3, 1 + advantage * compensation);
    });
    for (const team of teams) {
      // Leave room over each robot for pilot labels in the projected arena.
      const rowsPerColumn = team.length <= 12 ? 4 : team.length <= 15 ? 5 : 7;
      const columns = Math.ceil(team.length / rowsPerColumn);
      const spacing = Math.min(138, Math.floor(295 / Math.max(1, columns - 1)));
      shuffle(team.slice(), rand).forEach((b, i) => {
        const col = i % columns, row = Math.floor(i / columns);
        const rows = Math.ceil((team.length - col) / columns);
        const x = 95 + spacing * col;
        b.x = b.team ? 1000 - x : x;
        const depth = columns === 1 ? row % 2 : col / (columns - 1);
        b.range = 365 - Math.round(250 * depth);
        const rowStep = Math.min(167, 496 / Math.max(1, rows - 1));
        b.y = Math.round(300 + (row - (rows - 1) / 2) * rowStep);
        b.maxHP = b.hp = Math.round(b.s.hp * healthScale[b.team]);
        b.maxShield = b.shield = Math.round(b.s.shield * healthScale[b.team]);
        b.damage = b.kills = b.weaken = b.shots = 0;
        b.target = null;
        b.nextShot = 2 + b.s.cooldown / STEP + rand(6);
        b.nextDrone = 11 + rand(8);
        b.nextTarget = b.nextMove = 0;
        b.dx = b.dy = 0;
      });
    }

    const frames = [], events = [], pending = new Map();
    let tick = 0;
    function event(type, from, to, weapon, amount = 0, travel = 0) {
      events.push({ t: tick * STEP, type, from: from.id, to: to.id, weapon, amount, travel });
    }
    function snapshot() {
      frames.push({ t: tick * STEP, bots: order.map(b => ({
        id: b.id, x: b.x, y: b.y, hp: b.hp, shield: b.shield, damage: b.damage,
        kills: b.kills, target: b.hp && b.target && b.target.hp ? b.target.id : null
      })) });
    }

    function aim(alive, sides) {
      // Spread attackers out. When a mark falls, its opponents can immediately switch.
      for (const b of alive) b.pressure = 0;
      for (const b of alive) {
        if (b.target && b.target.hp && (tick < b.nextTarget || count[b.team] === 1)) b.target.pressure++;
        else b.target = null;
      }
      for (const b of shuffle(alive.slice(), rand)) {
        if (b.target) continue;
        let best = Infinity;
        for (const rival of sides[1 - b.team]) {
          let score = distance(b, rival) + rival.pressure * 175 + rand(210);
          if (b.s.style === 0) score += Math.abs(b.y - rival.y) / 3;
          if (b.s.style === 1) score += 110 * rival.hp / rival.maxHP;
          if (b.s.style === 2 && rival.target === b) score -= 90;
          if (score < best) { best = score; b.target = rival; }
        }
        b.target.pressure++;
        b.nextTarget = tick + 15 + rand(11);
      }
    }

    function move(alive) {
      // Accelerate into the arena, then strafe and flank. Only integer positions
      // are retained so playback does not depend on browser trigonometry.
      const gap = Math.max(Math.min(95, Math.round(470 / Math.sqrt(alive.length))),
        Math.min(138, Math.round(400 / Math.sqrt(alive.length))));
      const margin = clamp(Math.round((tick - 35) * 1.7), 0, Math.max(60, 253 - alive.length * 5));
      function confine(b) {
        b.x = clamp(Math.round(b.x), 50 + margin, 950 - margin);
        b.y = clamp(Math.round(b.y), 52 + (margin >> 2), 548 - (margin >> 2));
      }
      for (const b of alive) {
        if (tick >= b.nextMove) {
          const sign = b.team ? -1 : 1;
          const squad = alive.length > 8;
          if (tick < 12) {
            const deploy = squad ? b.range + rand(95) - 47 : Math.round(gap * 0.7) + rand(138);
            b.destX = 500 - sign * deploy;
            b.destY = (b.y * 7 + b.target.y) / 8;
          } else {
            // Strafe at a distance, sometimes crossing to the far flank.
            const flank = (b.x < b.target.x ? -1 : 1) * (rand(5) ? 1 : -1);
            const range = gap + rand(145) + (squad ? b.range / 2 : 0);
            let intercept = b.target.x + flank * range;
            if (squad && flank === -sign && tick < 48) {
              // Rear ranks cover the flanks during the opening volleys.
              intercept = (intercept + 3 * (500 - sign * b.range)) / 4;
            }
            b.destX = clamp(intercept, 65 + margin, 935 - margin);
            b.destY = clamp((b.target.y + 2 * b.y) / 3 + rand(460) - 230, 58, 542);
          }
          b.nextMove = tick + 10 + rand(9);
        }
        const sx = b.destX - b.x, sy = b.destY - b.y;
        const step = Math.min(1, b.s.speed / (4 * Math.max(1, Math.sqrt(sx * sx + sy * sy))));
        b.dx = Math.round((2 * b.dx + 3 * sx * step) / 5);
        b.dy = Math.round((2 * b.dy + 3 * sy * step) / 5);
        b.x += b.dx;
        b.y += b.dy;
        confine(b);
      }
      // Separate neighbouring robots without teleporting the entire formation.
      for (let pass = 0; pass < 5; pass++) {
        for (let i = 0; i < alive.length; i++) {
          const a = alive[i];
          for (let j = i + 1; j < alive.length; j++) {
            const b = alive[j], dx = a.x - b.x, dy = a.y - b.y;
            if (Math.abs(dx) >= gap || Math.abs(dy) >= gap) continue;
            const d = Math.max(1, distance(a, b));
            if (d >= gap) continue;
            const push = (gap - d) / (2 * d);
            const px = (dx || (dy ? 0 : 1)) * push, py = dy * push;
            a.x += px; a.y += py; b.x -= px; b.y -= py;
            confine(a); confine(b);
          }
        }
      }
    }

    function fire(from, to, weapon, amount, delay = 1) {
      // Overtime keeps defensive builds from holding up a lesson.
      const boost = tick === 224 ? 1 : 1 + Math.max(0, tick - 136) / 32 + Math.max(0, tick - 180) / 4;
      amount = Math.max(1, Math.round(amount * boost));
      event('shot', from, to, weapon, amount, delay * STEP);
      if (!pending.has(tick + delay)) pending.set(tick + delay, []);
      pending.get(tick + delay).push({ from, to, weapon, amount });
    }
    function hit({ from, to, weapon, amount }, final = false) {
      if (!to.hp) return;
      if (!final && to.s.dodge && rand(100) < to.s.dodge) {
        event('miss', from, to, weapon);
        return;
      }
      if (!final && to.s.block) {
        const prevented = Math.min(amount - 1, Math.round(amount * to.s.block / 100));
        if (prevented) event('block', from, to, weapon, prevented);
        amount -= prevented;
      }
      const absorbed = Math.min(amount, to.shield);
      const pierced = Math.min(amount - absorbed, to.hp);
      to.shield -= absorbed;
      to.hp -= pierced;
      from.damage += absorbed + pierced;
      event('hit', from, to, weapon, absorbed + pierced);
      if (!to.hp) {
        to.dx = to.dy = 0;
        count[to.team]--;
        from.kills++;
        event('ko', from, to, weapon);
      } else if (weapon === 'pulse') {
        to.weaken = Math.max(to.weaken, from.s.weaken);
        event('pulse', from, to, weapon, to.weaken);
      }
    }

    function act(b, rivals) {
      const s = b.s, to = b.target;
      if (tick % 16 === 0) {
        const hull = Math.min(b.maxHP - b.hp, Math.round(s.repair * healthScale[b.team]));
        const shield = Math.min(b.maxShield - b.shield, Math.round(s.recharge * healthScale[b.team]));
        if (hull) { b.hp += hull; event('heal', b, b, 'repair', hull); }
        if (shield) { b.shield += shield; event('heal', b, b, 'shield', shield); }
      }
      if (s.drone && tick >= b.nextDrone) {
        const weak = rivals.reduce((a, c) => {
          if (distance(c, b) > 360) return a;
          const diff = c.hp + c.shield - a.hp - a.shield;
          return diff < 0 || (diff === 0 && distance(c, b) < distance(a, b)) ? c : a;
        }, to);
        fire(b, weak, 'drone', s.drone);
        b.nextDrone = tick + 16;
      }
      if (tick < b.nextShot) return;
      b.nextShot = tick + s.cooldown / STEP;
      b.shots++;
      const crit = s.critical && rand(100) < s.critical;
      const damage = Math.round(s.damage * (crit ? 2 : 1) * (100 - b.weaken) / 100);
      b.weaken = 0;
      fire(b, to, s.rail ? 'rail' : 'bolt', damage);
      if (s.laser && b.shots % 2 === 0) fire(b, to, 'laser', s.laser);
      if (s.rocket && b.shots % 3 === 1) {
        fire(b, to, 'rocket', s.rocket, 2);
        const nearby = rivals.filter(r => r !== to && distance(r, to) <= 165)
          .sort((a, c) => distance(a, to) - distance(c, to));
        for (const other of nearby.slice(0, 2)) fire(b, other, 'rocket', Math.round(s.rocket * 0.25), 2);
      }
      if (s.arc && b.shots % 3 === 2) {
        const other = rivals.filter(r => r !== to).sort((a, c) => distance(a, to) - distance(c, to))[0];
        const split = other ? Math.round(s.arc * 0.45) : 0;
        fire(b, to, 'arc', s.arc - split);
        if (other) fire(b, other, 'arc', split);
      }
      if (s.pulse && b.shots % 4 === 3) fire(b, to, 'pulse', s.pulse);
    }

    for (; ; tick++) {
      // Simultaneous projectiles resolve in seeded order. Firing first in the
      // players array never grants initiative. Stop at the last opponent's KO.
      const impacts = pending.get(tick) || [];
      pending.delete(tick);
      for (const shot of shuffle(impacts, rand)) {
        hit(shot, tick === 225);
        if (!count[0] || !count[1]) break;
      }
      if (!count[0] || !count[1]) { snapshot(); break; }
      const alive = bots.filter(living);
      const sides = teams.map(team => team.filter(living));
      aim(alive, sides);
      if (tick) move(alive);
      if (tick < 224) {
        for (const b of alive) act(b, sides[1 - b.team]);
      } else {
        // At 56s all survivors discharge an unblockable final salvo. Each enemy
        // is covered exactly once, so even an extreme loadout finishes by 56.25s.
        pending.clear();
        for (const side of sides) {
          const rivals = sides[1 - side[0].team];
          rivals.forEach((target, i) => fire(side[i % side.length], target, 'arc', target.hp + target.shield));
        }
      }
      snapshot();
    }
    const ranking = bots.map(({ id, name, team, damage, kills, hp, shield }) =>
      ({ id, name, team, damage, kills, hp, shield })
    ).sort((a, b) => b.damage - a.damage || b.kills - a.kills);
    ranking.forEach((row, i) => {
      row.rank = i && ranking[i - 1].damage === row.damage ? ranking[i - 1].rank : i + 1;
    });
    return { duration: tick * STEP, winner: count[0] ? 0 : 1, ranking, frames, events, healthScale };
  }

  return Object.freeze({ parts, starter, offers, stats, simulate });
});

