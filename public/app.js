// Cliente do VIRA!
const $ = id => document.getElementById(id);
const GLYPH = { skip: '⊘', rev: '⇄', d2: '+2', wild: '★', w4: '+4' };
const COLOR_NAMES = { r: 'Vermelho', b: 'Azul', g: 'Verde', y: 'Amarelo' };

const TEAM = ['A', 'B', 'C'];
const RULE_DEFS = [
  { group: 'Jogadas' },
  { k: 'multiPlay', t: 'Várias cartas iguais de uma vez', d: 'Jogue juntas as cartas do mesmo valor (ex.: dois 5, três +2). Clique na primeira e depois nas outras.' },
  { k: 'jumpIn', t: 'Cortar a vez', d: 'Tem uma carta idêntica (cor e valor) à da mesa? Jogue mesmo fora da sua vez.' },
  { k: 'sevenZero', t: '7 troca, 0 gira', d: 'Jogou 7: troca de mão com quem quiser. Jogou 0: todas as mãos passam adiante.' },
  { k: 'drawUntilPlay', t: 'Comprar até poder jogar', d: 'Ao comprar, continua comprando até sair uma carta que sirva.' },
  { group: 'Acumular e rebater' },
  { k: 'stackD2', t: '+2 em cima de +2', d: 'Rebata um +2 com outro +2; o total acumula para o próximo.' },
  { k: 'stackW4onD2', t: 'Rebater +2 com +4', d: 'Recebeu +2? Jogue um Curinga +4 e passe tudo adiante.' },
  { k: 'stackW4', t: '+4 em cima de +4', d: 'Rebata um +4 com outro +4.' },
  { k: 'stackD2onW4', t: 'Rebater +4 com +2', d: 'Rebata um +4 com um +2 da cor escolhida.' },
  { group: 'Partida' },
  { k: 'handSize', t: 'Cartas iniciais', sel: [5, 7, 10] },
  { k: 'turnSeconds', t: 'Tempo por jogada', sel: [20, 40, 60, 90], unit: ' s' },
];

let session = JSON.parse(localStorage.getItem('vira-session') || 'null');
let state = null;
let armed = false;
let selection = [];       // ids das cartas selecionadas (jogada múltipla)
let pendingPlay = null;   // { cards, color } aguardando cor/alvo
let lastSeq = 0;
let prevHand = new Set();
let clockSkew = 0;
let failCount = 0;
let wasMyTurn = false;

// ---------- utilidades ----------
async function api(path, body) {
  const r = await fetch('/api/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Erro de conexão.');
  return data;
}
function act(type, extra = {}) {
  if (!session) return;
  return api('act', { code: session.code, pid: session.pid, type, ...extra })
    .then(r => { if (r && r.view && session) render(r.view); return r; })
    .catch(e => toast(e.message, true));
}
let toastTimer;
function toast(msg, err = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast'), 2600);
}
function shout(text) {
  const s = $('shout');
  s.textContent = text;
  s.classList.remove('go'); void s.offsetWidth; s.classList.add('go');
}
function show(screen) {
  for (const id of ['home', 'lobby', 'table']) $(id).classList.toggle('hidden', id !== screen);
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function saveSession(s) {
  session = s;
  if (s) localStorage.setItem('vira-session', JSON.stringify(s));
  else localStorage.removeItem('vira-session');
}
function playerName() {
  const n = $('name').value.trim();
  localStorage.setItem('vira-name', n);
  return n || 'Jogador';
}
function savedRules() {
  return JSON.parse(localStorage.getItem('vira-rules') || 'null') || undefined;
}

function cardEl(card) {
  const el = document.createElement('button');
  el.className = `card c-${card.c}`;
  el.dataset.id = card.id;
  const g = GLYPH[card.v] || card.v;
  const corner = card.v === 'wild' ? '★' : g;
  el.innerHTML = card.c === 'w'
    ? `<span class="corner tl">${corner}</span><span class="glyph"><b>${g}</b></span><span class="corner br">${corner}</span>`
    : `<span class="corner tl">${g}</span><span class="glyph">${g}</span><span class="corner br">${g}</span>`;
  el.setAttribute('aria-label', describe(card));
  return el;
}
const handSort = (a, b) => (a.c + a.v).localeCompare(b.c + b.v, 'pt', { numeric: true });
const teamTag = p => `<span class="team-tag t${p.team}">${TEAM[p.team] || '?'}</span>`;
const teamsOn = s => !!(s && s.rules.teams && s.phase !== 'lobby' && s.players.length >= 4);
const mateOf = (s, pid) => {
  if (!teamsOn(s)) return null;
  const p = s.players.find(x => x.id === pid);
  return p ? s.players.find(x => x.id !== pid && x.team === p.team) || null : null;
};
function describe(card) {
  const names = { skip: 'Pula', rev: 'Inverte', d2: 'Mais dois', wild: 'Curinga', w4: 'Curinga mais quatro' };
  const v = names[card.v] || card.v;
  return card.c === 'w' ? v : `${v} ${COLOR_NAMES[card.c]}`;
}

// ---------- regras (espelho do servidor) ----------
function stackable(card, s) {
  const r = s.rules;
  if (s.pendingType === 'd2') return (card.v === 'd2' && r.stackD2) || (card.v === 'w4' && r.stackW4onD2);
  if (s.pendingType === 'w4') return (card.v === 'w4' && r.stackW4) || (card.v === 'd2' && r.stackD2onW4 && card.c === s.color);
  return false;
}
function canPlay(card, s) {
  if (s.pending) return stackable(card, s);
  return card.c === 'w' || card.c === s.color || card.v === s.top.v;
}
function canJumpIn(card, s) {
  return s.rules.jumpIn && s.phase === 'playing' && !s.pending && s.top.c !== 'w' && card.c === s.top.c && card.v === s.top.v;
}

// ---------- conexão (consulta a sala periodicamente) ----------
let pollTimer = null;
let pollGen = 0;
function connect() {
  stopPolling();
  failCount = 0;
  const gen = ++pollGen;
  const loop = async () => {
    if (gen !== pollGen || !session) return;
    try {
      const r = await fetch('/api/poll', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: session.code, pid: session.pid }),
      });
      const data = await r.json().catch(() => ({}));
      if (gen !== pollGen) return;
      if (r.status === 404) return roomGone(data.error);
      if (r.ok) { failCount = 0; render(data); }
      else failCount++;
    } catch { failCount++; }
    if (failCount === 4) toast('Conexão instável… tentando de novo.', true);
    const delay = document.hidden ? 4000 : failCount ? 2500 : 1000;
    pollTimer = setTimeout(loop, delay);
  };
  loop();
}
function stopPolling() { pollGen++; clearTimeout(pollTimer); }
function roomGone(msg) {
  stopPolling();
  saveSession(null);
  state = null; lastSeq = 0; prevHand = new Set();
  resetTableFx();
  history.replaceState(null, '', '/');
  show('home');
  toast(msg || 'A sala não existe mais.', true);
}
// ao voltar para a aba, atualiza na hora
document.addEventListener('visibilitychange', () => { if (!document.hidden && session && state) connect(); });

// ---------- renderização ----------
const AV_COLORS = ['#e8553f', '#2f7fe0', '#2ea36a', '#c98a00', '#8e5bd8', '#d14d8b', '#0f9aa8', '#6a7f2a'];
function avatar(p) {
  let h = 7;
  for (const ch of p.id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const col = AV_COLORS[Math.abs(h) % AV_COLORS.length];
  const letter = p.isBot ? '🤖' : esc((p.name.trim()[0] || '?').toUpperCase());
  return `<span class="avatar" style="--av:${col}">${letter}</span>`;
}
const pileRot = card => ((card.id * 37) % 16) - 8;

// estado das animações
let hiddenHand = new Set();   // cartas da minha mão aguardando a animação chegar
let pileShown = new Set();    // cartas já desenhadas na pilha
let incomingPile = new Set(); // cartas voando para a pilha
let animChain = Promise.resolve();
let animPending = 0;
let endTimer = null;

function enqueue(fn) {
  animPending++;
  animChain = animChain
    .then(fn)
    .catch(e => console.warn('animação', e))
    .then(() => { animPending--; if (!animPending) afterAnims(); });
}

function afterAnims() {
  // garante que nada fique escondido se alguma animação falhar
  for (const id of [...hiddenHand]) reveal(id);
  incomingPile.clear();
  if (state && state.top && !pileShown.has(state.top.id)) pushPile(state.top, false);
  if (state) setTableColor(state.color);
  maybeShowEnd();
}

function resetTableFx() {
  hiddenHand.clear(); pileShown.clear(); incomingPile.clear();
  $('pile').querySelectorAll('.card').forEach(c => c.remove());
}

function pushPile(card, fresh, color = state && state.color) {
  const pile = $('pile');
  const el = cardEl(card);
  // curinga na mesa assume a cor escolhida
  if (card.c === 'w' && color) el.classList.add('chosen', 'chosen-' + color);
  el.tabIndex = -1;
  el.style.transform = `rotate(${pileRot(card)}deg)`;
  pile.appendChild(el);
  pileShown.add(card.id);
  incomingPile.delete(card.id);
  const cards = pile.querySelectorAll('.card');
  for (let i = 0; i < cards.length - 5; i++) cards[i].remove();
  if (fresh) el.animate([{ transform: `rotate(${pileRot(card)}deg) scale(1.12)` }, { transform: `rotate(${pileRot(card)}deg) scale(1)` }], { duration: 220, easing: 'ease-out' });
}

function setTableColor(c) {
  if (!c) return;
  $('colorDot').style.setProperty('--cc', `var(--${c})`);
  document.querySelector('.center').style.setProperty('--cur', `var(--${c})`);
}

function reveal(id) {
  hiddenHand.delete(id);
  const el = document.querySelector(`#hand .card[data-id="${id}"]`);
  if (!el) return;
  el.style.visibility = '';
  el.classList.add('reveal');
  setTimeout(() => el.classList.remove('reveal'), 400);
}

const rectOf = el => el ? el.getBoundingClientRect() : null;
function seatRect(pid) {
  if (state && pid === state.you) {
    const r = $('hand').getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height * 0.6;
    return { left: cx - 10, top: cy - 10, width: 20, height: 20 };
  }
  return rectOf(document.querySelector(`.opp[data-pid="${pid}"]`)) || rectOf($('opponents'));
}
const handCardRect = id => rectOf(document.querySelector(`#hand .card[data-id="${id}"]`)) || seatRect(state.you);
const seatEl = pid => (state && pid === state.you) ? $('hand') : document.querySelector(`.opp[data-pid="${pid}"]`);
const nameOf = (s, pid) => { const p = s.players.find(x => x.id === pid); return p ? (p.id === s.you ? 'Você' : p.name) : 'Alguém'; };

function render(s) {
  if (state && s.code === state.code && s.rev < state.rev) return; // resposta atrasada
  const prev = state;
  state = s;
  clockSkew = s.now - Date.now();
  history.replaceState(null, '', '?sala=' + s.code);
  if (s.phase === 'lobby') {
    $('endModal').classList.add('hidden');
    document.body.classList.remove('in-game');
    renderLobby(s);
    show('lobby');
    resetTableFx(); prevHand = new Set(); selection = []; lastSeq = s.seq || 0;
    return;
  }
  document.body.classList.add('in-game');
  const firstLoad = !prev || prev.code !== s.code;
  if (s.phase !== 'ended') $('endModal').classList.add('hidden');
  const fresh = (s.events || []).filter(e => e.seq > lastSeq);
  lastSeq = Math.max(lastSeq, s.seq || 0);

  // posições das minhas cartas antes de redesenhar (para animar a saída delas)
  const handRects = new Map();
  document.querySelectorAll('#hand .card').forEach(el => handRects.set(Number(el.dataset.id), el.getBoundingClientRect()));

  const canAnimate = !firstLoad && !document.hidden && fresh.length && animPending < 6 && fresh.length < 30;
  if (firstLoad || (!canAnimate && fresh.some(e => e.type === 'deal'))) resetTableFx();
  if (canAnimate) planEvents(fresh, s, handRects);

  show('table');
  renderTable(s);

  const myTurn = s.turn === s.you && s.phase === 'playing';
  if (myTurn && !wasMyTurn) {
    const go = () => { FX.sound('turn'); if (navigator.vibrate) navigator.vibrate(s.pending ? [60, 60, 60] : 40); };
    canAnimate ? enqueue(go) : go();
  }
  wasMyTurn = myTurn;
  if (!animPending) afterAnims();
}

// Transforma os eventos do servidor em animações, na ordem em que aconteceram.
function planEvents(events, s, handRects) {
  const me = s.you;
  const pool = s.hand.map(c => c.id).filter(id => !prevHand.has(id)); // cartas novas na minha mão
  const take = n => { const ids = pool.splice(0, n); ids.forEach(id => hiddenHand.add(id)); return ids; };
  const card = id => s.hand.find(c => c.id === id);

  for (const e of events) {
    switch (e.type) {
      case 'deal': {
        // ids de carta se repetem entre rodadas: na distribuição, a mão inteira é nova
        pool.length = 0;
        const mine = s.hand.map(c => c.id).slice(0, e.n);
        mine.forEach(id => hiddenHand.add(id));
        incomingPile.add(e.top.id);
        enqueue(() => animDeal(e, mine.map(card)));
        break;
      }
      case 'play':
        e.cards.forEach(c => incomingPile.add(c.id));
        enqueue(() => animPlay(e, s, handRects));
        break;
      case 'draw':
      case 'penalty': {
        const mine = e.pid === me ? take(e.count) : [];
        enqueue(() => animDraw(e, s, mine.map(card)));
        break;
      }
      case 'swap': {
        const mine = (e.a === me || e.b === me) ? take(pool.length) : [];
        enqueue(() => animSwap(e, s, mine));
        break;
      }
      case 'rotate': {
        const mine = take(pool.length);
        enqueue(() => animRotate(e, s, mine));
        break;
      }
      case 'stack':
        enqueue(async () => {
          FX.stamp(seatRect(e.pid), `+${e.total}`, 'bad'); FX.sound('bad'); FX.shake(seatEl(e.pid));
          await FX.wait(420);
        });
        break;
      case 'skip':
        enqueue(async () => {
          for (const pid of e.pids) { FX.stamp(seatRect(pid), '⊘', 'skip'); FX.shake(seatEl(pid)); FX.sound('skip'); await FX.wait(260); }
          await FX.wait(200);
        });
        break;
      case 'reverse':
        enqueue(async () => {
          const ring = $('dirRing');
          ring.classList.remove('flip'); void ring.offsetWidth; ring.classList.add('flip');
          FX.stamp(rectOf(document.querySelector('.center')), '⇄', 'good');
          FX.sound('reverse');
          await FX.wait(500);
        });
        break;
      case 'vira':
        enqueue(async () => { shout('VIRA!'); FX.sound('vira'); FX.shake(seatEl(e.pid)); await FX.wait(500); });
        break;
      case 'pass':
        enqueue(async () => { FX.stamp(seatRect(e.pid), 'passou', 'small'); await FX.wait(150); });
        break;
      case 'shuffle':
        enqueue(async () => {
          $('deck').animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-8deg)' }, { transform: 'rotate(8deg)' }, { transform: 'rotate(0)' }], { duration: 450 });
          FX.sound('shuffle'); toast('Monte reembaralhado 🔀'); await FX.wait(450);
        });
        break;
      case 'win':
        enqueue(async () => {
          await FX.wait(250);
          const mine = e.pid === me || e.mate === me;
          shout(mine ? (e.mate ? 'Vocês venceram!' : 'Você venceu!') : '🏆');
          if (!mine) toast(e.mate ? `Dupla ${nameOf(s, e.pid)} e ${nameOf(s, e.mate)} venceu!` : `${nameOf(s, e.pid)} venceu a rodada!`);
          FX.confetti();
          FX.sound(mine ? 'win' : 'lose');
          await FX.wait(900);
        });
        break;
    }
  }
}

async function animDeal(e, myCards) {
  $('pile').querySelectorAll('.card').forEach(c => c.remove());
  pileShown.clear();
  const deck = rectOf($('deck'));
  const total = e.n * e.order.length;
  const stagger = Math.max(30, Math.min(90, 1800 / total));
  const flights = [];
  let i = 0;
  for (let k = 0; k < e.n; k++) {
    for (const pid of e.order) {
      const delay = i++ * stagger;
      setTimeout(() => FX.sound('deal'), delay);
      if (pid === state.you) {
        const c = myCards[k];
        if (!c) continue;
        flights.push(FX.fly({ from: deck, to: handCardRect(c.id), face: cardEl(c), flip: true, delay, dur: 420, endRot: 0 }).then(() => reveal(c.id)));
      } else {
        flights.push(FX.fly({ from: deck, to: seatRect(pid), delay, dur: 380, scaleTo: 0.45 }));
      }
    }
  }
  await Promise.all(flights);
  await FX.fly({ from: deck, to: rectOf($('pile')), face: cardEl(e.top), flip: true, dur: 480, endRot: pileRot(e.top) });
  pushPile(e.top, true);
  setTableColor(e.top.c);
  FX.sound('card');
  shout('Valendo!');
  await FX.wait(300);
}

async function animPlay(e, s, handRects) {
  const mine = e.pid === s.you;
  const pile = rectOf($('pile'));
  await Promise.all(e.cards.map((c, i) => {
    const from = mine ? (handRects.get(c.id) || seatRect(s.you)) : seatRect(e.pid);
    return FX.fly({ from, to: pile, face: cardEl(c), flip: !mine, delay: i * 160, dur: 440, endRot: pileRot(c) })
      .then(() => { pushPile(c, true, e.color); FX.sound('card'); });
  }));
  const last = e.cards[e.cards.length - 1];
  setTableColor(e.color);
  if (last.c === 'w') { FX.ripple(pile, `var(--${e.color})`); FX.sound('wild'); }
  if (e.jump) shout('⚡ Cortou!');
  else if (last.v === 'd2' || last.v === 'w4') {
    const sum = e.cards.reduce((t, c) => t + (c.v === 'd2' ? 2 : 4), 0);
    shout(`+${sum}`);
  } else if (e.cards.length > 1) shout(`×${e.cards.length}`);
  await FX.wait(e.cards.length > 1 || last.c === 'w' ? 350 : 180);
}

async function animDraw(e, s, myCards) {
  const deck = rectOf($('deck'));
  const bad = e.type === 'penalty';
  if (bad) {
    FX.stamp(seatRect(e.pid), `+${e.count}`, 'bad');
    FX.shake(seatEl(e.pid));
    FX.sound('bad');
    if (e.reason === 'vira') toast(`${nameOf(s, e.pid)} esqueceu de gritar VIRA! (+2)`);
  }
  const n = e.pid === s.you ? myCards.length : Math.min(e.count, 10);
  const stagger = Math.max(70, Math.min(140, 900 / Math.max(n, 1)));
  const flights = [];
  for (let i = 0; i < n; i++) {
    const delay = i * stagger;
    setTimeout(() => FX.sound('draw'), delay);
    const glow = bad ? 'rgba(255,70,50,.85)' : null;
    if (e.pid === s.you) {
      const c = myCards[i];
      flights.push(FX.fly({ from: deck, to: handCardRect(c.id), face: cardEl(c), flip: true, delay, dur: 480, glow }).then(() => reveal(c.id)));
    } else {
      flights.push(FX.fly({ from: deck, to: seatRect(e.pid), delay, dur: 420, scaleTo: 0.45, glow }));
    }
  }
  await Promise.all(flights);
}

async function animSwap(e, s, myIds) {
  const ra = seatRect(e.a), rb = seatRect(e.b);
  toast(`🔄 ${nameOf(s, e.a)} trocou de mão com ${nameOf(s, e.b)}!`);
  FX.sound('swap');
  const flights = [];
  for (let i = 0; i < 6; i++) {
    flights.push(FX.fly({ from: ra, to: rb, delay: i * 70, dur: 650, arc: -110, scaleTo: 0.6 }));
    flights.push(FX.fly({ from: rb, to: ra, delay: i * 70, dur: 650, arc: 110, scaleTo: 0.6 }));
  }
  await Promise.all(flights);
  myIds.forEach((id, i) => setTimeout(() => reveal(id), i * 50));
  await FX.wait(200);
}

async function animRotate(e, s, myIds) {
  toast('🔄 Todas as mãos giraram!');
  FX.sound('swap');
  const n = e.order.length;
  const flights = [];
  e.order.forEach((pid, i) => {
    const to = e.order[(((i + e.dir) % n) + n) % n];
    const ra = seatRect(pid), rb = seatRect(to);
    for (let k = 0; k < 4; k++) flights.push(FX.fly({ from: ra, to: rb, delay: k * 80, dur: 650, arc: -90, scaleTo: 0.6 }));
  });
  await Promise.all(flights);
  myIds.forEach((id, i) => setTimeout(() => reveal(id), i * 50));
  await FX.wait(200);
}

function renderLobby(s) {
  const isHost = s.you === s.hostId;
  $('lobbyCode').textContent = s.code;
  $('shareLink').value = `${location.origin}/?sala=${s.code}`;
  const teams = !!s.rules.teams;
  const n = s.players.length;
  const list = teams ? [...s.players].sort((a, b) => a.team - b.team) : s.players;
  $('lobbyPlayers').innerHTML = list.map(p => {
    const canTeam = isHost || p.id === s.you;
    const chip = teams ? `<button class="team-chip t${p.team}" data-team-of="${p.id}" ${canTeam ? '' : 'disabled'} title="${canTeam ? 'Trocar de dupla' : ''}">Dupla ${TEAM[p.team]}${canTeam ? ' ⇄' : ''}</button>` : '';
    return `
    <li class="${teams ? 't' + p.team : ''}">${avatar(p)} <b>${esc(p.name)}</b>${p.id === s.you ? ' <span class="muted">(você)</span>' : ''}
      <span class="tagp">${p.id === s.hostId ? '👑 anfitrião' : p.isBot ? 'robô' : p.connected ? '' : 'desconectado'}</span>
      ${chip}
      ${isHost && p.id !== s.you ? `<button class="x" data-kick="${p.id}" title="Remover">✕</button>` : ''}
    </li>`;
  }).join('');
  const hint = $('teamHint');
  hint.classList.toggle('hidden', !teams);
  if (teams) {
    const ok = n === 4 || n === 6;
    const counts = [0, 0, 0];
    s.players.forEach(p => counts[p.team]++);
    const balanced = ok && counts.slice(0, n / 2).every(c => c === 2);
    hint.classList.toggle('warn', !ok);
    hint.innerHTML = !ok
      ? `👥 Duplas precisam de <b>4 ou 6 jogadores</b> (agora: ${n}).`
      : `👥 Parceiros sentam frente a frente e veem a mão um do outro. Toque em “Dupla” para trocar.${balanced ? '' : ' As duplas serão equilibradas ao começar.'}`;
  }
  $('hostControls').classList.toggle('hidden', !isHost);
  $('waitHost').classList.toggle('hidden', isHost);
  $('btnAddBot').disabled = s.players.length >= 6;
  $('btnStart').disabled = n < 2 || (teams && n !== 4 && n !== 6);
  paintMode($('lobbyMode'), teams, isHost);
  renderRulesForm(s, isHost);
}

// ---------- modo de jogo (cada um por si / duplas) ----------
function paintMode(box, teams, enabled = true) {
  box.querySelectorAll('button').forEach(b => {
    const on = (b.dataset.mode === 'teams') === teams;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on);
    b.disabled = !enabled;
  });
}
let homeTeams = localStorage.getItem('vira-mode') === 'teams';
function setHomeMode(teams) {
  homeTeams = teams;
  localStorage.setItem('vira-mode', teams ? 'teams' : 'solo');
  paintMode($('homeMode'), teams);
  // em duplas, contra robôs só dá 3 ou 5 robôs (4 ou 6 jogadores)
  const sel = $('botCount');
  [...sel.options].forEach(o => { o.disabled = teams && !['3', '5'].includes(o.value); });
  if (teams && !['3', '5'].includes(sel.value)) sel.value = '3';
}
$('homeMode').onclick = e => { const b = e.target.closest('[data-mode]'); if (b) setHomeMode(b.dataset.mode === 'teams'); };
$('lobbyMode').onclick = e => {
  const b = e.target.closest('[data-mode]');
  if (!b || !state) return;
  const teams = b.dataset.mode === 'teams';
  setHomeMode(teams);
  act('rules', { rules: { teams } });
};
setHomeMode(homeTeams);
const startRules = () => ({ ...(savedRules() || {}), teams: homeTeams });

function renderRulesForm(s, isHost) {
  $('rulesHint').textContent = isHost ? '' : '(só o anfitrião muda)';
  const form = $('rulesForm');
  // não redesenha enquanto o anfitrião interage com um select aberto
  if (form.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
  form.innerHTML = RULE_DEFS.map(r => {
    if (r.group) return `<div class="rule-group">${r.group}</div>`;
    const dis = isHost ? '' : 'disabled';
    if (r.sel) {
      return `<label class="rule ${isHost ? '' : 'disabled'}"><div><b>${r.t}</b></div>
        <select data-rule="${r.k}" ${dis}>${r.sel.map(v => `<option value="${v}" ${s.rules[r.k] === v ? 'selected' : ''}>${v}${r.unit || ''}</option>`).join('')}</select></label>`;
    }
    return `<label class="rule ${isHost ? '' : 'disabled'}"><input type="checkbox" data-rule="${r.k}" ${s.rules[r.k] ? 'checked' : ''} ${dis}>
      <div><b>${r.t}</b><span>${r.d}</span></div></label>`;
  }).join('');
}

$('rulesForm').onchange = e => {
  const k = e.target.dataset.rule;
  if (!k || !state) return;
  const val = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value);
  const rules = { ...state.rules, [k]: val };
  localStorage.setItem('vira-rules', JSON.stringify(rules));
  act('rules', { rules: { [k]: val } });
};

function renderTable(s) {
  const myTurn = s.turn === s.you && s.phase === 'playing';
  const meIdx = s.players.findIndex(p => p.id === s.you);
  const me = s.players[meIdx];
  $('tableCode').textContent = s.code;

  // adversários na ordem de jogo a partir de mim
  const others = [];
  for (let k = 1; k < s.players.length; k++) others.push(s.players[(meIdx + k) % s.players.length]);
  const teams = teamsOn(s);
  $('table').classList.toggle('teams', teams);
  const seat = (p, kind = '') => {
    const m = Math.min(p.count, 7), mid = (m - 1) / 2;
    const minis = Array.from({ length: m }, (_, i) => `<span class="mini" style="transform: rotate(${(i - mid) * 12}deg)"></span>`).join('');
    let peek = '';
    if (kind === 'partner') {
      const cards = [...(s.partnerHand || [])].sort(handSort).map(c => cardEl(c).outerHTML).join('');
      const k = (s.partnerHand || []).length;
      peek = `<div class="peek" style="${k <= 7 ? '--pov:-.3' : ''}" aria-label="Mão da sua dupla">${cards}</div>`;
    }
    return `
    <div class="opp ${kind} ${teams ? 't' + p.team : ''} ${p.id === s.turn ? 'turn' : ''}" data-pid="${p.id}">
      ${p.called && p.count === 1 ? '<span class="badge-vira">VIRA!</span>' : ''}
      ${avatar(p)}
      <div class="nm">${teams ? teamTag(p) : ''}<span class="nm-t">${esc(p.name)}</span> ${!p.isBot && !p.connected ? '<span class="off" title="Desconectado — um robô joga por ele"></span>' : ''}</div>
      <div class="meta"><span class="count">${p.count}</span> ${kind === 'partner' ? 'sua dupla' : p.score + ' pts'}</div>
      ${kind === 'partner' ? peek : `<div class="minis">${minis}</div>`}
    </div>`;
  };
  if (teams) {
    // cada um num lado: eu embaixo, dupla em cima, adversários à esquerda e à direita (sentido horário)
    const half = (others.length - 1) / 2;
    $('opponents').innerHTML = '';
    $('seatLeft').innerHTML = others.slice(0, half).reverse().map(p => seat(p, 'side')).join('');
    $('seatTop').innerHTML = seat(others[half], 'partner');
    $('seatRight').innerHTML = others.slice(half + 1).map(p => seat(p, 'side')).join('');
  } else {
    $('seatLeft').innerHTML = $('seatTop').innerHTML = $('seatRight').innerHTML = '';
    $('opponents').innerHTML = others.map(p => seat(p)).join('');
  }

  // eu
  if (me) {
    $('meChip').innerHTML = `${avatar(me)}${teams ? teamTag(me) : ''}<span class="nm">${esc(me.name)}</span><span class="count">${s.hand.length}</span>`;
    $('meChip').classList.toggle('turn', myTurn);
  }

  // mesa
  if (s.top && !pileShown.has(s.top.id) && !incomingPile.has(s.top.id)) pushPile(s.top, false);
  if (!incomingPile.size) setTableColor(s.color);
  $('dirRing').classList.toggle('ccw', s.dir < 0);
  $('deckCount').textContent = `${s.deckCount} no monte`;
  const deck = $('deck');
  const hasPlay = s.hand.some(c => canPlay(c, s));
  deck.classList.toggle('can', myTurn && s.drawnId === null && !hasPlay);
  deck.disabled = !myTurn || s.drawnId !== null;
  deck.querySelector('.pending-badge')?.remove();
  if (s.pending) deck.insertAdjacentHTML('beforeend', `<span class="pending-badge">+${s.pending}</span>`);
  deck.setAttribute('aria-label', s.pending ? `Comprar ${s.pending} cartas` : 'Comprar carta');

  // status
  const cur = s.players.find(p => p.id === s.turn);
  const st = $('status');
  const wasMine = st.classList.contains('mine');
  st.classList.toggle('mine', myTurn);
  if (myTurn && !wasMine) { st.classList.remove('mine'); void st.offsetWidth; st.classList.add('mine'); }
  if (s.phase !== 'playing') st.textContent = '';
  else if (myTurn && s.pending) st.textContent = hasPlay ? `+${s.pending} vindo pra você! Rebata ou compre.` : `Você compra +${s.pending}. Toque no monte.`;
  else if (myTurn) st.textContent = s.drawnId !== null ? 'Jogue a carta comprada ou passe.' : selection.length ? 'Escolha outras cartas iguais e toque em Jogar.' : 'Sua vez!';
  else st.textContent = `Vez de ${cur ? cur.name : '…'}${cur && mateOf(s, s.you) === cur ? ' (sua dupla)' : ''}`;

  // seleção válida?
  const handIds = new Set(s.hand.map(c => c.id));
  selection = selection.filter(id => handIds.has(id));
  if (selection.length) {
    const first = s.hand.find(c => c.id === selection[0]);
    const stillOk = (myTurn && canPlay(first, s) && s.drawnId === null) || (!myTurn && canJumpIn(first, s));
    if (!stillOk) selection = [];
  }
  const selFirst = selection.length ? s.hand.find(c => c.id === selection[0]) : null;

  // mão em leque
  const hand = $('hand');
  hand.innerHTML = '';
  hand.classList.toggle('turn', myTurn);
  const sorted = [...s.hand].sort(handSort);
  const n = sorted.length, mid = (n - 1) / 2;
  const spread = Math.min(5, 46 / Math.max(n, 1));
  sorted.forEach((c, i) => {
    const el = cardEl(c);
    let cls;
    if (selFirst) {
      const k = selection.indexOf(c.id);
      if (k >= 0) { cls = 'sel'; el.insertAdjacentHTML('beforeend', `<span class="sel-n">${k + 1}</span>`); }
      else cls = c.v === selFirst.v ? 'ok' : 'dim';
    } else if (myTurn) {
      cls = canPlay(c, s) && (s.drawnId === null || s.drawnId === c.id) ? 'ok' : 'dim';
    } else {
      cls = canJumpIn(c, s) ? 'jump' : 'idle';
    }
    el.classList.add(cls);
    const t = i - mid;
    el.style.setProperty('--rot', (t * spread).toFixed(2) + 'deg');
    el.style.setProperty('--arc', (mid ? Math.pow(t / mid, 2) * 14 : 0).toFixed(1) + 'px');
    if (hiddenHand.has(c.id)) el.style.visibility = 'hidden';
    if (cls === 'ok' || cls === 'sel' || cls === 'jump') el.onclick = () => clickCard(c);
    else el.tabIndex = -1;
    if (cls === 'jump') el.title = 'Cortar a vez!';
    hand.appendChild(el);
  });
  prevHand = handIds;
  fitHand();

  // botões
  const multi = s.rules.multiPlay;
  if (s.hand.length > 2 && !multi) armed = false;
  const vira = $('btnVira');
  vira.disabled = s.phase !== 'playing' || (s.hand.length > 2 && !multi);
  vira.classList.toggle('armed', armed);
  $('btnPass').classList.toggle('hidden', !(myTurn && s.drawnId !== null));
  $('btnPlaySel').classList.toggle('hidden', !selection.length);
  $('btnCancelSel').classList.toggle('hidden', !selection.length);
  $('btnPlaySel').textContent = selection.length > 1 ? `Jogar ${selection.length} cartas` : 'Jogar 1 carta';
}

// sobrepõe as cartas o suficiente para caberem na largura da tela
function fitHand() {
  const hand = $('hand');
  const n = hand.children.length;
  if (!n) return;
  const cw = hand.children[0].offsetWidth;
  const avail = hand.clientWidth - 32;
  let ov = n > 1 ? Math.max(cw * 0.22, (n * cw - avail) / (n - 1)) : 0;
  ov = Math.min(ov, cw - 24); // deixa ao menos 24px de cada carta visível para o toque
  hand.style.setProperty('--ov', ov + 'px');
}
window.addEventListener('resize', fitHand);

function clickCard(card) {
  const s = state;
  FX.sound('deal');
  if (selection.length) {
    if (selection[0] === card.id && selection.length === 1) { selection = []; }
    else if (selection.includes(card.id)) selection = selection.filter(id => id !== card.id);
    else selection.push(card.id);
    return renderTable(s);
  }
  const myTurn = s.turn === s.you;
  const twins = s.hand.filter(o => o.id !== card.id && o.v === card.v);
  if (s.rules.multiPlay && twins.length && (myTurn ? s.drawnId === null : true)) {
    selection = [card.id];
    toast(`Toque nas outras cartas "${GLYPH[card.v] || card.v}" para jogar juntas, depois em Jogar.`);
    return renderTable(s);
  }
  commit([card]);
}

function commit(cards) {
  selection = [];
  pendingPlay = { cards, color: null };
  if (cards[0].c === 'w') return $('colorPicker').classList.remove('hidden');
  continuePlay();
}

function continuePlay() {
  const s = state;
  const { cards, color } = pendingPlay;
  if (s.rules.sevenZero && cards[0].v === '7' && s.hand.length > cards.length) {
    const others = s.players.filter(p => p.id !== s.you);
    $('targetList').innerHTML = others.map(p =>
      `<button class="btn" data-target="${p.id}">${avatar(p)} ${esc(p.name)}${mateOf(s, s.you) === p ? ' (sua dupla)' : ''} — ${p.count} carta${p.count === 1 ? '' : 's'}</button>`).join('');
    $('targetPicker').classList.remove('hidden');
    return;
  }
  sendPlay(cards, color, null);
}

function sendPlay(cards, color, target) {
  act('play', { cardIds: cards.map(c => c.id), color, vira: armed, target });
  armed = false;
  pendingPlay = null;
}

function maybeShowEnd() {
  const s = state;
  const modal = $('endModal');
  if (!s || s.phase !== 'ended') { modal.classList.add('hidden'); clearTimeout(endTimer); endTimer = null; return; }
  if (animPending || !modal.classList.contains('hidden') || endTimer) return;
  const w = s.players.find(p => p.id === s.winnerId);
  const wm = w ? mateOf(s, w.id) : null;
  const weWon = w && (w.id === s.you || (wm && wm.id === s.you));
  $('endTitle').textContent = !w ? 'Fim da rodada'
    : wm ? (weWon ? 'Sua dupla venceu a rodada!' : `A dupla ${w.name} e ${wm.name} venceu!`)
    : (w.id === s.you ? 'Você venceu a rodada!' : `${w.name} venceu a rodada!`);
  const rows = [...s.players].sort((a, b) => b.score - a.score || (wm ? a.team - b.team : 0));
  const winIds = new Set([s.winnerId, wm && wm.id]);
  $('scoreBody').innerHTML = rows.map(p => `
    <tr class="${winIds.has(p.id) ? 'win' : ''}"><td>${avatar(p)} ${wm ? teamTag(p) : ''}${esc(p.name)}</td>
    <td>${p.count}</td><td>${p.wins}</td><td>${p.score}</td></tr>`).join('');
  const isHost = s.you === s.hostId;
  $('endHost').classList.toggle('hidden', !isHost);
  $('endWait').classList.toggle('hidden', isHost);
  endTimer = setTimeout(() => {
    endTimer = null;
    if (state && state.phase === 'ended') modal.classList.remove('hidden');
  }, 1200);
}

// barra de tempo
setInterval(() => {
  const bar = $('timer').firstElementChild;
  if (!state || !state.deadline || state.phase !== 'playing') { bar.style.width = '0'; return; }
  const left = state.deadline - (Date.now() + clockSkew);
  const pct = Math.max(0, Math.min(1, left / (state.rules.turnSeconds * 1000)));
  bar.style.width = (pct * 100) + '%';
  bar.style.background = pct < .25 ? 'var(--r)' : 'var(--accent)';
}, 200);

// ---------- eventos da interface ----------
$('name').value = localStorage.getItem('vira-name') || '';

$('btnSolo').onclick = async () => {
  try {
    const r = await api('create', { name: playerName(), solo: true, bots: $('botCount').value, rules: startRules() });
    saveSession(r); connect();
  } catch (e) { toast(e.message, true); }
};
$('btnCreate').onclick = async () => {
  try { saveSession(await api('create', { name: playerName(), rules: startRules() })); connect(); }
  catch (e) { toast(e.message, true); }
};
$('btnJoin').onclick = async () => {
  const code = $('joinCode').value.trim().toUpperCase();
  if (!code) return toast('Digite o código da sala.', true);
  try { saveSession(await api('join', { code, name: playerName() })); connect(); }
  catch (e) { toast(e.message, true); }
};
$('joinCode').onkeydown = e => { if (e.key === 'Enter') $('btnJoin').click(); };

$('btnCopy').onclick = () => {
  navigator.clipboard.writeText($('shareLink').value).then(() => toast('Link copiado!'), () => $('shareLink').select());
};
$('lobbyPlayers').onclick = e => {
  const id = e.target.dataset && e.target.dataset.kick;
  if (id) return act('kick', { target: id });
  const chip = e.target.closest('[data-team-of]');
  if (chip && state) {
    const p = state.players.find(x => x.id === chip.dataset.teamOf);
    if (p) act('team', { target: p.id, team: (p.team + 1) % (state.players.length > 4 ? 3 : 2) });
  }
};
$('btnAddBot').onclick = () => act('addBot');
$('btnStart').onclick = () => act('start');

function leave() {
  if (session) act('leave');
  stopPolling();
  state = null; lastSeq = 0; prevHand = new Set(); selection = []; pendingPlay = null;
  resetTableFx();
  document.body.classList.remove('in-game');
  saveSession(null);
  history.replaceState(null, '', '/');
  ['endModal', 'logModal', 'colorPicker', 'targetPicker'].forEach(id => $(id).classList.add('hidden'));
  show('home');
}
$('btnLeave').onclick = leave;
$('btnExit').onclick = () => { if (confirm('Sair da partida? Um robô assume sua vez.')) leave(); };

$('deck').onclick = () => { selection = []; act('draw'); };
$('btnPass').onclick = () => act('pass');
$('btnPlaySel').onclick = () => {
  const cards = selection.map(id => state.hand.find(c => c.id === id)).filter(Boolean);
  if (cards.length) commit(cards);
};
$('btnCancelSel').onclick = () => { selection = []; renderTable(state); };
$('btnVira').onclick = () => {
  armed = !armed;
  $('btnVira').classList.toggle('armed', armed);
  if (armed) toast('VIRA! armado — vale na sua próxima jogada.');
};

document.querySelectorAll('.cswatch').forEach(b => b.onclick = () => {
  $('colorPicker').classList.add('hidden');
  if (!pendingPlay) return;
  pendingPlay.color = b.dataset.color;
  continuePlay();
});
$('cancelColor').onclick = () => { pendingPlay = null; $('colorPicker').classList.add('hidden'); };

$('targetList').onclick = e => {
  const btn = e.target.closest('[data-target]');
  if (!btn || !pendingPlay) return;
  $('targetPicker').classList.add('hidden');
  sendPlay(pendingPlay.cards, pendingPlay.color, btn.dataset.target);
};
$('cancelTarget').onclick = () => { pendingPlay = null; $('targetPicker').classList.add('hidden'); };

$('btnAgain').onclick = () => { $('endModal').classList.add('hidden'); act('again'); };
$('btnToLobby').onclick = () => act('lobby');

$('btnLog').onclick = () => {
  const r = state ? state.rules : {};
  const on = RULE_DEFS.filter(d => d.k && !d.sel && r[d.k]).map(d => `<li>${d.t}</li>`);
  if (r.teams) on.unshift('<li><b>Em duplas</b>: parceiros frente a frente, mão aberta entre eles</li>');
  on.push(`<li>${r.handSize} cartas iniciais · ${r.turnSeconds} s por jogada</li>`);
  $('activeRules').innerHTML = on.join('');
  $('logList').innerHTML = (state ? state.log : []).map(l => `<li>${esc(l)}</li>`).join('');
  $('logModal').classList.remove('hidden');
};
$('closeLog').onclick = () => $('logModal').classList.add('hidden');

// som
function paintSound() { $('btnSound').textContent = FX.isMuted() ? '🔇' : '🔊'; }
$('btnSound').onclick = () => { FX.setMuted(!FX.isMuted()); paintSound(); if (!FX.isMuted()) FX.sound('turn'); };
paintSound();

// cartas decorativas flutuando no fundo da tela inicial
(function floaters() {
  const box = $('floaters');
  const vals = ['7', 'skip', 'rev', 'd2', '3', '9', 'wild', 'w4', '0', '5'];
  const cols = ['r', 'b', 'g', 'y'];
  for (let i = 0; i < 9; i++) {
    const v = vals[i % vals.length];
    const c = v === 'wild' || v === 'w4' ? 'w' : cols[i % 4];
    const el = cardEl({ id: 900 + i, c, v });
    el.tabIndex = -1;
    const size = 48 + Math.random() * 50;
    el.style.cssText = `--cw:${size}px; left:${(i * 11 + Math.random() * 6) % 96}%; top:${(i * 37 + Math.random() * 20) % 88}%;
      --d:${10 + Math.random() * 8}s; --dl:${-Math.random() * 10}s; --fx:${(Math.random() - .5) * 60}px; --fy:${-20 - Math.random() * 40}px;
      --r0:${-25 + Math.random() * 20}deg; --r1:${5 + Math.random() * 25}deg; --bl:${size < 62 ? 1.5 : 0}px;`;
    box.appendChild(el);
  }
})();

// ---------- inicialização ----------
const urlRoom = new URLSearchParams(location.search).get('sala');
if (session && (!urlRoom || urlRoom.toUpperCase() === session.code)) {
  connect();
} else {
  if (urlRoom) { $('joinCode').value = urlRoom.toUpperCase(); toast(`Digite seu nome e clique em Entrar na sala ${urlRoom.toUpperCase()}.`); }
  show('home');
}
