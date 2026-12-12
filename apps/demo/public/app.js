const $ = (selector) => document.querySelector(selector);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const SVG = 'http://www.w3.org/2000/svg';

let state;
let fanned = false;
let selected = null;
/** Unapproved text per role, kept while switching cards. */
const drafts = {};
/** While visits animate: state is not refreshed and counts come from `landed`. */
let busy = false;
let landed = null;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function api(path, body) {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

const isEdited = (post) =>
  drafts[post.role] !== undefined &&
  drafts[post.role].trim() !== (post.approved?.body ?? post.draft);

function cardState(post) {
  const edited = isEdited(post);
  if (!post.approved) return edited ? 'Draft · edited, not approved' : 'Draft · open to review';
  const visits = landed?.[post.role] ?? visitsFor(post.role);
  return `✓ Approved · sample visits: ${visits}${edited ? ' · new edits not approved' : ''}`;
}

/** Splits text on the given phrases and wraps each match. */
function markUp(text, removed, facts) {
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const all = [...removed, ...facts].sort((a, b) => b.length - a.length);
  const parts = text.split(new RegExp(`(${all.map(escape).join('|')})`, 'giu'));
  return parts.map((part, i) => {
    if (i % 2 === 0) return part;
    const gone = removed.some((r) => r.toLowerCase() === part.toLowerCase());
    return el(gone ? 'del' : 'u', { textContent: part });
  });
}

const visitsFor = (role) => state.report.find((r) => r.role === role)?.visits ?? 0;

function renderCards() {
  $('#cards').replaceChildren(
    ...state.posts.map((post, i) => {
      const text = post.approved?.body ?? post.draft;
      const button = el(
        'button',
        { type: 'button', className: 'card' },
        el('span', { className: 'role', textContent: post.role }),
        el('span', {
          className: 'who',
          textContent: `${post.person} (sample)`,
        }),
        el('span', { className: 'excerpt' }, ...markUp(text, [], state.factPhrases)),
        el('span', { className: 'state', textContent: cardState(post) }),
      );
      button.addEventListener('click', () => openEditor(post.role));
      const item = el('li', {}, button);
      item.dataset.role = post.role;
      item.style.setProperty('--i', i);
      item.classList.toggle('approved', Boolean(post.approved));
      item.classList.toggle('selected', post.role === selected);
      return item;
    }),
  );
}

/**
 * Threads run from the release card to each draft: across on wide screens, down a trunk on
 * narrow. Existing paths are moved in place, so a resize does not remove travelling dots.
 */
function drawThreads(animate = false) {
  if (!fanned) return;
  const svg = $('#threads');
  const stage = $('#stage').getBoundingClientRect();
  const release = $('#release').getBoundingClientRect();
  const narrow = matchMedia('(max-width: 760px)').matches;

  for (const [i, item] of [...$('#cards').children].entries()) {
    // Layout position, unaffected by the card's entry transform.
    const list = $('#cards').getBoundingClientRect();
    const left = list.left - stage.left + item.offsetLeft;
    const middle = list.top - stage.top + item.offsetTop + item.offsetHeight / 2;
    let d;
    if (narrow) {
      const x = 8 + i * 5;
      const top = release.bottom - stage.top;
      d = `M${x} ${top} V${middle - 14} Q${x} ${middle} ${left} ${middle}`;
    } else {
      const x = release.right - stage.left;
      const y = release.top - stage.top + (release.height * (i + 1)) / 6;
      const bend = (left - x) / 2;
      d = `M${x} ${y} C${x + bend} ${y} ${left - bend} ${middle} ${left} ${middle}`;
    }
    let path = svg.querySelector(`path[data-role="${item.dataset.role}"]`);
    if (!path) {
      path = document.createElementNS(SVG, 'path');
      path.setAttribute('pathLength', '1');
      path.dataset.role = item.dataset.role;
      path.style.setProperty('--i', i);
      path.classList.toggle('draw', animate);
      svg.append(path);
    }
    path.setAttribute('d', d);
    path.classList.toggle('lit', item.classList.contains('approved'));
  }
}

/** A dot travels from a card back to the release. A bot turns back part-way. */
function sendDot(path, bot, delay) {
  const dot = document.createElementNS(SVG, 'circle');
  dot.setAttribute('r', bot ? '6' : '5');
  dot.dataset.role = path.dataset.role;
  if (bot) dot.classList.add('bot');
  const start = performance.now() + delay;
  dot.style.opacity = '0';
  $('#threads').append(dot);

  return new Promise((done) => {
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / 1100));
      // 1 = at the card, 0 = at the release. The bot turns back at 55%.
      const along = bot ? 1 - 0.55 * Math.sin(Math.PI * t) : 1 - t;
      // Measured each frame because a resize can move the path.
      const point = path.getPointAtLength(path.getTotalLength() * along);
      dot.setAttribute('cx', point.x);
      dot.setAttribute('cy', point.y);
      dot.style.opacity = t > 0 && t < 1 ? '1' : '0';
      if (t < 1 && dot.isConnected) requestAnimationFrame(step);
      else {
        dot.remove();
        done();
      }
    };
    requestAnimationFrame(step);
  });
}

function renderReport() {
  const rows = state.report.map((r) =>
    el(
      'tr',
      {},
      el('td', { textContent: r.person }),
      el('td', { textContent: r.postId ?? 'no counted link' }),
      el('td', { textContent: r.role ? r.visits : '–' }),
      el('td', { textContent: r.opportunities }),
    ),
  );
  if (!rows.length) {
    rows.push(el('tr', {}, el('td', { colSpan: 4, textContent: 'Approve a draft to start.' })));
  }
  $('#report tbody').replaceChildren(...rows);
  $('#bots').textContent = `Bot requests redirected but not counted: ${state.botRequests}`;
}

function renderControls() {
  $('#simulate').disabled = busy || !state.posts.some((p) => p.approved);
  $('#approve').disabled = busy;
}

function render() {
  renderCards();
  renderReport();
  drawThreads();
  renderControls();
}

async function refresh() {
  if (busy) return;
  const next = await api('/api/state');
  if (busy || JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  render();
}

function showApproval(post) {
  $('#result').hidden = !post.approved;
  if (!post.approved) return;
  $('#comment').textContent = post.approved.comment;
  $('#open').href = post.approved.link;
  $('#dirty').hidden = !isEdited(post);
  const { warnings } = post.approved;
  $('#warnings').hidden = !warnings.length;
  $('#warnings').textContent =
    `The filter would remove these from the approved text. It was kept as you wrote it: ${warnings.join(', ')}`;
}

function openEditor(role) {
  selected = role;
  const post = state.posts.find((p) => p.role === role);
  $('#editor').hidden = false;
  $('#editor-title').textContent = `Review: ${role} draft for ${post.person} (sample)`;
  $('#before').replaceChildren(...markUp(post.raw, post.removed, state.factPhrases));
  $('#body').value = drafts[role] ?? post.approved?.body ?? post.draft;
  $('#error').textContent = '';
  $('#copy').textContent = 'Copy comment';
  showApproval(post);
  render();
  $('#editor-title').focus({ preventScroll: true });
  $('#editor').scrollIntoView({
    behavior: reduced.matches ? 'auto' : 'smooth',
    block: 'start',
  });
}

function fan(animate) {
  fanned = true;
  $('#stage').classList.add('fanned');
  $('#fan').disabled = true;
  drawThreads(animate);
  $('#status').textContent = 'Five drafts from one release. Open one to review it.';
}

$('#fan').addEventListener('click', () => fan(!reduced.matches));

$('#body').addEventListener('input', () => {
  drafts[selected] = $('#body').value;
  const post = state.posts.find((p) => p.role === selected);
  $('#dirty').hidden = !isEdited(post);
  renderCards();
});

$('#approve').addEventListener('click', async () => {
  try {
    const role = selected;
    await api('/api/approve', { role, text: $('#body').value });
    delete drafts[role];
    await refresh();
    const post = state.posts.find((p) => p.role === role);
    if (role === selected) {
      $('#body').value = post.approved.body;
      $('#error').textContent = '';
      showApproval(post);
    }
    renderCards();
    $('#status').textContent = `Approved. The ${role} thread is lit and has a tracked link.`;
  } catch (err) {
    $('#error').textContent = err.message;
  }
});

$('#copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#comment').textContent);
    $('#copy').textContent = 'Copied';
  } catch {
    $('#copy').textContent = 'Copy failed: select the text';
  }
});

$('#simulate').addEventListener('click', async () => {
  busy = true;
  // Snapshot the counts before the visits happen.
  landed = Object.fromEntries(state.posts.map((p) => [p.role, visitsFor(p.role)]));
  renderControls();
  let events;
  try {
    events = await api('/api/visits', {});
    if (!reduced.matches) {
      $('#stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
      const seen = {};
      await Promise.all(
        events.map(({ role, bot }) => {
          const path = $(`#threads path[data-role="${role}"]`);
          seen[role] = (seen[role] ?? 0) + 1;
          return sendDot(path, bot, seen[role] * 260).then(() => {
            if (bot) return;
            landed[role]++;
            const post = state.posts.find((p) => p.role === role);
            $(`#cards li[data-role="${role}"] .state`).textContent = cardState(post);
          });
        }),
      );
    }
  } finally {
    busy = false;
    landed = null;
    await refresh();
    renderCards();
    renderControls();
  }
  const counted = events.filter((e) => e.counted).length;
  $('#status').textContent =
    `${counted} sample visits counted. ${events.length - counted} bot requests redirected, not counted.`;
  $('#status').scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'nearest' });
});

$('#reset').addEventListener('click', async () => {
  await api('/api/reset', {});
  location.reload();
});

// Visits and form requests can happen in another tab.
addEventListener('focus', refresh);
setInterval(() => {
  if (!document.hidden) refresh();
}, 3000);
addEventListener('resize', () => drawThreads());

state = await api('/api/state');
$('#release h2').textContent =
  `${state.release.product} ${state.release.version}: ${state.release.title}`;
$('#release ul').replaceChildren(
  ...state.release.facts.map((fact) => el('li', { textContent: fact })),
);
render();
// A reload keeps the approved drafts on screen.
if (state.posts.some((p) => p.approved)) fan(false);
