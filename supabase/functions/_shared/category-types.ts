/**
 * @fileoverview Categoria da oferta: confere se o código da Superbid está cadastrado
 * @path supabase/functions/_shared/category-types.ts
 *
 * A oferta traz o código da categoria na Superbid (`category_id`), que é o id de `category_types`. As tabelas
 * `visit_offers` e `simulation_offers` têm chave estrangeira para ela: gravar um código que não existe faria o
 * banco recusar a visita ou a simulação inteira.
 *
 * [CATEGORIA NOVA]: código sem cadastro → a visita e a simulação são gravadas sem categoria e sai um alerta
 * (`category_unmapped`), no máximo um por hora por categoria (`claim_rate_limit_alert` pelo `sql`, vale para
 * todas as instâncias). O código fica em
 * `offer_details.category_id` e aparece na aba Pendentes da tela /backoffice/categories; ao cadastrar, elas são
 * corrigidas.
 *
 * [FALHA NA LEITURA]: não apaga a categoria: segue com o código que veio. Aqui é diferente de bancos e resultados
 * de propósito (decisão de 25/12/2026): quase todo código já está cadastrado, e uma oferta gravada sem categoria por
 * falha não aparece em Pendentes (que só mostra código sem cadastro) nem é corrigida por nenhuma tela.
 *
 * Quem usa: orchestrator (persist-data) e financial-gateway (persist-data).
 *
 * [BANCO] category_types é lida com `sql` (db_edge_worker, só leitura), como os outros
 * de-paras. O alerta usa o cliente de serviço do módulo, criado uma vez. SQL completo no topo de
 * `src/routes/backoffice.categories.lazy.tsx`.
 *
 * -------------------------------------------------------------------------
 * [BANCO] claim_rate_limit_alert (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.claim_rate_limit_alert(p_bucket_key text)
 *  RETURNS boolean
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * begin
 *   insert into public.edge_rate_limits (bucket_key, window_start, request_count)
 *   values ('alert:' || p_bucket_key, now(), 1)
 *   on conflict (bucket_key) do update set window_start = now(), request_count = 1
 *     where public.edge_rate_limits.window_start <= now() - interval '1 hour';
 *   return found;
 * end;
 * $function$;
 * revoke execute on function public.claim_rate_limit_alert(text) from public, anon, authenticated;
 * grant execute on function public.claim_rate_limit_alert(text) to service_role, db_edge_worker;
 * comment on function public.claim_rate_limit_alert(text) is 'Jornada: reserva o envio de um alerta repetível (no máximo um por hora por chave), em edge_rate_limits. Devolve true se pode enviar.';
 *
 * Histórico:
 * - 31/12/2026: SQL completo, neste cabeçalho, das funções do banco que o arquivo chama (v228). Nada muda no funcionamento.
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: o alerta leva o número e a descrição da oferta (v190).
 * - 24/12/2026: criação (categoria sem cadastro grava sem categoria, com alerta).
 * - 25/12/2026: leitura com `sql`; limite do alerta com `claim_rate_limit_alert`, chamada pelo `sql`
 *   (`db_edge_worker`); cliente de serviço (só para enviar o alerta, que lê os destinatários) criado uma vez.
 * - 25/12/2026: o comentário [BANCO] deixa de citar a migration apagada (v95).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 * @version 1.1.0 (mesmo padrão dos outros de-paras)
 */

import { createClient } from "./deps/supabase.ts";
import { sql } from "./db.ts";
import { logError } from "./logger.ts";
import { sendSystemAlert } from "./alert.ts";
import { getSupabaseSecretKey } from "./supabase-keys.ts";

const ALERT_INTERVAL_MS = 60 * 60 * 1000;
/** Categorias já conferidas nesta instância. O código não muda e a categoria não é apagada pela tela. */
const known = new Set<number>();
/** Primeiro filtro, só nesta instância (evita ir ao banco a cada oferta); quem decide é `claim_rate_limit_alert`. */
const lastAlertAttempt = new Map<number, number>();

/** Cliente de serviço do alerta, criado uma vez (mesmo padrão de `_shared/rate-limit.ts`). */
const alertClient = (() => {
  try {
    return createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey(), { auth: { persistSession: false } });
  } catch {
    return null;
  }
})();

/**
 * Categoria a gravar na oferta.
 * @param offer oferta hidratada (`category_id` e `category`, o nome que veio da Superbid).
 * @returns o código, quando está cadastrado; nulo quando não veio ou não está cadastrado. Se a leitura falhar, o código que veio.
 */
export async function resolveCategoryId(
  offer: { category_id?: unknown; category?: unknown; offer_id?: unknown; offer_description?: unknown } | null | undefined,
  context: { visitId?: string | null; simulationId?: string | null } = {},
): Promise<number | null> {
  const id = Number(offer?.category_id);
  if (!Number.isInteger(id) || id < 1) return null;
  if (known.has(id)) return id;

  try {
    const [row] = await sql`select id from category_types where id = ${id}`;
    if (row) {
      known.add(id);
      return id;
    }
  } catch (err: unknown) {
    logError("category-types: leitura da categoria", err, { categoryId: id });
    return id;
  }

  await alertUnmappedCategory(id, offer, context);
  return null;
}

/** Alerta de categoria sem cadastro: no máximo um por hora por categoria, em todas as instâncias. Não lança. */
async function alertUnmappedCategory(
  id: number,
  offer: { category?: unknown; offer_id?: unknown; offer_description?: unknown } | null | undefined,
  context: { visitId?: string | null; simulationId?: string | null },
): Promise<void> {
  if (!alertClient) return;
  const now = Date.now();
  if (now - (lastAlertAttempt.get(id) ?? 0) < ALERT_INTERVAL_MS) return;
  if (lastAlertAttempt.size > 1000) lastAlertAttempt.clear();
  lastAlertAttempt.set(id, now);
  try {
    const [claim] = await sql`select public.claim_rate_limit_alert(${`category_unmapped:${id}`}) as ok`;
    if (claim?.ok !== true) return;
    const name = String(offer?.category ?? "").trim().slice(0, 100);
    await sendSystemAlert(alertClient, {
      alert: "category_unmapped",
      context: "category-types: CATEGORIA_NAO_CADASTRADA",
      subject: "Alerta: categoria nova a cadastrar ⚠️",
      message: `A oferta ${String(offer?.offer_id ?? "").slice(0, 20)} veio com uma categoria da Superbid que ainda não está cadastrada: código ${id}${name ? ` (${name})` : ""}. A visita e a simulação são gravadas sem categoria.

O que fazer: no backoffice, abra Configuração › Categorias, aba Pendentes, clique em "Cadastrar" na linha e escolha o produto. As visitas e simulações que já chegaram são corrigidas na hora.`,
      visitId: context.visitId ?? null,
      simulationId: context.simulationId ?? null,
      details: { offer: { id: offer?.offer_id, description: offer?.offer_description }, rows: [["Categoria", name ? `${id} - ${name}` : id]] },
    });
  } catch (err: unknown) {
    logError("category-types: alerta", err, { categoryId: id });
  }
}
