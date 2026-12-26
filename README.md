# Escritório XTHYEL

Escritório digital da Agência XTHYEL: aprovações do chefe na primeira tela,
indicadores da meta, as 7 salas com os 22 agentes (cada um com nome próprio, cargo e função), atas de reunião e registro
de atividade. Site próprio, sem depender de link de terceiros: Node puro, sem
dependências, hospedável no plano grátis do Render (mesmo padrão do Bora Show).

## Como publicar (passo a passo curto)

1. Suba esta pasta para um repositório **próprio** no GitHub, ex.: `Thyel/escritorio-xthyel` (privado). Não usar repo de outro projeto.
2. No Render: **New → Web Service**, conecte o repositório. O `render.yaml`
   já define tudo (Node, plano free, start `node server.js`, auto-deploy a
   cada push). Se criar na mão: Build Command vazio, Start Command
   `node server.js`.
3. Em **Environment**, preencha as variáveis:
   - `ADMIN_USUARIO` e `ADMIN_SENHA` — seu login de chefe. (Alternativa:
     deixar os dois em branco e definir `SETUP_CODE` com um código só seu —
     aí o primeiro acesso ao site cria usuário/senha informando esse código,
     e depois o setup fecha sozinho. Sem `ADMIN_*` **e** sem `SETUP_CODE`, o
     setup é recusado por segurança: nenhum visitante consegue criar login.)
   - `EQUIPE_TOKEN` — uma senha longa qualquer que só a equipe (o assistente)
     usa para atualizar status, indicadores, aprovações e atas pela API.
     Sem ela, a API da equipe recusa tudo.
   - `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN` — persistência que
     **nunca apaga em deploy**. Banco **próprio do escritório**: crie um banco
     grátis novo no Upstash só pra ele e copie as 2 variáveis. Não reaproveitar
     banco, repo, serviço nem variável de outro projeto (ordem do chefe:
     escritório é projeto separado, nada misturado com o Bora Show).
4. Deploy. Abra a URL, entre com seu usuário/senha e, no celular, use
   "Adicionar à tela inicial" para instalar como app (PWA).

Sem as variáveis do Upstash o estado fica em `dados/estado.json` no servidor —
funciona, mas o Render grátis apaga o disco a cada deploy. Com Upstash, nada
se perde: o estado inicial (22 agentes, indicadores, atas) só é gravado se o
banco estiver vazio; estado existente nunca é sobrescrito.

## Como a equipe atualiza (sem sincronização manual)

A página busca `/api/estado` sozinha a cada 15 segundos. A equipe escreve pela
API com o cabeçalho `Authorization: Bearer <EQUIPE_TOKEN>`:

| Rota | O que faz |
| --- | --- |
| `POST /api/equipe/status` | `{agente, status, nota}` — atualiza um agente pelo id (`sdr`, `qa`, `ceo`) ou pelo nome (Thiago, Bruno, Thyelzin) |
| `POST /api/equipe/indicadores` | `{faturado, recorrente, comerciosMapeados, ...}` |
| `POST /api/equipe/aprovacao` | `{titulo, descricao, responsavel}` — cria pedido na escalada **CEO → COO → Thyelzin → chefe** (não vai direto ao chefe) |
| `POST /api/equipe/triagem` | `{id, acao, orientacao}` — triagem da etapa atual (CEO, depois COO, depois Thyelzin): `subir` (próximo degrau; do Thyelzin, vai ao chefe), `resolver` (volta pra baixo como tarefa pra equipe executar) ou `devolver` (equipe corrige); orientação obrigatória ao resolver/devolver e registrada na atividade |
| `POST /api/equipe/ata` | `{titulo, resumo, decisoes[]}` — registra reunião (e fecha o pedido de reunião geral) |
| `POST /api/equipe/atividade` | `{agente, texto}` — entra no registro de atividade |
| `POST /api/equipe/reuniao` | `{status:"concluida"}` — fecha o pedido de reunião sem ata |

Hierarquia (cargos e salas como estão, Thyelzin acrescentado antes do chefe): **CEO → COO → Thyelzin → chefe** — só chega ao chefe se o Thyelzin não resolver; resolvido por ele, volta pra baixo como tarefa/orientação pra equipe executar (`POST /api/equipe/tarefa/concluir` fecha a tarefa).
Só logado: `GET /api/estado`, `POST /api/aprovacoes/decidir`
(`{id, decisao:"aprovar"|"recusar"}`) e `POST /api/reuniao-geral` (botão
"Reunião geral" — registra o pedido; a equipe executa e posta a ata).

## Segurança

- Whitelist de arquivos públicos: `server.js` e `dados/` nunca são servidos.
- Senha guardada só como hash scrypt; sessão em cookie HttpOnly assinado
  (HMAC); rate limit no login; headers de segurança (CSP etc.).
- Nenhuma senha/token fica no código: tudo vem de variável de ambiente.

## Rodar local

```bash
node server.js          # http://localhost:3000
PORT=8080 node server.js
```
