/**
 * @fileoverview Ajuda do Sandbox — como o sistema funciona (documentação técnica)
 * @path src/routes/backoffice.sandbox_.help.lazy.tsx
 * @route /backoffice/sandbox/help (dentro do backoffice, só admin — ver backoffice.lazy.tsx)
 *
 * Página de consulta para quem mantém o sistema: rotas e telas, login e sessão, páginas sem
 * login (visita anônima), Edge Functions, gravação no banco, segredos, orquestrador e
 * parceiros, banco de dados e Screening (pré-seleção de lotes). A aba Segredos tem a
 * lista completa (Secrets, Vault e .env, com os espelhos) e a aba Ambiente novo, o roteiro de configuração. As regras oficiais do repositório ficam no `AGENTS.md`.
 *
 * - Texto no padrão do app: frases curtas, nomes reais de arquivos, funções e tabelas.
 * - O texto descreve o comportamento atual, sem datas de mudança (histórico fica neste cabeçalho), e explica
 *   também como configurar no backoffice.
 * - Visual: tons neutros e cantos retos (`rounded-none`), como o resto do backoffice.
 * - Abas em carrossel (`HelpTabsCarousel`): ícone em cima e nome embaixo; arrasta com o mouse ou o dedo, e as
 *   setas só aparecem quando há mais abas naquele lado. Mesmo funcionamento do `DragStrip` (`OptionCarousel.tsx`).
 * - Um "PDF" por aba (`HelpTab`; ícone e texto, sem moldura de botão): imprime todos os blocos da aba, com todas
 *   as respostas abertas, o nome do app e a data. Mesmo `handlePrintSheet` de Simulações, Consultas e Rotas
 *   (iframe escondido; a pessoa salva como PDF na impressão do navegador). Bloco novo já entra no PDF da aba.
 * - Aba "Como a Superbid chama a Wallet": campos, endereços e códigos vêm de `src/lib/sandbox-call-guides.ts`, os
 *   mesmos do "ver código" do Sandbox. Mudou a chamada, os dois mudam juntos.
 * - Aba "Crons": a lista tem de bater com `select jobname, schedule, command from cron.job;` e com o roteiro da
 *   aba Ambiente novo.
 * - Aba "Imagens (bucket logos)": a tabela tem de bater com a pasta `supabase/storage/logos/`.
 * - Conteúdo revisado em 29/11/2026 (inclui home e ofertas sem login, `public-gateway`,
 *   assinatura da visita anônima e simulação retomada depois do login). Em 16/12/2026: prévia da
 *   home enquanto os botões carregam, cabeçalho do celular (logo no alto que some ao rolar e barra
 *   embaixo), cliques que esperam a visita da página e volta do login para o destino do clique de
 *   navegação (VISIT) com a sessão vencida; link direto sem visita com login de outra aba pede o
 *   login com volta para a mesma página; localização "N/A" nas Edge Functions (o `cf-ipcountry` só
 *   chega ao banco). Em 17/12/2026: localização de volta pelo ipgeolocation.io,
 *   trava de envio dos e-mails e assinaturas internas. Em 23/12/2026: tela Origem
 *   (/backoffice/origin), tela Rate limit (/backoffice/rate-limit) e telas novas na log_access_event,
 *   tela Bancos (/backoffice/financial-institutions), tela Resultados (/backoffice/results), tela Categorias (/backoffice/categories), tela Produtos (/backoffice/products), um PDF por aba, abas em carrossel, abas Ambiente novo, Alertas (textos do catálogo
 *   `_shared/alert-catalog.ts`), Integrações externas, Crons e Como a Superbid chama a Wallet.
 *   Blocos de Cartão, Fandi e FlowCredi (aba Orquestrador e parceiros): simulação, o que fica em
 *   `orchestrator_configs`, nos secrets e nas etapas (steps). Mudou uma etapa ou uma regra, atualizar aqui.
 *   Checklist de endereços, lista única de domínios (`_shared/allowed-domains.ts`), `VITE_SBX_ENVIRONMENT`, grupo Wallet Produtos e itens 2.2 a 2.4 e 5.1 (pacotes de terceiros) do roteiro.
 *   Em 24/12/2026: aba Imagens (bucket logos) e item 1.7 (imagens) do roteiro Ambiente novo; Excel com a lista inteira; relatório Publicações.
 *   Em 25/12/2026: limite dos alertas de categoria nova (um por hora por categoria) e do webhook da FlowCredi (um por hora por tipo) contado para todas as instâncias; e-mail diário do Screening só pela tela Alertas, e inativar usuário inativa os alertas dele; alerta por resposta de parceiro (tela Resultados); relatório Funil; quem cadastrou e quem alterou (created_by e updated_by) em Usuários, Domínios, Alertas, Rotas e Screening (v103); filtro Período na lista e no Excel de Simulações, com o último dia inteiro (v108); filtro Situação de Simulações na lista inteira e nos cartões (v109); o mesmo em Consultas, com os cartões contando as linhas da lista (v113); de onde vêm os alertas do GitHub, no item 5.1 do roteiro (v117). Aba Testes automáticos: como rodar, roteiro por produto, contrato com a Superbid e como escrever um teste (v121).
 *   Em 26/12/2026: aba RPCs do banco: catálogo das funções por grupo (`src/lib/sandbox-rpc-catalog.ts`), conferência com o
 *   banco e o código atual lido pela `get_backoffice_rpc_catalog`. Aba Simulações do cliente (tela /produtos/simulacoes,
 *   validade e vigência, sbx-simulation-query e situação dos lotes); Screening grava a situação dos lotes.
 *   Em 27/12/2026: item "Quem pode chamar" na aba RPCs do banco (quem executa RPC, anon sem acesso a tabela,
 *   permissões explícitas no arquivo do `create function` — AGENTS.md seção 7). Regime e índice da taxa da FlowCredi;
 *   "Ver detalhes", resposta dos bancos e modos da sbx-simulation-query; teste consulta-simulacoes. Carrossel no passo
 *   de ofertas de imóveis e lote que não volta na consulta. CET da FlowCredi no lugar da taxa em imóveis.
 *   Carrossel de parcelas do cartão, Parcela Padrão da rota no cartão e banco que aprovou em destaque em imóveis.
 *   Minhas simulações em páginas: parâmetros da sbx-simulation-query, limite de 60 por minuto e teste
 *   minhas-simulacoes-paginas. Card de empréstimo vertical, validade do crédito e teste card-emprestimo.
 *   Carrossel de opções em todos os passos e cards, opção marcada (`CHOOSE_CONDITION`), uma aba por empréstimo, logos dos
 *   bancos que responderam e testes carrossel-de-opcoes, condicao-marcada e card-imoveis.
 *   Barras fixas das telas do cliente paradas quando uma lista abre e uma entrada por função no config.toml.
 *   Tarifa do cartão cadastrada na rota (payment_fees), no lugar do fator, e botões de saída do passo; login no "Voltar" do navegador e na falha ao abrir a página.
 *   Relatório Funil com o retorno do parceiro (item "Funil, retorno do parceiro").
 *   Valor atual do lote no card de Minhas simulações, log dos lotes não devolvidos e teste card-valor-atual.
 *   Data de fim do lote lida no horário de São Paulo, limite de 5 segundos na conferência dos lotes, valores e WhatsApp da
 *   simulação encerrada ainda na validade (com o cartão).
 *   Botão do WhatsApp nos e-mails da FlowCredi, mensagem sem o CPF e testes flowcredi-whatsapp-email e flowcredi-whatsapp-passos.
 *   Aba Rate limit: como funciona, o que a API responde (como indisponibilidade, sem dizer que é limite), o que as telas
 *   mostram (tela padrão de erro com o código entre parênteses) e teste erro-padrao-e-limite. Aba Simulações do cliente:
 *   resumo por produto, ambiente da consulta dos lotes, horário do Screening e erro ao carregar.
 *   Em 28/12/2026: aba Testes automáticos com a linha Erros e indisponibilidade (testes erro-padrao-e-limite,
 *   erro-nas-jornadas e erro-no-servidor) e a regra de o teste não depender do .env; aba Rate limit com o que cada tela
 *   mostra e para onde volta. Abas Simulações do cliente e Orquestrador e parceiros: a regra de cada simulação vem do
 *   histórico dela, e não da rota de hoje; selo de parceria no alto ou no card. Pergunta ao salvar a rota: mudar também o
 *   WhatsApp e a validade das simulações não expiradas (as duas abas e a linha Rotas em Testes automáticos). Selo de
 *   parceria no alto quando é o mesmo na aba aberta, ou em cada card, e skeleton da foto (aba Simulações do cliente).
 *   Aba Testes automáticos: linhas Login do Sandbox e Chamada da Superbid. Minhas simulações pelo `?flow=`: exemplos na aba
 *   Como a Superbid chama a Wallet, bloco do Sandbox, telas que abrem a página e volta depois do login. Aba Simulações do
 *   cliente: card de seguro (consulta, ida ao parceiro, validade e WhatsApp), box apagado e tela sem nenhuma simulação.
 *   Botão Ver minhas simulações nos e-mails (aba Simulações do cliente, FlowCredi, FRONTEND_URL e teste email-minhas-simulacoes).
 *   Rótulo do valor simulado por modalidade do lote (aba Simulações do cliente e teste valor-simulado-modalidade).
 *   Contagem da home e do menu buscada a cada abertura (aba Simulações do cliente e teste contagem-das-simulacoes).
 *   Imagens dos bancos C6, CarBank, Porto Bank e Kuna (abas Imagens e Ambiente novo) e teste logos-dos-bancos.
 *   E-mail da FlowCredi só no envio da solicitação e WhatsApp só para quem enviou, com o protocolo (abas FlowCredi e Simulações
 *   do cliente; testes flowcredi-email-envio, flowcredi-whatsapp-email e flowcredi-whatsapp-passos).
 * - 01/01/2027: UTM das visitas da Wallet é a rota da página (Funil, origem do acesso).
 * - 01/01/2027: Funil: no gráfico Origem do acesso, a Superbid aberta por utm_medium.
 * - 01/01/2027: Funil: embaixo de Visitas, as visitas do mês por UTM source, medium e campaign.
 * - 01/01/2027: teste lote-encerrado-nas-ofertas (selos "Encerrado" e "Vendido" no card, com o botão) na aba Testes automáticos;
 *   lote que aparece na lista simula, vendido ou com o leilão terminado.
 * - 01/01/2027: Funil: Cartão em Visitas e gráficos de UTM que seguem os botões; sai o gráfico Origem do acesso dos quadros.
 * - 01/01/2027: Funil: nos quadros, produto sem consulta fica com o botão desabilitado, sem sumir.
 * - 01/01/2027: relatório Funil com o gráfico Origem do acesso (UTM source) em cada grupo (aba dos relatórios e linha Backoffice e
 *   relatórios da aba Testes automáticos).
 * - 01/01/2027: job ip_geo_cache_cleanup com a validade da tela Parâmetros ou o padrão da app_setting_rules (aba Crons).
 * - 01/01/2027: rate limit na tela Parâmetros (aba Segurança: como mudar, a tela Rate limit só mostra; aba Testes automáticos).
 * - 01/01/2027: relatório Origem passa a se chamar Geolocalização, com o filtro Origem (Todas, Superbid ou Nossa página) do
 *   Funil; teste geolocalizacao-nos-relatorios.
 * - 01/01/2027: tela Parâmetros (Configuração), um lugar só para os parâmetros do app; a validade do cache de IPs sai da tela
 *   Cache de IPs, que só mostra (abas Segurança, Crons e Serviços externos).
 * - 01/01/2027: Origem vira relatório (aba de Relatórios, com Excel e PDF, para qualquer perfil) e sai da pergunta da tela
 *   Origem da aba Segurança; linha Backoffice e relatórios da aba Testes automáticos com o teste origem-nos-relatorios.
 * - 01/01/2027: tela Cache de IPs com a última execução da tarefa de limpeza (aba Segurança); cache que espera sempre o
 *   banco, nas linhas que ainda falavam em espera máxima (abas Serviços externos e Segurança).
 * - 01/01/2027: botões do passo do cartão no skeleton enquanto as parcelas carregam (aba Cartão de Crédito) e, na aba Testes
 *   automáticos, os testes botoes-no-skeleton-do-cartao (linha Cartão de Crédito) e painel-passos (linha Backoffice e relatórios).
 * - 01/01/2027: cache de IPs pela mesma conexão da Edge Function, sempre esperando o banco, e a tarefa resolver-geo-login-history
 *   procurando uma vez por IP (abas Serviços externos e Crons).
 * - 01/01/2027: conexão própria do cache de IPs e linha de log com o tempo de cada leitura.
 * - 01/01/2027: painel Passos da tela Simulações (aba Falhas) e a RPC dele.
 * - 01/01/2027: espera do cache de IPs de 1 s, com linha no log quando ele não responde a tempo.
 * - 01/01/2027: cache de IPs: cartão IP Geolocation, localização das visitas, aba Crons (job ip_geo_cache_cleanup), tabelas sem acesso
 *   direto, tela Cache de IPs, roteiro de ambiente novo e secret IP_GEOLOCATION_API_KEY.
 * - 31/12/2026: teste sql-no-cabecalho na lista dos testes; SQL completo de `get_backoffice_rpc_catalog` neste cabeçalho (v228).
 * - 31/12/2026: tabelas de domínio sem acesso direto do funcionário logado nem da chave secreta do Supabase (abas Segurança, Edge Functions,
 *   Banco de dados e RPCs do banco e linhas dos testes) (v227).
 * - 31/12/2026: rotas (`orchestrator_configs`) fechadas para a chave secreta do Supabase e lidas só por função do banco (abas Segurança, Páginas sem
 *   login, Orquestrador e parceiros e RPCs do banco e linhas dos testes) (v226).
 * - 31/12/2026: rate limit fechado também para a chave secreta do Supabase e bancos sem leitura direta pelo funcionário logado (abas Segurança, Rate
 *   limit e RPCs do banco e linhas dos testes) (v225).
 * - 31/12/2026: aba RPCs do banco com uma linha por assunto; as funções aparecem ao clicar no assunto (v224).
 * - 31/12/2026: fila de e-mails, e-mails enviados e destinatários dos alertas fechados para a chave secreta do Supabase; um arquivo só para
 *   ler e um só para gravar (abas Segurança, Banco de dados, Crons, Alertas, _shared e RPCs do banco e linhas dos testes) (v224).
 * - 31/12/2026: tabelas de visita, de simulação e de bancos fechadas para a chave secreta do Supabase (abas Segurança, Banco de dados e Alertas e linhas dos
 *   testes) (v223).
 * - 31/12/2026: histórico de acessos ao backoffice só por função do banco (abas Segurança, Banco de dados, Crons e RPCs do banco e linhas
 *   dos testes) (v222).
 * - 31/12/2026: domínios de e-mail só por função do banco (abas Segurança, Banco de dados e RPCs do banco); botões da home por PF e PJ,
 *   pela última visita da pessoa (rotas do Ambiente novo e _shared); linhas dos testes (v221).
 * - 31/12/2026: tabelas de usuários do backoffice só por função do banco (abas Segurança, Banco de dados e RPCs do banco e linhas dos testes) (v220).
 * - 31/12/2026: Screening fechado também para a chave secreta do Supabase (abas Segurança e Screening e linhas dos testes) (v219).
 * - 31/12/2026: Total nos gráficos Consultas e Consultas Cartão do Funil (aba Front-end) (v218).
 * - 31/12/2026: relatório Falhas (abas Front-end, Falhas e RPCs do banco) e índice das falhas com os ignorados; teste relatorio-falhas (v217).
 * - 31/12/2026: `address-query`: ViaCEP e IBGE pelo servidor (abas Integrações externas, Segurança, Edge Functions e Front-end);
 *   consultas que falharam, produto e tela nos eventos (aba Falhas); teste consulta-de-endereco (v216).
 * - 31/12/2026: aba Falhas (eventos das simulações, `simulation_events`); aviso de parceiro que chega antes de a simulação ser
 *   salva e aviso que não é nosso (abas Orquestrador e parceiros, Alertas, Segurança e Ambiente novo); tabela só do servidor
 *   (Banco de dados, Gravação); teste eventos-das-simulacoes. Aba Triggers: os gatilhos do banco, um a um, e o que se apaga
 *   junto. Aba Webhooks: quem manda avisos, como conferimos, guardamos, recusamos e alertamos (v215).
 * - 30/12/2026: Ambiente novo: resumo das etapas e domínio próprio da API; logo de banco também no domínio próprio; `wallet-session` e `profession-query` no lugar de `sbx-session` e `sbx-profession-query` (v214).
 * - 30/12/2026: bancos na lista de Simulações do backoffice (aba Front-end); teste bancos-na-lista (v213).
 * - 30/12/2026: trava de ambiente (`.env` nas telas de login e secret `ENVIRONMENT` nas Edge Functions): abas Segurança, Segredos, Login e sessão e Ambiente novo, e teste trava-de-ambiente (v212).
 * - 30/12/2026: Alertas do sistema agora fica no menu Segurança (v211).
 * - 30/12/2026: login por cookie, quando o site e a API estão no mesmo domínio: aba Segurança, login do cliente, `sbx-session` e testes login-por-cookie (v211).
 * - 30/12/2026: cadastro de Profissões: tela, `sbx-profession-query`, carga inicial (item 1.6 do ambiente novo), sugestões no Car Equity e teste profissoes (v209).
 * - 30/12/2026: cartão da CBO em Integrações externas (v210).
 * - 30/12/2026: a lista do que a página pode carregar passa a bloquear; o PDF da aba não copia os scripts; teste impressao-sem-scripts. Aba Segurança: mapa das proteções, proteção do banco, endereços autorizados, versões das bibliotecas, iframe, CSP e como testar no Sandbox; testes protecao-no-sandbox e mapa-da-seguranca (v208).
 * - 30/12/2026: iframe e endereços que a página pode carregar (CSP), na aba Segredos; teste cabecalhos-de-seguranca (v207).
 * - 30/12/2026: relatório Notificações: de onde vem o produto do e-mail (v206).
 * - 30/12/2026: caixa única das ofertas, parcelas iguais e CET em Home e Car Equity (abas FlowCredi e Simulações do cliente,
 *   bloco da Fandi e teste caixa-de-oferta) (v204).
 * - 30/12/2026: relatório Notificações e botão PDF dos relatórios e do Dashboard (aba Front-end); testes relatorio-notificacoes e
 *   pdf-dos-relatorios (v202).
 * - 29/12/2026: sai o e-mail de retorno recusado da Fandi (abas Alertas e Orquestrador e parceiros) (v201).
 * - 29/12/2026: CET ao mês da Fandi em veículos (bloco da Fandi, item CET da FlowCredi e teste taxa-e-cet) (v200).
 * - 29/12/2026: bibliotecas das Edge Functions em `_shared/deps/` (item "O que fica em _shared?" e 5.1 do roteiro; teste
 *   versoes-das-edge-functions) (v195).
 * - 29/12/2026: efeito da seta e do cadeado dos botões (item Cards de lote) (v194).
 * - 29/12/2026: imagens de dez bancos novos da FlowCredi (abas Imagens e Ambiente novo) (v193).
 * - 29/12/2026: linha "Lote # · Oferta" dos cards abre o painel do lote (abas de ofertas e Simulações do cliente; teste
 *   linha-do-lote) (v192).
 * - 29/12/2026: teste da oferta que não existe, na linha "Chamada da Superbid" (v191).
 * - 29/12/2026: o que vem no e-mail de alerta, degraus do aviso de limite, limites de 60 por minuto (abas Rate limit, Alertas,
 *   Fandi e FlowCredi) e testes alertas-com-dados e alertas-novos (v190).
 * - 29/12/2026: tela Resultados com "Quem recebe" o alerta da resposta e teste alerta-grupo-da-resposta (v180).
 * - 29/12/2026: imagens do banco Volpi Tech (abas Imagens e Ambiente novo) (v179).
 * - 29/12/2026: percentual do bem no valor e botão "Consultar condições" nas 3 jornadas da FlowCredi; teste flowcredi-valor-e-passos (v178).
 * - 29/12/2026: fontes do próprio site, no lugar do Google Fonts (aba Front-end) e teste fontes-do-site (v177).
 * - 29/12/2026: carrossel de produtos de Minhas simulações: o escolhido cresce também no computador (v176).
 * - 29/12/2026: carrossel de produtos de Minhas simulações: escolhido no meio e maior, com setas; no computador, sobe com a página (v175).
 * - 28/12/2026: e-mail do Screening com "sem novos" no lugar de "0 novos" (v174).
 * - 28/12/2026: valores alinhados nos cards também no Home Equity (v173).
 * - 28/12/2026: Car Equity: renda antes do crédito, uma parcela só, valores alinhados nos cards e e-mail no centro; "*" no fim do "Ver detalhes" de Home e Car Equity; teste car-equity-parcela (v172).
 * - 28/12/2026: número do lote e da oferta nas telas, nos e-mails e no WhatsApp; botões dos e-mails da mesma largura; teste numero-do-lote (v171).
 * - 28/12/2026: limite de 80% do valor do veículo no Car Equity (v170).
 * - 28/12/2026: Home e Car Equity com uma opção só: sem carrossel, com a mesma altura; botão "Consultar condições" no Car Equity (v169).
 * - 28/12/2026: Car Equity: a simulação vai sem o código do produto e o filtro é só nosso (v168).
 * - 28/12/2026: Car Equity com a etapa de ofertas ligada, só com o CGA, e "Solicitar análise"; teste flowcredi-car-equity (v167).
 * - 28/12/2026: botão "Solicitar análise" no passo de ofertas de Imóveis e Home Equity; teste flowcredi-botao-ofertas (v166).
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_backoffice_rpc_catalog (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_backoffice_rpc_catalog()
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_actor record;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role <> 'admin' then
 *     return jsonb_build_object('ok', false, 'error', 'forbidden');
 *   end if;
 *
 *   return jsonb_build_object('ok', true, 'functions', coalesce((
 *     select jsonb_agg(jsonb_build_object(
 *              'name', p.proname,
 *              'args', pg_get_function_identity_arguments(p.oid),
 *              'returns', pg_get_function_result(p.oid),
 *              'security_definer', p.prosecdef,
 *              'executors', case when p.proacl is null then jsonb_build_array('public') else coalesce((
 *                select jsonb_agg(distinct coalesce(r.rolname, 'public') order by coalesce(r.rolname, 'public'))
 *                  from aclexplode(p.proacl) a
 *                  left join pg_roles r on r.oid = a.grantee
 *                 where a.privilege_type = 'EXECUTE' and coalesce(r.rolname, 'public') <> 'postgres'
 *              ), '[]'::jsonb) end,
 *              'comment', obj_description(p.oid, 'pg_proc'),
 *              'definition', pg_get_functiondef(p.oid)
 *            ) order by p.proname)
 *       from pg_proc p
 *      where p.pronamespace = 'public'::regnamespace
 *        and p.prokind = 'f'
 *   ), '[]'::jsonb));
 * exception when others then
 *   return jsonb_build_object('ok', false, 'error', 'database_error');
 * end;
 * $function$;
 * revoke execute on function public.get_backoffice_rpc_catalog() from public, anon, service_role;
 * grant execute on function public.get_backoffice_rpc_catalog() to authenticated;
 * comment on function public.get_backoffice_rpc_catalog() is 'Backoffice: Ajuda do Sandbox — lista as funções de public com assinatura, quem executa, comentário e o código atual (pg_get_functiondef), para a aba "RPCs do banco". Só admin.';
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createLazyFileRoute } from "@tanstack/react-router";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Database,
  FileDown,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Layers,
  LifeBuoy,
  ListChecks,
  Link2,
  Lock,
  Plug,
  ServerCog,
  ServerCrash,
  ShieldAlert,
  ShieldCheck,
  TerminalSquare,
  TriangleAlert,
  Webhook,
  Zap,
  Filter,
  FlaskConical,
  Braces,
  History,
  Gauge,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ThemeToggle } from "@/design-system/sbx-design-system-9f1c03/components/ThemeToggle";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { RPC_CATALOG, RPC_GROUPS, RPC_SUBJECTS, rpcComment, rpcsOfGroup, rpcsOfSubject, type RpcCatalogEntry, type RpcGroup, type RpcSubject } from "@/lib/sandbox-rpc-catalog";
import { printHead } from "@/lib/print-head";
import { ALERT_GROUP_CODES, ALERT_GROUPS, ALERTS, alertsOfGroup, type AlertGroup } from "../../supabase/functions/_shared/alert-catalog";
import {
  BANNER_UTM_MEDIUM,
  BANNER_UTM_SOURCE,
  CALL_FIELD_HELP,
  formCallCode,
  HOME_SECTION_PARAM,
  OFFER_BUTTON_UTM,
  PRODUCTION_ORIGIN,
  superbidGateClickCode,
  TOKEN_PLACEHOLDER,
  SIMULATION_CALLS,
} from "@/lib/sandbox-call-guides";

/** Rota /backoffice/sandbox/help. */
export const Route = createLazyFileRoute("/backoffice/sandbox_/help")({
  component: SandboxHelpPage,
});

// ============================================================================
// TIPOS E COMPONENTES DE APOIO
// ============================================================================

/** Uma pergunta da ajuda: resposta curta e, se precisar, a lista de detalhes. */
interface HelpItem {
  q: string;
  a: ReactNode;
  bullets?: ReactNode[];
  /** Depois da lista: código para copiar ou tabela. */
  extra?: ReactNode;
}

/** Classe do trecho de código (nome de arquivo, função, tabela) dentro do texto. */
const codeBadge =
  "bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 px-1 py-0.5 rounded-none font-mono text-[10px]";

/** Trecho de código dentro do texto. */
function Code({ children }: { children: ReactNode }) {
  return <code className={codeBadge}>{children}</code>;
}

/** `true` dentro do PDF: os blocos saem com todas as respostas abertas e sem botões. */
const PrintContext = createContext(false);

/** Código pronto para copiar (mesmo visual do "ver código" do Sandbox). No PDF, a linha longa quebra. */
function CodeBlock({ title, code }: { title: string; code: string }) {
  const printing = useContext(PrintContext);
  const [copied, setCopied] = useState(false);

  /** Copia o código e mostra a confirmação por 2 segundos. */
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // sem permissão para copiar: a pessoa seleciona o texto
    }
  };

  return (
    <div className="mt-3 space-y-1">
      <p className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{title}</p>
      <pre className={`bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-3 rounded-none font-mono text-[11px] text-neutral-900 dark:text-neutral-100 ${printing ? "whitespace-pre-wrap break-words" : "overflow-x-auto whitespace-pre"}`}>
        {code}
      </pre>
      {!printing && (
        <button type="button" onClick={handleCopy} className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0">
          <Copy className="h-3 w-3 text-[#2246A7]" /> {copied ? "Copiado" : "Copiar código"}
        </button>
      )}
    </div>
  );
}

/** Tabela simples (campos, endereços, situações). */
function HelpTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[560px] text-[11px] border border-neutral-200 dark:border-neutral-800">
        <thead>
          <tr className="bg-neutral-50 dark:bg-neutral-900 text-left text-neutral-700 dark:text-neutral-300">
            {head.map((label) => (
              <th key={label} className="p-2 font-bold">{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t border-neutral-200 dark:border-neutral-800 align-top text-neutral-600 dark:text-neutral-400">
              {row.map((cell, j) => (
                <td key={j} className="p-2">{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Resposta de uma pergunta, com a lista de detalhes: a mesma na tela e no PDF. */
function HelpAnswer({ item }: { item: HelpItem }) {
  return (
    <>
      <div className="mb-2 text-neutral-600 dark:text-neutral-400">{item.a}</div>
      {item.bullets && item.bullets.length > 0 && (
        <div className="space-y-2 mt-3">
          {item.bullets.map((bullet, idx) => (
            <div key={idx} className="flex gap-2 items-start">
              <span className="text-neutral-900 dark:text-neutral-100 font-bold mt-0.5">•</span>
              <span className="text-neutral-600 dark:text-neutral-400 flex-1">{bullet}</span>
            </div>
          ))}
        </div>
      )}
      {item.extra}
    </>
  );
}

/** Lista de perguntas que abrem e fecham (várias abertas ao mesmo tempo). */
function HelpAccordion({ items }: { items: HelpItem[] }) {
  if (!items || items.length === 0) return null;

  return (
    <Accordion type="multiple" className="w-full space-y-3">
      {items.map((item, i) => (
        <AccordionItem
          key={i}
          value={`help-item-${i}`}
          className="border border-neutral-200 dark:border-neutral-800 rounded-none px-4 bg-white dark:bg-neutral-950 shadow-sm transition-all focus-within:border-neutral-900"
        >
          <AccordionTrigger className="text-left font-bold text-sm text-neutral-800 dark:text-neutral-200 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors py-4 leading-snug">
            {item.q}
          </AccordionTrigger>
          <AccordionContent className="text-neutral-500 dark:text-neutral-400 text-xs leading-relaxed pb-4 border-t border-neutral-200 dark:border-neutral-800 pt-3">
            <HelpAnswer item={item} />
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

/** Dados de um card da Ajuda. */
interface HelpCardProps {
  title: string;
  description: ReactNode;
  items: HelpItem[];
}

/** Card de um assunto: título, uma linha de resumo e as perguntas. No PDF da aba, vira texto corrido. */
function HelpCard({ title, description, items }: HelpCardProps) {
  if (useContext(PrintContext)) {
    return (
      <div className="space-y-4">
        <div className="break-after-avoid">
          <h2 className="text-lg font-bold text-neutral-950">{title}</h2>
          <p className="text-xs text-neutral-500">{description}</p>
        </div>
        {items.map((item, i) => (
          <div key={i} className="border-b border-neutral-200 pb-4 text-xs leading-relaxed">
            <h3 className="text-sm font-bold text-neutral-900 mb-2 break-after-avoid">{item.q}</h3>
            <HelpAnswer item={item} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <Card className="border-neutral-200 dark:border-neutral-800 shadow-sm rounded-none">
      <CardHeader className="bg-white dark:bg-neutral-950 rounded-none border-b border-neutral-200 dark:border-neutral-800 pb-5">
        <CardTitle className="text-lg text-neutral-800 dark:text-neutral-200">{title}</CardTitle>
        <CardDescription className="text-neutral-500 dark:text-neutral-400">{description}</CardDescription>
      </CardHeader>
      <CardContent className="pt-6 bg-neutral-50 dark:bg-neutral-900">
        <HelpAccordion items={items} />
      </CardContent>
    </Card>
  );
}

/** Conteúdo de uma aba: o nome, um "PDF" só para a aba inteira e os blocos. */
function HelpTab({ value, children }: { value: TabValue; children: ReactNode }) {
  const title = TABS.find((tab) => tab.value === value)?.label ?? "";
  const printRef = useRef<HTMLDivElement>(null);
  /** Data do PDF. Só tem valor durante o clique: fora dele, o conteúdo do PDF não fica na página. */
  const [printedAt, setPrintedAt] = useState<string | null>(null);

  /** Monta o PDF da aba num iframe escondido, com o estilo da página, e abre a impressão do navegador. */
  const handlePrintSheet = () => {
    flushSync(() => setPrintedAt(new Date().toLocaleDateString("pt-BR")));
    const reportHTML = printRef.current?.innerHTML;
    setPrintedAt(null);
    if (!reportHTML) return;
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed"; iframe.style.right = "0"; iframe.style.bottom = "0"; iframe.style.width = "0"; iframe.style.height = "0"; iframe.style.border = "0";
    document.body.appendChild(iframe);
    const iframeDoc = iframe.contentWindow?.document;
    if (!iframeDoc) { document.body.removeChild(iframe); return; }
    iframeDoc.open();
    iframeDoc.write(`<!DOCTYPE html><html lang="pt-BR"><head>${printHead()}<style>@page { margin: 15mm; } body { background-color: white !important; color: #0f172a !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }</style></head><body>${reportHTML}</body></html>`);
    iframeDoc.close();
    setTimeout(() => { if (iframe.contentWindow) { iframe.contentWindow.focus(); iframe.contentWindow.print(); } setTimeout(() => { document.body.removeChild(iframe); }, 1000); }, 500);
  };

  return (
    <TabsContent value={value} className={tabContentClass}>
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">{title}</h2>
        <button type="button" onClick={handlePrintSheet} aria-label={`PDF: ${title}`} className="shrink-0 flex items-center gap-1.5 py-1 text-xs font-medium text-[#2246A7] hover:opacity-70 transition-opacity"><FileDown className="h-4 w-4 shrink-0" /> PDF</button>
      </div>
      {children}
      {printedAt && (
        <div className="hidden">
          <div ref={printRef}>
            <PrintContext.Provider value={true}>
              <div className="space-y-6">
                <div className="flex items-start justify-between gap-6 border-b border-neutral-200 pb-4 mb-4">
                  <div>
                    <span className="text-xs font-semibold text-neutral-900 uppercase">Wallet SBX Serviços Financeiros</span>
                    <h1 className="text-2xl font-bold text-neutral-950">{title}</h1>
                  </div>
                  <div className="shrink-0 text-right text-xs text-neutral-500">
                    Ajuda do Sandbox
                    <br />
                    {printedAt}
                  </div>
                </div>
                {children}
              </div>
            </PrintContext.Provider>
          </div>
        </div>
      )}
    </TabsContent>
  );
}

/** Alertas de um grupo como perguntas da Ajuda. Textos do catálogo: alerta novo aparece aqui sozinho. */
function alertHelpItems(group: AlertGroup): HelpItem[] {
  return alertsOfGroup(group).map((alert) => ({
    q: alert.name,
    a: <><b>O que fazer:</b> {alert.action}</>,
    bullets: [
      <><b>Quando dispara:</b> {alert.when}</>,
      <><b>De onde vem:</b> <Code>{alert.source}</Code></>,
    ],
  }));
}

/** Função como o banco devolve em `get_backoffice_rpc_catalog` (aba RPCs do banco). */
interface DbRpc {
  name: string;
  args: string;
  returns: string;
  security_definer: boolean;
  executors: string[];
  comment: string | null;
  definition: string;
}

/** Leitura do banco para a aba RPCs: carregando, erro (código da RPC) ou as funções pelo nome. */
type DbRpcState = { status: "loading" } | { status: "error"; error: string } | { status: "ready"; byName: Map<string, DbRpc> };

/** Estado da leitura do banco, compartilhado pelos blocos da aba RPCs. */
const DbRpcContext = createContext<DbRpcState>({ status: "loading" });

/** Lê as funções do banco (só admin) uma vez, quando a aba RPCs abre. */
function useDbRpcs(): DbRpcState {
  const [state, setState] = useState<DbRpcState>({ status: "loading" });
  useEffect(() => {
    let alive = true;
    supabase.rpc("get_backoffice_rpc_catalog" as never).then(({ data, error }) => {
      if (!alive) return;
      const result = data as { ok?: boolean; error?: string; functions?: DbRpc[] } | null;
      if (error || !result?.ok) {
        setState({ status: "error", error: result?.error ?? error?.message ?? "database_error" });
        return;
      }
      setState({ status: "ready", byName: new Map((result.functions ?? []).map((fn) => [fn.name, fn])) });
    });
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

/** Código atual da função, lido do banco só quando a pessoa pede. No PDF, só o aviso. */
function RpcCode({ name }: { name: string }) {
  const printing = useContext(PrintContext);
  const db = useContext(DbRpcContext);
  const [open, setOpen] = useState(false);
  if (printing) return null;
  if (db.status === "loading") return <p className="mt-3 text-[11px] text-neutral-500 animate-pulse">Lendo o código no banco…</p>;
  if (db.status === "error") return <p className="mt-3 text-[11px] text-red-700 dark:text-red-400">Não foi possível ler o código no banco: {db.error}</p>;
  const fn = db.byName.get(name);
  if (!fn) return <p className="mt-3 text-[11px] text-red-700 dark:text-red-400">Esta função não existe no banco.</p>;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold text-[#2246A7] hover:opacity-70 bg-transparent border-none cursor-pointer p-0">
        <Braces className="h-3 w-3" /> Ver código
      </button>
    );
  }
  return <CodeBlock title="Código atual no banco" code={fn.definition} />;
}

/** Uma função do catálogo como pergunta da Ajuda: para que serve, assinatura, quem executa e quem chama. */
function rpcHelpItem(rpc: RpcCatalogEntry): HelpItem {
  return {
    q: rpc.name,
    a: rpc.objective,
    bullets: [
      <><b>Grupo:</b> {rpc.group}</>,
      <><b>Parâmetros:</b> {rpc.args ? <Code>{rpc.args}</Code> : "nenhum"} <b>· Retorno:</b> <Code>{rpc.returns}</Code></>,
      <><b>Quem executa:</b> {rpc.executors.length > 0 ? rpc.executors.map((role) => <Code key={role}>{role}</Code>).reduce<ReactNode[]>((acc, el, i) => (i ? [...acc, " ", el] : [el]), []) : "só postgres"}{rpc.securityDefiner ? <> · <Code>security definer</Code></> : null}</>,
      <><b>Usada por:</b> {rpc.usedBy.length > 0 ? rpc.usedBy.map((file) => <Code key={file}>{file}</Code>).reduce<ReactNode[]>((acc, el, i) => (i ? [...acc, " ", el] : [el]), []) : "só outras funções do banco"}</>,
    ],
    extra: <RpcCode name={rpc.name} />,
  };
}

/** Funções de um assunto: na tela, cada uma abre e fecha; no PDF, todas por extenso. */
function RpcSubjectList({ subject }: { subject: RpcSubject }) {
  const printing = useContext(PrintContext);
  const items = rpcsOfSubject(subject).map(rpcHelpItem);
  if (!printing) return <HelpAccordion items={items} />;
  return (
    <div className="space-y-4">
      {items.map((item, i) => (
        <div key={i}>
          <h4 className="text-xs font-bold text-neutral-900 mb-1 break-after-avoid">{item.q}</h4>
          <HelpAnswer item={item} />
        </div>
      ))}
    </div>
  );
}

/** Diferenças entre o catálogo e o banco: função sem entrada no catálogo, entrada sem função e comentário diferente. */
function RpcCatalogCheck() {
  const db = useContext(DbRpcContext);
  if (db.status !== "ready") return null;
  const missingInCatalog = [...db.byName.keys()].filter((name) => !RPC_CATALOG.some((rpc) => rpc.name === name));
  const missingInDb = RPC_CATALOG.filter((rpc) => !db.byName.has(rpc.name)).map((rpc) => rpc.name);
  const commentDiffers = RPC_CATALOG.filter((rpc) => db.byName.has(rpc.name) && db.byName.get(rpc.name)?.comment !== rpcComment(rpc)).map((rpc) => rpc.name);
  if (missingInCatalog.length + missingInDb.length + commentDiffers.length === 0) {
    return <p className="text-xs text-neutral-600 dark:text-neutral-400">Catálogo igual ao banco: {db.byName.size} funções, todas com o comentário do catálogo.</p>;
  }
  /** Uma linha da faixa de diferenças. */
  const line = (label: string, names: string[]) =>
    names.length > 0 ? <p><b>{label}:</b> {names.map((name) => <Code key={name}>{name}</Code>).reduce<ReactNode[]>((acc, el, i) => (i ? [...acc, " ", el] : [el]), [])}</p> : null;
  return (
    <div className="border border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-300 space-y-1">
      {line("No banco e fora do catálogo", missingInCatalog)}
      {line("No catálogo e fora do banco", missingInDb)}
      {line("Comentário no banco diferente do catálogo", commentDiffers)}
    </div>
  );
}

/** Descrição de cada grupo da aba RPCs. */
const RPC_GROUP_DESCRIPTIONS: Record<RpcGroup, string> = {
  Backoffice: "Telas do backoffice (cadastros, listas, relatórios e Sandbox). Checam o usuário e o escopo de parceiros e produtos.",
  Screening: "Módulo /backoffice/screening e o motor da busca na Superbid (Edge Functions do Screening).",
  Jornada: "Usadas pelas Edge Functions da jornada do cliente (db_edge_worker).",
  "Segurança": "Quem é o usuário, perfis, mascaramento de dados pessoais, registro de acesso e limites de chamadas.",
  Sistema: "Gatilhos das tabelas (aba Triggers), arquivo dos e-mails enviados e destinatários dos alertas (db_edge_worker).",
};

/** Conteúdo da aba RPCs do banco: conferência com o banco e uma linha por assunto, com as funções dentro. */
function RpcCatalogTab() {
  const db = useDbRpcs();
  return (
    <DbRpcContext.Provider value={db}>
      <HelpCard
        title="Catálogo das RPCs"
        description={<>Para que serve cada função do banco ({RPC_CATALOG.length} funções). O texto vem de <Code>src/lib/sandbox-rpc-catalog.ts</Code> e é o mesmo do <Code>comment on function</Code>; o código é lido na hora no banco.</>}
        items={[
          {
            q: "Quem pode chamar",
            a: <>O navegador do cliente (chave <Code>anon</Code>) <b>não</b> executa RPC nem lê tabela de dados: só chama Edge Functions. As RPCs da <b>Jornada</b> só o <Code>db_edge_worker</Code> executa (as Edge Functions, no servidor). As do <b>Backoffice</b> só <Code>authenticated</Code> com cadastro ativo, e a própria função confere o usuário e o escopo de parceiros e produtos; gravar usuário e tratar pedido de acesso, só o <Code>db_edge_worker</Code>, pela <Code>manage-backoffice-users</Code>. Toda função é <Code>security definer</Code> com <Code>search_path</Code> fixo e leva as permissões <b>explícitas no mesmo arquivo do <Code>create function</Code></b> (<Code>revoke execute … from public, anon, authenticated, service_role</Code> e <Code>grant execute … to</Code> quem usa): <b>nunca confiar no default do ambiente</b>, o SQL deixa a função segura por si só em qualquer banco (AGENTS.md, seção 7).</>,
          },
          {
            q: "O que é cada grupo",
            a: <>O grupo é o começo do <Code>comment on function</Code> no banco e aparece dentro de cada função.</>,
            bullets: RPC_GROUPS.map((group) => <><b>{group} ({rpcsOfGroup(group).length}):</b> {RPC_GROUP_DESCRIPTIONS[group]}</>),
          },
          {
            q: "Como manter",
            a: <>Função nova ou alterada atualiza, na mesma entrega: a entrada em <Code>src/lib/sandbox-rpc-catalog.ts</Code> (com o grupo e o assunto), o <Code>comment on function</Code> com o mesmo texto e o bloco [BANCO] no cabeçalho de quem usa (AGENTS.md, seção 7).</>,
            extra: <div className="mt-3"><RpcCatalogCheck /></div>,
          },
        ]}
      />
      <HelpCard
        title="Funções por assunto"
        description="Clique no assunto para ver as funções dele."
        items={RPC_SUBJECTS.map((subject) => ({
          q: `${subject} (${rpcsOfSubject(subject).length})`,
          a: null,
          extra: <RpcSubjectList subject={subject} />,
        }))}
      />
    </DbRpcContext.Provider>
  );
}

// ============================================================================
// ABAS
// ============================================================================

/** Abas da ajuda, na ordem do menu. */
const TABS = [
  { value: "frontend", label: "Telas e rotas", icon: Layers },
  { value: "superbid", label: "Como a Superbid chama a Wallet", icon: Link2 },
  { value: "new-environment", label: "Ambiente novo", icon: ServerCog },
  { value: "tests", label: "Testes automáticos", icon: FlaskConical },
  { value: "rpcs", label: "RPCs do banco", icon: Braces },
  { value: "customer-simulations", label: "Simulações do cliente", icon: History },
  { value: "images", label: "Imagens (bucket logos)", icon: ImageIcon },
  { value: "integrations", label: "Integrações externas", icon: Plug },
  { value: "crons", label: "Crons (rotinas agendadas)", icon: Clock },
  { value: "triggers", label: "Triggers (gatilhos do banco)", icon: Zap },
  { value: "webhooks", label: "Webhooks (avisos dos parceiros)", icon: Webhook },
  { value: "alerts", label: "Alertas", icon: TriangleAlert },
  { value: "failures", label: "Falhas", icon: ListChecks },
  { value: "security", label: "Segurança", icon: ShieldAlert },
  { value: "auth", label: "Login e sessão", icon: KeyRound },
  { value: "public", label: "Páginas sem login", icon: Globe },
  { value: "edge", label: "Edge Functions", icon: ServerCrash },
  { value: "rate-limit", label: "Rate limit", icon: Gauge },
  { value: "data", label: "Gravação e proteção dos dados", icon: Lock },
  { value: "secrets", label: "Segredos", icon: ShieldCheck },
  { value: "orchestrator", label: "Orquestrador e parceiros", icon: TerminalSquare },
  { value: "database", label: "Banco de dados", icon: Database },
  { value: "screening", label: "Screening", icon: Filter },
] as const;

/** Mapa da segurança: cada proteção, contra o que protege, onde fica e a aba com o detalhe. */
const SECURITY_ROWS: ReactNode[][] = [
  [<b>Iframe e CSP</b>, "Outro site abrir a Wallet escondida; script estranho rodar na página", <><Code>src/lib/security-headers.ts</Code> <Code>src/server.ts</Code></>, "Esta aba"],
  [<b>Domínios aceitos</b>, "Outro site chamar as funções ou receber a pessoa de volta", <><Code>_shared/allowed-domains.ts</Code> <Code>_shared/security.ts</Code></>, "Esta aba e Segredos"],
  [<b>Sessão do cliente</b>, "Token inventado ou vencido", <><Code>_shared/jwt.ts</Code> <Code>_shared/auth.ts</Code> <Code>_shared/session-guard.ts</Code></>, "Login e sessão"],
  [<b>Login por cookie</b>, "Script da página copiar o login; outro site ou subdomínio usar o login da pessoa", <><Code>_shared/session-cookie.ts</Code> <Code>_shared/security.ts</Code> <Code>wallet-session</Code></>, "Esta aba"],
  [<b>Trava de ambiente</b>, "Conta de teste da Superbid entrar em produção e ver a simulação de um cliente real", <><Code>_shared/sbx-environment.ts</Code> <Code>_shared/jwt.ts</Code> <Code>src/services/session.ts</Code></>, "Esta aba e Segredos"],
  [<b>Acesso ao backoffice</b>, "Entrar sem cadastro ativo ou ver tela de outro perfil", <><Code>backoffice.lazy.tsx</Code> <Code>_shared/backoffice-access.ts</Code></>, "Login e sessão"],
  [<b>Páginas sem login</b>, "Usar ou copiar a visita de outra pessoa", <><Code>public-gateway</Code> <Code>_shared/visit-signature.ts</Code></>, "Páginas sem login"],
  [<b>Ponte da Superbid</b>, "Site de fora fingir ser a Superbid", <><Code>src/routes/gate.ts</Code> <Code>financial-gateway-gate</Code></>, "Como a Superbid chama a Wallet"],
  [<b>Entrada das Edge Functions</b>, "Chamar uma função sem sessão ou sem assinatura", <><Code>_shared/server.ts</Code> <Code>_shared/registry.ts</Code></>, "Edge Functions"],
  [<b>Rate limit</b>, "Robô ou tentativa em massa", <><Code>_shared/rate-limit.ts</Code></>, "Rate limit"],
  [<b>Dados que a tela manda</b>, "Mudar preço, regra ou dono de um registro pelo navegador", <><Code>src/features/financial-hub/core/services/gateway.ts</Code> <Code>_shared/gateKeeper.ts</Code></>, "Gravação e proteção dos dados"],
  [<b>Banco</b>, "Ler ou gravar direto, sem passar pelas funções", <>Permissões e RLS no baseline (<Code>supabase/migrations</Code>)</>, "Esta aba e Banco de dados"],
  [<b>Avisos dos parceiros</b>, "Aviso falso mudar uma simulação", <><Code>financial-gateway-webhook</Code></>, "Webhooks e Falhas"],
  [<b>Rotinas agendadas</b>, "Alguém de fora disparar um cron", <><Code>_shared/hmac.ts</Code></>, "Crons (rotinas agendadas)"],
  [<b>Versões das bibliotecas</b>, "Falha conhecida ou versão trocada sem teste", <><Code>_shared/deps</Code> <Code>bun.lockb</Code> <Code>package-lock.json</Code></>, "Esta aba"],
  [<b>Segredos e logs</b>, "Chave ou dado pessoal vazar", <><Code>_shared/strip-secrets.ts</Code> <Code>_shared/logger.ts</Code></>, "Segredos"],
];

/** Resumo das regras de Minhas simulações por produto (RPC `get_customer_simulations` e `simulation-rules.ts`). */
const CUSTOMER_SIMULATION_ROWS: ReactNode[][] = [
  ["Imóveis e veículos (financiamento)", "Publicadas, Expiradas, Encerradas", <>Validade gravada na simulação (<Code>simulation_validity_days</Code>)</>, "Encerrada na validade: valores e WhatsApp; fora dela: só o lote"],
  ["Cartão", "Publicadas, Expiradas, Encerradas", <>Tarifas novas na rota de hoje (<Code>payment_fees_valid_from</Code>)</>, "Encerrada com as mesmas tarifas: parcelas; senão: só o lote"],
  ["Home Equity e Car Equity (crédito)", "Uma aba por produto", <>Validade gravada na simulação; vencida e não enviada ao banco <b>não aparece</b></>, "Não tem lote"],
  ["Seguros", "Uma aba por produto", <>Validade gravada na consulta; vencida <b>não aparece</b></>, "Não tem lote"],
];

/** Limite PADRÃO de chamadas por IP de cada Edge Function (`_shared/registry.ts`, campo `rateLimit`; o que vale muda na tela Parâmetros). Mudou lá, mude aqui. */
const RATE_LIMIT_ROWS: ReactNode[][] = [
  [<Code>sbx-simulation-query</Code>, "60 por minuto", "Minhas simulações: cada página, aba e produto é uma chamada"],
  [<Code>financial-gateway-webhook</Code>, "60 por minuto", "Retornos da Fandi e da FlowCredi"],
  [<Code>notification-gateway</Code>, "60 por minuto", "Envio dos e-mails da fila (até 30 por minuto)"],
  [<Code>public-gateway</Code>, "30 por minuto", "Home e ofertas sem login"],
  [<Code>address-query</Code>, "30 por minuto", "Home Equity: CEP, busca do CEP pelo endereço e lista de cidades"],
  [<Code>wallet-session</Code>, "30 por minuto", "Só no login por cookie: uma chamada por página aberta"],
  [<Code>fipe-lookup</Code>, "30 por minuto", "Screening (a FIPE gratuita aceita 500 por dia)"],
  [<Code>screening-financing</Code>, "20 por minuto", "Screening"],
  [<Code>profession-query</Code>, "10 por minuto", "Car Equity: a lista de profissões vem inteira, uma vez por visita"],
  [<Code>screening-run</Code>, "5 por minuto", "Botão de busca do Screening"],
  [<>As demais (<Code>financial-gateway</Code>, <Code>orchestrator</Code>, <Code>sbx-auth</Code>, <Code>sbx-offer</Code>…)</>, "10 por minuto", "—"],
];

/** Identificador de uma aba da Ajuda. */
type TabValue = (typeof TABS)[number]["value"];

/** Classe dos botões das abas: ícone em cima, nome embaixo. */
const tabTriggerClass =
  "shrink-0 w-36 h-20 flex-col gap-2 whitespace-normal text-center leading-tight rounded-none px-2 font-semibold text-xs cursor-[inherit] data-[state=active]:bg-neutral-100 data-[state=active]:text-neutral-900";

/** Classe das setas do carrossel (como as do DragStrip, em OptionCarousel.tsx). */
const tabArrowClass =
  "absolute top-1/2 -translate-y-1/2 z-10 h-8 w-8 rounded-full bg-[#2246A7]/70 backdrop-blur-sm text-white shadow-md flex items-center justify-center hover:bg-[#2246A7]/90 transition-colors";

/** Menu das abas em carrossel: arrasta com o mouse ou o dedo, sem barra de rolagem, com setas nas pontas. */
function HelpTabsCarousel({ onSelect }: { onSelect: (value: TabValue) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef({ active: false, moved: false, startX: 0, startLeft: 0 });
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  /** Confere se há abas escondidas de cada lado, para mostrar ou esconder as setas. */
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 2);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [update]);

  /** Rola o menu 80% da largura visível para um lado (-1 = esquerda, 1 = direita). */
  const scrollByPage = (direction: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: "smooth" });
  };

  // Arrastar com o mouse (no toque o navegador já rola sozinho)
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || !ref.current) return;
    drag.current = { active: true, moved: false, startX: e.clientX, startLeft: ref.current.scrollLeft };
  };
  /** Move o menu junto com o mouse. Mais de 4 px já conta como arrasto, e não como clique. */
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d.active || !ref.current) return;
    const dx = e.clientX - d.startX;
    if (Math.abs(dx) > 4) d.moved = true;
    ref.current.scrollLeft = d.startLeft - dx;
  };
  /** Termina o arrasto. */
  const endDrag = () => {
    drag.current.active = false;
  };
  // Depois de arrastar, o clique não troca de aba
  const onClickCapture = (e: MouseEvent) => {
    if (!drag.current.moved) return;
    e.stopPropagation();
    e.preventDefault();
    drag.current.moved = false;
  };

  // Com mais abas do que cabe na tela, as setas ganham espaço próprio e não cobrem os nomes
  const hasArrows = canLeft || canRight;

  return (
    <div className={`relative bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 shadow-sm ${hasArrows ? "px-10" : ""}`}>
      <div
        ref={ref}
        onScroll={update}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onClickCapture={onClickCapture}
        className="overflow-x-auto select-none cursor-grab active:cursor-grabbing scrollbar-none"
      >
        <TabsList className="w-max min-w-full h-auto flex justify-start gap-1 bg-transparent p-1 rounded-none">
          {TABS.map(({ value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              // A aba troca no clique, e não ao apertar o mouse: senão, arrastar trocaria de aba
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                onSelect(value);
                e.currentTarget.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
              }}
              className={tabTriggerClass}
            >
              <Icon className="w-5 h-5 shrink-0" /> {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {canLeft && (
        <button type="button" aria-label="Abas anteriores" onClick={() => scrollByPage(-1)} className={`${tabArrowClass} left-1`}>
          <ChevronLeft className="h-4 w-4" strokeWidth={2.5} />
        </button>
      )}
      {canRight && (
        <button type="button" aria-label="Próximas abas" onClick={() => scrollByPage(1)} className={`${tabArrowClass} right-1`}>
          <ChevronRight className="h-4 w-4" strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
}

/** Data da última revisão, mostrada no rodapé. Atualizar sempre que o texto da Ajuda mudar. */
const REVIEWED_AT = "31/12/2026";

/** Classe do conteúdo de cada aba. */
const tabContentClass = "space-y-6 animate-in fade-in duration-300";

// ============================================================================
// COMO A SUPERBID CHAMA A WALLET (mesmos campos e códigos do Sandbox)
// ============================================================================

/** Endereço que a Superbid chama em produção. */
const GATE_URL = `${PRODUCTION_ORIGIN}/gate`;

/** Campos comuns dos exemplos, com o destino no meio. */
function gateFields(destination: Record<string, string>, campaign: string): Record<string, string> {
  return {
    environment: "production",
    auth_token: TOKEN_PLACEHOLDER,
    ...destination,
    return_uri: "<endereço da página da Superbid>",
    utm_source: BANNER_UTM_SOURCE,
    utm_medium: BANNER_UTM_MEDIUM,
    utm_campaign: campaign,
  };
}

/** Chamada do botão "Simular financiamento" da página da oferta. */
const OFFER_FIELDS: Record<string, string> = {
  ...gateFields({ offer_id: "<offerId da página>" }, OFFER_BUTTON_UTM.utm_campaign),
  ...OFFER_BUTTON_UTM,
};

/** Um destino da chamada: campos e o que a pessoa vê. */
interface GateDestination {
  q: string;
  a: ReactNode;
  fields: Record<string, string>;
  withLogin: string;
  withoutLogin: string;
}

/** Lista de ofertas aberta com o cliente logado: o que acontece. */
const LIST_WITH_LOGIN = "abre a lista já logada; \"Simular\" vai direto para a simulação.";
/** Lista de ofertas aberta sem login. */
const LIST_WITHOUT_LOGIN = "abre a mesma lista sem login; o login só é pedido no \"Simular\", e depois dele a simulação do lote abre sozinha.";
/** Formulário do produto aberto com o cliente logado. */
const PRODUCT_WITH_LOGIN = "abre o formulário do produto já logado.";
/** Formulário do produto aberto sem login. */
const PRODUCT_WITHOUT_LOGIN = "abre o login da Wallet e, depois de entrar, o formulário do produto.";

/** Lista de ofertas de um produto (`/produtos/ofertas?flow=`). */
function listDestination(flow: string, campaign: string, note: ReactNode): GateDestination {
  return {
    q: `Lista de ofertas: ${flow}`,
    a: note,
    fields: gateFields({ target_url: `/produtos/ofertas?flow=${flow}` }, campaign),
    withLogin: LIST_WITH_LOGIN,
    withoutLogin: LIST_WITHOUT_LOGIN,
  };
}

/** Home rolada até uma seção (`/produtos?secao=`). */
function sectionDestination(section: string, label: string, campaign: string): GateDestination {
  return {
    q: `Home na seção ${label}`,
    a: <>Abre a home e rola até a seção {label}.</>,
    fields: gateFields({ target_url: `/produtos?${HOME_SECTION_PARAM}=${section}` }, campaign),
    withLogin: "abre a home já logada, na seção.",
    withoutLogin: "abre a mesma home sem login, na seção.",
  };
}

/** Formulário de um produto sem oferta (`product_id`). */
function productDestination(id: string, label: string): GateDestination {
  return {
    q: `Formulário do produto: ${label}`,
    a: <>Produto sem oferta: vai o <Code>product_id</Code> <Code>{id}</Code>. A rota do produto precisa estar ativa no ambiente (backoffice, Configuração › Rotas); desligada, a pessoa vê a tela de erro.</>,
    fields: gateFields({ product_id: id }, `wallet_produto_${id}`),
    withLogin: PRODUCT_WITH_LOGIN,
    withoutLogin: PRODUCT_WITHOUT_LOGIN,
  };
}

/** Minhas simulações, sem parâmetro ou num produto (`/produtos/simulacoes?flow=`). */
const SIMULATION_DESTINATIONS: GateDestination[] = SIMULATION_CALLS.map((call, index) => ({
  q: index === 0 ? "Minhas simulações" : `Minhas simulações: ${call.label}`,
  a: <>{call.opens}{index > 0 && " Sem simulação nesse produto, abre no primeiro em que a pessoa tem."}</>,
  fields: gateFields({ target_url: call.path }, call.campaign),
  withLogin: "abre as simulações já logada.",
  withoutLogin: "abre o login da Wallet e, depois de entrar, as simulações, no mesmo produto.",
}));

/** Todos os destinos possíveis da chamada, na ordem da Ajuda. */
const GATE_DESTINATIONS: GateDestination[] = [
  {
    q: "Simulação de uma oferta (botão \"Simular financiamento\")",
    a: <>Vale para financiamento e cartão: mande só o <Code>offer_id</Code>, e a Wallet descobre o produto pelo lote. O <Code>product_id</Code> é opcional, para forçar um produto.</>,
    fields: OFFER_FIELDS,
    withLogin: "abre a simulação da oferta já logada.",
    withoutLogin: "abre o login da Wallet e, depois de entrar, a simulação da oferta.",
  },
  listDestination("Veículos", "wallet_veiculos", <>Mostra a escolha entre Carros e Caminhões. Abre em Carros, ou em Caminhões se Carros não tiver lotes.</>),
  listDestination("Carros", "wallet_carros", <>Só os lotes de carros que aceitam financiamento.</>),
  listDestination("Caminhões", "wallet_caminhoes", <>Só os lotes de caminhões que aceitam financiamento.</>),
  listDestination("Cartão", "wallet_cartao", <>Só os lotes que aceitam parcelamento no cartão.</>),
  listDestination("Imóveis", "wallet_imoveis", <>Só os lotes de imóveis que aceitam financiamento.</>),
  ...SIMULATION_DESTINATIONS,
  {
    q: "Home",
    a: <>Todos os produtos da Wallet. É o destino do banner principal.</>,
    fields: gateFields({ target_url: "/produtos" }, "wallet_home"),
    withLogin: "abre a home já logada.",
    withoutLogin: "abre a mesma home sem login; os botões que exigem login mostram um cadeado.",
  },
  sectionDestination("seguranca", "Segurança", "wallet_home"),
  sectionDestination("cartao", "Cartão", "wallet_cartao"),
  sectionDestination("veiculos", "Veículos", "wallet_veiculos"),
  sectionDestination("imoveis", "Imóveis", "wallet_imoveis"),
  sectionDestination("emprestimos", "Empréstimos", "wallet_emprestimos"),
  sectionDestination("seguros", "Seguros", "wallet_seguros"),
  productDestination("6", "Home Equity"),
  productDestination("7", "Car Equity"),
  productDestination("9", "Seguro Auto"),
];

/** Obrigatoriedade e exemplo de cada campo; a explicação é a mesma do Sandbox (`CALL_FIELD_HELP`). */
const GATE_FIELD_ROWS: [string, string, string][] = [
  ["auth_token", "Só com login na Superbid", TOKEN_PLACEHOLDER],
  ["offer_id", "Um dos três destinos", "4680825"],
  ["product_id", "Um dos três destinos", "6"],
  ["target_url", "Um dos três destinos", "/produtos/ofertas?flow=Veículos"],
  ["environment", "Recomendado", "production"],
  ["return_uri", "Recomendado", "https://www.superbid.net/..."],
  ["utm_source", "Recomendado", OFFER_BUTTON_UTM.utm_source],
  ["utm_medium", "Recomendado", OFFER_BUTTON_UTM.utm_medium],
  ["utm_campaign", "Recomendado", OFFER_BUTTON_UTM.utm_campaign],
];

// ============================================================================
// CRONS
// ============================================================================

/** Os 8 jobs do banco (abas Crons e Ambiente novo). Mesma lista de supabase/crons.sql. */
const CRON_JOB_ROWS = [
  [<Code>processar-notificacoes-pendentes</Code>, <Code>* * * * *</Code>, "A cada minuto", "Envia os e-mails da fila"],
  [<Code>resolver-geo-login-history</Code>, <Code>*/5 * * * *</Code>, "A cada 5 minutos", "Completa a cidade dos acessos ao backoffice"],
  [<Code>screening-daily</Code>, <Code>0 23 * * *</Code>, "Todo dia, 20:00", "Busca diária do Screening e e-mail de resumo"],
  [<Code>edge_rate_limits_cleanup</Code>, <Code>0 3 * * *</Code>, "Todo dia, 00:00", "Apaga contadores e bloqueios antigos do rate limit"],
  [<Code>ip_geo_cache_cleanup</Code>, <Code>17 * * * *</Code>, "De hora em hora, no minuto 17", "Apaga do cache de IPs o que passou da validade"],
  [<Code>limpar-net-http-response</Code>, <Code>0 3 * * *</Code>, "Todo dia, 00:00", "Apaga respostas antigas das chamadas dos crons"],
  [<Code>purge-cron-job-details</Code>, <Code>0 3 * * *</Code>, "Todo dia, 00:00", "Apaga o histórico de execução com mais de 7 dias"],
  [<Code>limpar-logs-cron-diario</Code>, <Code>30 3 * * *</Code>, "Todo dia, 00:30", "Libera o espaço do histórico apagado"],
];

/** Os gatilhos do banco (aba Triggers). Mesma lista do baseline; o teste eventos-das-simulacoes confere os nomes. */
const TRIGGER_ROWS: ReactNode[][] = [
  [<Code>{"trg_updated_at_<tabela>"}</Code>, "38 tabelas", "Antes de alterar uma linha", <Code>handle_updated_at</Code>, "Grava a data e a hora em updated_at"],
  [<Code>trg_backoffice_user_details</Code>, "backoffice_users", "Depois de criar ou alterar", <Code>log_backoffice_user_change</Code>, "Guarda o histórico do usuário do backoffice"],
  [<Code>trg_inactivate_alerts_backoffice_users</Code>, "backoffice_users", "Depois de inativar", <Code>inactivate_user_alerts</Code>, "Inativa os alertas do mesmo e-mail"],
  [<Code>trg_inactivate_alerts_screening_users</Code>, "screening_users", "Depois de inativar", <Code>inactivate_user_alerts</Code>, "Inativa o e-mail diário do Screening do mesmo e-mail"],
  [<Code>trg_delete_events_simulations</Code>, "simulations", "Depois de apagar", <Code>delete_simulation_events</Code>, "Apaga os eventos da simulação"],
  [<Code>trg_delete_events_visits</Code>, "visits", "Depois de apagar", <Code>delete_simulation_events</Code>, "Apaga os eventos da visita"],
];

/** Lista os gatilhos que existem no banco (aba Triggers). */
const TRIGGERS_LIST_SQL = `select c.relname as tabela, t.tgname as gatilho, p.proname as funcao,
       case t.tgenabled when 'D' then 'desligado' else 'ligado' end as situacao,
       pg_get_triggerdef(t.oid) as definicao
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_proc p on p.oid = t.tgfoid
 where c.relnamespace = 'public'::regnamespace
   and not t.tgisinternal
 order by p.proname, c.relname;`;

/** Modelo de gatilho novo, no nosso padrão (aba Triggers). */
const TRIGGER_TEMPLATE_SQL = `create or replace function public.<funcao>()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  -- o que fazer
  return null;
end;
$$;
revoke execute on function public.<funcao>() from public, anon, authenticated, service_role;
comment on function public.<funcao>() is 'Sistema: gatilho — <o que faz>.';

create or replace trigger trg_<acao>_<tabela> after delete on public.<tabela>
  for each row execute function public.<funcao>();`;

/** Quem manda avisos e como (aba Webhooks). O teste eventos-das-simulacoes confere se todo parceiro do webhook está aqui. */
const WEBHOOK_PARTNER_ROWS: ReactNode[][] = [
  [<b>Endereço</b>, <><Code>{"/financial-gateway-webhook/fandi/<simulação>/<registro>/<horário>/<assinatura>"}</Code>. Um para cada simulação: nós criamos e mandamos no pedido.</>, <><Code>/financial-gateway-webhook/flowcredi</Code>. Um só para todos os avisos, cadastrado no Portal Parceiro.</>],
  [<b>Quando manda</b>, "Quando o banco responde à proposta", "Sempre que o status da proposta muda em algum banco"],
  [<b>Assinatura</b>, <>No próprio endereço, feita por nós com <Code>WEBHOOK_MASTER_SECRET</Code>. A Fandi só devolve o que mandamos.</>, <>Nos cabeçalhos <Code>X-Flowcredi-Timestamp</Code> e <Code>X-Flowcredi-Signature</Code>, feita pela FlowCredi com <Code>FLOWCREDI_WEBHOOK_SECRET</Code>.</>],
  [<b>Prazo</b>, "5 minutos, contados da simulação", "Sem prazo"],
  [<b>Como achamos a simulação</b>, "Pelo número que está no endereço", <>Pelo número do processo (<Code>data.processId</Code>)</>],
  [<b>De onde vem o resultado</b>, "Do próprio aviso: com código do banco, Aprovada; sem ele, Recusada", "Não usamos o status do aviso: consultamos a API de Bancos da FlowCredi"],
];

/** O que fazemos com cada aviso (aba Webhooks). */
const WEBHOOK_OUTCOME_ROWS: ReactNode[][] = [
  ["Certo", "200", "200", <Code>success</Code>, "Não"],
  ["A simulação ainda não existe", "200, e fica guardado", "200, e fica guardado", <><Code>pending</Code> <Code>simulation_not_found</Code></>, "Só se continuar sem existir depois de 1 minuto: Segurança"],
  ["Sem assinatura ou assinatura que não confere", "500", "401", <><Code>refused</Code> <Code>missing_signature</Code> ou <Code>invalid_signature</Code></>, "Sim: Segurança"],
  ["Fora do prazo", "500", "Não se aplica", <><Code>refused</Code> <Code>expired</Code></>, "Não"],
  ["Simulação de outro parceiro", "500", "Não se aplica: só procura processos da FlowCredi", <><Code>refused</Code> <Code>access_denied</Code></>, "Sim: Segurança"],
  ["Conteúdo quebrado ou maior que 64 KB", "500", "400", <><Code>refused</Code> <Code>invalid_payload</Code></>, "Não"],
  ["Repetido", "200, sem gravar de novo", "200, sem gravar de novo", <><Code>ignored</Code> <Code>duplicate</Code></>, "Não"],
  ["Sem mudança nos bancos ou de um tipo que não usamos", "Não se aplica", "200", <><Code>ignored</Code> <Code>no_change</Code> ou <Code>unsupported_event</Code></>, "Não"],
  ["Erro nosso ou do parceiro ao tratar", "500", "503 (chave ausente ou recusada), 200 (a API de Bancos não achou o processo) ou 500", <Code>failed</Code>, "FlowCredi, chave da API ausente ou recusada: Integrações"],
  ["Mais de 60 avisos por minuto do mesmo IP", "429", "429", "Não vira evento: fica na tela Rate limit", "Sim: o alerta de limite de chamadas"],
];

/** Últimas execuções de um job (aba Crons). */
const CRON_HISTORY_SQL = `select j.jobname, d.status, d.return_message, d.start_time
from cron.job_run_details d
join cron.job j using (jobid)
where j.jobname = '<nome do job>'
order by d.start_time desc
limit 20;`;

/** Respostas das chamadas que os jobs fizeram às Edge Functions (aba Crons). */
const CRON_RESPONSE_SQL = `select created, status_code, timed_out, error_msg, content
from net._http_response
order by created desc
limit 20;`;

/** Roda um job agora, sem esperar o horário (aba Crons). */
const CRON_RUN_NOW_SQL = `do $$ begin
  execute (select command from cron.job where jobname = '<nome do job>');
end $$;`;

// ============================================================================
// PÁGINA
// ============================================================================

/** Roteiro de testes por produto: o que cada um confere e em qual arquivo (`src/test`). */
const TEST_PRODUCT_ROWS: ReactNode[][] = [
  ["Cartão de Crédito", "Parcelas por prazo, Parcela Padrão da rota marcada (sem ela, o maior prazo), tarifa cadastrada na rota (sem conta) e igual à da /sbxpay, taxa ao mês, valor igual ao do lote, sem entrada, limite da rota, e-mail do resultado; saída do passo gravando a visita; botões no skeleton enquanto as parcelas carregam", <><Code>cartao-e-limites</Code> <Code>tarifa-do-cartao</Code> <Code>saida-da-jornada</Code> <Code>botoes-no-skeleton-do-cartao</Code></>],
  ["Fin. Carros e Fin. Caminhões (Fandi)", "Pedido enviado à Fandi (cliente, veículo, lote), valor dentro da faixa, endereço de retorno aceito pelo webhook; no retorno: assinatura, prazo de 5 min, dono da simulação, aviso repetido, aviso que chega antes de a simulação ser salva, Aprovada/Recusada e banco fora do cadastro", <Code>fandi-webhook</Code>],
  ["Fin. Imobiliário (FlowCredi)", "Até 80% do imóvel e 36 a 420 meses (padrão), limites por subcategoria, faixa de valor do imóvel, cidade e UF do lote, banco fixo só da rota, escolha da Taxa Balcão, regime e índice da taxa (IPCA, TR…)", <><Code>flowcredi-imobiliario-home-equity</Code> <Code>flowcredi-balcao</Code> <Code>consulta-simulacoes</Code></>],
  ["Home Equity (FlowCredi)", "Tipo do imóvel, tipos bloqueados, % por tipo menos saldo devedor, estado, cidade, CEP e valor obrigatórios, prazo de 12 a 240 meses", <><Code>flowcredi-imobiliario-home-equity</Code> <Code>flowcredi-home-equity-term</Code></>],
  ["Car Equity (FlowCredi)", "Placa, ano, UF aceitas, % do veículo menos saldo, banco do financiamento, parcelas da lista, motivo, aceites obrigatórios, renda mínima, prazo pela idade; na simulação, só os produtos da rota (CGA_PRICE), pedidos sem o código e com as parcelas mês a mês; etapa de ofertas ligada por padrão", <Code>flowcredi-car-equity</Code>],
  ["Botão do passo de ofertas da FlowCredi", "\"Solicitar análise\" em Imóveis, Home Equity e Car Equity; o clique leva ao próximo passo; aviso do Car Equity com taxa, valor e prazo finais; opção única sem carrossel; \"Consultar condições\" ou \"Continuar\" no passo do crédito.", <Code>flowcredi-botao-ofertas</Code>],
  ["Valor e passos das jornadas da FlowCredi", "Percentual do imóvel ou do veículo no campo do valor, sem percentual no prazo; botão \"Consultar condições\" e frases de espera iguais em Imóveis, Home Equity e Car Equity; quadrados dos passos", <Code>flowcredi-valor-e-passos</Code>],
  ["Dados do e-mail de alerta", "Quem, visita, simulação, oferta e origem; nenhuma linha vazia nem null; e-mail, login e documentos mascarados; visita de outra pessoa não entra; falha na busca desses dados não segura o alerta; nenhuma tabela lida pela chave secreta; conexão do banco toda fora: o alerta não sai e quem chamou segue; avisos de limite em 1, 10, 50 e 200 bloqueios; e-mail descartado pela fila, lista de ofertas sem login; retorno recusado da Fandi não manda e-mail", <><Code>alertas-com-dados</Code> e <Code>alertas-novos</Code></>],
  ["Grupo do alerta por resposta de parceiro", "E-mail só para o grupo escolhido em Resultados; sem grupo, Operação; grupo sem ninguém ativo, todos; \"Quem recebe\" obrigatório com o alerta ligado; colunas de result_partner_types no baseline e grupos no seed", <Code>alerta-grupo-da-resposta</Code>],
  ["Etapas e parcela do Car Equity", "Renda antes do crédito, com e sem a etapa de ofertas; renda enviada na simulação; parcelas iguais e diferentes na tela, em Minhas simulações e no e-mail; \"*\" com CET ou taxa; \"*\" no fim do \"Ver detalhes\", também no Home Equity", <Code>car-equity-parcela</Code>],
  ["Caixa das ofertas", "Veículos, imóveis, Home e Car Equity, na tela e no e-mail: entrada só quando existe, valor solicitado ou financiado, CET ou taxa, parcelas iguais sem \"Ver detalhes\", valor acima da parcela no celular e as mesmas linhas ao trocar de opção", <Code>caixa-de-oferta</Code>],
  ["WhatsApp nas jornadas da FlowCredi", "Botão no último passo, no e-mail do envio e em Minhas simulações só com contato na rota e protocolo; mensagem com o produto, o protocolo e o nome e sem o documento; em imóveis, a entrada e o valor financiado devolvidos pela FlowCredi; mensagem do site igual à do e-mail; texto do lote não quebra o HTML; Fandi e parceiros com a mensagem de sempre", <><Code>flowcredi-whatsapp-email</Code> <Code>flowcredi-whatsapp-passos</Code></>],
  ["Home Equity, etapa Seu imóvel", "Linha \"Crédito de até…\" com o espaço reservado antes de o cliente responder se o imóvel está quitado", <Code>home-equity-imovel</Code>],
  ["Seguro Auto", "Clique grava no orquestrador antes de abrir a seguradora; falha não abre; sessão vencida leva ao login dentro do site; WhatsApp em aba nova", <Code>seguro-saida-parceiro</Code>],
  ["Lote encerrado ou vendido na lista de ofertas", "Leilão ou tomada de preço com o fim no passado: selo \"Encerrado\" e o botão continua; vendido: selo \"Vendido\" e o botão continua; lote que a Superbid não acha ao simular (OFFER_NOT_FOUND): \"Encerrado\", foto em cinza e sem botão; Mercado Balcão só encerra pela recusa. A busca pelo id acha lote de evento público com o leilão terminado (Oroch 5141528) e o vendido simula", <><Code>lote-encerrado-nas-ofertas</Code> <Code>status-dos-lotes</Code> <Code>jornada-regras</Code></>],
  ["Consulta de ofertas (todos os produtos)", "Endereço montado para a Superbid por produto (carros, caminhões, imóveis, cartão), keyword da rota lida só por função do banco (sem ela, a lista vem sem keyword), evento privado, até 60 por página, lote já simulado, produtos sem catálogo e erro da Superbid", <><Code>consulta-ofertas</Code> <Code>public-gateway-stage1</Code></>],
];

/** O que é testado fora dos produtos. */
const TEST_AREA_ROWS: ReactNode[][] = [
  ["Segurança", "Assinaturas entre funções e dos crons, IP do cliente assinado, domínios aceitos, navegação sempre dentro do site (appPath), barras fixas das telas do cliente paradas quando uma lista abre, uma entrada por função no config.toml, payload do navegador só com chaves permitidas", <><Code>seguranca-assinaturas</Code> <Code>navegacao-e-formatos</Code> <Code>parceiros-dados</Code> <Code>gate-origin</Code></>],
  ["Jornada", "Dono do lote, simulação x visita x cliente, banco fora recusa, visita e simulação nunca lidas pela chave secreta, rota mais específica vale (evento > vendedor > produto > subcategoria > categoria) e é lida só por função do banco, evento privado", <Code>jornada-regras</Code>],
  ["Erros e indisponibilidade", "Tela padrão de erro (texto, código entre parênteses, contagem que para com a aba escondida); limite de uso com a mesma resposta da indisponibilidade; rede, limite e servidor fora voltam para a mesma página e só sessão vencida leva ao login; texto do banco, do parceiro ou do navegador nunca chega ao cliente; passo que não existe na jornada; termo sem o nome do parceiro", <><Code>erro-padrao-e-limite</Code> <Code>erro-nas-jornadas</Code> <Code>erro-no-servidor</Code></>],
  ["Fontes do site", "Todo arquivo declarado existe, com a licença; nenhuma chamada ao Google Fonts; texto visível enquanto a fonte carrega; prioridade só para as do alto da página", <Code>fontes-do-site</Code>],
  ["Home de produtos", "Botões com o mesmo tamanho enquanto mostram \"Aguarde...\"; o botão Simulações trava junto com os de produto, grava a visita e abre pelo nome do produto; falha ao gravar não impede de abrir; com login, só os botões do perfil da pessoa (PF ou PJ), e os dos dois perfis quando não há cadastro ou o banco falha; consulta da rota de um card: devolve só as regras, e duas rotas iguais não valem", <><Code>botao-aguarde</Code> <Code>abrir-minhas-simulacoes</Code> <Code>home-perfil-pf-pj</Code></>],
  ["Login do cliente", "Token de transição e sessão definitiva, destino do login e dono da visita; login certo no \"Voltar\" do navegador e mantido em falha de rede", <><Code>auth-exchange</Code> <Code>public-gateway-stage1</Code> <Code>voltar-do-navegador</Code></>],
  ["Trava de ambiente", "Com e sem a secret: login, sessão e chegada da Superbid de cada ambiente; valor com maiúsculas ou desconhecido; .env e secret iguais, diferentes ou faltando; home, ofertas e Webdesk; Sandbox sem a escolha quando o .env está preenchido", <Code>trava-de-ambiente</Code>],
  ["Login por cookie", "Quem está logado: só nome, login e link do backoffice, e \"não\" para quem não entrou, login falso, vencido ou chamada de outro endereço; token fora do corpo da resposta; aba nova já logada; chegada da Superbid; \"Sair\" em todas as abas, mesmo com queda de rede", <><Code>login-por-cookie</Code> <Code>login-por-cookie-servidor</Code></>],
  ["E-mail da FlowCredi no envio", "Um e-mail por solicitação enviada nos três produtos, com o protocolo, os valores e as condições gravadas; sem condições ou com falha no banco sai assim mesmo; a simulação não manda e-mail; falha aqui não derruba o envio", <Code>flowcredi-email-envio</Code>],
  ["Número do lote", "Telas, e-mails e WhatsApp com o número do lote e o da oferta, cada um com o seu nome; sem número, nada quebrado no texto; botões de cada e-mail com a mesma largura", <Code>numero-do-lote</Code>],
  ["Taxa e CET", "Veículos (Fandi) com o nome CET no resultado, no card, no e-mail e no backoffice; parceiros e cartão continuam com o nome de taxa; sempre com vírgula", <Code>taxa-e-cet</Code>],
  ["E-mails de simulação", "Botão \"Ver minhas simulações\" nos cinco e-mails: abre o produto certo, sem dado do cliente no endereço, no domínio de FRONTEND_URL (sem ela, não aparece); posição com e sem oferta e WhatsApp; nomes iguais aos do site", <Code>email-minhas-simulacoes</Code>],
  ["Parceiros", "Texto da resposta sem CPF, CNPJ e e-mail, status da tabela Resultados, nome do banco, código FIPE", <Code>parceiros-dados</Code>],
  ["Screening", "Quem recebe o e-mail diário (falha, novidade, sem alterações), e-mail único por configuração, HTML sem código injetado e só fotos da Superbid, textos da tela de alertas", <Code>screening-email-diario</Code>],
  ["Chamada da Superbid", "Com o token: confere a pessoa na Superbid, cria a sessão, grava a visita com o dono, as UTMs e o produto pedido, e abre logada, sem login; sem o token, com a sessão vencida ou logado sem visita na URL: uma ida só ao login e volta para o mesmo produto; site de fora é recusado; oferta que não existe avisa a equipe em Operação e a tela diz que ela não está disponível", <><Code>superbid-abre-simulacoes</Code> <Code>login-volta-para-a-pagina</Code></>],
  ["Login do Sandbox", "Um seletor só para Stage e Produção; com o token vencido, volta ao login no mesmo ambiente, sem o token", <Code>sandbox-login</Code>],
  ["Bancos na lista de Simulações", "Um, dois, três ou mais bancos: setas, posição, volta ao primeiro, clique na seta e arrasto sem abrir os detalhes, parcela do banco na frente, banco sem logo e linha sem a lista de bancos", <Code>bancos-na-lista</Code>],
  ["Filtros do backoffice e nomes", "Dashboard, Simulações e Consultas buscam parceiros, produtos e status numa função do banco; com ela fora, a tela abre com os filtros vazios; no detalhe da FlowCredi, o nosso status de cada banco vem de outra função; nos e-mails de alerta, sem o nome do parceiro vai o número", <Code>filtros-e-nomes</Code>],
  ["Backoffice e relatórios", "Gestão de usuários só para admin ativo com o login do ambiente (Google em dev; SAML em homologação e produção); cadastro, perfil, permissões, inativação e pedido de acesso só por função do banco, com o alerta do que mudou; usuário do Screening criado ou alterado gera o alerta, lido sem acesso direto à tabela; rótulos e meses dos gráficos, nome das logos dos bancos; relatório Funil: passos e retornos de cada grupo, origem do acesso (UTM) de cada grupo, percentual sobre as consultas, colunas da tabela e do Excel, Total dos gráficos, mensagem de erro; relatório Falhas: quantidades, filtros que dependem um do outro, páginas, nome de todos os códigos, Excel em partes e mensagem de erro; relatório Notificações: quadros, segundo nível de botões, situação, motivos dos alertas, período do calendário, perfil viewer e Excel; botão PDF: prepara a tela, espera os gráficos, imprime uma vez e volta ao normal; painel Passos da simulação, com o conteúdo do passo só para admin; relatório Geolocalização: cartão na ordem alfabética, qualquer perfil, filtro de origem e abas do Excel; tela Parâmetros: lista do banco, Salvar dentro dos limites, Cache de IPs e Rate limit só mostram, padrão do rate limit igual ao do registry.ts", <><Code>backoffice-acesso-e-relatorios</Code> <Code>relatorio-falhas</Code> <Code>relatorio-funil</Code> <Code>relatorio-notificacoes</Code> <Code>pdf-dos-relatorios</Code> <Code>painel-passos</Code> <Code>geolocalizacao-nos-relatorios</Code> <Code>parametros-do-app</Code></>],
  ["Simulações do cliente", "Tela em páginas (abrir, trocar de seção, aba e página, carregar mais no celular sem repetir, falha com nova tentativa), quantidades por seção, aba e vigentes, parâmetros inválidos sem chegar ao banco, lotes conferidos só ao abrir; validade, vigência das tarifas do cartão, aviso de valor alterado e rótulo do valor simulado por modalidade; contagem da home e do menu numa chamada só e nova a cada abertura; cards de empréstimo e de imóveis (valores, opções, resposta dos bancos, Ver detalhes carregando); carrossel de opções (caixas iguais, setas, centro) e a mesma ordem no painel Ver detalhes; opção marcada pelo cliente e recusa de dado inválido; rótulo de todos os status, detalhe só com o que foi gravado e só para o dono, telas do cliente sem acesso direto ao banco; valor atual do lote no card; painel do lote aberto pela linha do lote e da oferta nos cards; valores e WhatsApp da encerrada ainda na validade; regra lida do histórico da simulação e não da rota de hoje, contato de WhatsApp gravado, selo de parceria no alto (o mesmo na aba) ou em cada card; card de seguro (só consultou, foi ao parceiro, com e sem WhatsApp, Cotar novamente), box sem simulação apagado e tela sem nenhuma simulação; skeleton da foto até ela carregar, com as vizinhas depois; botões lado a lado em imóveis; situação do lote (offer_available), consulta em grupo de 60, falha ou demora da Superbid sem gravar, data de fim no horário de São Paulo e log de lotes não devolvidos", <><Code>minhas-simulacoes-paginas</Code> <Code>simulacoes-cliente</Code> <Code>consulta-simulacoes</Code> <Code>status-dos-lotes</Code> <Code>card-emprestimo</Code> <Code>card-imoveis</Code> <Code>card-seguro</Code> <Code>card-valor-atual</Code> <Code>linha-do-lote</Code> <Code>valor-simulado-modalidade</Code> <Code>contagem-das-simulacoes</Code> <Code>carrossel-de-opcoes</Code> <Code>condicao-marcada</Code> <Code>regra-do-historico</Code> <Code>carrossel-de-fotos</Code></>],
  ["Rotas", "Pergunta ao salvar: só aparece o que mudou e atinge simulação, começa desmarcada, Voltar não salva, o que foi marcado vai na mesma gravação, quantidade com e sem repetição, textos da validade maior e menor, erro ao contar não salva; no SQL, quem executa cada função e só admin", <Code>rota-atualiza-simulacoes</Code>],
  ["Eventos das simulações", "Cada etapa e o motivo de cada falha; Negado e sem ofertas não são falha; dado pessoal e segredo fora do registro; erro ao registrar não atrapalha a simulação; aviso que chega antes é guardado e aplicado uma vez só, na Fandi e na FlowCredi, e mantém o motivo; se falhar ao aplicar, tenta até 3 vezes; lead da FlowCredi separado da simulação; aviso falso, vencido e repetido; alerta depois de 1 minuto e no máximo um por hora; apagar a simulação ou a visita apaga os eventos; todo gatilho do banco está na aba Triggers e todo parceiro do webhook, na aba Webhooks", <Code>eventos-das-simulacoes</Code>],
  ["Consulta de endereço", "CEP, endereço e cidades só com sessão e pelo servidor; pedido fora do formato não sai daqui; CEP que não existe é resposta normal; falha registrada com o produto, a tela e a visita só de quem é dono, sem o CEP nem a rua; resposta guardada; na tela, falha libera o preenchimento", <Code>consulta-de-endereco</Code>],
  ["Catálogo das RPCs", "Cada função do banco aparece uma vez, num grupo e num assunto, com objetivo; funções da tela Simulações só pelo db_edge_worker; os arquivos de \"Usada por\" existem e citam a função", <Code>catalogo-rpcs</Code>],
  ["SQL das funções do banco no código", "Todo arquivo que chama uma função do banco tem o SQL completo dela em comentário, e o SQL de função escrito em comentário é igual ao do arquivo que cria o banco", <Code>sql-no-cabecalho</Code>],
  ["E-mail e chaves", "Trava de envio do gateway de notificações, chaves da Supabase, consulta de geo; cidade dos acessos ao backoffice gravada só por função do banco, e uma falha não para as outras", <><Code>notification-gateway</Code> <Code>supabase-keys</Code> <Code>geo-lookup</Code> <Code>cidade-dos-acessos</Code></>],
  ["Acesso ao banco e mapa da segurança", "No arquivo que cria o banco: toda tabela com RLS e política, nenhuma tabela para a chave pública, para quem entra no backoffice nem para a chave secreta; o usuário das Edge Functions não apaga nem lê tabela do backoffice; a chave secreta não executa função do Screening; nenhuma tela e nenhuma Edge Function lê tabela pela Data API; todo arquivo citado no mapa da aba Segurança existe", <Code>mapa-da-seguranca</Code>],
  ["Profissões", "Leitura dos arquivos da CBO (acento, espaço dobrado, arquivo trocado ou de outro tipo), sugestões por nome e sinônimo, todas as que combinam, sem acento, no feminino e com as marcadas primeiro, campo que aceita texto livre com e sem a lista; a função exige sessão e não recebe parâmetro; na tela: conferir não grava, importar grava, painel com origem, versão e frequência; no SQL: quem executa cada função e só admin", <Code>profissoes</Code>],
  ["Proteção das páginas", "Iframe: nenhum outro site em produção, só o editor do Lovable fora dela, nenhum na ponte /gate; lista do que a página pode carregar; código dos scripts novo a cada página e nunca o que veio do navegador; arquivos e redirecionamentos sem mudança; nenhuma página com script sem o código; impressão e PDF sem os scripts da página; o teste do Sandbox acerta quando o navegador bloqueia e erra em modo de aviso", <><Code>cabecalhos-de-seguranca</Code> <Code>impressao-sem-scripts</Code> <Code>protecao-no-sandbox</Code></>],
  ["Contrato com a Superbid", "Os códigos do Sandbox só enviam campos que a ponte /gate e a financial-gateway-gate leem, ambiente válido, UTMs, banners e endereço de produção", <Code>contrato-superbid-sandbox</Code>],
];

/** Arquivos do bucket logos (aba Imagens). Mesma lista da pasta supabase/storage/logos/. */
const LOGO_FILE_ROWS: ReactNode[][] = [
  [<Code>wallet-sbx-header-email.png</Code>, "Cabeçalho dos e-mails", "Todos os e-mails, anexada pelas Edge Functions", "À mão, no Storage"],
  [<><Code>wallet-sbx-200_60.png</Code> <Code>wallet-sbx-400_120.png</Code></>, "Logo da Wallet", "Sem uso no código", "À mão, no Storage"],
  [<><Code>sbx_400_400.png</Code> <Code>meresolve_400_400.png</Code> <Code>flowcredi_400_400.png</Code></>, "Logo do parceiro", "Telas Simulações, Consultas e Rotas", "À mão, no Storage"],
  [<><Code>sbx_email_96.png</Code> <Code>meresolve_email_96.png</Code> <Code>flowcredi_email_96.png</Code></>, "Logo do parceiro, versão de e-mail", "Sem uso no código", "À mão, no Storage"],
  [<Code>{"<banco>_400_400.png"}</Code>, "Logo do banco", "Tela Bancos, tela Simulações e ofertas da FlowCredi no site", "Tela Bancos"],
  [<Code>{"<banco>_email_96.png"}</Code>, "Logo do banco, versão de e-mail", "E-mail do envio à FlowCredi e prévia na tela Bancos", "Tela Bancos"],
  [<b>{"<banco>"}</b>, "Os 33 nomes na pasta", "banco_do_brasil, bari, bbc, bradesco, bv, c6, caixa, carbank, cashme, crediblue, creditas, daycoval, galleria, guardian, inter, itau, kavak, kuna, libra, omni, oncar, oxy, pan, paulista, pontte, porto_bank, rodobens, safra, santander, solve, stellantis, volpi_tech, zilicred (o BV e o BV (Votorantim) usam a mesma imagem)", "—"],
];

/** Ambiente novo, item 0.6: endereço das logos com o domínio próprio da API, em banco que acabou de receber o seed. */
const API_DOMAIN_LOGOS_SQL = `update partners set logo_url = replace(logo_url, 'SEU-PROJETO.supabase.co', 'api-servicosfinanceiros.sbxos.com');
update financial_institutions set logo_url = replace(logo_url, 'SEU-PROJETO.supabase.co', 'api-servicosfinanceiros.sbxos.com');`;

/** Etapas de uma simulação, na ordem (aba Falhas). Mesma lista de `SimulationEventName`, em _shared/simulation-events.ts. */
const EVENT_NAME_ROWS: ReactNode[][] = [
  [<Code>simulation_requested</Code>, "O cliente pediu a simulação", <Code>wallet</Code>, "Todos, só ao simular"],
  [<Code>partner_session</Code>, "Abertura da sessão no parceiro", <Code>fandi</Code>, "Carros e caminhões"],
  [<Code>simulation_result</Code>, "Resposta da simulação", <><Code>wallet</Code> (cartão) <Code>fandi</Code> <Code>flowcredi</Code></>, "Todos"],
  [<Code>simulation_saved</Code>, "Simulação salva no nosso banco", <Code>wallet</Code>, "Todos, só ao simular"],
  [<Code>condition_chosen</Code>, "O cliente marcou uma oferta", <Code>wallet</Code>, "FlowCredi"],
  [<Code>proposal_requested</Code>, "O cliente pediu o envio da proposta (o lead)", <Code>wallet</Code>, "FlowCredi, no envio"],
  [<Code>terms_accepted</Code>, "Aceites gravados na API de Termos", <Code>flowcredi</Code>, "FlowCredi, no envio"],
  [<Code>proposal_sent</Code>, "Proposta enviada ao parceiro", <><Code>fandi</Code> <Code>flowcredi</Code></>, "Fandi: logo após simular. FlowCredi: no envio"],
  [<Code>proposal_saved</Code>, "Envio salvo no nosso banco", <Code>wallet</Code>, "FlowCredi, no envio"],
  [<Code>email_queued</Code>, "E-mail do cliente na fila", <Code>wallet</Code>, "Quando a etapa tem e-mail"],
  [<Code>webhook_received</Code>, "Chegou um aviso do parceiro", <><Code>fandi</Code> <Code>flowcredi</Code></>, "Fandi e FlowCredi"],
  [<Code>address_lookup</Code>, "Consulta do CEP ou do endereço", <Code>viacep</Code>, "Home Equity, só se falhar"],
  [<Code>cities_lookup</Code>, "Consulta das cidades do estado", <Code>ibge</Code>, "Home Equity, só se falhar"],
  [<Code>offer_lookup</Code>, "Consulta de lote ou da lista de lotes", <Code>sbx</Code>, "Só se falhar"],
  [<Code>event_lookup</Code>, "Consulta do evento (leilão)", <Code>sbx</Code>, "Só se falhar"],
  [<Code>customer_lookup</Code>, "Consulta do cadastro de quem vem da sbX", <Code>sbx</Code>, "Só se falhar"],
];

/** Telas (aba Falhas). Mesma lista de `SimulationEventStep`, em _shared/simulation-events.ts. */
const EVENT_STEP_ROWS: ReactNode[][] = [
  [<Code>property</Code>, "Seu imóvel", "Home Equity: CEP e cidades"],
  [<Code>simulation</Code>, "Simulação (Seu crédito, no Car Equity)", "Pedido, resposta e gravação da simulação"],
  [<Code>offers</Code>, "Ofertas", "FlowCredi: marcar uma oferta ou ver as parcelas de outra"],
  [<Code>personal_data</Code>, "Seus dados", "FlowCredi: envio da proposta"],
  [<Code>after_submit</Code>, "Nenhuma: o cliente já saiu", "Aviso do parceiro"],
  [<Code>page_open</Code>, "Abertura da jornada", "O lote não veio da sbX ao abrir a página"],
  [<Code>offer_page</Code>, "Página do lote", "Consulta do lote"],
  [<Code>event_page</Code>, "Página do evento", "Consulta do evento"],
  [<Code>offer_list</Code>, "Lista de lotes", "Consulta da lista, com ou sem login"],
  [<Code>my_simulations</Code>, "Minhas simulações", "Conferência dos lotes"],
  [<Code>sign_in</Code>, "Entrada pela sbX", "Consulta do cadastro do cliente"],
];

/** Situação de cada evento (aba Falhas). Mesma lista do CHECK da coluna `status`. */
const EVENT_STATUS_ROWS: ReactNode[][] = [
  [<Code>success</Code>, "A etapa funcionou, com qualquer resposta: aprovado, negado ou sem ofertas", "Não"],
  [<Code>failed</Code>, "A etapa quebrou: erro do parceiro, demora ou erro nosso", "Sim"],
  [<Code>refused</Code>, "Barrado por uma regra nossa ou aviso recusado", "Sim, separado: não é defeito"],
  [<Code>ignored</Code>, "Aviso sem efeito: repetido, sem mudança ou de um tipo que não usamos", "Não"],
  [<Code>pending</Code>, "Aviso guardado, esperando a simulação ser salva", "Só se continuar assim"],
];

/** Motivos (aba Falhas). Mesma lista de `SimulationEventReason`, em _shared/simulation-events.ts. */
const EVENT_REASON_ROWS: ReactNode[][] = [
  [<Code>partner_error</Code>, "O parceiro respondeu com erro ou não respondeu", "Ver error_message. Repetindo, falar com o parceiro"],
  [<Code>timeout</Code>, "Demorou demais", "Ver se o parceiro está lento. Um caso isolado não pede ação"],
  [<Code>save_error</Code>, "O parceiro respondeu e a gravação no nosso banco falhou", "Ver os Logs da financial-gateway. O cliente ficou sem o resultado"],
  [<Code>internal_error</Code>, "Erro nosso, como uma secret que falta", "Ver os Logs da função"],
  [<Code>validation_error</Code>, "Dado fora da regra (valor, prazo, idade, aceite)", "Normal em pouca quantidade. Muitos iguais: conferir a rota ou a tela"],
  [<Code>access_denied</Code>, "A visita ou a simulação não é de quem pediu, ou a sessão não serve", "Muitos do mesmo IP: possível tentativa de fraude"],
  [<Code>offer_unavailable</Code>, "O lote não existe mais ou foi encerrado", "Nada: o cliente chegou tarde"],
  [<Code>missing_signature</Code>, "Aviso sem assinatura", "Aviso falso: nada foi alterado. Ver o IP"],
  [<Code>invalid_signature</Code>, "Aviso com assinatura que não confere", "Aviso falso, ou a secret do aviso foi trocada"],
  [<Code>expired</Code>, "Aviso da Fandi depois de 5 minutos", "A resposta não foi gravada. Conferir a proposta na Fandi"],
  [<Code>invalid_payload</Code>, "Aviso com o conteúdo quebrado", "Falar com o parceiro"],
  [<Code>simulation_not_found</Code>, "O aviso chegou e a simulação ainda não estava salva", "Com success: chegou antes e foi aplicado depois, nada a fazer. Com pending: ver \"Aviso que ficou pendente\", na aba Webhooks"],
  [<Code>duplicate</Code>, "O mesmo aviso de novo", "Nada"],
  [<Code>no_change</Code>, "Aviso sem nenhuma mudança nos bancos", "Nada"],
  [<Code>unsupported_event</Code>, "Tipo de aviso que não usamos", "Nada"],
];

/** Uma simulação passo a passo (aba Falhas). */
const EVENTS_OF_SIMULATION_SQL = `select created_at at time zone 'America/Sao_Paulo' as horario,
       step, origin, event, status, reason, error_message
  from public.simulation_events
 where simulation_id = '<id da simulação>'
 order by created_at;`;

/** Falhas dos últimos 7 dias, por produto, tela, origem, etapa e motivo (aba Falhas). */
const EVENTS_FAILURES_SQL = `select p.name as produto, e.step, e.origin, e.event, e.status, e.reason, count(*) as quantidade,
       max(e.created_at) at time zone 'America/Sao_Paulo' as ultima
  from public.simulation_events e
  left join public.product_types p on p.id = e.product_id
 where e.status in ('failed', 'refused')
   and e.event <> 'webhook_received'
   and e.created_at >= now() - interval '7 days'
 group by p.name, e.step, e.origin, e.event, e.status, e.reason
 order by quantidade desc;`;

/** Avisos guardados e ainda não aplicados (aba Webhooks). */
const EVENTS_PENDING_SQL = `select created_at at time zone 'America/Sao_Paulo' as horario, origin, simulation_id,
       raw_payload->>'external_operation_id' as processo, ip_address
  from public.simulation_events
 where status = 'pending'
   and created_at < now() - interval '5 minutes'
 order by created_at desc;`;

/** Avisos recusados dos últimos 30 dias, por IP e motivo (aba Webhooks). */
const EVENTS_FALSE_WEBHOOKS_SQL = `select ip_address, country, city, origin, reason, count(*) as quantidade,
       max(created_at) at time zone 'America/Sao_Paulo' as ultimo
  from public.simulation_events
 where event = 'webhook_received'
   and status = 'refused'
   and created_at >= now() - interval '30 days'
 group by ip_address, country, city, origin, reason
 order by quantidade desc;`;

/** Conferência do bucket logos, só leitura (abas Imagens e Ambiente novo). */
const LOGOS_CHECK_SQL = `select b.public, b.file_size_limit, b.allowed_mime_types,
       (select count(*) from storage.objects o where o.bucket_id = b.id and o.name like '%.png') as imagens
  from storage.buckets b
 where b.id = 'logos';`;

/** Página da Ajuda do Sandbox: as abas e os blocos de perguntas de cada uma. */
function SandboxHelpPage() {
  const [tab, setTab] = useState<TabValue>("frontend");

  return (
    <div className="bg-neutral-50 dark:bg-neutral-900 min-h-screen pt-12 pb-24 px-6 md:px-12">
      <div className="max-w-6xl mx-auto space-y-6 font-sans">
        {/* CABEÇALHO */}
        <div className="flex justify-end">
          <ThemeToggle />
        </div>
        <div className="flex flex-col gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-6">
          <h1 className="text-3xl font-black tracking-tight text-neutral-900 dark:text-neutral-100 flex items-center gap-3">
            <LifeBuoy className="h-8 w-8 text-[#2246A7]" />
            Como o sistema funciona
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-4xl leading-relaxed">
            Guia técnico da Wallet SBX Serviços Financeiros: telas, login, páginas abertas sem login, Edge Functions,
            gravação no banco, segredos, orquestrador e parceiros.
          </p>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-4xl leading-relaxed">
            As regras oficiais do repositório (padrões de código, segurança, migrations, telas) estão no{" "}
            <Code>AGENTS.md</Code>, na raiz.
          </p>
        </div>

        {/* MENU DAS ABAS */}
        <Tabs value={tab} onValueChange={(value) => setTab(value as TabValue)} className="flex flex-col w-full">
          <HelpTabsCarousel onSelect={setTab} />

          <div className="mt-4">
            {/* ================================================================ */}
            {/* COMO A SUPERBID CHAMA A WALLET                                   */}
            {/* ================================================================ */}
            <HelpTab value="superbid">
              <HelpCard
                title="Como chamar"
                description="Contrato para o time da Superbid: o caminho, os endereços e os campos."
                items={[
                  {
                    q: "Visão geral",
                    a: <>Uma chamada só serve para o botão da oferta e para os banners, com ou sem login na Superbid:</>,
                    bullets: [
                      <>1. A pessoa clica no botão ou no banner no site da Superbid.</>,
                      <>2. O site envia um formulário oculto (<Code>POST</Code>) para o endereço <Code>/gate</Code> da Wallet, com o destino e, se a pessoa estiver logada, o token de acesso dela.</>,
                      <>3. A Wallet confere o token na Superbid e cria a sessão da pessoa.</>,
                      <>4. Abre o destino pedido: a simulação da oferta, o formulário do produto ou uma página.</>,
                    ],
                  },
                  {
                    q: "Endereço por ambiente",
                    a: <>É sempre o domínio do front do ambiente com <Code>/gate</Code> no fim. Nunca chame o endereço do Supabase.</>,
                    extra: (
                      <HelpTable
                        head={["Ambiente da Wallet", "Endereço", "Ambiente da Superbid (environment)"]}
                        rows={[
                          ["Produção", <Code>{GATE_URL}</Code>, <Code>production</Code>],
                          ["Homologação", <Code>https://wallet-sbx-servicos-financeiros.lovable.app/gate</Code>, <><Code>staging</Code> ou <Code>production</Code>, o mesmo onde a pessoa fez login</>],
                          ["Dev", <Code>{"https://<domínio do front de dev>/gate"}</Code>, <><Code>staging</Code> ou <Code>production</Code>, o mesmo onde a pessoa fez login</>],
                          ["Este que está aberto", <Code>{`${window.location.origin}/gate`}</Code>, "Conforme a linha do ambiente"],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "Como fazer a chamada",
                    a: <>Formulário comum do navegador, não <Code>fetch</Code>:</>,
                    bullets: [
                      <>Método <Code>POST</Code>, com os campos em <Code>{"<input type=\"hidden\">"}</Code> (<Code>application/x-www-form-urlencoded</Code>, o padrão do formulário).</>,
                      <>Nova aba: <Code>target="_blank"</Code> no formulário (recomendado, a página da Superbid continua aberta). Mesma aba: sem o <Code>target</Code>.</>,
                      <>Envie no clique da pessoa: fora do clique, o navegador bloqueia a aba nova.</>,
                      <>Não abra nenhuma página da Wallet dentro de um iframe: é bloqueado.</>,
                    ],
                    extra: (
                      <CodeBlock
                        title="Código do clique (botão da oferta)"
                        code={superbidGateClickCode(OFFER_FIELDS, {
                          auth_token: "<access_token da sessão da Superbid>",
                          offer_id: "<offerId da página>",
                          return_uri: "location.href",
                        })}
                      />
                    ),
                  },
                  {
                    q: "Campos",
                    a: <>Mande um destino por chamada: <Code>offer_id</Code>, <Code>product_id</Code> ou <Code>target_url</Code>. Se for <Code>target_url</Code> junto com os outros, vale o <Code>target_url</Code>.</>,
                    bullets: [
                      <>Valores de <Code>product_id</Code> sem oferta: 6 (Home Equity), 7 (Car Equity) e 9 (Seguro Auto). Financiamento e cartão dependem de um lote: use <Code>offer_id</Code>.</>,
                      <>Valores de <Code>flow</Code>, dentro do <Code>target_url</Code>: Veículos, Carros, Caminhões, Cartão e Imóveis. Qualquer outro valor abre a lista de Carros.</>,
                      <>Em Minhas simulações, os valores de <Code>flow</Code> são: {SIMULATION_CALLS.slice(1).map((call) => call.label).join(", ")}. Sem <Code>flow</Code>, ou com outro valor, abre no primeiro produto em que a pessoa tem simulação.</>,
                    ],
                    extra: (
                      <HelpTable
                        head={["Campo", "Obrigatório", "O que é", "Exemplo"]}
                        rows={GATE_FIELD_ROWS.map(([name, required, example]) => [<Code>{name}</Code>, required, CALL_FIELD_HELP[name], <Code>{example}</Code>])}
                      />
                    ),
                  },
                ]}
              />

              <HelpCard
                title="Exemplos prontos para copiar"
                description="Um para cada destino, com o endereço de produção. Para testar em outro ambiente, troque o endereço e o environment."
                items={GATE_DESTINATIONS.map((destination) => ({
                  q: destination.q,
                  a: destination.a,
                  bullets: [
                    <><b>Com login na Superbid:</b> {destination.withLogin}</>,
                    <><b>Sem login na Superbid</b> (sem o <Code>auth_token</Code>): {destination.withoutLogin}</>,
                  ],
                  extra: <CodeBlock title="Formulário completo" code={formCallCode(GATE_URL, destination.fields, true)} />,
                }))}
              />

              <HelpCard
                title="Segurança, situações e testes"
                description="O que a Wallet aceita, o que a pessoa vê em cada caso e como testar."
                items={[
                  {
                    q: "Regras de segurança",
                    a: <>Valem para toda chamada:</>,
                    bullets: [
                      <>Só é aceita a chamada que parte de uma página de <Code>superbid.net</Code> (ou subdomínio), em <Code>https</Code>. De outro site, é recusada sem ler o token.</>,
                      <>O token vai só no corpo do formulário, nunca na URL.</>,
                      <>A Wallet usa o token uma vez, para conferir a pessoa na Superbid, e o apaga do pedido. Ele não é gravado.</>,
                      <><Code>target_url</Code> só aceita caminho interno da Wallet (começa com <Code>/</Code>). Endereço de outro site é ignorado.</>,
                      <><Code>return_uri</Code> só vale em <Code>superbid.net</Code> ou no domínio da Wallet. Outro endereço é ignorado, e a volta é para a home.</>,
                    ],
                  },
                  {
                    q: "O que acontece em cada situação",
                    a: <>A tela de erro mostra a mensagem, conta 5 segundos e volta para o <Code>return_uri</Code>. O botão "Retornar agora" volta na hora.</>,
                    extra: (
                      <HelpTable
                        head={["Situação", "O que a pessoa vê", "Para onde vai"]}
                        rows={[
                          ["Token válido", "Tela de carregamento e o destino, já logada", "O destino pedido"],
                          ["Sem token, com página (target_url)", "A página, sem login", "O destino pedido"],
                          ["Sem token, em Minhas simulações", "O login da Wallet", "Depois de entrar, as simulações, no mesmo produto"],
                          ["Sem token, com oferta ou produto", "O login da Wallet", "Depois de entrar, a simulação ou o formulário"],
                          ["Token vencido ou inválido", "O login da Wallet, sem aviso de sessão expirada", "Depois de entrar, o destino pedido"],
                          ["Oferta vendida, encerrada ou não encontrada", "Tela de erro", <>Volta para o <Code>return_uri</Code></>],
                          ["Produto sem rota ativa ou instabilidade", "Tela de erro", <>Volta para o <Code>return_uri</Code></>],
                          ["Chamada de outro site", "Tela de erro", "Volta para a home da Wallet"],
                          ["Página /gate recarregada (F5)", "Tela de erro: os campos valem uma vez só", "Volta para a home da Wallet"],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "Como testar",
                    a: <>Pelo <b>Sandbox</b> (backoffice, menu Configuração › Sandbox), que faz as mesmas chamadas:</>,
                    bullets: [
                      <>1. Entre com o seu usuário da Superbid e escolha o ambiente (Staging ou Produção).</>,
                      <>2. Clique no botão do caso. Nas ofertas, "Ponte /gate (Nova Aba)" é a chamada igual à da Superbid. Nos banners, "Abrir logado" e "Ponte /gate sem token".</>,
                      <>3. "Ver código", embaixo do botão, mostra a chamada gerada e a tabela dos campos. A aba "Como a Superbid deve chamar" traz o código para o site.</>,
                      <>4. A aba "Como testar" do mesmo painel traz os testes de erro (oferta inválida e login inválido) e o código para testar direto na página da oferta da Superbid.</>,
                      <>5. Confira o resultado: a página certa abriu e a visita aparece no backoffice com as UTMs da chamada.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Por dentro"
                description="Para quem mantém a Wallet: como a ponte e a função funcionam no código."
                items={[
                  {
                    q: "Como funciona a ponte /gate (botão e banners da Superbid)?",
                    a: <>A Superbid posta o formulário em <Code>/gate</Code> do app (<Code>src/routes/gate.ts</Code>), nunca no endereço do Supabase:</>,
                    bullets: [
                      <>A <Code>/gate</Code> só aceita origem <Code>superbid.net</Code> ou o próprio app, guarda os campos na aba (uso único; o token nunca vai na URL) e o navegador chama a <Code>financial-gateway-gate</Code> com o IP real.</>,
                      <>Sem <Code>environment</Code>, vale o ambiente do app (<Code>getDefaultSbxEnvironment</Code>). Sem nenhuma UTM, <Code>utm_source</Code> = domínio de quem chamou (ex.: <Code>www.superbid.net</Code>) e <Code>utm_medium</Code> = <Code>gate</Code>.</>,
                      <>Destino: com <Code>offer_id</Code>, a simulação da oferta; com <Code>target_url</Code> (banners), a página; com <Code>product_id</Code>, o formulário do produto. Abre sempre só o caminho, no domínio do app.</>,
                      <>Home numa seção: <Code>target_url=/produtos?secao=cartao</Code> (ou no link, <Code>/produtos?secao=cartao</Code>) abre a home rolada até a seção. Valores: os ids do menu da home (<Code>seguranca</Code>, <Code>cartao</Code>, <Code>veiculos</Code>, <Code>imoveis</Code>, <Code>emprestimos</Code>, <Code>seguros</Code>). Os banners de Veículos e Cartão mostram essa opção no "ver código", em vez da lista de ofertas.</>,
                      <>Sem token (pessoa sem login na Superbid), a mesma chamada funciona: com <Code>target_url</Code>, a <Code>/gate</Code> abre a página sem login, com as UTMs (se a página exigir login, ela mesma pede); com oferta ou produto, vai para o login da Wallet e, depois de entrar, direto para a simulação ou o formulário.</>,
                      <>Token da Superbid vencido ou inválido: vai para o login da Wallet (sem aviso de sessão expirada) com o destino assinado, e a jornada segue direto depois de entrar. Os outros erros vão para <Code>/financialGatewayGate</Code>, que volta para o <Code>return_uri</Code>.</>,
                    ],
                  },
                  {
                    q: "Como a financial-gateway-gate recebe o token da Superbid?",
                    a: <>Por dois caminhos:</>,
                    bullets: [
                      <>Header <Code>x-access-token</Code> (chamada com <Code>fetch</Code>).</>,
                      <>Campo <Code>auth_token</Code> de um formulário (<Code>{"<form method=\"POST\">"}</Code>), como faz a Superbid.</>,
                      <>Logo depois de ler, o <Code>auth_token</Code> é apagado do payload, para não seguir para o orquestrador.</>,
                      <>O destino abre sempre no domínio do app: vem da origem da chamada quando é o próprio app (ponte <Code>/gate</Code> ou Sandbox), de <Code>FRONTEND_URL</Code>, da URL do orquestrador ou do <Code>target_url</Code>. Nunca do <Code>return_uri</Code>, que é a página do parceiro e serve só para voltar em erro.</>,
                      <>Sem <Code>environment</Code>, vale <Code>production</Code> (a ponte <Code>/gate</Code> já manda o ambiente do app).</>,
                      <>Token da Superbid vencido ou inválido: responde 401 <Code>SESSION_EXPIRED</Code> com <Code>fallback_url</Code> = login com o destino assinado. Sem token: responde 401 <Code>UNAUTHORIZED</Code> com o mesmo <Code>fallback_url</Code> e sem alerta de sistema. Depois do login a jornada segue: página → a própria página; oferta e/ou produto → o <Code>sbx-auth</Code> refaz o <Code>CONSULT</Code> e abre a simulação ou o formulário. As UTMs vão junto e o login grava a visita com elas. Sem aviso de sessão expirada. Os outros erros vão para <Code>/financialGatewayGate</Code>.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            {/* ================================================================ */}
            {/* INTEGRAÇÕES EXTERNAS                                             */}
            {/* ================================================================ */}
            <HelpTab value="integrations">
              <HelpCard
                title="ViaCEP"
                description="Estado e cidade pelo CEP, e CEP pelo endereço, no Home Equity. Gratuito, sem chave."
                items={[
                  {
                    q: "Para que serve e onde é usado?",
                    a: <>Preenche o endereço do imóvel no Home Equity. A tela chama <Code>src/services/viacep.ts</Code>, que pede à Edge Function <Code>address-query</Code>:</>,
                    bullets: [
                      <><b>1ª etapa, "Seu imóvel"</b> (<Code>home-equity/steps/Step1Property.tsx</Code>): <Code>fetchLocationByCep</Code> preenche estado e cidade pelo CEP. A linha "Crédito de até…" tem o espaço reservado: a caixa não muda de altura quando ela aparece.</>,
                      <><b>Painel "Não sei o CEP"</b> (<Code>home-equity/CepSearchSheet.tsx</Code>): <Code>searchCepByAddress</Code> acha o CEP por estado, cidade e rua.</>,
                    ],
                  },
                  {
                    q: "Como consulta?",
                    a: <>O navegador chama a <Code>address-query</Code>, com a sessão do cliente, e ela faz o <Code>GET</Code> no ViaCEP. Só o CEP, ou o estado, a cidade e a rua, vão na chamada; o número do imóvel não vai. A chamada da <Code>address-query</Code> é <Code>POST</Code>, para o CEP e a rua não ficarem no endereço. Do servidor para o ViaCEP:</>,
                    extra: (
                      <>
                        <CodeBlock title="Pelo CEP" code={`curl "https://viacep.com.br/ws/01001000/json/"

{ "cep": "01001-000", "logradouro": "Praça da Sé", "complemento": "lado ímpar",
  "bairro": "Sé", "localidade": "São Paulo", "uf": "SP", ... }

# CEP que não existe (também responde 200)
{ "erro": "true" }`} />
                        <CodeBlock title="Pelo endereço (estado, cidade e rua)" code={`curl "https://viacep.com.br/ws/SP/S%C3%A3o%20Paulo/Avenida%20Paulista/json/"

[ { "cep": "01311-925", "logradouro": "Avenida Paulista", "complemento": "1415",
    "bairro": "Bela Vista", "localidade": "São Paulo", "uf": "SP", ... }, ... ]`} />
                      </>
                    ),
                  },
                  {
                    q: "Secret, limites e falhas",
                    a: <>Não tem secret. O que o app faz em cada caso:</>,
                    bullets: [
                      <>Espera no máximo 5 s. Fora do ar, demora ou CEP não encontrado: estado e cidade abrem para o cliente escolher.</>,
                      <>Fora do ar, demora ou resposta quebrada viram uma linha na aba Falhas (<Code>address_lookup</Code>), sem o CEP nem a rua. CEP que não existe é resposta normal e não entra.</>,
                      <>A busca por endereço devolve no máximo 50 CEPs. Precisa de cidade e rua com 3 letras ou mais.</>,
                      <>A resposta de cada CEP fica na memória da página e, por um dia, na da função: o mesmo CEP não é consultado de novo.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="IBGE"
                description="Lista de cidades por estado, no Home Equity. Gratuito, sem chave."
                items={[
                  {
                    q: "Para que serve e onde é usado?",
                    a: <>Sugere as cidades do estado escolhido. A tela chama a <Code>fetchCitiesByUf</Code>, em <Code>src/services/ibge.ts</Code>, que pede à Edge Function <Code>address-query</Code>:</>,
                    bullets: [
                      <><b>Campo de cidade do Home Equity</b> (<Code>home-equity/CityInput.tsx</Code>), usado quando o cliente precisa escolher a cidade.</>,
                      <>O Screening usa cidades do IBGE gravadas no banco (<Code>screening_municipalities</Code>): não consulta o serviço.</>,
                    ],
                  },
                  {
                    q: "Como consulta?",
                    a: <>O navegador chama a <Code>address-query</Code>, com a sessão do cliente, e ela faz o <Code>GET</Code> no IBGE. Só a sigla do estado vai na chamada:</>,
                    extra: (
                      <CodeBlock title="Exemplo" code={`curl "https://servicodados.ibge.gov.br/api/v1/localidades/estados/SP/municipios?orderBy=nome"

[ { "id": 3500105, "nome": "Adamantina", ... },
  { "id": 3500204, "nome": "Adolfo", ... }, ... ]`} />
                    ),
                  },
                  {
                    q: "Secret, limites e falhas",
                    a: <>Não tem secret. O que o app faz em cada caso:</>,
                    bullets: [
                      <>Espera no máximo 6 s. Fora do ar ou demora: o campo abre para o cliente digitar a cidade, e a falha vira uma linha na aba Falhas (<Code>cities_lookup</Code>).</>,
                      <>A lista fica na memória da página e, por um dia, na da função: uma chamada por estado.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="CBO (Ministério do Trabalho)"
                description="Lista de profissões sugeridas no Car Equity. Gratuita, sem chave. Não é API: a atualização é por arquivo."
                items={[
                  {
                    q: "Para que serve e onde é usado?",
                    a: <>Sugere as profissões e mantém a lista atualizada:</>,
                    bullets: [
                      <><b>Campo Profissão do Car Equity:</b> sugere enquanto o cliente digita. A lista vem do nosso banco (<Code>profession_types</Code>), pela <Code>profession-query</Code>. O site do Ministério não é consultado.</>,
                      <><b>Tela Profissões do backoffice:</b> botão "Importar CBO".</>,
                    ],
                  },
                  {
                    q: "Como atualiza?",
                    a: <>Um administrador baixa <Code>cbo2002-ocupacao.csv</Code> e <Code>cbo2002-sinonimo.csv</Code> na página de downloads da CBO e importa na tela.</>,
                    bullets: [
                      <>Nenhum dado de cliente vai para o Ministério.</>,
                      <>O passo a passo está em "Como funciona a tela Profissões?".</>,
                    ],
                  },
                  {
                    q: "Secret, limites e falhas",
                    a: <>Não tem secret nem limite de consultas.</>,
                    bullets: [
                      <>Site do Ministério fora do ar: nada muda para o cliente, só não dá para baixar o arquivo.</>,
                      <>Lista não carregou: o cliente digita a profissão normalmente.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="IP Geolocation (ipgeolocation.io)"
                description="País, estado e cidade a partir do IP. Tem chave e limite diário."
                items={[
                  {
                    q: "Para que serve e onde é usado?",
                    a: <>Mostra de onde vieram as visitas, as simulações e os acessos ao backoffice (relatório Geolocalização, Auditoria e detalhes). Quem consulta é a <Code>resolveGeoFallback</Code>, em <Code>_shared/infrastructure.ts</Code>:</>,
                    bullets: [
                      <><b>Visitas com login:</b> <Code>orchestrator</Code>.</>,
                      <><b>Visitas sem login:</b> <Code>public-gateway</Code>.</>,
                      <><b>Simulações e aceites:</b> <Code>financial-gateway/simulation-handler.ts</Code>.</>,
                      <><b>Avisos dos parceiros:</b> <Code>financial-gateway-webhook</Code> (<Code>fandi-service.ts</Code> e <Code>flowcredi-service.ts</Code>).</>,
                      <><b>Acessos ao backoffice:</b> cron <Code>resolver-geo-login-history</Code>, pela <Code>log-access</Code> (aba Crons).</>,
                      <><b>E-mails de alerta:</b> <Code>_shared/alert-details.ts</Code>.</>,
                    ],
                  },
                  {
                    q: "Como consulta?",
                    a: <><Code>GET</Code>, sempre do <b>servidor</b> (Edge Function). Vai só o IP. Antes de consultar, a <Code>resolveGeoFallback</Code> procura o IP, nesta ordem:</>,
                    bullets: [
                      <><b>1. Memória da própria Edge Function:</b> 1 hora, até 500 IPs.</>,
                      <><b>2. Cache de IPs no banco</b> (<Code>ip_geo_cache</Code>, pela <Code>get_ip_geo_cache</Code>): vale para o site e o backoffice juntos, pelas horas do parâmetro <Code>ip_geo_cache.validity_hours</Code> da <Code>app_settings</Code> (padrão 24, de 1 a 72). Usa a mesma conexão da Edge Function com o banco, a que grava a visita ou a simulação logo depois, sem abrir outra; cada leitura escreve "Cache de IPs respondeu em N ms." no log. Sempre espera a resposta do banco, sem limite de tempo; só se o banco der erro segue para o serviço.</>,
                      <><b>3. ipgeolocation.io:</b> só se não achou antes. A resposta boa (país de duas letras) vai para o cache, pela <Code>save_ip_geo_cache</Code>, em segundo plano.</>,
                      <>Cada consulta real ao serviço escreve no log da Edge Function a linha "[sbX Infrastructure] Consulta ao ipgeolocation.io.", sem o IP: é por ela que se conta o gasto do dia.</>,
                      <>O serviço refaz a base de localização uma vez por dia: consultar o mesmo IP de novo no mesmo dia dá a mesma resposta.</>,
                    ],
                    extra: (
                      <CodeBlock title="Exemplo (a chave fica na variável de ambiente do seu terminal)" code={`curl "https://api.ipgeolocation.io/v3/ipgeo?apiKey=$IP_GEOLOCATION_API_KEY&ip=8.8.8.8&fields=location.country_code2,location.state_prov,location.city"

{ "location": { "country_code2": "US", "state_prov": "...", "city": "..." } }`} />
                    ),
                  },
                  {
                    q: "Secret, dono e limites",
                    a: <>Secret <Code>IP_GEOLOCATION_API_KEY</Code>, em Supabase › Edge Functions › Secrets de cada ambiente.</>,
                    bullets: [
                      <><b>Dono da conta:</b> usuário de César Costa no ipgeolocation.io.</>,
                      <><b>Plano:</b> gratuito, 1.000 consultas por dia, zeradas às 00:00 UTC (21:00 de Brasília). O cache de IPs gasta no máximo uma por IP na validade.</>,
                      <>O serviço só aceita a chave na URL. Por isso a URL nunca vai para log.</>,
                    ],
                  },
                  {
                    q: "O que acontece se falhar?",
                    a: <>Nada trava para o cliente: a gravação segue com "N/A" no lugar do país, do estado e da cidade.</>,
                    bullets: [
                      <>Espera no máximo 2 s. Depois de uma falha (sem resposta, chave recusada ou limite do dia), as consultas param por 60 s.</>,
                      <>A resposta de cada IP fica 1 hora na memória da função e, no banco, pela validade do cache de IPs, para gastar menos consultas.</>,
                      <>Cache de IPs fora do ar (erro do banco): segue direto para o serviço, como antes do cache. Lento não: a leitura sempre espera o banco.</>,
                      <>Visita gravada com "N/A" fica assim. Acesso ao backoffice com "N/A" é tentado de novo pelo cron a cada 5 minutos.</>,
                      <>Muitos "Não identificado" no relatório Geolocalização: confira a chave e o consumo do dia no painel do ipgeolocation.io.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="FIPE"
                description="Valor de tabela do veículo, no Screening. Gratuito, sem chave."
                items={[
                  {
                    q: "Para que serve e onde é usado?",
                    a: <>Acha o Código Fipe e o valor de carros e caminhões. A consulta fica em <Code>_shared/fipe.ts</Code> (<Code>resolveFipe</Code> pelo lote e <Code>lookupFipeByCode</Code> pelo código):</>,
                    bullets: [
                      <><b>Motor do Screening</b> (<Code>_shared/screening-run.ts</Code>): no fim da busca, consulta os lotes sem FIPE e aplica o corte "Valor mínimo em % da FIPE".</>,
                      <><b>Botão "Consultar FIPE" e janela da FIPE</b> (<Code>FipeDialog.tsx</Code>), pela Edge Function <Code>fipe-lookup</Code>.</>,
                      <><b>Janela de habilitar financiamento</b> (<Code>FinancingDialog.tsx</Code>), pela mesma função: o Código Fipe vai para o Webdesk.</>,
                    ],
                  },
                  {
                    q: "Como consulta?",
                    a: <>Sempre do <b>servidor</b>. Primeiro <Code>fipe.parallelum.com.br</Code>; se ela falhar, o site oficial <Code>veiculos.fipe.org.br</Code>.</>,
                    bullets: [
                      <>Pelo título: marca → modelo → ano → valor (<Code>{"/{cars|trucks}/brands/{marca}/models/{modelo}/years/{ano}"}</Code>).</>,
                      <>Pelo código: anos do código → valor.</>,
                    ],
                    extra: (
                      <>
                        <CodeBlock title="Fonte principal (GET), pelo Código Fipe" code={`curl "https://fipe.parallelum.com.br/api/v2/cars/005530-1/years"
[ { "code": "2023-3", "name": "2023 Diesel" } ]

curl "https://fipe.parallelum.com.br/api/v2/cars/005530-1/years/2023-3"
{ "price": "R$ 247.301,00", "brand": "VW - VolksWagen", "model": "Delivery Express+ Turbo Diesel",
  "modelYear": 2023, "codeFipe": "005530-1", ... }`} />
                        <CodeBlock title="Reserva (POST de formulário no site oficial)" code={`curl -X POST "https://veiculos.fipe.org.br/api/veiculos/ConsultarTabelaDeReferencia" \\
  -H "X-Requested-With: XMLHttpRequest" -d ""

[ { "Codigo": 340, "Mes": "<mês da tabela>" }, ... ]`} />
                      </>
                    ),
                  },
                  {
                    q: "Secret, limites e falhas",
                    a: <>Não tem secret. O que o app faz em cada caso:</>,
                    bullets: [
                      <>A fonte principal aceita 500 consultas por dia por IP, sem token. Marcas, modelos e anos ficam 24 horas na memória da função, para gastar menos.</>,
                      <>Espera no máximo 8 s por chamada.</>,
                      <>As duas fora do ar: nada é gravado, o lote continua pendente e sai na próxima busca ou no botão "Consultar FIPE".</>,
                      <>O site oficial não tem API documentada e pode mudar sem aviso: por isso é só reserva.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Google Workspace (e-mails)"
                description="Todo e-mail do sistema sai por uma conta do Google, por SMTP."
                items={[
                  {
                    q: "Para que serve e onde é usado?",
                    a: <>Só a <Code>notification-gateway</Code> envia e-mail. Os outros gravam na fila <Code>notification_outbox</Code>, e o cron a esvazia a cada minuto. Quem grava na fila:</>,
                    bullets: [
                      <><b>E-mails de simulação e proposta</b>, para o cliente e internos (cartão, Fandi e FlowCredi): <Code>financial-gateway</Code>, por <Code>persist-data.ts</Code>.</>,
                      <><b>Alertas do sistema:</b> <Code>_shared/alert.ts</Code>, chamado pelas funções e, para erros de tela, pela <Code>notification-system-message</Code>.</>,
                      <><b>E-mails de acesso ao backoffice:</b> <Code>_shared/backoffice-access-email.ts</Code>, pela <Code>manage-backoffice-users</Code>.</>,
                      <><b>Resumo diário do Screening:</b> <Code>_shared/screening-email.ts</Code>, no fim da busca agendada.</>,
                    ],
                  },
                  {
                    q: "Como envia?",
                    a: <>SMTP do Gmail, do <b>servidor</b>, com a biblioteca <Code>nodemailer</Code>. O remetente aparece como "Wallet SBX Serviços Financeiros".</>,
                    extra: (
                      <CodeBlock title="Trecho da notification-gateway" code={`const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: Deno.env.get("GOOGLE_WORKSPACE_SMTP_USER"),
    pass: Deno.env.get("GOOGLE_WORKSPACE_APP_PASSWORD"),
  },
});
await transporter.sendMail({ from, to, subject, html, attachments });`} />
                    ),
                  },
                  {
                    q: "Secrets e dono da conta",
                    a: <>As duas ficam em Supabase › Edge Functions › Secrets de cada ambiente.</>,
                    bullets: [
                      <><Code>GOOGLE_WORKSPACE_SMTP_USER</Code>: a conta que envia, <Code>wallet.produtos@sbx.com.br</Code>.</>,
                      <><Code>GOOGLE_WORKSPACE_APP_PASSWORD</Code>: senha de app dessa conta (não é a senha normal).</>,
                      <><b>Dono da conta:</b> área de Segurança da Informação. Qualquer alteração (senha de app nova, por exemplo) é pedida por chamado.</>,
                    ],
                  },
                  {
                    q: "Limites e falhas",
                    a: <>O e-mail nunca trava a tela do cliente: ele entra na fila e sai depois.</>,
                    bullets: [
                      <>Cada minuto envia até 30 e-mails, 5 por vez. O limite diário é o da conta do Google.</>,
                      <>Erro no envio: volta para a fila e tenta de novo, 3 vezes por padrão. Depois disso fica como <Code>dead_letter</Code> e sai um alerta, com o destinatário mascarado. Vale para a falha no envio e para quando a fila não consegue chamar o envio.</>,
                      <>O alerta também é e-mail: se a conta do Google ou a conexão com o banco parar, ele não chega. Confira a fila: <Code>select status, count(*) from notification_outbox group by status;</Code></>,
                      <>O motivo de cada erro fica em <Code>notification_outbox.error_message</Code>. Erro de login do Gmail: senha de app trocada ou revogada; abra um chamado para a Segurança da Informação.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Webdesk da Superbid"
                description="Login e gravação do financiamento no produto, pelo Screening, em nome da pessoa."
                items={[
                  {
                    q: "Para que serve e onde é usado?",
                    a: <>Liga e desliga o financiamento do lote na Superbid. A chamada fica em <Code>_shared/superbid-webdesk.ts</Code>, usada só pela Edge Function <Code>screening-financing</Code>:</>,
                    bullets: [
                      <><b>Janela de financiamento</b> (<Code>FinancingDialog.tsx</Code>): Habilitar, Corrigir, Voltar e Retirar.</>,
                      <><b>"Habilitar todos"</b> (<Code>FinancingBatchDialog.tsx</Code>): os aprovados da busca, um por um.</>,
                      <><b>Login</b> (<Code>superbid-login.ts</Code>), com a volta em <Code>/backoffice/screening/superbid-callback</Code>.</>,
                    ],
                  },
                  {
                    q: "Quais são os endereços?",
                    a: <>Dependem do ambiente da Superbid escolhido:</>,
                    extra: (
                      <HelpTable
                        head={["", "Staging", "Produção"]}
                        rows={[
                          ["Login (Keycloak, realm sbws)", <Code>sso.stage.superbid.net</Code>, <Code>sso.superbid.net</Code>],
                          ["Webdesk", <Code>cortex-bff.stage.superbid.net</Code>, <Code>cortex-bff.superbid.net</Code>],
                          ["Consulta da oferta", <Code>offer-query.stage.superbid.net</Code>, <Code>offer-query.superbid.net</Code>],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "Como consulta e grava?",
                    a: <>O login abre no <b>navegador</b>; a troca do código pelo token e as chamadas ao Webdesk saem do <b>servidor</b>.</>,
                    bullets: [
                      <><b>Habilitar:</b> põe a palavra da rota na descrição, "Aceita financiamento" = Sim e o Código Fipe.</>,
                      <><b>Voltar ou Retirar:</b> tira a palavra e grava "Aceita financiamento" = Não.</>,
                    ],
                    extra: (
                      <CodeBlock title="Ler e gravar o produto" code={`GET https://cortex-bff.stage.superbid.net/webdesk/product/<productId>
Authorization: Bearer <token da pessoa>
agent: webdesk-inventory

{ "productId": ..., "detailedDesc": "...",
  "ccf": { "financiamento": { "aceitafinanciamento": "Não", "codigofipe": "..." } }, ... }

PUT https://cortex-bff.stage.superbid.net/webdesk/product/<productId>
(mesmos headers; o corpo leva os dados do produto, com a descrição e o ccf.financiamento novos)`} />
                    ),
                  },
                  {
                    q: "Secret, login e ambiente novo",
                    a: <>Não tem secret nossa: cada pessoa entra com o próprio usuário da Superbid, pelo cliente público <Code>platform-client</Code> (PKCE).</>,
                    bullets: [
                      <>O token fica só na aba do navegador e nunca é gravado no banco.</>,
                      <>Endereço de volta do login: <Code>{"https://<domínio do ambiente>/backoffice/screening/superbid-callback"}</Code>. O domínio precisa estar em <Code>_shared/allowed-domains.ts</Code>; fora da lista, o login é recusado (<Code>invalid_payload</Code>).</>,
                      <>Em homologação esse endereço foi aceito sem cadastro. Se num ambiente novo o login acusar endereço de volta inválido (<Code>redirect_uri</Code>), peça à equipe da Superbid que cuida do Keycloak para liberá-lo no <Code>platform-client</Code>.</>,
                    ],
                  },
                  {
                    q: "Limites e falhas",
                    a: <>Espera no máximo 10 s por chamada. O erro da Superbid aparece dentro da janela, como veio.</>,
                    bullets: [
                      <>401: a sessão da Superbid venceu, e a janela pede o login de novo.</>,
                      <>403: a pessoa não tem acesso ao Webdesk. Quem libera é a Superbid.</>,
                      <>Sem resposta: o lote continua onde estava. É só tentar de novo.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            {/* ================================================================ */}
            {/* CRONS                                                            */}
            {/* ================================================================ */}
            <HelpTab value="crons">
              <HelpCard
                title="Como os crons funcionam"
                description="Rotinas que o banco roda sozinho, no horário marcado (extensão pg_cron)."
                items={[
                  {
                    q: "O que são e quantos são?",
                    a: <>São 7, iguais em todos os ambientes. Três chamam uma Edge Function e quatro só limpam o banco.</>,
                    extra: (
                      <HelpTable
                        head={["Job", "Cron (UTC)", "Em Brasília", "O que faz"]}
                        rows={CRON_JOB_ROWS}
                      />
                    ),
                  },
                  {
                    q: "Como um cron chama uma Edge Function?",
                    a: <>O comando roda no banco e faz um <Code>POST</Code> pela extensão <Code>pg_net</Code>. Depende de dois valores do Vault:</>,
                    bullets: [
                      <><Code>project_self_url</Code>: o endereço do próprio projeto. Errado, o cron chama outro ambiente.</>,
                      <><Code>cron_signing_secret</Code>: a chave que assina a chamada. Tem de ser igual ao Secret <Code>CRON_SIGNING_SECRET</Code> das Edge Functions.</>,
                      <>Vão só o horário e a assinatura, válidos por 15 s. O segredo nunca aparece no comando nem na chamada.</>,
                      <>Como criar os dois: aba Ambiente novo, item 3.</>,
                    ],
                  },
                  {
                    q: "Como conferir se rodou?",
                    a: <>No SQL Editor do ambiente, em dois passos. O primeiro diz se o comando rodou; o segundo, o que a função respondeu.</>,
                    bullets: [
                      <><Code>succeeded</Code> no primeiro passo, nos três jobs que chamam função, quer dizer só que a chamada saiu. O resultado está no segundo.</>,
                      <>As respostas ficam guardadas por 6 horas; o histórico de execução, 7 dias.</>,
                    ],
                    extra: (
                      <>
                        <CodeBlock title="1. Histórico de execução" code={CRON_HISTORY_SQL} />
                        <CodeBlock title="2. Resposta das Edge Functions" code={CRON_RESPONSE_SQL} />
                      </>
                    ),
                  },
                  {
                    q: "O que significa cada resposta?",
                    a: <>Coluna <Code>status_code</Code> de <Code>net._http_response</Code>:</>,
                    bullets: [
                      <><b>200 ou 202:</b> a função aceitou e trabalhou (ou não havia nada a fazer).</>,
                      <><b>401:</b> assinatura recusada. O segredo está diferente nos dois cofres, ou falta em um deles.</>,
                      <><b>404:</b> função não publicada, ou <Code>project_self_url</Code> errado.</>,
                      <><b>409 ou 422:</b> só no <Code>screening-daily</Code> (explicado na rotina dele).</>,
                      <><b>500:</b> erro dentro da função. Veja os logs dela em Supabase › Edge Functions › Logs.</>,
                      <><b>Vazio, com <Code>timed_out</Code> = true:</b> a função passou do tempo de espera do cron (5 s; 10 s no <Code>screening-daily</Code>). De vez em quando é normal; se repetir, veja os logs da função.</>,
                    ],
                  },
                  {
                    q: "O que fazer se um cron falhar?",
                    a: <>Nesta ordem:</>,
                    bullets: [
                      <>1. Confira se ele existe e está ativo: <Code>select jobname, schedule, active from cron.job order by jobname;</Code></>,
                      <>2. Veja o erro no histórico e na resposta (pergunta acima).</>,
                      <>3. Com 401, grave o mesmo valor no Vault e no Secret (aba Ambiente novo, item 3).</>,
                      <>4. Corrigido, rode na hora com o comando abaixo, sem esperar o horário. No <Code>screening-daily</Code>, isso dispara a busca completa e o e-mail de resumo.</>,
                    ],
                    extra: <CodeBlock title="Rodar um job agora" code={CRON_RUN_NOW_SQL} />,
                  },
                  {
                    q: "Como criar ou mudar um cron?",
                    a: <>Não há tela para isso no backoffice: é no SQL Editor de cada ambiente.</>,
                    bullets: [
                      <>Criar: <Code>cron.schedule(nome, horário, comando)</Code>. Com um nome que já existe, substitui o job.</>,
                      <>Mudar só o horário: <Code>{"select cron.alter_job(job_id := <id>, schedule := '0 23 * * *');"}</Code> O horário é em UTC: some 3 horas ao de Brasília.</>,
                      <>Os comandos dos 8 jobs estão em <Code>supabase/crons.sql</Code>. Nunca escreva o endereço nem o segredo no comando.</>,
                      <>Mudou um job? Mude também no <Code>supabase/crons.sql</Code>, no cabeçalho da função que ele chama, nesta aba e nos outros ambientes.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Rotinas que chamam uma Edge Function"
                description="Dependem do Vault, da chave dos crons e da função publicada."
                items={[
                  {
                    q: "processar-notificacoes-pendentes (a cada minuto)",
                    a: <>Envia os e-mails da fila <Code>notification_outbox</Code>. Existe para a tela não esperar o envio e para tentar de novo quando o e-mail falha.</>,
                    bullets: [
                      <><b>Chama:</b> <Code>notification-dispatcher</Code>, que passa cada e-mail para a <Code>notification-gateway</Code>. Comando no cabeçalho de <Code>notification-dispatcher/index.ts</Code>.</>,
                      <><b>Depende de:</b> Vault, <Code>CRON_SIGNING_SECRET</Code>, <Code>SIGNING_SECRET</Code> e as secrets do Google Workspace.</>,
                      <><b>Resposta normal:</b> 200 com "Sem pendências" ou "Processamento finalizado". Até 30 e-mails por execução.</>,
                      <><b>Se falhar:</b> nenhum e-mail sai, nem os alertas. Os e-mails ficam em <Code>pending</Code> e saem sozinhos quando o cron voltar.</>,
                    ],
                  },
                  {
                    q: "resolver-geo-login-history (a cada 5 minutos)",
                    a: <>Completa país, estado e cidade dos acessos ao backoffice (<Code>login_history</Code>), que aparecem na Auditoria. Existe para o login não esperar essa consulta.</>,
                    bullets: [
                      <><b>Chama:</b> <Code>log-access</Code>. Comando no cabeçalho de <Code>log-access/index.ts</Code>.</>,
                      <><b>No banco:</b> só duas funções. <Code>get_pending_login_locations</Code> traz o id e o IP dos acessos sem cidade; <Code>save_login_location</Code> grava país, estado e cidade neles. Acesso já completo não muda.</>,
                      <><b>Depende de:</b> Vault, <Code>CRON_SIGNING_SECRET</Code> e <Code>IP_GEOLOCATION_API_KEY</Code>.</>,
                      <><b>Cache de IPs:</b> IP que já apareceu no site ou no backoffice dentro da validade vem do cache, sem gastar consulta do ipgeolocation.io (tela Cache de IPs). Vários acessos do mesmo IP procuram uma vez só, e a cidade vale para todos.</>,
                      <><b>Resposta normal:</b> 200 com <Code>sem_pendencias</Code>, ou com <Code>resolved</Code> (preenchidas) e <Code>still_pending</Code> (ficaram para depois). Até 30 acessos por execução.</>,
                      <><b>Se falhar:</b> o login funciona normalmente; só a cidade fica "N/A" e é tentada de novo. <Code>still_pending</Code> que não zera: confira a chave e o limite do ipgeolocation.io.</>,
                    ],
                  },
                  {
                    q: "screening-daily (todo dia, 20:00 de Brasília)",
                    a: <>Roda a busca completa de lotes do Screening, em todas as buscas ativas, e no fim envia o e-mail de resumo.</>,
                    bullets: [
                      <><b>Chama:</b> <Code>screening-daily</Code>, que responde na hora e continua em segundo plano, em etapas (<Code>_shared/screening-run.ts</Code>). Comando no cabeçalho de <Code>screening-daily/index.ts</Code>.</>,
                      <><b>Depende de:</b> Vault, <Code>CRON_SIGNING_SECRET</Code>, <Code>DB_POOLER_URL</Code> e pelo menos uma busca ativa na Configuração do Screening.</>,
                      <><b>Resposta normal:</b> 202 com o <Code>run_id</Code>. O andamento fica em <Code>screening_runs</Code> e na tela do Screening.</>,
                      <><b>409 <Code>run_in_progress</Code>:</b> já há uma busca rodando. <b>409 <Code>scheduled_already_ran</Code>:</b> a busca agendada já rodou nas últimas 20 horas. <b>422 <Code>no_active_search</Code>:</b> nenhuma busca ativa.</>,
                      <><b>Lote que some da busca:</b> é consultado pelo código na Superbid. Só fica encerrado se não estiver mais aberto. Se a Superbid mudou o tipo dele, passa para a busca desse tipo.</>,
                      <><b>Se falhar:</b> os lotes ficam com os dados da última busca. Dá para rodar pelo botão de busca do Screening.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Limpezas"
                description="Rodam só no banco: não usam Vault, secrets nem Edge Functions."
                items={[
                  {
                    q: "ip_geo_cache_cleanup (de hora em hora, no minuto 17)",
                    a: <>Apaga do cache de IPs (<Code>ip_geo_cache</Code>) o que passou da validade, em horas, do parâmetro <Code>ip_geo_cache.validity_hours</Code> da <Code>app_settings</Code> (tela Parâmetros; sem o parâmetro, o padrão da <Code>app_setting_rules</Code>, 24 horas).</>,
                    bullets: [
                      <><b>Tabela:</b> <Code>ip_geo_cache</Code>. Comando também em <Code>supabase/crons.sql</Code>.</>,
                      <><b>Se falhar:</b> nada para. O cache nunca usa IP vencido, mesmo antes da limpeza: a leitura confere a validade.</>,
                    ],
                    extra: <CodeBlock title="Comando de criação" code={`select cron.schedule('ip_geo_cache_cleanup', '17 * * * *', $cron$
    delete from public.ip_geo_cache
     where resolved_at < now() - make_interval(hours => (
       select (coalesce(s.value, r.default_value) #>> '{}')::integer
         from public.app_setting_rules() r
         left join public.app_settings s on s.key = r.key
        where r.key = 'ip_geo_cache.validity_hours'));
$cron$);`} />,
                  },
                  {
                    q: "edge_rate_limits_cleanup (todo dia, 00:00 de Brasília)",
                    a: <>Apaga os contadores de chamadas com mais de 1 dia e os bloqueios com mais de 90 dias, os que aparecem na tela Rate limit.</>,
                    bullets: [
                      <><b>Tabelas:</b> <Code>edge_rate_limits</Code> e <Code>edge_rate_limit_blocks</Code>. Comando também no cabeçalho de <Code>_shared/rate-limit.ts</Code>.</>,
                      <><b>Se falhar:</b> nada para; as tabelas só crescem até a próxima execução.</>,
                    ],
                    extra: <CodeBlock title="Comando de criação" code={`select cron.schedule('edge_rate_limits_cleanup', '0 3 * * *', $$
  delete from public.edge_rate_limits where window_start < now() - interval '1 day';
  delete from public.edge_rate_limit_blocks where window_start < now() - interval '90 days';
$$);`} />,
                  },
                  {
                    q: "limpar-net-http-response (todo dia, 00:00 de Brasília)",
                    a: <>Apaga as respostas das chamadas dos crons com mais de 1 dia. A <Code>pg_net</Code> já apaga as de mais de 6 horas; este job é uma garantia.</>,
                    bullets: [
                      <><b>Tabela:</b> <Code>net._http_response</Code>.</>,
                      <><b>Se falhar:</b> nada para; a tabela só pode crescer.</>,
                    ],
                    extra: <CodeBlock title="Comando de criação" code={`select cron.schedule('limpar-net-http-response', '0 3 * * *', $$
  delete from net._http_response where created < now() - interval '1 day';
$$);`} />,
                  },
                  {
                    q: "purge-cron-job-details (todo dia, 00:00 de Brasília)",
                    a: <>Apaga o histórico de execução dos crons com mais de 7 dias. Só o envio de e-mails gera 1.440 linhas por dia.</>,
                    bullets: [
                      <><b>Tabela:</b> <Code>cron.job_run_details</Code>.</>,
                      <><b>Se falhar:</b> nada para; a tabela só cresce até a próxima execução.</>,
                    ],
                    extra: <CodeBlock title="Comando de criação" code={`select cron.schedule('purge-cron-job-details', '0 3 * * *', $$
  delete from cron.job_run_details where start_time < now() - interval '7 days';
$$);`} />,
                  },
                  {
                    q: "limpar-logs-cron-diario (todo dia, 00:30 de Brasília)",
                    a: <>Roda meia hora depois da limpeza anterior e libera, para uso de novas linhas, o espaço do histórico apagado.</>,
                    bullets: [
                      <><b>Tabela:</b> <Code>cron.job_run_details</Code>.</>,
                      <><b>Se falhar:</b> nada para; o espaço é liberado na próxima execução.</>,
                    ],
                    extra: <CodeBlock title="Comando de criação" code={`select cron.schedule('limpar-logs-cron-diario', '30 3 * * *', 'vacuum cron.job_run_details');`} />,
                  },
                ]}
              />
            </HelpTab>

            {/* ================================================================ */}
            {/* TRIGGERS                                                         */}
            {/* ================================================================ */}
            <HelpTab value="triggers">
              <HelpCard
                title="Como os triggers funcionam"
                description="Ações que o banco faz sozinho quando uma linha é criada, alterada ou apagada."
                items={[
                  {
                    q: "O que são e quantos são?",
                    a: <>São 43, com quatro funções. O cron roda pelo horário; o trigger roda na hora em que a tabela muda, venha a mudança de uma tela, de uma Edge Function ou do SQL Editor.</>,
                    extra: <HelpTable head={["Trigger", "Tabela", "Quando", "Função", "O que faz"]} rows={TRIGGER_ROWS} />,
                  },
                  {
                    q: "E se um trigger der erro?",
                    a: <>A mudança que o disparou é desfeita por inteiro, e quem a pediu recebe o erro. Nada fica pela metade.</>,
                  },
                  {
                    q: "Como ver os triggers do banco?",
                    a: <>No SQL Editor do ambiente. A consulta mostra cada trigger, a tabela, a função e se está ligado. Só lê, não muda nada.</>,
                    extra: <CodeBlock title="Triggers do banco" code={TRIGGERS_LIST_SQL} />,
                  },
                  {
                    q: "Como criar um novo?",
                    a: <>O SQL precisa de aprovação antes de rodar. O nome é <Code>{"trg_<acao>_<tabela>"}</Code>.</>,
                    bullets: [
                      <>A função fica sem <Code>execute</Code> para todos: quem a chama é o trigger, e não uma tela.</>,
                      <>Tabela nova com <Code>updated_at</Code> recebe o <Code>{"trg_updated_at_<tabela>"}</Code>.</>,
                      <>Atualize na mesma entrega: o baseline, a aba RPCs do banco, esta aba e o cabeçalho do arquivo que usa a tabela.</>,
                    ],
                    extra: <CodeBlock title="Modelo" code={TRIGGER_TEMPLATE_SQL} />,
                  },
                ]}
              />
              <HelpCard
                title="O que cada função faz"
                description="As quatro funções dos triggers. Nenhuma é chamada por tela."
                items={[
                  {
                    q: "handle_updated_at (data da última alteração)",
                    a: <>Antes de salvar a alteração, grava a hora atual em <Code>updated_at</Code>. Por isso nenhuma tela nem Edge Function precisa enviar essa data.</>,
                  },
                  {
                    q: "log_backoffice_user_change (histórico do usuário)",
                    a: <>Ao criar ou alterar um usuário do backoffice, grava em <Code>backoffice_user_details</Code> quem fez, o valor antigo e o novo.</>,
                    bullets: [
                      <>Registra criação, ativação, inativação, perfil, login, parceiros e produtos.</>,
                      <>Outra alteração, como o nome, não gera linha no histórico.</>,
                    ],
                  },
                  {
                    q: "inactivate_user_alerts (alertas de quem saiu)",
                    a: <>Ao inativar um usuário do backoffice ou do Screening, inativa também o e-mail dele nos envios.</>,
                    bullets: [
                      <><b>Usuário do Screening:</b> sai do e-mail diário do Screening.</>,
                      <><b>Usuário do backoffice:</b> sai do e-mail diário do Screening e dos alertas do sistema.</>,
                      <>O último destinatário ativo dos alertas do sistema continua ativo, para o alerta sempre chegar a alguém.</>,
                      <>Ativar o usuário de novo não reativa os alertas.</>,
                    ],
                  },
                  {
                    q: "delete_simulation_events (eventos de quem foi apagado)",
                    a: <>Ao apagar uma simulação ou uma visita, apaga os eventos dela em <Code>simulation_events</Code> (aba Falhas).</>,
                    bullets: [
                      <>São dois triggers porque o pedido recusado antes de existir simulação só tem a visita.</>,
                      <>A tabela não tem chave estrangeira para a simulação, porque o aviso do parceiro pode chegar antes de ela existir. Por isso é um trigger.</>,
                      <>O <Code>truncate</Code> não dispara trigger: use <Code>delete</Code>.</>,
                    ],
                  },
                ]}
              />
              <HelpCard
                title="O que o banco apaga junto"
                description="Vem das chaves estrangeiras com on delete cascade, e não de trigger."
                items={[
                  {
                    q: "O que some ao apagar uma visita?",
                    a: <>A visita leva tudo o que é dela, sem volta:</>,
                    bullets: [
                      <>As atualizações, os termos, os dados da pessoa e as ofertas da visita.</>,
                      <>As simulações da visita e, com cada uma, as atualizações, as ofertas, os termos, as consultas e os dados do imóvel ou do veículo.</>,
                      <>Os eventos da visita e das simulações, pelos dois triggers.</>,
                    ],
                  },
                  {
                    q: "E ao apagar só uma simulação?",
                    a: <>Somem os dados e os eventos dessa simulação. A visita e as outras simulações ficam.</>,
                  },
                  {
                    q: "Alguma tela apaga visita ou simulação?",
                    a: <>Não. Nenhuma tela, Edge Function ou cron faz isso: só quem tem acesso ao banco, pelo SQL Editor.</>,
                  },
                ]}
              />
            </HelpTab>

            {/* ================================================================ */}
            {/* WEBHOOKS                                                         */}
            {/* ================================================================ */}
            <HelpTab value="webhooks">
              <HelpCard
                title="Como os webhooks funcionam"
                description="Avisos que os parceiros mandam para nós. Todos entram pela Edge Function financial-gateway-webhook."
                items={[
                  {
                    q: "Quem manda e de que jeito?",
                    a: <>Fandi e FlowCredi. O cartão não tem aviso: o cálculo é nosso.</>,
                    extra: <HelpTable head={["", "Fandi", "FlowCredi"]} rows={WEBHOOK_PARTNER_ROWS} />,
                  },
                  {
                    q: "O que acontece quando um aviso chega?",
                    a: <>Nesta ordem. O que não passa em um passo para ali:</>,
                    bullets: [
                      <><b>1. Limite:</b> até 60 avisos por minuto do mesmo IP.</>,
                      <><b>2. Parceiro:</b> o nome vem no endereço. Outro nome recebe 404.</>,
                      <><b>3. Assinatura:</b> prova que o aviso é verdadeiro. Não há login: é ela que protege.</>,
                      <><b>4. Prazo e conteúdo:</b> aviso vencido (só Fandi) ou quebrado é recusado.</>,
                      <><b>5. Simulação:</b> tem de existir e ser do parceiro que avisou. Se ainda não existe, o aviso fica guardado.</>,
                      <><b>6. Repetição:</b> aviso já tratado responde sucesso e não grava de novo.</>,
                      <><b>7. Gravação:</b> o histórico em <Code>simulation_updates</Code> e o status em <Code>simulations</Code>, juntos: se um falhar, nenhum fica.</>,
                      <><b>8. Registro:</b> todo aviso que passa dos passos 1 e 2, certo ou recusado, vira uma linha em <Code>simulation_events</Code>, com o resultado, o motivo e o IP (aba Falhas).</>,
                    ],
                  },
                  {
                    q: "O que acontece quando o aviso chega antes de a simulação ser salva?",
                    a: <>É a chamada <b>race condition</b>: o parceiro responde tão rápido que o aviso chega enquanto ainda estamos salvando a simulação. O aviso não se perde:</>,
                    bullets: [
                      <><b>1.</b> A assinatura é conferida. Sem assinatura certa, o aviso é recusado.</>,
                      <><b>2.</b> O aviso é guardado como <Code>pending</Code> e o parceiro recebe sucesso.</>,
                      <><b>3.</b> Quando a simulação termina de ser salva, ela procura avisos guardados e aplica. O webhook também confere de novo, na hora e depois de 1 minuto.</>,
                      <><b>4.</b> O banco deixa só um dos dois aplicar. O evento passa de <Code>pending</Code> para o resultado: aplicado, fica <Code>success</Code> com o motivo <Code>simulation_not_found</Code>, que mostra que ele chegou antes.</>,
                      <><b>5.</b> Deu erro ao aplicar: tenta de novo, até 3 vezes, com 5 segundos entre elas. Falhou nas três, fica <Code>failed</Code> com o motivo e o erro, sem e-mail próprio: aparece nas consultas de falhas da aba Falhas.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Recusa e alerta por e-mail"
                description="O que respondemos ao parceiro, o que fica registrado e quando a equipe é avisada."
                items={[
                  {
                    q: "O que fazemos em cada caso?",
                    a: <>Só o aviso certo muda a simulação. Nos outros casos, nada é alterado.</>,
                    extra: <HelpTable head={["Aviso", "Resposta à Fandi", "Resposta à FlowCredi", "Evento", "E-mail para a equipe"]} rows={WEBHOOK_OUTCOME_ROWS} />,
                  },
                  {
                    q: "Como é o e-mail de alerta?",
                    a: <>Vai para quem recebe o grupo do alerta (tela Alertas do sistema). Traz o parceiro, o motivo, o número que veio no aviso, o IP e a hora.</>,
                    bullets: [
                      <>No máximo <b>um por hora</b> por parceiro e motivo, mesmo que cheguem mil avisos. O registro guarda todos.</>,
                      <><b>"Webhook: aviso que não é de simulação nossa":</b> os casos da Fandi e a simulação que não existe, nos dois parceiros.</>,
                      <><b>"FlowCredi (webhook): aviso com assinatura inválida":</b> assinatura da FlowCredi.</>,
                      <>O texto de cada alerta e o que fazer estão na aba Alertas.</>,
                    ],
                  },
                  {
                    q: "Como ver os avisos falsos?",
                    a: <>Aviso sem assinatura ou com assinatura que não confere é recusado, não altera nada e fica registrado com o IP e o conteúdo. A equipe de Segurança recebe um alerta, no máximo um por hora por parceiro e motivo; o registro guarda todos.</>,
                    bullets: [
                      <><Code>expired</Code> não é falso: a assinatura era nossa, mas a Fandi respondeu depois de 5 minutos.</>,
                      <>Acima de 60 avisos por minuto do mesmo IP, a chamada é barrada antes: aparece na tela Rate limit, e não aqui.</>,
                    ],
                    extra: <CodeBlock title="Avisos recusados por IP, últimos 30 dias" code={EVENTS_FALSE_WEBHOOKS_SQL} />,
                  },
                  {
                    q: "Aviso que ficou pendente",
                    a: <>Aviso com assinatura certa e simulação que nunca foi salva. Depois de 1 minuto sai o alerta "Webhook: aviso que não é de simulação nossa":</>,
                    bullets: [
                      <><b>FlowCredi em dev e homologação:</b> esperado. A FlowCredi manda cada aviso de Staging para os dois ambientes, e um deles não tem a simulação.</>,
                      <><b>Nos outros casos:</b> veja se a gravação daquela simulação falhou, com a consulta "Uma simulação, passo a passo".</>,
                    ],
                    extra: <CodeBlock title="Avisos ainda não aplicados" code={EVENTS_PENDING_SQL} />,
                  },
                ]}
              />

              <HelpCard
                title="Parceiro novo com webhook"
                description="O padrão que todo webhook segue."
                items={[
                  {
                    q: "O que não pode faltar?",
                    a: <>Um arquivo <Code>{"financial-gateway-webhook/<parceiro>-service.ts"}</Code>, que confere o aviso, com a entrada dele no <Code>index.ts</Code>, e um <Code>{"_shared/<parceiro>-notice.ts"}</Code>, que aplica. O segundo fica em <Code>_shared</Code> porque o <Code>financial-gateway</Code> também aplica o aviso guardado:</>,
                    bullets: [
                      <>Assinatura conferida antes de tudo, com a chave num secret.</>,
                      <>Aviso adiantado guardado com <Code>saveSimulationEvents</Code> (<Code>pending</Code>) e aplicado por <Code>watchPendingWebhook</Code> e pelo <Code>financial-gateway</Code>, depois de salvar.</>,
                      <>Aviso repetido sem gravar de novo.</>,
                      <>Um evento <Code>webhook_received</Code> para cada aviso, inclusive o recusado.</>,
                      <>Aviso que não é nosso passa por <Code>alertForeignWebhook</Code>.</>,
                      <>Parceiro nas tabelas desta aba e testes de aviso certo, falso, repetido e adiantado.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            {/* ================================================================ */}
            {/* TELAS E ROTAS                                                    */}
            {/* ================================================================ */}
            <HelpTab value="frontend">
              <HelpCard
                title="Rotas e telas"
                description="Onde fica cada tela e como o projeto está organizado."
                items={[
                  {
                    q: "Como as telas são organizadas?",
                    a: <>Cada tela é um arquivo em <Code>src/routes/</Code> (TanStack Router). O arquivo <Code>x.lazy.tsx</Code> tem a tela, carregada só quando é aberta; o <Code>x.tsx</Code>, quando existe, tem só o título e a descrição da aba (SEO).</>,
                    bullets: [
                      <><b>Hub do cliente:</b> home <Code>/produtos</Code>, lista de ofertas <Code>/produtos/ofertas</Code> e Minhas simulações <Code>/produtos/simulacoes</Code> (só com login) (<Code>produtos.*.lazy.tsx</Code>), dentro do layout <Code>produtos.lazy.tsx</Code>. As duas abrem sem login (aba "Páginas sem login").</>,
                      <><b>Conta SBX Pay:</b> <Code>/sbxpay</Code>, página pública que explica a conta.</>,
                      <><b>Jornadas:</b> <Code>emprestimos.*</Code> (Home Equity, Car Equity), <Code>financiamentos.*</Code> (Imóveis, Veículos, Simulação), <Code>parcelamento.*</Code> (Cartão) e <Code>seguros.*</Code> (Seguro Auto). Estas exigem login.</>,
                      <><b>Login do cliente:</b> <Code>/accounts/signin</Code>.</>,
                      <><b>Backoffice:</b> <Code>backoffice.*.lazy.tsx</Code> (alertas, auditoria, configurações, domínios, rate limit, relatórios, rotas, simulações, usuários).</>,
                      <><b>Bancos na lista de Simulações:</b> a coluna Parceiro / Bancos mostra todos os bancos com condição, um por banco, com a posição embaixo (ex.: 1/5). Começa no banco principal da simulação e segue da menor para a maior parcela. Para trocar o banco da frente, use as setas, que aparecem com o mouse em cima ou com o dedo na logo, ou arraste para os lados. A parcela da linha passa a ser a dele; o valor financiado e a entrada são da simulação. O nome aparece ao parar o mouse na logo; clicar na linha abre os detalhes. Com dois bancos há uma seta só; com um, nenhuma. O Excel leva só o banco principal. Dados: campo <Code>banks</Code> de <Code>get_backoffice_simulations</Code>; tela: <Code>src/components/backoffice/BankStack.tsx</Code>.</>,
                      <><b>Excel (Simulações e Consultas):</b> traz a lista inteira com os filtros escolhidos, inclusive o Período, não só a página aberta. No período personalizado, o primeiro e o último dia entram inteiros. A Situação também vale para a lista inteira e para os cartões. Em Consultas, os cartões contam as linhas da lista: uma por consulta, simulação ou ida a site parceiro; a mesma visita pode ter mais de uma. Vale a mesma permissão da lista, e documento, telefone e e-mail saem mascarados.</>,
                      <><b>Relatório Falhas:</b> em Operação › Relatórios, cartão "Falhas", botão "Visualizar". Escolha o mês de referência e Dia, Semana ou Mês (mesma regra dos outros relatórios). É um relatório só, com uma seção por área do sistema; hoje tem a seção Simulações. Nela, a linha de cima mostra Total, Erros, Recusadas e Ignoradas, e os filtros são Situação, Produto, Etapa (a tela em que o cliente estava) e Origem (quem respondeu ou fez a ação). Cada lista mostra só o que existe com os filtros antes dela; se a opção escolhida some, volta para "Todas". Os filtros mudam o gráfico e a tabela. A tabela traz uma linha por falha, da mais recente para a mais antiga, 15 por página. O Excel leva todas as linhas, com os filtros da tela; o PDF leva só o gráfico.</>,
                      <><b>Falhas, como conta:</b> cada evento de <Code>simulation_events</Code> vale 1, no dia em que aconteceu. Erro (<Code>failed</Code>) é a etapa que quebrou; Recusada (<Code>refused</Code>), o que uma regra nossa barrou; Ignorada (<Code>ignored</Code>), o aviso sem efeito. O que deu certo e o aviso pendente não entram; negado e sem ofertas são respostas normais. Todos os perfis abrem: admin e manager veem tudo; viewer vê só as falhas dos parceiros e produtos liberados, e a falha sem parceiro ou sem produto, como um aviso falso, não aparece para ele. O parceiro é o da simulação e, sem ela, o da visita. Nenhum dado do cliente aparece. O significado de cada motivo está na aba Falhas.</>,
                      <><b>Falhas, no código:</b> <Code>src/features/reports/FailuresReport.tsx</Code> (tela, nomes e texto da RPC) e RPC <Code>get_backoffice_report_failures</Code> (só leitura).</>,
                      <><b>Relatório Funil:</b> em Operação › Relatórios, cartão "Funil", botão "Visualizar". Escolha o mês de referência, Dia, Semana ou Mês (mesma regra do relatório Publicações) e a origem: Todas, Superbid ou Nossa página. Em cima, Visitaram → Consultaram, com usuários, visitas sem login, consultas, consultas por visita e páginas por visita; os botões (Todos, um grupo ou Cartão) mudam Consultaram, as consultas por visita e os gráficos de UTM, e Visitaram continua o total. Embaixo, um funil por grupo. Esses quadros mostram sempre o total do mês escolhido; Dia, Semana ou Mês muda só o que vem depois: o gráfico de consultas e uma tabela por grupo, com uma linha para cada dia, semana ou mês com consulta e a linha Total. No fim, o gráfico Consultas Cartão. Os dois gráficos mostram em cima o Total do período; em Consultas, também o de cada grupo ou, com um grupo escolhido, o de cada produto. O Excel traz a aba Visitas, com o total de todos os grupos, e uma aba por grupo, com data e produto.</>,
                      <><b>Funil, passos de cada grupo:</b> Carros e Caminhões (com Máquinas): Consultas → Simularam e, do retorno do parceiro, Pré-aprovadas, Negadas e Erros. Imobiliário, Car Equity e Home Equity: Consultas → Consulta de condições → Enviaram e, das enviadas, Pendente de resposta, Aprovadas, Com pendências, Negadas e Erros. Nas tabelas, os retornos ficam juntos à direita, em fundo cinza; o Excel traz as mesmas colunas e, em Imobiliário e Equity, também Simulações e Canceladas. Seguros: Consultas → Foram ao parceiro. Cartão de Crédito entra em Consultaram (botão Cartão em Visitas), mas não nos funis, nas tabelas nem no Excel: tem o gráfico Consultas Cartão. Produto sem consulta não aparece, menos em Seguros, que mostra sempre Auto e Residencial. Nos quadros do mês, os produtos do título do grupo (Carros e Caminhões; Imobiliário, Home Equity e Car Equity; Auto e Residencial) ficam sempre, com o botão desabilitado quando não houve consulta; Máquinas só aparecem com consulta. No gráfico, escolha Todos (barras divididas pelos três grupos) ou um grupo (barras divididas pelos produtos dele). Em cada quadro e em cada tabela, os botões ligam e desligam os produtos (todos começam marcados e fica sempre pelo menos um). Cada conjunto de botões vale só para o seu quadro ou tabela; o Excel traz todos.</>,
                      <><b>Funil, como conta:</b> "Visitaram" é sempre o total do site, porque na visita ainda não há produto. Usuário é o cliente com login. Origem Superbid é a visita com <Code>utm_source</Code> da Superbid (mantida no login) ou que chegou de um endereço <Code>superbid.net</Code>; Nossa página é todo o resto, inclusive os testes do Sandbox. Páginas por visita conta as páginas abertas, sem as novas simulações na mesma página. Em "Visitaram", as médias são sobre todas as visitas; em "Consultaram", só sobre as que consultaram. Cada consulta conta uma vez, na data da visita, mesmo com várias simulações, e o percentual é sempre sobre as consultas. Em Carros e Caminhões, cada envio à instituição é uma simulação, mesmo que dê falha; em Imobiliário e Equity, só a que trouxe resultado. O Car Equity pode ir direto para a proposta, sem simular.</>,
                      <><b>UTM das visitas da Wallet:</b> clique dentro da Wallet grava a rota da página em que o cliente estava (<Code>/produtos</Code>, <Code>/produtos/ofertas</Code>, <Code>/produtos/simulacoes</Code>, <Code>/sbxpay</Code>; cabeçalho e botões de jornada, a página aberta; "Voltar" do navegador, a página de onde voltou). O botão clicado fica no <Code>utm_campaign</Code>. Vindo da Superbid, <Code>superbid</Code>; login sem origem, <Code>/accounts/signin</Code> (<Code>sbx-auth</Code>); botão do e-mail, <Code>email</Code>; testes do backoffice, <Code>sandbox</Code>. Visitas de antes de 01/01/2027 ficam com o código antigo (ex.: <Code>produtos_direct</Code>).</>,
                      <><b>Funil, visitas por UTM:</b> embaixo de Visitas, três gráficos com as visitas do mês: Origem (<Code>utm_source</Code>, com a <Code>superbid</Code> aberta por <Code>utm_medium</Code>), Meio (<Code>utm_medium</Code>) e Campanha (<Code>utm_campaign</Code>, as 10 maiores e "Outras"). Contam visitas. Com Todos, todas as visitas do mês; com um grupo ou Cartão, só as que consultaram aquele grupo, o número de Consultaram. Seguem o mês e a origem. Sem valor: "Orgânico", "sem utm_medium", "sem utm_campaign" (RPC: <Code>visit_utms</Code> e <Code>visit_utms_by</Code>).</>,
                      <><b>Funil, retorno do parceiro:</b> em Carros e Caminhões conta todo retorno que a consulta já teve; a mesma consulta pode ter uma negada e uma pré-aprovada, e por isso a soma pode passar de "Simularam". Em Imobiliário e Equity vale só o último status depois do envio, um por consulta: a soma dos retornos, com as canceladas, é o total de "Enviaram". Pendente de resposta = Enviado ou Em análise. Aprovadas = Aprovada, Pré-aprovado, Em formalização, Contrato assinado ou Paga. Negadas = Recusada ou Negado. Erros = Falha; falha ao enviar a proposta conta em "Enviaram" e em "Erros", e falha ao consultar as condições não entra. "Consultou e não enviou" é quem viu as condições, ou parou em "Pendente envio", e nunca enviou. Canceladas aparece abaixo de "Enviaram" só quando há alguma. Quem tem perfil viewer vê só as consultas dos parceiros e produtos liberados; "Visitaram" continua o total.</>,
                      <><b>Funil, no código:</b> <Code>src/features/reports/FunnelReport.tsx</Code> (tela e texto da RPC) e RPC <Code>get_backoffice_report_funnel</Code> (só leitura; os gráficos de UTM de Visitas vêm de <Code>visit_utms</Code> e <Code>visit_utms_by</Code>), que diz os produtos de cada grupo. Filtros, moldura e gráfico são comuns aos relatórios: <Code>src/features/reports/report-ui.tsx</Code>.</>,
                      <><b>Relatório Notificações:</b> em Operação › Relatórios, cartão "Notificações", botão "Visualizar". Escolha o mês de referência, Dia, Semana ou Mês (mesma regra dos outros relatórios) e a Situação: Total, Enviadas ou Erro. São três quadros, um abaixo do outro: Transacional (e-mails da simulação), Alerta (avisos à equipe) e Screening. Em cada um, Todos divide a barra pelos grupos, e a linha de cima mostra Total, Enviadas e Erro. No Transacional, ao escolher Carros e Caminhões ou Imobiliário e Equity, aparece um segundo nível de botões, para marcar e desmarcar os produtos que tiveram e-mail. O produto é o da simulação; se ela foi apagada ou está sem produto, vale o que ficou gravado no e-mail.</>,
                      <><b>Notificações, motivos dos alertas:</b> a tabela do fim da tela tem filtros próprios. Em Tipo de alerta, marque um ou mais (Acesso, Integração, Operação, Segurança; fica sempre pelo menos um). Em Período, escolha os últimos 7, 15 ou 30 dias, todo o período ou as datas no calendário (até 30 dias entre a primeira e a última). Com um tipo, a tabela lista os motivos; com mais de um, mostra o tipo e, abaixo, os motivos dele. O percentual é sobre o total dos tipos marcados. Mês e Período do alto da tela não mudam essa tabela; Situação muda.</>,
                      <><b>Notificações, como conta:</b> cada e-mail vale 1, mesmo com vários destinatários, no dia em que foi enviado ou, no erro, no dia em que entrou na fila. Enviada é o que está em <Code>notifications</Code>; Erro é o que esgotou as tentativas (<Code>dead_letter</Code> em <Code>notification_outbox</Code>); o que ainda está na fila não entra. No Screening, Interno é o e-mail em que todos os destinatários são de um domínio ativo do cadastro Domínios; com alguém de fora, é Externo. Mudar o cadastro muda também os dias passados. Alerta sem tipo gravado é classificado pelo assunto; o que não der para classificar aparece como "Sem tipo". Quem tem perfil viewer vê só o Transacional dos parceiros e produtos liberados. O Excel segue Mês, Período e o período dos motivos, e traz as abas Transacional, Alerta, Screening e Motivos dos alertas.</>,
                      <><b>Notificações, no código:</b> <Code>src/features/reports/NotificationsReport.tsx</Code> (tela e texto da RPC) e RPC <Code>get_backoffice_report_notifications</Code> (só leitura). O nome de cada tipo e motivo vem de <Code>supabase/functions/_shared/alert-catalog.ts</Code>.</>,
                      <><b>Relatório Geolocalização:</b> em Operação › Relatórios, cartão "Geolocalização", botão "Visualizar". Qualquer perfil do backoffice vê, como os outros relatórios: são só totais das visitas ao site (<Code>visits</Code>, com e sem login) por país, UF e município, sem IP nem documento, e as visitas não têm parceiro nem produto. Os acessos ao backoffice ficam de fora. Antes era a tela Origem do menu Segurança, só para admin.</>,
                      <><b>Geolocalização, como conta:</b> filtros do mês de referência (do mês atual até o da primeira visita, no horário de São Paulo) e da Origem, como no Funil: Todas, Superbid (a UTM, mantida no login, ou o endereço de onde a visita veio) ou Nossa página (todo o resto). Gráficos diários (Pareto 70/30): uma barra por dia, empilhada por localização, com o total em cima; têm cor própria as localizações que somam 70% das visitas do período, e o resto fica em "Outros"; o período é o mês inteiro ou, no mês em andamento, os últimos 31 dias. Tabelas: todas as localizações, nos 6 meses até o mês de referência. Escolha de país e de UF separada nos gráficos e nas tabelas, começando na localização identificada com mais visitas. "Não identificado" é a visita gravada com "N/A": conta no Pareto e nas tabelas, mas não aparece nas escolhas.</>,
                      <><b>Geolocalização, Excel e PDF:</b> no alto, como nos outros relatórios. O Excel tem as abas País, UF e Município com as tabelas dos 6 meses como estão na tela (UF do país e Município da UF escolhidos na tabela), mais o total. O nome do arquivo leva a origem escolhida.</>,
                      <><b>Geolocalização, no código:</b> <Code>src/features/reports/GeolocationReport.tsx</Code> (tela e SQL da RPC, com a versão) e RPC <Code>get_backoffice_report_geolocation</Code> (só leitura; origem inválida: <Code>invalid_origin</Code>). Gráficos em <Code>ChartsGeolocation.tsx</Code>, com a ponta de cima da pilha arredondada como nos outros relatórios.</>,
                      <><b>Relatório Publicações:</b> em Operação › Relatórios, cartão "Publicações", botão "Visualizar". Escolha o mês de referência, Ofertas ou Eventos, a categoria (as três começam marcadas; clique para desmarcar ou marcar, e fica sempre pelo menos uma) e Dia (o mês), Semana (até 30 semanas, terminando na última do mês escolhido ou, no mês atual, na de hoje) ou Mês (até 24 meses, terminando no escolhido). Semana e Mês começam na primeira barra com número.</>,
                      <><b>Publicações, como conta:</b> "no ar" são as ofertas habilitadas no Screening. O filtro Situação separa: OK tem a tag de financiamento e "Aceita financiamento" = Sim, e o botão aparece na Superbid; Erro não tem um dos dois; Total são os dois grupos. Vale a última leitura do Screening, também para os dias passados. As ofertas são contadas em cada dia, da entrada até a saída (encerrada, retirada ou fim da oferta). Na semana e no mês, cada uma conta uma vez. Evento com ofertas em mais de uma categoria marcada também conta uma vez. Cada barra é dividida em tons de azul, um por categoria, com o total em cima. "Com simulação" inclui toda oferta simulada na categoria, publicada pelo Screening ou não. A lista das mais simuladas usa o período do gráfico e mostra de 10 a 100 linhas, ou todas. O Excel traz os números do gráfico e a lista completa. Quem tem perfil viewer vê só as simulações dos parceiros e produtos liberados.</>,
                      <><b>Publicações, no código:</b> <Code>src/features/reports/PublicationsReport.tsx</Code> e RPC <Code>get_backoffice_report_publications</Code> (só leitura). Categoria nova no relatório entra nos dois.</>,
                      <><b>PDF dos relatórios e do Dashboard:</b> botão "PDF", ao lado do Excel nos quatro relatórios e no título do Dashboard. Abre a impressão do navegador: em Destino, escolha "Salvar como PDF" e clique em Salvar. Sai o que está na tela naquele momento, com os filtros, os botões marcados e o tema claro ou escuro; ficam fora o menu e os botões de voltar, Excel e PDF. Lista cortada na tela, como a de Publicações em "Mostrar 20 ofertas", sai cortada igual; a tabela do relatório Falhas não sai. Um quadro não é dividido entre páginas, e no celular o arquivo sai no desenho de computador. Nada é enviado para fora: o arquivo é feito no próprio navegador. No código: <Code>src/features/reports/PdfButton.tsx</Code> e o fim de <Code>src/index.css</Code>.</>,
                      <><b>Sandbox e esta ajuda:</b> <Code>/backoffice/sandbox</Code> e <Code>/backoffice/sandbox/help</Code>, só para admin do backoffice. Abrem em nova aba pelo menu Configuração.</>,
                      <>O arquivo <Code>src/routeTree.gen.ts</Code> é gerado pelo <Code>npm run dev</Code>; rota nova ou apagada só aparece depois dele.</>,
                    ],
                  },
                  {
                    q: "De onde vêm as fontes?",
                    a: <>Do próprio site, na pasta <Code>src/assets/fonts/</Code>. A página não chama o Google Fonts:</>,
                    bullets: [
                      <><b>Quais:</b> Inter (textos), JetBrains Mono (etiquetas), Instrument Serif em itálico (destaque dos títulos) e Mitr (logo do design system). Os nomes vêm do design system; os arquivos e a licença de cada uma, desta pasta. São declaradas em <Code>fonts.css</Code>, importado pelo <Code>src/index.css</Code>.</>,
                      <><b>Prioridade:</b> <Code>src/lib/fonts.ts</Code> pede antes de tudo a Inter e a JetBrains Mono, em toda página, e a Instrument Serif só na home e na <Code>/sbxpay</Code>. Página nova que use a Instrument Serif no alto chama <Code>preloadSerif()</Code>.</>,
                      <><b>Enquanto a fonte não chega:</b> o texto aparece na hora, com uma fonte do sistema ajustada para a mesma largura, e troca sem pular.</>,
                      <><b>Google:</b> o texto e os títulos já vêm prontos no HTML que o servidor entrega; a fonte não muda o que ele lê.</>,
                      <><b>Trocar uma fonte:</b> ponha o arquivo <Code>.woff2</Code> e a licença na pasta e mude o <Code>fonts.css</Code>. O build muda o código no nome do arquivo, e o navegador do cliente baixa o novo.</>,
                    ],
                  },
                  {
                    q: "Onde ficam os componentes e a lógica das jornadas?",
                    a: <>Em <Code>src/features/financial-hub/</Code>:</>,
                    bullets: [
                      <><b>Layout:</b> <Code>PanelHeader.tsx</Code> (cabeçalho: logo que leva à home, "Voltar" opcional, sol/lua, avatar com Início, Backoffice e Sair; sem login, "Entrar" e "ou abrir conta"; fica parado quando uma lista ou um painel abre, com <Code>inset-x-0 width-before-scroll-bar</Code>, que toda barra fixa de tela do cliente precisa ter), <Code>PanelFAQ.tsx</Code>, <Code>PanelFooter.tsx</Code>, <Code>DynamicConsents.tsx</Code>, <Code>ButtonWhatsApp.tsx</Code>.</>,
                      <><b>Cabeçalho no celular (abaixo de 768px):</b> como no app da Superbid. No alto, só a logo da Wallet, fixa: some ao rolar para baixo e volta ao rolar para cima. O estado vai para <Code>{'<html data-mobile-logo="shown|hidden">'}</Code>, para barras fixas das páginas acompanharem (ex.: Filtrar/Ordenar nas ofertas). Embaixo, barra fixa: Início (casa), Voltar (com <Code>backTo</Code>) ou a lista das seções (com <Code>links</Code>, rótulo <Code>linksLabel</Code>; na home, "Produtos"), Tema e Entrar ou Conta (menu do avatar). O 2º espaço fica reservado para os itens não mudarem de lugar quando os links chegam depois.</>,
                      <><b>Clique antes da visita:</b> logo, Início, Voltar e Entrar esperam a visita da página (<Code>visit_id</Code> na URL) por até 5s (<Code>waitForPageVisit</Code>), com os cliques bloqueados. Um toque logo ao abrir a página não cria uma segunda visita, solta.</>,
                      <><b>Passos das jornadas:</b> cada produto tem seus passos (ex.: Car Equity, <Code>Step1Vehicle.tsx</Code> a <Code>Step6Confirm.tsx</Code>), montados pelo <Code>WizardEngine.tsx</Code>, que na troca de passo volta ao topo e foca o primeiro campo.</>,
                      <><b>Estado e navegação:</b> hooks <Code>useOrchestrator.ts</Code>, <Code>useNavigation.ts</Code>, <Code>useOrchestratorHistorySync.ts</Code> (botão voltar do navegador) e <Code>useHandoffRedeem.ts</Code>. No "Voltar", o navegador pode devolver a página guardada na memória, como estava antes do login: o <Code>FinancialAuthContext.tsx</Code> lê de novo a sessão da aba e atualiza a tela (entrou, saiu ou trocou de conta).</>,
                      <><b>Chamadas ao servidor:</b> <Code>core/services/gateway.ts</Code> (orquestrador, configurações e <Code>public-gateway</Code>) e <Code>src/services/offer.ts</Code> (lotes).</>,
                      <><b>Cards de lote:</b> <Code>CardOfferV.tsx</Code>; sem login, o botão de simular mostra um cadeado no lugar da seta (prop <Code>requiresLogin</Code>). O painel lateral do lote abre pela linha "Lote # · Oferta →" (<Code>OfferLotLink.tsx</Code>) ou pelo nome do lote. A foto não abre o painel: no celular, arrastar para trocar a foto abriria sem querer. A seta e o cadeado dos botões andam um pouco para a direita só com o mouse no próprio botão; nos cards, a classe do botão é <Code>group/cta</Code>, porque o card já usa <Code>group</Code> para mostrar as setas da foto.</>,
                    ],
                  },
                  {
                    q: "Como funciona a lista de ofertas?",
                    a: <>Tela <Code>produtos.ofertas.lazy.tsx</Code>, aberta com <Code>?flow=</Code> (Carros, Caminhões, Imóveis, Cartão):</>,
                    bullets: [
                      <>Os lotes vêm de <Code>fetchOffersQuery</Code>: com login, pela <Code>sbx-offer-query</Code>; sem login, pela <Code>public-gateway</Code> (<Code>action=offers</Code>), com a mesma consulta (<Code>_shared/offer-query.ts</Code>).</>,
                      <><b>Veículos</b> (<Code>flow=Veículos</Code> ou <Code>Veiculos</Code>): mostra a escolha entre Carros e Caminhões. Abre em Carros; se Carros não tiver lotes, abre em Caminhões. A opção sem lotes fica desabilitada com "Aguarde novos lotes" (as quantidades são lidas com <Code>pageSize=1</Code>).</>,
                      <>Imóveis: a faixa de valor financiável (config do produto) só é lida com login; sem login, os cards ficam sem essa marcação e o servidor continua validando a faixa.</>,
                      <>"Simular" sem login leva ao login e, depois dele, a simulação do lote abre sozinha (aba "Páginas sem login").</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Sandbox"
                description="Tela de testes do backoffice: entra com um login da Superbid e abre as jornadas como um cliente."
                items={[
                  {
                    q: "Quem pode abrir o Sandbox?",
                    a: <>Só admin do backoffice:</>,
                    bullets: [
                      <>Sem login do backoffice, vai para <Code>/backoffice/login</Code>; usuário do backoffice que não é admin volta para <Code>/backoffice</Code>.</>,
                      <>A tela (e o login da Superbid de teste) só aparece depois dessas duas checagens, feitas em <Code>backoffice.lazy.tsx</Code>.</>,
                      <>O Sandbox não tem função própria no servidor: ele faz as mesmas chamadas que um cliente faz pelo site.</>,
                    ],
                  },
                  {
                    q: "Como o Sandbox abre a home?",
                    a: <>No card "Serviços Financeiros SBX":</>,
                    bullets: [
                      <><b>Ir para produtos (form):</b> envia o token da Superbid para a <Code>financial-gateway-gate</Code> num formulário (como a Superbid faz) e abre a home já logado.</>,
                      <><b>Ir para produtos (fetch - debug):</b> a mesma chamada, mas mostra a resposta da função na tela em vez de navegar.</>,
                      <><b>Ir para produtos (sem login):</b> abre <Code>/produtos</Code> numa aba nova, sem sessão, com as UTMs do Sandbox. Serve para testar a home pública, a visita anônima e o login a partir dela.</>,
                      <><b>Ir para produtos (ponte /gate sem token):</b> posta na ponte <Code>/gate</Code> sem <Code>auth_token</Code>, como a Superbid faria com a pessoa sem login lá. A ponte abre a home sem login, com as UTMs do Sandbox, sem chamar a <Code>financial-gateway-gate</Code>. Os banners têm o mesmo link ("Ponte /gate sem token"), e o "simular erro" das ofertas e dos produtos diretos tem o botão "Ponte /gate sem token" (login e, depois dele, a simulação ou o formulário).</>,
                    ],
                  },
                  {
                    q: "Para que serve a prateleira de banners?",
                    a: <>No fim do Sandbox, "Banners da Wallet SBX nos sites da SBX" mostra os banners da Wallet e a chamada certa de cada um (lista <Code>SBX_BANNERS</Code>):</>,
                    bullets: [
                      <>Banner da Wallet (largura toda): home <Code>/produtos</Code>. "Financie seu veículo": <Code>/produtos/ofertas?flow=Veículos</Code>. Cartão: <Code>/produtos/ofertas?flow=Cartão</Code>.</>,
                      <>UTMs: <Code>utm_source=superbid</Code>, <Code>utm_medium=banner</Code> e <Code>utm_campaign</Code> por banner (<Code>wallet_home</Code>, <Code>wallet_veiculos</Code>, <Code>wallet_cartao</Code>).</>,
                      <>Clicar na imagem ou em "Abrir sem login": aba nova, como um visitante vindo do banner. "Abrir logado": pela ponte do app (<Code>/gate</Code>, como a Superbid), com o mesmo destino e UTMs; a ponte aceita o destino de página (<Code>target_url</Code>), só caminho interno do app. "Copiar link": a URL de produção que deveria ir no site.</>,
                      <>"Ver código" abre o painel "Código da chamada": o link do banner (visitante sem login) e o formulário da ponte <Code>/gate</Code> (pessoa já logada na Superbid, com o token de acesso no corpo, nunca na URL).</>,
                      <>Nas ofertas, "ver código" embaixo de cada botão (Form, Nova Aba, Ponte /gate, Debug) abre o mesmo painel, com o que o botão faz, para onde vai (Edge Function no Supabase ou ponte <Code>/gate</Code>) e o código com os valores reais da oferta. O token aparece sempre como texto de exemplo.</>,
                      <>Todo botão do Sandbox tem "ver código" (cards da home, Seguros e Car Equity, consulta de oferta, login e perfil, ofertas e banners). O painel tem 4 abas, montadas em <Code>src/lib/sandbox-call-guides.ts</Code>: <b>Como funciona</b> (formulário, fetch ou ponte <Code>/gate</Code>, e os erros); <b>Como o Sandbox chama</b> (código e tabela de campos, inclusive UTMs); <b>Como a Superbid deve chamar</b> (código para o site, com os campos de lá: botão "Simular" da oferta, banners e produtos diretos, no endereço de produção); <b>Como testar</b> (cenários felizes e de erro, com código de Console pronto, como no manual de homologação, e a tabela de problemas comuns).</>,
                      <>Hoje, no site da Superbid, esses banners levam à busca da própria Superbid ou ao Exchange, e não à Wallet.</>,
                      <>Imagens em <Code>public/assets/banners/</Code>.</>,
                    ],
                  },
                  {
                    q: "Como testar Minhas simulações pelo Sandbox?",
                    a: <>Depois dos banners, o bloco "Minhas simulações" tem a chamada sem parâmetro e uma por produto (lista <Code>SIMULATION_CALLS</Code>):</>,
                    bullets: [
                      <><b>Destino:</b> escolha "Sem parâmetro" ou o produto; a chamada, o link e os botões mudam juntos. UTMs iguais às dos banners, com <Code>utm_campaign=wallet_minhas_simulacoes</Code> para todos os produtos.</>,
                      <><b>Abrir logado:</b> posta na ponte <Code>/gate</Code> com o token da sessão do Sandbox, como a Superbid. Abre já logado, com a visita gravada.</>,
                      <><b>Ponte /gate sem token</b> e <b>Abrir pelo link:</b> como a pessoa sem login. A Wallet pede o login e depois abre a mesma página, no mesmo produto.</>,
                      <><b>Ver código:</b> o mesmo painel de 4 abas, com o código para o site da Superbid.</>,
                    ],
                  },
                  {
                    q: "O que acontece quando a sessão de teste vence?",
                    a: <>A rotina <Code>checkAndHandleSessionError</Code> trata a resposta:</>,
                    bullets: [
                      <>Com <Code>SESSION_EXPIRED</Code> ou 401, <Code>handleExpiredSession()</Code> limpa a sessão da aba e mostra de novo o login do próprio Sandbox, sem sair do backoffice.</>,
                      <>A sessão de teste fica só no <Code>sessionStorage</Code> da aba do Sandbox; o login do backoffice continua valendo nas outras abas.</>,
                      <>Ao voltar para a aba (<Code>visibilitychange</Code>/<Code>pageshow</Code>), a tela confere se o token já venceu.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            <HelpTab value="security">
              <HelpCard
                title="Mapa da segurança"
                description="Cada proteção, contra o que ela protege, em que arquivo fica e a aba com o detalhe."
                items={[
                  {
                    q: "O que protege o quê?",
                    a: <>Mexeu em um destes arquivos, confira a aba indicada e os testes automáticos:</>,
                    extra: <HelpTable head={["Proteção", "Contra o quê", "Onde fica", "Detalhe na aba"]} rows={SECURITY_ROWS} />,
                  },
                ]}
              />
              <HelpCard
                title="Proteção do banco"
                description="Quem entra, o usuário próprio das Edge Functions e a regra de cada tabela."
                items={[
                  {
                    q: "Quem acessa o quê?",
                    a: <>O cliente nunca acessa o banco direto. São três caminhos:</>,
                    extra: (
                      <HelpTable
                        head={["Quem", "Por onde entra", "O que pode no banco"]}
                        rows={[
                          [<b>Cliente, com ou sem login</b>, <>O site só chama Edge Functions. Com login, leva o token da sessão, conferido a cada chamada. Sem login, só a <Code>public-gateway</Code></>, "Nada direto: nem tabela, nem função do banco"],
                          [<b>Edge Functions, jornada do cliente</b>, <>Conexão do servidor com o usuário <Code>db_edge_worker</Code></>, "Lê, inclui e altera só as tabelas da jornada. Não apaga"],
                          [<b>Edge Functions, tarefas internas</b>, <>Chave secreta do Supabase, que só existe no servidor</>, <>Só o que sobrou para ela, sem passar pelo RLS: contas de login do backoffice, funções do rate limit e imagens do Storage. Não lê nem grava nenhuma tabela. Nunca sai do servidor</>],
                          [<b>Funcionário no backoffice</b>, <>Login SAML (Google em dev) e cadastro ativo em <Code>backoffice_users</Code></>, "Só funções do banco, que conferem cadastro, perfil, parceiros e produtos. Nenhuma tabela direto"],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "O que é o usuário db_edge_worker?",
                    a: <>É o usuário do banco criado só para as Edge Functions. Existe para não usarmos o <Code>postgres</Code>, que pode tudo. Mesmo com a senha dele, ninguém apaga dado nem chega ao cadastro do backoffice:</>,
                    bullets: [
                      <><b>Pode:</b> ler, incluir e alterar visitas, simulações, ofertas, aceites e a fila de e-mails; ler as tabelas de domínio que a jornada usa e registrar banco ou resultado novo que o parceiro mandar; chamar as funções do banco liberadas para ele.</>,
                      <><b>Não pode:</b> apagar linha, criar ou mudar tabela, nem criar usuário.</>,
                      <><b>Não enxerga:</b> cadastro e histórico de login do backoffice, e-mails já enviados, destinatários dos alertas, <Code>orchestrator_configs</Code>, Screening, rate limit nem os eventos das simulações (<Code>simulation_events</Code>). Quando a jornada precisa de algo de lá, uma função do banco devolve só o necessário. Exemplo: <Code>has_backoffice_access</Code> responde só sim ou não.</>,
                      <><b>Senha:</b> só na secret <Code>DB_POOLER_URL</Code>. Nunca no código.</>,
                      <><b>O RLS não vale para ele</b> (<Code>BYPASSRLS</Code>): a regra das tabelas depende do login do backoffice, que essa conexão não tem. Quem garante que um cliente não veja o dado de outro é a conferência do dono no código (<Code>_shared/gateKeeper.ts</Code>). Função nova que lê dado de cliente tem de conferir o dono.</>,
                      <>Nunca amplie as permissões dele para fazer uma função funcionar: crie uma função do banco que devolva só o necessário.</>,
                    ],
                  },
                  {
                    q: "Como as tabelas são protegidas?",
                    a: <>Com duas travas em todas as tabelas. A <b>permissão</b> diz quem pode tocar na tabela; o <b>RLS</b> diz que linhas essa pessoa vê. Sem permissão, nem chega no RLS:</>,
                    extra: (
                      <HelpTable
                        head={["Tabelas", "Regra do RLS", "Pelo navegador", "db_edge_worker"]}
                        rows={[
                          [<>Visitas e simulações: pessoa, ofertas, aceites, garantias, consultas e histórico (<Code>visits</Code>, <Code>visit_…</Code>, <Code>simulations</Code> e <Code>simulation_…</Code>)</>, <Code>Leitura_Staff</Code>, "Sem permissão. O backoffice vê por função do banco. Nem a chave secreta do Supabase lê ou grava", "Lê, inclui e altera"],
                          [<>Fila de e-mails (<Code>notification_outbox</Code>)</>, <Code>Leitura_Staff</Code>, "Sem permissão. O backoffice vê por função do banco. Nem a chave secreta do Supabase lê ou grava", "Lê, inclui e altera"],
                          [<>E-mails enviados e destinatários dos alertas (<Code>notifications</Code>, <Code>notification_alert_recipients</Code>)</>, <Code>Leitura_Staff</Code>, "Sem permissão. O backoffice vê por função do banco. Nem a chave secreta do Supabase lê ou grava", "Nada direto: só por função do banco"],
                          [<>Domínio: parceiros, produtos, categorias, resultados dos parceiros, etapas e status (<Code>partners</Code>, <Code>product_types</Code>, <Code>category_types</Code>, <Code>result_partner_types</Code>, <Code>stage_types</Code>, <Code>status_types</Code>)</>, <Code>Leitura_Staff</Code>, "Sem permissão. O backoffice vê por função do banco. Nem a chave secreta do Supabase lê ou grava", "Lê categorias; lê, inclui e altera resultados. Os nomes de parceiros e produtos, só por função do banco"],
                          [<>Bancos e de-para dos bancos (<Code>financial_institutions</Code>, <Code>financial_institution_partners</Code>)</>, <Code>Leitura_Staff</Code>, "Sem permissão. O backoffice vê por função do banco. Nem a chave secreta do Supabase lê ou grava", "Lê os dois; no de-para, também inclui o banco novo a associar"],
                          [<>Usuários do backoffice, histórico deles, pedidos de acesso e domínios de e-mail (<Code>backoffice_users</Code>, <Code>backoffice_user_details</Code>, <Code>backoffice_access_requests</Code>, <Code>allowed_email_domains</Code>)</>, <><Code>Sem_Acesso_Direto</Code>, nega sempre</>, "Sem permissão. Nem a chave secreta do Supabase lê ou grava direto", "Nada direto: só por função do banco"],
                          [<>Rotas (<Code>orchestrator_configs</Code>)</>, <Code>Leitura_Staff</Code>, "Sem permissão. O backoffice vê e grava por função do banco. Nem a chave secreta do Supabase lê ou grava", "Nada direto: só por função do banco"],
                          [<>Histórico de acessos ao backoffice (<Code>login_history</Code>, <Code>login_history_details</Code>)</>, <><Code>Sem_Acesso_Direto</Code>, nega sempre</>, "Sem permissão. Nem a chave secreta do Supabase lê, altera ou apaga", "Nada direto: só por função do banco"],
                          [<>Rate limit (<Code>edge_rate_limits</Code>, <Code>edge_rate_limit_blocks</Code>)</>, <><Code>Sem_Acesso_Direto</Code>, nega sempre</>, "Sem permissão. Nem a chave secreta do Supabase lê ou grava direto", "Nada direto: só por função do banco"],
                          [<>Cache de IPs e parâmetros do app (<Code>ip_geo_cache</Code>, <Code>app_settings</Code>)</>, <><Code>Sem_Acesso_Direto</Code>, nega sempre</>, "Sem permissão. O backoffice vê e grava pelas telas Cache de IPs e Parâmetros, por função do banco. Nem a chave secreta do Supabase lê ou grava", "Nada direto: só por get_ip_geo_cache e save_ip_geo_cache"],
                          ["Screening e Profissões", <><Code>Sem_Acesso_Direto</Code>, nega sempre</>, "Sem permissão. Nem a chave secreta do Supabase lê ou grava direto", "Nada direto: só por função do banco"],
                          [<>Eventos das simulações (<Code>simulation_events</Code>)</>, <><Code>Sem_Acesso_Direto</Code>, nega sempre</>, "Sem permissão. Nem a chave secreta do Supabase lê ou grava direto", "Nada direto: só pelas 3 funções do banco dela (aba Falhas)"],
                        ]}
                      />
                    ),
                    bullets: [
                      <><b>Chave pública do site</b> (<Code>anon</Code>): qualquer pessoa consegue vê-la no navegador, e tudo bem. Ela não tem permissão em nenhuma tabela nem função do banco.</>,
                      <><b>Leitura_Staff</b> é a segunda barreira: se uma tabela voltasse a ter permissão de leitura, ela só abriria com o login da empresa, o cadastro ativo e o perfil (admin, manager ou viewer).</>,
                      <><b>Ninguém lê nem grava tabela pelo navegador</b>, nem admin. Leitura e gravação são por função do banco ou Edge Function, que conferem quem pediu.</>,
                    ],
                  },
                  {
                    q: "Como as funções do banco são protegidas?",
                    a: <>Elas rodam com permissão maior que a de quem chama, por isso cada uma tem trava própria:</>,
                    bullets: [
                      <><b>Quem pode chamar:</b> a permissão de todos é retirada e só o papel que usa recebe, no mesmo arquivo que cria a função.</>,
                      <><b>Quem está chamando:</b> as do backoffice conferem cadastro, perfil, parceiros e produtos antes de devolver ou gravar.</>,
                      <><b>Caminho fixo</b> (<Code>search_path</Code>): impede que alguém troque uma tabela por outra de mesmo nome.</>,
                      <>Lista de todas, com quem executa: aba "RPCs do banco".</>,
                    ],
                  },
                  {
                    q: "O que fazer ao criar uma tabela?",
                    a: <>Tudo no mesmo arquivo que cria a tabela:</>,
                    bullets: [
                      <>Ligar o RLS e criar a política. Tabela só do servidor leva <Code>Sem_Acesso_Direto</Code>.</>,
                      <>Retirar toda permissão de <Code>anon</Code> e <Code>authenticated</Code>. O backoffice lê por função do banco.</>,
                      <>Dar ao <Code>db_edge_worker</Code> só o que a jornada usa, nunca apagar.</>,
                      <>O teste <Code>mapa-da-seguranca</Code> falha se faltar RLS ou política, ou se sobrar permissão. Passo a passo: aba "Banco de dados".</>,
                    ],
                  },
                  {
                    q: "Como o backoffice é protegido?",
                    a: <>Esconder a tela não protege: a trava está no banco e nas funções.</>,
                    bullets: [
                      <><b>Entrar:</b> login SAML da empresa. Sem cadastro ativo em <Code>backoffice_users</Code>, a pessoa é desconectada.</>,
                      <><b>Ver e gravar:</b> cada função do banco confere de novo quem é a pessoa, o perfil e os parceiros e produtos liberados para ela.</>,
                      <><b>Usuários:</b> só admin cria, muda ou desativa, pela <Code>manage-backoffice-users</Code>. Ela confere o admin e grava por função do banco, que confere de novo. O pedido de acesso de quem ainda não tem cadastro segue o mesmo caminho.</>,
                      <><b>Link "Backoffice" no menu do cliente:</b> só mostra o atalho. Não dá acesso.</>,
                    ],
                  },
                ]}
              />
              <HelpCard
                title="Login por cookie: site e API no mesmo domínio"
                description="Onde fica o login do cliente e o que muda na segurança quando o domínio é o mesmo."
                items={[
                  {
                    q: "Quando o login fica no cookie?",
                    a: <>Quando o site e a API (Supabase) têm o mesmo domínio principal. Exemplo: site em <Code>servicosfinanceiros.sbxos.com</Code> e API em <Code>api-servicosfinanceiros.sbxos.com</Code>. O site descobre sozinho (<Code>USE_COOKIE</Code>, <Code>src/services/session.ts</Code>); não há chave para ligar. Com a API em <Code>supabase.co</Code>, o login fica na aba.</>,
                    extra: (
                      <HelpTable
                        head={["", "Login na aba (domínios diferentes)", "Login por cookie (mesmo domínio)"]}
                        rows={[
                          [<b>Onde fica</b>, <><Code>sessionStorage</Code> da aba</>, <>Cookie <Code>session_token</Code></>],
                          [<b>Um script da página consegue ler?</b>, "Sim", "Não"],
                          [<b>Outra aba do mesmo navegador</b>, "Precisa entrar de novo", "Já abre logada"],
                          [<b>Outra máquina, outro navegador ou aba anônima</b>, "Sem login", "Sem login"],
                          [<b>Como vai em cada chamada</b>, <>Cabeçalho <Code>x-session-token</Code></>, "O navegador manda o cookie sozinho"],
                          [<b>"Sair"</b>, "Só naquela aba", "Em todas as abas do navegador"],
                          [<b>Validade</b>, "2 horas, ou até fechar a aba", "2 horas, ou até fechar o navegador"],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "O que protege o cookie?",
                    a: <>O navegador manda o cookie sozinho, então as travas são estas:</>,
                    bullets: [
                      <><b>HttpOnly:</b> nenhum script da página lê o login. Por isso ele também não volta no corpo da resposta de <Code>sbx-auth</Code>, <Code>sbx-auth-exchange</Code> e <Code>financial-gateway-gate</Code>.</>,
                      <><b>Secure:</b> só vai por <Code>https</Code>.</>,
                      <><b>SameSite=Lax:</b> um site de outro domínio não consegue mandar o cookie.</>,
                      <><b>Só o endereço da Wallet:</b> outro site em <Code>sbxos.com</Code> faria o navegador mandar o cookie. A função confere de que endereço a chamada saiu e só aceita o de <Code>FRONTEND_URL</Code> (<Code>isWalletOrigin</Code>, <Code>_shared/security.ts</Code>). De outro endereço, é como não ter login.</>,
                      <><b>Assinatura e validade</b> conferidas em cada chamada, como no login na aba.</>,
                      <>Quem copiar o cookie do computador do cliente consegue usá-lo até vencer. O mesmo vale para o login na aba.</>,
                    ],
                  },
                  {
                    q: "O que é a wallet-session?",
                    a: <>Como o site não lê o cookie, ele pergunta ao servidor se há alguém logado. Só é chamada no login por cookie:</>,
                    bullets: [
                      <><b>Quem está logado (GET):</b> sem login, com login falso ou vencido, responde só "não". Com login, devolve o nome, o login de usuário e se mostra o link do backoffice. São os dados que o site já lê no login na aba.</>,
                      <><b>"Sair" (POST):</b> apaga o cookie do navegador que chamou. De outro endereço, responde 403.</>,
                      <><b>Qualquer um pode chamar</b>, como as outras funções, mas sem o cookie não sai dado nenhum. Ela não recebe parâmetro: ninguém pergunta por outra pessoa.</>,
                      <><b>Nunca devolve</b> o token, o código do usuário, documento, telefone ou endereço.</>,
                    ],
                  },
                  {
                    q: "Como a aba nova abre logada?",
                    a: <>O login vale, mas a aba nova não tem visita. O <Code>orchestrator</Code> abre uma visita nova com o cadastro da última visita da própria pessoa, das últimas 24 horas (<Code>_shared/own-entity.ts</Code>).</>,
                    bullets: [
                      <>O código do usuário e o login saem do token assinado, nunca da tela, e os dois têm de bater com o cadastro gravado.</>,
                      <>Sem visita nesse prazo, a pessoa vai para o login e volta para a página.</>,
                    ],
                  },
                  {
                    q: "O que conferir ao colocar o domínio próprio na API?",
                    a: <>O cookie passa a valer sozinho assim que o site for publicado com o endereço novo da API. Antes de abrir ao público:</>,
                    bullets: [
                      <><Code>FRONTEND_URL</Code> com o endereço exato do site. Errada ou vazia, ninguém consegue ficar logado.</>,
                      <>Entrar, recarregar a página (F5) e abrir uma segunda aba: o nome aparece nas duas.</>,
                      <>Chegar pela Superbid (ponte <Code>/gate</Code>): abre logado.</>,
                      <>"Sair" numa aba e recarregar a outra: as duas sem login.</>,
                      <>Home, ofertas e SBX Pay continuam abrindo para quem não entrou.</>,
                    ],
                  },
                ]}
              />
              <HelpCard
                title="Trava de ambiente: .env nas telas e secret nas Edge Functions"
                description="Qual login da Superbid cada ambiente aceita: produção, staging ou os dois."
                items={[
                  {
                    q: "Por que existe a trava?",
                    a: <>A Superbid tem dois ambientes, <b>produção</b> e <b>staging</b> (teste), com contas separadas. As simulações são ligadas ao cliente pelo número da conta. Se produção aceitasse uma conta de teste com o mesmo número de um cliente real, essa pessoa veria as simulações dele.</>,
                  },
                  {
                    q: "São duas configurações: o que cada uma faz?",
                    a: <>Uma cuida da tela, a outra do servidor. Quem protege de verdade é a do servidor, porque dá para chamar a API sem passar pela tela.</>,
                    extra: (
                      <HelpTable
                        head={["", ".env do site (React)", "Secret das Edge Functions"]}
                        rows={[
                          [<b>Nome</b>, <Code>VITE_SBX_ENVIRONMENT</Code>, <Code>ENVIRONMENT</Code>],
                          [<b>Onde vale</b>, "Telas de login: cliente, Sandbox e Webdesk do Screening", "Criação e leitura do login, home e ofertas sem login, e Webdesk"],
                          [<b>Não existe</b>, "A tela mostra a escolha STAGE ou PRODUÇÃO", "O servidor aceita o ambiente que a tela mandar"],
                          [<><b>Existe com</b> <Code>production</Code></>, "A escolha some e a tela usa produção", "Só login de produção; o que a tela mandar não muda isso"],
                          [<b>Quando muda</b>, "Só depois de publicar o site de novo", "Na próxima chamada, sem publicar"],
                          [<b>Dev</b>, "Não preencher, para testar os dois", "Não criar"],
                          [<b>Homologação</b>, <><Code>production</Code>: o <Code>.env</Code> é o mesmo que sobe para produção</>, "Não criar"],
                          [<b>Produção</b>, <Code>production</Code>, <Code>production</Code>],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "E se só uma das duas existir, ou se forem diferentes?",
                    a: <>Vale sempre a secret: o servidor nunca aceita outro ambiente por causa da tela. Em produção, as duas têm de estar preenchidas e iguais.</>,
                    extra: (
                      <HelpTable
                        head={[".env do site", "Secret", "O que acontece"]}
                        rows={[
                          [<Code>production</Code>, <Code>production</Code>, "Certo para produção: a tela não pergunta e o servidor só aceita produção"],
                          ["Não existe", "Não existe", "Certo para dev: a tela pergunta e o servidor aceita os dois"],
                          [<Code>production</Code>, "Não existe", <>Certo para homologação. <b>Em produção, fica sem proteção:</b> a tela parece certa, mas o servidor aceita staging de quem chamar a API direto</>],
                          ["Não existe", <Code>production</Code>, "Protegido, mas a tela mostra a escolha. Quem marcar STAGE não consegue entrar"],
                          [<Code>staging</Code>, <Code>production</Code>, <><b>Ninguém entra:</b> a tela só pede staging e o servidor recusa. Home e ofertas sem login mostram produção</>],
                          [<Code>production</Code>, <Code>staging</Code>, <><b>Ninguém entra:</b> a tela só pede produção e o servidor recusa. Home e ofertas sem login mostram lotes de teste</>],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "Como o servidor aplica a trava?",
                    a: <>A regra está em <Code>_shared/sbx-environment.ts</Code> e é usada em três lugares:</>,
                    bullets: [
                      <><b>Login do cliente</b> (<Code>_shared/jwt.ts</Code>): o ambiente fica gravado no token assinado. Com a secret, o servidor não cria token de outro ambiente nem aceita um que já exista. Vale para <Code>sbx-auth</Code>, <Code>financial-gateway-gate</Code>, <Code>sbx-auth-exchange</Code> e para toda função que exige login.</>,
                      <><b>Home e ofertas sem login</b> (<Code>public-gateway</Code>): os lotes vêm só do ambiente da secret.</>,
                      <><b>Webdesk do Screening</b> (<Code>screening-financing</Code>): só aceita o login do ambiente da secret.</>,
                      <><b>Quem é recusado:</b> vindo da Superbid, cai no login da Wallet e a equipe recebe o alerta do gate. Na tela de login, vê "Não foi possível entrar com esta conta.". Com a sessão já aberta, entra de novo. O motivo fica só no log.</>,
                      <><b>Valores:</b> <Code>production</Code> ou <Code>staging</Code>, maiúsculas ou minúsculas. Outro valor (<Code>prod</Code>, <Code>stage</Code>) vale <Code>production</Code>.</>,
                      <><b>Parceiros ficam de fora:</b> o ambiente da FlowCredi vem da rota (<Code>integration_details.partner_environment</Code>).</>,
                    ],
                  },
                  {
                    q: "O domínio também decide alguma coisa?",
                    a: <>Sim, mas são outras decisões. O domínio não diz qual login é aceito, e a secret não diz onde o login fica guardado:</>,
                    extra: (
                      <HelpTable
                        head={["Decisão", "Quem decide", "Como"]}
                        rows={[
                          ["Qual ambiente da Superbid é aceito", <><Code>VITE_SBX_ENVIRONMENT</Code> e <Code>ENVIRONMENT</Code></>, "Existem ou não, e o valor. Este card"],
                          ["Onde o login do cliente fica guardado", "Domínio do site e da API", "Mesmo domínio principal: cookie. Diferentes: na aba. Card 'Login por cookie'"],
                          ["Quais sites podem chamar a Wallet", <Code>FRONTEND_URL</Code>, <>Em <Code>sbxos.com</Code>, o Lovable deixa de ser aceito. Card "Endereços autorizados"</>],
                        ]}
                      />
                    ),
                  },
                ]}
              />

              <HelpCard
                title="Endereços autorizados"
                description="Que sites podem chamar a Wallet e para onde ela pode mandar a pessoa."
                items={[
                  {
                    q: "Onde ficam as listas do site (React) e das Edge Functions?",
                    a: <>São duas listas, com funções diferentes:</>,
                    extra: (
                      <HelpTable
                        head={["Lista", "O que decide", "Quem lê"]}
                        rows={[
                          [<Code>_shared/allowed-domains.ts</Code>, "De quem a Wallet aceita chamada e para onde ela pode devolver a pessoa", "Site e Edge Functions, o mesmo arquivo"],
                          [<Code>src/lib/security-headers.ts</Code>, "O que a página pode carregar e quem pode abri-la em iframe", "Só o site"],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "Quais endereços a Wallet aceita?",
                    a: <>Os de <Code>allowed-domains.ts</Code>, com os subdomínios:</>,
                    extra: (
                      <HelpTable
                        head={["Endereço", "Onde vale"]}
                        rows={[
                          [<><Code>superbid.net</Code> e <Code>sbxos.com</Code></>, "Todos os ambientes"],
                          [<><Code>lovable.app</Code>, <Code>lovableproject.com</Code> e <Code>lovable.dev</Code></>, <>Fora de produção. Saem sozinhos quando <Code>FRONTEND_URL</Code> está em <Code>sbxos.com</Code></>],
                          [<><Code>localhost</Code> e <Code>127.0.0.1</Code></>, "Só no projeto de dev"],
                          [<>Ponte <Code>/gate</Code></>, <>O próprio site e <Code>superbid.net</Code></>],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "Onde essa lista é usada?",
                    a: <>Nos dois lados:</>,
                    bullets: [
                      <><b>Edge Functions:</b> <Code>_shared/security.ts</Code> (que site pode chamar pelo navegador e para onde a função redireciona), <Code>financial-gateway-gate</Code> (parceiro que posta na ponte) e <Code>screening-financing</Code> (volta do login da Superbid no Screening).</>,
                      <><b>Site:</b> <Code>src/config/routes.ts</Code> (ponte <Code>/gate</Code>) e <Code>financialGatewayGate.tsx</Code> (volta da página de erro).</>,
                      <>A lista só segura o navegador. Quem chama a função por fora dele para na sessão, na assinatura e no rate limit.</>,
                      <>Endereço novo: aba "Segredos", card "Domínios e rotas cadastrados".</>,
                    ],
                  },
                ]}
              />
              <HelpCard
                title="Versões das bibliotecas"
                description="Código de terceiros usado pelas Edge Functions e pelo site."
                items={[
                  {
                    q: "Por que a versão é travada?",
                    a: <>Sem número exato, a função pegaria a versão mais nova a cada publicação, sem ninguém testar. Uma versão com defeito ou adulterada entraria sozinha.</>,
                  },
                  {
                    q: "Onde ficam as versões?",
                    a: <>As das Edge Functions e as do site ficam em lugares separados:</>,
                    extra: (
                      <HelpTable
                        head={["Parte", "Onde", "Como é conferida"]}
                        rows={[
                          ["Edge Functions", <><Code>supabase/functions/_shared/deps/</Code>, um arquivo por biblioteca. Nenhuma função importa de outro lugar</>, <>Teste <Code>versoes-das-edge-functions</Code>; falhas conhecidas, à mão, em <Code>{"https://github.com/advisories"}</Code></>],
                          ["Site", <><Code>package.json</Code>, <Code>bun.lockb</Code> e <Code>package-lock.json</Code></>, <><Code>bun audit</Code> e alertas do GitHub</>],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "Como trocar uma versão?",
                    a: <>Uma biblioteca por vez, nunca com <Code>bun update</Code>, que troca todas:</>,
                    bullets: [
                      <><b>Edge Functions:</b> mude o número no arquivo da biblioteca, rode os testes e publique de novo todas as funções que a usam. Cada função leva uma cópia; sem publicar, continua na versão antiga.</>,
                      <><b>Site:</b> atualize <Code>bun.lockb</Code> e <Code>package-lock.json</Code> na mesma entrega.</>,
                      <>Conferência antes de produção: aba "Ambiente novo", item 5.1 do roteiro.</>,
                    ],
                  },
                ]}
              />
              <HelpCard
                title="Iframe e CSP"
                description="Quem pode abrir a Wallet por dentro de outro site e o que a página pode carregar."
                items={[
                  {
                    q: "O que são e o que protegem?",
                    a: <>São instruções que o servidor do site manda junto com cada página, e o navegador obedece. Protegem quem está com a Wallet aberta:</>,
                    bullets: [
                      <><b>Iframe:</b> um site falso poderia abrir a Wallet invisível por cima de um botão dele e fazer a pessoa clicar em "Solicitar análise" sem saber. Com o bloqueio, a Wallet não abre dentro de outro site.</>,
                      <><b>CSP:</b> se alguém conseguir pôr um script na nossa página, ele não roda; e a página não consegue mandar dados para um endereço fora da lista.</>,
                      <>A CSP não conserta a falha que deixou o script entrar: ela impede que ele funcione.</>,
                    ],
                  },
                  {
                    q: "Quem pode abrir a Wallet em iframe?",
                    a: <>Nenhum outro site, nem a Superbid. A Superbid chama pela ponte <Code>/gate</Code>, em aba.</>,
                    extra: (
                      <HelpTable
                        head={["Ambiente", "Quem pode"]}
                        rows={[
                          ["Produção", "Ninguém além do próprio site"],
                          ["Homologação e dev", "O próprio site e o editor do Lovable, para a prévia funcionar"],
                          [<>Resposta do POST na ponte <Code>/gate</Code></>, "Ninguém, em nenhum ambiente"],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "O que a página pode carregar?",
                    a: <>Só o que está em <Code>src/lib/security-headers.ts</Code>, a lista única. O resto o navegador bloqueia:</>,
                    extra: (
                      <HelpTable
                        head={["O quê", "De onde"]}
                        rows={[
                          ["Scripts", "Do próprio site. Script escrito dentro da página só com o código do pedido (nonce), que muda a cada página"],
                          ["Estilos e fontes", "Do próprio site"],
                          ["Imagens", <>Do site, do Supabase do ambiente (logos) e de <Code>ms.sbwebservices.net</Code> (fotos dos lotes)</>],
                          ["Chamadas do navegador", <>Site, Supabase do ambiente, FlowCredi (texto dos termos) e o login da Superbid usado no Sandbox. ViaCEP e IBGE não: quem os consulta é a <Code>address-query</Code></>],
                          ["Envio de formulário", "Site e Supabase do ambiente (Sandbox)"],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "Como incluir um endereço novo?",
                    a: <>Só quando o <b>navegador</b> chama o endereço. Chamada feita por Edge Function não entra na lista.</>,
                    bullets: [
                      <>Prefira a Edge Function: não abre a lista e não expõe a chamada.</>,
                      <>Se tiver de ser no navegador (por exemplo, os termos de outro parceiro em <Code>consent_configs</Code>), inclua o endereço exato em <Code>src/lib/security-headers.ts</Code>, no teste <Code>cabecalhos-de-seguranca</Code> e na tabela acima.</>,
                      <>Publique o site e rode o teste do Sandbox (última pergunta).</>,
                      <>Nunca libere <Code>*</Code>, <Code>https:</Code>, <Code>'unsafe-inline'</Code> em script nem <Code>'unsafe-eval'</Code>.</>,
                    ],
                  },
                  {
                    q: "Uma imagem ou chamada não carrega. É a CSP?",
                    a: <>Abra o console do navegador (F12). Se for, aparece <Code>Content Security Policy</Code> com o endereço recusado:</>,
                    bullets: [
                      <>O endereço é nosso ou de um parceiro: falta na lista. Inclua como na pergunta anterior.</>,
                      <>O endereço é desconhecido: não libere. Pode ser uma extensão do navegador da pessoa ou uma tentativa de ataque.</>,
                    ],
                  },
                  {
                    q: "Como testar?",
                    a: <>No fim do Sandbox (<Code>/backoffice/sandbox</Code>), "Testar proteção das páginas". Não precisa do login da Superbid e vale para o ambiente aberto:</>,
                    bullets: [
                      <><b>Tem de passar:</b> Supabase, termos da FlowCredi e foto de lote.</>,
                      <><b>Tem de falhar:</b> script plantado, script de outro site, evento no HTML, imagem de fora, envio de dados para fora e a Wallet em iframe.</>,
                      <>No iframe, o teste confere a regra que o servidor mandou. A prova completa precisa de um segundo site: uma página de outro endereço com <Code>{"<iframe src=\"https://<domínio do front>/produtos\">"}</Code> tem de mostrar o quadro em branco.</>,
                      <>O console mostra os bloqueios do próprio teste: é o esperado.</>,
                      <>No servidor de desenvolvimento (<Code>vite dev</Code>) os cabeçalhos não saem, e o que deveria falhar aparece como "Errado". Teste no site publicado.</>,
                      <>Os testes automáticos conferem o texto da regra; só o navegador prova o bloqueio. Rode os dois.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            {/* ================================================================ */}
            {/* LOGIN E SESSÃO                                                   */}
            {/* ================================================================ */}
            <HelpTab value="auth">
              <HelpCard
                title="Login do cliente e sessão"
                description="O sistema não guarda sessão em tabela: o token assinado é a prova de que a pessoa entrou."
                items={[
                  {
                    q: "Como funciona o login do cliente, do começo ao fim?",
                    a: <>Do formulário até cada chamada seguinte:</>,
                    bullets: [
                      <><b>1. Login na Superbid:</b> a <Code>sbx-auth</Code> envia usuário e senha ao OAuth da Superbid (<Code>/account/oauth/token</Code>). O token que volta é da Superbid e só prova que o login bateu.</>,
                      <><b>2. Nosso token de sessão:</b> a função monta o perfil e chama <Code>generateSessionToken()</Code> (<Code>_shared/jwt.ts</Code>), que assina com HS256 e o segredo <Code>SIGNING_SECRET</Code> os dados <Code>{"{ typ: 'session', environment, userId, userName, login, backofficeAccess? }"}</Code>. Vale 2 horas (<Code>7200s</Code>).</>,
                      <><b>3. Ambiente lacrado:</b> o <Code>environment</Code> (staging ou production) vai dentro da assinatura. Mudar o ambiente por fora invalida o token. Em produção, a secret <Code>ENVIRONMENT</Code> só deixa criar e usar token de produção (aba Segurança, card "Trava de ambiente").</>,
                      <><b>4. Onde o token fica:</b> em produção, quando site e API estão no mesmo domínio (<Code>isSameSite()</Code> em <Code>src/services/session.ts</Code>), vai num cookie <b>HttpOnly</b>, que o JavaScript não lê (detalhe: aba "Segurança", card "Login por cookie"). Fora disso (dev, preview do Lovable), fica no <Code>sessionStorage</Code> da aba e vai no header <Code>x-session-token</Code>.</>,
                      <><b>5. Conferência em cada chamada:</b> <Code>_shared/auth.ts</Code> lê o token (<Code>x-session-token</Code>, depois <Code>Authorization: Bearer</Code>, depois o cookie, só em chamada do endereço da Wallet) e <Code>verifySessionToken()</Code> confere a assinatura e a validade em memória, sem consultar o banco.</>,
                      <><b>Chave pública não é sessão:</b> toda chamada leva a chave pública do projeto em <Code>Authorization</Code>. A <Code>_shared/auth.ts</Code> a reconhece (JWT com <Code>role: "anon"</Code> ou chave <Code>sb_publishable_</Code>) e ignora. Sem sessão, a resposta é <Code>UNAUTHORIZED</Code> (sem login), não <Code>SESSION_EXPIRED</Code>.</>,
                      <>A antiga tabela <Code>session_tokens</Code> não existe mais; o tipo dela em <Code>src/integrations/supabase/types.ts</Code> é só resto de geração antiga.</>,
                    ],
                  },
                  {
                    q: "O que acontece quando a sessão vence ou a pessoa não está logada?",
                    a: <>Quem trata é <Code>_shared/session-guard.ts</Code>, chamado pelo <Code>withSecurity</Code> antes da função rodar:</>,
                    bullets: [
                      <>Responde 401 com <Code>fallback_url</Code>: a URL do login com o destino assinado (<Code>handoff_token</Code>), que leva a visita, o update, a página de volta e a origem. O token é assinado com <Code>signSigninParameters</Code> (<Code>_shared/s2s.ts</Code>) e vale 15 minutos.</>,
                      <>Sessão vencida (<Code>SESSION_EXPIRED</Code>): a URL leva também <Code>reason=session_expired</Code> e o login mostra "Sua sessão expirou". Sem login (<Code>UNAUTHORIZED</Code>): o login abre sem esse aviso.</>,
                      <>No login, a <Code>sbx-auth</Code> lê o destino assinado e volta exatamente para onde a pessoa estava (detalhes na aba "Páginas sem login").</>,
                      <><b>Clique de navegação (<Code>VISIT</Code>):</b> botões de ofertas e da conta na home, logo, Início, Voltar e o "voltar" do navegador. A página de volta é o destino do clique (<Code>target_url</Code>), não a página de onde a pessoa clicou: com a sessão vencida, quem clicou em "Ver carros financiados" na home entra de novo e cai nas ofertas de carros. Só vale para caminho interno de outra página; com o mesmo caminho (ex.: a abertura da home), fica a origem, com a URL completa (ex.: <Code>?secao=</Code>).</>,
                      <><b>Ação pedida (<Code>CONSULT</Code>):</b> "Simular" e botões com cadeado. O destino leva a ação, e a <Code>sbx-auth</Code> a refaz depois do login: a pessoa vai direto para a simulação ou o formulário.</>,
                      <><b>Link direto sem visita, já logado:</b> página aberta sem <Code>visit_id</Code> na URL (link colado, favorito) com o login de outra aba. Só o login cria visita nova, então o orquestrador responde <Code>PROFILE_UNAVAILABLE</Code>. A tela pede o login com o destino assinado da própria página (<Code>callPublicSignin</Code>, o mesmo do "Entrar"), apaga a sessão e abre o login; depois dele, a pessoa volta para a página que abriu. Vale para as páginas de <Code>/produtos</Code> e para a <Code>/sbxpay</Code>. Sessão vencida ou ausente também apaga a sessão e abre o login, nas duas (<Code>needsLogin</Code>, em <Code>gateway.ts</Code>). Queda de rede, tempo esgotado ou erro do servidor não: o login continua e a página abre; a visita é pedida de novo na próxima abertura. Atualizar (F5) uma página que já tem <Code>visit_id</Code> mantém o login. No modo de desenvolvimento (o <Code>preview--</Code> do Lovable e o DEV) o React roda a abertura da tela duas vezes; a <Code>/produtos</Code> trata o <Code>PROFILE_UNAVAILABLE</Code> da rodada descartada. Teste que precisa valer como produção: usar o site publicado, sem <Code>preview--</Code>.</>,
                    ],
                  },
                  {
                    q: "Existem outros tokens além do de sessão?",
                    a: <>Sim, todos curtos e com uso restrito:</>,
                    bullets: [
                      <><b>Token de troca entre domínios:</b> <Code>generateExchangeToken()</Code> (<Code>typ: "exchange"</Code>, 60 segundos) leva a pessoa da ponte para o site. Vai no fragmento da URL (<Code>#xt=</Code>), que não chega ao servidor nem aos logs, e é resgatado por <Code>useHandoffRedeem.ts</Code>. Leva o hash do navegador (<Code>uah</Code>): aberto em outro navegador, é recusado (<Code>EXCHANGE_HIJACK_DETECTED</Code>).</>,
                      <><b>Perfil assinado entre funções:</b> depois do login, a <Code>sbx-auth</Code> assina o perfil com <Code>signS2SEntity()</Code> (1 minuto) e manda para o orquestrador (<Code>s2s_signed_entity</Code>), que confere com <Code>verifyS2SEntity()</Code> e <Code>assertS2SEntity()</Code>.</>,
                      <><b>Destino do login:</b> o <Code>handoff_token</Code> (15 minutos), descrito na pergunta anterior.</>,
                      <><b>Assinatura da visita anônima:</b> <Code>visit_sig</Code> (aba "Páginas sem login").</>,
                      <><Code>_shared/s2s.ts</Code> não sobe sem <Code>SIGNING_SECRET</Code>: prefere derrubar a função a assinar sem segredo.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Login do backoffice"
                description="Separado do login do cliente: é o Google Workspace, pelo Supabase Auth."
                items={[
                  {
                    q: "Como um funcionário entra no backoffice?",
                    a: <>Em três etapas, em <Code>src/integrations/auth/AuthContext.tsx</Code>:</>,
                    bullets: [
                      <><b>1. Google:</b> <Code>signInWithGoogle()</Code> chama <Code>supabase.auth.signInWithOAuth({"{ provider: 'google' }"})</Code>. Quem guarda a sessão é o Supabase Auth.</>,
                      <><b>2. Autorização:</b> <Code>validateUserAccess()</Code> chama a RPC <Code>get_backoffice_session()</Code>, que lê o e-mail do próprio token (<Code>auth.jwt()</Code>), busca em <Code>backoffice_users</Code> e devolve o perfil (cargo, parceiros e produtos) ou o erro (<Code>user_does_not_exist</Code>/<Code>user_inactive</Code>).</>,
                      <><b>3. Sem acesso direto à tabela:</b> a tela nunca lê <Code>backoffice_users</Code> direto; só pela RPC.</>,
                      <>E-mail do Google que não está (ou está inativo) em <Code>backoffice_users</Code> é deslogado e vê a mensagem de erro.</>,
                    ],
                  },
                  {
                    q: "O que a pessoa precisa para entrar?",
                    a: <>São dois passos, e um não substitui o outro. Valem para o backoffice e para tudo o que fica atrás dele, inclusive o Screening:</>,
                    bullets: [
                      <><b>Grupo Wallet Produtos:</b> criado pela Segurança da Informação para liberar o acesso. A inclusão é pedida pelo <b>formulário de CDA</b> (Controle de Acesso da SBX). O login é pelo Google (SAML).</>,
                      <><b>Cadastro no app:</b> menu Segurança › Usuários (<Code>/backoffice/users</Code>), com perfil e permissões. Para o Screening, também o cadastro em Screening › Usuários.</>,
                      <><b>Quem cadastrou e quem alterou:</b> o banco guarda o e-mail de quem cadastrou (<Code>created_by</Code>) e de quem salvou por último (<Code>updated_by</Code>) em Usuários, Domínios e Screening › Usuários. Vazio em <Code>created_by</Code>: cadastro antigo, sem esse registro.</>,
                      <><b>Primeiro administrador:</b> num ambiente novo, o <Code>supabase/seed.sql</Code> já cria Cesar Costa como administrador do backoffice (todos os parceiros e produtos) e do Screening. É essa pessoa que cadastra as demais, e o login dela também depende do grupo Wallet Produtos.</>,
                      <><b>Só no grupo:</b> a pessoa passa pelo Google, mas o app recusa. <b>Só no cadastro:</b> o acesso não é liberado.</>,
                      <>As telas de usuários e os e-mails de acesso já trazem esse aviso.</>,
                    ],
                  },
                  {
                    q: "Por que a validação não se repete a cada troca de tela?",
                    a: <>O <Code>AuthProvider</Code> é montado uma vez no layout <Code>backoffice.lazy.tsx</Code>; trocar de tela troca só o conteúdo interno. Além disso:</>,
                    bullets: [
                      <><Code>sessionStorage['auth_validated_once']</Code> marca que a aba já validou.</>,
                      <><Code>backofficeUserRef</Code>: se o e-mail é o mesmo e a aba já validou, só atualiza o token renovado.</>,
                      <>A tela de carregamento só aparece na primeira validação; ao voltar para a aba, a tela continua montada.</>,
                      <>É isso que separa, na auditoria, um <Code>login</Code> de um <Code>refresh</Code>.</>,
                    ],
                  },
                  {
                    q: "Como funciona a auditoria de acesso?",
                    a: <>Cada evento vira uma linha em <Code>login_history</Code>, pela RPC <Code>log_access_event</Code>:</>,
                    bullets: [
                      <><b>Login e refresh</b> (com sucesso ou não): em <Code>validateUserAccess()</Code>, uma vez por validação.</>,
                      <><b>Logout:</b> em <Code>signOut()</Code>, antes de encerrar a sessão.</>,
                      <><b>Troca de tela</b> (<Code>page_view</Code>): efeito próprio em <Code>backoffice.lazy.tsx</Code>, ligado só ao endereço da tela, que chama <Code>logLoginHistoryEvent()</Code> (<Code>src/lib/login-history.ts</Code>). Ignora <Code>/backoffice/login</Code> e não registra a mesma tela duas vezes.</>,
                      <>A RPC identifica a pessoa por <Code>auth.email()</Code>; a tela nunca manda e-mail.</>,
                      <>Detalhes (eventos aceitos, limite de chamadas, aparelho e sistema) na aba "Banco de dados".</>,
                    ],
                  },
                  {
                    q: "Que cuidado ter com supabase.rpc(...)?",
                    a: <><Code>supabase.rpc(...)</Code> devolve um objeto que só tem <Code>.then()</Code>, não uma Promise completa. Chamar <Code>.catch()</Code> nele quebra na hora e já travou o backoffice em carregamento infinito.</>,
                    bullets: [
                      <>Use <Code>{"supabase.rpc(...).then(({ error }) => { if (error) console.error(error); })"}</Code>.</>,
                      <><Code>supabase.functions.invoke(...)</Code> e <Code>fetch()</Code> devolvem Promise de verdade e aceitam <Code>.catch()</Code>.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Link do backoffice no hub"
                description="Como um funcionário vê o link Backoffice no menu do avatar."
                items={[
                  {
                    q: "Como o link aparece?",
                    a: <>O admin cadastra o login da Superbid do funcionário em Backoffice › Usuários (<Code>backoffice_users.sbx_login</Code>). No login do hub:</>,
                    bullets: [
                      <>As funções que emitem a sessão (<Code>sbx-auth</Code>, <Code>sbx-auth-exchange</Code>, <Code>financial-gateway-gate</Code>) chamam <Code>hasBackofficeAccess(login)</Code> (<Code>_shared/backoffice-access.ts</Code>).</>,
                      <>Ela usa a função do banco <Code>has_backoffice_access(login)</Code>, que devolve só sim ou não para usuário ativo.</>,
                      <>Com sim, o token leva <Code>backofficeAccess: true</Code> e o <Code>PanelHeader</Code> mostra o link.</>,
                      <>A marca não dá acesso a nada: o backoffice continua exigindo o login próprio. Mudança no cadastro vale no próximo login.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            {/* ================================================================ */}
            {/* PÁGINAS SEM LOGIN                                                */}
            {/* ================================================================ */}
            <HelpTab value="public">
              <HelpCard
                title="Home, ofertas e /sbxpay sem login"
                description="A pessoa navega sem entrar; o login só é pedido quando ela escolhe um produto ou simula."
                items={[
                  {
                    q: "O que abre sem login?",
                    a: <>A home <Code>/produtos</Code>, a lista <Code>/produtos/ofertas</Code> e a página <Code>/sbxpay</Code>. As jornadas (formulários de simulação) continuam exigindo login.</>,
                    bullets: [
                      <>O layout <Code>produtos.lazy.tsx</Code> libera só essas duas páginas sem sessão (<Code>isPublicPath</Code>); as outras vão para o login.</>,
                      <>No cabeçalho sem login: sol/lua, "Entrar" e "ou abrir conta" (cadastro na Superbid, em outra aba). No celular, Tema e "Entrar" ficam na barra de baixo.</>,
                      <>Na home: o estado dos botões vem da <Code>public-gateway</Code>; botões que levam direto ao formulário (empréstimos e seguros) mostram cadeado; o botão da conta vira "Consultar ou abrir conta".</>,
                      <>Na lista: cadeado no "Simular".</>,
                    ],
                  },
                  {
                    q: "O que é a Edge Function public-gateway?",
                    a: <>A porta das páginas sem login (<Code>supabase/functions/public-gateway/index.ts</Code>), registrada como <Code>authMode: 'public'</Code> com limite de 30 chamadas por minuto por IP. Não lê nem devolve dado de cliente:</>,
                    bullets: [
                      <><Code>GET ?action=home</Code>: estado dos botões da home (mesmo cálculo da <Code>orchestrator-configs</Code>, em <Code>_shared/home-products.ts</Code>).</>,
                      <><Code>GET ?action=offers</Code>: lotes da lista (mesma consulta da <Code>sbx-offer-query</Code>, em <Code>_shared/offer-query.ts</Code>), no máximo 60 por página.</>,
                      <><Code>POST ?action=visit</Code>: grava a visita anônima (abaixo).</>,
                      <><Code>POST ?action=signin</Code>: devolve a URL do login com o destino assinado da página atual (botão "Entrar").</>,
                      <>Banco só pelo <Code>db_edge_worker</Code>: as rotas vêm das funções <Code>get_home_routes</Code> e <Code>get_offer_search_routes</Code>, e as visitas são gravadas direto. A chave secreta do Supabase só entra no alerta à equipe.</>,
                    ],
                  },
                  {
                    q: "Como a visita sem login é gravada?",
                    a: <>Ao abrir uma página pública sem <Code>visit_id</Code> válido, a tela chama <Code>callPublicVisit</Code>:</>,
                    bullets: [
                      <>A função grava <Code>visits</Code> e <Code>visit_updates</Code> com <Code>action_description = 'PUBLIC_VISIT'</Code>, as UTMs da URL (ex.: banner da Superbid), IP (<Code>cf-connecting-ip</Code>) e navegador.</>,
                      <>A URL fica com <Code>visit_id</Code> e <Code>visit_update_id</Code> no início e sem as UTMs (<Code>visitSearch</Code>), que já estão gravadas na visita. Também sai o <Code>redirect_uri</Code>, que só vale na URL do login.</>,
                      <>Logo, "Voltar" e botões da home continuam a mesma visita.</>,
                    ],
                  },
                  {
                    q: "O que aparece enquanto a home carrega (prévia)?",
                    a: <>Até chegar o estado dos botões, a home mostra uma prévia (<Code>preview</Code> em <Code>produtos.index.lazy.tsx</Code>). O layout <Code>produtos.lazy.tsx</Code> já abre a home direto, sem a tela de carregamento:</>,
                    bullets: [
                      <>No HTML do servidor (o que o Google lê) e no 1º desenho do navegador: as seções de <Code>PREVIEW_SECTIONS</Code> (Cartão, Veículos, Imóveis, Empréstimos e Seguros), lista fixa, sem consulta ao banco. Seção oculta no banco sai quando o estado chega.</>,
                      <>Textos e etiquetas em cinza piscando devagar (desligado com "reduzir movimento" do sistema) e os botões como blocos cinza (<Code>PreviewButton</Code>). O menu do cabeçalho fica sem links.</>,
                      <>A rolagem vai só até o fim da seção Cartão; abaixo disso aparece "Carregando produtos…". Com <Code>?secao=</Code> na URL não trava.</>,
                      <>Dura até a resposta chegar, sem limite de tempo. Com erro na busca: página normal, com os botões desabilitados.</>,
                    ],
                  },
                  {
                    q: "Como a visita anônima é protegida contra quem copia o link?",
                    a: <>Com a assinatura da visita (<Code>visit_sig</Code>), em <Code>_shared/visit-signature.ts</Code>:</>,
                    bullets: [
                      <>Ao abrir a visita, o servidor assina o <Code>visit_id</Code> (HMAC-SHA256 com <Code>SIGNING_SECRET</Code> e o prefixo <Code>visit:</Code>, 22 caracteres) e devolve a assinatura só no corpo da resposta.</>,
                      <>A tela guarda a assinatura no <Code>sessionStorage</Code> da aba (<Code>saveVisitSignature</Code>/<Code>visitSignatureFor</Code> em <Code>gateway.ts</Code>). Ela nunca vai na URL.</>,
                      <>Só com a assinatura a visita continua (<Code>action=visit</Code>) ou vai para o login (<Code>action=signin</Code>, "Simular").</>,
                      <>Link copiado (mesmo inteiro), colado em outra aba ou aberto em outro navegador não tem a assinatura: abre uma visita nova e a visita original fica intocada.</>,
                      <>A assinatura não tem prazo próprio: some ao fechar a aba. "Duplicar guia" no Chrome copia o <Code>sessionStorage</Code> e continua a visita (mesma pessoa, mesmo navegador).</>,
                    ],
                  },
                  {
                    q: "O que acontece no login a partir de uma página sem login?",
                    a: <>A pessoa volta para a mesma página, com a mesma visita, agora com ela como dona:</>,
                    bullets: [
                      <><b>"Entrar" do cabeçalho:</b> <Code>callPublicSignin</Code> pede à <Code>public-gateway</Code> o login com o destino assinado da página atual. Os ids da visita só entram se a assinatura conferir e a visita não tiver dono.</>,
                      <><b>Página que exige login (Minhas simulações), aberta sem sessão</b> por link ou pela ponte <Code>/gate</Code> sem token: <Code>produtos.lazy.tsx</Code> pede o login com o destino assinado, com o <Code>flow</Code> e as UTMs. Depois de entrar, a pessoa cai no mesmo produto e a visita é gravada com as UTMs. Quem sai da conta nessa página vai para o login simples.</>,
                      <><b>"Simular" ou botão com cadeado:</b> o servidor responde sem sessão (<Code>UNAUTHORIZED</Code>) com o destino assinado; a página de volta leva a assinatura da visita (só no destino, não na barra do navegador).</>,
                      <><b>No login (<Code>sbx-auth</Code>):</b> confere o dono da visita do destino. Visita do próprio cliente: mantém. Visita sem dono e com a assinatura certa: o orquestrador grava o cliente como dono. Sem assinatura ou inexistente: abre uma visita nova. De outra pessoa: descarta e vai para a home. A assinatura sai do destino antes de seguir.</>,
                      <>Um dono por visita: índice único <Code>visit_entities_visit_id_key</Code>, e o orquestrador grava com <Code>ON CONFLICT (visit_id) DO NOTHING</Code>.</>,
                      <>A gravação do dono é feita antes de o login responder (<Code>orchestrator</Code> v3.1.3). Assim a próxima chamada da tela já encontra a visita como do cliente.</>,
                    ],
                  },
                  {
                    q: "Como a simulação continua depois do login?",
                    a: <>O destino assinado do login leva a ação pedida, e o <Code>sbx-auth</Code> a refaz depois de entrar:</>,
                    bullets: [
                      <>No "Simular" da lista ou num produto da home sem sessão, o <Code>session-guard</Code> assina no destino a ação (<Code>CONSULT</Code>), o lote, o produto e as UTMs do clique. Na ponte <Code>/gate</Code> (token ausente, vencido ou inválido), a <Code>financial-gateway-gate</Code> assina o mesmo.</>,
                      <>Depois do login, o <Code>sbx-auth</Code> refaz o <Code>CONSULT</Code> no orquestrador, que decide a rota: a pessoa vai direto para a simulação ou o formulário, sem passar pela lista, com a mesma visita.</>,
                      <>Se o <Code>CONSULT</Code> falhar (ex.: lote que a Superbid não acha mais), o login vale e a pessoa vai para <Code>/financialGatewayGate</Code> com o código do erro, que volta para a página de origem.</>,
                      <>Link de uma simulação aberto sem login: a página pede o login com o destino assinado e, depois de entrar, volta para a simulação se a visita for de quem entrou; de outra pessoa, vai para a home.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            {/* ================================================================ */}
            {/* EDGE FUNCTIONS                                                   */}
            {/* ================================================================ */}
            <HelpTab value="edge">
              <HelpCard
                title="Proteção de cada Edge Function: registry.ts e server.ts"
                description="Cada função declara como é autenticada, e o wrapper aplica isso antes de ela rodar."
                items={[
                  {
                    q: "Como o registry.ts evita função sem proteção?",
                    a: <><Code>_shared/registry.ts</Code> é a lista (<Code>FUNCTION_CONFIGS</Code>) de como cada função é autenticada, com limite de chamadas e métodos aceitos. O <Code>withSecurity</Code> (<Code>_shared/server.ts</Code>) aplica:</>,
                    bullets: [
                      <>Função fora da lista: bloqueada com 500 antes de rodar. Esquecer de registrar quebra a função em vez de deixá-la aberta.</>,
                      <><Code>authMode</Code> é obrigatório: o TypeScript não compila uma função nova sem ele.</>,
                    ],
                  },
                  {
                    q: "Quais tipos de autenticação existem?",
                    a: <>Cada <Code>authMode.type</Code> cobre um caso real:</>,
                    bullets: [
                      <><Code>session</Code>: cliente logado, pelo token de sessão. Ex.: <Code>orchestrator</Code>, <Code>sbx-offer</Code>, <Code>sbx-offer-query</Code>, <Code>sbx-simulation-query</Code>, <Code>profession-query</Code>, <Code>address-query</Code>.</>,
                      <><Code>secret</Code>: outra função com segredo fixo no próprio ambiente. Hoje nenhuma função usa.</>,
                      <><Code>hmac</Code>: chamador que não pode guardar segredo em texto (job do <Code>pg_cron</Code>). Ex.: <Code>notification-dispatcher</Code>, <Code>log-access</Code>. Também a <Code>notification-gateway</Code>, chamada só pela <Code>notification-dispatcher</Code> com assinatura <Code>notify:</Code> do <Code>SIGNING_SECRET</Code> sobre a hora e o corpo, conferida no próprio handler.</>,
                      <><Code>sbx-access-token</Code>: recebe o token da Superbid e emite a nossa sessão. Ex.: <Code>sbx-auth</Code>, <Code>financial-gateway-gate</Code>.</>,
                      <><Code>staff-google-auth</Code>: funcionário do backoffice pelo Google. Ex.: <Code>manage-backoffice-users</Code>.</>,
                      <><Code>public</Code>: sem credencial, com o motivo (<Code>reason</Code>) escrito. Ex.: <Code>public-gateway</Code>.</>,
                      <><Code>custom</Code>: mecanismo único de uma função só, também com <Code>reason</Code>. Ex.: <Code>wallet-session</Code>.</>,
                      <><Code>enforcement</Code> diz quem confere: <Code>wrapper</Code> (o <Code>withSecurity</Code>, preferido) ou <Code>manual</Code> (o próprio <Code>index.ts</Code>).</>,
                    ],
                  },
                  {
                    q: "O que fica em _shared?",
                    a: <>Código usado por várias funções:</>,
                    bullets: [
                      <><Code>server.ts</Code> (CORS e <Code>withSecurity</Code>), <Code>registry.ts</Code>, <Code>session-guard.ts</Code> (sessão e destino do login), <Code>rate-limit.ts</Code>.</>,
                      <><Code>jwt.ts</Code> e <Code>auth.ts</Code> (emitir e conferir a sessão), <Code>s2s.ts</Code> (tokens entre funções e destino do login), <Code>visit-signature.ts</Code> (assinatura da visita anônima).</>,
                      <><Code>gateKeeper.ts</Code> e <Code>hydrate-data.ts</Code> (quem pode acessar o quê), <Code>db.ts</Code> (conexão com o banco), <Code>logger.ts</Code>.</>,
                      <><Code>notification-hydrate-data.ts</Code> (lê a fila de e-mails e os destinatários dos alertas) e <Code>notification-persist-data.ts</Code> (grava a fila e arquiva o que foi enviado).</>,
                      <><Code>partner-product-names.ts</Code> (nomes de parceiros e produtos, pela função <Code>get_partner_product_names</Code>: pedidos de acesso e e-mails de alerta).</>,
                      <><Code>simulation-events.ts</Code> (registro das etapas das simulações e dos avisos dos parceiros; aba Falhas).</>,
                      <><Code>home-products.ts</Code> e <Code>offer-query.ts</Code> (botões da home e consulta de lotes, usados com e sem login).</>,
                      <><Code>own-entity.ts</Code> (cadastro da própria pessoa, lido da última visita dela: aba nova já logada e PF ou PJ na home).</>,
                      <><Code>deps/</Code> (bibliotecas externas, um arquivo por biblioteca, com a versão exata): <Code>supabase.ts</Code>, <Code>http.ts</Code>, <Code>jose.ts</Code>, <Code>postgres.ts</Code>, <Code>nodemailer.ts</Code> e <Code>encoding.ts</Code>. As funções importam daqui, nunca do endereço externo; o teste <Code>versoes-das-edge-functions</Code> confere.</>,
                      <>Mudou um arquivo de <Code>_shared</Code>: publique de novo as funções que o usam.</>,
                    ],
                  },
                  {
                    q: "Como o IP do cliente é obtido?",
                    a: <>Regra SBXW-17, igual nas funções e no banco:</>,
                    bullets: [
                      <>Primeiro <Code>cf-connecting-ip</Code>, definido pela Cloudflare, que o navegador não consegue forjar.</>,
                      <>Entre funções, o IP vai assinado (<Code>_shared/client-ip.ts</Code>: <Code>x-client-ip</Code> e <Code>x-client-ip-sig</Code>); sem assinatura válida, é ignorado.</>,
                      <><Code>x-forwarded-for</Code> e <Code>x-real-ip</Code> só valem como reserva.</>,
                    ],
                  },
                  {
                    q: "Como o CORS e as comparações de segredo são protegidos?",
                    a: <>Em <Code>_shared/security.ts</Code> e <Code>server.ts</Code>:</>,
                    bullets: [
                      <><Code>getSafeCorsOrigin()</Code> nunca usa <Code>*</Code>: confere o <Code>Origin</Code> contra a lista única de domínios (<Code>_shared/allowed-domains.ts</Code>: <Code>superbid.net</Code> e <Code>sbxos.com</Code>, o domínio de produção da Wallet; Lovable só fora de produção; localhost só no projeto de dev) e devolve a origem exata. Origem desconhecida, <Code>"null"</Code> ou ausente recebe vazio e o navegador bloqueia.</>,
                      <><Code>getSafeRedirectUrl()</Code> reduz a caminho interno qualquer endereço de fora da lista (evita redirecionamento para site externo).</>,
                      <>Segredos e assinaturas são comparados com <Code>safeCompare()</Code>, em tempo constante, para o tempo de resposta não revelar a chave.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            {/* ================================================================ */}
            {/* GRAVAÇÃO E PROTEÇÃO DOS DADOS                                    */}
            {/* ================================================================ */}
            <HelpTab value="rate-limit">
              <HelpCard
                title="Como funciona o rate limit"
                description="Limite de chamadas por IP em cada Edge Function, para segurar robôs e quem tenta fraudar."
                items={[
                  {
                    q: "Como o limite é contado?",
                    a: <>O <Code>withSecurity</Code> (<Code>_shared/server.ts</Code>) confere o limite antes de a função rodar, em toda chamada:</>,
                    bullets: [
                      <>A contagem é por função e por IP: a chave é <Code>{"<função>:<IP>"}</Code>. O IP é o assinado pela função que chamou (<Code>_shared/client-ip.ts</Code>); sem ele, <Code>cf-connecting-ip</Code>, <Code>x-forwarded-for</Code> ou <Code>x-real-ip</Code>.</>,
                      <>O contador fica no banco: RPC <Code>check_rate_limit</Code> e tabela <Code>edge_rate_limits</Code>, uma linha por função e IP, zerada a cada janela (<Code>_shared/rate-limit.ts</Code>). Ninguém acessa as tabelas direto, nem a chave secreta do Supabase: ela só executa as funções do banco.</>,
                      <>Passou do limite na janela: a chamada é barrada e a função não roda.</>,
                      <>Se o contador não responder em 10 segundos ou der erro, a chamada também é recusada (503). Nunca libera sem contar.</>,
                    ],
                    extra: <HelpTable head={["Edge Function", "Limite por IP", "Quem chama"]} rows={RATE_LIMIT_ROWS} />,
                  },
                  {
                    q: "O que fica gravado e quem é avisado?",
                    a: <>Só as chamadas barradas, nunca as liberadas:</>,
                    bullets: [
                      <><Code>edge_rate_limit_blocks</Code>: uma linha por função, IP e janela estourada, com quantas vezes bateu. Aparece no menu Segurança → Rate limit (<Code>/backoffice/rate-limit</Code>), só admin.</>,
                      <>Alerta por e-mail, por função e IP, para o grupo Segurança: no <b>1º bloqueio</b> e de novo em <b>10</b> ("continua tentando"), <b>50</b> ("insistência alta") e <b>200</b> ("possível ataque") bloqueios na última hora (RPC <Code>count_rate_limit_blocks</Code>). Cada degrau sai no máximo uma vez por hora (RPC <Code>claim_rate_limit_alert</Code>), então são até 4 e-mails por hora.</>,
                      <>O e-mail diz quem tentou. Com login: e-mail e login mascarados e o código do usuário na Superbid. Na tela de login: o que foi digitado, mascarado (CPF e CNPJ não vão). Sem login: as contas que usaram aquele IP em 24 h.</>,
                      <>Traz também o que a pessoa fazia, a visita, a simulação, a oferta, o IP, a cidade, o navegador e o total de bloqueios da hora. O que não existir não aparece.</>,
                      <>O limite não pega quem troca de IP nem quem fica dentro do limite: esses casos não geram bloqueio nem alerta.</>,
                      <>O job <Code>edge_rate_limits_cleanup</Code> apaga os contadores com mais de 1 dia e os bloqueios com mais de 90 dias.</>,
                      <><b>Mudar um limite:</b> Configuração › Parâmetros, quadro Rate limit (de 1 a 300 por minuto), sem publicar nada. A <Code>check_rate_limit</Code> lê o valor pela <Code>rate_limit_max</Code>; sem valor salvo, vale o padrão da tabela acima, que é o do <Code>_shared/registry.ts</Code> (campo <Code>rateLimit</Code>) e o da <Code>app_setting_rules</Code> (o teste <Code>parametros-do-app</Code> confere que são iguais). O bloqueio e o alerta mostram o limite que valeu.</>,
                    ],
                  },
                  {
                    q: "O que a API responde quando barra?",
                    a: <>Status <Code>429</Code> com o <b>mesmo código e a mesma mensagem da indisponibilidade</b>, de propósito: quem tenta fraudar não fica sabendo que bateu num limite.</>,
                    extra: <CodeBlock title="Resposta" code={`{ "success": false, "code": "SERVICE_UNAVAILABLE", "message": "Serviço indisponível no momento. Tente novamente em alguns instantes." }`} />,
                    bullets: [
                      <>Nenhuma resposta, tela ou e-mail para o cliente fala em limite, requisições ou tentativas (AGENTS.md, seção 8).</>,
                      <>O detalhe (função, IP, limite) só aparece no alerta interno e na tela Rate limit do backoffice.</>,
                      <>Erro técnico nas jornadas (banco, parceiro, configuração) sai com a mesma mensagem; o original fica só no log (<Code>_shared/customer-error.ts</Code>). O texto que é para o cliente vem com <Code>BUSINESS_ERROR:</Code> na frente, no código, e chega sem o prefixo.</>,
                    ],
                  },
                  {
                    q: "O que o cliente vê na tela?",
                    a: <>A mensagem de indisponibilidade, sem nada que indique o limite:</>,
                    bullets: [
                      <><b>Minhas simulações</b>: tela padrão de erro (<Code>ErrorCountdown</Code>) com "Não foi possível carregar as suas simulações." e o código entre parênteses, em letra menor: <Code>(SERVICE_UNAVAILABLE)</Code>. Tenta de novo sozinha em 5 segundos ou no botão "Tentar novamente agora".</>,
                      <><b>Jornadas</b>: a mesma tela padrão, com a mensagem de indisponibilidade e o código entre parênteses. Em 5 segundos, ou em "Retornar agora", reabre a mesma página; só sessão vencida leva ao login (<Code>gateway.ts</Code>).</>,
                      <><b>Lista de ofertas</b>: a tela padrão, com "Não foi possível carregar as ofertas." e o código; volta para a página de onde o cliente veio.</>,
                      <><b>Logo e Voltar do cabeçalho</b>: abrem a página pedida mesmo sem gravar a visita.</>,
                      <><b>Painel de parcelas, termos e o resto</b>: a mensagem de indisponibilidade no lugar do texto.</>,
                      <><b>Login</b>: o nosso limite na <Code>sbx-auth</Code> responde como indisponibilidade. O limite de tentativas de login da própria Superbid segue a mensagem dela ("Identificamos muitas tentativas de login…").</>,
                    ],
                  },
                  {
                    q: "E quando o limite é de um parceiro?",
                    a: <>É outro limite, do lado do parceiro, tratado dentro da Edge Function:</>,
                    bullets: [
                      <><b>FlowCredi</b>: 429 tenta de novo até três vezes, com espera de 0,5 s, 1 s e 2 s, ou o <Code>Retry-After</Code> que ela mandar, até 5 s (<Code>flowFetch</Code>, <Code>flowcredi-service.ts</Code>).</>,
                      <><b>Superbid</b> (Screening): 429, 5xx, tempo esgotado ou falha de rede tentam até três vezes (<Code>_shared/screening-run.ts</Code>).</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            <HelpTab value="data">
              <HelpCard
                title="O que a tela manda e de onde vem a verdade"
                description="A tela manda só identificadores e o que a pessoa digitou; o resto o servidor busca no banco."
                items={[
                  {
                    q: "O que a tela pode mandar ao servidor?",
                    a: <><Code>toThinPayload()</Code> (<Code>gateway.ts</Code>) só deixa passar as chaves da lista <Code>THIN_KEYS</Code>, a mesma do <Code>pickThin</Code> no servidor:</>,
                    bullets: [
                      <>Identificadores da jornada: <Code>visit_id</Code>, <Code>visit_update_id</Code>, <Code>offer_id</Code>, <Code>product_id</Code>, <Code>simulation_id</Code>.</>,
                      <>Ação, URLs de origem e destino, UTMs, o que a pessoa digitou (<Code>simulation_details</Code>) e os aceites (<Code>consents</Code>).</>,
                      <>Dados de cliente, vendedor, oferta ou evento nunca saem da tela; o servidor busca.</>,
                    ],
                  },
                  {
                    q: "De onde o servidor tira os dados?",
                    a: <><Code>hydrateVisitContext()</Code> (<Code>_shared/hydrate-data.ts</Code>) lê no banco a partir dos identificadores:</>,
                    bullets: [
                      <>Reconstrói o cliente, a oferta, o evento e o vendedor confiáveis, que são os únicos dados usados daí em diante.</>,
                      <>Confere o dono da visita (<Code>visit_entities</Code>) contra o usuário da sessão.</>,
                      <>Oferta atualizada há menos de 5 minutos é reaproveitada do banco, sem nova consulta à Superbid.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Quem pode acessar o quê (gateKeeper)"
                description="_shared/gateKeeper.ts: conferido antes de qualquer simulação ou gravação."
                items={[
                  {
                    q: "O que é conferido?",
                    a: <>Duas checagens:</>,
                    bullets: [
                      <><Code>validateOfferAccess</Code>: em memória, compara o usuário da sessão com o cliente e a oferta já lidos do banco.</>,
                      <><Code>validateSimulationIntegrity</Code>: busca a simulação por <Code>id</Code> e <Code>visit_id</Code> juntos para confirmar que ela é daquela visita e daquele cliente. Diferente: <Code>INVALID_RELATIONSHIP</Code>.</>,
                      <>Simulação nova: a mesma função confere se a visita é daquele cliente. Visita que não existe: <Code>VISIT_NOT_FOUND</Code>.</>,
                      <>As duas leituras são pelo <Code>db_edge_worker</Code>. Se o banco não responder, a chamada é recusada: na dúvida, nada segue.</>,
                    ],
                  },
                  {
                    q: "E se alguém tentar usar a visita ou a oferta de outra pessoa?",
                    a: <>A checagem pergunta: o usuário da sessão é o cliente? O cliente é dono da visita? A visita é dessa oferta?</>,
                    bullets: [
                      <>Qualquer "não": a chamada é recusada antes de chegar ao motor de crédito ou ao banco.</>,
                      <>Nada é gravado e desfeito depois: a checagem vem antes.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Gravação no banco"
                description="Como as Edge Functions gravam e por que não usam RLS."
                items={[
                  {
                    q: "Com que usuário as funções gravam?",
                    a: <>Pela conexão do Transaction Pooler (<Code>DB_POOLER_URL</Code>, <Code>_shared/db.ts</Code>), com o papel <Code>db_edge_worker</Code>, que não é administrador:</>,
                    bullets: [
                      <>Permissão só de <Code>SELECT</Code>, <Code>INSERT</Code> e <Code>UPDATE</Code> nas tabelas das jornadas (visitas, simulações, consentimentos, fila de e-mails, domínio). Nunca <Code>DELETE</Code> nem <Code>ALL PRIVILEGES</Code>.</>,
                      <>Não lê tabelas do backoffice, e-mails já enviados, destinatários dos alertas, <Code>orchestrator_configs</Code>, <Code>edge_rate_limits</Code> nem <Code>simulation_events</Code>. Quando precisa de algo de lá, usa uma função <Code>security definer</Code> que devolve só o necessário (ex.: <Code>has_backoffice_access</Code>). Não ampliar essas permissões.</>,
                      <>Tem <Code>BYPASSRLS</Code> porque as políticas de RLS dependem do token de um usuário do backoffice, que uma conexão direta não tem. As permissões de tabela é que limitam o que ele faz.</>,
                    ],
                  },
                  {
                    q: "Como a gravação garante consistência?",
                    a: <><Code>persist-data.ts</Code> (orquestrador) grava tudo numa transação (<Code>sql.begin</Code>):</>,
                    bullets: [
                      <><Code>UPDATE</Code> que não altera nenhuma linha (ex.: visita apagada) usa <Code>RETURNING id</Code>; voltando vazio, a transação inteira é desfeita.</>,
                      <>Números sequenciais por parceiro usam <Code>pg_advisory_xact_lock(1000, partnerId)</Code> para dois pedidos ao mesmo tempo não pegarem o mesmo número.</>,
                      <><Code>buildAuditPayload()</Code> monta o <Code>raw_payload</Code> sem repetir dados pessoais.</>,
                    ],
                  },
                  {
                    q: "Quando o orquestrador responde antes de gravar?",
                    a: <>Para não fazer a pessoa esperar:</>,
                    bullets: [
                      <>Navegação (<Code>VISIT</Code>, <Code>CONTACT</Code>) numa visita que já existe: responde na hora e grava em segundo plano (<Code>EdgeRuntime.waitUntil</Code>).</>,
                      <>Exceção: quando a chamada grava o dono da visita (perfil assinado do login), grava primeiro e responde depois (v3.1.3). Sem isso, a simulação retomada logo após o login chegava antes de o dono estar gravado e era recusada.</>,
                      <>A atualização da oferta com dados da Superbid (<Code>syncHydratedOffer</Code>) também roda em segundo plano.</>,
                    ],
                  },
                  {
                    q: "Por que a proteção do cliente é no código e não no RLS?",
                    a: <>Decisão de arquitetura, por três motivos:</>,
                    bullets: [
                      <>O código já confere a sessão e o dono de cada dado antes de gravar (gateKeeper); repetir no banco não acrescenta proteção.</>,
                      <>Para o RLS valer por cliente numa conexão compartilhada, seria preciso trocar o usuário em cada transação (<Code>set_config</Code>); com várias gravações em paralelo, uma conexão reaproveitada poderia rodar no contexto de outra pessoa.</>,
                      <>As checagens do RLS em cada gravação deixariam a resposta mais lenta sob carga.</>,
                      <>Resumo: cliente = Edge Functions com <Code>db_edge_worker</Code> e checagem no código; backoffice = RPCs e RLS.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            {/* ================================================================ */}
            {/* SEGREDOS                                                         */}
            {/* ================================================================ */}
            <HelpTab value="secrets">
              <HelpCard
                title="Onde ficam os segredos"
                description="Nenhum segredo fica em arquivo do repositório. São três cofres, e cada um só é lido por quem o usa."
                items={[
                  {
                    q: "Quais são os três lugares?",
                    a: <>Cada valor fica em um só lugar, exceto os segredos dos crons, que ficam em dois:</>,
                    bullets: [
                      <><b>Secrets das Edge Functions</b> (painel: Edge Functions → Secrets, ou <Code>supabase secrets set</Code>): lidos com <Code>Deno.env.get()</Code> quando a função roda.</>,
                      <><b>Vault do banco</b> (<Code>vault.create_secret</Code>): lidos só pelos jobs do <Code>pg_cron</Code>, por <Code>vault.decrypted_secrets</Code>.</>,
                      <><b>.env do front</b>: só configuração pública (endereço e chave pública do projeto, ambiente). Nada secreto vai no <Code>.env</Code>.</>,
                      <>Nunca em arquivo versionado, zip, SQL de migração ou comentário, nem como valor de exemplo real. Quem configura gera o valor no próprio computador ou no SQL Editor, e não manda por mensagem.</>,
                    ],
                  },
                  {
                    q: "Por que os crons precisam do segredo em dois lugares (espelho)?",
                    a: <>O job do <Code>pg_cron</Code> e a Edge Function rodam em lugares diferentes e não enxergam o cofre um do outro:</>,
                    bullets: [
                      <>O comando do job aparece no SQL Editor, então o segredo não pode estar nele: fica no Vault.</>,
                      <>Uma chave só para os três jobs: <Code>CRON_SIGNING_SECRET</Code> nos Secrets e <Code>cron_signing_secret</Code> no Vault. Fica separada do <Code>SIGNING_SECRET</Code> porque precisa estar no Vault.</>,
                      <>A cada disparo, o SQL do job assina <Code>{"cron:v1|<nome-da-função>|<horário>"}</Code> (HMAC-SHA256) com a chave do Vault; só o horário e a assinatura vão nos headers <Code>x-timestamp</Code> e <Code>x-signature</Code>. O nome da função na assinatura impede que a assinatura de um job sirva em outra função.</>,
                      <>A função confere a assinatura com o <b>mesmo valor</b>, guardado nos Secrets dela (<Code>_shared/hmac.ts</Code>, pelo wrapper). A assinatura vale 15 s.</>,
                      <>Valor diferente nos dois cofres = a função responde 401 e o job não faz nada. Para conferir sem expor o valor: compare <Code>{"encode(sha256(decrypted_secret::bytea), 'hex')"}</Code> do Vault com o digest mostrado no painel de Secrets.</>,
                      <>Usado por <Code>notification-dispatcher</Code>, <Code>log-access</Code> e <Code>screening-daily</Code>, e pela continuação da busca do Screening (<Code>signCronCall</Code>).</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Lista completa"
                description="Todos os valores que o sistema lê fora do código: onde ficam, para que servem e o cuidado ao trocar."
                items={[
                  {
                    q: "Criados pelo próprio Supabase (não configurar)",
                    a: <>Já existem em toda Edge Function:</>,
                    bullets: [
                      <><Code>SUPABASE_URL</Code>: endereço da API do projeto.</>,
                      <><Code>SUPABASE_SECRET_KEYS</Code>: chave secreta nova (<Code>sb_secret_...</Code>), em JSON; usamos a <Code>"default"</Code>. Acesso total, ignora RLS: o segredo mais crítico. Lida só em <Code>_shared/supabase-keys.ts</Code>. Nunca vai para log nem para o navegador.</>,
                      <><Code>SUPABASE_PUBLISHABLE_KEYS</Code>: chave pública nova (<Code>sb_publishable_...</Code>), em JSON; usamos a <Code>"default"</Code>. Confere o login do backoffice (<Code>auth.getUser</Code>) e vai no cabeçalho <Code>apikey</Code> quando uma função chama outra. Lida só em <Code>_shared/supabase-keys.ts</Code>.</>,
                      <><Code>SUPABASE_ANON_KEY</Code> e <Code>SUPABASE_SERVICE_ROLE_KEY</Code>: chaves antigas, descontinuadas pelo Supabase (fim previsto para o início de 2027). Nem as funções nem o front usam mais. Podem ser desligadas no painel (Project Settings → API Keys, aba das chaves antigas).</>,
                      <><Code>SUPABASE_DB_URL</Code>: conexão direta como postgres. Sem uso (o código usa <Code>DB_POOLER_URL</Code>).</>,
                    ],
                  },
                  {
                    q: "Secrets das Edge Functions (configurar em cada ambiente)",
                    a: <>Nome · para que serve · quem usa · cuidado:</>,
                    bullets: [
                      <><Code>DB_POOLER_URL</Code>: conexão pelo Transaction Pooler como <Code>db_edge_worker</Code> (não como postgres). Usado por <Code>_shared/db.ts</Code> (visitas, simulações, fila de e-mails e alertas, public-gateway, sbx-auth, screening). Como montar: "Roteiro de um ambiente novo", itens 1 e 1.1.</>,
                      <><Code>SIGNING_SECRET</Code> (lido só em <Code>_shared/signing-secret.ts</Code>): assina a sessão do cliente (<Code>_shared/jwt.ts</Code>), o destino do login e o perfil entre funções (<Code>_shared/s2s.ts</Code>) e a visita anônima (<Code>_shared/visit-signature.ts</Code>, prefixo <Code>visit:</Code>) e o IP do usuário entre funções (<Code>_shared/client-ip.ts</Code>, prefixo <Code>client-ip:v1</Code>) e a chamada da <Code>notification-dispatcher</Code> para a <Code>notification-gateway</Code> (<Code>_shared/internal-signature.ts</Code>, prefixo <Code>notify:</Code>: assina a hora e o corpo, vale 60 s). Precisa estar cadastrado antes de publicar as funções. Trocar o valor desloga todo mundo e invalida as visitas anônimas em andamento: só com suspeita de vazamento.</>,
                      <><Code>CRON_SIGNING_SECRET</Code> (<Code>_shared/hmac.ts</Code>): chave única dos jobs do cron (envio de e-mails, geo dos acessos, busca diária do Screening e a continuação dela). Assina <Code>{"cron:v1|<função>|<horário>"}</Code>. <b>Espelho no Vault:</b> <Code>cron_signing_secret</Code>.</>,
                      <><Code>WEBHOOK_MASTER_SECRET</Code>: assina a URL de retorno enviada à Fandi (<Code>fandi-service.ts</Code>) e confere a volta (<Code>financial-gateway-webhook</Code>). A assinatura vai no caminho da URL.</>,
                      <><Code>FANDI_API_KEY</Code>: fornecida pela Fandi.</>,
                      <><Code>IP_GEOLOCATION_API_KEY</Code>: chave do ipgeolocation.io (painel do serviço), usada pela <Code>resolveGeoFallback</Code> (<Code>_shared/infrastructure.ts</Code>) na gravação de visitas, simulações e consentimentos e no job de geo do login (<Code>log-access</Code>), só quando o IP não está no cache de IPs. O serviço só aceita a chave na URL: a URL nunca vai para log. Criar direto no painel da Supabase (criar pelo Lovable regrava a lista antiga de secrets dele).</>,
                      <><Code>FLOWCREDI_API_KEY</Code>: token do Portal Parceiro da FlowCredi (Staging em dev/homol, Produção em produção). Tem validade: renovar antes de vencer. Como criar: card "Roteiro de um ambiente novo", item 2.1.</>,
                      <><Code>FLOWCREDI_WEBHOOK_SECRET</Code>: confere a assinatura (<Code>X-Flowcredi-Signature</Code>) dos avisos da FlowCredi. Diferente por ambiente. É o segredo cadastrado no webhook do Portal Parceiro (item 2.1).</>,
                      <><Code>GOOGLE_WORKSPACE_SMTP_USER</Code> e <Code>GOOGLE_WORKSPACE_APP_PASSWORD</Code>: envio de e-mail pela <Code>notification-gateway</Code> (remetente "Wallet SBX Serviços Financeiros"). A senha de app é segredo.</>,
                    ],
                  },
                  {
                    q: "Configurações nos Secrets (não são segredo)",
                    a: <>Ficam no mesmo cofre, mas o valor pode ser visto:</>,
                    bullets: [
                      <><Code>FRONTEND_URL</Code>: endereço do front (sem barra no fim). Usado pelo <Code>financial-gateway-gate</Code> (origem permitida e redirecionamento), pelos links dos e-mails de acesso ao backoffice e pelo botão "Ver minhas simulações" dos e-mails de simulação. <b>Obrigatória em produção:</b> é ela que tira o Lovable dos domínios aceitos (<Code>_shared/allowed-domains.ts</Code>). Em dev e homologação é opcional: sem ela, o gate usa as outras origens e os e-mails saem sem link. Tem que ser exatamente o domínio do front do ambiente.</>,
                      <><Code>ENVIRONMENT</Code> (<Code>_shared/sbx-environment.ts</Code>): trava o ambiente da Superbid no servidor. <b>Produção: obrigatória, com <Code>production</Code>. Dev e homologação: não criar.</b> Par da <Code>VITE_SBX_ENVIRONMENT</Code>, que trava as telas. Tabelas com todos os casos: aba Segurança, card "Trava de ambiente".</>,
                      <><Code>DEBUG_MODE</Code>: liga os logs detalhados (<Code>_shared/logger.ts</Code>). Desligado em produção.</>,
                    ],
                  },
                  {
                    q: "Vault do banco",
                    a: <>Lidos só pelos jobs do <Code>pg_cron</Code>:</>,
                    bullets: [
                      <><Code>project_self_url</Code>: URL deste mesmo projeto (<Code>https://&lt;ref&gt;.supabase.co</Code>). Os três crons chamam as funções por ela; uma vez por projeto. Copiar o SQL de outro ambiente sem trocar a URL faz o cron chamar o projeto errado sem erro aparente.</>,
                      <><Code>cron_signing_secret</Code>: espelho do Secret <Code>CRON_SIGNING_SECRET</Code>, com o mesmo valor. Os três jobs usam essa mesma chave.</>,
                    ],
                  },
                  {
                    q: ".env do front",
                    a: <>Configuração pública, lida no build do Vite:</>,
                    bullets: [
                      <><Code>VITE_SUPABASE_URL</Code>, <Code>VITE_SUPABASE_SB_PUBLISHABLE_KEY</Code> e <Code>VITE_SUPABASE_PROJECT_ID</Code>: projeto do ambiente (painel: Project Settings → API Keys). A chave é a publishable (<Code>sb_publishable_...</Code>, a <Code>"default"</Code>), lida só por <Code>src/lib/supabase-public-key.ts</Code>. Nome próprio porque o Lovable grava a chave antiga em <Code>VITE_SUPABASE_PUBLISHABLE_KEY</Code> e <Code>VITE_SUPABASE_ANON_KEY</Code>, que não são mais usadas.</>,
                      <><Code>VITE_SBX_ENVIRONMENT</Code>: trava o ambiente da Superbid. <b>Dev: não usar. Homologação e produção: <Code>production</Code></b> (o <Code>.env</Code> de homologação é o que sobe para produção). Detalhes na próxima pergunta.</>,
                    ],
                  },
                  {
                    q: "VITE_SBX_ENVIRONMENT: o que faz e como conferir?",
                    a: <>Diz ao front qual ambiente da Superbid usar, sem deixar a pessoa escolher:</>,
                    bullets: [
                      <><b>Onde vale:</b> nas telas de login do cliente e do Sandbox (<Code>getDefaultSbxEnvironment</Code> e <Code>isEnvironmentLocked</Code>, <Code>src/services/session.ts</Code>), nas buscas de ofertas e da home sem login, na ponte <Code>/gate</Code> quando a chamada não traz <Code>environment</Code>, e no Webdesk do Screening (<Code>WebdeskSession.tsx</Code>).</>,
                      <><b>Sem ela:</b> o login do cliente mostra a escolha do ambiente e a aba guarda o escolhido; sem escolha, vale produção. O Screening mostra "Ambiente do Webdesk". É o certo em dev, para testar os dois.</>,
                      <><b>Se esquecer em produção:</b> o cliente real vê a escolha de ambiente no login. Com a secret <Code>ENVIRONMENT</Code>, o servidor recusa quem marcar STAGE; sem ela, a pessoa entra no staging da Superbid.</>,
                      <><b>Como preencher:</b> no <Code>.env</Code> do front, <Code>VITE_SBX_ENVIRONMENT=production</Code>, e publicar de novo, porque é lida no build.</>,
                      <><b>Como conferir:</b> numa aba anônima, abra <Code>/accounts/signin</Code>; no Screening, abra a janela que entra no Webdesk; e abra o Sandbox. A escolha de ambiente aparece só em dev.</>,
                      <><b>Link do login com <Code>?env=</Code>:</b> <Code>/accounts/signin?env=staging</Code> abre o login em staging só sem a variável. Com ela preenchida, o <Code>?env=</Code> é ignorado. Esta trava é só da tela; a do servidor é a secret <Code>ENVIRONMENT</Code> (aba Segurança, card "Trava de ambiente").</>,
                      <><b>Sandbox:</b> segue a mesma regra. Em dev pergunta o ambiente; em homologação e produção, usa produção sem perguntar.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Domínios e rotas cadastrados"
                description="Listas no código e cadastros no Supabase que dependem do endereço de cada ambiente."
                items={[
                  {
                    q: "Quais domínios o código aceita?",
                    a: <>Uma lista só, em <Code>supabase/functions/_shared/allowed-domains.ts</Code>, lida pelo site (React) e pelas Edge Functions. O arquivo não separa por ambiente: o app descobre se está em produção pelo próprio endereço. Os domínios aceitos (com os subdomínios):</>,
                    bullets: [
                      <><b>Empresa</b> (<Code>CORPORATE_DOMAIN_SUFFIXES</Code>): <Code>superbid.net</Code> e <Code>sbxos.com</Code>, em todos os ambientes.</>,
                      <><b>Lovable</b> (<Code>DEV_DOMAIN_SUFFIXES</Code>): <Code>lovable.app</Code>, <Code>lovableproject.com</Code> e <Code>lovable.dev</Code>. Saem sozinhos em produção.</>,
                      <><b>Computador do desenvolvedor:</b> <Code>localhost</Code> e <Code>127.0.0.1</Code> só existem na lista do repositório de dev, dentro de <Code>DEV_DOMAIN_SUFFIXES</Code>. Homologação e produção não aceitam. Não copie esse arquivo de um repositório para o outro.</>,
                      <><b>Parceiro que posta na ponte <Code>/gate</Code></b> (<Code>PARTNER_DOMAINS</Code>): só <Code>superbid.net</Code>. O domínio do próprio app entra sozinho.</>,
                      <><b>Quem usa:</b> <Code>_shared/security.ts</Code> (quem chama as funções pelo navegador e para onde elas redirecionam), <Code>financialGatewayGate.tsx</Code> (volta da página de erro do gate), <Code>screening-financing</Code> (volta do login da Superbid no Screening), <Code>config/routes.ts</Code> e <Code>financial-gateway-gate</Code> (parceiro).</>,
                      <><b>Como o app sabe que é produção:</b> as funções, pela secret <Code>FRONTEND_URL</Code> em <Code>sbxos.com</Code>; o site, pelo endereço aberto no navegador. As duas voltas (gate e Screening) exigem <Code>https</Code>; <Code>http</Code>, só no localhost do projeto de dev.</>,
                      <><b>Em produção, <Code>FRONTEND_URL</Code> é obrigatória.</b> Sem ela, as funções continuam aceitando o Lovable, e qualquer pessoa pode publicar um site em <Code>*.lovable.app</Code>.</>,
                      <><b>Domínio novo:</b> incluir só em <Code>allowed-domains.ts</Code> e publicar o site e todas as Edge Functions. Se for o domínio de produção (outro que não <Code>sbxos.com</Code>), trocar também <Code>PRODUCTION_DOMAIN</Code>, no mesmo arquivo.</>,
                    ],
                  },
                  {
                    q: "Checklist: todo lugar onde entra um endereço",
                    a: <>Endereço do front de cada ambiente: homologação <Code>wallet-sbx-servicos-financeiros.lovable.app</Code>, produção <Code>servicosfinanceiros.sbxos.com</Code>, dev o domínio do front de dev. Confira os três quadros ao criar um ambiente ou trocar de domínio:</>,
                    bullets: [
                      <><b>Não mudam por ambiente nosso:</b> os endereços da Superbid (login, ofertas, eventos, Webdesk) estão no código em pares, staging e produção, e o app escolhe pelo ambiente da Superbid. Os da FlowCredi seguem <Code>partner_environment</Code>, e o da Fandi é um só.</>,
                      <><b>Sessão do cliente:</b> o cookie seguro (<Code>USE_COOKIE</Code>, <Code>src/services/session.ts</Code>) só é usado quando o front e o Supabase estão no mesmo domínio principal. Com o Supabase em <Code>supabase.co</Code>, isso não acontece em nenhum ambiente: a sessão fica na aba (<Code>sessionStorage</Code>) e vai no cabeçalho <Code>x-session-token</Code>. Se o Supabase ganhar um endereço em <Code>sbxos.com</Code>, o cookie passa a valer sozinho em produção; o que conferir está na aba "Segurança", card "Login por cookie".</>,
                    ],
                    extra: (
                      <>
                      <HelpTable
                        head={["Front (React)", "O que colocar", "Se esquecer"]}
                        rows={[
                          [<><Code>.env</Code>: <Code>VITE_SUPABASE_URL</Code> e <Code>VITE_SUPABASE_PROJECT_ID</Code></>, <>O projeto Supabase do ambiente. Em produção, a URL é o domínio próprio da API (aba Ambiente novo, item 0).</>, <>O app grava e lê no banco de outro ambiente.</>],
                          [<><Code>src/lib/sandbox-call-guides.ts</Code>: <Code>PRODUCTION_ORIGIN</Code></>, <>O endereço de produção, igual em todos os ambientes.</>, <>O "ver código" do Sandbox e a aba "Como a Superbid chama a Wallet" ensinam o endereço errado.</>],
                          [<><Code>canonical</Code> em <Code>produtos.tsx</Code>, <Code>financiamentos.tsx</Code>, <Code>parcelamento.tsx</Code>, <Code>emprestimos.tsx</Code>, <Code>seguros.tsx</Code> e <Code>sbxpay.tsx</Code></>, <>O endereço de produção, igual em todos os ambientes.</>, <>O Google indexa o endereço antigo.</>],
                          [<><Code>_shared/allowed-domains.ts</Code> (o mesmo arquivo das Edge Functions)</>, <>Só se o domínio do front não estiver na lista, ou se o de produção ou o do parceiro mudar (pergunta anterior). Em dev, conferir o <Code>localhost</Code>.</>, <>A página de erro não volta para a origem, ou a ponte recusa a chamada.</>],
                        ]}
                      />
                      <HelpTable
                        head={["Edge Functions", "O que colocar", "Se esquecer"]}
                        rows={[
                          [<>Secret <Code>FRONTEND_URL</Code></>, <><Code>{"https://<domínio do front>"}</Code>, sem barra no fim.</>, <>Os e-mails de acesso saem sem link, os de simulação sem o botão "Ver minhas simulações" e, em produção, o Lovable continua aceito.</>],
                          [<><Code>_shared/allowed-domains.ts</Code></>, <>O mesmo do quadro acima. Depois de mudar, publicar todas as funções.</>, <>O navegador bloqueia as chamadas do app (CORS), e o Screening não entra no Webdesk.</>],
                        ]}
                      />
                      <HelpTable
                        head={["Fora do código", "O que colocar", "Se esquecer"]}
                        rows={[
                          [<>Supabase › Authentication › URL Configuration</>, <>Site URL e as Redirect URLs de <Code>/backoffice/login</Code> e <Code>/backoffice/screening/login</Code>.</>, <>O login do backoffice volta para o lugar errado ou é recusado.</>],
                          [<>Google Admin, app SAML</>, <>Entity ID e ACS do projeto Supabase (homologação e produção).</>, <>O login do backoffice não funciona.</>],
                          [<>Vault: <Code>project_self_url</Code></>, <><Code>{"https://<ref>.supabase.co"}</Code>.</>, <>Os crons chamam outro projeto.</>],
                          [<>Portal Parceiro da FlowCredi</>, <>URL do webhook com o ref do projeto.</>, <>O status dos bancos não é atualizado.</>],
                          [<>Keycloak da Superbid</>, <><Code>{"https://<domínio do front>/backoffice/screening/superbid-callback"}</Code>, se o login recusar a volta (item 2.4 do roteiro).</>, <>O Screening não entra no Webdesk.</>],
                          [<>Banco: <Code>allowed_email_domains</Code></>, <>Domínio de e-mail de quem entra no backoffice.</>, <>Quem não tem cadastro não consegue pedir acesso na tela de login.</>],
                        ]}
                      />
                      </>
                    ),
                  },
                  {
                    q: "Rotas cadastradas no Supabase Auth",
                    a: <>Painel: Authentication → URL Configuration. Sem elas, o login volta para o lugar errado ou é recusado:</>,
                    bullets: [
                      <><b>Site URL:</b> o endereço do front do ambiente.</>,
                      <><b>Redirect URLs:</b> <Code>{"<front>/backoffice/login"}</Code> (login do backoffice, <Code>AuthContext.tsx</Code>) e <Code>{"<front>/backoffice/screening/login"}</Code> (login do Screening, <Code>ScreeningAuthContext.tsx</Code>).</>,
                      <>O provedor do login (Google ou SAML) é configurado em Authentication → Providers / SSO, com os mesmos endereços de retorno.</>,
                    ],
                  },
                  {
                    q: "Login SAML (homologação e produção)",
                    a: <>Dev usa Google (OAuth). Homologação e produção usam SAML com o <b>Google Workspace</b> como provedor de identidade, ligado ao domínio <Code>superbid.net</Code>. Como está em homologação:</>,
                    bullets: [
                      <><b>Provedor (Google Workspace):</b> app SAML no Google Admin. Entity ID do provedor <Code>{"https://accounts.google.com/o/saml2?idpid=C027mhdad"}</Code>. Metadados enviados ao Supabase como arquivo XML (não por endereço).</>,
                      <><b>No Google, endereços do Supabase do ambiente</b> (Service Provider): Entity ID <Code>{"https://<ref>.supabase.co/auth/v1/sso/saml/metadata"}</Code> e ACS <Code>{"https://<ref>.supabase.co/auth/v1/sso/saml/acs"}</Code>. Homologação: <Code>ref = qadgbfhjtgufioxtyamq</Code>.</>,
                      <><b>No Supabase:</b> cadastro SSO (id <Code>d656d3b0-23e6-477b-a7cf-017b0fa833fc</Code>), domínio <Code>superbid.net</Code>. Comando (aproximado; o exato não ficou registrado): <Code>{"supabase sso add --project-ref <ref> --type saml --metadata-file <metadata-google.xml> --domains superbid.net --attribute-mapping-file <mapping.json>"}</Code>.</>,
                      <><b>Mapeamento de campos:</b> <Code>email</Code> de <Code>email</Code>, <Code>mail</Code> ou <Code>…/claims/emailaddress</Code>; <Code>first_name</Code> de <Code>first_name</Code>, <Code>givenName</Code> ou <Code>…/claims/givenname</Code>; <Code>last_name</Code> de <Code>last_name</Code>, <Code>surname</Code> ou <Code>…/claims/surname</Code>.</>,
                      <><b>Redirect URLs</b> (Authentication → URL Configuration): <Code>{"<origem>/backoffice/login"}</Code> e <Code>{"<origem>/backoffice/screening/login"}</Code>. Conferir no painel: é o que mais quebra o login.</>,
                      <><b>Front:</b> <Code>AuthContext.tsx</Code> e <Code>ScreeningAuthContext.tsx</Code> chamam <Code>{'signInWithSSO({ domain: "superbid.net" })'}</Code> e voltam para <Code>/backoffice/login</Code> e <Code>/backoffice/screening/login</Code>; as telas de login falam de SSO (sem o logo do Google). Erro <Code>saml_only</Code> em <Code>screening-api.ts</Code>.</>,
                      <><b>Edge Functions:</b> <Code>manage-backoffice-users</Code>, <Code>screening-run</Code>, <Code>fipe-lookup</Code> e <Code>screening-financing</Code> usam <Code>isSamlSession</Code> (em dev, <Code>isGoogleSession</Code>).</>,
                      <><b>Banco:</b> exigem <Code>{'amr @> [{"method":"sso/saml"}]'}</Code> as funções <Code>check_user_role</Code>, <Code>current_backoffice_actor</Code>, <Code>get_backoffice_session</Code>, <Code>is_current_user_backoffice</Code>, <Code>is_current_user_backoffice_admin</Code>, <Code>current_screening_actor</Code> e <Code>get_screening_session</Code>. Em dev exigem Google (<Code>oauth</Code>).</>,
                    ],
                  },
                  {
                    q: "Login SAML: novo ambiente (ex.: produção) com o Google Workspace que já existe",
                    a: <>O provedor (Google Workspace da superbid.net) é o mesmo; o que muda é o projeto Supabase, e com ele os endereços. Nada do cadastro de homologação vale no projeto novo:</>,
                    bullets: [
                      <>1. Google Admin (Apps → Web e apps para dispositivos móveis → app SAML personalizado): um app SAML <b>por projeto Supabase</b>, porque cada app tem um só Entity ID e ACS. Criar um app novo (ex.: "Wallet SBX — produção") com Entity ID <Code>{"https://<ref-novo>.supabase.co/auth/v1/sso/saml/metadata"}</Code> e ACS <Code>{"https://<ref-novo>.supabase.co/auth/v1/sso/saml/acs"}</Code>, ID do nome = e-mail principal, os mesmos atributos (e-mail, nome, sobrenome) e ligar o acesso ao app para as mesmas unidades/grupos do app de homologação (conferir no Google Admin, em "Acesso do usuário" do app).</>,
                      <>2. Baixar o XML de metadados do provedor nesse app. O provedor é o mesmo (idpid <Code>C027mhdad</Code>), então o XML costuma ser igual ao de homologação; baixar de novo garante o certificado atual.</>,
                      <>3. Supabase do projeto novo: <Code>{"supabase sso add --project-ref <ref-novo> --type saml --metadata-file <xml> --domains superbid.net --attribute-mapping-file <mapping.json>"}</Code> (mesmo mapeamento de homologação). Conferir com <Code>supabase sso list --project-ref {"<ref-novo>"}</Code>.</>,
                      <>3.1. Redirect URLs (Authentication → URL Configuration): <Code>{"<domínio-novo>/backoffice/login"}</Code> e <Code>{"<domínio-novo>/backoffice/screening/login"}</Code>; Site URL = domínio do front.</>,
                      <>4. Banco: o baseline (<Code>supabase/migrations/20261217210000_baseline.sql</Code>, item 1.1 do "Roteiro de um ambiente novo") já traz as funções do backoffice e do Screening na versão SAML e as tabelas <Code>screening_*</Code>. Não precisa de SQL à parte.</>,
                      <>4.1. Não voltar para Google: não rodar SQL de dev (login Google) num ambiente SAML. Ele traz a versão Google das funções de login (backoffice e <Code>current_screening_actor</Code> / <Code>get_screening_session</Code>).</>,
                      <>5. Edge Functions: publicar <Code>manage-backoffice-users</Code>, <Code>screening-run</Code> e <Code>screening-daily</Code>, com <Code>verify_jwt = false</Code> no <Code>config.toml</Code> para as três (em homologação, <Code>screening-run</Code> também está assim: ela confere o login no próprio código).</>,
                      <>6. Publicar o front com as telas de login SAML.</>,
                      <>7. Conferir se os e-mails de <Code>backoffice_users</Code> e <Code>screening_users</Code> batem com os que o Google devolve.</>,
                      <>8. Testar o login de ponta a ponta (backoffice e Screening) e que um e-mail fora dos cadastros é recusado. Sessões Google antigas deixam de dar acesso.</>,
                    ],
                  },
                  {
                    q: "Rotas da jornada (orchestrator_configs)",
                    a: <>Cada botão da home e cada jornada precisa de uma linha ativa em <Code>orchestrator_configs</Code> no ambiente (menu Configuração › Rotas):</>,
                    bullets: [
                      <><Code>carros</Code>: CATEGORY 10, PF e PJ (uma linha cada) → <Code>/financiamentos/veiculos</Code>.</>,
                      <><Code>caminhoes</Code>: CATEGORY 11, PF e PJ → <Code>/financiamentos/veiculos</Code>.</>,
                      <><Code>imoveis</Code>: CATEGORY 13, PF+PJ → <Code>/financiamentos/imoveis</Code>.</>,
                      <><Code>cartao</Code>: PRODUCT 8, PF+PJ → <Code>/parcelamento/cartao</Code>.</>,
                      <><Code>equityCarro</Code>: PRODUCT 7, PF+PJ → <Code>/emprestimos/auto-equity</Code>.</>,
                      <><Code>equityImovel</Code>: PRODUCT 6, PF+PJ → <Code>/emprestimos/home-equity</Code>.</>,
                      <><Code>seguroAuto</Code>: PRODUCT 9, PF+PJ → <Code>/seguros/auto</Code>.</>,
                      <><Code>seguroResidencial</Code>: PRODUCT 10, PF+PJ, inativa (sem página).</>,
                      <><b>Botões da home por perfil:</b> com login, a home usa só as linhas do perfil da pessoa (PF ou PJ) e as PF+PJ. O perfil vem do cadastro da última visita dela (<Code>visit_entities</Code>). Sem login, ou sem esse cadastro, valem as linhas dos dois perfis.</>,
                      <><b>Quem cadastrou e quem alterou:</b> salvar em Rotas grava no banco o e-mail de quem criou (<Code>created_by</Code>) e de quem salvou por último (<Code>updated_by</Code>).</>,
                      <>Os códigos de categoria vêm da Superbid; os de produto, de <Code>product_types</Code>. Cada linha leva também o parceiro, <Code>rules</Code>, textos, aceites, FAQ, <Code>integration_details</Code> (por ambiente: <Code>partner_environment</Code>, URLs do parceiro) e, para a home, <Code>home_status</Code>, <Code>home_order</Code>, <Code>home_offer_filter</Code> e <Code>offer_query_keyword</Code>. Conferir no Sandbox ("Consultar rota") depois de cadastrar.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            {/* ================================================================ */}
            {/* ORQUESTRADOR E PARCEIROS                                         */}
            {/* ================================================================ */}
            <HelpTab value="orchestrator">
              <HelpCard
                title="Orquestrador"
                description="A Edge Function orchestrator decide para onde cada clique vai e grava a jornada."
                items={[
                  {
                    q: "O que o orquestrador faz?",
                    a: <>Recebe a ação da tela e devolve para onde ir, já com a visita gravada:</>,
                    bullets: [
                      <><b>Navegação</b> (<Code>VISIT</Code>, <Code>CONSULT</Code>, <Code>CONTACT</Code>): cria um novo registro em <Code>visit_updates</Code>.</>,
                      <><b>Conversão</b> (<Code>SIMULATE</Code>, <Code>REDIRECT</Code>): atualiza o registro atual; exige <Code>visit_update_id</Code>.</>,
                      <><Code>CONSULT</Code>, <Code>SIMULATE</Code> e <Code>REDIRECT</Code> buscam a configuração da rota (<Code>orchestrator_configs</Code>) e devolvem a página do produto com regras, textos, FAQs e aceites.</>,
                      <>O usuário vem do token de sessão já conferido pelo wrapper; visita que não existe mais é recriada na navegação e recusada na conversão.</>,
                      <>Com <Code>GET</Code>, devolve os dados da visita para a tela montar o formulário (a mesma hidratação, conferindo o dono).</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Configuração das rotas (orchestrator_configs)"
                description="Onde ficam regras, textos e aceites de cada produto, e onde se edita."
                items={[
                  {
                    q: "O que fica em cada coluna?",
                    a: <>Uma linha por rota (parceiro e produto, ou um recorte mais específico):</>,
                    bullets: [
                      <><Code>rules</Code>: limites e elegibilidade (valores, percentuais, prazos, UFs, tipos bloqueados, banco fixo, parcelamento). Telas e servidor leem daqui; nada fixo no código.</>,
                      <><Code>integration_details</Code>: canais e ambiente (<Code>partner_environment</Code>: <Code>staging</Code> ou <Code>production</Code>; ausente = produção), CNPJ, WhatsApp, URL de redirecionamento, e-mail.</>,
                      <><Code>page_configs</Code>, <Code>page_faqs</Code> e <Code>consent_configs</Code>: textos, FAQs e aceites (links "Termo oficial (API)" com <Code>terms_url</Code> e <Code>terms_type</Code>).</>,
                      <>Quem lê: ninguém lê a tabela direto, nem a chave secreta do Supabase. As Edge Functions usam quatro funções do banco, só para o <Code>db_edge_worker</Code>: <Code>get_journey_routes</Code> (jornada e simulação), <Code>get_home_routes</Code> (botões da home), <Code>get_offer_search_routes</Code> (busca da lista de ofertas) e <Code>get_active_route_partners</Code> (parceiros de cada produto nos pedidos de acesso). A tela Rotas usa as funções do backoffice.</>,
                      <>Ordem de prioridade: EVENTO, VENDEDOR, PRODUTO, SUBCATEGORIA, CATEGORIA. Caso específico é uma linha nova, não uma chave nova.</>,
                      <><b>Mudar ou inativar uma rota</b> vale para as visitas e simulações novas: a simulação guarda a regra com que foi feita, e Minhas simulações lê dela. Duas exceções: a vigência das tarifas do cartão e o que o admin marcar ao salvar a rota (WhatsApp e validade). Ver "Como mudar o WhatsApp ou a validade das simulações já feitas?" na aba Simulações do cliente.</>,
                      <>Botões da home: <Code>home_*</Code> (visível, em breve, sem lotes), calculados em <Code>_shared/home-products.ts</Code>.</>,
                    ],
                  },
                  {
                    q: "Onde essas regras são editadas?",
                    a: <>Backoffice › Rotas › editar › aba "Regras & Integração":</>,
                    bullets: [
                      <>1. Credenciais & Canais (inclui "Ambiente do parceiro").</>,
                      <>2. Regras de parcelamento (cartão).</>,
                      <>3. Regras de valores, prazos e elegibilidade (campo vazio = sem regra).</>,
                      <>Proibido nome de parceiro em chave de regra (<Code>fixed_bank</Code>, não <Code>flowcredi_bank</Code>). Chave nova entra no editor, em <Code>ProductRules</Code>/<Code>IntegrationDetails</Code> e no cabeçalho de <Code>backoffice.routes.lazy.tsx</Code>.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Cartão (Parcelamento com cartão)"
                description="Parceiro 1 (SBX Pay), produto 8. O cálculo é nosso: não há chamada a parceiro externo."
                items={[
                  {
                    q: "Como funciona a simulação?",
                    a: <>Em <Code>financial-gateway/credit-card-service.ts</Code>, sem API de parceiro:</>,
                    bullets: [
                      <>A tela simula sozinha ao abrir, com o valor do lote. Não há entrada nem valor livre: o servidor recusa valor diferente do lote, qualquer entrada e valor acima de <Code>max_financed_amount</Code>.</>,
                      <>Para cada prazo de <Code>payment_fees</Code>: parcela = (valor do lote + tarifa) ÷ prazo, feita em centavos inteiros e arredondada só no centavo final. Exemplo: R$ 1.000 em 12x com 19% = 1.190 ÷ 12 = R$ 99,17. O cartão não usa fator: <Code>payment_factors</Code> é só dos parceiros sem cálculo próprio. A taxa mensal é calculada a partir da parcela e gravada na simulação. Prazo sem tarifa não é oferecido; sem <Code>payment_fees</Code>, a resposta é "Nenhuma regra de parcelamento disponível para esta oferta."</>,
                      <>Todos os prazos são gravados. A principal é a Parcela Padrão da rota (<Code>default_installments</Code>); se ela não for um dos prazos com tarifa, vale o maior. O status fica Com ofertas (9). Erro na simulação fica como Falha (8).</>,
                      <>O cliente recebe um e-mail com as condições (<Code>credit-card-notifications.ts</Code>).</>,
                      <>A tela mostra uma caixa por prazo (<Code>InstallmentOffer</Code>), aberta na Parcela Padrão. Clicar em outra troca parcela, total pago e tarifa, sem simular de novo. A tarifa é a cadastrada em <Code>payment_fees</Code>, sem nenhuma conta: a <Code>financial-gateway</Code> grava em <Code>simulation_consults.simulation_details.fee_percent</Code> e a tela mostra. Simulação gravada sem tarifa mostra "—".</>,
                      <><b>Cadastrar a tarifa:</b> Backoffice › Rotas › editar a rota do cartão › aba "Regras & Integração" › "Tarifas por prazo". Cada linha tem prazo (meses) e tarifa (%). Trocou a tabela, digite também a "Vigência das tarifas". A rota só salva com a tarifa de todos os prazos. A tabela de tarifas da página <Code>/sbxpay</Code> é fixa no código (<Code>CARD_FEES</Code>): mudou a tarifa, mudar nos dois.</>,
                      <><b>Saída do passo:</b> "Início" vai para a home e "Consultar outras ofertas", para a lista de lotes com cartão. Os dois gravam a visita antes de sair (<Code>useVisitNavigation.ts</Code>) e não usam o histórico do navegador. Enquanto as parcelas carregam, os dois ficam no skeleton, no mesmo lugar e tamanho, e só aparecem com as parcelas.</>,
                      <>A jornada termina no próprio passo das parcelas: não há envio de proposta nem aviso de status (webhook). O valor mostrado não inclui comissões e outras taxas.</>,
                    ],
                  },
                  {
                    q: "O que é configuração, o que é secret e o que está nas etapas?",
                    a: <>Regra e texto ficam no banco, valor secreto fica nos secrets e a tela só mostra e coleta:</>,
                    extra: (
                      <HelpTable
                        head={["Onde fica", "O que é", "Onde se altera"]}
                        rows={[
                          [<><Code>orchestrator_configs.rules</Code></>, <><Code>payment_fees</Code> (tarifa em % de cada prazo: é daqui que saem os prazos, as parcelas e a tarifa mostrada ao cliente), <Code>payment_fees_valid_from</Code> (Vigência das tarifas), <Code>default_installments</Code> (Parcela Padrão, em que a tela abre) e <Code>max_financed_amount</Code> (maior valor). Opções de parcelas, entrada e valor livre não mudam o cartão.</>, <>Backoffice › Rotas › editar › "Regras &amp; Integração"</>],
                          [<><Code>orchestrator_configs</Code>: <Code>page_configs</Code>, <Code>page_faqs</Code> e <Code>consent_configs</Code></>, <>Textos do painel da oferta, rodapé e dúvidas. A tela do cartão não pede aceites.</>, <>Backoffice › Rotas › editar › "Oferta &amp; Rodapé" e "LGPD &amp; FAQs"</>],
                          [<>Secrets</>, <>Nenhum próprio, porque não há parceiro externo.</>, <>Não se aplica</>],
                          [<>Etapas (steps)</>, <>Dispara a simulação e mostra as parcelas. Não calcula nem guarda regra.</>, <>Código, em <Code>products/financial/card</Code></>],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "Quais são as etapas da tela?",
                    a: <>Uma só, montada por <Code>card.manifest.ts</Code> em <Code>/parcelamento/cartao</Code>:</>,
                    extra: (
                      <HelpTable
                        head={["Etapa", "Arquivo", "O que faz"]}
                        rows={[
                          [<>1. Simulação de Cartão</>, <><Code>steps/Step1Simulation.tsx</Code></>, <>Simula ao abrir e mostra cada prazo com a parcela e o total.</>],
                        ]}
                      />
                    ),
                  },
                ]}
              />

              <HelpCard
                title="Integração Fandi (Carros e Caminhões)"
                description="Parceiro 2 (MeResolve), pela categoria da oferta: 10 Carros e 11 Caminhões, para PF e PJ."
                items={[
                  {
                    q: "Como funciona a simulação e o envio da proposta?",
                    a: <>Tudo no mesmo clique ("Simular financiamento"), em <Code>financial-gateway/fandi-service.ts</Code>:</>,
                    bullets: [
                      <><b>Antes de chamar a Fandi:</b> o servidor confere se o valor está entre o valor do lote e o limite acima dele, e se a entrada está na faixa configurada.</>,
                      <><b>1. Sessão:</b> <Code>POST /v2/checkout/obter-guid</Code>, com o CNPJ da loja, a URL assinada para o aviso de volta, o cliente, a entrada, as parcelas, o ano e o código FIPE do veículo. O código do parceiro é <Code>evento/oferta</Code>. O CPF do vendedor não é enviado.</>,
                      <><b>2. Contexto:</b> <Code>GET /v2/checkout</Code> devolve o endereço da Fandi para os próximos passos, o token da sessão, a empresa, o ponto de venda e o modelo do veículo.</>,
                      <><b>3. Simulação:</b> <Code>POST /v2/checkout/simulacao</Code> devolve a pré-análise, o banco, a parcela e a taxa.</>,
                      <><b>Taxa mostrada:</b> é o CET ao mês da Fandi (<Code>taxaCetMes</Code>), gravado em <Code>cet_rate</Code>. Aparece como "CET" no resultado, no card de Minhas simulações, no e-mail e no detalhe do backoffice. O resultado e o e-mail usam a caixa única das ofertas (item "Caixa das ofertas" da FlowCredi), com a entrada quando existe. A taxa de juros (<Code>taxaJuroMes</Code>) fica só em <Code>simulations.raw_payload</Code>.</>,
                      <><b>4. Inclusão:</b> só com pré-aprovação, <Code>POST /v2/checkout/inclusao</Code> registra a proposta no CRM da Fandi antes de responder ao cliente. O número fica em <Code>external_operation_id</Code>.</>,
                      <>O cliente recebe e-mail só quando há pré-aprovação e a inclusão deu certo (<Code>fandi-notifications.ts</Code>).</>,
                    ],
                  },
                  {
                    q: "Quais status a simulação recebe?",
                    a: <>Definidos pela resposta da Fandi:</>,
                    bullets: [
                      <><b>Pré-aprovado (12):</b> pré-análise aprovada e proposta incluída.</>,
                      <><b>Negado (13):</b> a Fandi respondeu só com uma mensagem, sem condição.</>,
                      <><b>Falha (8):</b> erro de rede, erro na sessão ou na inclusão, ou resposta inesperada. O pedido e a resposta ficam em <Code>simulations.raw_payload.gateway_response</Code>, sem os segredos.</>,
                      <>A mensagem da Fandi fica em <Code>result_partner_types</Code> (<Code>partner_id</Code> 2). Mensagem nova é gravada sozinha, com o status acima, e entra em Configuração → Resultados, aba "Pendentes", com um alerta. Depois de associada, vale o status da tabela. A aprovação vem sempre do campo de aprovação da Fandi, nunca do texto.</>,
                      <><b>Aviso de volta (webhook):</b> com código Bacen do banco, vira Aprovada (1); sem ele, Recusada (2). A URL do aviso vale 5 minutos a partir da simulação; depois disso o aviso é recusado. Se ele chegar antes de a simulação ser salva, fica guardado e é aplicado em seguida. A conferência está no card "Avisos dos parceiros (webhooks)".</>,
                      <><b>Alertas internos por e-mail:</b> saem das respostas marcadas com "Avisa a equipe" em Configuração → Resultados. Já vêm marcadas: vendedor não cadastrado na Fandi e código FIPE ou Molicar inválido. O e-mail leva o cliente (mascarado), a visita, a oferta, o evento, o vendedor, as condições simuladas, a etapa, o status HTTP da Fandi quando há, o código FIPE e os anos do veículo.</>,
                    ],
                  },
                  {
                    q: "O que é configuração, o que é secret e o que está nas etapas?",
                    a: <>Regra e texto ficam no banco, valor secreto fica nos secrets e a tela só mostra e coleta:</>,
                    extra: (
                      <HelpTable
                        head={["Onde fica", "O que é", "Onde se altera"]}
                        rows={[
                          [<><Code>orchestrator_configs.integration_details</Code></>, <><Code>cnpjLoja</Code> (loja enviada à Fandi) e <Code>urlWhatsApp</Code> (botão do resultado e do e-mail). <Code>partner_environment</Code> não é usado pela Fandi: o endereço dela é um só.</>, <>Backoffice › Rotas › editar › "Regras &amp; Integração"</>],
                          [<><Code>orchestrator_configs.rules</Code></>, <><Code>installment_options</Code> e <Code>default_installments</Code> (parcelas), <Code>min_down_payment_percentage</Code> e <Code>max_down_payment_percentage</Code> (entrada), <Code>allow_custom_value</Code> e <Code>max_offer_cap_percent</Code> (quanto o valor pode passar do lote).</>, <>Backoffice › Rotas › editar › "Regras &amp; Integração"</>],
                          [<><Code>orchestrator_configs</Code>: <Code>page_configs</Code>, <Code>page_faqs</Code> e <Code>consent_configs</Code></>, <>Textos do painel da oferta, rodapé, dúvidas e aceites da simulação.</>, <>Backoffice › Rotas › editar › "Oferta &amp; Rodapé" e "LGPD &amp; FAQs"</>],
                          [<>Secrets</>, <><Code>FANDI_API_KEY</Code> (chave da Fandi) e <Code>WEBHOOK_MASTER_SECRET</Code> (assina e confere a URL do aviso).</>, <>Supabase › Edge Functions › Secrets</>],
                          [<>Etapas (steps)</>, <>Coletam valor, entrada, parcelas e aceites, e mostram o resultado. Os limites vêm de <Code>rules</Code> e o servidor confere de novo.</>, <>Código, em <Code>products/financial/veiculos</Code></>],
                          [<>Código do servidor</>, <>Endereço inicial da Fandi e ordem das chamadas.</>, <><Code>financial-gateway/fandi-service.ts</Code></>],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "Quais são as etapas da tela?",
                    a: <>Duas, montadas por <Code>veiculos.manifest.ts</Code> em <Code>/financiamentos/veiculos</Code>. PF e PJ usam as mesmas telas; são quatro linhas em Rotas (carros e caminhões, PF e PJ), então cada mudança de regra precisa ser feita em todas as que devem mudar:</>,
                    extra: (
                      <HelpTable
                        head={["Etapa", "Arquivo", "O que faz"]}
                        rows={[
                          [<>1. Simulação</>, <><Code>steps/Step1Simulation.tsx</Code></>, <>Valor do lance, entrada, parcelas e aceites. O botão só libera com os aceites obrigatórios marcados.</>],
                          [<>2. Confirmação</>, <><Code>steps/Step2Confirm.tsx</Code></>, <>Pré-aprovado: entrada, valor financiado, parcela, taxa e botão do WhatsApp. Outros status: "Nenhuma oferta disponível", com "Simular novamente".</>],
                        ]}
                      />
                    ),
                  },
                ]}
              />

              <HelpCard
                title="Integração FlowCredi (Imóveis, Home Equity, Car Equity)"
                description="Parceiro 3, pelo produto: 1 Imóveis (FINANCIAMENTO), 6 Home Equity (CGI), 7 Car Equity (CGA)."
                items={[
                  {
                    q: "Como funciona a simulação?",
                    a: <>Pelo simulador da FlowCredi (<Code>POST /simulador</Code>), em <Code>financial-gateway/flowcredi-service.ts</Code>:</>,
                    bullets: [
                      <><b>Regime e índice da taxa:</b> a simulação não informa se a taxa é pré ou pós-fixada. O gateway pede, junto, o catálogo <Code>{"GET /tipos-credito/{tipo}/bancos"}</Code> e grava em cada condição <Code>interestRegime</Code> (PRE ou POS) e <Code>rateIndexer</Code> (IPCA, TR…), dentro de <Code>simulation_consults.simulation_details.details</Code>. O catálogo fica guardado por 1 hora; fora do ar, a simulação segue sem os dois campos. A tela, o e-mail e Minhas simulações mostram "+ IPCA", "+ TR" etc. só no pós-fixado; sem a informação (simulação antiga), vale o nome do produto. Regras em <Code>financial-gateway/flowcredi-rate.ts</Code> e <Code>flowcredi.types.ts</Code>.</>,
                      <><b>CET:</b> em imóveis, Home Equity e Car Equity, o step, o card de Minhas simulações, o painel de detalhes e o e-mail mostram o CET ao ano no lugar da taxa de juros. Ele vem do simulador em cada condição (<Code>cet</Code>), reúne juros, seguros e tarifa e não inclui a correção por índice (TR, IPCA). Fica em <Code>simulation_consults.simulation_details.details.cet</Code>; não vai na coluna <Code>cet_rate</Code>, que é ao mês (Fandi e cartão). Simulação antiga ou banco sem CET: aparece a taxa de juros, e o "*" fala da taxa.</>,
                      <><b>Resposta inteira:</b> cada condição é gravada também como a FlowCredi devolveu, em <Code>simulation_consults.simulation_details.partner_response</Code>, sem segredos. Fica só no banco: não vai ao navegador. As parcelas ficam em <Code>installment_schedule</Code>.</>,
                      <>Todas as condições (banco × produto × seguradora) são gravadas; a tela mostra uma por banco (imóveis) ou todas (Home Equity e Car Equity).</>,
                      <>Car Equity: a etapa de ofertas vem <b>ligada</b> e pode ser desligada no backoffice (Rotas › Regras & Integração › Jornada › "Etapa de ofertas", chave <Code>show_offers_step</Code>; sem a chave = ligada). Ligada: Seu veículo · Sua renda · Seu crédito (botão "Consultar condições") · Ofertas (botão "Solicitar análise") · Seus dados · Solicitação enviada. Simula com <Code>tipoCredito</Code> CGA e o valor do veículo no lugar do valor do imóvel, como no exemplo da doc; a renda vai na simulação e no envio; o e-mail do envio traz as condições simuladas. Sem condição, o cliente vê "Nenhuma oferta disponível" e não envia. Desligada: Seu veículo · Sua renda · Seu crédito (botão "Continuar") · Seus dados · Solicitação enviada, sem simulação; o servidor recusa simulação, e o e-mail traz só os valores enviados.</>,
                      <><b>Produtos do Car Equity:</b> só os da chave <Code>visible_bank_conditions</Code> da rota (Rotas › Regras & Integração › "Condições exibidas por banco"), hoje <Code>{"Flow = CGA_PRICE"}</Code>. A simulação é pedida sem o código do produto (<Code>idProduto</Code>), e o filtro é feito aqui: o que vier fora da lista não é gravado nem mostrado. O código só vai no pedido das parcelas, junto com o banco. Sem a chave, aparecem também Crédito Pessoal e Cheque Especial, que são só referência do site da FlowCredi. Com uma opção só, o carrossel não aparece.</>,
                      <><b>Profissão no Car Equity:</b> o campo mostra todas as profissões que combinam com o que o cliente digita, com rolagem, também pelos sinônimos ("carreteiro" traz o motorista de caminhão) e no feminino ("advogada" traz Advogado). "engenh" traz mais de 60; "engenheiro e" diminui a lista. A lista vem inteira da <Code>profession-query</Code> uma vez por visita, e a busca é na tela (<Code>src/services/profession.ts</Code>). Quem não acha a sua continua com o que escreveu, e sem a lista o campo é de texto comum. A FlowCredi recebe o texto do campo, com até 80 letras; o código da CBO não é enviado.</>,
                      <>Limite do Car Equity: até 80% do valor do veículo, menos o saldo devedor, em até 60 meses. Valor em <Code>rules.max_loan_percentage</Code> (Rotas › Regras & Integração › "Máx. do crédito sobre o bem"); sem a chave, vale 100%. O simulador da FlowCredi recusa crédito perto ou acima do valor do veículo, e o cliente vê "Serviço indisponível". Ao trocar o número, trocar também a 1ª pergunta frequente da rota.</>,
                      <>Limite de Imóveis: até 80% do valor do imóvel no geral e no residencial, em até 420 meses (site da FlowCredi). Comercial, terreno e demais: 70%, a confirmar com a FlowCredi. Valores em <Code>rules.max_financing_percentage</Code> e <Code>rules.subcategory_limits</Code> (Rotas › Regras & Integração); sem a chave, vale 80%.</>,
                      <>Parcelas mês a mês: pedidas com banco + produto, sem a seguradora (com ela a FlowCredi não devolve a tabela). Se a resposta vier de outra condição (outro banco, produto ou seguradora), é descartada: no card o banco fica sem a tabela; na gaveta de detalhe aparece o erro.</>,
                      <>Entrada, valor financiado e prazo: a tela, a gaveta e o e-mail mostram os que a FlowCredi devolveu para a condição (<Code>valorEntrada</Code> = imóvel − subsídio − financiado). Se a entrada muda de banco para banco, o texto geral não mostra entrada. Simulação sem esses campos mostra os valores pedidos.</>,
                      <><b>Caixa das ofertas:</b> um desenho só no resultado de veículos e no passo de ofertas de imóveis, Home e Car Equity (<Code>shared/simulations/OfferValues.tsx</Code>) e nos e-mails (<Code>financial-gateway/email-offer-box.ts</Code>): parcela em cima e, embaixo, entrada (quando existe), valor e CET. Home e Car Equity mostram "Valor solicitado", o que o cliente pediu; imóveis e veículos, "Valor financiado". Em caixa com menos de 400 px, ou no e-mail aberto no celular, o valor fica acima da parcela ("R$ 80.000,00 em") e embaixo ficam a entrada e o CET. A altura e as linhas não mudam ao trocar de opção.</>,
                      <><b>Parcelas iguais e diferentes (FlowCredi):</b> iguais aparecem como "12x R$ 1.000,00 /mês*", sem "Ver detalhes"; diferentes, com a 1ª e a última parcela e o "Ver detalhes", que mostra mês a mês. São iguais quando a 1ª e a última batem nos centavos e, com a tabela mês a mês, todos os meses também. No Price, juros e amortização são iguais, mas a parcela inclui seguros (MIP e DFI) e tarifa, e o MIP diminui com o saldo devedor: quase sempre a 1ª é maior. Nada é calculado aqui. Regra em <Code>_shared/installment-text.ts</Code>; textos do "*" em <Code>flowcredi/offer-notes.ts</Code>.</>,
                      <><b>Botão que consulta as taxas:</b> "Consultar condições" em Imóveis, Home Equity e Car Equity. Enquanto espera a FlowCredi, o botão mostra "Consultando condições...", depois de 8 segundos "Comparando condições..." e, depois de 15, "Finalizando as consultas...". A troca é por tempo. No envio, "Enviar solicitação" vira "Enviando...".</>,
                      <><b>Percentual no valor:</b> ao arrastar a barra ou editar o campo, um balão mostra quanto o valor representa do imóvel (Imóveis e Home Equity) ou do veículo (Car Equity), arredondado. Com saldo devedor, o máximo fica abaixo do limite da rota: imóvel de R$ 500 mil, limite de 60% e saldo de R$ 100 mil = até R$ 200 mil, 40%. Só exibição: não entra em conta nem no envio. Prazo e parcelas não têm balão. Código em <Code>shared/SliderCustomizado.tsx</Code> (<Code>percent</Code>) e <Code>percentOf</Code>.</>,
                      <><b>Botão do passo de ofertas:</b> "Solicitar análise" em Imóveis, Home Equity e Car Equity. Ele só leva ao próximo passo: a solicitação vai para a FlowCredi no "Enviar solicitação".</>,
                      <><b>E-mail ao cliente:</b> um só, no "Enviar solicitação", nos três produtos. Quem só simulou não recebe e-mail: a simulação fica em Minhas simulações. Traz o protocolo (o <Code>processoId</Code> da FlowCredi), os valores enviados, as condições da última simulação gravada, "Ver minhas simulações" e, com contato na rota, "Continuar pelo WhatsApp"; em imóveis, também "Consultar oferta". Sem condições gravadas (Car Equity sem a etapa de ofertas), sai só com os valores enviados. Se a montagem falhar, a solicitação segue enviada e o e-mail não sai. Código em <Code>financial-gateway/flowcredi-lead-email.ts</Code>.</>,
                      <><b>WhatsApp:</b> só para quem enviou, porque a FlowCredi acha o cliente pelo protocolo. Com o contato na rota, "Continuar pelo WhatsApp" aparece no último passo, no e-mail do envio e no card de Minhas simulações. Sem envio ou sem protocolo, não aparece em lugar nenhum. A mensagem leva o produto, o protocolo e o nome do cliente, nunca o documento. Home Equity e Car Equity dizem o crédito e o prazo. Imóveis diz o lote (número do lote e da oferta), o evento, a entrada e o valor financiado que a FlowCredi devolveu: entrada diferente por banco não aparece; financiado diferente por banco mostra o valor pedido. No card de imóveis a entrada não aparece, e o financiado só quando é o mesmo em todos os bancos. O texto fica em <Code>flowcredi/whatsapp-message.ts</Code> (site) e <Code>financial-gateway/flowcredi-whatsapp.ts</Code> (e-mail), e os dois precisam ser iguais.</>,
                    ],
                  },
                  {
                    q: "Como o lead é enviado?",
                    a: <>Pela API de Processos (<Code>POST /processos</Code>), em <Code>financial-gateway/flowcredi-*-service.ts</Code>:</>,
                    bullets: [
                      <>Falha da FlowCredi na simulação (fora do ar, erro ou sem resposta): fica como Falha (8) no backoffice, com o motivo, já na primeira tentativa, como no cartão e na Fandi. Erro de preenchimento (ex.: renda abaixo do mínimo) não é gravado.</>,
                      <>Primeiro os aceites na API de Termos (<Code>/acceptances/batch</Code>, com IP, navegador, a versão do texto exibido e <Code>metadata.refId</Code> quando há simulação). A versão é obrigatória: se o texto oficial não carregou na tela, o envio para antes.</>,
                      <>Aceito = 201 (gravado), 200 (já existia) ou 207 com todos os itens "ok"/"alreadyAccepted". Recusado (207 com recusa, erro ou sem resposta): nenhum processo; o registro fica como Falha (8) com o detalhe.</>,
                      <>Textos dos aceites: Política de Privacidade e SCR usam o texto do checkbox e o nome do link oficiais da FlowCredi (<Code>checkboxLabel</Code>/<Code>linkLabel</Code> da API de termos), gravados em <Code>orchestrator_configs.consent_configs</Code>; o Termo de Uso mantém o nosso (a FlowCredi não publica). No texto oficial, <Code>---</Code> vira separador e <Code>&gt;</Code> vira citação; erro ao carregar aparece como veio (ex.: HTTP 500).</>,
                      <>Processo criado (só 201, como na doc): <Code>processoId</Code> em <Code>external_operation_id</Code>, retorno em <Code>simulations.raw_payload.gateway_response</Code>, status Enviado (11). Qualquer outra resposta (400 dados inválidos, 409 processo já existe ou CPF duplicado) vira Falha; <Code>code</Code> e <Code>details</Code> ficam em <Code>raw.detail.process</Code>. 201 sem <Code>processoId</Code> também vira Falha, com alerta interno. Falha no envio (termos, processo, rede ou token): o cliente vê só "Não conseguimos enviar sua proposta agora. Tente novamente em instantes."; a mensagem original fica em <Code>raw.detail.message</Code>. Antes do envio conferimos os limites da doc: nome 3 a 200, e-mail até 200, celular com DDD (10 ou 11 dígitos), cidade do imóvel até 100, prazo mínimo do Home Equity 12 meses quando a configuração não tiver.</>,
                      <>Home Equity, CEP do imóvel: a 1ª tela pede o CEP (obrigatório) e o servidor manda em <Code>dados_imovel.cep_imovel</Code> (00000-000). A doc só exige o tipo do imóvel no CGI, mas o banco Bari recusa sem o CEP. Fica gravado em <Code>simulation_collateral_home.collateral_details.zip_code</Code> e aparece em Garantia no backoffice (tela e PDF).</>,
                      <>Home Equity, estado e cidade pelo CEP: com o CEP completo, a 1ª tela busca no ViaCEP (<Code>src/services/viacep.ts</Code>, pela Edge Function <Code>address-query</Code>; só o CEP é enviado) e preenche estado e cidade, que ficam travados (para mudar, o cliente troca o CEP). Durante a consulta todos os campos ficam bloqueados, com o ícone girando no CEP. CEP não encontrado, ViaCEP fora ou mais de 5 s: os dois campos abrem para o cliente escolher, com a lista de cidades do IBGE. Trocar o CEP refaz a busca e substitui os dois. "Não sei o CEP" abre um painel lateral (<Code>CepSearchSheet.tsx</Code>) que acha o CEP por estado, cidade e rua, também no ViaCEP. Abreviações (Av., Prof., Dr.) são completadas; o número, opcional, filtra a lista pela faixa de cada CEP e não é enviado. O ViaCEP devolve no máximo 50 CEPs por busca; depois de toda busca aparece o link do site dos Correios. O endereço digitado ali não é gravado. Ordem dos campos: tipo, CEP, estado, cidade, valor, quitado e saldo devedor.</>,
                      <>Ambiente pela config (<Code>integration_details.partner_environment</Code>); token em <Code>FLOWCREDI_API_KEY</Code>.</>,
                      <>Backoffice e telas: o número do processo aparece como "Processo FlowCredi" (o <Code>refId</Code> é o id da simulação); UFs e motivos do Car Equity em ordem alfabética, "Outros" no fim; Galpão é aceito no Home Equity ("pode ser qualquer galpão", resposta da FlowCredi).</>,
                      <>Alertas internos por e-mail, como na Fandi: token recusado (401/403 na API de Termos ou de Processos) e proposta recusada por dado inválido (400, com a mensagem e o <Code>code</Code> da FlowCredi) e processo criado sem <Code>processoId</Code>. No webhook: assinatura inválida e token ausente ou recusado na API de Bancos (no máximo um por hora por tipo, contado para todas as instâncias).</>,
                    ],
                  },
                  {
                    q: "Como funciona o aviso de status?",
                    a: <>Rota <Code>financial-gateway-webhook/flowcredi</Code>, evento <Code>bank.status_changed</Code>:</>,
                    bullets: [
                      <>Assinatura HMAC-SHA256 de <Code>{"{timestamp}.{corpo}"}</Code> com <Code>FLOWCREDI_WEBHOOK_SECRET</Code>: horário em segundos e assinatura com o prefixo <Code>sha256=</Code>, como na doc (hexadecimal ou base64, a doc não diz). Limite: 60 chamadas por minuto por IP (429 acima disso; a FlowCredi reenvia). Sem prazo de validade (a doc não define). Inválida: 401 e alerta interno; segredo ausente: 503.</>,
                      <>Respostas: aviso com defeito (corpo grande, JSON inválido, sem <Code>processId</Code>): 400. Tipo diferente de <Code>bank.status_changed</Code>: 200, ignorado. <Code>processId</Code> que ainda não é nosso: 200, e o aviso fica guardado; se a simulação for salva, ele é aplicado; se continuar sem existir depois de 1 minuto, sai um alerta de Segurança (no máximo um por hora). Aviso repetido (mesmo <Code>id</Code>): 200, ignorado. Sem limite de avisos por hora e sem formato exigido para o <Code>processId</Code> (o exemplo da doc é "proc-1").</>,
                      <>Não grava o status do aviso: confirma na Process Bank API. Nosso token ausente ou recusado (401/403): 503 e alerta interno; processo não encontrado (404): 200, ignorado.</>,
                      <>Só grava quando o quadro dos bancos muda (status, etapa, valores, taxas, proposta; a hora sozinha não conta): uma linha em <Code>simulation_updates</Code> e o status da simulação. Dois avisos ao mesmo tempo do mesmo processo são feitos um de cada vez. Erros vão ao log com <Code>logError</Code>.</>,
                      <>Consulta a Process Bank API no ambiente gravado na própria simulação (<Code>raw_payload.partner_environment</Code>, gravado no envio). Sem o campo: produção. A etapa do status vem de <Code>STAGE_OF_STATUS</Code> (<Code>_shared/types.ts</Code>). O webhook lê e grava <Code>simulations</Code> e <Code>simulation_updates</Code> e usa o de-para dos bancos (<Code>financial_institution_partners</Code>): o <Code>db_edge_worker</Code> não pode ler <Code>orchestrator_configs</Code> nem <Code>status_types</Code>.</>,
                      <>A FlowCredi manda o aviso a todos os webhooks cadastrados (dev e homologação). O ambiente onde a simulação não existe responde 200, guarda o aviso como pendente e, depois de 1 minuto, manda o alerta "Webhook: aviso que não é de simulação nossa". Entre dev e homologação isso é esperado: é a proposta do outro ambiente.</>,
                      <>De-para do status de cada banco: tabela <Code>result_partner_types</Code> (<Code>partner_id</Code> 3, <Code>description</Code> = código da FlowCredi). Cadastrados os 12 status que a FlowCredi informou: NAO_ENVIADO, ENVIANDO, ENVIADO e AGUARDANDO_RETORNO → Enviado; EM_ANALISE e APROVADO_CONDICIONAL → Em análise; PENDENTE → Com pendência (o banco apontou uma pendência na proposta, por exemplo de documentação; a FlowCredi não informa os tipos); PRE_APROVADO → Pré-aprovado; APROVADO → Aprovada; REPROVADO → Recusada; CANCELADO → Cancelada; ERRO → Falha. Código novo não conta para o status: entra em Configuração → Resultados, aba "Pendentes", e gera um alerta por e-mail, uma vez por código. Ao associar o status na tela, as simulações que esperavam são corrigidas, sem mudar código. O id da linha que decidiu o status vai em <Code>result_partner_id</Code>.</>,
                      <>Status da simulação = o mais avançado entre os bancos com de-para (ex.: um banco aprovado e outro com erro → Aprovada). Regra nossa: a FlowCredi mandou a lista de status, mas não define qual banco prevalece. Empate (ex.: dois aprovados): o de maior prazo e, nele, a menor taxa de juros; na simulação, a condição principal gravada segue a mesma regra. Provisório: o critério pedido é o CET, que vem na simulação, mas não no retorno dos bancos. Nenhum banco com de-para → a simulação fica com o status que tinha. A etapa da FlowCredi (<Code>stage</Code>) não é usada: a nossa etapa sai do nosso status.</>,
                      <>Retorno por banco: o detalhe da simulação (backoffice) mostra o quadro <b>Retorno dos bancos</b> com o último aviso: banco, <b>Status</b> (o nosso, pelo de-para <Code>result_partner_types</Code> → <Code>status_types</Code>, mesmo padrão da Fandi; código pendente ou ignorado → "Sem de-para"), <b>Status/Etapa parceiro</b> (o que a FlowCredi mandou, ex. APROVADO/PRE_ANALISE), valor aprovado, prazo, taxa, nº da proposta no banco, atualizado em e a caixa <b>Retorno do Parceiro / Motivo</b> (igual à Fandi). A tradução é feita na tela. O webhook grava a resposta inteira de cada banco e o aviso inteiro, sem segredos (<Code>raw_payload.event</Code>). Vem de <Code>simulation_updates.simulation_details.banks</Code>, que <Code>get_backoffice_simulation_details</Code> devolve no histórico (o de-para da FlowCredi está no <Code>seed.sql</Code>). Sem logo neste quadro.</>,
                    ],
                  },
                  {
                    q: "O que é configuração, o que é secret e o que está nas etapas?",
                    a: <>Regra e texto ficam no banco, valor secreto fica nos secrets e a tela só mostra e coleta:</>,
                    extra: (
                      <HelpTable
                        head={["Onde fica", "O que é", "Onde se altera"]}
                        rows={[
                          [<><Code>orchestrator_configs.integration_details</Code></>, <><Code>partner_environment</Code> (<Code>staging</Code> ou <Code>production</Code>; vazio = produção) e <Code>urlWhatsApp</Code> ou <Code>whatsapp_number</Code> (botão da tela final, do e-mail do envio e de Minhas simulações, se preenchido).</>, <>Backoffice › Rotas › editar › "Regras &amp; Integração"</>],
                          [<><Code>orchestrator_configs.rules</Code> de Imóveis</>, <>Valores e prazos: <Code>max_financing_percentage</Code>, <Code>min_financed_amount</Code>, <Code>min_property_value</Code>, <Code>max_property_value</Code>, <Code>min_term_months</Code>, <Code>max_term_months</Code>, <Code>default_term_months</Code>, <Code>term_step_months</Code>, <Code>max_age_at_term_end_months</Code>. Por tipo de imóvel: <Code>subcategory_limits</Code>. Bancos: <Code>fixed_bank</Code> e <Code>visible_bank_conditions</Code>. Evento privado: <Code>allow_private_events</Code>.</>, <>Backoffice › Rotas › editar › "Regras &amp; Integração"</>],
                          [<><Code>orchestrator_configs.rules</Code> de Home Equity</>, <>Valores e prazos: <Code>max_loan_percentage</Code>, <Code>min_loan_amount</Code>, <Code>min_property_value</Code>, <Code>min_loan_term_months</Code>, <Code>max_term_months</Code>, <Code>default_term_months</Code>, <Code>term_step_months</Code>, <Code>max_age_at_term_end_months</Code>. Por tipo de imóvel: <Code>loan_percentage_by_type</Code> e <Code>blocked_property_types</Code>.</>, <>Backoffice › Rotas › editar › "Regras &amp; Integração"</>],
                          [<><Code>orchestrator_configs.rules</Code> de Car Equity</>, <>Valores e prazos: <Code>max_loan_percentage</Code>, <Code>min_loan_amount</Code>, <Code>min_vehicle_value</Code>, <Code>max_vehicle_age_years</Code>, <Code>max_term_months</Code>, <Code>max_age_at_term_end_months</Code>. Estados aceitos: <Code>allowed_licensing_states</Code>. Etapa de ofertas: <Code>show_offers_step</Code>. Produtos simulados: <Code>visible_bank_conditions</Code>.</>, <>Backoffice › Rotas › editar › "Regras &amp; Integração"</>],
                          [<><Code>orchestrator_configs.rules</Code> dos três</>, <><Code>min_monthly_income</Code> (renda mínima). Chave vazia = sem essa regra ou o padrão do produto.</>, <>Backoffice › Rotas › editar › "Regras &amp; Integração"</>],
                          [<><Code>orchestrator_configs</Code>: <Code>page_configs</Code>, <Code>page_faqs</Code> e <Code>consent_configs</Code></>, <>Textos do painel da oferta, rodapé, dúvidas e aceites do envio.</>, <>Backoffice › Rotas › editar › "Oferta &amp; Rodapé" e "LGPD &amp; FAQs"</>],
                          [<>Secrets</>, <><Code>FLOWCREDI_API_KEY</Code> (token do parceiro, um por ambiente) e <Code>FLOWCREDI_WEBHOOK_SECRET</Code> (confere os avisos).</>, <>Supabase › Edge Functions › Secrets</>],
                          [<>Etapas (steps)</>, <>Coletam os dados, mostram as ofertas e enviam. Os limites vêm de <Code>rules</Code> e o servidor confere de novo.</>, <>Código, em <Code>products/financial/imoveis</Code>, <Code>products/credit/home-equity</Code> e <Code>products/credit/auto-equity</Code></>],
                        ]}
                      />
                    ),
                  },
                  {
                    q: "Quais são as etapas da tela?",
                    a: <>Montadas pelo arquivo <Code>*.manifest.ts</Code> de cada produto. A simulação e o envio são chamadas separadas (<Code>EXECUTE_SIMULATION</Code> e <Code>SUBMIT_LEAD</Code>):</>,
                    extra: (
                      <HelpTable
                        head={["Produto", "Etapa", "Arquivo", "O que faz"]}
                        rows={[
                          [<>Imóveis</>, <>1. Simulação</>, <><Code>steps/Step1Simulation.tsx</Code></>, <>Valor a financiar, prazo e renda (opcional). Simula.</>],
                          [<>Imóveis</>, <>2. Ofertas</>, <><Code>steps/Step2Offers.tsx</Code></>, <>Condições dos bancos.</>],
                          [<>Imóveis</>, <>3. Seus dados</>, <><Code>steps/Step3PersonalData.tsx</Code></>, <>Confere os dados, pede os aceites e envia.</>],
                          [<>Imóveis</>, <>4. Solicitação enviada</>, <><Code>steps/Step4Confirm.tsx</Code></>, <>Tela final.</>],
                          [<>Home Equity</>, <>1. Seu imóvel</>, <><Code>steps/Step1Property.tsx</Code></>, <>Tipo, CEP, estado, cidade, valor, se está quitado e saldo devedor.</>],
                          [<>Home Equity</>, <>2. Simulação</>, <><Code>steps/Step2Simulation.tsx</Code></>, <>Valor do crédito, prazo e renda (opcional). Simula.</>],
                          [<>Home Equity</>, <>3. Ofertas</>, <><Code>steps/Step3Offers.tsx</Code></>, <>Condições dos bancos.</>],
                          [<>Home Equity</>, <>4. Seus dados</>, <><Code>steps/Step4PersonalData.tsx</Code></>, <>Confere os dados, pede os aceites e envia.</>],
                          [<>Home Equity</>, <>5. Solicitação enviada</>, <><Code>steps/Step5Confirm.tsx</Code></>, <>Tela final.</>],
                          [<>Car Equity</>, <>Seu veículo</>, <><Code>steps/Step1Vehicle.tsx</Code></>, <>Placa, UF, ano, valor e situação do veículo.</>],
                          [<>Car Equity</>, <>Sua renda</>, <><Code>steps/Step2Income.tsx</Code></>, <>Renda, situação profissional, profissão (com sugestões) e restrição.</>],
                          [<>Car Equity</>, <>Seu crédito</>, <><Code>steps/Step3Credit.tsx</Code></>, <>Valor, parcelas e motivo. Simula só com a etapa de ofertas ligada.</>],
                          [<>Car Equity</>, <>Ofertas</>, <><Code>steps/Step4Offers.tsx</Code></>, <>Não aparece com <Code>show_offers_step</Code> desligado.</>],
                          [<>Car Equity</>, <>Seus dados</>, <><Code>steps/Step5PersonalData.tsx</Code></>, <>Confere os dados, pede os aceites e envia.</>],
                          [<>Car Equity</>, <>Solicitação enviada</>, <><Code>steps/Step6Confirm.tsx</Code></>, <>Tela final.</>],
                        ]}
                      />
                    ),
                  },
                ]}
              />
            </HelpTab>

            {/* ================================================================ */}
            {/* BANCO DE DADOS                                                   */}
            {/* ================================================================ */}
            <HelpTab value="database">
              <HelpCard
                title="Tabelas, RLS e migrations"
                description="Como o banco é protegido e como mudar a estrutura sem abrir brecha."
                items={[
                  {
                    q: "Como o RLS protege as tabelas?",
                    a: <>Todas as tabelas de <Code>public</Code> têm RLS ligado: sem política, ninguém lê nem grava. Hoje as políticas são só de leitura; toda gravação passa por Edge Functions (<Code>db_edge_worker</Code>) ou RPCs <Code>security definer</Code>:</>,
                    bullets: [
                      <><Code>Leitura_Staff</Code>: leitura para usuário logado no backoffice cujo cargo (<Code>backoffice_users.role</Code>) está na lista, conferido por <Code>check_user_role(ARRAY[...])</Code>. É a segunda barreira: nenhuma tabela dá permissão ao navegador, e a leitura é só por função do banco.</>,
                      <><Code>Sem_Acesso_Direto</Code>: nega o navegador nas tabelas só do servidor (ex.: <Code>backoffice_users</Code>, <Code>allowed_email_domains</Code>, <Code>login_history</Code>, <Code>edge_rate_limits</Code>, <Code>simulation_events</Code> e as <Code>screening_*</Code>). Tabela nova: nada para <Code>anon</Code>/<Code>authenticated</Code>; leitura do backoffice por RPC.</>,
                    ],
                  },
                  {
                    q: "Como escrever uma migration sem perder segurança?",
                    a: <>Regras completas no <Code>AGENTS.md</Code> (seção Migrations):</>,
                    bullets: [
                      <>Tabela nova ou recriada declara RLS, políticas, permissões (<Code>revoke all … from anon, authenticated</Code> e depois só o necessário), triggers, chaves estrangeiras e índices.</>,
                      <>Recriar tabela: copiar os dados antes dos triggers, mesmos nomes, tudo entre <Code>begin</Code> e <Code>commit</Code>.</>,
                      <>Funções <Code>security definer</Code> sempre com <Code>search_path</Code> fixo; o SQL vai no comentário <Code>[BANCO]</Code> do arquivo que usa a função.</>,
                      <>O SQL fica em <Code>Claude outputs/</Code> com nome datado e é rodado em cada ambiente; depois, conferir dados, colunas, políticas, triggers, índices e permissões.</>,
                    ],
                  },
                  {
                    q: "Como as visitas se separam das simulações?",
                    a: <>Dois grupos de tabelas:</>,
                    bullets: [
                      <><b>Visitas:</b> <Code>visits</Code>, <Code>visit_updates</Code>, <Code>visit_entities</Code> (dono da visita, um só: índice único <Code>visit_entities_visit_id_key</Code>) e <Code>visit_consents</Code>. Guardam UTMs, IP, navegador e cada passo. Visita sem login fica sem linha em <Code>visit_entities</Code> até o login.</>,
                      <><b>Simulações:</b> <Code>simulations</Code> e as tabelas ligadas a ela (atualizações, garantias, auditoria).</>,
                      <><b>Eventos:</b> <Code>simulation_events</Code>, uma linha por etapa da simulação, por aviso de parceiro e por consulta que falhou, com o produto e a tela (aba Falhas). Guarda os números da visita e da simulação sem ligação obrigatória, porque o aviso pode chegar antes delas ou ser falso.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="RPCs e jobs do banco"
                description="Funções que rodam dentro do Postgres, chamadas pela tela (RPC) ou pelo próprio banco num horário (pg_cron)."
                items={[
                  {
                    q: "O que é uma RPC aqui, e quando usar?",
                    a: <>Uma função do Postgres chamada pela tela (<Code>supabase.rpc('nome', {"{...}"})</Code> ou <Code>POST /rest/v1/rpc/nome</Code>). As do backoffice (<Code>get_backoffice_*</Code>, <Code>save_*</Code>, <Code>create_*</Code>, <Code>toggle_*</Code>) são <Code>security definer</Code>, com <Code>search_path</Code> fixo, e conferem usuário, cargo e escopo:</>,
                    bullets: [
                      <>Uma etapa a menos (tela direto no banco, sem Edge Function no meio).</>,
                      <>Já sabe quem chamou (<Code>auth.jwt()</Code>/<Code>auth.email()</Code>).</>,
                      <>Serve para ler, conferir e gravar algo simples. HMAC, chamada a outro serviço ou processamento em lote ficam em Edge Function.</>,
                    ],
                  },
                  {
                    q: "O que faz a get_backoffice_session()?",
                    a: <>Autoriza o funcionário no backoffice (chamada por <Code>AuthContext.tsx</Code>):</>,
                    bullets: [
                      <>Lê o e-mail de <Code>{"auth.jwt() ->> 'email'"}</Code>, nunca de um parâmetro.</>,
                      <>Busca em <Code>backoffice_users</Code> por <Code>LOWER(email)</Code> e devolve <Code>{"{ error: 'user_does_not_exist' | 'user_inactive' }"}</Code> ou o perfil (<Code>role</Code>, <Code>allowed_partners</Code>, <Code>allowed_products</Code>).</>,
                      <>É o único jeito de a tela ver essa tabela.</>,
                    ],
                  },
                  {
                    q: "O que faz a log_access_event(...)?",
                    a: <>Grava uma linha em <Code>login_history</Code> (a trilha da Auditoria):</>,
                    bullets: [
                      <>Parâmetros: <Code>p_event</Code>, <Code>p_success</Code>, <Code>p_origin_page</Code>, <Code>p_origin_function</Code>, <Code>p_failure_reason</Code>. A pessoa vem de <Code>auth.email()</Code>.</>,
                      <>Só aceita eventos da lista (<Code>login</Code>, <Code>refresh</Code>, <Code>logout</Code>, <Code>failed_attempt</Code>, <Code>blocked</Code>, <Code>page_view</Code>, <Code>ui_error</Code>) e páginas da lista (inclui as do Sandbox, Origem, Rate limit e as de Alertas e Usuários do Screening). Tela nova do backoffice precisa entrar nessa lista; fora dela, a Auditoria grava <Code>/backoffice/unknown_route</Code>.</>,
                      <>Tem limite de chamadas, confere se é funcionário, corta textos longos e identifica aparelho e sistema pelo navegador.</>,
                      <>IP pela regra SBXW-17 e navegador limitado a 500 caracteres. Execução só para <Code>authenticated</Code>.</>,
                    ],
                  },
                  {
                    q: "O que faz a has_backoffice_access(login)?",
                    a: <>Usada no login do hub para a marca <Code>backofficeAccess</Code>:</>,
                    bullets: [
                      <>Devolve só sim ou não: existe usuário ativo em <Code>backoffice_users</Code> com esse <Code>sbx_login</Code> (sem diferenciar maiúsculas).</>,
                      <><Code>security definer</Code>, <Code>search_path</Code> fixo; execução só para <Code>db_edge_worker</Code>.</>,
                    ],
                  },
                  {
                    q: "De onde vem a localização das visitas e simulações?",
                    a: <>Da própria gravação: a <Code>captureInfrastructure</Code> chama a <Code>resolveGeoFallback</Code> (<Code>_shared/infrastructure.ts</Code>), que procura o IP na memória da função, depois no cache de IPs do banco (<Code>ip_geo_cache</Code>) e, só se não achar, consulta o ipgeolocation.io (secret <Code>IP_GEOLOCATION_API_KEY</Code>):</>,
                    bullets: [
                      <>A tela nunca fica presa: espera de no máximo 2 s no serviço (o cache sempre espera o banco, que a gravação usa logo depois); depois de uma falha do serviço (sem resposta, recusa, limite do dia) as consultas pausam por 60 s; respostas ficam 1 h na memória da função e, no cache de IPs, pela validade da tela Cache de IPs.</>,
                      <>Sem resposta, sem a chave ou IP local: grava "N/A" e segue. Se o serviço souber só o país, grava o país e "N/A" no estado e na cidade.</>,
                      <>Plano gratuito: 1.000 consultas por dia (zera 00:00 UTC). Passou disso, grava "N/A" até virar o dia.</>,
                      <>O <Code>cf-ipcountry</Code> só chega ao banco. Nas Edge Functions chegam só <Code>cf-connecting-ip</Code>, <Code>cf-ray</Code>, <Code>cf-visitor</Code>, <Code>cf-worker</Code>, <Code>cf-ew-via</Code> e <Code>x-forwarded-*</Code>.</>,
                    ],
                  },
                  {
                    q: "Como funciona a tela Rate limit?",
                    a: <>Menu Segurança → Rate limit (<Code>/backoffice/rate-limit</Code>), só admin, no formato da Auditoria. Mostra as chamadas barradas (erro 429) por passar do limite de cada Edge Function, do site e do backoffice, gravadas em <Code>edge_rate_limit_blocks</Code>.</>,
                    bullets: [
                      <><b>Uma linha</b> por função, IP e janela estourada, com a quantidade de chamadas barradas, o limite e o último bloqueio.</>,
                      <><b>Filtros:</b> período (pelo último bloqueio) e busca por função ou IP. Os cartões do alto seguem os filtros.</>,
                      <><b>Clique na linha:</b> painel com todas as visitas ao site e os acessos ao backoffice daquele IP, numa lista só, por data.</>,
                      <><b>E-mail:</b> sai no 1º bloqueio e de novo em 10, 50 e 200 bloqueios na última hora, por função e IP. A lista mostra todos.</>,
                      <>Os bloqueios ficam 90 dias (job <Code>edge_rate_limits_cleanup</Code>). A tela mostra também o limite de cada função, só para leitura, com o link para mudar em Configuração › Parâmetros.</>,
                      <>RPCs <Code>get_backoffice_rate_limit_blocks</Code> e <Code>get_backoffice_ip_transactions</Code>; o SQL, explicado e com a versão, fica no topo de <Code>backoffice.rate-limit.lazy.tsx</Code>.</>,
                    ],
                  },
                  {
                    q: "Como funciona a tela Cache de IPs?",
                    a: <>Menu Segurança → Cache de IPs (<Code>/backoffice/ip-cache</Code>), só admin. Mostra a localização dos IPs já consultados no ipgeolocation.io, que o site e o backoffice reaproveitam sem consultar de novo enquanto estiver na validade (tabela <Code>ip_geo_cache</Code>).</>,
                    bullets: [
                      <><b>Lista:</b> só os IPs na validade, do mais novo para o mais antigo, com país, estado, cidade, quando foi consultado e quando vence. Sem busca e sem edição.</>,
                      <><b>Validade do cache:</b> só mostrada aqui (parâmetro <Code>ip_geo_cache.validity_hours</Code> da <Code>app_settings</Code>, de 1 a 72 horas, padrão 24), com o link para mudar em Configuração › Parâmetros. Vale na hora, para a leitura do cache e para o job <Code>ip_geo_cache_cleanup</Code>, sem limpar o cache.</>,
                      <><b>Limpar cache:</b> apaga todos os IPs, depois de confirmar. Não perde nada: cada IP volta a ser consultado no serviço na próxima vez. A tela mostra a última limpeza pela tela (quando, quem e quantos).</>,
                      <>Sem limpar, o job <Code>ip_geo_cache_cleanup</Code> apaga os vencidos de hora em hora (aba Crons). A tela mostra a última execução dele (quando, se deu certo e quantos IPs vencidos apagou), lida do histórico do pg_cron (<Code>cron.job_run_details</Code>); ela não grava na <Code>app_settings</Code>.</>,
                      <>RPCs <Code>get_backoffice_ip_geo_cache</Code> e <Code>delete_backoffice_ip_geo_cache</Code>; o SQL fica no topo de <Code>backoffice.ip-cache.lazy.tsx</Code>.</>,
                    ],
                  },
                  {
                    q: "Como funciona a tela Parâmetros?",
                    a: <>Menu Configuração → Parâmetros (<Code>/backoffice/settings</Code>), só admin. Um lugar só para os parâmetros do app que não são de rota (tabela <Code>app_settings</Code>). As telas de cada assunto, como Cache de IPs, só mostram o valor.</>,
                    bullets: [
                      <><b>Lista:</b> por assunto, cada parâmetro com nome, descrição, valor, limites, padrão e quem mudou e quando. Hoje: Cache de IPs › Validade do cache (horas), de 1 a 72, padrão 24; e Rate limit › uma linha por Edge Function (chamadas por minuto por IP, de 1 a 300, padrão do <Code>registry.ts</Code>).</>,
                      <><b>Salvar:</b> um por parâmetro. O banco confere o tipo e os limites de novo e grava quem mudou. Vale na hora.</>,
                      <><b>Parâmetro novo:</b> entra só na função do banco <Code>app_setting_rules</Code> (chave, assunto, nome, tipo, mínimo, máximo e padrão) e no <Code>supabase/seed.sql</Code>. A tela lê a lista do banco e não tem lista própria.</>,
                      <>RPCs <Code>get_backoffice_app_settings</Code> e <Code>save_backoffice_app_setting</Code>; o SQL fica no topo de <Code>backoffice.settings.lazy.tsx</Code>.</>,
                    ],
                  },
                  {
                    q: "Como funciona a tela Bancos?",
                    a: <>Menu Configuração → Bancos (<Code>/backoffice/financial-institutions</Code>), só admin. Cadastra os bancos (<Code>financial_institutions</Code>) e o de-para dos parceiros (<Code>financial_institution_partners</Code>). O botão de instruções muda com a aba: "Como cadastrar", "Como associar" ou "Como atualizar".</>,
                    bullets: [
                      <><b>Abas:</b> "Cadastrados" (todos), "Pendentes" (códigos que os parceiros mandaram e ainda não têm banco) e "Sem logo" (os bancos da primeira aba que estão sem logo). O número ao lado é a quantidade; em "Pendentes" ele fica azul quando há código para resolver. O botão "Novo banco" aparece só em "Cadastrados".</>,
                      <><b>Banco:</b> código COMPE (o número no Banco Central) e nome. Sem COMPE, o sistema dá um número interno, a partir de 9001. O código não muda depois de cadastrado, e banco não é apagado, só inativado.</>,
                      <><b>Código no parceiro:</b> cada parceiro chama o banco do seu jeito. A Fandi manda um código dela (326 = BV, COMPE 413); a FlowCredi manda o nome. Cadastre esse texto no banco certo; maiúscula e acento não fazem diferença.</>,
                      <><b>Banco desconhecido:</b> a simulação é gravada com o banco vazio, o código entra sozinho na aba "Pendentes", com a data em que chegou e quantas simulações estão sem banco por causa dele, e sai um alerta (uma vez por banco). O código fica em <Code>simulation_details.financial_institution_partner_code</Code>.</>,
                      <><b>Associar:</b> na aba "Pendentes", clique em "Associar" na linha. No painel, escolha um banco já cadastrado ou use "Cadastrar banco novo", que abre o cadastro com o código preenchido. Ao salvar, as simulações e consultas que já chegaram com aquele código recebem o banco, e a tela mostra quantas.</>,
                      <><b>Ignorar:</b> para o que não é banco. O código sai da contagem e vai para o fim da lista; "Voltar" desfaz. Novas simulações com ele continuam sem banco.</>,
                      <><b>Quem cadastrou e quem alterou:</b> o cadastro pela tela grava o e-mail de quem criou (<Code>created_by</Code>). A edição do banco mostra a data e o e-mail de quem salvou por último (<Code>updated_by</Code>). Sem e-mail: nunca alterado pela tela.</>,
                      <><b>Logo:</b> uma imagem PNG, JPG ou WebP (até 5 MB) gera duas versões no bucket <Code>logos</Code>: <Code>{"<banco>_400_400.png"}</Code> para as telas e <Code>{"<banco>_email_96.png"}</Code> para os e-mails. Tamanho, borda e cor de fundo são ajustados com a prévia ao lado. O arquivo das telas é quadrado (a tela arredonda o canto); o de e-mail já sai com o canto arredondado e transparente. Logo trocada pode levar até 1 hora para aparecer. O endereço gravado é o da API do ambiente: <Code>supabase.co</Code> ou o domínio próprio, em <Code>sbxos.com</Code> ou <Code>superbid.net</Code>. Outro endereço é recusado.</>,
                      <><b>Retorno da FlowCredi (webhook):</b> a simulação recebe o banco de status mais avançado, o mesmo que define o status. Só recusas: o banco não muda.</>,
                      <><b>Retorno da Fandi (webhook):</b> o <Code>CodigoBacen</Code> só é gravado se for de um banco cadastrado; senão, a simulação fica sem banco e sai um alerta.</>,
                      <>O SQL da tabela, das RPCs e das políticas do bucket, explicado, fica no topo de <Code>backoffice.financial-institutions.lazy.tsx</Code>. O de-para nas funções fica em <Code>_shared/financial-institutions.ts</Code>.</>,
                    ],
                  },
                  {
                    q: "Como funciona a tela Categorias?",
                    a: <>Menu Configuração → Categorias (<Code>/backoffice/categories</Code>), só admin. Cadastra as categorias da Superbid (<Code>category_types</Code>) e diz qual é o nosso produto (<Code>product_types</Code>) para cada uma. O botão "Como cadastrar" abre o passo a passo.</>,
                    bullets: [
                      <><b>Abas:</b> "Cadastrados" e "Pendentes" (categorias que chegaram em ofertas e ainda não estão cadastradas). O número ao lado é a quantidade; em "Pendentes" ele fica azul quando há categoria para cadastrar. O botão "Nova categoria" aparece só em "Cadastrados".</>,
                      <><b>Código:</b> tem que ser o mesmo da categoria na Superbid (sbX), que vem na oferta; com outro número, a categoria não é reconhecida. Não muda depois de cadastrado, e categoria não é apagada, porque visitas, simulações e rotas apontam para ela.</>,
                      <><b>Nova categoria:</b> clique em "Nova categoria", preencha o código e o nome e escolha o produto (ou deixe "Sem produto"). As visitas e simulações que já chegaram com aquele código recebem a categoria, e a tela mostra quantas.</>,
                      <><b>Editar:</b> troca o nome ou o produto. O nome novo aparece também nas visitas e simulações antigas.</>,
                      <><b>Produto:</b> vale para a busca de lotes do produto (<Code>_shared/offer-query.ts</Code>) e para os parceiros marcados ao liberar um usuário (<Code>manage-backoffice-users</Code>).</>,
                      <><b>Categoria desconhecida:</b> a visita e a simulação são gravadas sem categoria e sai um alerta com o código e o nome ("Categoria nova a cadastrar", grupo Operação), no máximo um por hora por categoria, contado para todas as instâncias. O código fica em <Code>offer_details.category_id</Code> e aparece em "Pendentes", com a data em que chegou.</>,
                      <><b>Cadastrar uma pendente:</b> clique em "Cadastrar" na linha. O código e o nome já vêm preenchidos; escolha o produto e salve.</>,
                      <><b>Quem cadastrou e quem alterou:</b> o cadastro pela tela grava o e-mail de quem criou (<Code>created_by</Code>). A edição mostra a data e o e-mail de quem salvou por último (<Code>updated_by</Code>). Sem e-mail: nunca alterado pela tela.</>,
                      <>O SQL da tabela e das RPCs, explicado, fica no topo de <Code>backoffice.categories.lazy.tsx</Code>. A conferência da categoria nas funções fica em <Code>_shared/category-types.ts</Code>.</>,
                    ],
                  },
                  {
                    q: "Como funciona a tela Profissões?",
                    a: <>Menu Configuração → Profissões (<Code>/backoffice/professions</Code>), só admin. Guarda as profissões sugeridas no Car Equity (<Code>profession_types</Code>): a lista da CBO, do Ministério do Trabalho, e as cadastradas à mão. O botão "Sobre a lista" mostra a origem, a versão em uso e a frequência sugerida de atualização.</>,
                    bullets: [
                      <><b>Abas:</b> "Ativas", "Cadastradas à mão" e "Inativas", com busca por nome, sinônimo ou código.</>,
                      <><b>Quando atualizar:</b> uma vez por ano, ou quando o Ministério anunciar ocupações novas. A CBO não tem API: a atualização é por arquivo.</>,
                      <><b>Importar CBO, passo 1:</b> na página de downloads da CBO (o link está no painel), baixe <Code>cbo2002-ocupacao.csv</Code> e <Code>cbo2002-sinonimo.csv</Code>. Não mude nada neles.</>,
                      <><b>Passo 2:</b> clique em "Importar CBO", escolha os dois arquivos e preencha a data que aparece em "Atualizado em" na página do arquivo de ocupações. Ela vira a versão em uso (<Code>cbo_version</Code>).</>,
                      <><b>Passo 3:</b> clique em "Conferir". O painel mostra quantas entram, mudam, voltam e saem, e quais são. Nada foi gravado ainda.</>,
                      <><b>Passo 4:</b> clique em "Importar". Nada é apagado: a ocupação que saiu da CBO fica inativa, a inativada à mão continua inativa e a cadastrada à mão não muda. Se ela entrou na CBO (mesmo nome, ou o nome da CBO num sinônimo dela), recebe o código, o nome e os sinônimos do arquivo, sem repetir.</>,
                      <><b>Nova profissão:</b> para o que a CBO não tem, como "Do lar" e "Aposentado", ou que ela anunciou e ainda não publicou no arquivo. Aparece na lista com a marca "Cadastrada à mão" (<Code>is_manual</Code>), que não sai nem se ela entrar na CBO depois. Preencha o nome, que não se repete, e os sinônimos, um por linha.</>,
                      <><b>Aparece primeiro:</b> a profissão é sugerida assim que o cliente clica no campo, antes de digitar.</>,
                      <><b>Editar uma ocupação da CBO:</b> a próxima importação volta o nome e os sinônimos para os do Ministério. A marca "Aparece primeiro" fica.</>,
                      <><b>Quem cadastrou e quem alterou:</b> <Code>created_at</Code>, <Code>updated_at</Code>, <Code>created_by</Code> e <Code>updated_by</Code> aparecem na edição. <Code>seed</Code> = carga inicial.</>,
                      <><b>Inativar:</b> a profissão deixa de ser sugerida. As simulações já feitas não mudam.</>,
                      <>O SQL da tabela e das RPCs, explicado, fica no topo de <Code>backoffice.professions.lazy.tsx</Code>. A leitura dos arquivos fica em <Code>src/lib/cbo-csv.ts</Code>.</>,
                    ],
                  },
                  {
                    q: "Como funciona a tela Produtos?",
                    a: <>Menu Configuração → Produtos (<Code>/backoffice/products</Code>), só admin. Cadastra os nossos produtos (<Code>product_types</Code>). O botão "Como cadastrar" abre o passo a passo.</>,
                    bullets: [
                      <><b>Novo produto:</b> clique em "Novo produto" e preencha o nome, que não se repete. O código é dado pelo sistema, não muda, e produto não é apagado. O cadastro não cria a jornada no site.</>,
                      <><b>Editar:</b> troca o nome, que aparece também nas simulações antigas.</>,
                      <><b>Categorias do produto:</b> são ligadas em Configuração → Categorias.</>,
                      <><b>Quem cadastrou e quem alterou:</b> o cadastro pela tela grava o e-mail de quem criou (<Code>created_by</Code>). A edição mostra a data e o e-mail de quem salvou por último (<Code>updated_by</Code>). Sem e-mail: nunca alterado pela tela.</>,
                      <>O SQL da tabela e das RPCs, explicado, fica no topo de <Code>backoffice.products.lazy.tsx</Code>.</>,
                    ],
                  },
                  {
                    q: "Como funciona a tela Resultados?",
                    a: <>Menu Configuração → Resultados (<Code>/backoffice/results</Code>), só admin. Diz qual é o nosso status (<Code>status_types</Code>) para cada resposta dos parceiros (<Code>result_partner_types</Code>). O botão de instruções muda com a aba: "Como cadastrar" ou "Como associar".</>,
                    bullets: [
                      <><b>Resposta do parceiro:</b> a mensagem da Fandi e da SBX Pay, ou o código de status de cada banco da FlowCredi. O texto é comparado exatamente como veio, com maiúsculas e acentos.</>,
                      <><b>Abas:</b> "Cadastrados" (respostas com o nosso status e a etapa) e "Pendentes" (respostas que chegaram e ninguém confirmou). O número ao lado é a quantidade; em "Pendentes" ele fica azul quando há resposta para resolver. O botão "Novo resultado" aparece só em "Cadastrados". As duas listas vêm ordenadas por parceiro, que é a primeira coluna.</>,
                      <><b>Mensagem nova:</b> a simulação é gravada com o status que o sistema deu, e a mensagem entra em "Pendentes" com esse status na coluna "Sugestão". Confirme ou escolha outro.</>,
                      <><b>Código de banco novo:</b> entra em "Pendentes" sem sugestão e não conta para o status da simulação até ser associado.</>,
                      <><b>Resposta nova:</b> cada uma gera um e-mail, uma vez só ("Resposta de parceiro a associar", grupo Operação).</>,
                      <><b>Avisar a equipe quando a resposta chega:</b> clique em "Editar" (ou em "Novo resultado"), ligue "Avisa a equipe" na seção "3. Alerta", escolha "Quem recebe" e escreva o que a equipe deve fazer. O e-mail vai para o grupo escolhido, com a mensagem do parceiro, esse texto, o cliente (mascarado), a visita, a oferta e as condições simuladas. A resposta com alerta tem um sino ao lado. Para parar, desligue no mesmo lugar.</>,
                      <><b>Quem recebe:</b> Integração, Operação ou Segurança, com a explicação de cada grupo embaixo da lista. É obrigatório com o alerta ligado e fica em <Code>alert_group</Code>. As pessoas de cada grupo ficam em Segurança → Alertas; grupo sem ninguém ativo manda para todos, com um aviso no e-mail.</>,
                      <><b>Quantos e-mails saem:</b> mensagem, um a cada vez que chega, sem limite. Código de banco da FlowCredi, um quando o status daquele banco muda na simulação: ela reenvia a lista inteira de bancos a cada aviso, e banco que não mudou não avisa de novo.</>,
                      <><b>Associar:</b> clique em "Associar" na linha, escolha o status e confirme. As simulações que já chegaram com a resposta são corrigidas na hora, e a tela mostra quantas. No caso dos bancos, a simulação volta a seguir o banco de status mais avançado do último aviso. A que já andou para outro status não muda.</>,
                      <><b>Ignorar:</b> só para resposta sem sugestão. Sai da contagem, vai para o fim da lista e não gera novo alerta; "Voltar" desfaz.</>,
                      <><b>Editar:</b> em "Cadastrados", troca o status. Vale para as próximas simulações; as antigas ficam como estão. A resposta não é apagada e o texto não muda.</>,
                      <><b>Aprovação:</b> Pré-aprovado e Com ofertas saem do campo de aprovação do parceiro. A tabela não transforma uma recusa em aprovação nem o contrário.</>,
                      <><b>Dado pessoal:</b> CPF, CNPJ e e-mail que vierem na mensagem são mascarados antes de gravar e de alertar.</>,
                      <><b>Quem cadastrou e quem alterou:</b> o cadastro pela tela grava o e-mail de quem criou (<Code>created_by</Code>). A edição mostra a data e o e-mail de quem salvou por último (<Code>updated_by</Code>). Sem e-mail: nunca alterado pela tela.</>,
                      <>O SQL da tabela e das RPCs, explicado, fica no topo de <Code>backoffice.results.lazy.tsx</Code>. O de-para nas funções fica em <Code>_shared/partner-results.ts</Code>.</>,
                    ],
                  },
                  {
                    q: "Como um e-mail sai da fila (notification_outbox)?",
                    a: <>O job <Code>processar-notificacoes-pendentes</Code> chama a <Code>notification-dispatcher</Code> a cada minuto (SQL no topo de <Code>notification-dispatcher/index.ts</Code>):</>,
                    bullets: [
                      <>Status na fila: <Code>pending</Code> (aguardando) → <Code>processing</Code> (o dispatcher pegou) → <Code>sending</Code> (o gateway travou e está enviando). Enviado, sai da fila e vai para <Code>notifications</Code> com <Code>sent</Code>.</>,
                      <>O dispatcher chama a <Code>notification-gateway</Code> assinando com o <Code>SIGNING_SECRET</Code> (prefixo <Code>notify:</Code>, vale 60 s). O corpo leva só o <Code>id</Code>: destinatário, assunto e conteúdo o gateway lê do banco, então nenhum dado do cliente trafega na chamada.</>,
                      <>Trava de envio: antes de enviar, o gateway passa de <Code>processing</Code> para <Code>sending</Code> numa única operação. Uma chamada repetida, mesmo capturada e reenviada, não consegue travar e responde 409 sem enviar.</>,
                      <>Erro antes do envio terminar (anexo, SMTP): volta para <Code>pending</Code> e tenta de novo; esgotadas as tentativas, <Code>dead_letter</Code> com alerta.</>,
                      <>Enviado, a função do banco <Code>archive_sent_notification</Code> grava no histórico e tira da fila numa operação só: ou faz as duas coisas, ou nenhuma.</>,
                      <>Leitura e gravação num lugar só: <Code>_shared/notification-hydrate-data.ts</Code> lê e <Code>_shared/notification-persist-data.ts</Code> grava. Fora deles, só põem e-mail na fila o <Code>financial-gateway/persist-data.ts</Code> (na mesma transação da simulação) e o <Code>_shared/screening-email.ts</Code>.</>,
                      <>Enviado mas sem conseguir arquivar: fica em <Code>sending</Code> com "Enviada; falha ao arquivar" em <Code>error_message</Code> e não é reenviado.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>
            {/* =========================================================
                ABA: ALERTAS
            ========================================================= */}
            <HelpTab value="alerts">
              <HelpCard
                title="Alertas do sistema"
                description="E-mails internos quando algo falha ou precisa de atenção. Não são os e-mails do cliente nem o resumo diário do Screening."
                items={[
                  {
                    q: "O que são e como funcionam?",
                    a: <>São e-mails que o sistema manda para a equipe quando algo falha, é recusado ou muda no acesso. São {Object.keys(ALERTS).length} alertas em 4 grupos: Acesso, Integração, Operação e Segurança.</>,
                    bullets: [
                      <><b>1. Algo acontece:</b> uma Edge Function, ou a tela de ofertas, identifica o problema e dispara o alerta.</>,
                      <><b>2. O sistema escolhe quem recebe:</b> os destinatários ativos do grupo daquele alerta. Quem define o grupo é o servidor, nunca o navegador.</>,
                      <><b>3. O e-mail entra na fila</b> (<Code>notification_outbox</Code>) e sai em até cerca de um minuto, que é o intervalo da rotina de envio.</>,
                      <>Se o alerta falhar, a operação do cliente continua: o alerta nunca derruba uma simulação.</>,
                    ],
                  },
                  {
                    q: "Como configurar quem recebe?",
                    a: <>No backoffice, menu Segurança → Alertas (<Code>/backoffice/alerts</Code>). Só o administrador do backoffice configura.</>,
                    bullets: [
                      <><b>Cadastrar:</b> clicar em "Cadastrar E-mail", preencher "Nome ou setor" e "E-mail", marcar um ou mais grupos e clicar em "Cadastrar". O destinatário já entra ativo.</>,
                      <><b>Escolher os grupos:</b> em cada grupo, "Ver os alertas" mostra o que ele inclui. O botão "Ver grupos", no alto da tela, mostra todos.</>,
                      <><b>Mudar os grupos, o nome ou o e-mail:</b> "Editar", na linha do destinatário.</>,
                      <><b>Parar de receber por um tempo:</b> "Inativar". "Ativar" volta com os mesmos grupos.</>,
                      <><b>Remover de vez:</b> o ícone da lixeira.</>,
                      <><b>Quem cadastrou e quem alterou:</b> o banco guarda o e-mail de quem cadastrou (<Code>created_by</Code>) e de quem salvou por último (<Code>updated_by</Code>). Inativado junto com o usuário: fica quem inativou o usuário.</>,
                      <>Pode ser o e-mail de uma pessoa ou de um setor. Quem só recebe alertas não precisa de cadastro de usuário no backoffice.</>,
                      <>O mesmo e-mail não pode ser cadastrado duas vezes, e cada destinatário precisa de pelo menos um grupo.</>,
                      <>O último destinatário ativo não pode ser inativado nem excluído: antes, ative ou cadastre outro.</>,
                      <>Inativar um usuário em Usuários do backoffice inativa também os alertas dele, aqui e em Screening → Alertas (mesmo e-mail). Se ele for o último destinatário ativo daqui, continua recebendo e a tela avisa. Ativar o usuário não ativa os alertas: ative aqui.</>,
                    ],
                  },
                  {
                    q: "E se um grupo não tiver ninguém?",
                    a: <>O alerta não se perde: vai para todos os destinatários ativos, com um aviso no e-mail pedindo para cadastrar alguém naquele grupo.</>,
                    bullets: [
                      <>Num ambiente novo, os dois primeiros administradores já vêm cadastrados pelo seed, com os quatro grupos.</>,
                    ],
                  },
                  {
                    q: "O que vem no e-mail?",
                    a: <>O grupo, onde aconteceu, a mensagem, as linhas com quem, onde e qual oferta, e um quadro "Detalhes Técnicos" com os dados do caso (por exemplo, o código do erro).</>,
                    bullets: [
                      <><b>Quem:</b> "Quem tentou" quando a sessão foi conferida; "Cliente" quando a pessoa vem da visita ou da simulação. E-mail e login vão mascarados (<Code>jo***@dominio.com</Code>, <Code>login joa***</Code>) e o código do usuário na Superbid, inteiro: é ele que aponta o cadastro.</>,
                      <><b>Onde e oferta:</b> página, visita, simulação, produto, parceiro, número e descrição da oferta, evento e vendedor.</>,
                      <><b>De onde:</b> IP, cidade e navegador, nos alertas de quem chamou. No login inválido, a Superbid não diz quem é: o e-mail mostra as contas que usaram aquele IP em 24 h.</>,
                      <><b>O que não existe não aparece:</b> nenhuma linha vazia nem <Code>null</Code>. A busca é feita pela visita ou pela simulação, com o <Code>db_edge_worker</Code> (<Code>_shared/alert-details.ts</Code>). Se só essa busca falhar, o alerta sai com o que houver. Com a conexão do banco toda fora, o alerta não sai: fica o registro no log da função.</>,
                      <><b>Nunca vão:</b> CPF, CNPJ, nome, telefone, endereço, e-mail inteiro e token. Se vierem num texto do parceiro, CPF, CNPJ, telefone e e-mail são escondidos.</>,
                      <>Quando o alerta vem da tela do usuário (erro na busca de ofertas), o e-mail avisa que o texto foi escrito pelo navegador: não siga links nem instruções dele.</>,
                      <>O que fazer em cada alerta está nos blocos dos grupos, abaixo.</>,
                    ],
                  },
                  {
                    q: "Um alerta não chegou. O que conferir?",
                    a: <>Na ordem:</>,
                    bullets: [
                      <><b>Cadastro:</b> em Segurança → Alertas, se a pessoa está ativa e no grupo certo, e se o e-mail está correto.</>,
                      <><b>Intervalo:</b> o alerta de limite de chamadas sai no 1º, 10º, 50º e 200º bloqueio da hora, para cada função e IP. Os do webhook da FlowCredi, o do aviso que não é de simulação nossa e o da busca de ofertas sem login saem no máximo um por hora de cada tipo, contado para todas as instâncias. O "Quando dispara" de cada um diz isso.</>,
                      <><b>Fila:</b> em <Code>notification_outbox</Code>, <Code>pending</Code> é aguardando e <Code>dead_letter</Code> é falha em todas as tentativas, com o motivo em <Code>error_message</Code>. O que foi enviado fica em <Code>notifications</Code>.</>,
                      <>Nas duas tabelas, <Code>raw_payload</Code> traz <Code>alert_key</Code> (qual alerta) e <Code>alert_group</Code> (qual grupo).</>,
                      <><b>Caixa de spam</b> da pessoa.</>,
                    ],
                  },
                  {
                    q: "Por que os alertas de Acesso falam do grupo Wallet Produtos?",
                    a: <>Porque só o cadastro não basta para entrar. O login é pelo Google (SAML), e a pessoa também precisa estar no grupo <b>Wallet Produtos</b>.</>,
                    bullets: [
                      <><b>Backoffice:</b> cadastro em Segurança → Usuários e inclusão no grupo.</>,
                      <><b>Screening:</b> os dois itens acima e o cadastro em Screening → Usuários.</>,
                      <>A inclusão no grupo é pedida pelo formulário de CDA (Controle de Acesso da SBX).</>,
                    ],
                  },
                  {
                    q: "Como criar um alerta novo no código?",
                    a: <>Incluir o alerta em <Code>supabase/functions/_shared/alert-catalog.ts</Code>, com grupo, nome, origem, quando dispara e o que fazer, e disparar com <Code>sendSystemAlert</Code> usando a chave dele.</>,
                    bullets: [
                      <>O catálogo é o ponto único: o envio, a tela Alertas e esta aba leem dele. O alerta novo aparece nos três sem outra mudança.</>,
                    ],
                  },
                ]}
              />

              {ALERT_GROUP_CODES.map((group) => (
                <HelpCard
                  key={group}
                  title={`Alertas de ${ALERT_GROUPS[group].label}`}
                  description={ALERT_GROUPS[group].description}
                  items={alertHelpItems(group)}
                />
              ))}
            </HelpTab>
            {/* =========================================================
                ABA: FALHAS
            ========================================================= */}
            <HelpTab value="failures">
              <HelpCard
                title="Registro das simulações"
                description="Cada etapa de uma simulação, cada aviso de parceiro e cada consulta que falhou viram uma linha na tabela simulation_events."
                items={[
                  {
                    q: "Para que serve?",
                    a: <>Para saber onde uma simulação parou e por quê, contar as falhas por motivo e não perder o aviso do parceiro que chega antes da hora:</>,
                    bullets: [
                      <>Vale para cartão, Fandi (carros e caminhões) e FlowCredi (imóveis, Home Equity e Car Equity).</>,
                      <>O cliente não vê nada disso. O registro é feito em segundo plano: se ele falhar, a simulação continua.</>,
                      <>Não há limpeza automática. Apagar uma simulação ou uma visita apaga os eventos dela (aba Triggers).</>,
                    ],
                  },
                  {
                    q: "O que não é falha?",
                    a: <><b>Negado</b> e <b>sem ofertas</b> são respostas normais do banco: a etapa fica como <Code>success</Code>. O resultado do crédito está na tela Simulações, e não aqui.</>,
                  },
                  {
                    q: "Quais são as etapas?",
                    a: <>Coluna <Code>event</Code>, na ordem em que acontecem. A coluna <Code>origin</Code> diz quem fez a etapa:</>,
                    bullets: [
                      <><b>Simulação ou lead, na FlowCredi:</b> simular grava <Code>simulation_requested</Code>, <Code>simulation_result</Code> e <Code>simulation_saved</Code>. Enviar o lead grava <Code>proposal_requested</Code>, <Code>terms_accepted</Code>, <Code>proposal_sent</Code> e <Code>proposal_saved</Code>.</>,
                      <><b>Na Fandi não há lead separado:</b> a proposta segue sozinha depois da simulação pré-aprovada.</>,
                      <>Ver as parcelas de outra oferta não é uma simulação nova: só aparece se falhar.</>,
                      <><b>Consultas</b> ao ViaCEP, ao IBGE e à sbX: só a falha é gravada, com <Code>timeout</Code> ou <Code>partner_error</Code>. CEP que não existe e lote que não foi encontrado são respostas normais. O login do site e a quantidade de lotes nos botões da home não entram.</>,
                    ],
                    extra: <HelpTable head={["Evento", "O que é", "Origem", "Quando aparece"]} rows={EVENT_NAME_ROWS} />,
                  },
                  {
                    q: "Em que tela o cliente estava?",
                    a: <>Coluna <Code>step</Code>. O produto fica em <Code>product_id</Code>: quem grava informa; se não souber, vale o da simulação e, sem ela, o da visita. Fica vazio no aviso recusado, na entrada pela sbX e na lista de lotes sem produto.</>,
                    extra: <HelpTable head={["Tela", "Nome para o cliente", "O que acontece nela"]} rows={EVENT_STEP_ROWS} />,
                  },
                  {
                    q: "O que quer dizer cada situação?",
                    a: <>Coluna <Code>status</Code>: diz se a etapa funcionou.</>,
                    extra: <HelpTable head={["Situação", "O que é", "Conta como falha?"]} rows={EVENT_STATUS_ROWS} />,
                  },
                  {
                    q: "Quais são os motivos e o que fazer?",
                    a: <>Coluna <Code>reason</Code>: a categoria da falha. O texto original do erro fica em <Code>error_message</Code>.</>,
                    extra: <HelpTable head={["Motivo", "O que aconteceu", "O que fazer"]} rows={EVENT_REASON_ROWS} />,
                  },
                  {
                    q: "O que fica gravado em cada linha?",
                    a: <>O suficiente para investigar, sem expor o cliente:</>,
                    bullets: [
                      <><b>De quem é:</b> <Code>visit_id</Code>, <Code>visit_update_id</Code>, <Code>simulation_id</Code> e <Code>simulation_update_id</Code>. Um número que ainda não existe fica vazio.</>,
                      <><b>Produto e tela:</b> <Code>product_id</Code> e <Code>step</Code>.</>,
                      <><b>Consulta que falhou:</b> a visita só é gravada se for da pessoa da sessão. Nunca vai o CEP nem a rua: só o serviço, o código da resposta e, na oferta, o número dela.</>,
                      <><b>De onde veio:</b> IP, país, estado, cidade e aparelho. Na etapa da simulação, é o cliente; no aviso, é quem chamou o webhook.</>,
                      <><b>Conteúdo</b> (<Code>raw_payload</Code>): o que foi pedido e respondido, sem chaves nem tokens e com nome, documento, e-mail, telefone, endereço e placa trocados por <Code>***</Code>.</>,
                      <><b>Exceção:</b> o aviso que chegou antes da simulação fica inteiro, para poder ser aplicado.</>,
                      <><b>Horários:</b> <Code>created_at</Code> é quando a etapa aconteceu; <Code>processed_at</Code>, quando o aviso foi tratado.</>,
                    ],
                  },
                  {
                    q: "Quais são os índices da tabela?",
                    a: <>Cinco, um para cada tipo de busca. Consulta nova por outra coluna: confira antes se precisa de um índice.</>,
                    bullets: [
                      <><Code>idx_simulation_events_simulation_id</Code>: uma simulação, na ordem.</>,
                      <><Code>idx_simulation_events_visit_id</Code>: uma visita, quando o pedido foi recusado antes de existir simulação.</>,
                      <><Code>idx_simulation_events_created_at_desc</Code>: eventos de um período.</>,
                      <><Code>idx_simulation_events_failures</Code>: só <Code>failed</Code>, <Code>refused</Code> e <Code>ignored</Code>, por data. É o do relatório Falhas.</>,
                      <><Code>idx_simulation_events_pending</Code>: só os avisos guardados.</>,
                    ],
                  },
                  {
                    q: "Quem acessa a tabela?",
                    a: <>Ninguém direto: nem o navegador, nem o backoffice, nem a chave secreta do Supabase, nem o <Code>db_edge_worker</Code>. As Edge Functions usam três funções do banco, liberadas só para o <Code>db_edge_worker</Code>, e o relatório lê por uma quarta, só para quem tem acesso ao backoffice:</>,
                    bullets: [
                      <><Code>save_simulation_events</Code>: grava as etapas, os avisos e as consultas que falharam.</>,
                      <><Code>claim_pending_simulation_events</Code>: reserva o aviso pendente para um só processo aplicar.</>,
                      <><Code>finish_simulation_event</Code>: fecha o aviso pendente com o resultado.</>,
                      <><Code>get_backoffice_report_failures</Code>: relatório Falhas, só leitura, com a regra de cada perfil.</>,
                      <><Code>get_backoffice_simulation_events</Code>: painel Passos da tela Simulações, só leitura, no escopo do detalhe da simulação.</>,
                      <>As consultas desta aba são rodadas no SQL Editor do Supabase, por quem tem acesso ao projeto.</>,
                    ],
                  },
                  {
                    q: "Como ver os passos de uma simulação no backoffice?",
                    a: <>Na tela Simulações, abra o painel lateral e clique em <b>Passos</b>, no meio do rodapé (entre PDF e Fechar). Abre um segundo painel, por cima, com os passos do primeiro ao último (<Code>src/components/backoffice/StepsPanel.tsx</Code>):</>,
                    bullets: [
                      <><b>Linha:</b> data e hora, etapa, quem fez, tela e situação (Sucesso, Erro, Recusada, Ignorada ou Pendente, com ícone e texto). Os nomes são os do relatório Falhas (<Code>src/features/reports/event-names.ts</Code>).</>,
                      <><b>Seta no fim da linha:</b> abre o motivo, a mensagem, o código HTTP, quando foi fechado, o local e o aparelho. Só o admin vê também o conteúdo do passo (<Code>raw_payload</Code>, já mascarado).</>,
                      <>Os passos da simulação e, da mesma visita e atualização, os que vieram antes de ela existir, como a falha da consulta ao IBGE.</>,
                      <>Só na Simulação: consulta que não virou simulação não tem passos (a tabela é <Code>simulation_events</Code>).</>,
                      <>Quem não vê a simulação (parceiros e produtos liberados) também não vê os passos.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Como investigar"
                description="Consultas prontas, só de leitura, para o SQL Editor do Supabase."
                items={[
                  {
                    q: "O que aconteceu com uma simulação?",
                    a: <>Copie o id na tela Simulações do backoffice e rode a consulta. Leia de cima para baixo: a última linha mostra até onde ela foi.</>,
                    bullets: [
                      <><b>Tem o pedido e não tem mais nada:</b> a função foi interrompida no meio. Ver os Logs da <Code>financial-gateway</Code> naquele horário.</>,
                      <><b>Tem a resposta e a gravação falhou</b> (<Code>simulation_saved</Code> ou <Code>proposal_saved</Code> com <Code>failed</Code>): o parceiro respondeu, mas o resultado não ficou no nosso banco.</>,
                      <><b>Pedido recusado antes de simular:</b> não existe simulação. Procure pela visita, trocando <Code>simulation_id</Code> por <Code>visit_id</Code>.</>,
                    ],
                    extra: <CodeBlock title="Uma simulação, passo a passo" code={EVENTS_OF_SIMULATION_SQL} />,
                  },
                  {
                    q: "Quais falhas mais acontecem?",
                    a: <>No dia a dia, use o relatório Falhas (Operação › Relatórios). A consulta abaixo traz a quantidade por produto, tela, origem, etapa e motivo nos últimos 7 dias. <Code>failed</Code> é defeito; <Code>refused</Code> é regra nossa que barrou.</>,
                    extra: <CodeBlock title="Falhas dos últimos 7 dias" code={EVENTS_FAILURES_SQL} />,
                  },
                ]}
              />

              <HelpCard
                title="Para quem desenvolve"
                description="Onde fica o código e como incluir uma etapa nova."
                items={[
                  {
                    q: "Como incluir uma etapa, um motivo ou uma origem?",
                    a: <>Tudo em <Code>supabase/functions/_shared/simulation-events.ts</Code>:</>,
                    bullets: [
                      <>Inclua o nome em inglês e em minúsculas no tipo certo: <Code>SimulationEventName</Code>, <Code>SimulationEventReason</Code> ou <Code>SimulationEventOrigin</Code>. O banco não precisa mudar; só a lista de <Code>status</Code> é fechada nele.</>,
                      <>Registre com <Code>events.success</Code> ou <Code>events.failure</Code>. A categoria da falha sai do erro (<Code>eventReason</Code>).</>,
                      <>Atualize as tabelas desta aba, os nomes em <Code>FailuresReport.tsx</Code> e o teste <Code>eventos-das-simulacoes</Code>.</>,
                      <>Nunca grave segredo nem dado do cliente em <Code>error_message</Code>. Campo novo com dado pessoal entra em <Code>PERSONAL_KEYS</Code>.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>
            {/* =========================================================
                ABA: AMBIENTE NOVO
            ========================================================= */}
            <HelpTab value="images">
              <HelpCard
                title="Imagens (bucket logos)"
                description="As imagens que as telas e os e-mails buscam no Storage do Supabase."
                items={[
                  {
                    q: "O que é o bucket logos?",
                    a: <>É a pasta do Storage do Supabase com as logos dos bancos, dos parceiros e dos e-mails. Cada ambiente tem a sua.</>,
                    bullets: [
                      <><b>Leitura:</b> público. Qualquer pessoa com o endereço abre a imagem, por isso nada de documento ou dado de cliente aqui.</>,
                      <><b>Limites:</b> só PNG, de até 1 MB.</>,
                      <><b>Quem grava pelo app:</b> só admin, só logo de banco, pela tela Bancos (<Code>can_write_bank_logo</Code>). Logo de parceiro e imagem de e-mail não passam pela tela, de propósito.</>,
                      <><b>De onde vem:</b> o <Code>supabase/seed.sql</Code> cria o bucket. As imagens de um ambiente novo ficam na pasta <Code>supabase/storage/logos/</Code> do repositório.</>,
                      <>A pasta não se atualiza sozinha: uma logo trocada no bucket só vai para os próximos ambientes se o arquivo da pasta também for trocado.</>,
                    ],
                    extra: <CodeBlock title="Conferir o bucket (só leitura)" code={LOGOS_CHECK_SQL} />,
                  },
                  {
                    q: "Quais são os arquivos e onde cada um é usado?",
                    a: <>São 45: 3 da Wallet, 6 de parceiros e 36 de bancos.</>,
                    extra: (
                      <HelpTable
                        head={["Arquivo", "Para que serve", "Onde é usado", "Quem envia"]}
                        rows={LOGO_FILE_ROWS}
                      />
                    ),
                  },
                  {
                    q: "Qual é o padrão de nome?",
                    a: <>O nome do banco ou do parceiro em minúsculas, sem acento e com <Code>_</Code> no lugar do espaço, seguido do tamanho:</>,
                    bullets: [
                      <><Code>{"<banco>_400_400.png"}</Code>: telas. 400×400, quadrado; a tela arredonda o canto. É o endereço gravado em <Code>logo_url</Code>.</>,
                      <><Code>{"<banco>_email_96.png"}</Code>: e-mails. 96×96, com o canto já arredondado no arquivo. O e-mail pega o <Code>logo_url</Code> e troca o final do nome para achar este arquivo, por isso os dois precisam existir.</>,
                    ],
                  },
                  {
                    q: "Como trocar uma logo?",
                    a: <>Depende de quem é a logo:</>,
                    bullets: [
                      <><b>Banco:</b> menu Configuração → Bancos → editar o banco → enviar a imagem → salvar. A tela gera as duas versões.</>,
                      <><b>Parceiro ou e-mail:</b> à mão. No painel do Supabase, menu Storage → bucket <Code>logos</Code>: baixe uma cópia do arquivo atual e envie o novo com <b>exatamente o mesmo nome</b> e o mesmo tamanho em pixels. No fim, confira se ficou um arquivo só com aquele nome.</>,
                      <>A imagem trocada pode levar até 1 hora para aparecer.</>,
                      <>Arquivo novo que o app passa a usar: colocar também na pasta <Code>supabase/storage/logos/</Code> e na tabela desta aba.</>,
                    ],
                  },
                  {
                    q: "O que acontece se faltar uma imagem?",
                    a: <>Depende de onde ela é usada:</>,
                    bullets: [
                      <><b>Nos e-mails, o e-mail não sai.</b> O <Code>notification-gateway</Code> não acha o anexo, tenta 3 vezes e a mensagem para em <Code>notification_outbox</Code> como <Code>dead_letter</Code>, com o motivo em <Code>error_message</Code>.</>,
                      <><b><Code>wallet-sbx-header-email.png</Code>:</b> sem ela não sai nenhum e-mail, nem o alerta que avisaria da falha.</>,
                      <><b><Code>{"<banco>_email_96.png"}</Code>:</b> sem ela não sai o e-mail do envio à FlowCredi que tem aquele banco.</>,
                      <><b>Nas telas:</b> só a logo não aparece. O resto funciona.</>,
                      <>Depois de enviar a imagem que faltava, as mensagens em <Code>dead_letter</Code> não voltam sozinhas.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            <HelpTab value="new-environment">
              <HelpCard
                title="Roteiro de um ambiente novo"
                description="O que configurar fora do código, na ordem. Nenhum valor real aparece aqui: gere cada um na hora."
                items={[
                  {
                    q: "Resumo: as etapas na ordem",
                    a: <>Uma linha por etapa. O número no fim é o item deste roteiro com o detalhe:</>,
                    bullets: [
                      <><b>1. Domínio da API</b> (só produção): colocar <Code>api-servicosfinanceiros.sbxos.com</Code> no projeto Supabase. Vem primeiro porque o login do backoffice e as logos usam esse endereço. Item 0.</>,
                      <><b>2. Banco:</b> criar a estrutura, dar a senha ao <Code>db_edge_worker</Code>, carregar os dados iniciais e enviar as imagens. Item 1.</>,
                      <><b>3. Secrets:</b> <Code>DB_POOLER_URL</Code> e as demais da lista. Em produção, também a <Code>ENVIRONMENT</Code>. Itens 1.1 e 2 a 2.4.</>,
                      <><b>4. Edge Functions:</b> publicar todas. Item 6.</>,
                      <><b>5. Vault e crons:</b> gravar os dois valores no Vault e criar os 8 crons. Precisa das funções publicadas. Itens 3 e 4.</>,
                      <><b>6. Login do backoffice:</b> Google Admin, Supabase e endereços de volta. Item 5.</>,
                      <><b>7. Pacotes de terceiros:</b> conferir falhas conhecidas. Item 5.1.</>,
                      <><b>8. Site:</b> preencher o <Code>.env</Code>, cadastrar as rotas e publicar. Item 6.</>,
                      <><b>9. Conferir:</b> login do cliente e do backoffice, uma simulação com e-mail, o Sandbox e o Screening. Item 6.</>,
                    ],
                  },
                  {
                    q: "0. Domínio próprio da API (só produção)",
                    a: <>Troca o endereço <Code>{"<ref>.supabase.co"}</Code> por <Code>api-servicosfinanceiros.sbxos.com</Code>. Com o site em <Code>servicosfinanceiros.sbxos.com</Code>, os dois ficam no mesmo domínio e o login do cliente passa a ir por cookie (aba Segurança). O endereço <Code>supabase.co</Code> continua funcionando.</>,
                    bullets: [
                      <>Precisa de plano pago no Supabase. O domínio é um adicional cobrado à parte, um por projeto. Quem faz precisa ser Owner ou Admin.</>,
                      <>0.1. Supabase, no projeto de produção: Settings → Add-ons, contratar o domínio. Depois, Settings → General → Custom Domains e informar <Code>api-servicosfinanceiros.sbxos.com</Code>.</>,
                      <>0.2. Na Cloudflare, que cuida do DNS de <Code>sbxos.com</Code>: criar os dois registros do quadro abaixo.</>,
                      <>0.3. Supabase: clicar em verificar. O certificado pode levar até 30 minutos. Depois, ativar.</>,
                      <>0.4. <Code>.env</Code> do site de produção: <Code>VITE_SUPABASE_URL=https://api-servicosfinanceiros.sbxos.com</Code>, só depois de ativar. A chave pública não muda. Cada ambiente tem o seu valor: com o de produção, homologação gravaria no banco de produção.</>,
                      <>0.5. Login do backoffice (item 5): no app SAML do Google, usar o domínio novo nos dois endereços. Entity ID <Code>https://api-servicosfinanceiros.sbxos.com/auth/v1/sso/saml/metadata</Code> e ACS <Code>https://api-servicosfinanceiros.sbxos.com/auth/v1/sso/saml/acs</Code>. Se o login já existir com <Code>supabase.co</Code>, trocar no Google antes de ativar o domínio: ele pode parar até as duas pontas combinarem.</>,
                      <>0.6. Logos (item 1.7): gravar os <Code>logo_url</Code> já com o domínio novo, usando o SQL abaixo no lugar do que está no <Code>supabase/seed.sql</Code>. Com <Code>supabase.co</Code>, o navegador bloqueia as imagens (CSP, aba Segurança).</>,
                      <><b>Não precisa mudar:</b> a <Code>SUPABASE_URL</Code> das Edge Functions, que o Supabase preenche sozinho, a <Code>project_self_url</Code> do Vault e o webhook da FlowCredi.</>,
                      <>Conferir depois de publicar: aba Segurança, card "Login por cookie", pergunta "O que conferir ao colocar o domínio próprio na API?".</>,
                    ],
                    extra: (
                      <>
                        <HelpTable
                          head={["Tipo", "Nome", "Valor"]}
                          rows={[
                            ["CNAME", <Code>api-servicosfinanceiros</Code>, <><Code>{"<ref>.supabase.co"}</Code>, com a nuvem cinza ("DNS only")</>],
                            ["TXT", <Code>_acme-challenge.api-servicosfinanceiros</Code>, "O código que o Supabase mostrar"],
                          ]}
                        />
                        <CodeBlock title="Logos com o domínio da API (item 0.6)" code={API_DOMAIN_LOGOS_SQL} />
                      </>
                    ),
                  },
                  {
                    q: "1. Banco: estrutura e usuário das funções (db_edge_worker)",
                    a: <>Todo SQL deste roteiro roda no <b>SQL Editor do projeto do ambiente</b>: menu lateral → SQL Editor → New query → colar → Run. Antes de rodar, confira se o endereço do navegador mostra o ref do ambiente certo. Não salve como snippet as consultas que têm senha ou chave, e apague o texto depois.</>,
                    bullets: [
                      <>1.1. Criar a estrutura do banco: o <Code>supabase db push</Code> roda, em ordem, os arquivos SQL da pasta <Code>supabase/migrations</Code>. O primeiro é o baseline (<Code>20261217210000_baseline.sql</Code>, tirado de homologação): cria tabelas, funções, políticas, gatilhos, permissões, extensões e o usuário <Code>db_edge_worker</Code>. Esse usuário nasce <b>sem senha</b> (senha não fica em arquivo); os passos 1.2 e 1.3 completam.</>,
                      <>Como rodar o 1.1: a CLI 3 recusa o <Code>supabase/config.toml</Code> do projeto (seção <Code>[inbucket]</Code>). Crie uma pasta temporária fora do projeto com <Code>supabase/config.toml</Code> contendo só <Code>{'project_id = "<ref>"'}</Code> e uma cópia da pasta <Code>supabase/migrations</Code>; dentro dela rode <Code>{"supabase db push --project-ref <ref>"}</Code>. Sem a CLI: abrir o arquivo do baseline, copiar tudo e rodar no SQL Editor.</>,
                      <>1.2. Gerar a senha: <Code>{"select encode(gen_random_bytes(24), 'hex') as senha;"}</Code> e copiar o resultado (48 letras e números, sem símbolo: não precisa tratar nada na URL).</>,
                      <>1.3. Dar a senha ao usuário: <Code>{"alter role db_edge_worker with password '<senha>';"}</Code></>,
                      <>1.4. Conferir: <Code>{"select rolcanlogin, rolbypassrls from pg_roles where rolname = 'db_edge_worker';"}</Code> mostra os dois <Code>true</Code>. O BYPASSRLS é obrigatório: sem ele as funções não gravam visitas nem simulações. Se vier <Code>false</Code>: <Code>{"alter role db_edge_worker bypassrls;"}</Code></>,
                      <>1.5. Dados das tabelas de parâmetros: rodar <Code>supabase/seed.sql</Code> (só em banco vazio). O arquivo é igual em todos os ambientes: ambiente do parceiro, CNPJ da loja, endereços, logos e domínio do backoffice vêm com valor de exemplo. Preencher os valores reais no banco com o SQL do topo do arquivo.</>,
                      <>1.6. Cidades do Screening: rodar <Code>supabase/seed_municipalities.sql</Code> logo depois (5.571 cidades do IBGE em <Code>screening_municipalities</Code>). Se o SQL Editor recusar pelo tamanho, rode pelo <Code>psql</Code>. Sem elas, a distância até a capital fica vazia. Profissões do Car Equity: rodar também <Code>supabase/seed_professions.sql</Code> (2.694 ocupações da CBO e 13 cadastradas à mão, em <Code>profession_types</Code>). Sem elas, o campo Profissão fica sem sugestões.</>,
                      <>1.7. Imagens: o seed cria o bucket <Code>logos</Code> vazio. Conferir com a consulta no fim deste item: <Code>public</Code> = true, <Code>file_size_limit</Code> = 1048576 e <Code>allowed_mime_types</Code> = image/png.</>,
                      <>Subir as imagens: no painel do Supabase, menu Storage → bucket <Code>logos</Code> → Upload files → selecionar os 75 arquivos da pasta <Code>supabase/storage/logos/</Code> do repositório, sem mudar o nome e sem criar subpasta. Rodar a consulta de novo: <Code>imagens</Code> = 75. Sem elas, nenhum e-mail sai (aba Imagens).</>,
                      <>Trocar <Code>SEU-PROJETO</Code> pelo ref do ambiente nos <Code>logo_url</Code> de <Code>partners</Code> e <Code>financial_institutions</Code>: item 5 do topo do <Code>supabase/seed.sql</Code>, com o SQL pronto logo abaixo dele. Com o domínio próprio da API, usar o SQL do item 0. Depois, abrir a tela Bancos e ver se as logos aparecem. Banco que ficar sem logo: enviar por essa tela.</>,
                      <>1.8. Primeiros administradores: o seed já cria <b>Cesar Costa</b> e <b>João Pedro de Freitas Viana</b> como administradores do backoffice, com todos os parceiros e produtos, e do Screening. Os dois também já recebem os alertas do sistema (os quatro grupos) e o e-mail diário do Screening. São eles que cadastram as demais pessoas. O login deles também depende do grupo <b>Wallet Produtos</b> e do domínio ativo em <Code>allowed_email_domains</Code>.</>,
                      <>1.9. Cadastrar à mão, pelas telas: os demais usuários (Usuários e Screening → Usuários), os demais destinatários dos alertas (Alertas), os logos que faltam (Bancos) e, no Screening, buscas, gestores, demais destinatários do e-mail diário (Alertas) e vendedores bloqueados.</>,
                      <>Chaves do Supabase: não criar nada. Todo projeto já traz <Code>SUPABASE_SECRET_KEYS</Code> e <Code>SUPABASE_PUBLISHABLE_KEYS</Code> (chaves novas, que as funções usam). Conferir: painel → Project Settings → API Keys mostra uma chave publishable e uma secret chamadas <Code>default</Code>, e <Code>{"supabase secrets list --project-ref <ref>"}</Code> mostra os dois nomes. Sem elas as funções param com erro claro (não voltam para as chaves antigas).</>,
                      <>Conferir no <Code>supabase/config.toml</Code> uma entrada <Code>[functions.nome]</Code> com <Code>verify_jwt = false</Code> para cada Edge Function. Sem a entrada, publicar sem <Code>--no-verify-jwt</Code> faz o Supabase recusar as chamadas do site. O teste <Code>seguranca-assinaturas</Code> confere.</>,
                    ],
                    extra: <CodeBlock title="Conferir o bucket logos (item 1.7)" code={LOGOS_CHECK_SQL} />,
                  },
                  {
                    q: "1.1. DB_POOLER_URL (como as funções entram no banco)",
                    a: <>Secret das Edge Functions, sem espelho no Vault. Formato: <Code>{"postgresql://db_edge_worker.<ref>:<senha>@<host-do-pooler>:6543/postgres"}</Code></>,
                    bullets: [
                      <>Onde pegar o host: no painel do projeto, botão <b>Connect</b> (topo) → Connection string → Method: <b>Transaction pooler</b>. Copie a linha.</>,
                      <>Na linha copiada: troque <Code>{"postgres.<ref>"}</Code> por <Code>{"db_edge_worker.<ref>"}</Code> e <Code>[YOUR-PASSWORD]</Code> pela senha do item 1.2. Host e porta 6543 ficam como vieram. Nunca copie de outro ambiente: cada projeto tem ref e host próprios.</>,
                      <>Gravar como <Code>DB_POOLER_URL</Code> (item 2). Vale na próxima chamada, sem publicar de novo.</>,
                      <>Não clique em "Reset database password" nessa tela: ele troca a senha do <Code>postgres</Code>, não a do <Code>db_edge_worker</Code>.</>,
                      <>Trocar a senha depois: rodar o <Code>alter role</Code> do item 1.3 com a senha nova e atualizar o secret logo em seguida. Até atualizar, as funções não conectam.</>,
                    ],
                  },
                  {
                    q: "2. Secrets das Edge Functions: como criar",
                    a: <>Criar todos da lista "Secrets das Edge Functions" (card "Lista completa"). Cada ambiente tem os seus valores: nunca copiar de outro ambiente.</>,
                    bullets: [
                      <>Pelo painel: menu lateral → Edge Functions → Secrets → Add new secret → Name (exatamente como na lista) e Value → Save. Para trocar, editar o existente. Vale na próxima chamada, sem publicar de novo.</>,
                      <>Pela CLI (opcional): criar, <b>fora da pasta do projeto</b>, um arquivo de texto com uma linha por secret (<Code>NOME=valor</Code>), rodar <Code>{"supabase secrets set --env-file <arquivo> --project-ref <ref>"}</Code> e apagar o arquivo. Não usar <Code>supabase secrets set NOME=valor</Code> direto: o valor fica no histórico do terminal.</>,
                      <>Conferir: <Code>{"supabase secrets list --project-ref <ref>"}</Code> (mostra só os nomes) ou a lista no painel.</>,
                      <>Não criar pelo Lovable: ele regrava no Supabase a lista antiga de secrets dele. Nunca colar valor em chat, e-mail ou arquivo do repositório.</>,
                      <>Formato: <Code>SIGNING_SECRET</Code>, <Code>WEBHOOK_MASTER_SECRET</Code> e <Code>CRON_SIGNING_SECRET</Code>: gerar cada um com <Code>{"select encode(gen_random_bytes(32), 'hex');"}</Code> (64 letras e números), um valor diferente para cada. A <Code>CRON_SIGNING_SECRET</Code> é a única com espelho no Vault (item 3).</>,
                      <><Code>DB_POOLER_URL</Code>: item 1.1. <Code>FANDI_API_KEY</Code>: chave que a Fandi entrega para o ambiente. <Code>FLOWCREDI_API_KEY</Code> e <Code>FLOWCREDI_WEBHOOK_SECRET</Code>: item 2.1. <Code>IP_GEOLOCATION_API_KEY</Code>: item 2.2.</>,
                      <><Code>GOOGLE_WORKSPACE_SMTP_USER</Code> e <Code>GOOGLE_WORKSPACE_APP_PASSWORD</Code>: item 2.3.</>,
                      <><Code>ENVIRONMENT</Code>: <b>só em produção</b>, com o valor <Code>production</Code>. Em dev e homologação, não criar. O valor aceita maiúsculas. Faz par com a <Code>VITE_SBX_ENVIRONMENT=production</Code> do <Code>.env</Code> (item 6): a secret trava as Edge Functions, o <Code>.env</Code> trava as telas de login.</>,
                      <><Code>FRONTEND_URL</Code>: <Code>{"https://<domínio-do-front>"}</Code>, sem barra no fim. <b>Obrigatória em produção:</b> é ela que tira o Lovable dos domínios aceitos. O domínio precisa estar em <Code>_shared/allowed-domains.ts</Code>; se não estiver, inclua antes de publicar o site e as funções. <Code>DEBUG_MODE</Code>: <Code>true</Code> liga os logs detalhados; sem a secret (ou com outro valor) fica desligado. Em produção, não criar.</>,
                    ],
                  },
                  {
                    q: "2.1. FlowCredi: token e webhook (Portal Parceiro)",
                    a: <>No Portal Parceiro (<Code>parceiro.flowcredi.com.br</Code>), menu Documentação. Cada projeto Supabase tem o seu token e o seu webhook. <b>Produção é outro projeto Supabase</b> (outro ref, outra URL): nada de dev ou homologação vale lá.</>,
                    bullets: [
                      <>Token: Documentação → Tokens → Criar novo token, escolhendo o ambiente. Copiar o valor na hora (ele não aparece de novo) e gravar em <Code>FLOWCREDI_API_KEY</Code> (Edge Functions → Secrets). Vale 3 meses: anotar a data de vencimento e trocar antes.</>,
                      <>Use o seu navegador: na janela de navegador do Claude o botão de copiar não funciona.</>,
                      <>A lista de tokens fica só no navegador onde o token foi criado (em outro navegador ela aparece vazia). Excluir da lista <b>não revoga</b> o token: ele continua valendo até vencer. Token vazado: pedir a revogação à FlowCredi.</>,
                      <>Webhook: Documentação → Webhooks → Cadastrar webhook. URL <Code>{"https://<ref>.supabase.co/functions/v1/financial-gateway-webhook/flowcredi"}</Code>, ambiente do token e um segredo novo (mínimo de 16 caracteres). Gravar o mesmo segredo em <Code>FLOWCREDI_WEBHOOK_SECRET</Code>. O portal não mostra o segredo depois.</>,
                      <>Um webhook por projeto, cada um com o seu segredo: dev (<Code>ldzutiojmcawhwdhojlo</Code>) e homologação (<Code>qadgbfhjtgufioxtyamq</Code>) com ambiente <b>Staging</b>; produção, quando existir, com o ref do projeto de produção e ambiente <b>Produção</b>.</>,
                      <>Produção: token novo com ambiente Produção (o de Staging não serve) em <Code>FLOWCREDI_API_KEY</Code> do projeto de produção; webhook novo com a URL do projeto de produção, ambiente Produção e segredo próprio em <Code>FLOWCREDI_WEBHOOK_SECRET</Code> de produção. As rotas da FlowCredi em produção com <Code>integration_details.partner_environment = production</Code>.</>,
                      <>Todo aviso de Staging vai para todos os webhooks de Staging (dev e homologação). Cada projeto só grava processos que ele mesmo criou (<Code>simulations.external_operation_id</Code>). O aviso do outro projeto fica guardado como pendente, não altera nada e manda o alerta "Webhook: aviso que não é de simulação nossa", no máximo um por hora.</>,
                      <>A lista de webhooks fica na FlowCredi (aparece em qualquer navegador), ao contrário da de tokens. Pausar ou trocar URL e segredo: na própria lista.</>,
                      <>Conferir o nosso lado sem segredo: um POST sem assinatura na URL do webhook deve responder 401 "Assinatura inválida" (503 = falta o secret).</>,
                      <>Conferir o token: uma simulação de uma rota da FlowCredi, começando por um lote da vitrine, deve voltar com ofertas (gravada como "Com ofertas").</>,
                      <>O aviso só chega quando a FlowCredi muda o status de um banco num processo nosso (proposta enviada até o fim). Pedir a ela para movimentar um processo de teste.</>,
                    ],
                  },
                  {
                    q: "2.2. IP Geolocation: chave",
                    a: <>Usada para gravar país, estado e cidade das visitas, simulações e acessos (aba Integrações externas):</>,
                    bullets: [
                      <>A conta no ipgeolocation.io é de César Costa: a chave é pedida a essa pessoa. Ela fica no painel, em <Code>https://app.ipgeolocation.io/dashboard</Code>.</>,
                      <>Plano gratuito, com 1.000 consultas por dia. Ambientes que usam a mesma chave dividem esse limite. O cache de IPs de cada ambiente reduz o gasto: a validade vem do <Code>supabase/seed.sql</Code> (24 horas) e muda na tela Parâmetros (Configuração).</>,
                      <>Gravar em <Code>IP_GEOLOCATION_API_KEY</Code> pelo painel do Supabase (Edge Functions → Secrets).</>,
                      <>Conferir: abra a home do ambiente e veja a visita no relatório Geolocalização. Deve aparecer a cidade; "Não identificado" indica chave errada ou limite do dia. O IP também deve aparecer na tela Cache de IPs.</>,
                    ],
                  },
                  {
                    q: "2.3. Google Workspace: envio dos e-mails",
                    a: <>Todos os e-mails do app saem de uma conta Google (aba Integrações externas):</>,
                    bullets: [
                      <>A conta e a senha de app são da área de <b>Segurança da Informação</b>. Peça por <b>chamado</b>, dizendo para qual ambiente é. Trocar ou renovar a senha também é por chamado.</>,
                      <>Gravar o e-mail da conta em <Code>GOOGLE_WORKSPACE_SMTP_USER</Code> e a senha de app em <Code>GOOGLE_WORKSPACE_APP_PASSWORD</Code>. A senha de app não é a senha normal da conta e não deve ser enviada por chat ou e-mail.</>,
                      <>Conferir: faça uma simulação de cartão, que envia e-mail ao cliente, e veja a linha em <Code>notification_outbox</Code>. Se falhar, o motivo fica em <Code>error_message</Code>. Os e-mails só saem com o Vault e os crons prontos (itens 3 e 4).</>,
                    ],
                  },
                  {
                    q: "2.4. Webdesk da Superbid: login do Screening",
                    a: <>Sem secret nossa: cada pessoa usa o próprio usuário da Superbid, pelo Keycloak dela (realm <Code>sbws</Code>, client <Code>platform-client</Code>):</>,
                    bullets: [
                      <>Endereço de volta do login: <Code>{"https://<domínio do ambiente>/backoffice/screening/superbid-callback"}</Code>. O domínio precisa estar em <Code>_shared/allowed-domains.ts</Code>; fora da lista, o login é recusado (<Code>invalid_payload</Code>).</>,
                      <>Staging usa <Code>sso.stage.superbid.net</Code>; produção usa <Code>sso.superbid.net</Code>. Em homologação, o endereço foi aceito sem cadastro.</>,
                      <>Conferir: no Screening, entre no Webdesk. Se aparecer erro de endereço de volta (<Code>redirect_uri</Code>), peça à equipe da Superbid que cuida do Keycloak para incluir o endereço acima em Valid Redirect URIs do <Code>platform-client</Code>.</>,
                    ],
                  },
                  {
                    q: "3. Vault (o cofre lido pelo cron)",
                    a: <>O Vault fica dentro do banco e só os jobs do cron leem. As funções não leem o Vault e o cron não lê os Secrets. Só dois valores ficam lá. Rodar no SQL Editor do ambiente:</>,
                    bullets: [
                      <><Code>project_self_url</Code> (só existe no Vault): <Code>{"select vault.create_secret('https://<ref>.supabase.co', 'project_self_url', 'URL deste projeto, usada pelos crons');"}</Code></>,
                      <><Code>cron_signing_secret</Code> (espelho da <Code>CRON_SIGNING_SECRET</Code>, com o <b>mesmo valor</b>): <Code>{"select vault.create_secret('<mesmo valor>', 'cron_signing_secret', 'Chave HMAC única dos jobs do cron');"}</Code></>,
                      <>Se já existir, para trocar: <Code>{"select vault.update_secret(id, '<valor novo>') from vault.secrets where name = '<nome>';"}</Code></>,
                      <>Conferir só os nomes: <Code>{"select name, updated_at from vault.secrets order by name;"}</Code></>,
                      <>Ao trocar a <Code>CRON_SIGNING_SECRET</Code>: trocar nos dois cofres, um logo depois do outro. Enquanto estiverem diferentes, os jobs respondem 401 e os e-mails e a geolocalização do login param.</>,
                    ],
                  },
                  {
                    q: "4. Crons do banco",
                    a: <>São 7. Um script só cria todos: <Code>supabase/crons.sql</Code>. O que cada um faz e como conferir: aba Crons.</>,
                    bullets: [
                      <>4.1. Antes: publicar as Edge Functions e criar o Vault (item 3). Sem os dois valores do Vault, o script para e não cria nenhum job.</>,
                      <>4.2. Colar o arquivo inteiro no SQL Editor e rodar. No fim ele lista os jobs: devem aparecer 7, todos com <Code>active</Code> = true. Pode rodar de novo: job com o mesmo nome é substituído.</>,
                      <>4.3. Testar um por vez: <Code>{"do $$ begin execute (select command from cron.job where jobname = '<nome>'); end $$;"}</Code> Nos três que chamam função, ver a resposta em <Code>net._http_response</Code>: 200 ou 202 = certo; 401 = segredo diferente nos dois cofres.</>,
                      <>O teste do <Code>screening-daily</Code> dispara a busca completa e o e-mail de resumo.</>,
                      <>O <Code>limpar-logs-cron-diario</Code> não aceita esse comando de teste (é um <Code>VACUUM</Code>). Rode sozinho: <Code>vacuum cron.job_run_details;</Code></>,
                    ],
                    extra: (
                      <HelpTable
                        head={["Job", "Cron (UTC)", "Em Brasília", "O que faz"]}
                        rows={CRON_JOB_ROWS}
                      />
                    ),
                  },
                  {
                    q: "5. Login, Storage e painel",
                    a: <>Configurações do Supabase fora do SQL:</>,
                    bullets: [
                      <>Login do backoffice: provedor do ambiente (Google em dev; SAML em homologação e produção, card "Domínios e rotas cadastrados", item "Login SAML": provedor na CLI, Entity ID e ACS do projeto cadastrados no provedor da empresa, funções do banco na versão SAML), domínios em <Code>allowed_email_domains</Code> e ao menos um admin ativo em <Code>backoffice_users</Code> (o seed já cria o primeiro, item 1.8).</>,
                      <>Acesso das pessoas: além do cadastro no app, cada uma precisa estar no grupo <b>Wallet Produtos</b>, pedido pelo formulário de CDA. Vale também para o Screening.</>,
                      <>Storage: a logo dos e-mails em <Code>logos/wallet-sbx-header-email.png</Code> (anexada por cid em todos os e-mails). O bucket <Code>logos</Code> é criado pelo seed e as imagens são enviadas no item 1.7.</>,
                      <>Authentication → URL Configuration: Site URL e as Redirect URLs de <Code>/backoffice/login</Code> e <Code>/backoffice/screening/login</Code> (card "Domínios e rotas cadastrados").</>,
                      <>Authentication → Policies: ligar a proteção contra senhas vazadas.</>,
                    ],
                  },
                  {
                    q: "5.1. Pacotes de terceiros: conferir antes de publicar",
                    a: <>As versões vão junto com o código: as do site em <Code>package.json</Code> e <Code>bun.lockb</Code>; as das Edge Functions, em <Code>supabase/functions/_shared/deps/</Code>, um arquivo por biblioteca. Falhas novas aparecem com o tempo, por isso a conferência é refeita perto da data de publicar.</>,
                    bullets: [
                      <>Partir do código mais recente e levar o <Code>bun.lockb</Code> junto: é ele que garante as versões já testadas.</>,
                      <>Na pasta do projeto, rodar <Code>bun install --frozen-lockfile</Code> e depois <Code>bun audit</Code>. Aviso crítico ou alto: avaliar e resolver antes de publicar.</>,
                      <>O <Code>bun audit</Code> não vê as Edge Functions. Conferir à parte, em <Code>{"https://github.com/advisories"}</Code>, os pacotes de <Code>_shared/deps/</Code>: <Code>nodemailer</Code> (e-mail), <Code>jose</Code> (tokens), <Code>postgresjs</Code> (banco), <Code>supabase-js</Code>, <Code>std/http</Code> e <Code>std/encoding</Code>.</>,
                      <>Para trocar a versão de uma biblioteca das Edge Functions: mudar o número no arquivo dela em <Code>_shared/deps/</Code>, rodar os testes e publicar de novo as funções que a usam. Cada função leva uma cópia da biblioteca quando é publicada; sem publicar, continua na versão antiga.</>,
                      <>Os alertas do GitHub vêm do <Code>package-lock.json</Code>, que o ambiente de dev usa para instalar (npm). Homologação instala pelo <Code>bun.lockb</Code>. Trocou uma versão: atualizar os dois arquivos na mesma entrega.</>,
                      <>O <Code>xlsx</Code> (exportar planilha) vem do site do fabricante (<Code>cdn.sheetjs.com</Code>), porque a versão corrigida não existe no npm. Não trocar pela do npm.</>,
                      <>Trocou uma versão: testar antes em homologação. <Code>nodemailer</Code>: enviar um e-mail real. <Code>jose</Code>: publicar todas as Edge Functions e fazer um login. <Code>xlsx</Code>: exportar uma planilha e abrir.</>,
                    ],
                  },
                  {
                    q: "6. Front e publicação",
                    a: <>Por último:</>,
                    bullets: [
                      <><b>Chave pública do front (<Code>VITE_SUPABASE_SB_PUBLISHABLE_KEY</Code>):</b></>,
                      <>6.1. Abrir <Code>{"https://supabase.com/dashboard/project/<ref>/settings/api-keys"}</Code>, aba "Publishable and secret API keys".</>,
                      <>6.2. No quadro "Publishable key", copiar o valor da linha <Code>default</Code> (começa com <Code>sb_publishable_</Code>). <b>Nunca</b> copiar o quadro "Secret keys" (<Code>sb_secret_</Code>): essa dá acesso total ao banco.</>,
                      <>6.3. Colar no chat do Lovable pedindo: "grave no <Code>.env</Code> a <Code>VITE_SUPABASE_SB_PUBLISHABLE_KEY</Code> com este valor". A chave é pública, pode ir no chat. Cada ambiente usa a do seu próprio projeto: nunca copiar de outro ambiente.</>,
                      <>6.4. Não usar <Code>VITE_SUPABASE_PUBLISHABLE_KEY</Code> nem <Code>VITE_SUPABASE_ANON_KEY</Code>: o Lovable regrava as duas com a chave antiga.</>,
                      <>6.5. Conferir: publicar, abrir o site, F12 → Rede. As chamadas ao Supabase devem levar <Code>apikey: sb_publishable_...</Code>.</>,
                      <>6.6. Conferir a proteção das páginas (iframe e CSP): no fim do Sandbox, "Testar proteção das páginas". Todas as linhas devem dar "Certo". Não há nada a configurar: o ambiente é reconhecido pelo endereço do site e pelo <Code>VITE_SUPABASE_URL</Code>. Detalhe na aba Segurança.</>,
                      <>Demais itens do <Code>.env</Code>: seção ".env do front" (card "Lista completa"). <b>Em produção, não esquecer</b> <Code>VITE_SBX_ENVIRONMENT=production</Code>: sem ela, o cliente vê a escolha de ambiente no login. E a secret <Code>ENVIRONMENT=production</Code> (item 2): sem ela, o servidor aceita conta de teste.</>,
                      <>Endereços: passar pelo checklist do card "Domínios e rotas cadastrados", na aba Segredos.</>,
                      <>Cadastrar as rotas da jornada em <Code>orchestrator_configs</Code> (card "Domínios e rotas cadastrados").</>,
                      <>Publicar todas as Edge Functions e regenerar <Code>src/integrations/supabase/types.ts</Code>.</>,
                      <>Conferir a trava em produção: as telas de login não mostram STAGE, e uma conta de teste não entra.</>,
                      <>Conferir: login do cliente e do backoffice, uma simulação com e-mail, o Sandbox e uma busca do Screening.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>
            <HelpTab value="tests">
              <HelpCard
                title="Testes automáticos"
                description="O que é conferido sozinho antes de cada entrega, produto por produto, e como escrever um teste novo."
                items={[
                  {
                    q: "O que são e como rodar?",
                    a: <>São arquivos em <Code>src/test</Code> que chamam as funções do app com uma entrada conhecida e conferem a saída. Rodam em segundos, sem rede, sem banco e sem chave real.</>,
                    bullets: [
                      <><b>Comando:</b> <Code>npx vitest run</Code>, no repositório inteiro. Configuração em <Code>vitest.config.ts</Code>; preparação comum em <Code>src/test/setup.ts</Code>.</>,
                      <><b>Quando:</b> em toda entrega, junto com <Code>npx tsc --noEmit</Code> e o lint. Entrega só com todos passando, e o LEIA traz o resultado (AGENTS.md, seção 1).</>,
                      <><b>Teste falhou:</b> o nome diz a regra que quebrou, e a saída mostra o esperado e o recebido. Corrige-se o código, nunca o teste; o teste só muda quando a regra mudou de propósito, com aprovação do Cesar.</>,
                      <><b>Tela de verdade não é testada aqui:</b> a aparência continua sendo conferida abrindo a tela.</>,
                    ],
                  },
                  {
                    q: "Roteiro por produto",
                    a: <>Cada produto tem o seu roteiro. Produto novo entra nesta tabela com o arquivo dele.</>,
                    extra: <HelpTable head={["Produto", "O que é conferido", "Arquivo"]} rows={TEST_PRODUCT_ROWS} />,
                  },
                  {
                    q: "O que mais é testado?",
                    a: <>As regras que valem para todos os produtos:</>,
                    extra: <HelpTable head={["Área", "O que é conferido", "Arquivo"]} rows={TEST_AREA_ROWS} />,
                  },
                  {
                    q: "Como o contrato com a Superbid é conferido?",
                    a: <>A Superbid copia do Sandbox o código dos botões, banners e chamadas. O teste <Code>contrato-superbid-sandbox</Code> monta todos os roteiros de <Code>src/lib/sandbox-call-guides.ts</Code> e confere contra o código que recebe a chamada.</>,
                    bullets: [
                      <>Campo enviado à ponte <Code>/gate</Code> tem de estar na lista que <Code>src/routes/gate.ts</Code> lê; campo enviado à <Code>financial-gateway-gate</Code>, no tipo que ela lê.</>,
                      <>Ambiente só <Code>staging</Code> ou <Code>production</Code>; botão de oferta com lote, volta e as três UTMs; banners com <Code>utm_source=superbid</Code>, <Code>utm_medium=banner</Code> e campanha própria.</>,
                      <>Mudou um lado sem o outro (campo novo no Sandbox, campo tirado da ponte), o teste quebra antes da integração.</>,
                      <>A Fandi também tem contrato: o endereço de retorno que a simulação manda à Fandi tem de ser aceito pelo webhook (<Code>fandi-webhook</Code>).</>,
                    ],
                  },
                  {
                    q: "Como escrever um teste novo?",
                    a: <>Funcionalidade nova ou alterada traz os testes no mesmo pacote: a regra nova e o caso de erro dela.</>,
                    bullets: [
                      <><b>Arquivo:</b> <Code>{"src/test/<tema>.test.ts"}</Code>, com cabeçalho (<Code>@fileoverview</Code>, <Code>@path</Code>, o que cobre e histórico com data) e comentário <Code>{"/** … */"}</Code> em toda função auxiliar.</>,
                      <><b>Nome do teste:</b> em português, dizendo a regra: "recusa assinatura com mais de 60 s".</>,
                      <><b>Sem nada real:</b> banco, <Code>fetch</Code>, e-mail, relógio e <Code>Deno.env</Code> simulados (<Code>vi.mock</Code>, <Code>vi.stubGlobal</Code>, <Code>vi.useFakeTimers</Code>); segredos e documentos falsos.</>,
                      <><b>Sem <Code>.env</Code>:</b> o teste tem de passar numa cópia limpa do projeto. Se a tela importa o cliente da Supabase, simule o módulo ou importe só o componente testado.</>,
                      <><b>Teste o comportamento, não o texto do código:</b> chame a função ou desenhe a tela e confira o resultado. Ler o arquivo-fonte só para garantir que algo não voltou.</>,
                      <><b>Edge Functions:</b> importe com o caminho numa variável (<Code>{"import(/* @vite-ignore */ String(caminho))"}</Code>), para o <Code>tsc</Code> do app não ler os arquivos do Deno. Sem tela, a primeira linha é <Code>// @vitest-environment node</Code>.</>,
                      <><b>Nunca</b> apagar nem pular um teste (<Code>.skip</Code>, <Code>.only</Code>) por conta própria.</>,
                    ],
                  },
                  {
                    q: "O que ainda não é testado?",
                    a: <>O que depende de algo real fora do código:</>,
                    bullets: [
                      <>As telas no navegador (clique, layout, temas claro e escuro).</>,
                      <>As funções e regras do banco (RPCs, RLS, gatilhos): precisam de um banco de teste.</>,
                      <>As chamadas reais aos parceiros (Superbid, Fandi, FlowCredi, FIPE) e as Edge Functions publicadas.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            <HelpTab value="rpcs">
              <RpcCatalogTab />
            </HelpTab>

            <HelpTab value="customer-simulations">
              <HelpCard
                title="Simulações do cliente"
                description="Tela /produtos/simulacoes, botão Minhas simulações da home e a situação dos lotes das visitas e simulações."
                items={[
                  {
                    q: "Resumo: o que cada produto mostra",
                    a: <>Quem decide a aba de cada simulação é a RPC <Code>get_customer_simulations</Code>. Em financiamento e cartão, Encerrada (lote fora de negócio) vale mais que Expirada.</>,
                    extra: <HelpTable head={["Produto", "Abas", "Quando expira", "Lote encerrado"]} rows={CUSTOMER_SIMULATION_ROWS} />,
                  },
                  {
                    q: "De onde vem a regra de cada simulação?",
                    a: <><b>Do histórico da própria simulação, nunca da rota de hoje.</b> A tela lê a rota gravada em <Code>simulations.raw_payload</Code> (<Code>rules</Code>, <Code>page_configs</Code> e <Code>integration_details</Code>). A rota pode ser editada ou ficar inativa, e a simulação continua com a regra com que foi feita, a não ser que o admin marque a mudança ao salvar a rota (próxima pergunta).</>,
                    bullets: [
                      <><b>Vem do histórico:</b> validade (<Code>simulation_validity_days</Code>), Parcela Padrão (<Code>default_installments</Code>), WhatsApp (<Code>urlWhatsApp</Code> ou <Code>whatsapp_number</Code>) e selo de parceria (<Code>page_configs.offer_panel.partner</Code>).</>,
                      <><b>Única exceção:</b> a vigência das tarifas do cartão (<Code>payment_fees_valid_from</Code>). Ela compara a data da simulação com a tabela que vale na rota de hoje; lida do histórico, a simulação nunca expiraria.</>,
                      <><b>Seguro:</b> não grava simulação. A validade, o WhatsApp e o selo vêm da consulta, em <Code>visit_updates.raw_payload</Code>. Rota inativa não tira a consulta da lista.</>,
                      <><b>Mudar ou inativar a rota</b> vale para as simulações feitas depois. "Simular novamente" é uma simulação nova e usa a rota de hoje.</>,
                      <>Do <Code>integration_details</Code>, a simulação guarda só o contato de WhatsApp (<Code>financial-gateway/persist-data.ts</Code>).</>,
                    ],
                  },
                  {
                    q: "Como mudar o WhatsApp ou a validade das simulações já feitas?",
                    a: <>Backoffice › Rotas › Edit, aba "Regras & Integração". Mude "URL do WhatsApp" ou "Validade da simulação (dias)" e clique em Salvar Rota. Se houver simulação não expirada com o valor antigo, abre o painel "Atualizar as simulações já feitas?":</>,
                    bullets: [
                      <><b>O que aparece:</b> só o que mudou, desmarcado, com o valor gravado nelas, o novo e quantas simulações mudam. Na validade, também quantas expiram na hora. Se nada disso mudou, ou se não há simulação para mudar, a rota é salva direto.</>,
                      <><b>Botões:</b> sem marcar, "Salvar só a rota" (vale para as novas); marcando, "Salvar rota e atualizar N simulações"; "Voltar" não salva nada.</>,
                      <><b>Quais mudam:</b> as feitas por aquela rota e ainda não expiradas. Expirada, com todos os lotes encerrados ou de outra rota não muda. Vale para todas as rotas, ativas ou não.</>,
                      <><b>Por produto:</b> financiamento muda os dois. Crédito já enviado ao banco só muda o WhatsApp. Cartão só tem WhatsApp, e não muda a simulação anterior à vigência das tarifas. Seguro muda os dois, na consulta (<Code>visit_updates.raw_payload</Code>).</>,
                      <><b>Mais dias não reabre</b> simulação que já expirou. Valores, taxas e parcelas nunca mudam.</>,
                      <><b>No banco:</b> <Code>save_backoffice_orchestrator_config</Code> grava a rota e as simulações juntas (se uma falha, nada é salvo) e devolve quantas mudaram. As quantidades do painel vêm de <Code>get_backoffice_route_simulations_impact</Code>; quais mudam, de <Code>route_simulations_to_update</Code>. As três só para admin.</>,
                      <><b>Registro:</b> cada simulação guarda em <Code>raw_payload.rule_updates</Code> quem mudou, quando, o valor de antes e o de depois. Se o crédito for enviado de novo, a simulação passa a guardar a rota do novo envio; os envios anteriores ficam em <Code>simulation_updates</Code>.</>,
                    ],
                  },
                  {
                    q: "O que é a tela?",
                    a: <>O cliente logado na SBX vê as simulações dele por produto. Exige login (fica fora do <Code>isPublicPath</Code> de <Code>produtos.lazy.tsx</Code>) e não entra no Google (<Code>noindex</Code>).</>,
                    bullets: [
                      <><b>Carrossel:</b> um box por seção (ilustração, nome e quantidade), com borda azul na aberta. A seção em que o cliente não tem simulação fica apagada, com 0 e sem clique. No celular, os boxes ficam numa faixa que rola (<Code>DragStrip</Code>, a mesma do carrossel de opções): o escolhido vai para o meio e fica maior na mesma proporção, e as setas só aparecem do lado que tem mais. No computador, os boxes ficam em coluna, à esquerda dos cards, sem rolar; o escolhido também fica maior, sem empurrar os outros. Nos dois, o carrossel sobe junto com a página. A tela não tem título (como a de ofertas).</>,
                      <><b>Selo de parceria:</b> o mesmo que o cliente viu ao simular. Vale por aba (Publicadas, Expiradas, Encerradas; nos empréstimos e seguros, a do produto). Se todas as simulações da aba, contando todas as páginas, têm o mesmo selo, ele fica uma vez no alto, na linha das abas. Com selos diferentes, ou com alguma simulação sem selo, cada card mostra o seu: sobre a foto, acima da data, ou na faixa azul do card de empréstimo e de seguro. A altura do card não muda. O cartão não tem parceria.</>,
                      <><b>Fotos:</b> enquanto a foto não chega, a área dela mostra um skeleton. Cada card baixa primeiro a foto que aparece e só depois as vizinhas (<Code>PhotoCarousel.tsx</Code>, o mesmo da lista de ofertas, do Screening e do Sandbox).</>,
                      <><b>Abas:</b> Financiamento (imóveis, carros, caminhões) e Cartão = Publicadas (lote aberto ou ainda não conferido), Expiradas (pedem nova simulação) e Encerradas (lote fora de negócio, mesmo que já tenha expirado). Empréstimos = uma aba por produto (Home Equity e Car Equity), só dos produtos que o cliente tem: o que passou da validade sem ser enviado ao banco não aparece, porque não há lote para mostrar; o que já foi enviado continua, com a resposta. Seguros = também uma aba por produto, com as consultas dentro da validade. A quantidade fica num Badge azul na aba aberta e cinza nas outras. Sem escolher, abre a primeira aba com simulação.</>,
                      <><b>Páginas:</b> a tela recebe 24 simulações por vez, só da seção e da aba abertas. No computador, Anterior e Próxima; no celular, mais 24 quando a rolagem chega perto do fim, como na lista de ofertas. As quantidades do carrossel e das abas são sempre do total, contadas no banco. Se uma página falhar, aparece o aviso com "Tentar novamente".</>,
                      <><b>Cards:</b> um por produto, em <Code>products/&lt;tipo&gt;/&lt;produto&gt;/simulations/</Code>, sobre o card base <Code>shared/simulations/SimulationCard.tsx</Code>, no mesmo padrão visual do card de ofertas (<Code>CardOfferV</Code>): horizontal no computador (a partir de 1024 px) e vertical no tablet e no celular, foto com carrossel e placeholder "Foto Indisponível", selos azuis sobre a foto, modalidade, vendedor, local, lote e painel de valor. Cada produto tem também seu skeleton-espelho (<Code>*SimulationCardSkeleton</Code>), como o <Code>CardOfferVSkeleton</Code>. Mostram o que foi gravado na simulação.</>,
                      <><b>Card de empréstimo (home e car equity):</b> <Code>shared/simulations/CreditSimulationCard.tsx</Code>, só vertical: três por linha no computador, dois no tablet (todos da mesma altura) e um no celular. Faixa azul com o produto e o valor solicitado (o que o cliente digitou); status, data e hora; a garantia: imóvel (tipo, cidade e UF) ou veículo (ano, UF, placa mascarada e proprietário), valor e situação (quitado ou saldo devedor); e o meio, que muda com a resposta dos bancos. Nos dois produtos, os valores ficam na mesma altura em todos os cards da linha, com ou sem o botão do WhatsApp e com ou sem o carrossel. Dado que não foi gravado não aparece.</>,
                      <><b>Card de seguro:</b> <Code>insurance/auto/simulations/SeguroAutoSimulationCard.tsx</Code>, vertical como o de empréstimo. O seguro não grava simulação nem valor: cada card é uma consulta (a pessoa logada abriu a página do seguro). Tag preta: &quot;Consultado em&quot;, com data e hora. Tag azul: &quot;Direcionado ao parceiro&quot;, só para quem foi ao site do parceiro; a ida atualiza a mesma consulta, sem criar outro card. Passou da validade, não aparece nem conta.</>,
                      <><b>Sem nenhuma simulação:</b> os boxes ficam todos apagados e a tela mostra &quot;Você ainda não tem simulações&quot;, com o botão &quot;Ver produtos&quot;, que leva à home.</>,
                      <><b>Carrossel de opções (<Code>shared/simulations/OptionCarousel.tsx</Code>):</b> o mesmo nos passos e nos cards, sempre que há mais de uma opção: bancos (imóveis), condições (Home e Car Equity) e parcelas (cartão). Espaços do mesmo tamanho, a escolhida em destaque. O que não cabe na largura rola com o dedo ou o mouse, com setas só do lado que tem mais, e a escolhida vai para o centro. A Fandi devolve uma opção só e não usa carrossel. Em Home e Car Equity, com uma opção só, ficam apenas a parcela, a taxa e o "Ver detalhes", centralizados.</>,
                      <><b>Bancos (imóveis):</b> um logo por banco da última simulação, na condição exibida ao cliente; clicar troca parcela, valor e CET do card. Abre no banco de menor parcela.</>,
                      <><b>Opções (Home e Car Equity):</b> uma caixa por condição, no passo e no card (<Code>ConditionOffer.tsx</Code>), com a 1ª e a última parcela (ou uma só, quando são iguais) e o CET. Home Equity: SAC pós, SAC pré, Price pós e Price pré, nessa ordem. Car Equity: da menor para a maior taxa.</>,
                      <><b>Opção marcada:</b> no passo de ofertas de Home e Car Equity, o botão de seguir ("Solicitar análise") grava a condição escolhida (step <Code>CHOOSE_CONDITION</Code> da <Code>financial-gateway</Code>, campo <Code>chosen</Code> em <Code>simulation_consults.simulation_details</Code>). O card e o Ver detalhes abrem nela; sem marca, na primeira. Só guarda a escolha para a tela: não muda a proposta enviada nem chama o parceiro. Se a gravação falhar, o cliente segue normalmente.</>,
                      <><b>Mesmo desenho no passo de ofertas:</b> o <Code>FlowOffersStep</Code> usa o <Code>BankCarousel</Code> em imóveis (abre no banco da menor 1ª parcela) e o <Code>ConditionOffer</Code> em Home e Car Equity, com os valores na caixa única (<Code>OfferValues</Code>).</>,
                      <><b>Ver detalhes (FlowCredi):</b> abre o painel do passo de ofertas com as condições e as parcelas gravadas. Não simula de novo e não chama o parceiro. Condição sem a tabela de parcelas gravada mostra só o resumo. Em Home e Car Equity, o fim do painel traz o mesmo "*" do passo de ofertas. As opções do painel seguem a mesma ordem das caixas do card e do passo (<Code>condition-options.ts</Code>): Home Equity, SAC pós, SAC pré, Price pós e Price pré; Car Equity, da menor taxa para a maior; imóveis, Padrão primeiro e depois da menor taxa para a maior.</>,
                      <><b>Resposta dos bancos (imóveis, Home e Car Equity):</b> regra única, <Code>proposalStage</Code> em <Code>simulation-rules.ts</Code>, a partir do último aviso recebido. Aguardando: as opções simuladas, inclusive quando um banco negou e outro ainda analisa. Algum aprovou ou pré-aprovou: "Aprovada", só com os logos dos bancos que aprovaram. Todos negaram: "Sem ofertas", com os que negaram em cinza. Depois da resposta, as parcelas e o Ver detalhes saem, porque a FlowCredi não devolve o valor, a taxa e o prazo aprovados: ficam o valor e o prazo pedidos. O motivo da recusa não aparece.</>,
                      <><b>Logo do banco que respondeu:</b> vem do cadastro (tela Bancos), pelo de-para <Code>financial_institution_partners</Code>. Banco sem logo ou sem de-para mostra só o nome.</>,
                      <><b>Cartão:</b> o mesmo carrossel de parcelas do passo, aberto na Parcela Padrão gravada na simulação, com total pago e tarifa. As parcelas são as gravadas na simulação, com o valor daquele dia.</>,
                      <><b>Lote encerrado:</b> o card continua com os valores da simulação enquanto ela não expirou (imóveis e veículos: validade gravada na simulação; cartão: as mesmas tarifas vigentes). Não mostra "Simular novamente". Expirou, mostra só o lote.</>,
                      <><b>WhatsApp:</b> nos produtos da FlowCredi (Imóveis, Home Equity e Car Equity), só depois do envio da solicitação, com o produto e o protocolo na mensagem (campo <Code>protocol</Code> da RPC). Nos outros, "Continuar pelo WhatsApp" aparece quando a rota tinha, ao simular, <Code>urlWhatsApp</Code> ou <Code>whatsapp_number</Code> no <Code>integration_details</Code> (Backoffice › Rotas › editar › "Regras &amp; Integração"). No lote encerrado, só enquanto a simulação não expirou. No card horizontal de imóveis, com os dois botões, ficam lado a lado: "Simular" e "WhatsApp".</>,
                      <><b>Rótulo do valor simulado:</b> muda com a modalidade do lote, igual no card e no painel do lote. Leilão: "Lance simulado". Mercado Balcão e Compre Já: "Valor simulado por unidade". Tomada de preço: "Valor de referência simulado". Lote sem modalidade: "Valor simulado". A lista de ofertas mostra o valor de agora, com "Lance atual", "Valor de venda por unidade", "Valor de referência" e "Valor de venda".</>,
                      <><b>Painel do lote:</b> abre pela linha "Lote # · Oferta →" ou pelo nome do lote, só com o lote ainda publicado; sem painel para abrir, a linha é só texto, sem a setinha. Não consulta a Superbid ao abrir. Em Minhas simulações, mostra o lote como foi gravado na simulação (fotos, descrição, evento, encerramento e valor); só o valor atual e a situação do lote vêm da Superbid, na conferência feita ao abrir a tela. Na lista de ofertas, mostra o que veio na consulta da lista.</>,
                      <><b>Valor do lote mudou:</b> embaixo do valor simulado, o card mostra &quot;Valor atual: R$ X (em DD/MM/AAAA HH:MM)&quot;, só quando o valor atual é diferente do simulado; sem a linha, o espaço fica reservado e o card tem a mesma altura. A data é a da consulta à Superbid. O clique abre o painel do lote, com &quot;O valor pode mudar até o fim do evento&quot;. Vale para imóveis, veículos e cartão; empréstimo e seguro não têm lote.</>,
                      <><b>Simular novamente:</b> CONSULT no orquestrador com o produto e o lote, como o Simular da lista de ofertas; o orquestrador decide a rota. Aparece no financiamento expirado, no cartão com tarifas novas, em todo card de empréstimo e no seguro, em que o botão se chama &quot;Cotar novamente&quot;.</>,
                      <><b>Lote e oferta:</b> o lote é o número do leilão, o que o cliente vê na tela; a oferta é o número da Superbid, o do endereço da página. As telas da jornada mostram o lote; os e-mails e as mensagens do WhatsApp trazem os dois ("Lote 123 · Oferta 5146871"). O texto sai de <Code>_shared/lot-text.ts</Code>.</>,
                      <><b>Botão nos e-mails:</b> os e-mails de simulação (Cartão e Veículos) e os do envio à FlowCredi (Imóveis, Home Equity e Car Equity) têm "Ver minhas simulações", que abre esta tela no produto do e-mail. Quem não está logado entra e volta para o mesmo produto. O endereço não leva nada do cliente nem da simulação; as UTMs são <Code>wallet</Code>, <Code>email</Code> e <Code>wallet_minhas_simulacoes</Code>. Com "Consultar oferta" e WhatsApp no mesmo e-mail, fica na linha de baixo. Todos os botões têm a mesma largura; em telas de até 560 px, ficam um embaixo do outro, na largura toda. O domínio vem de <Code>FRONTEND_URL</Code>; sem ela, o botão não aparece. Código em <Code>financial-gateway/email-offer-button.ts</Code>.</>,
                      <><b>Endereço:</b> <Code>/produtos/simulacoes?flow=&lt;nome&gt;</Code>, no padrão da lista de ofertas. Nomes: {SIMULATION_CALLS.slice(1).map((call) => call.label).join(", ")} (lista <Code>SIMULATION_FLOWS</Code> em <Code>simulation-rules.ts</Code>). Carros e Caminhões, da lista de ofertas, abrem em Veículos. Sem <Code>flow</Code>, com outro nome ou sem simulação no produto, abre no primeiro que o cliente tem.</>,
                      <><b>Home:</b> cada seção de produto ganha o botão Minhas simulações (contorno, com a quantidade de vigentes numa pílula com degradê), só com login e só com simulação vigente. O botão abre no produto da seção. No menu do avatar também há o item Minhas simulações (sempre, com login), que abre no primeiro produto com simulação. Os dois gravam a visita antes de abrir: <Code>flow_simulacoes</Code> no botão e <Code>header_simulations_click</Code> no menu.</>,
                    ],
                  },
                  {
                    q: "Validade e vigência (tela Rotas)",
                    a: <>Duas chaves em <Code>orchestrator_configs.rules</Code>, editáveis na tela Rotas. A validade vale para as simulações feitas depois da mudança e, se o admin marcar ao salvar, para as não expiradas; a vigência das tarifas vale também para as que já existem:</>,
                    bullets: [
                      <><Code>simulation_validity_days</Code> (Validade da simulação, dias; 30 nas rotas de financiamento, crédito e seguro): passou, fica Expirado. No seguro, some da tela. No crédito, também, se não foi enviado ao banco (sem status, pendente envio, falha, com ofertas ou sem ofertas). Vazio: não expira. Cada simulação usa a que foi gravada nela.</>,
                      <><Code>payment_fees_valid_from</Code> (Vigência das tarifas, cartão; sempre digitada): simulação feita antes desse dia não mostra as parcelas e pede para simular de novo. É lida da rota de hoje.</>,
                      <>Em que aba cada simulação fica e quais são as vigentes, quem decide é a RPC <Code>get_customer_simulations</Code>. As mesmas contas de validade e de vigência, para o aviso do card, ficam em <Code>src/features/financial-hub/simulations/simulation-rules.ts</Code> (teste <Code>simulacoes-cliente.test.ts</Code>): mudou em um, muda no outro.</>,
                    ],
                  },
                  {
                    q: "De onde vêm os dados?",
                    a: <>Da Edge Function <Code>sbx-simulation-query</Code> (GET), com a mesma segurança da <Code>sbx-offer-query</Code>: sessão sbX validada pelo wrapper, cabeçalhos obrigatórios e 60 chamadas por minuto por IP (cada página, aba e produto é uma chamada). O cliente é sempre o do token.</>,
                    bullets: [
                      <><Code>mode=full</Code> (a tela): uma página de 24. <Code>sections</Code> traz os produtos de cada seção, em ordem de preferência (<Code>8;2,3,4,5;1</Code>), e vale a primeira em que o cliente tem algo; <Code>tab</Code> e <Code>page</Code> são opcionais. Seções fora do formato: 400 <Code>invalid_sections</Code>.</>,
                      <><b>Lotes:</b> ao abrir a tela, a função confere na Superbid todos os lotes do cliente que ainda podem mudar e grava a situação, antes de ler a página. Ao trocar de página, aba ou seção (<Code>refresh=0</Code>), não confere de novo. Falha da Superbid, mais de 5 segundos de espera ou resposta sem nenhum dos lotes pedidos: mostra o que está no banco, com o aviso de que os lotes não foram conferidos agora.</>,
                      <>Ambiente: a conferência usa a Superbid do ambiente do login (<Code>production</Code> ou <Code>staging</Code>, no token da sessão). Os lotes das simulações vêm de produção: entrando por staging, eles não voltam e a tela mostra o aviso (log <Code>offer-status.none_returned</Code>). Em produção o login é sempre de produção (<Code>VITE_SBX_ENVIRONMENT</Code>).</>,
                      <>Erro ao carregar (rede, servidor fora ou limite de chamadas): tela padrão de erro (<Code>ErrorCountdown</Code>) com "Não foi possível carregar as suas simulações." e o código entre parênteses, em letra menor; tenta de novo sozinha em 5 segundos ou no botão. Ver a aba Rate limit.</>,
                      <><Code>mode=light</Code> (o botão da home e o menu do avatar, numa chamada só, a cada vez que a home ou outra tela com o menu abre): só o banco, sem consultar a Superbid, e só as quantidades por produto e aba, com as vigentes. Nenhuma simulação sai.</>,
                      <><Code>mode=detail</Code> com <Code>simulation_id</Code> (Ver detalhes): condições e parcelas de <Code>simulation_consults</Code>, só do dono da simulação. De outro cliente ou inexistente: 404 <Code>not_found</Code>.</>,
                      <>A RPC não procura a rota ativa: lê a regra gravada na simulação ou na visita (ver "De onde vem a regra de cada simulação?"). Só no cartão ela acha a rota de hoje, para a vigência das tarifas, na ordem da <Code>orchestrator</Code> (evento, vendedor, produto, subcategoria, categoria) e pelo tipo de pessoa do cliente.</>,
                      <>Leitura pela RPC <Code>get_customer_simulations</Code> (só <Code>db_edge_worker</Code>), porque o <Code>db_edge_worker</Code> não lê <Code>status_types</Code>, <Code>product_types</Code>, <Code>partners</Code> nem <Code>orchestrator_configs</Code>. Sem CPF, e-mail nem telefone na resposta. No crédito, a placa sai mascarada (<Code>ABC••23</Code>), e o CEP e o banco do saldo devedor não saem.</>,
                    ],
                  },
                  {
                    q: "Como a situação dos lotes é atualizada?",
                    a: <>Três campos novos: <Code>offer_available</Code> e <Code>offer_checked_at</Code> em <Code>visit_offers</Code> e <Code>simulation_offers</Code>, e <Code>offer_current_value</Code> em <Code>simulation_offers</Code>. Índice parcial por <Code>offer_id</Code> onde <Code>offer_available</Code> não é false.</>,
                    bullets: [
                      <><b>offer_available:</b> true = a Superbid deixa negociar (<Code>available</Code>, <Code>giveYourBid</Code> ou <Code>makeYourProposal</Code>) e a data de fim não passou (a Superbid manda a hora de São Paulo, sem fuso, e ela é lida assim: <Code>upstreamDateMs</Code>); false = vendido, encerrado, removido, data de fim passada ou, no Screening, fora da consulta; vazio = registro antigo, ainda não conferido. Regra em <Code>classifyOfferAvailable</Code> (<Code>_shared/upstream-offer.ts</Code>).</>,
                      <><b>Só muda lote true ou vazio.</b> Depois de false, nada muda: um lote republicado pode ter outro preço e outras características.</>,
                      <><b>Valor:</b> em <Code>visit_offers</Code> o próprio <Code>offer_value</Code>; em <Code>simulation_offers</Code> o <Code>offer_current_value</Code>, porque o <Code>offer_value</Code> de lá é o valor com que o cliente simulou e não muda.</>,
                      <><b>Quem atualiza:</b> a visita e a simulação (o lote lido na hora pela <Code>hydrate-data</Code>), o Screening (páginas da listagem e conferência pelo id; todo dia às 20:00 de Brasília pelo cron <Code>screening-daily</Code>, e na busca manual) e a tela de simulações (ao abrir). Todos pela RPC <Code>save_offer_statuses</Code> (só <Code>db_edge_worker</Code>), em <Code>_shared/offer-status.ts</Code>.</>,
                      <><b>Consulta em grupo:</b> <Code>filter=id:[...]</Code> na API de ofertas, até 60 lotes por chamada (<Code>fetchOffersByIdsRaw</Code>); com mais de 60, um grupo depois do outro. Na tela de simulações, todos os grupos juntos têm no máximo 5 segundos. Lote já encerrado não é consultado de novo. Na tela de simulações, lote que não volta fica como está: o banco não guarda de qual ambiente da Superbid ele veio, e o lote de produção não existe na consulta de homologação. No Screening, que só consulta produção, o lote que não volta aberto é tratado como fora de negócio.</>,
                      <><b>Log:</b> a tela de simulações registra quantos lotes pediu, quantos voltaram e o endereço consultado. Se nenhum voltar, o registro <Code>offer-status.none_returned</Code> sai sempre; nos outros casos, só com <Code>DEBUG_MODE</Code> ligado.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>

            <HelpTab value="screening">
              <HelpCard
                title="Acesso e perfis"
                description="Quem entra no módulo /backoffice/screening e o que cada perfil pode fazer."
                items={[
                  {
                    q: "Quem entra no Screening?",
                    a: <>Mesmo login do backoffice (Google; em homol, SAML), e só quem está ativo em <Code>screening_users</Code> e em <Code>backoffice_users</Code>. Inativar a pessoa no backoffice tira também o acesso ao Screening. A sessão vem de <Code>get_screening_session()</Code>. Endereço: <Code>/backoffice/screening</Code> (rota fora do layout do backoffice, <Code>backoffice_.screening*</Code>: tem login próprio do Screening). Em produção fica atrás da mesma VPN do <Code>/backoffice</Code>.</>,
                    bullets: [
                      <><b>Visualizador</b> (<Code>viewer</Code>): só consulta.</>,
                      <><b>Gerente</b> (<Code>manager</Code>): aprova, retira e dispara a busca diária.</>,
                      <><b>Administrador</b> (<Code>admin</Code>): também altera buscas e filtros e dispara a busca completa.</>,
                    ],
                  },
                  {
                    q: "Onde cadastro os usuários?",
                    a: <>No backoffice, menu Screening → Usuários (<Code>/backoffice/screening-users</Code>), só admin do backoffice. RPCs <Code>get_screening_users</Code> e <Code>save_screening_user</Code> (a gravação passa pela Edge Function <Code>manage-backoffice-users</Code>, que manda o alerta do grupo Acesso). Ao digitar o e-mail, a tela mostra o nome do cadastro do backoffice (o campo Nome é bloqueado); se a pessoa não tem cadastro ativo lá, o nome fica vazio, a tela avisa e não salva. Só fica ativo quem já tem cadastro ativo em Usuários do backoffice, e a pessoa também precisa estar no grupo Wallet Produtos (formulário de CDA). Aqui é só o acesso: o e-mail diário é cadastrado em Screening → Alertas. Inativar a pessoa inativa também os alertas do Screening com o mesmo e-mail; ativar não os ativa. O item "Abrir" do menu abre o Screening (<Code>/backoffice/screening</Code>) em outra aba para quem tem perfil.</>,
                  },
                  {
                    q: "Como a tela lê e grava os dados?",
                    a: <>Só por RPC <Code>security definer</Code> (<Code>get_screening_*</Code>, <Code>save_screening_*</Code>), que conferem o perfil e devolvem erro em código (<Code>{"{ ok: false, error }"}</Code>). As tabelas <Code>screening_*</Code> têm RLS sem acesso direto, nem para a chave secreta do Supabase: a busca, o e-mail diário e a FIPE também usam só função, pelo <Code>db_edge_worker</Code>.</>,
                  },
                ]}
              />

              <HelpCard
                title="Busca na Superbid"
                description="Como os lotes chegam: busca diária no horário, ou manual pelo botão do cabeçalho."
                items={[
                  {
                    q: "Quando a busca roda?",
                    a: <>Todo dia às 20h de Brasília, pelo job <Code>screening-daily</Code> do <Code>pg_cron</Code> (<Code>0 23 * * *</Code> UTC), sempre a Busca completa; e quando um manager ou admin clica em "Buscar na Superbid" (incremental) ou um admin em "Busca completa".</>,
                    bullets: [
                      <>O job chama a Edge Function <Code>screening-daily</Code> com HMAC: chave única dos jobs no Vault (<Code>cron_signing_secret</Code>) e o mesmo valor no secret <Code>CRON_SIGNING_SECRET</Code>. <Code>verify_jwt = false</Code> no <Code>config.toml</Code>.</>,
                      <>O botão chama a Edge Function <Code>screening-run</Code>. Só uma busca por vez (<Code>start_screening_run</Code>).</>,
                      <>Para conferir: <Code>{"select jobname, schedule, active from cron.job where jobname = 'screening-daily';"}</Code></>,
                    ],
                  },
                  {
                    q: "Qual a diferença entre incremental e completa?",
                    a: <>A completa relê todos os lotes (preço, agente, prazo, financiamento) e roda sozinha todo dia às 20h; pelo botão, só admin. A incremental traz só lotes novos, os que passaram a aceitar financiamento e os encerrados, e roda só pelo botão.</>,
                  },
                  {
                    q: "Como a FIPE entra no Screening?",
                    a: <>Carros e caminhões. O valor fica no nosso banco (<Code>screening_offers.fipe_*</Code>); o Código Fipe vai para o Webdesk ao habilitar o financiamento. Serve para o corte "Valor mínimo em % da FIPE" da busca (abaixo disso, Fora dos filtros com o motivo "Abaixo da FIPE": provável sinistro).</>,
                    bullets: [
                      <>Motor: no fim da busca, consulta os pré-selecionados e aprovados ainda sem FIPE (até 60 por execução), pelo título e ano (<Code>_shared/fipe.ts</Code>).</>,
                      <>Fonte: <Code>fipe.parallelum.com.br</Code>, gratuita, 500 consultas por dia sem token (sem secret); reserva: site oficial da FIPE.</>,
                      <>Botão "Consultar FIPE" (só na aba Pré-selecionados: aprovado já tem FIPE): lotes da página ainda sem FIPE, pela Edge Function <Code>fipe-lookup</Code>, para não passar das 500 por dia.</>,
                      <>Mais de uma versão: link "FIPE: escolher versão (N)" na linha do lote. "FIPE não encontrada": link para consultar de novo ou informar o Código Fipe (valor pelo código e o ano do lote). Implementos (ex.: semirreboque) não têm tabela FIPE.</>,
                      <>A busca tenta a tabela da busca e, se não achar, a outra (caminhões ↔ carros; ex.: Kia Bongo na busca Caminhões). Modelo sem a 1ª palavra no nome da FIPE é procurado pelo número (ex.: "Delivery 11.180" → "11-180"). Tração do título ou da descrição (4x2, 4x4…) tira as versões com outra tração; palavras da descrição desempatam.</>,
                      <>"Tabela FIPE" da busca (Configuração: Nenhuma, Carros ou Caminhões; <Code>screening_searches.fipe_vehicle_type</Code>). Definida: o motor e o botão consultam a FIPE nessa tabela, e o lote só pode ser aprovado com FIPE encontrada (Aprovar desabilitado; o banco recusa com <Code>fipe_required</Code>). Implementos sem tabela FIPE ficam sem aprovação nessa busca. O "Valor mínimo em % da FIPE" é só o corte.</>,
                      <>Sem lotes pendentes na página, o botão vira "Reconsultar FIPE" (lotes com mais de uma versão ou não encontrados). A janela da FIPE mostra a descrição do lote, com tração, E5/E6, eixos e cabine em negrito.</>,
                    ],
                  },
                  {
                    q: "Como funciona o financiamento na Superbid (Habilitar, Voltar, Retirar)?",
                    a: <>Manager ou admin entra na Superbid com o próprio usuário (mesmo login do Webdesk) e o Screening grava o produto no Webdesk em nome da pessoa (Edge Function <Code>screening-financing</Code>).</>,
                    bullets: [
                      <>Aprovados → Habilitar: palavra de financiamento da rota na descrição, Código Fipe e "Aceita financiamento" = Sim. O lote vai para Habilitados. "Habilitar todos (N)" (aba Aprovados): painel lateral com o andamento (total, habilitados, com erro, faltam e os erros); um login para todos os aprovados abertos da busca, um por um.</>,
                      <>Habilitados → Voltar (para Aprovados) ou Retirar (com motivo): tira a palavra da descrição e grava "Aceita financiamento" = Não.</>,
                      <>Financiamento ligado na Superbid = palavra na descrição ou "Aceita financiamento" = Sim; qualquer lote lido nessa situação vai sozinho para Habilitados, mesmo se estava em outra aba. Completo (palavra + Sim + Código Fipe; o código só em carros e caminhões) = Habilitado; faltando algum = Habilitado com erro, com a tag "Falta: …". Nenhum dos dois = Desligado. Habilitado mantém os alertas de Fora dos filtros (AV, vendedor, regras).</>,
                      <>Habilitado com erro → Corrigir (completa no Webdesk palavra, Sim e Código Fipe da FIPE do Screening; sem FIPE encontrada, abre a FIPE antes) ou Retirar (tira a palavra, "Aceita financiamento" = Não, com motivo).</>,
                      <>Ambiente na janela: Produção (os lotes do Screening são de produção) ou Staging (teste).</>,
                      <>Sessão do Webdesk: só nesta aba do navegador, renovada enquanto o Screening está aberto. Login na página toda; na volta, a janela de financiamento reabre por cima da lista, mostra "Entrando no Webdesk…" e continua a ação se ela já tinha sido pedida. Erro da Superbid aparece dentro da janela. "Sair" do Screening sai do Webdesk também.</>,
                      <>Nenhum secret: o login usa o cliente público da Superbid (<Code>platform-client</Code>, PKCE); o token nunca é gravado no banco.</>,
                      <>Volta do login: <Code>{"<origem>/backoffice/screening/superbid-callback"}</Code> (<Code>superbid-login.ts</Code>; a Edge Function <Code>screening-financing</Code> só aceita esse caminho, num domínio de <Code>_shared/allowed-domains.ts</Code>). Não foi cadastrada na Superbid: o <Code>platform-client</Code> aceita o endereço de volta sem cadastro.</>,
                    ],
                  },
                  {
                    q: "Como o motor funciona?",
                    a: <>Em <Code>_shared/screening-run.ts</Code>, em etapas curtas que se encadeiam (o andamento fica em <Code>screening_runs.progress</Code>):</>,
                    bullets: [
                      <>Lê as páginas de cada busca ativa e grava os lotes (<Code>save_screening_offers</Code>).</>,
                      <>Marca os lotes com a palavra de financiamento, que vem de <Code>orchestrator_configs.offer_query_keyword</Code> (<Code>home_key</Code> = <Code>search_key</Code>).</>,
                      <>Busca completa lida inteira e sem erro: lote que sumiu da listagem é conferido pelo id na Superbid (em grupos de 60) e, se não voltar aberto, vira encerrado ("Encerrado: saiu do site" no histórico). Pela data de fim, encerra sem consultar a Superbid. Depois fecha a execução (<Code>finish_screening_run</Code>). Sem avançar por 5 minutos, a execução é tida como parada.</>,
                      <>O <Code>db_edge_worker</Code> não lê as tabelas <Code>screening_*</Code>: usa só as RPCs do motor.</>,
                      <>Situação dos lotes nas visitas e simulações: as páginas da listagem e a conferência pelo id gravam também o <Code>offer_available</Code> e o valor dos mesmos lotes em <Code>visit_offers</Code> e <Code>simulation_offers</Code> (<Code>save_offer_statuses</Code>, por <Code>_shared/offer-status.ts</Code>). Só muda lote com <Code>offer_available</Code> true ou vazio; falha só vai ao log e não muda a busca. Detalhes na aba Simulações do cliente.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Filtros e motivos de exclusão"
                description="Por que um lote fica pré-selecionado ou fora dos filtros."
                items={[
                  {
                    q: "Onde ficam os filtros?",
                    a: <>Em cada busca (<Code>screening_searches</Code>), alterados na tela Buscas e filtros (só admin). Agentes de vendas liberados ficam em <Code>screening_managers</Code> e vendedores rejeitados em <Code>screening_blocked_sellers</Code>. Cada busca guarda o e-mail de quem criou (<Code>created_by</Code>) e de quem salvou por último (<Code>updated_by</Code>).</>,
                  },
                  {
                    q: "Quais são os motivos de exclusão?",
                    a: <>Lote que não passa em algum filtro fica <Code>excluded</Code>, com os motivos em <Code>exclusion_reasons</Code>:</>,
                    bullets: [
                      <>Agente de vendas não liberado; vendedor rejeitado.</>,
                      <>Idade acima do limite; km acima do máximo; valor abaixo do mínimo.</>,
                      <>Subcategoria fora da lista; termo no título ou na descrição.</>,
                      <>Avarias acima do limite; motor ruim no laudo.</>,
                      <>Canal do evento não permitido (<Code>channel_not_allowed</Code>, tag "Canal: GOV"): a API traz todos os canais e a busca define os aceitos (1 Corporativo, 3 Judicial, 4 PME, 5 GOV; vazio = todos) e se evento sem canal passa (ex.: Auto Arremate). O canal fica em <Code>offer_data.channel</Code>. Na lista, o filtro <b>Origem</b> tem 3 opções: AV (AV não liberado), Canal (canal não aceito) e Vendedor (vendedor bloqueado), com quantos lotes cada regra retirou; o clique no aviso "Canal: …" do card filtra pelo canal.</>,
                    ],
                  },
                  {
                    q: "O que acontece quando mudo um filtro?",
                    a: <>A busca é recalculada (<Code>recalculate_screening_search</Code>): cada lote volta a ser pré-selecionado ou excluído com as regras novas. O resumo de cada busca já feita não muda.</>,
                  },
                ]}
              />

              <HelpCard
                title="E-mail diário"
                description="Resumo enviado depois da busca agendada, configurado por pessoa."
                items={[
                  {
                    q: "Quem recebe?",
                    a: <>Só quem está ativo em Screening → Alertas (<Code>/backoffice/screening-alerts</Code>, tabela <Code>screening_recipients</Code>), editado só por admin do backoffice:</>,
                    bullets: [
                      <>Serve para usuário do Screening e para quem não acessa o módulo (gestores, listas de e-mail).</>,
                      <>Cadastrar alguém em Screening → Usuários dá só o acesso. Para receber o e-mail, cadastre também em Alertas.</>,
                      <>Para parar: "Inativar", em Alertas. Não há exclusão, e a configuração fica guardada.</>,
                      <>Inativar o usuário, no Screening ou no backoffice, inativa também o alerta com o mesmo e-mail. Ativar o usuário não ativa o alerta.</>,
                    ],
                  },
                  {
                    q: "O que se configura para cada pessoa?",
                    a: <>Em Screening → Alertas, no cadastro ou em "Editar" (<Code>AlertSettingsEditor</Code>):</>,
                    bullets: [
                      <><b>Dias de envio</b> (<Code>send_days</Code>, 1 = seg … 7 = dom, horário de Brasília). Padrão: seg a sex.</>,
                      <><b>Buscas</b> (<Code>search_ids</Code>, vazio = todas). Sem FK (é array): o save valida; busca apagada ou inativa é ignorada.</>,
                      <><b>8 alertas</b> (<Code>email_alerts</Code>, jsonb validado por <Code>screening_valid_email_alerts</Code>): Pré-selecionados novos, Pré-selecionados que já existiam, Novos fora dos filtros, Habilitados novos, Habilitados com erro e Total de habilitados, cada um "Não enviar", "Só a quantidade" ou "Com fotos" (5, 10, 20, 30 ou todos, até 500); e os avisos Busca com falha e Busca sem alterações.</>,
                    ],
                  },
                  {
                    q: "Quais são as regras de envio?",
                    a: <>Só a busca agendada (20h) envia; a manual não.</>,
                    bullets: [
                      <><b>Novos desde o último envio</b> da pessoa (<Code>last_digest_sent_at</Code>); no primeiro, desde o início da execução.</>,
                      <><b>Busca com falha</b>: sai todo dia, mesmo fora dos dias marcados, e não conta como envio.</>,
                      <><b>Sem nada novo e sem pré-selecionado aberto</b>: com o aviso Busca sem alterações ligado, sai esse aviso; sem ele, nada. Não conta como envio.</>,
                      <>O assunto e a primeira frase trazem quantos pré-selecionados são novos, ex. <i>5 novos pré-selecionados</i>; quando não há nenhum, <i>sem novos pré-selecionados</i>.</>,
                      <>Grupo com fotos que não cabe: a contagem vai no título, ex. <i>Pré-selecionados novos (10 de 47)</i>; quando cabe, <i>Habilitados novos (3)</i>.</>,
                      <>Card igual ao da tela (modalidade, encerramento, lote, título, busca, ano, visitas, cidade, vendedor, evento, valor, FIPE, agente, motivos e "Falta"), com <b>Ver na Superbid</b>. <b>Abrir no Screening</b> só aparece se o secret <Code>FRONTEND_URL</Code> (https) existir no projeto.</>,
                    ],
                  },
                  {
                    q: "Como é montado e enviado?",
                    a: <><Code>_shared/screening-email.ts</Code> (chamado pela <Code>screening-daily</Code>/<Code>screening-run</Code> no fim da busca agendada):</>,
                    bullets: [
                      <><Code>get_screening_daily_digest(run_id)</Code>: quem recebe, com <Code>send_today</Code> (calculado no banco, no fuso de Brasília) e <Code>since</Code>.</>,
                      <><Code>get_screening_digest_sections(run_id, since, search_ids)</Code>: as seções de uma janela (até 30 cards por lista; card de <Code>screening_digest_card</Code>).</>,
                      <>Grava na <Code>notification_outbox</Code> (<Code>SCREENING</Code>) e só depois <Code>mark_screening_digest_sent(alvos, generated_at)</Code>. Se gravar falhar, o envio não é marcado e o próximo pega a janela inteira.</>,
                      <>As três funções são só do <Code>db_edge_worker</Code>; a tela usa <Code>get_screening_recipients</Code> e <Code>save_screening_recipient</Code>. O envio é do <Code>notification-gateway</Code>. Falha no e-mail não falha a busca.</>,
                    ],
                  },
                ]}
              />
            </HelpTab>
          </div>
        </Tabs>

        {/* RODAPÉ */}
        <p className="border-t border-neutral-200 dark:border-neutral-800 pt-4 text-xs text-neutral-500 dark:text-neutral-400">
          Página revisada em {REVIEWED_AT}.
        </p>
      </div>
    </div>
  );
}
