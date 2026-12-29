# Publicação na Vercel

Precisa da [Vercel CLI](https://vercel.com/docs/cli) (`npm i -g vercel`) e de `vercel login`.

## Atualizar o site

```bash
npm test
vercel deploy --prod
```

O envio ao GitHub **não** publica o site: a publicação é feita por esse comando. Para publicar a cada `git push`, conecte o repositório em *Project → Settings → Git*, na Vercel.

Se mudou CSS ou JS do navegador, aumente o `?v=` em `public/index.html` antes.

## Criar do zero

```bash
vercel link
vercel integration add upstash/upstash-kv --name vira-redis --meta primaryRegion=gru1 --meta eviction=true --meta autoUpgrade=false
vercel deploy --prod
```

O segundo comando cria o banco Redis e o conecta ao projeto. As funções rodam em São Paulo (`gru1`, em `vercel.json`); mantenha o banco na mesma região para reduzir a demora.

## Variáveis de ambiente

| Variável | Alternativa aceita |
|---|---|
| `KV_REST_API_URL` | `UPSTASH_REDIS_REST_URL` |
| `KV_REST_API_TOKEN` | `UPSTASH_REDIS_REST_TOKEN` |

São obrigatórias na Vercel. No computador são opcionais. Para usar o banco de verdade localmente (Node 20.6 ou mais novo):

```bash
vercel env pull .env.local
node --env-file=.env.local server.js
```

Nesse caso as salas são as mesmas do site publicado. O `.env.local` contém credenciais e está no `.gitignore`; nunca o envie ao GitHub.

## Conferir depois de publicar

```bash
npm run test:e2e -- https://vira-cartas-phi.vercel.app
```

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| "Banco de dados não configurado" | Faltam as variáveis; adicione-as e publique de novo |
| "Sala não encontrada" | Código errado, sala expirada (6 h) ou servidor local reiniciado |
| Visual antigo após publicar | O `?v=` não foi aumentado; recarregue com Ctrl+F5 |
