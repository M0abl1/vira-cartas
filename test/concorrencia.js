// Várias pessoas entrando ao mesmo tempo: ninguém pode se perder.
const B = process.argv[2] || 'http://localhost:3000';
const post = (p, b) => fetch(B + '/api/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
(async () => {
  const h = await post('create', { name: 'Host' });
  // 3 pessoas entrando + 2 robôs + 10 consultas, tudo ao mesmo tempo
  const res = await Promise.all([
    post('join', { code: h.code, name: 'A' }), post('join', { code: h.code, name: 'B' }), post('join', { code: h.code, name: 'C' }),
    post('act', { ...h, type: 'addBot' }), post('act', { ...h, type: 'addBot' }),
    ...Array.from({ length: 10 }, () => post('poll', h)),
  ]);
  const errs = res.filter(r => r.error).map(r => r.error);
  const v = await post('poll', h);
  console.log('jogadores na sala:', v.players.length, '(esperado 6)', v.players.map(p => p.name).join(', '), 'erros:', errs);
  if (v.players.length !== 6 || errs.length) process.exit(1);
})();
