# Arquitetura

```
navegador (public/)
   │  POST /api/create | join | poll | act
   ▼
api/[action].js (Vercel)  ou  server.js (local)
   ▼
lib/handler.js   carrega a sala, aplica a ação, grava
   ├── lib/game.js    regras e estado
   └── lib/store.js   Redis (Upstash) ou memória
```

O servidor decide tudo. O navegador repete algumas regras só para destacar as cartas jogáveis.

## Por que o navegador consulta a sala

Na Vercel cada requisição roda numa função que pode ser outra instância, sem memória compartilhada nem conexão permanente. Por isso o estado da sala fica no Redis e o navegador chama `poll`:

- a cada 1 s com a aba visível;
- a cada 4 s com a aba oculta;
- a cada 2,5 s depois de uma falha.

## O jogo avança durante as consultas

Não há temporizador no servidor. Cada `poll` chama `Game.tick()`, que faz **no máximo uma** jogada automática se já passou da hora: robô, jogador desconectado ou tempo esgotado. Sem ninguém consultando, a partida fica parada.

## Jogadas simultâneas

Cada sala é gravada como `versão|json` na chave `vira:CÓDIGO`. Um script no Redis só grava se a versão ainda for a que foi lida. Se outra jogada chegou antes, `withRoom` relê a sala e reaplica a ação, em até 8 tentativas. A função passada a `withRoom` pode, portanto, rodar mais de uma vez: não coloque nela efeitos externos.

As salas expiram 6 horas depois da última gravação.

O estado enviado ao navegador leva um número `rev`. Respostas com `rev` menor que o atual são descartadas.

## Eventos e animações

`Game.event()` registra o que aconteceu (`deal`, `play`, `draw`, `penalty`, `swap`, `rotate`, `stack`, `skip`, `reverse`, `vira`, `pass`, `shuffle`, `win`), com um número `seq` crescente. O servidor guarda os últimos 40 e envia os últimos 30.

Em `public/app.js`, `render()` separa os eventos novos e `planEvents()` monta uma fila de animações, executadas em ordem. Cartas a caminho da mão ficam escondidas (`hiddenHand`) até pousar. `afterAnims()` revela qualquer carta que tenha sobrado, mesmo se uma animação falhar.

Se a aba está oculta ou há muitos eventos atrasados, a tela vai direto para o estado atual.

## Duplas

`arrangeTeams()` equilibra os times e reordena `players` para intercalar as duplas (A B A B ou A B C A B C). Assim o parceiro fica sempre no lado oposto da mesa. `viewFor()` inclui `partnerHand` só nesse modo.

## Como mudar

**Nova regra da casa:** acrescente em `DEFAULT_RULES` e aplique em `lib/game.js`; acrescente a descrição em `RULE_DEFS`, em `public/app.js`. Se ela muda quais cartas podem ser jogadas, atualize `canPlay` e `stackable` nos dois arquivos.

**Nova animação:** emita o evento em `lib/game.js` e trate-o em `planEvents()`.

**CSS ou JS do navegador:** aumente o `?v=` correspondente em `public/index.html`, para ninguém ficar com a versão antiga.

## Limitações conhecidas

- **O `pid` funciona como senha e é visível na sala.** Ele identifica o jogador na API, mas `viewFor()` envia o `id` de todos. Alguém com conhecimento técnico, dentro da sala, poderia ver a mão ou jogar no lugar de outro. É aceitável entre amigos, não para jogo competitivo. A correção é separar um id público de um token secreto.
- Não há limite de requisições nem contas de usuário.
- Com a consulta a cada segundo, uma jogada pode levar cerca de 1 s para aparecer para os outros.
- Cada consulta usa o Redis; o consumo cresce com o número de pessoas jogando.
