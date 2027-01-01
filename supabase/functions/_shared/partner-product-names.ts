/**
 * @fileoverview Nomes dos parceiros e dos produtos, para as Edge Functions
 * @path supabase/functions/_shared/partner-product-names.ts
 *
 * As tabelas `partners` e `product_types` não têm acesso direto, nem pela chave secreta do Supabase. Os nomes vêm da função do
 * banco `get_partner_product_names`, pela conexão direta (`_shared/db.ts`), que só o `db_edge_worker` executa.
 *
 * Quem usa: `manage-backoffice-users` (pedidos de acesso) e os e-mails de alerta (`alert-details.ts`, `partner-results.ts` e
 * `financial-institutions.ts`).
 *
 * [NUNCA LANÇA]: com o banco fora, as listas voltam vazias e o erro vai para o log. O alerta sai com o número do parceiro.
 *
 * [BANCO] SQL completo da função no baseline (`supabase/migrations`):
 *   get_partner_product_names() -> jsonb { partners: [{ id, name }], products: [{ id, name }] }, em ordem de nome, com os inativos.
 *   security definer, search_path fixo; execute só para db_edge_worker.
 *
 * Histórico:
 * - 31/12/2026: criação, no lugar das leituras com a chave secreta (v227).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { sql } from "./db.ts";
import { logError } from "./logger.ts";

/** Parceiro ou produto: o id sempre como texto. */
export type NamedOption = { id: string; name: string };

/** Linha como o banco devolve. */
type NameRow = { id: number | string; name: string };

/** Id como texto: é assim que as permissões dos usuários (`allowed_partners` e `allowed_products`) guardam. */
const toOptions = (rows: NameRow[] | null | undefined): NamedOption[] => (rows ?? []).map((r) => ({ id: String(r.id), name: r.name }));

/** Todos os parceiros e produtos, inclusive os inativos, em ordem de nome. */
export async function getPartnerProductNames(): Promise<{ partners: NamedOption[]; products: NamedOption[] }> {
  try {
    const [row] = (await sql`select public.get_partner_product_names() as result`) as unknown as
      { result: { partners: NameRow[]; products: NameRow[] } | null }[];
    return { partners: toOptions(row?.result?.partners), products: toOptions(row?.result?.products) };
  } catch (error) {
    logError("partner-product-names: parceiros e produtos", error);
    return { partners: [], products: [] };
  }
}

/** Nome do parceiro para o e-mail; sem ele, o número. */
export async function getPartnerName(partnerId: number): Promise<string> {
  const { partners } = await getPartnerProductNames();
  return partners.find((p) => p.id === String(partnerId))?.name ?? String(partnerId);
}
