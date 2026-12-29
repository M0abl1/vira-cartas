# VIRA!

Jogo de cartas online para navegador, no computador e no celular. Combine cores e símbolos, use as cartas de ação e grite **VIRA!** quando restar uma carta.

**Jogar:** https://vira-cartas-phi.vercel.app

## O que tem

- De 2 a 6 jogadores por sala, com amigos (link ou código) e/ou robôs
- Modo **cada um por si** ou **em duplas**, com a mão do parceiro aberta
- Regras da casa configuráveis: várias cartas de uma vez, acumular e rebater +2/+4, 7 troca e 0 gira, cortar a vez e outras
- Animações, sons gerados no navegador e layout para celular
- Um robô assume quando alguém cai; a pessoa pode voltar à partida
- Nenhuma dependência de npm

## Rodar no computador

Precisa do [Node.js](https://nodejs.org) 18 ou mais novo.

```bash
git clone https://github.com/M0abl1/vira-cartas.git
cd vira-cartas
npm start
```

Abra http://localhost:3000. Não é preciso `npm install`. Para jogar pelo celular na mesma rede, use `http://IP-DO-COMPUTADOR:3000`. Outra porta: defina a variável `PORT`.

Sem banco configurado, as salas ficam na memória e somem quando o servidor para.

## Testes

```bash
npm test                    # partidas simuladas e regras; não precisa de servidor

npm start                   # em outro terminal, para os dois abaixo
npm run test:e2e            # 2 jogadores e 1 robô, uma partida inteira pela API
npm run test:concorrencia   # várias pessoas entrando ao mesmo tempo
```

Os dois últimos aceitam outro endereço: `npm run test:e2e -- https://meu-site.vercel.app`. Eles criam salas de verdade no endereço testado.

Não há teste automático da interface; mudanças visuais precisam ser conferidas no navegador.

## Estrutura

| Caminho | Função |
|---|---|
| `lib/game.js` | Regras, turnos, robôs e duplas |
| `lib/handler.js` | Ações da API |
| `lib/store.js` | Onde as salas ficam: Redis ou memória |
| `api/[action].js` | Entrada da API na Vercel |
| `server.js` | Servidor local |
| `public/app.js` | Interface e consulta à sala |
| `public/fx.js` | Animações, confete e sons |
| `public/style.css` | Visual |
| `test/` | Testes |

## Documentação

- [Regras do jogo](docs/REGRAS.md)
- [Arquitetura](docs/ARQUITETURA.md)
- [API](docs/API.md)
- [Publicação na Vercel](docs/DEPLOY.md)
