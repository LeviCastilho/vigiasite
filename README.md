# VigiaSite

Painel que acompanha sites, registra quedas, organiza pedidos de ajuste e monta o relatório do mês para o cliente.

![Painel do VigiaSite com três sites acompanhados](docs/painel.webp)

> Projeto de portfólio. Os três sites do painel são reais e as medições também: saem das checagens do worker, nunca do seed. Contas e chamados são de demonstração.

## O problema

Quem cuida de sites costuma descobrir que um deles caiu quando o cliente liga. Os pedidos de ajuste se perdem no WhatsApp e, no fim do mês, é difícil mostrar o que foi feito.

O VigiaSite resolve as três coisas em um lugar só. O cliente entra e vê a resposta que importa em uma frase: "Seu site está no ar".

## O que ele faz

**Monitoramento**

- Checa cada site a cada 1, 5 ou 15 minutos: status HTTP, tempo de resposta e validade do certificado SSL.
- Abre um incidente depois de 2 falhas seguidas e fecha na primeira checagem boa, com início, fim, duração e motivo.
- Avisa queda e recuperação por e-mail e Telegram, uma vez por incidente. Sem configuração, só registra no log.
- Mostra o gráfico de resposta de 24 horas, 7 dias e 30 dias.

**Chamados de manutenção**

- O cliente abre o pedido com título, descrição e prioridade, e conversa ali mesmo.
- Status de aberto a concluído, com histórico de quem mudou e quando.

**Relatório mensal**

- Uma folha por cliente e mês, pronta para imprimir ou salvar em PDF: disponibilidade, incidentes, tempo de resposta e o que foi ajustado.
- Conta os cliques no botão de WhatsApp por um link rastreável, sem guardar nenhum dado do visitante.

**Quem vê o quê**

- Administrador: todos os clientes e sites.
- Cliente: só os próprios sites, incidentes, chamados e relatórios.

## Stack

| Parte                           | Tecnologias                                                        |
| ------------------------------- | ------------------------------------------------------------------ |
| Painel (`apps/web`)             | React 19, TypeScript, Vite, Tailwind CSS, TanStack Query, Recharts |
| API (`apps/api`)                | Node, Express 5, Zod, JWT em cookie httpOnly, Argon2id             |
| Worker (`apps/worker`)          | Node, checagem HTTP própria, Nodemailer                            |
| Compartilhado (`packages/core`) | Prisma 7, MySQL 8.4, validação de endereços, cálculos              |
| Testes                          | Vitest, Supertest e Testing Library                                |

## Como rodar

Você precisa de Node 22.22 ou mais novo e de Docker, usado só para o MySQL.

```bash
npm install
cp .env.example .env
```

Preencha o `JWT_SECRET` no `.env`. O próprio arquivo traz o comando que gera um valor. Depois:

```bash
npm run db:up        # sobe o MySQL
npm run db:migrate   # cria as tabelas
npm run db:seed      # sites, contas e chamados de demonstração
npm run dev          # API, worker e painel juntos
```

O painel abre em <http://localhost:5175>.

Para rodar os três processos separados, um em cada terminal:

```bash
npm run dev -w @vigiasite/api
npm run dev -w @vigiasite/worker
npm run dev -w @vigiasite/web
```

### Contas de demonstração

| Perfil        | E-mail                 | Senha (só demonstração) |
| ------------- | ---------------------- | ----------------------- |
| Administrador | `admin@demo.example`   | `demo-admin-vigia`      |
| Cliente       | `cliente@demo.example` | `demo-cliente-vigia`    |

Essas contas não podem trocar e-mail nem senha, e não podem ser removidas. A regra está na API, não só na tela.

Para ver um incidente nascer, entre como administrador e cadastre `https://example.com/nao-existe` com checagem a cada minuto. A segunda falha seguida abre o incidente.

### Testes e verificações

```bash
npm test            # precisa do MySQL no ar
npm run lint
npm run typecheck
npm run build
```

Os testes de integração usam bancos próprios (`vigiasite_test_api` e `vigiasite_test_worker`) e nunca encostam no banco de desenvolvimento.

### Variáveis de ambiente

| Variável                                               | Para que serve                               | Padrão       |
| ------------------------------------------------------ | -------------------------------------------- | ------------ |
| `DATABASE_URL`                                         | Conexão com o MySQL                          | obrigatória  |
| `JWT_SECRET`                                           | Assina a sessão, com 32 caracteres ou mais   | obrigatória  |
| `WEB_ORIGIN`                                           | Endereço do painel, o único liberado no CORS | obrigatória  |
| `API_PORT`                                             | Porta da API                                 | `4001`       |
| `TRUST_PROXY`                                          | Quantos proxies existem na frente da API     | `0`          |
| `RETENTION_DAYS`                                       | Dias de checagem bruta guardados             | `30`         |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | Servidor de e-mail dos alertas               | sem e-mail   |
| `ALERT_EMAIL_FROM`, `ALERT_EMAIL_TO`                   | Remetente e destino dos alertas              | sem e-mail   |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`               | Alertas no Telegram                          | sem Telegram |

## Arquitetura

```
apps/web ──────► apps/api ──────► MySQL ◄────── apps/worker ──────► sites
 painel          sessão,          fila,          reserva, checa      (só HTTP)
                 permissões       histórico      e avisa
                      └──────── packages/core ────────┘
                      banco, validação de endereços, cálculos
```

A API e o worker não conversam entre si. O banco é o ponto de encontro: a API cadastra o site, o worker encontra na fila. Se um dos dois cair, o outro continua.

O painel importa da API só os tipos das respostas. Mudar uma resposta sem ajustar a tela quebra o `typecheck`.

## Decisões técnicas

### Proteção contra SSRF

Quem cadastra um site escolhe para onde o servidor faz requisições. Sem cuidado, daria para usar o monitor como ponte até a rede interna ou até as credenciais da nuvem. As regras ficam em [`packages/core/src/url-safety.ts`](packages/core/src/url-safety.ts):

1. **Só `http` e `https`**, na porta padrão e sem usuário e senha no endereço.
2. **Só IP público.** A regra lista o que é permitido, não o que é proibido, então nenhuma faixa reservada fica esquecida. Cobre localhost, redes privadas, metadados de nuvem, IPv6 e IPv4 disfarçado (`http://2130706433`, `[::ffff:127.0.0.1]`).
3. **Vale depois do DNS.** Um domínio público que aponta para `192.168.0.10` é recusado. A conexão usa exatamente os IPs que passaram na validação, então trocar o DNS no meio do caminho não adianta.
4. **Vale em cada redirecionamento**, com limite de 5.
5. **Limites firmes:** 10 segundos no total e 512 KB de resposta.
6. **É só HTTP.** A página nunca é renderizada e nenhum script dela é executado. O worker se identifica com um User-Agent próprio.

### Nenhum site é checado duas vezes ao mesmo tempo

O worker reserva o site no banco com `SELECT ... FOR UPDATE SKIP LOCKED`, um token e um prazo de 60 segundos. Dois workers pegam sites diferentes em vez de disputar o mesmo. Se um worker cair no meio, a reserva vence e o site volta para a fila. Se ele voltar atrasado, o resultado é descartado, porque o token já é outro.

### Alerta sem repetição

Antes de enviar, o worker marca o aviso no incidente com uma atualização condicional que só um processo consegue fazer. Se nenhum canal funcionar, a marca é desfeita e o aviso sai na próxima checagem. Um índice único impede dois incidentes abertos no mesmo site.

### Números honestos

- A disponibilidade arredonda para baixo: com uma falha em 43 mil checagens aparece 99,99%, nunca 100%.
- Período sem checagem mostra "Sem dados", não 0% nem 100%.
- O incidente conta desde a primeira falha, não desde a que confirmou a queda.
- No relatório, só entra o tempo fora do ar que caiu dentro do mês, no fuso de São Paulo.

### Histórico sem banco infinito

`npm run retention` troca as checagens mais antigas que o prazo por um resumo por dia. Os totais continuam exatos, então o relatório de meses passados não muda. Agende uma vez por dia no cron do servidor. Com prazo menor que 30 dias, o gráfico de 30 dias fica incompleto.

### Link rastreável

`/r/apelido-do-site` conta o clique e abre a conversa no WhatsApp. O banco guarda só o site e o horário. O destino é montado pelo servidor, então o link não serve para redirecionar a outro lugar. Acima de 20 cliques por minuto do mesmo IP, o clique deixa de contar, mas a pessoa continua indo para a conversa: atrás do IP de uma operadora pode haver muitos clientes de verdade.

### Dado de outro cliente responde "não encontrado"

Dizer "sem permissão" confirmaria que aquele registro existe. Toda consulta passa pelo filtro de dono, e os testes comparam a resposta de um registro alheio com a de um que nunca existiu.

## Publicação

1. `npm run build` gera os arquivos do painel em `apps/web/dist` e os servidores em `apps/api/dist` e `apps/worker/dist`.
2. Sirva o painel como site estático, com todas as rotas caindo no `index.html`.
3. No mesmo domínio, encaminhe `/api/` e `/r/` para a API. A barra no fim importa: a regra `/r` também pegaria `/relatorios`.
4. Defina `NODE_ENV=production`, que liga o cookie seguro (exige HTTPS), e `TRUST_PROXY` com o número de proxies.
5. Inicie com `npm start -w @vigiasite/api` e `npm start -w @vigiasite/worker`.

## Fora do escopo

Backup de verdade, registro de domínio, API oficial do WhatsApp, monitoramento por dentro do servidor e cobrança automática.
