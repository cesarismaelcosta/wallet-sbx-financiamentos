// @vitest-environment node
/**
 * @fileoverview Testes das regras que decidem a jornada: quem pode simular qual lote e qual rota vale
 * @path src/test/jornada-regras.test.ts
 *
 * Cobre `_shared/gateKeeper.ts` (`validateOfferAccess`, `validateSimulationIntegrity`) e
 * `_shared/orchestrator-configs.ts` (`resolveOrchestratorConfigs`, `isPrivateEventBlocked`). O banco é simulado
 * por um cliente falso que devolve as linhas do teste e guarda os filtros pedidos.
 *
 * Histórico:
 * - 25/12/2026: criado (estratégia de testes, camada de regras de negócio).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));

const SHARED = "../../supabase/functions/_shared";

type Result = { data: unknown; error: { message: string } | null };

/** Cliente do Supabase de mentira: cada tabela devolve o resultado dado e guarda os filtros chamados. */
function fakeSupabase(results: Record<string, Result>) {
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  /** Consulta de uma tabela: guarda cada filtro chamado e devolve o resultado dado para ela. */
  const from = (table: string) => {
    const result = results[table] ?? { data: null, error: { message: "tabela sem resposta no teste" } };
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "eq", "in", "or", "order", "limit"]) {
      chain[method] = (...args: unknown[]) => {
        calls.push({ table, method, args });
        return chain;
      };
    }
    chain.single = async () => result;
    chain.maybeSingle = async () => result;
    chain.then = (resolve: (r: Result) => unknown) => resolve(result);
    return chain;
  };
  return { client: { from } as never, calls };
}

describe("validateOfferAccess: dono do lote", () => {
  /** Carrega a validação do dono do lote. */
  const load = async () =>
    (await import(/* @vite-ignore */ `${SHARED}/gateKeeper.ts`)) as {
      validateOfferAccess: (a: { trustedEntity: { entity_id: string }; trustedOffer: unknown; sessionUserId: string | null }) => void;
    };

  it("recusa quando a pessoa da sessão não é a do cadastro (FORBIDDEN_ACCESS)", async () => {
    const { validateOfferAccess } = await load();
    expect(() => validateOfferAccess({ trustedEntity: { entity_id: "1" }, trustedOffer: null, sessionUserId: "2" })).toThrow("FORBIDDEN_ACCESS");
  });

  it("sem lote (home, painel) não há o que validar", async () => {
    const { validateOfferAccess } = await load();
    expect(() => validateOfferAccess({ trustedEntity: { entity_id: "1" }, trustedOffer: null, sessionUserId: "1" })).not.toThrow();
  });

  it("lote vendido não abre simulação (OFFER_NOT_AVAILABLE)", async () => {
    const { validateOfferAccess } = await load();
    const offer = { offer_id: 9, offer_status_sold: true };
    expect(() => validateOfferAccess({ trustedEntity: { entity_id: "1" }, trustedOffer: offer, sessionUserId: "1" })).toThrow("OFFER_NOT_AVAILABLE");
  });

  it("lote arrematado por outra pessoa é recusado; pelo próprio cliente, liberado", async () => {
    const { validateOfferAccess } = await load();
    const offer = { offer_id: 9, offer_status_sold: false, winner_id: "7" };
    expect(() => validateOfferAccess({ trustedEntity: { entity_id: "1" }, trustedOffer: offer, sessionUserId: "1" })).toThrow("FORBIDDEN_OFFER_ACCESS");
    expect(() => validateOfferAccess({ trustedEntity: { entity_id: "7" }, trustedOffer: offer, sessionUserId: "7" })).not.toThrow();
  });
});

describe("validateSimulationIntegrity: a simulação é da visita e do cliente", () => {
  type Fn = (s: never, visitId: string, p: { simulation_id?: string | null; entity_id: string; offer_id?: string | null }, mode?: "verify" | "link") => Promise<void>;
  /** Carrega a validação de simulação x visita x cliente. */
  const load = async () => ((await import(/* @vite-ignore */ `${SHARED}/gateKeeper.ts`)) as { validateSimulationIntegrity: Fn }).validateSimulationIntegrity;
  const visit = { data: { visit_entities: [{ entity_id: 10 }], visit_offers: [{ offer_id: 500 }] }, error: null };

  it("simulação nova: aceita cliente e lote da própria visita", async () => {
    const fn = await load();
    const { client } = fakeSupabase({ visits: visit });
    await expect(fn(client, "v1", { entity_id: "10", offer_id: "500" })).resolves.toBeUndefined();
  });

  it("simulação nova: recusa cliente diferente do da visita", async () => {
    const fn = await load();
    const { client } = fakeSupabase({ visits: visit });
    await expect(fn(client, "v1", { entity_id: "11", offer_id: "500" })).rejects.toThrow("INVALID_RELATIONSHIP");
  });

  it("simulação nova: lote que não foi visitado é recusado em verify e aceito em link", async () => {
    const fn = await load();
    const { client } = fakeSupabase({ visits: visit });
    await expect(fn(client, "v1", { entity_id: "10", offer_id: "999" })).rejects.toThrow("INVALID_RELATIONSHIP");
    await expect(fn(client, "v1", { entity_id: "10", offer_id: "999" }, "link")).resolves.toBeUndefined();
  });

  it("visita que não existe (VISIT_NOT_FOUND)", async () => {
    const fn = await load();
    const { client } = fakeSupabase({ visits: { data: null, error: { message: "0 rows" } } });
    await expect(fn(client, "v1", { entity_id: "10" })).rejects.toThrow("VISIT_NOT_FOUND");
  });

  it("simulação existente: tem que ser da mesma visita, do mesmo cliente e com o mesmo lote", async () => {
    const fn = await load();
    const sim = { data: { id: "s1", visit_id: "v1", entity_id: 10, simulation_offers: [{ offer_id: 500 }] }, error: null };
    const ok = fakeSupabase({ simulations: sim });
    await expect(fn(ok.client, "v1", { simulation_id: "s1", entity_id: "10", offer_id: "500" })).resolves.toBeUndefined();
    expect(ok.calls).toContainEqual({ table: "simulations", method: "eq", args: ["visit_id", "v1"] });

    await expect(fn(ok.client, "v1", { simulation_id: "s1", entity_id: "11" })).rejects.toThrow("INVALID_RELATIONSHIP");
    await expect(fn(ok.client, "v1", { simulation_id: "s1", entity_id: "10", offer_id: "999" })).rejects.toThrow("Cross-Tampering");

    const deOutraVisita = fakeSupabase({ simulations: { data: null, error: { message: "0 rows" } } });
    await expect(fn(deOutraVisita.client, "v2", { simulation_id: "s1", entity_id: "10" })).rejects.toThrow("não tem permissão");
  });
});

describe("resolveOrchestratorConfigs: qual rota vale", () => {
  type Args = { supabase: never; eventId?: number | null; sellerId?: number | null; productId?: number | null; subcategoryId?: number | null; categoryId?: number | null; entityType?: string | null };
  type Resolved = { matched_by: string | null; orchestrator_config_id: number | null; page_url: string | null; rules: Record<string, unknown> };
  /** Carrega a escolha da rota (orchestrator-configs). */
  const load = async () =>
    (await import(/* @vite-ignore */ `${SHARED}/orchestrator-configs.ts`)) as {
      resolveOrchestratorConfigs: (a: Args) => Promise<Resolved>;
      isPrivateEventBlocked: (rules: Record<string, unknown> | null, isPrivate: unknown) => boolean;
    };
  /** Linha ativa de orchestrator_configs para o eixo e o id dados. */
  const row = (id: number, config_type: string, lookup_id: number) => ({
    id, config_type, lookup_id, page_url: `/rota-${id}`, partner_id: 1, is_integrated: true, integration_method: null,
    integration_details: null, rules: { x: id }, consent_configs: null, page_configs: null, page_faqs: null,
  });

  it("o mais específico ganha: evento > vendedor > produto > subcategoria > categoria", async () => {
    const { resolveOrchestratorConfigs } = await load();
    const rows = [row(1, "CATEGORY", 11), row(2, "PRODUCT", 8), row(3, "SELLER", 77)];
    const { client } = fakeSupabase({ orchestrator_configs: { data: rows, error: null } });
    const r = await resolveOrchestratorConfigs({ supabase: client, sellerId: 77, productId: 8, categoryId: 11 });
    expect(r.matched_by).toBe("SELLER");
    expect(r.orchestrator_config_id).toBe(3);
  });

  it("sem linha do vendedor, cai para o produto; sem produto, para a categoria", async () => {
    const { resolveOrchestratorConfigs } = await load();
    const a = fakeSupabase({ orchestrator_configs: { data: [row(1, "CATEGORY", 11), row(2, "PRODUCT", 8)], error: null } });
    expect((await resolveOrchestratorConfigs({ supabase: a.client, sellerId: 77, productId: 8, categoryId: 11 })).matched_by).toBe("PRODUCT");
    const b = fakeSupabase({ orchestrator_configs: { data: [row(1, "CATEGORY", 11)], error: null } });
    expect((await resolveOrchestratorConfigs({ supabase: b.client, productId: 8, categoryId: 11 })).page_url).toBe("/rota-1");
  });

  it("pergunta só pelos eixos com id válido, só rotas ativas e do perfil certo (PJ)", async () => {
    const { resolveOrchestratorConfigs } = await load();
    const f = fakeSupabase({ orchestrator_configs: { data: [], error: null } });
    await resolveOrchestratorConfigs({ supabase: f.client, eventId: 0, productId: 8, categoryId: null, entityType: "J" });
    expect(f.calls).toContainEqual({ table: "orchestrator_configs", method: "or", args: ["and(config_type.eq.PRODUCT,lookup_id.eq.8)"] });
    expect(f.calls).toContainEqual({ table: "orchestrator_configs", method: "eq", args: ["is_active", true] });
    expect(f.calls).toContainEqual({ table: "orchestrator_configs", method: "in", args: ["entity_type", ["PJ", "PF+PJ"]] });
  });

  it("nunca lança: sem eixo, sem linha ou com erro do banco devolve a configuração vazia", async () => {
    const { resolveOrchestratorConfigs } = await load();
    const vazio = fakeSupabase({});
    expect((await resolveOrchestratorConfigs({ supabase: vazio.client })).matched_by).toBeNull();
    expect(vazio.calls).toHaveLength(0);
    const erro = fakeSupabase({ orchestrator_configs: { data: null, error: { message: "timeout" } } });
    const r = await resolveOrchestratorConfigs({ supabase: erro.client, productId: 8 });
    expect(r).toMatchObject({ matched_by: null, orchestrator_config_id: null, rules: {} });
  });

  it("evento privado: bloqueado só quando a rota diz allow_private_events = false", async () => {
    const { isPrivateEventBlocked } = await load();
    expect(isPrivateEventBlocked({ allow_private_events: false }, true)).toBe(true);
    expect(isPrivateEventBlocked({}, true)).toBe(false);
    expect(isPrivateEventBlocked({ allow_private_events: false }, false)).toBe(false);
    expect(isPrivateEventBlocked(null, true)).toBe(false);
  });
});
