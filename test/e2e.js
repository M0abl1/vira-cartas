// Teste ponta a ponta: 2 humanos simulados + 1 robô jogando uma partida inteira pela API.
const BASE = process.argv[2] || 'http://localhost:3000';
const post = async (p, b) => {
  const r = await fetch(BASE + '/api/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const d = await r.json(); if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status }); return d;
};
const canPlay = (c, s) => s.pending ? false : (c.c === 'w' || c.c === s.color || c.v === s.top.v);
(async () => {
  const t0 = Date.now();
  const host = await post('create', { name: 'Ana', rules: { multiPlay: true, stackD2: true, stackW4onD2: true } });
  const guest = await post('join', { code: host.code, name: 'Beto' });
  await post('act', { ...host, type: 'addBot' });
  let v = await post('poll', host);
  console.log('sala', host.code, 'jogadores:', v.players.map(p => p.name).join(', '), 'regras multi:', v.rules.multiPlay);
  await post('act', { ...host, type: 'start' });
  let moves = 0, errors = 0, polls = 0, lastLog = '';
  while (Date.now() - t0 < 240000) {
    for (const me of [host, guest]) {
      const s = await post('poll', me); polls++;
      if (s.phase === 'ended') {
        const w = s.players.find(p => p.id === s.winnerId);
        console.log(`FIM: ${w.name} venceu após ${moves} jogadas humanas, ${polls} consultas, ${errors} erros, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
        console.log('últimos eventos:', s.log.slice(-4).join(' | '));
        return;
      }
      if (s.turn !== me.pid) continue;
      try {
        const c = s.hand.find(c => canPlay(c, s) && (s.drawnId === null || c.id === s.drawnId));
        if (c) await post('act', { ...me, type: 'play', cardIds: [c.id], color: 'r', vira: s.hand.length === 2 });
        else if (s.drawnId !== null) await post('act', { ...me, type: 'pass' });
        else await post('act', { ...me, type: 'draw' });
        moves++;
      } catch (e) { errors++; console.log('erro:', e.message); }
    }
    await new Promise(r => setTimeout(r, 150));
  }
  console.log('TEMPO ESGOTADO');
  process.exit(1);
})().catch(e => { console.error('FALHA', e); process.exit(1); });
