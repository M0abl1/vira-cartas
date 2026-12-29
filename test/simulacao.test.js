// Partidas inteiras só com robôs e regras sorteadas, conferindo que tudo fecha.
const test = require('node:test');
const assert = require('node:assert');
const { Game, DEFAULT_RULES } = require('../lib/game');

const BOOL_RULES = Object.keys(DEFAULT_RULES).filter(k => typeof DEFAULT_RULES[k] === 'boolean' && k !== 'teams');
const pointsOf = c => (c.c === 'w' ? 50 : /^\d$/.test(c.v) ? Number(c.v) : 20);

function newGame(players, rules) {
  const g = new Game('TESTE');
  g.addPlayer('h', 'Humano');
  for (let i = 1; i < players; i++) g.addBot();
  g.setRules('h', rules);
  return g;
}

function randomRules(i) {
  const rules = { handSize: [5, 7, 10][i % 3] };
  for (const k of BOOL_RULES) rules[k] = i < 100 ? true : Math.random() < 0.5;
  return rules;
}

function playOut(g) {
  g.get('h').lastSeen = 0; // offline: o jogo joga por ele como um robô
  for (let guard = 0; g.phase === 'playing' && guard < 8000; guard++) {
    const jumper = g.rules.jumpIn && Math.random() < 0.3
      ? g.players.find(p => p !== g.current() && p.hand.some(c => g.canJumpIn(c))) : null;
    if (jumper) g.play(jumper.id, [jumper.hand.find(c => g.canJumpIn(c)).id], null, true);
    else g.autoMove();
    const total = g.players.reduce((s, p) => s + p.hand.length, 0) + g.deck.length + g.discard.length;
    assert.strictEqual(total, 108, 'o baralho tem sempre 108 cartas');
  }
  assert.strictEqual(g.phase, 'ended', 'a partida termina');
}

test('500 partidas individuais, de 2 a 6 jogadores', () => {
  for (let i = 0; i < 500; i++) {
    const g = newGame(2 + (i % 5), randomRules(i));
    g.start('h');
    playOut(g);
  }
});

test('500 partidas em duplas, com 4 e 6 jogadores', () => {
  for (let i = 0; i < 500; i++) {
    const n = i % 2 ? 4 : 6;
    const g = newGame(n, { ...randomRules(i), teams: true });
    for (const p of g.players) p.team = Math.floor(Math.random() * 3);
    g.start('h');
    g.players.forEach((p, k) => {
      assert.strictEqual(g.players.indexOf(g.partnerOf(p)), (k + n / 2) % n, 'parceiros frente a frente');
    });
    assert.deepStrictEqual(g.viewFor('h').partnerHand, g.partnerOf(g.get('h')).hand);
    playOut(g);
    const w = g.get(g.winnerId), mate = g.partnerOf(w);
    const expected = g.players.filter(p => p.team !== w.team).flatMap(p => p.hand).reduce((s, c) => s + pointsOf(c), 0);
    assert.strictEqual(w.score, expected);
    assert.strictEqual(mate.score, expected);
  }
});

test('duplas exigem 4 ou 6 jogadores', () => {
  for (const n of [2, 3, 5]) assert.throws(() => newGame(n, { teams: true }).start('h'), /4 ou 6/);
});

test('só o anfitrião troca a dupla dos outros', () => {
  const g = newGame(2, {});
  g.addPlayer('a', 'Ana');
  g.setTeam('a', 'a', 1);
  assert.strictEqual(g.get('a').team, 1);
  assert.throws(() => g.setTeam('a', 'h', 1), /anfitrião/);
});

test('fora das duplas, a mão de ninguém é revelada', () => {
  const g = newGame(4, {});
  g.start('h');
  const v = g.viewFor('h');
  assert.strictEqual(v.partnerHand, null);
  assert.ok(v.players.every(p => !('hand' in p)));
});
