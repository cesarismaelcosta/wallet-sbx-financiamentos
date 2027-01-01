/**
 * @fileoverview De-para dos bancos: do que o parceiro manda para o nosso banco
 * @path supabase/functions/_shared/financial-institutions.ts
 *
 * Cada parceiro chama o banco do seu jeito (código interno ou só o nome). A tabela
 * `financial_institution_partners` diz a qual `financial_institutions.id` (COMPE, ou 9001+ quando o banco não
 * tem COMPE) esse texto corresponde. Nada fixo no código: banco novo = linha nova na tabela.
 *
 * [BANCO NOVO]: texto sem linha → cria a linha sem banco ("a associar"), manda um alerta
 * (`financial_institution_unmapped`) e a simulação é gravada com o banco vazio. O texto do parceiro vai em
 * `simulation_details.financial_institution_partner_code`; ao associar o banco na tela
 * /backoffice/financial-institutions, as simulações que chegaram com ele são corrigidas.
 * O e-mail traz uma instrução curta de como associar ou cadastrar o banco na tela.
 * O alerta sai uma vez por banco: só quem cria a linha avisa (índice único + ON CONFLICT DO NOTHING).
 *
 * [NUNCA BLOQUEIA]: falha aqui (banco fora, tabela ainda não criada) não derruba a simulação: volta sem banco.
 *
 * Quem usa: financial-gateway (fandi-service, flowcredi-service) e financial-gateway-webhook (flowcredi-service).
 *
 * [BANCO] SQL completo no topo de `src/routes/backoffice.financial-institutions.lazy.tsx`
 *   financial_institution_partners (id, partner_id, financial_institution_id, description, partner_name,
 *     is_active, created_at, updated_at, created_by, updated_by); único por partner_id + normalize_partner_description(description).
 *   Permissão do db_edge_worker: SELECT e INSERT (não altera nem apaga).
 *   O alerta usa o cliente de serviço do módulo, criado uma vez (mesmo padrão de `_shared/rate-limit.ts`).
 *
 * Histórico:
 * - 31/12/2026: nome do parceiro pela conexão direta (`_shared/partner-product-names.ts`), e não mais com a chave secreta (v227).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: o alerta leva o parceiro, a visita e a oferta, inclusive nas simulações da FlowCredi (v190).
 * - 24/12/2026: criação (de-para dos bancos, banco novo "a associar" com alerta).
 * - 25/12/2026: cliente de serviço do alerta criado uma vez no módulo, como em `partner-results.ts` e
 *   `category-types.ts`; quem chama não passa mais o cliente.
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
import { getPartnerName } from "./partner-product-names.ts";
import { getSupabaseSecretKey } from "./supabase-keys.ts";

/** Cliente de serviço do alerta, criado uma vez (mesmo padrão de `_shared/rate-limit.ts`). */
const alertClient = (() => {
  try {
    return createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey(), { auth: { persistSession: false } });
  } catch {
    return null;
  }
})();

/** O que o parceiro mandou: o código (ou o nome, quando só vem o nome) e o nome que acompanha o código. */
export type PartnerInstitution = { description: string; partnerName?: string | null };
/** Banco nosso. `id` nulo = ainda não associado. `logo_url` só de banco ativo. */
export type ResolvedInstitution = { id: number | null; logo_url: string | null };

type MappingRow = { description: string; institution_id: number | string | null; logo_url: string | null };

/** Mesma regra da função do banco `normalize_partner_description`: sem acento, sem maiúscula, sem espaço nas pontas. */
export const normalizeInstitution = (value: unknown): string =>
  String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/**
 * Resolve os bancos de uma resposta do parceiro. Devolve um mapa pela descrição normalizada
 * (`normalizeInstitution`). Descrição vazia é ignorada.
 */
export async function resolveInstitutions(
  partnerId: number,
  items: PartnerInstitution[],
  context: { visitId?: string | null; simulationId?: string | null } = {},
): Promise<Map<string, ResolvedInstitution>> {
  const resolved = new Map<string, ResolvedInstitution>();
  const wanted = new Map<string, PartnerInstitution>();
  for (const item of items) {
    const description = String(item.description ?? "").trim().slice(0, 200);
    const key = normalizeInstitution(description);
    if (key && !wanted.has(key)) wanted.set(key, { description, partnerName: item.partnerName?.trim().slice(0, 200) || null });
  }
  if (wanted.size === 0) return resolved;

  const created: PartnerInstitution[] = [];
  try {
    const rows = (await sql`
      select m.description,
             case when m.is_active then m.financial_institution_id end as institution_id,
             case when m.is_active and fi.is_active then fi.logo_url end as logo_url
        from financial_institution_partners m
        left join financial_institutions fi on fi.id = m.financial_institution_id
       where m.partner_id = ${partnerId}`) as unknown as MappingRow[];
    for (const row of rows) {
      const key = normalizeInstitution(row.description);
      if (wanted.has(key)) {
        resolved.set(key, { id: row.institution_id == null ? null : Number(row.institution_id), logo_url: row.logo_url ?? null });
      }
    }

    for (const [key, item] of wanted) {
      if (resolved.has(key)) continue;
      resolved.set(key, { id: null, logo_url: null });
      const inserted = await sql`
        insert into financial_institution_partners (partner_id, description, partner_name)
        values (${partnerId}, ${item.description}, ${item.partnerName ?? null})
        on conflict do nothing
        returning id`;
      if (inserted.length > 0) created.push(item);
    }
  } catch (err: unknown) {
    logError("financial-institutions: de-para do banco", err, { partnerId });
  }

  if (created.length > 0 && alertClient) {
    const list = created.map((c) => (c.partnerName ? `${c.description} (${c.partnerName})` : c.description)).join(", ");
    try {
      const partner = await getPartnerName(partnerId);
      await sendSystemAlert(alertClient, {
        alert: "financial_institution_unmapped",
        context: "financial-institutions: BANCO_A_ASSOCIAR",
        subject: "Alerta: banco novo a associar ⚠️",
        message: `O parceiro ${partner} mandou um banco que ainda não está associado a um banco nosso: ${list}. A simulação foi gravada sem o banco.

O que fazer: no backoffice, abra Configuração › Bancos, aba "Pendentes", e clique em Associar. Escolha o banco ou, se ele não existir, use "Cadastrar banco novo". As simulações que já chegaram são corrigidas na hora.`,
        visitId: context.visitId ?? null,
        simulationId: context.simulationId ?? null,
        details: { partnerId, rows: [["Banco", list]] },
      });
    } catch (err: unknown) {
      logError("financial-institutions: alerta", err, { partnerId });
    }
  }
  return resolved;
}
