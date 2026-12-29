// Onde as salas ficam guardadas.
// - Com variáveis do Upstash/Vercel KV: Redis (necessário na Vercel, que não tem memória compartilhada).
// - Sem elas: memória do processo (para rodar localmente com `node server.js`).
const ROOM_TTL_S = 6 * 60 * 60; // salas somem após 6 h sem uso

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

// Grava só se a versão não mudou desde a leitura (evita perder jogadas simultâneas).
const CAS_SCRIPT = `
local cur = redis.call('GET', KEYS[1])
local v = 0
if cur then v = tonumber(string.match(cur, '^(%d+)|')) end
if v == tonumber(ARGV[1]) then
  redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
  return 1
end
return 0`;

async function redis(cmd) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const data = await r.json();
  if (data.error) throw new Error('Banco de dados: ' + data.error);
  return data.result;
}

function split(raw) {
  const i = raw.indexOf('|');
  return { ver: Number(raw.slice(0, i)), json: raw.slice(i + 1) };
}

const redisStore = {
  kind: 'redis',
  async load(code) {
    const raw = await redis(['GET', 'vira:' + code]);
    return raw ? split(raw) : null;
  },
  async create(code, json) {
    return (await redis(['SET', 'vira:' + code, '1|' + json, 'NX', 'EX', String(ROOM_TTL_S)])) === 'OK';
  },
  async save(code, ver, json) {
    return (await redis(['EVAL', CAS_SCRIPT, '1', 'vira:' + code, String(ver), `${ver + 1}|${json}`, String(ROOM_TTL_S)])) === 1;
  },
};

const mem = new Map();
const memoryStore = {
  kind: 'memory',
  async load(code) {
    const r = mem.get(code);
    if (!r || r.expires < Date.now()) return null;
    return { ver: r.ver, json: r.json };
  },
  async create(code, json) {
    if (await this.load(code)) return false;
    mem.set(code, { ver: 1, json, expires: Date.now() + ROOM_TTL_S * 1000 });
    return true;
  },
  async save(code, ver, json) {
    const r = mem.get(code);
    if (!r || r.ver !== ver) return false;
    mem.set(code, { ver: ver + 1, json, expires: Date.now() + ROOM_TTL_S * 1000 });
    return true;
  },
};

if (!URL_ && process.env.VERCEL) {
  console.error('VIRA!: configure o Upstash Redis (KV_REST_API_URL / KV_REST_API_TOKEN) — sem ele as salas não funcionam na Vercel.');
}

module.exports = URL_ && TOKEN ? redisStore : memoryStore;
