// Ações da API do VIRA! — usadas tanto pela Vercel (api/[action].js) quanto pelo server.js local.
const crypto = require('crypto');
const { Game } = require('./game');
const store = require('./store');

class HttpError extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 5 }, () => A[crypto.randomInt(A.length)]).join('');
}

function cleanName(n) {
  return String(n || '').replace(/[<>]/g, '').trim().slice(0, 16) || 'Jogador';
}

function cleanCode(c) {
  return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}

function ensureStore() {
  if (process.env.VERCEL && store.kind !== 'redis') {
    throw new HttpError(500, 'Banco de dados não configurado no servidor (Upstash Redis).');
  }
}

// Lê a sala, aplica `fn` e grava de volta se algo mudou. Repete se outra jogada gravou antes.
async function withRoom(code, fn) {
  code = cleanCode(code);
  for (let attempt = 0; attempt < 8; attempt++) {
    const r = await store.load(code);
    if (!r) throw new HttpError(404, 'Sala não encontrada.');
    const g = Game.from(JSON.parse(r.json));
    const before = g.rev || 0;
    const result = fn(g);
    let after = JSON.stringify(g);
    let rev = before;
    if (after !== r.json) {
      g.rev = rev = before + 1;
      after = JSON.stringify(g);
      if (!(await store.save(code, r.ver, after))) { await sleep(20 + Math.random() * 60); continue; }
    }
    // número de versão para o cliente descartar respostas que chegarem fora de ordem
    const view = result && (result.view || (result.phase ? result : null));
    if (view) view.rev = rev;
    return result;
  }
  throw new HttpError(503, 'Muita gente jogando ao mesmo tempo, tente de novo.');
}

function member(g, pid) {
  const p = g.get(pid);
  if (!p) throw new HttpError(404, 'Você não está nesta sala.');
  return p;
}

const actions = {
  async create(b) {
    ensureStore();
    const pid = crypto.randomUUID();
    for (let i = 0; i < 10; i++) {
      const code = newCode();
      const g = new Game(code);
      g.addPlayer(pid, cleanName(b.name));
      if (b.rules) g.setRules(pid, b.rules);
      if (b.solo) {
        const n = Math.min(Math.max(Number(b.bots) || 3, 1), 5);
        for (let k = 0; k < n; k++) g.addBot();
      }
      if (await store.create(code, JSON.stringify(g))) return { code, pid };
    }
    throw new HttpError(503, 'Não consegui criar a sala, tente de novo.');
  },

  async join(b) {
    ensureStore();
    const pid = b.pid && typeof b.pid === 'string' ? b.pid : null;
    return withRoom(b.code, g => {
      if (pid && g.get(pid)) return { code: g.code, pid };
      const id = crypto.randomUUID();
      g.addPlayer(id, cleanName(b.name));
      g.emit();
      return { code: g.code, pid: id };
    });
  },

  async poll(b) {
    return withRoom(b.code, g => {
      member(g, b.pid);
      const now = Date.now();
      g.touch(b.pid, now);
      g.tick(now);
      return g.get(b.pid) ? g.viewFor(b.pid) : { gone: true };
    });
  },

  async act(b) {
    return withRoom(b.code, g => {
      const p = member(g, b.pid);
      g.touch(p.id);
      switch (b.type) {
        case 'start': g.start(p.id); break;
        case 'addBot':
          if (p.id !== g.hostId) throw new Error('Só o anfitrião pode adicionar robôs.');
          g.addBot(); g.emit(); break;
        case 'kick':
          if (p.id !== g.hostId || g.phase !== 'lobby') throw new Error('Não permitido.');
          if (b.target === p.id) throw new Error('Não dá para remover você mesmo.');
          g.removePlayer(b.target); g.emit(); break;
        case 'leave':
          if (g.phase === 'lobby') g.removePlayer(p.id);
          else g.markOffline(p.id);
          g.emit();
          return { ok: true };
        case 'play': g.play(p.id, Array.isArray(b.cardIds) ? b.cardIds : [b.cardId], b.color, !!b.vira, b.target); break;
        case 'draw': g.draw(p.id); break;
        case 'pass': g.pass(p.id); break;
        case 'rules': g.setRules(p.id, b.rules); break;
        case 'team': g.setTeam(p.id, b.target || p.id, b.team); break;
        case 'lobby': g.backToLobby(p.id); break;
        case 'again': g.start(p.id); break;
        default: throw new Error('Ação desconhecida.');
      }
      return { ok: true, view: g.viewFor(p.id) };
    });
  },
};

async function handle(action, body) {
  const fn = Object.prototype.hasOwnProperty.call(actions, action) && actions[action];
  if (!fn) throw new HttpError(404, 'Não encontrado.');
  return fn(body && typeof body === 'object' ? body : {});
}

module.exports = { handle };
