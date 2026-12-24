# VigiaSite

Painel que acompanha sites, registra quedas, organiza pedidos de ajuste e monta o relatório do mês para o cliente.

![Painel do VigiaSite com quatro sites fictícios acompanhados](docs/painel.webp)

> Projeto de portfólio. Na demonstração, clientes, sites, medições e chamados são fictícios. O endereço que você cadastrar nela é checado de verdade.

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
- Conta de demonstração: só o que é da demonstração, mesmo com clientes de verdade no mesmo banco.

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
npm run db:seed      # contas, sites, histórico e chamados fictícios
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

A tela de login tem um botão para entrar em cada uma. Ele só aparece quando há uma demonstração montada no banco, então uma instalação só de uso real não mostra nenhum.

Essas contas não podem trocar e-mail nem senha, e não podem ser removidas. Quem entra com a de administrador não vê nenhum cliente de verdade e não altera nem exclui os sites de exemplo, para o próximo visitante ter o que ver. Também não cadastra WhatsApp nem passa de 10 sites. As regras estão na API, não só na tela.

Para ver um incidente nascer, entre como administrador e cadastre `https://example.com/nao-existe` com checagem a cada minuto. A segunda falha seguida abre o incidente.

### Testes e verificações

```bash
npm test            # precisa do MySQL no ar
npm run lint
npm run typecheck
npm run build
```

Os testes de integração criam bancos próprios, com nome começando em `vigiasite_test_`, e nunca encostam no banco de desenvolvimento.

### Variáveis de ambiente

| Variável                                               | Para que serve                               | Padrão       |
| ------------------------------------------------------ | -------------------------------------------- | ------------ |
| `DATABASE_URL`                                         | Conexão com o MySQL                          | obrigatória  |
| `JWT_SECRET`                                           | Assina a sessão, com 32 caracteres ou mais   | obrigatória  |
| `WEB_ORIGIN`                                           | Endereço do painel, o único liberado no CORS | obrigatória  |
| `API_PORT`                                             | Porta da API                                 | `4001`       |
| `TRUST_PROXY`                                          | Quantos proxies existem na frente da API     | `0`          |
| `RETENTION_DAYS`                                       | Dias de checagem bruta guardados             | `30`         |
| `MIGRATE_ON_START`                                     | Com `true`, cria as tabelas ao iniciar       | desligado    |
| `WORKER_IN_API`                                        | Com `true`, a API também roda o worker       | desligado    |
| `DEMO`                                                 | Com `true`, limpa a demonstração todo dia    | desligado    |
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

A API e o worker não conversam entre si. O banco é o ponto de encontro: a API cadastra o site, o worker encontra na fila. Se um dos dois cair, o outro continua. Em hospedagem que só aceita um processo, `WORKER_IN_API` roda os dois juntos, com o mesmo código.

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

`npm run retention` troca as checagens mais antigas que o prazo por um resumo por dia. Os totais continuam exatos, então o relatório de meses passados não muda. Agende uma vez por dia no cron do servidor. Com `WORKER_IN_API`, a própria aplicação faz isso. Com prazo menor que 30 dias, o gráfico de 30 dias fica incompleto.

### Link rastreável

`/r/apelido-do-site` conta o clique e abre a conversa no WhatsApp. O banco guarda só o site e o horário. O destino é montado pelo servidor, então o link não serve para redirecionar a outro lugar. Acima de 20 cliques por minuto do mesmo IP, o clique deixa de contar, mas a pessoa continua indo para a conversa: atrás do IP de uma operadora pode haver muitos clientes de verdade.

### Dado de outro cliente responde "não encontrado"

Dizer "sem permissão" confirmaria que aquele registro existe. Toda consulta passa pelo filtro de dono, e os testes comparam a resposta de um registro alheio com a de um que nunca existiu.

### Demonstração e uso real no mesmo banco

A senha da demonstração é pública, então ela precisa ser um mundo à parte. Cada cliente tem uma marca, `is_demo`, e o filtro de dono fica em um lugar só: a conta pública só enxerga clientes marcados, e o administrador de verdade só enxerga os outros. Sites, chamados, incidentes e relatórios seguem o cliente.

Os sites de exemplo usam `.example`, um domínio reservado que nunca existe. Para eles o worker grava uma medição simulada, que depende só do site e do horário: por isso o histórico de 30 dias, escrito de uma vez, e as checagens seguintes contam a mesma história. O endereço que um visitante cadastra passa pela checagem de verdade. A regra fica em [`packages/core/prisma/simulated-sites.ts`](packages/core/prisma/simulated-sites.ts).

A limpeza diária usa a mesma marca e nunca toca no que é real. Site de demonstração que cai não gera e-mail nem Telegram, porque qualquer visitante pode cadastrar um endereço quebrado. O nome do cliente é único dentro de cada lado: recusar um nome repetido contaria ao visitante quem é cliente de verdade.

## Publicação

Em produção, a API também entrega o painel. São um endereço só, um banco MySQL ou MariaDB e o worker.

| O quê           | Valor                                 |
| --------------- | ------------------------------------- |
| Node            | 24                                    |
| Instalação      | `npm ci`                              |
| Build           | `npm run build`                       |
| Arquivo inicial | `apps/api/dist/server.js`             |
| Raiz do projeto | a raiz do repositório, não `apps/api` |

Variáveis de ambiente:

```bash
NODE_ENV=production      # cookie seguro (exige HTTPS) e painel servido pela API
DATABASE_URL=mysql://usuario:senha@127.0.0.1:3306/banco
JWT_SECRET=              # gere um só para produção
WEB_ORIGIN=https://painel.exemplo.com
TRUST_PROXY=1            # quantos proxies existem na frente
MIGRATE_ON_START=true    # cria as tabelas que faltam ao iniciar
WORKER_IN_API=true       # quando não dá para rodar o worker à parte
DEMO=true                # monta a demonstração pública
```

- **Worker:** em servidor próprio, deixe `WORKER_IN_API` desligado e inicie um processo a mais com `npm start -w @vigiasite/worker`. É melhor assim: publicar uma versão nova da API não interrompe o monitoramento.
- **`MIGRATE_ON_START`** existe para hospedagem sem terminal. Com terminal, dá para deixar desligado e rodar `npm run db:migrate`.
- **`DEMO`** monta as contas públicas e os clientes fictícios, com 30 dias de histórico. Uma vez por dia, **apaga a demonstração inteira**, com o que os visitantes deixaram, e monta outra. Isso acontece quando a aplicação liga ou, se ela já estiver ligada, em até uma hora depois da meia-noite. Os clientes de verdade não são tocados. Sem a demonstração, deixe desligado.
- **Senha do banco:** símbolos como `@`, `#` e `/` precisam ser codificados na `DATABASE_URL`. Uma senha longa só com letras e números evita o problema.
- **O build roda sozinho no fim da instalação** quando `NODE_ENV=production`. Se a hospedagem não oferecer o comando para escolher, deixe o campo vazio.
- As ferramentas de build ficam em `dependencies` de propósito: há hospedagem que não instala `devDependencies`.

### Na Hostinger

1. Em **Websites → Add website**, crie um site do tipo **Web app** no subdomínio e importe este repositório do GitHub.
2. Use o framework **Other** e o arquivo inicial da tabela. Deixe a pasta de saída vazia. O campo de build pode ficar em **None**, desde que `NODE_ENV=production` esteja nas variáveis.
3. Crie o banco em **Databases** e preencha as variáveis, com `WORKER_IN_API=true`. No endereço do banco, use `127.0.0.1`, não `localhost`.
4. Publique. A primeira abertura demora alguns segundos, enquanto as tabelas são criadas.
5. Em **Advanced → Cron Jobs**, crie uma tarefa a cada 5 minutos com o comando abaixo, trocando o endereço pelo seu.

```bash
curl -s -o /dev/null https://painel.exemplo.com/api/health
```

O último passo é o que mantém o monitoramento vivo. A hospedagem desliga a aplicação quando ninguém acessa, e o worker para junto. A tarefa religa, e o worker checa na hora o que estiver atrasado. Sem ela, o painel continua certo, mas os horários sem visita aparecem como "Sem dados".

Cada push na `main` publica de novo. Se a tela abrir com erro, o motivo está no log da aplicação.

## Fora do escopo

Backup de verdade, registro de domínio, API oficial do WhatsApp, monitoramento por dentro do servidor e cobrança automática.
