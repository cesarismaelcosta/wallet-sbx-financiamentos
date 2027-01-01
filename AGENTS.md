# AGENTS.md — Wallet SBX Serviços Financeiros

Regras para qualquer IA (ou pessoa) que altere este repositório. Leia inteiro antes de mexer no código.
Na dúvida entre "fazer" e "perguntar", **pergunte**.

Última atualização: 01/01/2027: cache de IPs (`ip_geo_cache`), parâmetros do app (`app_settings`), código HTTP em toda falha e painel Passos.

---

## 1. Processo de trabalho (obrigatório)

1. **Planeje antes de alterar.** Descreva o que vai mudar (arquivos, telas, banco) e espere aprovação.
2. **Não invente.** Nenhum campo, texto, regra, rótulo ("opcional", "recomendado"…) ou comportamento
   que não tenha sido pedido ou que não exista na documentação do parceiro.
3. **Texto do usuário é aplicado exatamente** como foi escrito (acentos, pontuação, ordem).
4. **Siga o padrão que já existe** no código vizinho. Não crie um padrão novo sem aprovação.
5. **Verifique antes de entregar:** `npx tsc --noEmit` (erros no design system protegido são antigos e
   não são seus); confira no banco e nos logs depois de cada teste de envio.
   - **Lint sem erro nos arquivos do pacote.** Todo arquivo criado ou alterado pelo pacote sai sem erro
     de `npx eslint <arquivo>`, inclusive erros que já existiam nele. Não conta `prettier/prettier`
     (formatação). O LEIA traz o comando rodado e o resultado (zero erros). Erro que não dá para corrigir
     sem mudar o funcionamento: pergunte a quem pediu a tarefa antes, nunca use `eslint-disable` por conta própria.
   - **Testes automáticos passando.** Antes de entregar, rode `npx vitest run` no repositório inteiro: todos
     passam. O LEIA traz o comando e o resultado (arquivos e testes que passaram). Teste que quebrou com a
     mudança é corrigido no código, nunca no teste; o teste só muda quando a regra mudou de propósito, com
     aprovação de quem pediu a tarefa. Nunca apague nem pule um teste (`.skip`, `.only`) por conta própria.
   - **Funcionalidade nova ou alterada traz os testes dela no mesmo pacote** (regras em "Testes automáticos",
     seção 9).
6. **Deploy é feito pelo dono do projeto.** Não publique Edge Functions nem rode migrations por conta própria; só quando o dono pedir, e só no dev.
7. **Pacotes para o Lovable (homol):** zip com nome versionado
   (`lovable_sync_AAAA-MM-DD_<tema>[_vN].zip`), com `00_LEIA.md` e prompts numerados.
   **Nunca sobrescreva** um zip já gerado; crie uma nova versão.
8. Respostas curtas e objetivas. Não gaste tokens com relatórios que não foram pedidos.
9. **Ideia não pedida é perguntada antes** (chamada nova a uma API, limite, texto explicativo,
   regra de negócio). "Todos" quer dizer todos os lotes da aba ou da busca, nunca só a página.
10. **Erro de API externa** (Superbid, Webdesk, FIPE) aparece como veio: código HTTP e texto da
    resposta, sem interpretar ("produto não encontrado", "ambiente errado"…).
11. **Erro em janela ou painel aparece dentro dele** (faixa vermelha), nunca só em aviso flutuante,
    que fica atrás da janela.
12. **Ao corrigir um erro, procure o mesmo padrão nos outros arquivos** antes de dar por concluído.
13. **Antes de dizer "pronto", diga o que foi testado e o que não foi.**
14. **Pacote de homologação:** só patch nos arquivos que já existem lá (nunca arquivo inteiro onde há
    login SAML), a partir do último pacote aplicado; configuração vai como SQL no mesmo pacote.

### Ajuda do Sandbox: consultar antes, atualizar depois

- **Antes de desenvolver ou alterar algo, consulte a Ajuda do Sandbox**
  (`src/routes/backoffice.sandbox_.help.lazy.tsx`, tela `/backoffice/sandbox/help`). Ela explica como o app
  funciona e traz o que não está aqui: regras de negócio, integrações, alertas, crons, configuração, secrets e
  etapas de cada parceiro e o roteiro de um ambiente novo.
- **Se a Ajuda e este arquivo disserem coisas diferentes, pergunte a quem pediu a tarefa** antes de seguir.
- **Ao terminar, atualize a Ajuda** quando a mudança alterar uma regra, uma tela ou uma integração. O texto
  descreve o comportamento atual, sem datas de mudança.
- **"Como a Superbid chama a Wallet" e o "ver código" do Sandbox dizem sempre a mesma coisa.** Os dois usam
  `src/lib/sandbox-call-guides.ts`. Quem mudar um campo ou o comportamento da chamada (`src/routes/gate.ts` ou
  `financial-gateway-gate`) atualiza os dois na mesma entrega.

## 2. Arquivos protegidos (não alterar)

- `src/design-system/sbx-design-system-9f1c03/**`
- `src/integrations/supabase/types.ts` (gerado)
- `.env` e qualquer arquivo com credenciais

## 3. Stack e estrutura

- Frontend: React + TypeScript + Vite + TanStack Router (`src/routes/*.lazy.tsx`), componentes de UI do
  design system e `src/components/ui`.
- Backend: Supabase (Postgres + Edge Functions em Deno, `supabase/functions/<função>/`).
- Código compartilhado das funções: `supabase/functions/_shared/` (db, logger, types, crypto, infrastructure…).
- **Bibliotecas externas das Edge Functions: só em `supabase/functions/_shared/deps/`**, um arquivo por biblioteca, com a
  versão exata escrita ali e em nenhum outro lugar:

  | Arquivo | Biblioteca | Para que serve |
  |---|---|---|
  | `supabase.ts` | supabase-js | Cliente do Supabase |
  | `http.ts` | std/http | Servidor que recebe as chamadas |
  | `jose.ts` | jose | Assinar e conferir tokens |
  | `postgres.ts` | postgres.js | Conexão direta com o banco |
  | `nodemailer.ts` | nodemailer | Envio de e-mail |
  | `encoding.ts` | std/encoding | Conversão para base64 |

  - A função importa da pasta (`import { serve } from "../_shared/deps/http.ts"`), nunca do endereço externo
    (`https:`, `npm:`, `jsr:`), e o `deno.json` da função não traz biblioteca.
  - Versão sempre completa (`@2.121.0`), nunca `@2`, `^`, `~` ou sem versão.
  - Biblioteca nova: um arquivo novo na pasta, com o mesmo cabeçalho, e uma linha nesta tabela.
  - Para trocar a versão: consultar falhas conhecidas, mudar só o arquivo dela e rodar todos os testes. Só vale depois
    de publicar de novo as funções que a usam, porque cada função leva uma cópia da pasta.
  - O teste `versoes-das-edge-functions` confere a pasta e a versão exata.
- Jornadas de produto: `src/features/financial-hub/components/products/<tipo>/<produto>/`
  (`steps/StepN*.tsx` + `<produto>.types.ts`), montadas pelo `shared/WizardEngine.tsx` a partir de um manifesto.

Edge Functions principais:

| Função | Papel |
|---|---|
| `orchestrator` | Monta a jornada: visita, entidade, oferta e configuração (`orchestrator_configs`). |
| `orchestrator-configs` | Lê configurações (rules, page_configs, consents) para as telas. |
| `financial-gateway` | Simulação e envio aos parceiros (`simulation-handler.ts` → `<parceiro>-service.ts`) e gravação (`persist-data.ts`). |
| `financial-gateway-webhook` | Recebe avisos dos parceiros (`/financial-gateway-webhook/<parceiro>`). |
| `sbx-simulation-query` | Simulações do cliente logado (tela `/produtos/simulacoes` e botão "Minhas simulações" da home): RPC `get_customer_simulations` e conferência dos lotes na Superbid (`_shared/offer-status.ts`). Mesma segurança da `sbx-offer-query`. |
| `profession-query` | Profissões sugeridas no campo Profissão do Car Equity: RPC `get_profession_types`. Mesma segurança da `sbx-offer-query`. |
| `address-query` | CEP, endereço e cidades do Home Equity (ViaCEP e IBGE), pelo servidor. Exige sessão, limite por IP; a falha vai para `simulation_events`. |
| `wallet-session` | Só no login por cookie (site e API no mesmo domínio). Diz ao site se há alguém logado (nome, login e link do backoffice) e faz o "Sair". Sem o cookie, responde "não". |
| `public-gateway` | Páginas sem login (home, ofertas, `/sbxpay`): botões da home, lotes, visita anônima e login com o destino assinado. `authMode: 'public'`, limite por IP. |
| `screening-daily` | Busca do Screening pelo pg_cron (todo dia, completa), com assinatura HMAC (`CRON_SIGNING_SECRET`, chave única dos jobs do cron). |
| `screening-run` | Busca manual do Screening (botão "Buscar na Superbid"; manager e admin). |
| `fipe-lookup` | "Consultar FIPE" do Screening (aba Pré-selecionados e janela da FIPE; manager e admin). Grava a FIPE no nosso banco. |
| `screening-financing` | Login da pessoa na Superbid (Keycloak, PKCE) e financiamento no produto do Webdesk: Habilitar, Voltar para aprovado e Retirar (manager e admin). |

## 4. Configuração: tudo em `orchestrator_configs`

- **Exceção: parâmetros do app que não são de rota ficam em `app_settings`**: ver "Parâmetros do app (tabela `app_settings`)"
  logo abaixo.
- **Regras e limites ficam em `rules`** (valores mínimos/máximos, prazos, percentuais, tipos bloqueados,
  UFs aceitas, ano mínimo…). Telas e servidor leem do `rules`; **nada fixo no código** além de padrões
  de segurança (defaults) documentados no próprio arquivo.
- Ambiente do parceiro: `integration_details.partner_environment` (`"staging"` ou `"production"`;
  ausente = produção). O gateway grava o valor usado em `raw_payload.partner_environment` da
  simulação; webhooks leem dali (o `db_edge_worker` não lê `orchestrator_configs`: a rota vem só por função do banco).
- Minhas simulações lê a rota gravada no histórico da simulação, porque a rota pode ser editada ou ficar inativa; só a
  vigência das tarifas do cartão compara com a rota de hoje.
- `supabase/seed.sql`: o bucket `logos` e as tabelas de parâmetros, igual em todos os ambientes. O que muda por
  ambiente (ambiente e CNPJ no parceiro, endereços, domínios) entra com valor de exemplo, listado no
  topo do arquivo; o valor real só no banco. Únicos usuários do seed: os dois primeiros
  administradores, já nos alertas do sistema e no e-mail diário do Screening. As cidades
  do IBGE ficam em `supabase/seed_municipalities.sql` e os jobs do banco em `supabase/crons.sql`.
  As profissões da CBO ficam em `supabase/seed_professions.sql`.
- Histórico da simulação no backoffice: `get_backoffice_simulation_details` devolve cada linha de
  `simulation_updates` com `status_id`, `stage_id` e `simulation_details` (genérico). O painel do
  parceiro lê dali o que o webhook gravou (FlowCredi: lista de bancos em `simulation_details.banks`,
  mostrada como veio, sem tradução nossa).
- Categorias da Superbid: `category_types` (`id` = código da Superbid, `product_id` = nosso produto), mantida na
  tela **Categorias** (`/backoffice/categories`). Toda função que grava a categoria da oferta usa
  `_shared/category-types.ts`: código sem cadastro grava sem categoria e gera um alerta, nunca derruba a visita
  nem a simulação. O código aparece na aba Pendentes; ao cadastrar, a RPC corrige as que já chegaram.
- **Alerta por resposta de parceiro:** quem decide é a tela Resultados (`alert_enabled` e `alert_action` em
  `result_partner_types`), nunca o texto da resposta no código. Vale para qualquer parceiro.
- De-para de status de parceiro: `result_partner_types` (`partner_id` + `description` = resposta do
  parceiro → `status_id`), mantida na tela **Resultados** (`/backoffice/results`). Toda função que recebe
  resposta de parceiro usa `_shared/partner-results.ts`. Situação: `is_confirmed` false = Pendente (com
  `status_id` = sugestão do código); true com status = Cadastrado; true sem status = Ignorado. Resposta nova
  entra pendente e gera um alerta: mensagem (Fandi, SBX Pay) fica com o status do código; código de banco
  (FlowCredi) não conta para o status. Ao associar na tela, a RPC corrige as simulações que esperavam.
  Cadastrada, vale o status da tabela, menos Pré-aprovado e Com ofertas, que saem do campo de aprovação do
  parceiro. Resposta nova = linha nova, nunca regra no código.
  Na tela, o status mostrado é sempre o NOSSO (via esse de-para → `status_types`); o código do
  parceiro só aparece como "Status/Etapa parceiro" ou "Retorno do Parceiro / Motivo" (padrão
  PanelSimulation da Fandi, cores neutras, sem vermelho).
- Cascata de configuração: **EVENT > SELLER > PRODUCT > SUBCATEGORY > CATEGORY**.
  Caso específico (ex.: banco fixo para um vendedor) = **nova linha** no nível certo, não chave nova.
- Textos de página em `page_configs`, FAQs em `page_faqs`, aceites em `consent_configs`.
- **Toda chave nova em `rules`/`page_configs` precisa estar editável no Backoffice**
  (`src/routes/backoffice.routes.lazy.tsx`).
- **Botões da home**: colunas `home_key`, `home_status` (`visible`/`coming_soon`/`hidden`),
  `home_order` e `home_offer_filter` (migração de 28/11/2026), lidas pela `orchestrator-configs`
  (`?mode=home`). Botão `visible` com `home_offer_filter` é conferido na Superbid (keyword
  `financiamentosuperbidpay` + o filtro, `pageSize=1`, ambiente do token): total 0 → `no_offers`,
  botão desabilitado com "Aguarde novos lotes". Falha da Superbid mantém `visible`. Filtro vazio
  não confere (cartão, equity, seguros). O filtro é o mesmo da lista (`sbx-offer-query`).
- **Lotes com financiamento**: carros, caminhões, máquinas e imóveis só listam lotes com
  `financiamentosuperbidpay` na descrição (marcação da Superbid). A palavra é configurável em
  `orchestrator_configs.offer_query_keyword` (migração de 28/11/2026, campo "Palavra-chave dos
  lotes" no backoffice), lida pela contagem da home e pela lista (`sbx-offer-query`) com a mesma
  regra: a primeira preenchida entre as linhas do botão (PF e PJ); todas vazias = todos os lotes
  abertos (teste). Sem linha configurada, vale `financiamentosuperbidpay`.

### Parâmetros do app (tabela `app_settings`) (obrigatório) [01/01/2027]

- **O que é:** parâmetro do app que não é de rota (os de rota ficam em `orchestrator_configs`). Uma linha por parâmetro: `key`
  (assunto na frente, ex.: `ip_geo_cache.validity_hours`), `value` em `jsonb`, `description` e as 4 colunas de controle no fim.
  Sem acesso direto: cada assunto lê pela própria função do banco.
- **Um lugar só para mudar:** a tela Parâmetros (Configuração › Parâmetros, `/backoffice/settings`, só admin), pela
  `save_backoffice_app_setting`, que aceita só as chaves da `app_setting_rules` e confere o tipo e os limites. A tela do assunto
  (ex.: Cache de IPs, Rate limit) **só mostra** o valor, com o link para Parâmetros.
- **`app_setting_rules` é a fonte única:** chave, assunto, nome, tipo, mínimo, máximo e padrão. A tela Parâmetros lê a lista
  dela (não tem lista própria). Quem lê um parâmetro (função do banco, cron ou Edge Function) usa o padrão dela quando a linha
  da `app_settings` falta; número fixo no código só como último recurso, igual ao padrão.
- **Parâmetro novo:** linha na `app_setting_rules` (e, se precisar de valor inicial diferente do padrão, no `supabase/seed.sql`),
  a leitura no assunto, a Ajuda (aba do assunto e pergunta da tela Parâmetros) e o teste `parametros-do-app`.
- **Hoje:**
  - `ip_geo_cache.validity_hours`: validade do cache de IPs, de 1 a 72 horas, padrão 24. Lida pela `get_ip_geo_cache`, pela
    `get_backoffice_ip_geo_cache` e pelo job `ip_geo_cache_cleanup`.
  - `rate_limit.<função>`: chamadas por minuto por IP de cada Edge Function, de 1 a 300. O padrão é o `rateLimit` do
    `registry.ts` e tem que ser igual ao da `app_setting_rules` (teste `parametros-do-app`). A `check_rate_limit` usa o que vale
    pela `rate_limit_max`, sem deploy; o bloqueio e o alerta gravam o limite que valeu.

## 5. Nomes

- **Proibido nome de parceiro em chaves de regra, de configuração ou em código genérico**
  (ex.: `flowcredi_bank` ❌ → `fixed_bank` ✅). Nome de parceiro só em arquivos do próprio parceiro
  (`flowcredi-service.ts`, `fandi-service.ts`) e em dados (ids de aceite, nome da instituição).
- Roteamento por `partner_id` e `product_id` (ex.: parceiro 3 → produto 1 Imóveis, 6 Home Equity,
  7 Car Equity). Nunca por flag com nome de parceiro.
- Serviços de parceiro: `supabase/functions/financial-gateway/<parceiro>-service.ts` e
  `<parceiro>-<produto>-service.ts`; webhook: `financial-gateway-webhook/<parceiro>-service.ts`.
- Utilitários genéricos têm nome genérico (`shared/partner-terms.ts`, não `flowTerms.tsx`).

## 6. Dados e status

- **Situação do lote** (`offer_available`, `offer_checked_at` em `visit_offers` e `simulation_offers`;
  `offer_current_value` só em `simulation_offers`): true = aberto para negócio (regra `classifyOfferAvailable`,
  `_shared/upstream-offer.ts`), false = fora de negócio, null = não conferido. **Só se atualiza linha true ou null**;
  depois de false, nada muda. Lote que a Superbid não devolve: na tela do cliente fica como está (pode ser de outro
  ambiente); no Screening, que só consulta produção, vira false. O `offer_value` de `simulation_offers` é o valor
  simulado e nunca muda (o atual vai em `offer_current_value`); em `visit_offers` o `offer_value` é atualizado. Gravação
  só por `save_offer_statuses` ou pelas gravações da visita e da simulação (`_shared/offer-status.ts`).
- Uma simulação por envio/simulação; histórico em `simulation_updates`; condições em
  `simulation_consults`; garantias em `simulation_collateral_home` / `simulation_collateral_vehicle`;
  aceites em `simulation_consents`; oferta em `simulation_offers`.
- `requested_value` = valor do bem; `financed_amount` = valor do crédito.
- Id do parceiro (processo/proposta) em `external_operation_id`.
- Retorno completo do parceiro em `simulations.raw_payload.gateway_response` (sem dados pessoais).
- Os dados que o cliente informa na simulação (`simulation_details`: renda, profissão, CEP,
  endereço, dados do bem etc.) **são gravados**: são dados da simulação. "Sem dados pessoais" vale
  para logs, alertas e o retorno do parceiro guardado em `raw_payload`.
- **Status sempre de `status_types`** (não invente status nem textos de status):
  0 Pendente envio · 1 Aprovada · 2 Recusada · 3 Em análise · 4 Com pendência · 5 Contrato assinado ·
  6 Paga · 7 Cancelada · 8 Falha · 9 Com ofertas · 10 Sem ofertas · 11 Enviado · 12 Pré-aprovado ·
  13 Negado · 14 Em formalização.
- Erros:
  - **erro de regra** (validação, mensagem amigável): `businessError(...)`, nada é gravado;
  - **falha do parceiro** (fora do ar, recusa técnica): grava **Falha (8)** com a mensagem e o detalhe;
  - a tela mostra o erro padrão (`app-error`) com a mensagem do servidor.
- Sem migration (tabela/coluna nova) sem aprovação explícita.

### Migrations

- A pasta `supabase/migrations` começa no baseline `20261217210000_baseline.sql` (estrutura de
  homologação em 17/12/2026, login SAML; os arquivos anteriores foram apagados). Ambiente novo: o
  `supabase db push` roda o baseline inteiro (roteiro na Ajuda do Sandbox, "Roteiro de um ambiente
  novo"). Dev e homologação: o baseline NÃO roda, só é registrado
  (`supabase migration repair 20261217210000 --status applied`). Mudança nova no banco: arquivo
  novo, com data depois do baseline; não editar o baseline. Exceção: quando o dono do projeto pedir, as
  migrations já aplicadas são incorporadas a ele e os arquivos soltos saem.
- Toda tabela nova ou recriada declara: RLS ligado, políticas, permissões
  (`revoke all … from anon, authenticated` e depois só o necessário — o Supabase dá permissões
  amplas a tabelas novas por padrão), triggers, chaves estrangeiras e índices.
- **Coluna nova em tabela que já existe entra na posição certa, nunca no fim.** As colunas de controle (datas e
  usuário: `created_at`, `updated_at`, `created_by`, `updated_by` e equivalentes) ficam sempre por último. Antes
  de rodar, mostre a quem pediu a tarefa a ordem final das colunas. O Postgres só acrescenta no fim, então a migration faz,
  numa transação só:
  1. copia os dados para uma tabela temporária;
  2. recria a tabela com as colunas na ordem certa;
  3. insere os dados de volta;
  4. recria tudo o que a tabela tinha: chave primária, chaves estrangeiras (as dela e as que apontam para ela),
     índices, restrições, valores padrão, identidade ou sequência (com o valor atual), gatilhos, RLS e
     políticas, permissões (`GRANT`) e comentários;
  5. confere que a quantidade de linhas é a mesma de antes.
- **Tabela de cadastro do backoffice tem sempre as quatro colunas de controle, nesta ordem e no fim:** `created_at`,
  `updated_at`, `created_by`, `updated_by`. A RPC de cadastro grava `created_by` e `updated_by`
  (`lower(auth.email())`); as de alteração, só `updated_by`. Nunca criar só uma das duas.
- Recriar tabela (ex.: posicionar coluna): copiar os dados antes de criar os triggers (não gera
  auditoria falsa), recriar tudo com os mesmos nomes, rodar em uma transação (`begin`/`commit`).
- Restrições de valores (ex.: `CHECK` de ações de auditoria) acompanham os valores novos.
- Depois de rodar, conferir: contagem e dados, colunas, políticas, triggers, índices e permissões.
- **TODA função nova ou alterada, SEM EXCEÇÃO, leva no MESMO arquivo do `create function` as três coisas,
  juntas:**
  1. `security definer` com `search_path` fixo;
  2. `revoke execute on function public.<nome>(<args>) from public, anon, authenticated, service_role;`
  3. `grant execute on function public.<nome>(<args>) to <papel que usa>;` — `db_edge_worker` para RPC da
     jornada (chamada pelas Edge Functions, nunca pelo navegador), `authenticated` para RPC do backoffice
     (e a própria função checa usuário e escopo com `is_current_user_backoffice*` / `check_user_role`).

  **Nunca confiar no default do ambiente.** O DEV revoga `public`/`service_role` de função nova por padrão;
  outros bancos (homologação, produção, ambiente novo) NÃO. Um `create function` **sem** as linhas de
  `revoke`/`grant` está ERRADO e não entra em pacote — mesmo que no DEV a função fique restrita por sorte,
  porque em outro banco ela nasce aberta a `public`. A regra vale **inclusive** para função que só lê
  tabelas de jornada (ex.: `get_customer_simulations`, `save_offer_statuses`): o fato de o `db_edge_worker`
  já ler aquelas tabelas não dá permissão de `execute` na função — isso é separado e tem que estar escrito.
- O SQL vai para `Claude outputs/` com nome datado (`AAAAMMDDHHMMSS_<tema>.sql`); o dono do projeto
  roda em cada ambiente.

## 7. Segurança

- **Nenhuma secret em arquivo** (código, `.md`, zip, SQL). Secrets só no Supabase (`Deno.env.get`).
- Nunca registre em log: tokens, secrets, CPF, nome, e-mail, telefone, endereço. Use as funções de
  mascaramento existentes (`maskLead`, `stripPersonal`, `[MASKED]`).
- Webhooks: validar assinatura HMAC (tempo constante; janela de tempo só se o parceiro definir: a
  FlowCredi não define, então não há) **e** confirmar o dado na origem com chamada autenticada;
  aceitar só ids que existem no nosso banco (id desconhecido: 200 e log). Aviso com defeito: 400.
- Valores do cliente (preço, regra, limite) são sempre revalidados no servidor com o `rules` do banco,
  nunca com o que veio do navegador.
- Com login, toda navegação do hub leva `visit_id` e `visit_update_id` (visita pelo `orchestrator`).
  Logado e sem visita na URL (favorito, link colado), `/produtos` e `/sbxpay` seguem o mesmo caminho:
  pedem a visita ao orquestrador; com `PROFILE_UNAVAILABLE`, pedem o login com o destino assinado
  (`callPublicSignin`) e a pessoa volta para a página depois dele.

### Iframe e CSP
Toda página HTML sai com os cabeçalhos de `src/lib/security-headers.ts` (postos pelo `src/server.ts`). É a
lista única: proibido criar outra, afrouxar ou tirar os cabeçalhos para uma tela funcionar.
- **Iframe: nenhum outro site abre a Wallet**, nem a Superbid (`frame-ancestors`). Fora de produção, só o
  editor do Lovable. Não proponha integração por iframe: a chamada é pela ponte `/gate`, em aba.
- **CSP: a página só carrega o que está na lista.** **Está bloqueando:** o que não está na lista
  não carrega, e o navegador escreve o motivo no console. Proibido:
  - script dentro da página sem `nonce` (em rota React, `router.options.ssr?.nonce`; em resposta HTML própria,
    o cabeçalho `CSP_NONCE_HEADER`, como em `gate.ts`);
  - `onclick="…"` e outros eventos escritos no HTML, link `javascript:`, `eval` e `new Function`;
  - script, estilo ou fonte de outro site (CDN, Google Fonts, pixel, tag manager): vai no pacote do projeto;
  - `'unsafe-inline'` ou `'unsafe-eval'` em `script-src`, `*` ou `https:` como endereço liberado.
- **Endereço novo chamado pelo navegador** (API, imagem, iframe, envio de formulário, termos de um parceiro):
  prefira a Edge Function, que não entra na lista. Se tiver de ser no navegador, avise no plano, com o motivo,
  e espere o ok; depois inclua o endereço exato em `security-headers.ts`, no teste
  `cabecalhos-de-seguranca.test.ts` e na Ajuda, na mesma mudança.
- **Antes de dizer "pronto"** em mudança de tela: abra a tela no site montado (`vite build`; no `vite dev` os
  cabeçalhos não saem) e confira o console sem aviso de `Content Security Policy`.
- **Teste no navegador:** no fim do Sandbox, "Testar proteção das páginas" (`src/features/sandbox/`) mostra o que
  passa e o que é bloqueado no ambiente aberto. Mudou a lista, rode depois de publicar.
- O mapa de todas as proteções e seus arquivos fica na Ajuda do Sandbox, aba Segurança. Proteção nova entra lá.

### Selos do card da lista de ofertas (`CardOfferV.tsx`) [01/01/2027]
- **Regra:** se o lote aparece na lista (veio na consulta da Superbid, `statusId` 1), ele aparece para o cliente na
  Superbid e a simulação segue, pela Wallet e pela Superbid (`/gate`): aberto, com o leilão terminado ou vendido. Só o lote
  que a Superbid não devolve mais para (`OFFER_NOT_FOUND`, `hydrate-data.ts`). A consulta à Superbid é pública (sem o token
  do cliente) e não traz vencedor nem comprador: nada de regra em cima de `winner`/`buyer`. Evento privado: a opção da rota `rules.allow_private_events = false` só tira
  esses lotes da lista de ofertas (`offer-query.ts`); não barra simulação. `OFFER_NOT_AVAILABLE` não é mais gerado. A busca do lote pelo id é `findUpstreamOffer` (`_shared/upstream-offer.ts`).
- **Selos (um só por card: Vendido > Encerrado > Fora da faixa):** **Vendido** (`sold`) e **Encerrado** (leilão ou tomada
  de preço com a data de fim no passado, `isOfferClosed`) são só o selo: o botão de simular continua. **Encerrado** também
  quando o botão recebe `OFFER_NOT_FOUND`: aí foto em cinza, preço riscado e sem botão. **Fora da faixa:** valor fora do
  financiável do produto, sem botão (espaço mantido). O painel do lote (`OfferPreviewSheet.tsx`) segue a mesma regra.

### Páginas sem login
- Só a home (`/produtos`), a lista de ofertas (`/produtos/ofertas`) e `/sbxpay` abrem sem login
  (`isPublicPath` em `produtos.lazy.tsx`). As jornadas exigem login. Página nova sem login: plano antes.
- Sem sessão, a tela só chama a `public-gateway` (`callPublicVisit`, `callPublicHome`,
  `callPublicSignin` e `fetchOffersQuery` com `isPublic`). Ela não lê nem devolve dado de cliente.
- **Home numa seção**: `/produtos?secao=<id>` (ids do menu: `seguranca`, `cartao`, `veiculos`,
  `imoveis`, `emprestimos`, `seguros`) abre a home rolada até a seção; vale em link, `target_url` da
  ponte `/gate` e depois do login. Use query, nunca `#` (se perde na ponte, no orquestrador e no servidor).
- A visita anônima é gravada pela `public-gateway` (`PUBLIC_VISIT`, UTMs da URL). Depois, a URL fica com
  `visit_id`/`visit_update_id` no início e sem UTMs (`visitSearch`).
- **Assinatura da visita anônima (`visit_sig`)**: feita no servidor (`_shared/visit-signature.ts`,
  `SIGNING_SECRET` com prefixo `visit:`, ver `_shared/signing-secret.ts`). **Nunca vai na URL**: fica só no `sessionStorage` da aba
  (`saveVisitSignature`/`visitSignatureFor` em `gateway.ts`). Sem ela, a visita não continua nem vai
  para o login: abre uma visita nova. Link copiado ou outra aba nunca levam a visita.
- **Dono da visita**: gravado só no login (`sbx-auth`), e só se a visita do destino assinado
  (`handoff_token`) não tiver dono e a assinatura conferir; senão, visita nova. Um dono por visita
  (índice único `visit_entities_visit_id_key`); a gravação do dono é síncrona no `orchestrator`.
- O destino do login (`handoff_token`, 15 min) é montado só no servidor (`_shared/session-guard.ts`,
  `public-gateway ?action=signin` ou `financial-gateway-gate`); a tela nunca monta destino de login por
  conta própria.
- **Ação pedida antes do login**: o destino assinado leva a ação (`action=CONSULT`, `offer_id`,
  `product_id`, `_shared/s2s.ts`). Depois do login o `sbx-auth` refaz o CONSULT e o orquestrador decide a
  rota (simulação ou formulário). Nunca rota fixa nem retomada pela tela. Falha do CONSULT: login vale e
  vai para `JOURNEY_ERROR_ROUTE` (`_shared/app-routes.ts`). Visita do destino de outro cliente: home.
- **Ponte `/gate` sem token** (pessoa sem login na Superbid): com `target_url`, abre a página sem login;
  com oferta ou produto, a função responde `UNAUTHORIZED` com o login e a ação assinada.
- A chave pública do projeto no `Authorization` não é sessão: `_shared/auth.ts` a ignora (sem sessão =
  `UNAUTHORIZED`). Sessão só pelo token sbX (`x-session-token` ou cookie).

### Modelo de segurança do banco

Três tipos de acesso, sempre com RLS ligado em **todas** as tabelas de `public`:

| Quem | Como acessa | O que pode |
|---|---|---|
| Cliente do hub (Superbid) | Nunca usa Supabase Auth. O navegador só chama Edge Functions (chave `anon`) com o token de sessão sbX. | `anon`: nenhuma permissão de tabela. Nada de dados de clientes. |
| Edge Functions | Validam sessão/assinatura (`withSecurity`, rate limit em `edge_rate_limits`) e acessam o banco no servidor pela conexão direta (`_shared/db.ts`), com o papel **`db_edge_worker`** (privilégio mínimo). A chave secreta (`service_role`) ficou só com as contas de login (`auth.admin` e `auth.getUser`), as imagens do Storage e as funções do rate limit. | `db_edge_worker`: só as tabelas das jornadas (visitas, simulações, fila de e-mail e as de domínio que a jornada usa). Nunca apaga. **Não** lê tabelas do backoffice, rotas, e-mails enviados nem destinatários dos alertas: quando precisar de algo de lá, uma função `security definer` que devolve só o necessário, com `execute` só para `db_edge_worker` (ex.: `has_backoffice_access`). É o **único** caminho de escrita dos dados do hub. |
| Usuário do backoffice | Supabase Auth (`authenticated`) + cadastro ativo em `backoffice_users`. | Nenhum acesso direto a tabela, nem de leitura. Tudo por RPCs `get_backoffice_*` / `save_*` / `create_*` / `toggle_*` (`security definer`, `search_path` fixo) que checam o usuário (`is_current_user_backoffice`, `is_current_user_backoffice_admin`, `check_user_role`) e o escopo (`allowed_partners` / `allowed_products`). Gestão de usuários pela Edge Function `manage-backoffice-users` (só admin). Quem entra com Google, tem e-mail de domínio ativo em `allowed_email_domains` e não está em `backoffice_users` pode **pedir acesso** (só produtos + motivo) pela mesma função; o admin libera (parceiros marcados pelos produtos) ou recusa com motivo. |

Regras:
- Políticas: `Leitura_Staff` (leitura para admin/manager/viewer via `check_user_role`) e
  `Acesso_Admin_Total` (só admin: domínios, auditoria de usuários, histórico de login).
  Tabela **só servidor** (ex.: `edge_rate_limits`, `edge_rate_limit_blocks`,
  `backoffice_access_requests`): RLS ligado **e** a política restritiva que nega o navegador, para
  não deixar tabela sem política (o Supabase avisa "RLS Enabled No Policy"):
  `create policy "Sem_Acesso_Direto" on public.<tabela> as restrictive for all to anon, authenticated using (false) with check (false);`
- **Tabelas fechadas para `anon`, `authenticated` e a chave secreta (`service_role`).** Código novo nunca usa a chave secreta nem
  `.from("<tabela>")` nelas; usa o caminho da lista:

  | Tabelas | Caminho das Edge Functions |
  |---|---|
  | `visits` e `visit_*`; `simulations` e `simulation_*` (menos `simulation_events`); `notification_outbox` | `sql` (`_shared/db.ts`): lê, inclui e altera |
  | `financial_institutions`, `financial_institution_partners` | `sql`: lê; no de-para, também inclui |
  | `category_types`, `result_partner_types` | `sql`: lê; em `result_partner_types`, também inclui e altera |
  | `partners`, `product_types`, `stage_types`, `status_types` | Só por função: `get_partner_product_names` (`_shared/partner-product-names.ts`) |
  | `orchestrator_configs` | Só por função: `get_journey_routes`, `get_home_routes`, `get_offer_search_routes`, `get_active_route_partners` |
  | `notifications`, `notification_alert_recipients` | Só por função: `archive_sent_notification`, `get_active_alert_recipients` |
  | `backoffice_users`, `backoffice_user_details`, `backoffice_access_requests`, `allowed_email_domains` | Só por função, na `manage-backoffice-users` (ex.: `save_backoffice_user`, `get_backoffice_access_state`) |
  | `login_history`, `login_history_details` | Só por função, na `log-access`: `get_pending_login_locations`, `save_login_location` |
  | `screening_*`, `profession_types`, `simulation_events` | Só pelas funções de cada assunto |
  | `edge_rate_limits`, `edge_rate_limit_blocks` | Só por função, com a chave secreta: `check_rate_limit`, `count_rate_limit_blocks` |
  | `ip_geo_cache`, `app_settings` | Só por função: `get_ip_geo_cache`, `save_ip_geo_cache` (`_shared/infrastructure.ts`); a tela Cache de IPs, por `get_backoffice_ip_geo_cache` e `delete_backoffice_ip_geo_cache`; a tela Parâmetros, por `get_backoffice_app_settings` e `save_backoffice_app_setting` |

  Nenhuma tabela fica aberta para a chave secreta nem para o `authenticated`. Os filtros das telas do backoffice vêm de
  `get_backoffice_filter_options` (`src/lib/backoffice-filter-options.ts`).
- **Arquivos por assunto** em `_shared`: `own-entity.ts` (cadastro da própria pessoa), `notification-hydrate-data.ts` (lê a fila e os
  destinatários), `notification-persist-data.ts` (grava a fila e arquiva), `orchestrator-configs.ts` (rota da jornada),
  `home-products.ts` (botões da home) e `offer-query.ts` (lista de ofertas). Usar o que existe antes de escrever consulta nova.
- Tabela nova de dados: **sem** permissão para `anon`/`authenticated`/`service_role`; leitura do backoffice por
  RPC com checagem de usuário e escopo, nunca por `select` direto.
- **Padrão de acesso ao banco pelas Edge Functions** (`_shared/db.ts`, papel `db_edge_worker`):
  1. Antes de consultar uma tabela, confirmar que o `db_edge_worker` tem permissão nela
     (`has_table_privilege('db_edge_worker', 'public.<tabela>', 'select')`). Não ampliar as
     permissões desse papel para "fazer funcionar".
  2. Dado fora das tabelas das jornadas (ex.: `backoffice_users`): criar função `security definer`
     com `search_path` fixo que devolve **só o necessário** (ex.: `true/false`), com
     `revoke execute … from public, anon, authenticated` e `grant execute … to db_edge_worker`.
     Exemplo: `has_backoffice_access(login)`.
  3. A Edge Function chama a função (`select public.<função>(${valor}) as ok`), nunca a tabela.
  4. Falha na consulta não derruba o fluxo do cliente quando o dado é só de exibição (devolve o
     padrão seguro, ex.: `false`) e fica registrada no log, sem dados pessoais.
- **Backoffice só com sessão de login Google** (migração de 23/11/2026): toda função que libera
  acesso (`current_backoffice_actor`, `check_user_role`, `is_current_user_backoffice*`,
  `get_backoffice_session`) exige no token `amr @> [{"method":"oauth"}]` e
  `app_metadata.providers ? 'google'`; função que lê `backoffice_users` pelo e-mail do token usa
  `case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end`. A Edge Function
  `manage-backoffice-users` aplica a mesma regra (`isGoogleSession`). Função nova do backoffice:
  use `current_backoffice_actor()` em vez de ler o e-mail do token direto.
- **Chaves do Supabase nas Edge Functions**: só pelas chaves novas, via `_shared/supabase-keys.ts`
  (`getSupabaseSecretKey()` lê `SUPABASE_SECRET_KEYS`, `getSupabasePublishableKey()` lê
  `SUPABASE_PUBLISHABLE_KEYS`, ambas na chave `"default"`). Nunca ler `SUPABASE_SERVICE_ROLE_KEY`
  nem `SUPABASE_ANON_KEY` (descontinuadas). A chave nova não é JWT: entre funções vai no cabeçalho
  `apikey`, nunca em `Authorization: Bearer`. Nunca logar nem mandar ao navegador.
- **Chave do Supabase no front**: só a publishable (`sb_publishable_...`) em
  `VITE_SUPABASE_SB_PUBLISHABLE_KEY`, lida só por `src/lib/supabase-public-key.ts`
  (`SUPABASE_PUBLIC_KEY`, `publicKeyHeaders()`). O Lovable injeta a chave antiga em
  `VITE_SUPABASE_PUBLISHABLE_KEY`/`VITE_SUPABASE_ANON_KEY` por cima do `.env`: não usar.
- **Segredos fora do banco e do log**: todo `raw_payload` gravado passa por `stripSecrets`
  (`_shared/strip-secrets.ts`), que troca por "[OCULTO]" só os campos de segredo (`chaveAcesso`,
  `urlCallback`, tokens, `authorization`, `signature`, senhas) e mantém o resto (pedido e resposta
  do parceiro, para investigar erro). O `debugLog` usa a mesma lista. Campo de segredo novo: incluir
  em `SECRET_KEYS`.
- **Log de erro**: só com `logError(contexto, erro, extra?)` (`_shared/logger.ts`): código e mensagem
  curta, nunca o objeto inteiro (erro do Postgres pode trazer CPF/e-mail no detalhe). `debugLog` só
  com `DEBUG_MODE = "true"` (desligado por padrão; em dev configure a variável).
- **Domínios aceitos: lista única** em `supabase/functions/_shared/allowed-domains.ts`, lida pelo React e
  pelas Edge Functions. Proibido criar outra lista ou conferir domínio à mão. Mudou: publicar o site e as
  funções. Homologação e produção não aceitam `localhost`; só o projeto de dev aceita (diferença
  proposital: não levar esse arquivo de um para o outro).
  **Não mover para `src`:** a publicação das funções só leva `supabase/functions`; fora dela, as funções não
  encontram a lista. O React importa de `_shared` (como o `alert-catalog.ts`), então o arquivo não pode ter
  segredo nem código só do servidor (`Deno`, banco): o conteúdo vai para o site.
- **Origem do `financial-gateway-gate`**: só aceita pedido com `Origin` nessa lista, checado antes de ler o
  corpo (`GATE_ORIGIN_NOT_ALLOWED`). O Lovable sai sozinho em produção (`FRONTEND_URL` em `sbxos.com`) e segue aceito em
  homologação até ela ter endereço definitivo.
- **Anexos de e-mail**: o `notification-gateway` só baixa `logos/<arquivo>` (bucket `logos`).
- **Imagens do bucket `logos`**: o seed cria o bucket e a pasta `supabase/storage/logos/` guarda as imagens que um
  ambiente novo recebe. Arquivo novo no bucket que o app usa entra nessa pasta, na tabela da aba "Imagens (bucket
  logos)" da Ajuda e, se o ambiente novo precisar dele, no roteiro da aba Ambiente novo. Só PNG de até 1 MB.
- **Bancos** (tela `/backoffice/financial-institutions`): `simulations.financial_institution_id` é sempre o NOSSO banco
  (`financial_institutions.id` = COMPE, ou 9001+ sem COMPE), nunca o código do parceiro. Toda função que recebe banco de
  parceiro passa por `resolveInstitutions` (`_shared/financial-institutions.ts`), que usa o de-para
  `financial_institution_partners`; nada de lista de bancos no código. Banco sem associação → simulação gravada com o banco
  vazio, código em `simulation_details.financial_institution_partner_code` e alerta; ao associar na tela (aba "Pendentes"), a RPC corrige as
  simulações. Logos: `<banco>_400_400.png` (telas, arquivo quadrado) e `<banco>_email_96.png` (e-mails, canto
  arredondado no arquivo), enviadas pela tela.
- **De-paras nas Edge Functions** (`_shared/financial-institutions.ts`, `partner-results.ts`, `category-types.ts`):
  leitura e gravação com `sql` (`db_edge_worker`); o cliente com a chave secreta, criado uma vez no módulo, é só para o alerta; falha
  nunca bloqueia a gravação. Banco e resposta: a falha grava sem a informação. Categoria: a falha mantém o código que
  veio, porque a tela Categorias não corrige oferta de categoria já cadastrada. Banco e resposta novos: um alerta por
  linha criada, sem limite por hora. Alerta que pode repetir (categoria, webhook): limite com `claim_rate_limit_alert`
  pelo `sql`, nunca só na memória da instância. De-para novo segue o mesmo padrão.
- **Fila de e-mail** (`notification_outbox`): `pending` → `processing` (dispatcher) → `sending`
  (gateway trava numa única operação antes de enviar; chamada repetida responde 409 sem enviar,
  migração de 17/12/2026) → sai da fila e vai para `notifications` (função `archive_sent_notification`). Ler e gravar a fila só por
  `_shared/notification-hydrate-data.ts` e `_shared/notification-persist-data.ts`. O dispatcher chama o gateway
  assinando com o `SIGNING_SECRET` (prefixo `notify:`, hora + corpo, 60 s,
  `_shared/internal-signature.ts`) e o corpo leva só o `id`: nenhum dado do cliente na chamada.
  Status novo na fila: incluir no CHECK `notification_outbox_status_check`.
- **Permissões de tabela** (migração de 25/11/2026, registro do banco real): `anon`, `authenticated` e `service_role` sem acesso
  a nenhuma tabela (Modelo de segurança do banco).
  Tabela nova de dados: `revoke all … from public, anon, authenticated, service_role` na própria migration.
- RPC que pode dar erro de banco previsível (ex.: registro repetido) devolve um código
  (`email_in_use`, `domain_in_use`), nunca a mensagem do Postgres; a tela traduz o código.
- Perfis do backoffice: `admin`, `manager`, `viewer`. Telas e RPCs administrativas exigem `admin`.
  Admins: só os cadastrados como `admin` em `backoffice_users` (os demais são `manager`).
- **Pedido de acesso** (`backoffice_access_requests`, migração de 23/11/2026): tabela só servidor
  (política `Sem_Acesso_Direto`, migração de 23/11/2026); só a Edge Function `manage-backoffice-users` lê e grava, por função do banco com o `db_edge_worker`. Só login **Google**, domínio
  ativo e um pedido pendente por vez. E-mails do pedido/liberação/recusa pela `notification_outbox`.
- **Erros de Edge Function**: nunca devolver ao navegador a mensagem do banco (`error.message`);
  devolver um código (`email_in_use`, `database_error`…) e registrar o detalhe só no log.
- Dados pessoais: mascarar com `mask_document` / `mask_email` / `mask_phone` nas RPCs de listagem;
  visualização de dado completo registrada (`log_pii_view`).
- Auditoria: mudanças em `backoffice_users` registradas por trigger em `backoffice_user_details`.
- Tela nova do backoffice: incluir a rota na lista de páginas da RPC `log_access_event` (migration);
  fora da lista, a Auditoria grava `/backoffice/unknown_route`.
- Nenhum dado de cliente é lido pelo navegador direto das tabelas.
- **Sandbox**: só em `/backoffice/sandbox` (e `/backoffice/sandbox/help`), para **admin** do backoffice
  (login do backoffice + perfil admin, checados em `backoffice.lazy.tsx`). Não existe `/sandbox` fora
  do backoffice. O link "Backoffice" no avatar do hub aparece só com a marca `backofficeAccess` do
  token de sessão (login da Superbid em `backoffice_users.sbx_login` de usuário ativo) e não autoriza
  nada.
- **IP do cliente**: sempre de `cf-connecting-ip` (definido pela Cloudflare) ou do IP assinado entre
  funções (`_shared/client-ip.ts`); nunca de `x-client-ip` sem assinatura nem do 1º item do
  `x-forwarded-for` como fonte principal (o cliente pode enviá-los). Vale para Edge Functions e
  funções do banco (regra SBXW-17).
- **Geolocalização**: o `cf-ipcountry` só chega ao BANCO (PostgREST, ex.: `log_access_event`); nas Edge
  Functions ele NÃO chega (diagnóstico de 2026-12-16). Nunca afirmar que um cabeçalho chega sem testar
  na própria Edge Function. País, estado e cidade vêm da `resolveGeoFallback` (`_shared/infrastructure.ts`,
  ipgeolocation.io, secret `IP_GEOLOCATION_API_KEY`, desde 2026-12-17): chamada pela
  `captureInfrastructure` na gravação de visitas, simulações e consentimentos e pelo job
  `resolver-geo-login-history` (`log-access`) para o `login_history`. Espera máxima de 2 s, pausa de
  60 s depois de falha e memória de 1 h por IP; plano gratuito de 1.000 consultas/dia. Nunca logar a
  URL da consulta (leva a chave) e nunca segurar a tela esperando geo.
  **Cache de IPs** [01/01/2027]: antes do serviço, a `resolveGeoFallback` procura o IP na memória da função e depois no
  banco (`ip_geo_cache`, `get_ip_geo_cache`, sempre esperando a resposta, sem limite de tempo: só erro do banco segue
  para o serviço), válido pelas horas de `ip_geo_cache.validity_hours`
  (`app_settings`). A resposta boa do serviço vai para o cache (`save_ip_geo_cache`) em segundo plano. O cache é do site e
  do backoffice juntos; o job `ip_geo_cache_cleanup` (de hora em hora) apaga os vencidos, e a tela Cache de IPs
  (/backoffice/ip-cache, só admin) mostra, muda a validade, limpa e mostra a última execução do job. Cada consulta real ao serviço escreve
  "[sbX Infrastructure] Consulta ao ipgeolocation.io." no log, sem o IP. O cache usa a mesma conexão da Edge Function
  (`sql` do `_shared/db.ts`, carregado só na primeira consulta), a que grava logo depois: nunca abrir uma conexão só para
  o cache (cada conexão nova leva até cerca de 1,8 s para abrir). O job `log-access` agrupa os acessos por IP e procura
  uma vez por IP. Cada leitura escreve "Cache de IPs respondeu em N ms." no log. Sem banco, segue direto para o serviço. Não aumentar o `max` do
  `_shared/db.ts` para resolver fila: o limite real é o pool do Supavisor. Consulta nova de geo passa sempre pela
  `resolveGeoFallback`, nunca direto no serviço.
- **Funções do banco documentadas no código** (obrigatório): toda função, trigger ou tabela do banco
  usada pelo código tem o SQL no comentário de cabeçalho do arquivo que a usa (ex.:
  `backoffice.users.lazy.tsx`, `backoffice.consults.lazy.tsx`, `AuthContext.tsx`,
  `_shared/backoffice-access.ts`). Formato:

  ```ts
  /**
   * -------------------------------------------------------------------------
   * [BANCO] <nome da função> — migração <AAAAMMDDHHMMSS>
   * -------------------------------------------------------------------------
   * CREATE OR REPLACE FUNCTION public.<nome>(<parâmetros>) RETURNS <tipo>
   *   SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
   * AS $$ <corpo completo> $$;
   * REVOKE EXECUTE ON FUNCTION ... FROM public, anon, ...;
   * GRANT EXECUTE ON FUNCTION ... TO <papel>;
   */
  ```

  - Função nova: o bloco entra no arquivo que a chama, na mesma entrega da migration.
  - Função alterada: o bloco é atualizado (SQL e número da migration) em **todos** os arquivos que a
    descrevem.
  - Tabela/coluna nova ou alterada: descrever colunas, índices, RLS/políticas e permissões no mesmo
    formato, com a migration.

- **Catálogo das RPCs** (obrigatório): toda função do banco em `public` tem uma entrada em
  `src/lib/sandbox-rpc-catalog.ts` (grupo Backoffice, Screening, Jornada, Segurança ou Sistema; para que serve;
  parâmetros; retorno; quem executa; arquivos que chamam) e o `comment on function` com o mesmo texto
  (`<grupo>: <objetivo>`). Função nova, alterada ou apagada: atualizar o catálogo e o comentário na mesma entrega
  do SQL, além do bloco [BANCO] acima. A aba "RPCs do banco" da Ajuda do Sandbox mostra o catálogo, lê o código
  atual no banco (`get_backoffice_rpc_catalog`, só admin) e avisa o que estiver diferente; o teste
  `catalogo-rpcs.test.ts` confere o catálogo e os arquivos citados. O código das funções nunca entra no catálogo
  (o arquivo vai para o site).

- **Extensões** ficam no esquema `extensions`, nunca em `public` (migração de 23/11/2026:
  `pg_trgm`, `pg_net`). Funções usam `search_path` fixo (`public, pg_temp`).
- **Trigger novo, alterado ou apagado** (obrigatório): atualizar na mesma entrega a aba "Triggers (gatilhos do banco)" da
  Ajuda do Sandbox (a lista, o que a função faz e a quantidade). Nome: `trg_<acao>_<tabela>`. O teste
  `eventos-das-simulacoes.test.ts` falha se faltar algum.
- **pg_cron + pg_net**: `processar-notificacoes-pendentes` (a cada minuto → `notification-dispatcher`)
  e `resolver-geo-login-history` (a cada 5 min → `log-access`) chamam as funções por
  `net.http_post`. Sem a `pg_net`, os e-mails e a geolocalização param.
  `screening-daily` (todo dia às 20h de Brasília, `0 23 * * *` UTC) chama a função de mesmo nome com HMAC.
  Os três jobs usam uma chave só: `cron_signing_secret` no Vault e o mesmo valor no secret
  `CRON_SIGNING_SECRET`; a assinatura é de `cron:v1|<nome-da-função>|<horário>` (`_shared/hmac.ts`).

- **`supabase/config.toml`**: nunca enviar o arquivo inteiro em zip; só a mudança pedida. **Toda**
  Edge Function tem a sua seção `[functions.<nome>]` com `verify_jwt = false`, porque quem valida a chamada é a própria
  função (sessão, assinatura ou limite); tirar isso quebra o site, o botão da Superbid (`financial-gateway-gate`), os
  retornos da FlowCredi (`financial-gateway-webhook`), o backoffice (`manage-backoffice-users`) e o cron do Screening
  (`screening-daily`). Função nova entra com a sua seção; o teste `seguranca-assinaturas` confere.

### Alertas e e-mails

- Alerta de sistema: `_shared/alert.ts` (`dispatchSystemAlert` / `sendSystemAlert`), que escapa o
  HTML e grava na `notification_outbox`. Erro que acontece **antes de existir sessão sbX** (ex.:
  `financial-gateway-gate`) dispara o alerta no servidor; a tela não envia, porque
  `notification-system-message` exige sessão sbX e recusaria (401).
- **Grupos de alerta** (`_shared/alert-catalog.ts`): Acesso, Integração, Operação e Segurança. Todo alerta novo
  entra nesse catálogo com o seu grupo e o que fazer ao receber (`action`); o envio, a tela `/backoffice/alerts` e a
  aba Alertas da Ajuda do Sandbox leem dele, e a chave é obrigatória em `sendSystemAlert`. Vai só para os
  destinatários ativos do grupo (`notification_alert_recipients.alert_categories`);
  grupo sem ninguém ativo → todos os ativos, com aviso no e-mail. Quem define o grupo é o servidor, nunca o navegador.
- **Inativar usuário inativa os alertas dele** (mesmo e-mail), no banco, pelo gatilho `inactivate_user_alerts`: no
  backoffice, os alertas do sistema e os do Screening; no Screening, só os dele. O último destinatário ativo dos
  alertas do sistema continua ativo e a tela avisa. Ativar o usuário não ativa os alertas.
- Alerta de rate limit: por função e IP, no 1º bloqueio e de novo em 10, 50 e 200 bloqueios na última hora (RPC
  `claim_rate_limit_alert`).
- Entrar no Screening exige cadastro no backoffice, e entrar no backoffice exige o grupo **Wallet Produtos** (Google
  SAML), pedido pelo formulário de CDA (Controle de Acesso da SBX). Os avisos ficam em `ACCESS_GROUP_NOTICE`
  (`alert-catalog.ts`); não colocar link nem passo a passo.
- `dispatchSystemAlert` escapa **todo** campo (inclusive ids) e limita tamanho; alerta vindo do
  navegador (`notification-system-message`) sai marcado como texto não confiável.
- Todo erro do gate gera alerta (inclusive `SESSION_EXPIRED`), sem token e sem dados pessoais além
  do necessário (código, IP, oferta, produto, UTMs). Exceção: chamada sem token (`UNAUTHORIZED`), que é
  o caminho normal de quem não está logado na Superbid.
- Código só lê secret que existe nos ambientes; secret novo, só com pedido.
- Tipo novo de e-mail: incluir o `context_type` no CHECK de `notification_outbox` **e** de
  `notifications` (hoje: `SIMULATION`, `VISIT`, `SYSTEM_ERROR`, `BACKOFFICE_ACCESS`, `SCREENING`); todo texto
  vindo do usuário passa por escape de HTML.

## 8. Telas (padrão visual e de texto)

- Campo obrigatório: `*` no rótulo; explicação **em uma linha no rodapé do box**
  (`* Texto · Texto`), nunca frases soltas embaixo dos campos.
- Grade de 2 colunas no desktop, 1 no celular; linhas alinhadas, sem buracos quando um campo some.
- Listas (bancos, tipos…) em **ordem alfabética**, com "Outros" no fim abrindo campo de texto.
  Exceção: anos, do mais recente para o mais antigo.
- **Mais de uma opção para o cliente escolher** (bancos, condições, parcelas), nos passos e em Minhas simulações: sempre o
  carrossel `shared/simulations/OptionCarousel.tsx`. Caixas do mesmo tamanho (o da maior) e a escolhida em destaque; o que
  não cabe na largura rola, com setas só do lado que tem mais. Opção única (ex.: Fandi) não usa carrossel.
- Passo com resultado de simulação: a nota do `*` das condições fica no fim, depois dos botões.
- Valores em `BRL(...)`, datas DD/MM/AAAA.
- Troca de passo: rola ao topo do wizard e foca o primeiro campo (`WizardEngine`).
- Use os componentes existentes (`Select`, `Input`, `Label`, `SliderCustomizado`, classes
  `inputClass`/`labelClass`) e o design system; nada de estilo novo sem aprovação.
- Ver o comportamento nos dois temas (claro e escuro) e no celular.
- **Erro na tela do cliente:** a tela padrão é o `ErrorCountdown` (`FinancialHubLayout.tsx`): ilustração, contagem de 5 s
  e "Tentar novamente" (refaz o mesmo pedido) ou "Retornar" (volta ao início). Nada de caixa vermelha improvisada.
  O erro técnico pode aparecer, porque ajuda a abrir o chamado: depois do texto, **entre parênteses e em letra menor**
  (`detail`). Nunca aparece a mensagem de **limite de uso** (rate limit) nem o **nome de parceiro ou de API**: o limite
  responde como indisponibilidade (`SERVICE_UNAVAILABLE`, `_shared/server.ts`), para não contar a quem tenta fraudar.
  O login da Superbid (`sbx-auth`) segue as mensagens dela.

### Informações para o Google (SEO)

- **Toda rota nova para o cliente já nasce com o `head()`**, no arquivo sem `.lazy` (`src/routes/<rota>.tsx`, modelo
  `produtos.tsx`), porque `createLazyFileRoute` não aceita `head()`. Página pública leva:
  - `title` e `description` próprios, em português, sem repetir os de outra página;
  - `og:title` e `og:description` dizendo o mesmo, `og:type` = `website` e `twitter:card` = `summary_large_image`;
  - `canonical` com o endereço de produção (`https://servicosfinanceiros.sbxos.com/<rota>`), igual em todos os
    ambientes e sem parâmetros.
- **Mudou a informação, muda o texto do Google no mesmo pacote.** Ao alterar prazo, parcelas, limite, produto,
  parceiro, nome ou endereço de página, confira `title`, `description` e `og:*` das rotas que falam disso. O texto só
  diz o que o site oferece hoje.
- **Subrota herda o `head()` da rota pai.** `title` e `meta` da subrota substituem os do pai; o `canonical` não: os dois
  saem na página. Um `canonical` só por página: não ponha outro na subrota de um pai que já tem o dele.
- **Fora do Google:** tela interna, com dado de cliente ou que depende da visita (`visit_id`) leva `robots` =
  `noindex, nofollow` (modelo `produtos.ofertas.tsx`). `/backoffice/*` já herda do pai. Não bloqueie essas páginas no
  `public/robots.txt`: o Google precisa abrir a página para ler o `noindex`. Nunca `noindex` em página pública.
- Nunca ponha dado de cliente, `visit_id` ou token em `title`, `description`, `og:*` ou `canonical`.
- `canonical` novo ou alterado entra no "Checklist: todo lugar onde entra um endereço" da Ajuda do Sandbox.

## 9. Documentação no código

Todo arquivo começa com um cabeçalho:

```ts
/**
 * @fileoverview <Nome> — <o que é>
 * @path <caminho/do/arquivo.ts>
 *
 * <Responsabilidade em poucas linhas: o que faz, de onde vêm os dados, regras importantes.>
 */
```

- Toda função nova ou exportada tem um comentário `/** … */` curto dizendo o que faz
  (e o porquê, quando não é óbvio).
- Comentários de linha só para regras não óbvias (ordem de chamadas, códigos HTTP, decisões).
- Ao mudar a responsabilidade de um arquivo, atualize o cabeçalho.
- Comentários e textos em português.

### Testes automáticos

- Ficam em `src/test/<tema>.test.ts` e rodam com `npx vitest run` (configuração em `vitest.config.ts`). O roteiro
  de cada produto e o que cada arquivo cobre estão na Ajuda do Sandbox, aba "Testes automáticos".
- **Funcionalidade nova ou alterada traz os testes no mesmo pacote:** a regra nova (cálculo, limite, validação,
  status, permissão, texto que vai ao cliente) e o caso de erro dela. Produto novo ganha o seu arquivo e entra no
  roteiro de produtos da Ajuda; chamada nova da Superbid entra no teste de contrato
  (`contrato-superbid-sandbox.test.ts`).
- **Mesmo padrão de documentação do código:** cabeçalho com `@fileoverview`, `@path`, o que o arquivo cobre e
  histórico com data; comentário `/** … */` em toda função auxiliar; nome de cada teste em português dizendo a
  regra ("recusa assinatura com mais de 60 s").
- **Sem rede, sem banco, sem chave real:** banco, `fetch`, e-mail, relógio e `Deno.env` são simulados no próprio
  teste (`vi.mock`, `vi.stubGlobal`, `vi.useFakeTimers`); segredos e documentos são valores falsos.
- Código das Edge Functions é importado com o caminho numa variável (`import(/* @vite-ignore */ caminho)`), para o
  `tsc` do app não ler os arquivos do Deno. Arquivo que não precisa de tela começa com `// @vitest-environment node`.
- Lint do pacote vale também para os testes (zero erros).

## 10. Integrações de parceiros

- Antes de mudar uma integração, leia a documentação do parceiro (PDF/OpenAPI) e o que já foi
  validado no site dele. Não acesse sites de parceiros sem pedido.
- Envio idempotente do lado do parceiro não é garantido: cada envio gera um novo registro.
- FlowCredi: simulador em todos os produtos (Financiamento, CGI e CGA; no CGA só com `rules.show_offers_step` = true, desligado por padrão), API de Processos (`POST /processos`), aceites na API de Termos **antes** do processo
  (só segue com 201), processo só com 201 e `processoId` (sem ele, Falha e alerta), falha de envio com
  texto fixo para o cliente (a mensagem original só em `raw.detail` e nos alertas), parcelas do simulador pedidas com banco + produto, sem `idSeguradora` (com ela o staging não devolve a
  tabela; a seguradora só confere o retorno, e retorno de outra condição é descartado), webhook `bank.status_changed` confirmado na
  Process Bank API.

### Webhooks de parceiros (obrigatório)

Todo aviso de parceiro entra por `financial-gateway-webhook/<parceiro>`, um arquivo `<parceiro>-service.ts` por parceiro.
Hoje: Fandi e FlowCredi. O passo a passo fica na Ajuda do Sandbox, aba "Webhooks".

- **Assinatura primeiro:** conferida antes de qualquer outra coisa, com a chave num secret. Só o tamanho do
  corpo pode ser barrado antes. Sem assinatura certa, nada é alterado.
- **Chegou antes de a simulação ser salva:** guardar em `simulation_events` (`pending`, `simulation_not_found`), responder
  sucesso e aplicar depois de salvar. Aplicado, fica `success` e mantém o motivo. Falhou ao aplicar: até 3
  tentativas; depois, `failed`, sem e-mail, para o relatório de falhas.
- **Repetido:** responde sucesso e não grava de novo (`ignored`, `duplicate`).
- **Falso, vencido, quebrado ou de outro parceiro:** `refused`, com o motivo.
- **Registro:** todo aviso vira um evento `webhook_received`, inclusive o recusado, com IP e motivo.
- **Alerta por e-mail (grupo Segurança):** assinatura falsa, simulação de outro parceiro ou que continua sem existir depois de
  1 minuto. No máximo um por hora por parceiro e motivo. Vencido e repetido não alertam.
- **Webhook novo ou alterado:** atualizar na mesma entrega a aba "Webhooks" da Ajuda e os testes (certo, falso, repetido e
  adiantado).

### Falhas das chamadas a parceiros e serviços (obrigatório) [01/01/2027]

- **Código HTTP sempre guardado:** toda falha gravada em `simulation_events` leva o código em `raw_payload.http_status`, no mesmo
  lugar para todos (Fandi, FlowCredi, ViaCEP, IBGE, sbX). O `events.failure` (`_shared/simulation-events.ts`) completa sozinho
  com o `status` do erro, da causa ou do detalhe da FlowCredi; erro de chamada nova deve carregar `status`.
- **Nunca ler a resposta como JSON sem tratar o que não é JSON:** página HTML de erro (ex.: 503 do parceiro fora do ar) vira
  "<Parceiro> respondeu HTTP 503, sem JSON." (Fandi: `readFandiJson`) ou "respondeu HTTP 200 fora do formato." (consultas),
  com o código, nunca "Unexpected token '<'" nem o corpo da página.
- **Passos no backoffice:** só na tela Simulações. O painel Passos (`src/components/backoffice/StepsPanel.tsx`) lê os eventos
  por `get_backoffice_simulation_events`, no escopo do detalhe da simulação; o `raw_payload` só para admin. Consulta que não
  virou simulação não tem passos. Nomes em português em `src/features/reports/event-names.ts`, os mesmos do relatório Falhas.

### Relatórios do backoffice (obrigatório) [01/01/2027]

- **Onde:** Operação › Relatórios, um cartão por relatório, em ordem alfabética (Falhas, Funil, Geolocalização, Notificações,
  Publicações). Cada um em `src/features/reports/<Nome>Report.tsx`, dentro do `ReportFrame` (`report-ui.tsx`): "‹ Relatórios",
  Excel e PDF no alto e filtros no mesmo lugar. Relatório novo não vira tela própria no menu.
- **Quem vê:** qualquer perfil do backoffice. Quando o dado tem parceiro ou produto, o viewer vê só os liberados para ele
  (como o Funil). A Geolocalização não tem parceiro nem produto e só traz totais, então todos veem o mesmo.
- **Filtro Origem** (Todas, Superbid, Nossa página): mesma regra do Funil em todo relatório que tiver visitas. Superbid é a
  UTM (mantida no login) ou o endereço de onde a visita veio; Nossa página é todo o resto. "Origem" é só esse filtro: o lugar
  de onde a visita veio (país, UF, município) se chama localização.
- **UTM das visitas da Wallet** (`utm_source`): clique dentro da Wallet grava a rota da página em que o cliente estava
  (`/produtos`, `/produtos/ofertas`, `/produtos/simulacoes`, `/sbxpay`; o cabeçalho e os botões de jornada usam
  `window.location.pathname`, o "Voltar" do navegador a página de onde voltou). O botão clicado fica no `utm_campaign`.
  Vindo da Superbid, `superbid` (é o que ela manda); login sem origem, `/accounts/signin` (`sbx-auth`); botão do e-mail, `email`; testes do backoffice, `sandbox`. Nunca código
  inventado (`produtos_direct` etc.): página nova grava a rota dela.
- **Nome da RPC:** `get_backoffice_report_<nome>` (ex.: `get_backoffice_report_funnel`, `get_backoffice_report_geolocation`).
- **Gráficos:** barras empilhadas com a ponta de cima arredondada (`BarStack radius={[4, 4, 0, 0]}`).

## 11. Screening (pré-seleção de lotes)

- Módulo `/screening` (`src/routes/screening*.tsx`, `src/features/screening/`): mesmo login do
  backoffice (Google; em homol, SAML), e só entra quem está ativo em `screening_users` **e** em `backoffice_users` (regra única:
  `has_active_backoffice_user`). Perfis:
  `viewer` (consulta), `manager` (aprova, retira, busca) e `admin` (também altera buscas e filtros).
  Os usuários são cadastrados no backoffice (`/backoffice/screening-users`, só admin do backoffice).
- Dados só por RPC `security definer` (`get_screening_*`, `save_screening_*`), com erro em código
  (`{ ok: false, error }`). Tabelas `screening_*` com RLS e sem acesso direto.
- O `db_edge_worker` **não** lê as tabelas `screening_*`: o motor usa só as RPCs dele
  (`get_screening_run_config`, `save_screening_offers`, `finish_screening_run`…). Nunca ampliar os grants.
- Regras e filtros genéricos: nada com nome de parceiro em regra, tabela ou função.
- Cards e detalhe do Screening são cópias próprias (`ScreeningOfferCard`, `ScreeningOfferRow`,
  `OfferDetailPanel`). O card do cliente (`CardOfferV.tsx`) não muda por causa do Screening.
- Busca na Superbid: motor em `_shared/screening-run.ts`, em etapas (lista, palavra de financiamento,
  encerrados). Cron (`screening-daily`, 20h de Brasília): sempre a completa (relê tudo), todo dia;
  incremental só pelo botão (manager/admin); completa pelo botão só admin. A palavra de
  financiamento vem de `orchestrator_configs.offer_query_keyword` (`home_key` = `search_key`).
- Filtros por busca em `screening_searches` (idade, km, valor mínimo, avarias, motor do laudo, termos,
  subcategorias), agentes de vendas liberados em `screening_managers` e vendedores rejeitados em
  `screening_blocked_sellers`. Lote fora de algum filtro fica `excluded`
  com os motivos em `exclusion_reasons`; mudar filtro recalcula a busca (`recalculate_screening_search`).
- FIPE (carros e caminhões): `_shared/fipe.ts` (parallelum, 500 consultas/dia sem token; reserva: site da
  FIPE). O motor consulta os pré-selecionados e aprovados novos no fim da busca; o resto, botão
  "Consultar FIPE" (`fipe-lookup`). Fica em `screening_offers.fipe_*`; o código vai para o Webdesk ao habilitar.
  Corte: `screening_searches.min_fipe_percent` (valor do lote abaixo desse % da FIPE → `below_fipe`).
  Busca com FIPE = `screening_searches.fipe_vehicle_type` (cars/trucks): só ela consulta a FIPE e só
  aprova lote com FIPE encontrada (`fipe_required`). O % mínimo é só o corte.
- Canal do evento (migração de 08/12/2026): o filtro da API não leva mais o canal
  (`auction.subMarketplaces`); o motor grava `offer_data.channel` {ids, names} e o banco retira com
  `channel_not_allowed` o lote fora de `screening_searches.allowed_channel_ids` (vazio = todos) ou sem
  canal quando `allow_no_channel` = false. Lote sem `offer_data.channel` (lido antes) não sai por canal.
  Lista: filtro "Origem" com 3 opções (AV, Canal, Vendedor = `manager_not_allowed`, `channel_not_allowed`,
  `seller_blocked`) por `get_screening_offers.p_origin` e `origin_counts` (08/12/2026); `p_channel`
  (código ou `none`) no clique do aviso "Canal: …".
- Financiamento na Superbid (`screening-financing` + `_shared/superbid-webdesk.ts`): token da própria
  pessoa (cliente público `platform-client`, realm `sbws`), nunca gravado; sessão só no sessionStorage,
  renovada enquanto o Screening está aberto e encerrada no "Sair". Habilitar = palavra da rota na
  descrição + "Aceita financiamento" = Sim + Código Fipe (o encontrado no Screening); Voltar/Retirar =
  tira a palavra + "Não". "Habilitar todos" na aba Aprovados. Login do Webdesk na página toda; na
  volta a janela reabre por cima da lista e continua a ação.
- Financiamento ligado na Superbid = palavra na descrição OU "Aceita financiamento" = Sim (grupo
  `financiamento` do produto). Lote lido assim vai para `enabled` (completo: palavra + Sim + Código Fipe,
  este só em busca com Tabela FIPE) ou `enabled_error` ("Habilitado com erro", o que falta em
  `offer_data.financing.missing`); sem nenhum dos dois, Habilitado vira `disabled`. Habilitados mantêm
  `exclusion_reasons` (alertas na tela). Habilitado com erro: Corrigir (enable) ou Retirar (reject).
- Encerrado por ausência: só na busca completa lida inteira e sem erro, lote fora da listagem vira
  encerrado com `closed_reason` "not_listed" ("Encerrado: saiu do site"), só depois de conferido pelo id na Superbid
  (`saveOpenOffersByIds`, grupos de 60). A busca grava também a situação dos lotes em `visit_offers` e `simulation_offers`
  (`saveOfferStatuses`).
- E-mail diário: depois de toda busca agendada (falha, sem alterações ou com alterações; sem link para o
  Screening), `_shared/screening-email.ts` lê
  `get_screening_daily_digest` e grava o e-mail na `notification_outbox` (`SCREENING`) para os destinatários ativos
  de `screening_recipients` (tela Screening › Alertas, a única lista; `screening_users` é só acesso), com os alertas
  que cada um tem ligados: pré-selecionados novos, os que já existiam e os novos fora dos filtros por motivo, com
  o link da Superbid. Falha no e-mail não falha a busca.
