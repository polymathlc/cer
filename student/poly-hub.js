// The standard dashboard needs neither game scripts nor a wallet request.
(() => {
  'use strict';
  if (!document.getElementById('pfTheme')) {
    const header = document.querySelector('.polymath-header');
    const apps = document.querySelector('nav[data-apps-view]');
    if (!header || !apps) return;
    header.insertAdjacentHTML('afterbegin',`<label class="pf-selector" hidden>
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path fill="none" stroke="currentColor" stroke-width="1.8" d="M12 2a10 10 0 1 0 0 20c2 0 3-1.5 2.3-3.2-.9-2.3.5-4.3 3.1-4.3h.8c2.7 0 3.8-1.6 3.8-4C22 6 17 2 12 2Z"/>
      <circle cx="6.5" cy="12.5" r="1.5"/><circle cx="9" cy="7.5" r="1.5"/><circle cx="14.5" cy="6.7" r="1.5"/><circle cx="18" cy="10.5" r="1.5"/>
    </svg>
    <span>Theme</span>
    <select id="pfTheme" aria-label="Change dashboard theme">
      <option value="default">Default</option>
      <option value="poly">Poly Fruits</option>
    </select>
  </label>`);
    apps.insertAdjacentHTML('afterbegin',`<section id="pfBanner" aria-labelledby="pfTitle" hidden>
      <div class="pf-copy">
        <h2 id="pfTitle">Poly <span>Fruits</span></h2>
        <p id="pfStatus" role="status"></p>
        <div class="pf-tools">
          <button id="pfLaunch" type="button" hidden>Play now <span aria-hidden="true">➜</span></button>
          <div id="pfBalance" hidden></div>
        </div>
      </div>
      <div id="pfCargo" aria-hidden="true"></div>
    </section>`);
  }
  const element = id => document.getElementById(id);
  const selector = element('pfTheme'), banner = element('pfBanner');
  const launch = element('pfLaunch'), balance = element('pfBalance');
  const status = element('pfStatus'), cargo = element('pfCargo');
  const key = 'polymath-dashboard-theme';
  const modules = new Map();
  let gate, user, active, uid, wallet, generation = 0, ticket = 0;
  let opened = false, pending = false, timer, decorated = false;

  function load(file) {
    if (modules.has(file)) return modules.get(file);
    const job = new Promise((resolve, reject) => {
      const css = file.endsWith('.css');
      const node = document.createElement(css ? 'link' : 'script');
      node.onload = resolve;
      node.onerror = () => { modules.delete(file); node.remove(); reject(new Error('Could not load the game.')); };
      if (css) { node.rel = 'stylesheet'; node.href = file + '?v=7'; }
      else node.src = file + '?v=7';
      document.head.appendChild(node);
    });
    modules.set(file, job);
    return job;
  }

  function paintWallet(next) {
    const changedFruit = wallet?.equipped !== next.equipped;
    if (wallet && !!wallet.live !== !!next.live) close();
    wallet = next;
    document.body.classList.add('pf-sailing', 'pf-ready');
    banner.classList.remove('pf-notice');
    if (!decorated) {
      const title=element('pfTitle');
      if(title)title.innerHTML=PolyArt.wordmark('banner');
      document.querySelectorAll('.app-tile:not(.is-featured)').forEach((tile, i) => {
        const token = document.createElement('span');
        token.className = 'pf-token';
        token.setAttribute('aria-hidden', 'true');
        token.innerHTML = PolyArt.icon((i * 5 + 3) % wallet.ids.length);
        tile.appendChild(token);
      });
      decorated = true;
    }
    if (changedFruit) {
      const i = wallet.equipped;
      cargo.innerHTML = [i === 22 ? 4 : 22, i, i === 23 ? 8 : 23].map(index => '<span>' + PolyArt.badge(index) + '</span>').join('');
    }
    const text = wallet.tide?.published ? (wallet.live ? 'Tidefall · Earn attacks in class and take on your teacher’s boss.' :
      'Tidefall · ' + wallet.hunt.kills + '/5 shores cleared. Answer a CER Science question between shores.') :
      wallet.lucky > 0 ? 'Top scorer! Your free lucky draw is waiting: Rare or better at twice the normal chance.' :
      wallet.hunt ? 'Daily hunt · ' + wallet.hunt.kills + '/5 defeated. Answer CER Science questions to power your attacks.' :
      'Earn ' + wallet.reward + ' Beli per correct live lesson answer.';
    if (status.textContent !== text) status.textContent = text;
    balance.textContent = wallet.balance.toLocaleString() + ' Beli';
    balance.hidden = launch.hidden = false;
    launch.firstChild.nodeValue = wallet.tide?.published ? 'Play Tidefall ' : wallet.lucky > 0 ? 'Open lucky draw ' : wallet.live ? 'Open character ' : 'Play now ';
  }

  function close() {
    if (opened) window.PolyGame.close();
    opened = false;
  }

  function reset(message, {retry = false, plain = false} = {}) {
    close();
    wallet = null;
    balance.textContent = cargo.textContent = '';
    balance.hidden = true;
    launch.hidden = !retry;
    launch.firstChild.nodeValue = retry ? 'Try again ' : 'Play now ';
    if (status.textContent !== message) status.textContent = message;
    banner.classList.toggle('pf-notice', plain);
    document.body.classList.remove('pf-ready');
    document.body.classList.toggle('pf-sailing', active && !plain);
  }

  const notices = {
    focus: 'Your teacher has paused the game. Your correct answers still count.',
    vanilla: 'This lesson is in Vanilla mode. Your correct answers still count.',
    choose: 'Choose your mode in the live lesson first.'
  };
  function account() {
    const current = window.firebase?.apps?.length && firebase.auth().currentUser;
    return current && current === user && !current.isAnonymous &&
      ['approved', 'pass', 'staff'].includes(gate?.phase) && gate.uid === current.uid ? current.uid : null;
  }
  function current(g, t) {
    return active && g === generation && t === ticket && uid && uid === account();
  }

  // No client balance or mastery writes. The teacher may have paused play
  // between a successful poll and the child opening the character screen.
  async function read(op, index) {
    const g = generation, t = ++ticket;
    await load('poly-api.js');
    if (!current(g, t)) throw new Error('Your account or theme changed.');
    const request = PolyAPI.request(op, index, wallet?.revision);
    let timeout;
    const deadline = new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error('Access check timed out.')), 20000);
    });
    const data = await Promise.race([request, deadline]).finally(() => clearTimeout(timeout));
    if (!current(g, t)) throw new Error('Your account or theme changed.');
    if (data.locked) {
      reset(notices[data.reason] || notices.focus, { plain: true });
      return null;
    }
    await load('poly-art.js');
    if (!current(g, t)) throw new Error('Your account or theme changed.');
    paintWallet(data);
    return data;
  }

  let polling;
  async function refresh(play = false) {
    if (!active || !uid || pending || document.hidden) return;
    const g = generation;
    pending = true;
    launch.disabled = true;
    try {
      if (play) await Promise.all([load('poly-game.css'), load('poly-game.js')]);
      if (g !== generation) return;
      const data = await (polling = read('view'));
      if (!data || g !== generation) return;
      if (play && !opened && !document.hidden) {
        opened = true;
        PolyGame.open({
          wallet: data, live: !!data.live,
          onClose() { opened = false; },
          async request(op, index) {
            if (pending && polling) await polling;
            if (!opened || g !== generation || pending) throw new Error('Updating your balance. Try again in a moment.');
            pending = true;
            try {
              const next = await read(op, index);
              if (!next) throw new Error('The game has paused.');
              return next;
            } finally {
              if (g === generation) pending = false;
            }
          }
        });
      } else if (opened) PolyGame.update(data);
    } catch {
      if (g === generation) reset('Could not check game access. Check your connection and try again.', {retry:true, plain:true});
    } finally {
      if (g === generation) { pending = false; polling = null; launch.disabled = false; }
    }
  }

  // A dashboard admin can test without changing the family theme. The
  // server authenticates each preview request and chooses its own test wallet.
  let testing = null;
  function validTest(test) {
    return location.hash === '#admin' && testing === test && gate?.isAdmin === true &&
      test.user === user && account() === test.user.uid;
  }
  function stopTest(test) {
    if (testing !== test) return;
    testing = null;
    if (test.open) window.PolyGame?.close();
  }
  async function testGame() {
    const note = message => {
      const node = element('pfAdminNote');
      if (node) node.textContent = message;
    };
    if (testing) return;
    if (!account() || !gate?.isAdmin || location.hash !== '#admin')
      return note('Sign in with your verified admin account.');
    const test = testing = {user, open:false};
    note('Checking admin access…');
    async function request(op, index) {
      if (!validTest(test) || op !== 'tide') throw Error('Reopen the admin preview.');
      const next = await PolyAPI.request('tide', {...index, preview:true, build:'tidefall-1'}, test.revision);
      if (!validTest(test) || next?.tide?.preview !== true) throw Error('Admin preview is unavailable.');
      test.revision = next.revision;
      return next;
    }
    try {
      await load('poly-api.js');
      const wallet = await request('tide', {op:'view'});
      await Promise.all([load('poly-game.css'), load('poly-game.js'), load('poly-art.js')]);
      if (!validTest(test)) return stopTest(test);
      test.open = true;
      note('');
      PolyGame.open({wallet, request, onClose(){ if (testing === test) testing = null; }});
    } catch (error) {
      if (testing === test) {
        stopTest(test);
        note(error?.message || 'Could not open the preview. Try again.');
      }
    }
  }
  document.addEventListener('click', event => {
    if (event.target.closest?.('#adminView #pfAdminLaunch')) testGame();
  });
  function sync() {
    if (testing && !validTest(testing)) stopTest(testing);
    const enabled = selector.value === 'poly' && location.hash !== '#admin';
    const who = enabled && account();
    if (enabled === active && who === uid) return;
    generation++;
    clearInterval(timer);
    pending = launch.disabled = false;
    active = enabled;
    uid = who;
    banner.hidden = !active;
    const checking = !!uid || (gate?.uid && !['pending', 'revoked'].includes(gate.phase));
    reset(checking ? 'Checking game access…' : 'Sign in with the same approved account you use for live lessons to collect fruits and battle.', {plain:!!checking});
    if (!active || !uid) return;
    refresh();
    timer = setInterval(() => refresh(), 12000);
  }

  try { if (localStorage.getItem(key) === 'poly') selector.value = 'poly'; } catch {}
  selector.parentElement.hidden = false;
  selector.addEventListener('change', () => {
    try { localStorage.setItem(key, selector.value); } catch {}
    sync();
  });
  launch.addEventListener('click', () => refresh(!!wallet));
  window.addEventListener('hashchange', sync);
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !wallet?.tide) close();
    else refresh();
  });
  sync();
  window.PolymathAccess?.onChange(state => { gate = state; sync(); });
  if (window.firebase?.apps?.length) firebase.auth().onAuthStateChanged(next => { user = next; sync(); });
})();
