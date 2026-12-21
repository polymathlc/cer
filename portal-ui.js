// Enhance the existing portal in place. No second route table, permissions or saved UI state.
export function mountPortal(publish) {
  if (!interfaceRelease.enabled()) return null;
  const $ = selector => document.querySelector(selector);
  const byId = id => document.getElementById(id);
  const nav = $('.sidebar-nav');
  if (!nav) return;
  function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }
  const paths = {
    search: 'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-2 6 6 6',
    home: 'M3 10l9-7 9 7v11h-7v-7h-4v7H3z',
    community: 'M3 4h15v12H9l-6 5z M7 8h7m-7 4h4m10-5v13l-3-2',
    questions: 'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1z M14 6l4 4m-4 10h7',
    papers: 'M6 2h9l5 5v14H6z M14 2v6h6m-10 4h6m-6 4h5',
    apps: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    practice: 'M20 11a8 8 0 1 1-7-7 M16 12a4 4 0 1 1-4-4 M12 12l9-9m-4 1v3h3',
    learn: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    students: 'M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM3 20q0-5 7-5t7 5m0-16q6 4 0 8m2 3q3 1 3 5',
    games: 'M8 6h8q4 0 5 6l1 5q-1 5-6-1H8q-5 6-6 1l1-5q1-6 5-6ZM6 11h4m-2-2v4m7-2h.2m2.8 2h.2',
    me: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21q0-6 8-6t8 6',
    tools: 'M3 7h9m5 0h4M3 17h4m5 0h9M17 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM12 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
    bank: 'm2 7 10-5 10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5',
    arrow: 'M5 12h14m-6-6 6 6-6 6',
    plus: 'M5 12h14M12 5v14'
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('portal-icon');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }

  // Search the live layout, even inside collapsed groups. Never clone a link,
  // keep an old user's result, or navigate directly from a page name.
  function available(item) {
    if (!nav.contains(item) || item.closest('[hidden], .nav-layout-hidden, [data-pwa-hidden], [aria-hidden="true"]')) return false;
    for (let ancestor = item; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  }
  function entries() {
    const pages = new Set();
    return [...nav.querySelectorAll('.nav-item, #consultLogBtn')].filter(item => {
      if (item.closest('#navBookmarksList') || !available(item)) return false;
      const page = item.dataset.page;
      if (page && pages.has(page)) return false;
      if (page) pages.add(page);
      return true;
    });
  }
  function label(item) {
    const copy = item.cloneNode(true);
    copy.querySelectorAll('svg,.ico,.nav-beta,.nav-star,.badge,.nav-psle-star').forEach(el => el.remove());
    return copy.textContent.trim().replace(/\s+/g, ' ');
  }
  function blocked() {
    return document.body.hasAttribute('inert') || !document.body.classList.contains('arcade-ui') ||
      [...document.querySelectorAll('.modal-overlay.active,.confirm-overlay.active,.preload-overlay.active,[aria-modal="true"]')]
        .some(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
  }
  const launch = node('button', 'portal-search');
  launch.type = 'button';
  launch.append(icon('search'), 'Find a tool', node('kbd', '', navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K'));
  launch.setAttribute('aria-haspopup', 'dialog');
  nav.before(launch);
  const dialog = node('dialog', 'portal-finder');
  dialog.setAttribute('aria-label', 'Find a tool');
  const head = node('div', 'finder-head');
  const search = node('input');
  search.type = 'search';
  search.placeholder = 'Find a page or tool…';
  search.setAttribute('aria-label', 'Find a page or tool');
  const close = node('button', '', 'Close');
  close.onclick = () => dialog.close();
  const results = node('div', 'finder-results');
  head.append(icon('search'), search, close);
  dialog.append(head, results);
  document.body.append(dialog);
  function renderMatches() {
    const words = search.value.toLowerCase().trim().split(/\s+/);
    results.replaceChildren();
    for (const item of entries()) {
      const title = label(item);
      const group = item.closest('.nav-group')?.querySelector('.nav-group-label')?.textContent || '';
      if (!title || !words.every(w => (title + ' ' + group).toLowerCase().includes(w))) continue;
      const button = node('button', '', title);
      button.append(node('small', '', group));
      button.onclick = () => {
        dialog.close();
        if (!blocked() && available(item)) item.click();
      };
      results.append(button);
    }
    if (!results.childElementCount) results.append(node('p', '', 'No match. Try a different word.'));
    results.scrollTop = 0;
  }
  launch.onclick = () => {
    if (blocked() || !launch.getClientRects().length || dialog.open) return;
    search.value = '';
    renderMatches();
    dialog.showModal();
    search.focus();
  };
  search.oninput = renderMatches;
  dialog.onclose = () => results.replaceChildren();
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('keydown', event => {
    if (event.target === search && event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      results.querySelector('button')?.click();
    }
    if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [search, ...results.querySelectorAll('button')];
    const i = buttons.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1);
    buttons[(i + buttons.length) % buttons.length].focus();
  });
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.key?.toLowerCase() !== 'k' || e.defaultPrevented || e.altKey || e.shiftKey ||
        e.target.closest?.('input,textarea,select,[contenteditable]') || $('dialog[open],.modal-overlay.active,.preload-overlay.active') ||
        !document.body.classList.contains('arcade-ui') || !launch.getClientRects().length) return;
    e.preventDefault();
    launch.click();
  });

  const shortcuts = node('nav', 'portal-shortcuts');
  shortcuts.setAttribute('aria-label', 'Quick access');
  byId('commAdminTools').before(shortcuts);
  const common = {create:'questions',bank:'bank',worksheet:'papers',tutor:'learn',quickpractice:'practice',myreport:'bank'};
  function updateMenu() {
    for (const item of nav.querySelectorAll('.nav-group-head,.nav-item[data-page="home"],.nav-item[data-page="community"]')) {
      const name = item.dataset.page || item.parentElement.dataset.group;
      const original = item.querySelector('.ico');
      if (!original || !paths[name]) continue;
      // Keep user-specified icons and the editor's original inventory intact.
      const defaults = { home:'🏠',community:'🏛️',questions:'✏️',papers:'📄',apps:'🧭',practice:'✍️',learn:'📚',students:'👥',games:'🎮',me:'👤',tools:'⚙️' };
      const useLine = defaults[name] === original.textContent.trim() && !item.closest('.nav-group-custom');
      original.classList.toggle('portal-replaced', useLine);
      const current = item.querySelector('.portal-icon');
      if (useLine && !current) original.after(icon(name));
      if (!useLine && current) current.remove();
    }
    if (dialog.open) {
      if (blocked() || !launch.getClientRects().length) dialog.close();
      else renderMatches();
    }
    const items = entries();
    const targets = Object.keys(common).map(key => items.find(item => item.dataset.page === key)).filter(Boolean);
    const signature = JSON.stringify(targets.map(item => [item.dataset.page,label(item)]));
    if (shortcuts.dataset.items === signature) return;
    shortcuts.dataset.items = signature;
    shortcuts.replaceChildren();
    for (const item of targets) {
      const key = item.dataset.page;
      const button = node('button');
      button.type = 'button';
      button.append(icon(common[key]), node('span','',label(item)), icon('arrow'));
      button.onclick = () => entries().find(el => el.dataset.page === key)?.click();
      shortcuts.append(button);
    }
  }
  let queued = false;
  function scheduleMenu() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; updateMenu(); });
  }
  const observer = new MutationObserver(scheduleMenu);
  observer.observe(nav, { subtree:true, attributes:true, attributeFilter:['hidden','style','class','aria-hidden','data-pwa-hidden'], childList:true, characterData:true });
  new MutationObserver(() => { if (dialog.open && blocked()) dialog.close(); })
    .observe(document.body, { attributes:true, attributeFilter:['inert','class'] });
  observer.observe(byId('appWrapper'), { attributes:true, attributeFilter:['style'] });
  scheduleMenu();

  // Use native disclosure controls. Moving the nodes keeps their ids, listeners,
  // field values, file inputs, permission classes and form/print handlers.
  function section(title, children, kind = '') {
    const box = node('details', 'portal-section ' + kind);
    const summary = node('summary', '', title);
    const body = node('div', 'portal-section-body');
    children[0].before(box);
    body.append(...children);
    box.append(summary, body);
    return box;
  }
  function menu(title, buttons) {
    return section(title, buttons, 'portal-menu');
  }
  // The original page is the fallback. Only move its controls after approval,
  // keeping their original event handlers, role checks and saved selections.
  const links = [...document.querySelectorAll('.lp-nav-links > a')].filter(a =>
    ['#lp-why', '#lp-features', '#lp-demo'].includes(a.getAttribute('href')));
  if (links.length) {
    const explore = section('Explore', links);
    explore.className = 'lp-explore';
  }
  for (const id of ['categorySelect', 'questionTitle', 'topicSelect']) {
    const label = byId(id).closest('.form-group')?.querySelector('label');
    if (label) label.htmlFor = id;
  }
  for (const [id, name] of [['bankSearch','Search question bank'],['vettingSearch','Search the vetting list']]) {
    byId(id).setAttribute('aria-label', name);
    byId(id).placeholder = 'Search words, "phrases", tags or #123 for a question number';
  }
  byId('practiceStudentSelect').setAttribute('aria-label','Choose a student');
  for (const select of document.querySelectorAll('#page-quickpractice .qp-level-bar > select')) {
    const label = select.previousElementSibling;
    if (label?.tagName !== 'LABEL') continue;
    label.htmlFor = select.id;
    label.textContent = label.textContent.replace(':','');
    label.append(select);
  }
  $('#page-checkq .page-header h2').textContent = 'Check Questions';
  $('#page-checkq .subtitle').textContent = 'Review the newest questions first. AI flags possible issues.';
  const help = node('details', 'cq-help');
  help.append(node('summary', '', 'How the review queue works'),
    node('p', '', 'Choose Looks fine to remove a question from the queue. Use Undo last to bring the last one back.'),
    node('p', '', 'AI checks for repeated answer choices. If a diagram or table shows all four options, the labels underneath should read (1) (2) (3) (4). You can apply that fix in one click.'));
  $('.cq-intro > h4').replaceWith(help);
  $('.cq-intro > p').remove();
  $('#page-usage .page-header h2').textContent = 'Student usage';
  $('#page-usage [onclick="openCreateStudent()"]').textContent = 'Create student account';
  $('#page-community .page-header h2').textContent = 'Community';
  $('#page-community .page-header .subtitle').textContent = 'Class updates, messages and quests.';
  byId('commFeed').previousElementSibling.textContent = 'Community feed';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#ffffff');

  function groupBankActions(container) {
    for (const actions of container.querySelectorAll('.qb-card-actions')) {
      const buttons = [...actions.querySelectorAll(':scope > .qb-action-btn')].filter(b =>
        ['Add to summary sheet', 'Add to whiteboard', 'Duplicate', 'Delete'].includes(b.title));
      if (!buttons.length) continue;
      for (const button of buttons) button.textContent = button.title;
      const more = menu('More', buttons);
      more.classList.add('qb-menu');
      const label = actions.closest('.qb-card-header')?.querySelector('.qb-card-title')?.textContent;
      more.querySelector('summary').setAttribute('aria-label', 'More actions for ' + (label || 'this question'));
      actions.append(more);
      actions.addEventListener('dblclick', e => e.stopPropagation());
    }
  }

  if (publish) {
    const controls = node('div', 'portal-release');
    const open = node('button','btn btn-outline','Publish');
    open.type = 'button';
    open.setAttribute('aria-haspopup','dialog');
    controls.append(node('span','','Private preview'), open);
    $('#page-community .page-header').append(controls);
    const confirm = node('dialog', 'portal-publish');
    const title = node('h2', '', 'Publish both updates?');
    title.id = 'portalPublishTitle';
    confirm.setAttribute('aria-labelledby', title.id);
    const status = node('p');
    status.setAttribute('role','status');
    const buttons = node('div');
    const cancel = node('button','btn btn-outline','Keep private');
    const send = node('button','btn btn-primary','Publish both apps');
    cancel.type = send.type = 'button';
    buttons.append(cancel, send);
    confirm.append(title, node('p', '', 'Everyone will see the new CER and Study Buddy interfaces the next time they open or refresh the apps. Existing permissions stay the same.'),
      node('p', '', 'Publishing ends this private preview. There is no undo button.'), status, buttons);
    document.body.append(confirm);
    open.onclick = () => { confirm.showModal(); cancel.focus(); };
    cancel.onclick = () => confirm.close();
    confirm.oncancel = event => { if (send.disabled) event.preventDefault(); };
    send.onclick = async event => {
      if (!event.isTrusted || !confirm.open || send.disabled) return;
      send.disabled = cancel.disabled = true;
      status.textContent = 'Checking permission and publishing…';
      if (await publish()) {
        controls.replaceChildren(node('span','','Both apps published'));
        confirm.close();
        confirm.remove();
      } else {
        send.disabled = cancel.disabled = false;
        status.textContent = 'Publication could not be confirmed. Refresh to check the release before trying again.';
      }
    };
  }
  // A single header row leaves the embedded app its full working area.
  // Keep its reload, topic and full-screen handlers on the original buttons.
  for (const header of document.querySelectorAll('.app-embed-page .page-header')) {
    const title = header.querySelector('h2');
    const actions = header.querySelector('.app-embed-actions');
    const subtitle = header.querySelector('.subtitle');
    if (!title || !actions || !subtitle) continue;
    const options = menu('', [subtitle, ...actions.querySelectorAll('button')]);
    title.textContent = title.textContent.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '');
    title.before(options);
    const summary = options.querySelector('summary');
    summary.title = title.textContent + ' options';
    summary.append(title);
    actions.hidden = true;
  }
  // Cards are rebuilt on each search and their buttons stop propagation.
  // Close the disclosure in capture without changing the target's action.
  document.addEventListener('click', event => {
    document.querySelectorAll('.portal-menu[open], .lp-explore[open]').forEach(box => {
      if (!box.contains(event.target) || event.target.closest('button')) box.open = false;
    });
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const box = $('.portal-menu[open], .lp-explore[open]');
    if (box) { box.open = false; box.querySelector('summary').focus(); }
  });
  const admin = section('Post an update or start a quest', [byId('commAdminTools')], 'portal-compose admin-only');
  admin.querySelector('summary').prepend(icon('plus'));
  section('Leave a message or change your avatar', [byId('commStudentBox')], 'portal-compose student-only');
  const releases = ['fpsAnnounce','tcgExpAnnounce','tcgAnnounce'].map(byId);
  const news = section('Game announcements', releases, 'portal-news');
  nav.after(news);
  function syncNews() {
    news.hidden = !releases.some(el => el.style.display !== 'none');
    if (news.hidden) news.open = false;
  }
  const notices = new MutationObserver(syncNews);
  for (const el of releases) notices.observe(el, { attributes:true, attributeFilter:['style'] });
  syncNews();

  $('.lp-explore')?.addEventListener('click', event => {
    if (event.target.closest('a')) event.currentTarget.open = false;
  });

  // Keep the existing vector icon or label instead of two symbols per button.
  for (const button of document.querySelectorAll('#page-create :is(.action-row,.add-block-row,.page-header) button')) {
    for (const child of button.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) child.textContent = child.textContent.replace(/^\s*\p{Extended_Pictographic}\uFE0F?\s*/u, ' ');
    }
  }
  for (const row of document.querySelectorAll('#page-create .action-row')) {
    const previews = [...row.querySelectorAll('button[onclick^="preview"]')];
    if (previews.length > 1) menu('Preview', previews);
  }
  menu('Import questions', ['aiBuildBtn','rapidAddBtn','rapidAddPlusBtn'].map(byId));
  const variation = section('Make a variation with AI', [byId('qcmdPanel')]);
  const field = id => byId(id).closest('.form-group');
  const settings = node('div', 'portal-settings');
  const alternate = node('div', 'portal-secondary');
  byId('questionTags').parentElement.before(alternate);
  for (const [id, title] of [['categorySelect2','Second category'],['topicSelect2','Second topic']]) {
    const label = node('label', 'form-label', title);
    label.append(byId(id));
    alternate.append(label);
  }
  $('#page-create .blocks-container').after(settings);
  settings.after(variation);
  const panels = [
    ['Topics, tags & objectives', ['questionTags','qLoChips']],
    ['Marking guide & answer key', ['questionMarkingGuide','questionAnswerKeyNote']],
    ['Annotation & syllabus', ['questionAnnotation','questionNotInSyllabus']]
  ];
  for (const [title, ids] of panels) {
    const panel = section(title, ids.map(field));
    if (ids.includes('questionTags')) panel.querySelector('.portal-section-body').prepend(alternate);
    settings.append(panel);
    const status = node('small');
    panel.querySelector('summary').append(status);
    const update = () => {
      const active = [...panel.querySelectorAll('input,textarea,select')].some(el => el.type === 'checkbox' ? el.checked : el.value.trim()) ||
        panel.querySelector('#qLoChips > :not(.qlo-empty)');
      const flags = [];
      if (panel.contains(byId('questionAnnotation')) && byId('questionAnnotation').checked) flags.push('Annotation');
      if (panel.contains(byId('questionNotInSyllabus')) && byId('questionNotInSyllabus').checked) flags.push('Out of syllabus');
      status.textContent = flags.join(' · ') || (active ? 'Set' : '');
    };
    panel.addEventListener('input', update);
    panel.addEventListener('toggle', update);
    new MutationObserver(update).observe(byId('blocksList'), { childList:true });
    new MutationObserver(update).observe(byId('qLoChips'), { childList:true });
    new MutationObserver(update).observe(byId('questionAnswerKeyImage'), { attributes:true });
    update();
  }
  const blocks = $('#page-create .blocks-container');
  const toolbar = blocks.querySelector('.add-block-row');
  section('Part numbering', [blocks.querySelector('.qpart-bar')], 'portal-numbering');
  const labelRow = node('div','portal-block-title','Question content');
  labelRow.append(node('span','','Add a block to begin'));
  blocks.prepend(labelRow);
  const extra = [...toolbar.querySelectorAll(':scope > button')].filter(button =>
    !/addBlock\('(text|answer|plainanswer|image)'\)/.test(button.getAttribute('onclick')));
  toolbar.append(menu('More blocks', extra));
  const bank = $('#page-bank .filter-bar');
  const filters = section('More filters', ['bankFilterCategory','bankFilterLevel','bankFilterSource','bankFilterTag','bankFilterDifficulty'].map(byId), 'filter-bar');
  const filterCount = node('small');
  filters.querySelector('summary').append(filterCount);
  const updateCount = () => {
    const count = [...filters.querySelectorAll('select')].filter(select => select.selectedIndex > 0).length;
    filterCount.textContent = count ? String(count) : '';
  };
  filters.addEventListener('change', updateCount);
  new MutationObserver(updateCount).observe(filters.querySelector('.portal-section-body'), {childList:true,subtree:true});
  bank.after(filters);
  const ai = section('Search with AI', [$('#page-bank .ai-search-card')]);
  filters.after(ai);
  const tools = section('Review, tag & print questions', [byId('bankUsageBtn'), bank.querySelector('[onclick="openBulkTags()"]'), byId('akcBankBar'), byId('qbToolsBar')], 'portal-bulk');
  ai.after(tools);
  const row = node('div','portal-options');
  bank.after(row);
  row.append(filters,ai,tools);
  // A search can be started by the assistant while this page is closed.
  // Keep active constraints visible even after the user folds the controls.
  const activeAI = node('small');
  ai.querySelector('summary').append(activeAI);
  const activeBulk = node('small');
  tools.querySelector('summary').append(activeBulk);
  const updateTools = () => {
    activeAI.textContent = byId('bankAiClearBtn').style.display !== 'none' ? 'Active' : '';
    activeBulk.textContent = $('#qbToolsBar .tl-count.on') ? 'Filtered' : '';
    updateCount();
  };
  new MutationObserver(updateTools).observe(byId('qbToolsBar'), {childList:true});
  new MutationObserver(updateTools).observe(byId('bankAiClearBtn'), {attributes:true});
  updateTools();
  const vet = byId('vetToolsBar');
  const vetTools = section('Review, fix & print questions', [vet, byId('vetDeleteAllBtn')], 'portal-bulk');
  const vetStatus = node('small');
  vetTools.querySelector('summary').append(vetStatus);
  function updateVetting() {
    vetStatus.textContent = vet.querySelector('.tl-count.on') ? 'Filtered' : '';
  }
  new MutationObserver(updateVetting).observe(vet, {childList:true});
  updateVetting();
  const usage = $('#page-usage .page-header');
  const games = menu('Game adjustments', [...usage.querySelectorAll('[onclick^="adminResetGameCredits"],[onclick^="adminClawbackDuelPoints"]')]);
  games.parentElement.append(games);
  const actions = $('#page-worksheet .ws-actions-bar');
  const more = menu('More actions', ['wsSummaryBtn','wsSyllabusBtn','wsPracticeBtn','wsFibPracticeBtn'].map(byId));
  actions.firstElementChild.append(more);
  const extras = actions.nextElementSibling;
  const artwork = byId('wsArtworkCount')?.closest('button')?.parentElement || byId('wsTitle').nextElementSibling;
  const options = section('Layout, artwork & answer options', [artwork,extras], 'portal-print-options');
  actions.after(options);

  // Anchor each dropdown to an edge that leaves room on narrow desktops.
  document.addEventListener('toggle', e => {
    const box = e.target;
    if (!box.matches('.portal-menu[open]')) return;
    const panel = box.querySelector('.portal-section-body');
    panel.style.left = panel.style.right = panel.style.top = panel.style.bottom = '';
    if (getComputedStyle(panel).position !== 'absolute') return;
    if (panel.getBoundingClientRect().left < 8) {
      panel.style.left = '0';
      panel.style.right = 'auto';
    }
    if (panel.getBoundingClientRect().bottom > innerHeight && box.getBoundingClientRect().top > panel.offsetHeight + 12) {
      panel.style.top = 'auto';
      panel.style.bottom = 'calc(100% + 6px)';
    }
  }, true);
  return { groupBankActions };
}
