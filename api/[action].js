// Função serverless da Vercel: /api/create, /api/join, /api/poll, /api/act
const { handle } = require('../lib/handler');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  try {
    let body = req.body;
    if (typeof body === 'string') body = JSON.parse(body || '{}');
    res.status(200).json(await handle(req.query.action, body));
  } catch (e) {
    if (!e.status) console.error(e);
    res.status(e.status || 400).json({ error: e.message || 'Erro.' });
  }
};
