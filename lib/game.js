// Lógica do jogo VIRA! — jogo de descarte de cartas com cores e ações.
const COLORS = ['r', 'b', 'g', 'y'];
const COLOR_NAMES = { r: 'Vermelho', b: 'Azul', g: 'Verde', y: 'Amarelo' };
const BOT_NAMES = ['Robô Tico', 'Robô Lua', 'Robô Zeca', 'Robô Nina', 'Robô Biju', 'Robô Pipa'];
const MAX_PLAYERS = 6;
const OFFLINE_TURN_MS = 3000;
const ONLINE_WINDOW_MS = 12000;   // sem consultar a sala por 12 s = desconectado
const LOBBY_DROP_MS = 45000;      // na sala de espera, some depois de 45 s offline

// Regras da casa (o anfitrião configura na sala)
const DEFAULT_RULES = {
  multiPlay: false,     // jogar várias cartas do mesmo valor de uma vez
  stackD2: false,       // +2 em cima de +2
  stackW4onD2: false,   // rebater +2 com +4
  stackW4: false,       // +4 em cima de +4
  stackD2onW4: false,   // rebater +4 com +2 da cor escolhida
  drawUntilPlay: false, // comprar até conseguir jogar
  sevenZero: false,     // 7 troca a mão com alguém, 0 gira todas as mãos
  jumpIn: false,        // cortar a vez com uma carta idêntica à da mesa
  teams: false,         // duplas: parceiros frente a frente, veem a mão um do outro
  handSize: 7,
  turnSeconds: 40,
};
const ALLOWED = { handSize: [5, 7, 10], turnSeconds: [20, 40, 60, 90] };

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildDeck() {
  const d = [];
  let id = 0;
  for (const c of COLORS) {
    d.push({ id: id++, c, v: '0' });
    for (let k = 0; k < 2; k++) {
      for (let n = 1; n <= 9; n++) d.push({ id: id++, c, v: String(n) });
      for (const v of ['skip', 'rev', 'd2']) d.push({ id: id++, c, v });
    }
  }
  for (let k = 0; k < 4; k++) {
    d.push({ id: id++, c: 'w', v: 'wild' });
    d.push({ id: id++, c: 'w', v: 'w4' });
  }
  return shuffle(d);
}

function cardLabel(card) {
  const names = { skip: 'Pula', rev: 'Inverte', d2: '+2', wild: 'Curinga', w4: 'Curinga +4' };
  const v = names[card.v] || card.v;
  return card.c === 'w' ? v : `${v} ${COLOR_NAMES[card.c]}`;
}

function cardPoints(card) {
  if (card.c === 'w') return 50;
  if (/^\d$/.test(card.v)) return Number(card.v);
  return 20;
}

class Game {
  constructor(code) {
    this.code = code;
    this.players = [];
    this.hostId = null;
    this.phase = 'lobby';
    this.rules = { ...DEFAULT_RULES };
    this.log = [];
    this.seq = 0;
    this.lastEvent = null;
    this.events = [];
    this.turnStartedAt = 0;
    this.botDelay = 1000;
    this.pending = 0;
    this.pendingType = null;
    this.lastActivity = Date.now();
  }

  // ---------- jogadores ----------
  addPlayer(id, name, isBot = false) {
    if (this.players.length >= MAX_PLAYERS) throw new Error('A sala está cheia.');
    if (this.phase !== 'lobby') throw new Error('A partida já começou.');
    const p = { id, name, isBot, lastSeen: Date.now(), hand: [], called: false, score: 0, wins: 0, team: this.players.length % 2 };
    this.players.push(p);
    if (!isBot && !this.hostId) this.hostId = id;
    this.addLog(`${name} entrou na sala.`);
    return p;
  }

  addBot() {
    const used = new Set(this.players.map(p => p.name));
    const name = BOT_NAMES.find(n => !used.has(n)) || `Robô ${this.players.length + 1}`;
    this.addPlayer('bot-' + Math.random().toString(36).slice(2, 10), name, true);
  }

  removePlayer(id) {
    const i = this.players.findIndex(p => p.id === id);
    if (i < 0) return;
    const [p] = this.players.splice(i, 1);
    this.addLog(`${p.name} saiu.`);
    if (this.hostId === id) {
      const h = this.players.find(x => !x.isBot);
      this.hostId = h ? h.id : null;
    }
  }

  get(id) { return this.players.find(p => p.id === id); }

  // ---------- duplas ----------
  partnerOf(p) {
    if (!this.rules.teams || !p) return null;
    return this.players.find(o => o !== p && o.team === p.team) || null;
  }

  setTeam(byId, targetId, team) {
    if (this.phase !== 'lobby') throw new Error('As duplas só podem ser trocadas na sala.');
    if (byId !== targetId && byId !== this.hostId) throw new Error('Só o anfitrião pode trocar a dupla dos outros.');
    const p = this.get(targetId);
    team = Number(team);
    if (!p || ![0, 1, 2].includes(team)) throw new Error('Dupla inválida.');
    p.team = team;
    this.emit();
  }

  // forma as duplas (2 por time) e senta os parceiros frente a frente: A B A B / A B C A B C
  arrangeTeams() {
    const n = this.players.length;
    if (n !== 4 && n !== 6) throw new Error('O modo duplas precisa de 4 ou 6 jogadores.');
    const k = n / 2;
    const groups = Array.from({ length: k }, () => []);
    for (const p of this.players) groups[Math.min(Math.max(Number(p.team) || 0, 0), k - 1)].push(p);
    const extra = [];
    for (const g of groups) while (g.length > 2) extra.unshift(g.pop());
    for (const g of groups) while (g.length < 2) g.push(extra.shift());
    groups.forEach((g, t) => g.forEach(p => { p.team = t; }));
    this.players = [0, 1].flatMap(r => groups.map(g => g[r]));
  }

  online(p, now = Date.now()) { return p.isBot || now - p.lastSeen < ONLINE_WINDOW_MS; }

  // registra que o jogador consultou a sala (grava no máximo a cada 4 s)
  touch(id, now = Date.now()) {
    const p = this.get(id);
    if (p && !p.isBot && now - p.lastSeen > 4000) p.lastSeen = now;
  }

  markOffline(id) {
    const p = this.get(id);
    if (p && !p.isBot) p.lastSeen = 0;
  }

  // avança o jogo "preguiçosamente": robôs, jogadores offline e tempo esgotado.
  // Faz no máximo uma jogada por chamada, para as jogadas aparecerem uma a uma.
  tick(now = Date.now()) {
    if (this.phase === 'lobby') {
      for (const p of [...this.players]) {
        if (!p.isBot && now - p.lastSeen > LOBBY_DROP_MS) this.removePlayer(p.id);
      }
      return;
    }
    if (this.phase !== 'playing') return;
    if (!this.players.some(x => !x.isBot && this.online(x, now))) return; // ninguém online: pausa
    const p = this.current();
    let due;
    if (p.isBot) due = this.turnStartedAt + this.botDelay;
    else if (!this.online(p, now)) due = this.turnStartedAt + OFFLINE_TURN_MS;
    else due = this.turnStartedAt + this.rules.turnSeconds * 1000;
    if (now >= due) this.autoMove();
  }

  setRules(byId, rules) {
    if (byId !== this.hostId) throw new Error('Só o anfitrião pode mudar as regras.');
    if (this.phase !== 'lobby') throw new Error('As regras só podem ser mudadas na sala.');
    for (const k of Object.keys(DEFAULT_RULES)) {
      if (!rules || !(k in rules)) continue;
      if (ALLOWED[k]) { if (ALLOWED[k].includes(Number(rules[k]))) this.rules[k] = Number(rules[k]); }
      else this.rules[k] = !!rules[k];
    }
    this.emit();
  }

  get stacking() {
    const r = this.rules;
    return r.stackD2 || r.stackW4onD2 || r.stackW4 || r.stackD2onW4;
  }

  // ---------- partida ----------
  start(byId) {
    if (this.phase === 'playing') throw new Error('A partida já começou.');
    if (byId !== this.hostId) throw new Error('Só o anfitrião pode iniciar.');
    if (this.players.length < 2) throw new Error('Precisa de pelo menos 2 jogadores (adicione robôs).');
    if (this.rules.teams) this.arrangeTeams();
    this.deck = buildDeck();
    this.discard = [];
    for (const p of this.players) { p.hand = this.deck.splice(0, this.rules.handSize); p.called = false; }
    // a primeira carta da mesa é sempre um número
    const i = this.deck.findIndex(c => /^\d$/.test(c.v));
    const [first] = this.deck.splice(i, 1);
    this.discard.push(first);
    this.color = first.c;
    this.dir = 1;
    this.turn = Math.floor(Math.random() * this.players.length);
    this.drawnId = null;
    this.pending = 0;
    this.pendingType = null;
    this.winnerId = null;
    this.phase = 'playing';
    this.log = [];
    this.addLog(`Partida iniciada! ${this.current().name} começa.`);
    this.events = [];
    this.event({ type: 'start' });
    this.event({ type: 'deal', order: this.players.map(p => p.id), n: this.rules.handSize, top: first });
    this.schedule();
    this.emit();
  }

  current() { return this.players[this.turn]; }
  top() { return this.discard[this.discard.length - 1]; }
  nextIndex(steps = 1, from = this.turn) {
    const n = this.players.length;
    return (((from + this.dir * steps) % n) + n) % n;
  }

  stackable(card) {
    const r = this.rules;
    if (this.pendingType === 'd2') return (card.v === 'd2' && r.stackD2) || (card.v === 'w4' && r.stackW4onD2);
    if (this.pendingType === 'w4') return (card.v === 'w4' && r.stackW4) || (card.v === 'd2' && r.stackD2onW4 && card.c === this.color);
    return false;
  }

  canPlay(card) {
    if (this.pending) return this.stackable(card);
    return card.c === 'w' || card.c === this.color || card.v === this.top().v;
  }

  canJumpIn(card) {
    const t = this.top();
    return this.rules.jumpIn && !this.pending && t.c !== 'w' && card.c === t.c && card.v === t.v;
  }

  drawCards(p, n) {
    const got = [];
    for (let k = 0; k < n; k++) {
      if (!this.deck.length) {
        const keep = this.discard.pop();
        this.deck = shuffle(this.discard);
        this.discard = [keep];
        if (this.deck.length) { this.addLog('Monte reembaralhado.'); this.event({ type: 'shuffle' }); }
      }
      if (!this.deck.length) break;
      got.push(this.deck.pop());
    }
    p.hand.push(...got);
    if (p.hand.length > 1) p.called = false;
    return got;
  }

  assertTurn(pid) {
    if (this.phase !== 'playing') throw new Error('Não há partida em andamento.');
    if (this.current().id !== pid) throw new Error('Não é a sua vez.');
  }

  play(pid, cardIds, chosenColor, callVira, targetId) {
    if (this.phase !== 'playing') throw new Error('Não há partida em andamento.');
    const p = this.get(pid);
    if (!p) throw new Error('Jogador inválido.');
    if (!Array.isArray(cardIds)) cardIds = [cardIds];
    cardIds = [...new Set(cardIds.map(Number))];
    if (!cardIds.length) throw new Error('Nenhuma carta escolhida.');
    if (cardIds.length > 1 && !this.rules.multiPlay) throw new Error('Jogar várias cartas está desligado nesta sala.');
    const cards = cardIds.map(id => p.hand.find(c => c.id === id));
    if (cards.some(c => !c)) throw new Error('Carta inválida.');
    const first = cards[0];
    if (cards.some(c => c.v !== first.v)) throw new Error('Só dá para jogar juntas cartas do mesmo valor.');

    const jumping = this.current() !== p;
    if (jumping) {
      if (!this.canJumpIn(first)) throw new Error('Não é a sua vez.');
    } else {
      if (this.drawnId !== null && (cards.length > 1 || first.id !== this.drawnId)) throw new Error('Depois de comprar, só pode jogar a carta comprada.');
      if (!this.canPlay(first)) throw new Error(this.pending ? 'Rebata com uma carta de compra ou compre as cartas.' : 'Essa carta não combina com a mesa.');
    }
    if (first.c === 'w' && !COLORS.includes(chosenColor)) throw new Error('Escolha uma cor.');

    if (jumping) {
      this.turn = this.players.indexOf(p);
      this.addLog(`⚡ ${p.name} cortou a vez!`);
    }
    for (const c of cards) {
      p.hand.splice(p.hand.indexOf(c), 1);
      this.discard.push(c);
    }
    const last = cards[cards.length - 1];
    this.color = last.c === 'w' ? chosenColor : last.c;
    this.drawnId = null;
    this.lastActivity = Date.now();

    const n = cards.length;
    let msg = `${p.name} jogou ${cards.map(cardLabel).join(' + ')}`;
    if (first.c === 'w') msg += ` e escolheu ${COLOR_NAMES[chosenColor]}`;
    this.addLog(msg + '.');
    this.event({ type: 'play', pid: p.id, cards, jump: jumping, color: this.color });

    if (p.hand.length === 0) return this.finish(p, last);

    // 7 troca de mão / 0 gira as mãos
    let swapped = false;
    if (this.rules.sevenZero && first.v === '7') {
      let target = this.get(targetId);
      if (!target || target === p) target = this.swapTarget(p);
      [p.hand, target.hand] = [target.hand, p.hand];
      this.addLog(`🔄 ${p.name} trocou de mão com ${target.name}.`);
      this.event({ type: 'swap', a: p.id, b: target.id });
      swapped = true;
    } else if (this.rules.sevenZero && first.v === '0') {
      const hands = this.players.map(x => x.hand);
      const len = this.players.length;
      this.players.forEach((x, i) => { x.hand = hands[(((i - this.dir) % len) + len) % len]; });
      this.addLog('🔄 Todas as mãos giraram no sentido do jogo.');
      this.event({ type: 'rotate', dir: this.dir, order: this.players.map(x => x.id) });
      swapped = true;
    }
    if (swapped) {
      for (const x of this.players) x.called = x.hand.length === 1;
    } else if (p.hand.length === 1) {
      if (callVira) {
        p.called = true;
        this.addLog(`${p.name} gritou VIRA!`);
        this.event({ type: 'vira', pid: p.id });
      } else {
        this.drawCards(p, 2);
        this.addLog(`${p.name} esqueceu de gritar VIRA! e comprou 2.`);
        this.event({ type: 'penalty', pid: p.id, count: 2, reason: 'vira' });
      }
    }

    const np = this.players.length;
    let steps = 1;
    if (first.v === 'skip') {
      const skipped = [];
      for (let k = 1; k <= n; k++) skipped.push(this.players[this.nextIndex(k)]);
      this.addLog(`${[...new Set(skipped.map(x => x.name))].join(', ')} ${n > 1 ? 'foram pulados' : 'foi pulado'}.`);
      this.event({ type: 'skip', pids: skipped.map(x => x.id) });
      steps = 1 + n;
    } else if (first.v === 'rev') {
      if (np === 2) { steps = 1 + n; this.event({ type: 'skip', pids: [this.players[this.nextIndex(1)].id] }); }
      else if (n % 2 === 1) { this.dir *= -1; this.addLog('Sentido invertido.'); this.event({ type: 'reverse', dir: this.dir }); }
    } else if (first.v === 'd2' || first.v === 'w4') {
      const amount = cards.reduce((s, c) => s + (c.v === 'd2' ? 2 : 4), 0);
      if (this.stacking) {
        this.pending += amount;
        this.pendingType = last.v;
        this.addLog(`Acumulado: +${this.pending} para ${this.players[this.nextIndex()].name}.`);
        this.event({ type: 'stack', pid: this.players[this.nextIndex()].id, total: this.pending });
      } else {
        const victim = this.players[this.nextIndex()];
        this.drawCards(victim, amount);
        this.addLog(`${victim.name} comprou ${amount} e perdeu a vez.`);
        this.event({ type: 'penalty', pid: victim.id, count: amount });
        steps = 2;
      }
    }
    this.advance(steps);
  }

  draw(pid) {
    this.assertTurn(pid);
    const p = this.current();
    this.lastActivity = Date.now();
    if (this.pending) {
      const k = this.pending;
      this.drawCards(p, k);
      this.pending = 0;
      this.pendingType = null;
      this.addLog(`${p.name} comprou ${k} e perdeu a vez.`);
      this.event({ type: 'penalty', pid: p.id, count: k });
      return this.advance(1);
    }
    if (this.drawnId !== null) throw new Error('Você já comprou. Jogue a carta ou passe.');
    let card, count = 0;
    do {
      [card] = this.drawCards(p, 1);
      if (card) count++;
    } while (this.rules.drawUntilPlay && card && !this.canPlay(card) && count < 120);
    this.addLog(`${p.name} comprou ${count === 1 ? 'uma carta' : count + ' cartas'}.`);
    this.event({ type: 'draw', pid: p.id, count });
    if (card && this.canPlay(card)) {
      this.drawnId = card.id;
      this.schedule();
      this.emit();
    } else {
      this.advance(1);
    }
  }

  pass(pid) {
    this.assertTurn(pid);
    if (this.drawnId === null) throw new Error('Compre uma carta antes de passar.');
    this.addLog(`${this.current().name} passou.`);
    this.event({ type: 'pass', pid: this.current().id });
    this.advance(1);
  }

  advance(steps) {
    this.turn = this.nextIndex(steps);
    this.drawnId = null;
    this.schedule();
    this.emit();
  }

  finish(p, card) {
    this.pending = 0;
    this.pendingType = null;
    const mate = this.partnerOf(p);
    const winners = mate ? [p, mate] : [p];
    let pts = 0;
    for (const o of this.players) if (!winners.includes(o)) for (const c of o.hand) pts += cardPoints(c);
    for (const w of winners) { w.score += pts; w.wins += 1; }
    this.winnerId = p.id;
    this.phase = 'ended';
    this.addLog(mate
      ? `🏆 A dupla ${p.name} e ${mate.name} venceu a rodada e ganhou ${pts} pontos!`
      : `🏆 ${p.name} venceu a rodada e ganhou ${pts} pontos!`);
    this.event({ type: 'win', pid: p.id, mate: mate ? mate.id : null, card, points: pts });
    this.emit();
  }

  backToLobby(byId) {
    if (byId !== this.hostId) throw new Error('Só o anfitrião pode fazer isso.');
    this.phase = 'lobby';
    for (const p of [...this.players]) if (!this.online(p)) this.removePlayer(p.id);
    this.emit();
  }

  // ---------- turnos automáticos ----------
  schedule() {
    this.turnStartedAt = Date.now();
    this.botDelay = 800 + Math.floor(Math.random() * 700);
  }

  autoMove() {
    const p = this.current();
    const isBot = p.isBot || !this.online(p);
    if (!isBot) {
      // humano estourou o tempo: compra (ou aceita o acumulado) e passa
      if (this.drawnId === null) {
        this.draw(p.id);
        if (this.current() === p && this.drawnId !== null) this.pass(p.id);
      } else this.pass(p.id);
      return;
    }
    const choice = this.botChoice(p);
    if (choice) {
      let cards = [choice];
      if (this.rules.multiPlay && this.drawnId === null) {
        cards = cards.concat(p.hand.filter(c => c.id !== choice.id && c.v === choice.v));
      }
      const left = p.hand.length - cards.length;
      const target = choice.v === '7' && this.rules.sevenZero ? this.swapTarget(p).id : null;
      this.play(p.id, cards.map(c => c.id), this.botColor(p, cards), left === 1 && Math.random() < 0.88, target);
    } else if (this.drawnId === null) {
      this.draw(p.id);
    } else {
      this.pass(p.id);
    }
  }

  // com quem trocar a mão no 7: o adversário com menos cartas (nunca o parceiro, se houver outro)
  swapTarget(p) {
    const mate = this.partnerOf(p);
    let pool = this.players.filter(o => o !== p && o !== mate);
    if (!pool.length) pool = this.players.filter(o => o !== p);
    return pool.sort((a, b) => a.hand.length - b.hand.length)[0];
  }

  botChoice(p) {
    let options = p.hand.filter(c => this.canPlay(c));
    if (this.drawnId !== null) options = options.filter(c => c.id === this.drawnId);
    if (!options.length) return null;
    const next = this.players[this.nextIndex()];
    const rank = c => {
      let s = 0;
      if (c.c === 'w') s -= 30; // guarda curingas
      if (next.hand.length <= 2 && ['d2', 'w4', 'skip'].includes(c.v)) s += 60;
      if (c.c === this.color) s += 10;
      if (this.rules.multiPlay) s += 6 * p.hand.filter(o => o.v === c.v).length;
      if (this.rules.sevenZero && c.v === '7') s += p.hand.length > 3 ? 25 : -20;
      s += cardPoints(c) / 5; // livra-se de cartas valiosas
      return s + Math.random() * 4;
    };
    return options.sort((a, b) => rank(b) - rank(a))[0];
  }

  botColor(p, played) {
    if (played[0].c !== 'w') return null;
    const ids = new Set(played.map(c => c.id));
    const count = { r: 0, b: 0, g: 0, y: 0 };
    for (const c of p.hand) if (c.c !== 'w' && !ids.has(c.id)) count[c.c]++;
    return COLORS.slice().sort((a, b) => count[b] - count[a] + (Math.random() - 0.5) * 0.1)[0];
  }

  // ---------- estado ----------
  addLog(text) {
    this.log.push(text);
    if (this.log.length > 40) this.log.shift();
  }

  // eventos recentes: o navegador anima cada um (compra, jogada, troca de mão...)
  event(e) {
    this.lastEvent = { ...e, seq: ++this.seq };
    if (!this.events) this.events = [];
    this.events.push(this.lastEvent);
    if (this.events.length > 40) this.events.splice(0, this.events.length - 40);
  }

  emit() { this.lastActivity = Date.now(); }

  // ---------- serialização (o estado vive no banco entre as requisições) ----------
  toJSON() {
    const o = {};
    for (const k of Object.keys(this)) o[k] = this[k];
    return o;
  }

  static from(data) {
    return Object.assign(Object.create(Game.prototype), data);
  }

  viewFor(pid) {
    const me = this.get(pid);
    const now = Date.now();
    const playing = this.phase !== 'lobby' && this.discard;
    const cur = this.phase === 'playing' ? this.current() : null;
    const deadline = cur && !cur.isBot && this.online(cur, now)
      ? this.turnStartedAt + this.rules.turnSeconds * 1000 : null;
    return {
      code: this.code,
      phase: this.phase,
      you: pid,
      hostId: this.hostId,
      rules: this.rules,
      players: this.players.map(p => ({
        id: p.id, name: p.name, isBot: p.isBot, connected: this.online(p, now),
        count: p.hand.length, called: p.called, score: p.score, wins: p.wins, team: p.team ?? 0,
      })),
      hand: me && playing ? me.hand : [],
      partnerHand: me && playing && this.rules.teams ? (this.partnerOf(me)?.hand || null) : null,
      top: playing ? this.top() : null,
      color: this.color || null,
      dir: this.dir || 1,
      turn: playing ? this.current().id : null,
      drawnId: this.drawnId ?? null,
      pending: this.pending,
      pendingType: this.pendingType,
      deckCount: playing ? this.deck.length : 0,
      deadline,
      winnerId: this.winnerId || null,
      log: this.log.slice(-25),
      seq: this.seq,
      events: (this.events || []).slice(-30),
      now,
    };
  }
}

module.exports = { Game, MAX_PLAYERS, DEFAULT_RULES };
