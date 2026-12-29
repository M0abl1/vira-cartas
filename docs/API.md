# API

Todas as rotas usam `POST` com JSON. Erros respondem `{ "error": "mensagem" }`.

| Status | Significado |
|---|---|
| 400 | Jogada ou pedido inválido |
| 404 | Sala inexistente, jogador fora da sala ou rota inexistente |
| 405 | Método diferente de `POST` |
| 500 | Banco não configurado na Vercel |
| 503 | Conflito de gravação persistente ou falha ao gerar o código da sala |

## `/api/create`

```json
{ "name": "Ana", "solo": true, "bots": 3, "rules": { "teams": true } }
```

Só com `solo: true` os robôs (1 a 5) são adicionados. `rules` é opcional. Resposta: `{ "code": "ABCDE", "pid": "..." }`.

Guarde o `pid`: ele identifica você nas outras chamadas e não deve ser compartilhado.

## `/api/join`

`{ "code": "ABCDE", "name": "Beto" }` → `{ "code", "pid" }`. Só funciona na sala de espera. Enviar um `pid` que já está na sala devolve o mesmo jogador.

## `/api/poll`

`{ "code", "pid" }` → estado da sala. Também marca o jogador como conectado e avança o jogo.

## `/api/act`

`{ "code", "pid", "type", ... }` → `{ "ok": true, "view": <estado> }`. Em `leave`, a resposta não tem `view`.

| `type` | Campos | Quem / quando |
|---|---|---|
| `rules` | `rules` | Anfitrião, na sala |
| `team` | `team` (0, 1, 2), `target` opcional | O próprio jogador; o anfitrião para qualquer um; na sala |
| `addBot` | — | Anfitrião, na sala |
| `kick` | `target` | Anfitrião, na sala |
| `start`, `again` | — | Anfitrião, fora de uma partida em andamento |
| `play` | `cardIds`, `color`, `vira`, `target` | Na sua vez, ou ao cortar a vez |
| `draw` | — | Na sua vez |
| `pass` | — | Na sua vez, depois de comprar |
| `lobby` | — | Anfitrião |
| `leave` | — | Qualquer um; durante a partida, um robô assume |

Em `play`: `color` é obrigatório para curingas; `vira` avisa que vai restar uma carta; `target` é com quem trocar a mão no 7.

## Estado da sala

| Campo | Conteúdo |
|---|---|
| `phase` | `lobby`, `playing` ou `ended` |
| `you`, `hostId`, `turn`, `winnerId` | ids de jogadores |
| `rules` | Regras ativas |
| `players` | `id`, `name`, `isBot`, `connected`, `count`, `called`, `score`, `wins`, `team` |
| `hand` | Suas cartas |
| `partnerHand` | Cartas do parceiro em duplas; senão `null` |
| `top`, `color`, `dir` | Carta da mesa, cor atual, sentido (1 ou -1) |
| `drawnId` | Carta recém-comprada que ainda pode ser jogada |
| `pending`, `pendingType` | Compra acumulada e tipo (`d2` ou `w4`) |
| `deckCount` | Cartas no monte |
| `deadline`, `now` | Limite da vez e hora do servidor, em ms |
| `log`, `events`, `seq` | Histórico em texto, eventos para animação e o número do último |
| `code`, `rev` | Código da sala e versão do estado |

Uma carta é `{ "id": 12, "c": "r", "v": "7" }`:

- `c`: `r` vermelho, `b` azul, `g` verde, `y` amarelo, `w` curinga;
- `v`: `0` a `9`, `skip`, `rev`, `d2`, `wild`, `w4`.
