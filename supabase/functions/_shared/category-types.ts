/**
 * @fileoverview Categoria da oferta: confere se o código da Superbid está cadastrado
 * @path supabase/functions/_shared/category-types.ts
 *
 * A oferta traz o código da categoria na Superbid (`category_id`), que é o id de `category_types`. As tabelas
 * `visit_offers` e `simulation_offers` têm chave estrangeira para ela: gravar um código que não existe faria o
 * banco recusar a visita ou a simulação inteira.
 *
 * [CATEGORIA NOVA]: código sem cadastro → a visita e a simulação são gravadas sem categoria e sai um alerta
 * (`category_unmapped`), no máximo um por hora por categoria em cada instância. O código fica em
 * `offer_details.category_id` e aparece na aba Pendentes da tela /backoffice/categories; ao cadastrar, elas são
 * corrigidas.
 *
 * [NUNCA BLOQUEIA]: falha na leitura não apaga a categoria: segue com o código que veio, como antes.
 *
 * Quem usa: orchestrator (persist-data) e financial-gateway (persist-data).
 *
 * [BANCO] category_types é lida com service role, só leitura (o db_edge_worker não lê essa tabela). SQL completo
 * no topo de `src/routes/backoffice.categories.lazy.tsx`.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { logError } from "./logger.ts";
import { sendSystemAlert } from "./alert.ts";
import { getSupabaseSecretKey } from "./supabase-keys.ts";

const ALERT_INTERVAL_MS = 60 * 60 * 1000;
/** Categorias já conferidas nesta instância. O código não muda e a categoria não é apagada pela tela. */
const known = new Set<number>();
const lastAlert = new Map<number, number>();

/**
 * Categoria a gravar na oferta.
 * @param offer oferta hidratada (`category_id` e `category`, o nome que veio da Superbid).
 * @returns o código, quando está cadastrado; nulo quando não veio ou não está cadastrado.
 */
export async function resolveCategoryId(
  offer: { category_id?: unknown; category?: unknown; offer_id?: unknown } | null | undefined,
  context: { visitId?: string | null; simulationId?: string | null } = {},
): Promise<number | null> {
  const id = Number(offer?.category_id);
  if (!Number.isInteger(id) || id < 1) return null;
  if (known.has(id)) return id;

  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey());
    const { data, error } = await supabase.from("category_types").select("id").eq("id", id).maybeSingle();
    if (error) throw error;
    if (data) {
      known.add(id);
      return id;
    }

    const now = Date.now();
    if (now - (lastAlert.get(id) ?? 0) >= ALERT_INTERVAL_MS) {
      lastAlert.set(id, now);
      const name = String(offer?.category ?? "").trim().slice(0, 100);
      await sendSystemAlert(supabase, {
        alert: "category_unmapped",
        context: "category-types: CATEGORIA_NAO_CADASTRADA",
        subject: "Alerta: categoria nova a cadastrar ⚠️",
        message: `A oferta ${String(offer?.offer_id ?? "").slice(0, 20)} veio com uma categoria da Superbid que ainda não está cadastrada: código ${id}${name ? ` (${name})` : ""}. A visita e a simulação são gravadas sem categoria.

O que fazer: no backoffice, abra Configuração › Categorias, aba Pendentes, clique em "Cadastrar" na linha e escolha o produto. As visitas e simulações que já chegaram são corrigidas na hora.`,
        visitId: context.visitId ?? null,
        simulationId: context.simulationId ?? null,
      });
    }
    return null;
  } catch (err: unknown) {
    logError("category-types: leitura da categoria", err, { categoryId: id });
    return id;
  }
}
