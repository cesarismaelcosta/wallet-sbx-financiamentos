// @vitest-environment node
/**
 * @fileoverview Testes das regras que decidem a jornada: quem pode simular qual lote e qual rota vale
 * @path src/test/jornada-regras.test.ts
 *
 * Cobre `_shared/gateKeeper.ts` (`validateOfferAccess`, `validateSimulationIntegrity`) e
 * `_shared/orchestrator-configs.ts` (`resolveOrchestratorConfigs`). O banco é simulado
 * por uma conexão direta falsa, que devolve as linhas do teste e guarda o que foi pedido.
 *
 * Histórico:
 * - 01/01/2027: lote vendido também abre a simulação; evento privado só filtra a lista de ofertas.
 * - 31/12/2026: a rota vem da função do banco `get_journey_routes`, pela conexão direta (v226).
 * - 31/12/2026: a visita e a simulação são lidas pela conexão direta; banco fora e visita sem dono recusam (v223).
 * - 25/12/2026: criado (estratégia de testes, camada de regras de negócio).
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Visitas e simulações do banco de mentira, erro a devolver e as consultas feitas pela conexão direta. */
const db = vi.hoisted(() => ({
  visits: [] as { id: string; entity_id: string | null; offers: string[] }[],
  simulations: [] as { id: string; visit_id: string; entity_id: string; offers: string[] }[],
  /** Rotas devolvidas pela get_journey_routes, sem filtro: quem filtra é o banco. */
  routes: [] as unknown[] | null,
  error: null as null | Error,
  calls: [] as { text: string; values: unknown[] }[],
}));

vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
// Conexão direta: a oferta e o id da visita ou, na simulação, a oferta, o id da simulação e o da visita, nesta ordem
vi.mock("../../supabase/functions/_shared/db.ts", () => ({
  sql: async (parts: string[], ...values: unknown[]) => {
    db.calls.push({ text: parts.join("?"), values });
    if (db.error) throw db.error;
    if (parts.join("?").includes("public.get_journey_routes(")) return [{ result: db.routes }];
    if (parts.join("?").includes("FROM simulations")) {
      const [offer, simulationId, ofVisit] = values;
      return db.simulations.filter((s) => s.id === simulationId && s.visit_id === ofVisit).map((s) => ({ entity_id: s.entity_id, offer_linked: s.offers.includes(String(offer)) }));
    }
    const [offerId, visitId] = values;
    return db.visits.filter((v) => v.id === visitId).map((v) => ({ entity_id: v.entity_id, offer_linked: v.offers.includes(String(offerId)) }));
  },
}));

const SHARED = "../../supabase/functions/_shared";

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

  it("lote vendido também abre a simulação (o card mostra o selo Vendido)", async () => {
    const { validateOfferAccess } = await load();
    const offer = { offer_id: 9, offer_status_sold: true };
    expect(() => validateOfferAccess({ trustedEntity: { entity_id: "1" }, trustedOffer: offer, sessionUserId: "1" })).not.toThrow();
  });

  it("lote arrematado por outra pessoa é recusado; pelo próprio cliente, liberado", async () => {
    const { validateOfferAccess } = await load();
    const offer = { offer_id: 9, offer_status_sold: false, winner_id: "7" };
    expect(() => validateOfferAccess({ trustedEntity: { entity_id: "1" }, trustedOffer: offer, sessionUserId: "1" })).toThrow("FORBIDDEN_OFFER_ACCESS");
    expect(() => validateOfferAccess({ trustedEntity: { entity_id: "7" }, trustedOffer: offer, sessionUserId: "7" })).not.toThrow();
  });
});

describe("validateSimulationIntegrity: a simulação é da visita e do cliente", () => {
  type Fn = (visitId: string, p: { simulation_id?: string | null; entity_id: string; offer_id?: string | null }, mode?: "verify" | "link") => Promise<void>;
  /** Carrega a validação de simulação x visita x cliente. */
  const load = async () => ((await import(/* @vite-ignore */ `${SHARED}/gateKeeper.ts`)) as { validateSimulationIntegrity: Fn }).validateSimulationIntegrity;

  beforeEach(() => {
    db.visits = [{ id: "v1", entity_id: "10", offers: ["500", "501"] }, { id: "v2", entity_id: "11", offers: ["700"] }, { id: "anonima", entity_id: null, offers: [] }];
    db.simulations = [{ id: "s1", visit_id: "v1", entity_id: "10", offers: ["500"] }];
    db.error = null;
    db.calls = [];
  });

  it("simulação nova: aceita cliente e lote da própria visita", async () => {
    const fn = await load();
    for (const mode of ["verify", "link"] as const) {
      await expect(fn("v1", { entity_id: "10", offer_id: "500" }, mode)).resolves.toBeUndefined();
      await expect(fn("v1", { entity_id: "10", offer_id: "501" }, mode)).resolves.toBeUndefined();
      await expect(fn("v1", { entity_id: "10" }, mode)).resolves.toBeUndefined();
    }
  });

  it("código do cliente e do lote como número valem igual ao texto", async () => {
    const fn = await load();
    await expect(fn("v1", { entity_id: 10 as never, offer_id: 500 as never })).resolves.toBeUndefined();
    await expect(fn("v1", { entity_id: 11 as never, offer_id: 500 as never })).rejects.toThrow("INVALID_RELATIONSHIP");
  });

  it("simulação nova: recusa cliente diferente do da visita, nos dois modos", async () => {
    const fn = await load();
    for (const mode of ["verify", "link"] as const) {
      await expect(fn("v1", { entity_id: "11", offer_id: "500" }, mode)).rejects.toThrow("INVALID_RELATIONSHIP");
      await expect(fn("v2", { entity_id: "10", offer_id: "700" }, mode)).rejects.toThrow("INVALID_RELATIONSHIP");
    }
  });

  it("simulação nova: lote que não foi visitado é recusado em verify e aceito em link", async () => {
    const fn = await load();
    await expect(fn("v1", { entity_id: "10", offer_id: "999" })).rejects.toThrow("INVALID_RELATIONSHIP");
    await expect(fn("v1", { entity_id: "10", offer_id: "700" })).rejects.toThrow("INVALID_RELATIONSHIP");
    await expect(fn("v1", { entity_id: "10", offer_id: "999" }, "link")).resolves.toBeUndefined();
  });

  it("visita sem dono é recusada para qualquer cliente", async () => {
    const fn = await load();
    await expect(fn("anonima", { entity_id: "10" }, "link")).rejects.toThrow("INVALID_RELATIONSHIP");
  });

  it("visita que não existe (VISIT_NOT_FOUND)", async () => {
    const fn = await load();
    await expect(fn("nao-existe", { entity_id: "10" })).rejects.toThrow("VISIT_NOT_FOUND");
  });

  it("banco fora ou id inválido: recusa nos dois modos, nunca libera", async () => {
    const fn = await load();
    db.error = new Error("conexão recusada");
    for (const mode of ["verify", "link"] as const) {
      await expect(fn("v1", { entity_id: "10", offer_id: "500" }, mode)).rejects.toThrow("VISIT_NOT_FOUND");
    }
  });

  it("os valores vão como parâmetro, nunca no texto da consulta", async () => {
    const fn = await load();
    await fn("v1", { entity_id: "10", offer_id: "500" });
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].values).toEqual(["500", "v1"]);
    expect(db.calls[0].text).not.toMatch(/500|v1/);
  });

  it("sem simulação, cliente nem lote não há o que cruzar", async () => {
    const fn = await load();
    await expect(fn("v1", { entity_id: "" })).resolves.toBeUndefined();
    expect(db.calls).toEqual([]);
  });

  it("simulação existente: tem que ser da mesma visita, do mesmo cliente e com o mesmo lote", async () => {
    const fn = await load();
    await expect(fn("v1", { simulation_id: "s1", entity_id: "10", offer_id: "500" })).resolves.toBeUndefined();
    expect(db.calls[0].values).toEqual(["500", "s1", "v1"]);

    await expect(fn("v1", { simulation_id: "s1", entity_id: "11" })).rejects.toThrow("INVALID_RELATIONSHIP");
    await expect(fn("v1", { simulation_id: "s1", entity_id: "10", offer_id: "999" })).rejects.toThrow("Cross-Tampering");
    await expect(fn("v1", { simulation_id: "s1", entity_id: "10", offer_id: "999" }, "link")).resolves.toBeUndefined();
    await expect(fn("v2", { simulation_id: "s1", entity_id: "10" })).rejects.toThrow("não tem permissão");
    await expect(fn("v1", { simulation_id: "nao-existe", entity_id: "10" }, "link")).rejects.toThrow("não tem permissão");
  });

  it("simulação existente com o banco fora: recusa nos dois modos", async () => {
    const fn = await load();
    db.error = new Error("conexão recusada");
    for (const mode of ["verify", "link"] as const) {
      await expect(fn("v1", { simulation_id: "s1", entity_id: "10", offer_id: "500" }, mode)).rejects.toThrow("não tem permissão");
    }
  });
});

describe("resolveOrchestratorConfigs: qual rota vale", () => {
  type Args = { eventId?: number | null; sellerId?: number | null; productId?: number | null; subcategoryId?: number | null; categoryId?: number | null; entityType?: string | null };
  type Resolved = { matched_by: string | null; orchestrator_config_id: number | null; page_url: string | null; rules: Record<string, unknown> };
  /** Carrega a escolha da rota (orchestrator-configs). */
  const load = async () =>
    (await import(/* @vite-ignore */ `${SHARED}/orchestrator-configs.ts`)) as {
      resolveOrchestratorConfigs: (a: Args) => Promise<Resolved>;
    };
  /** Linha ativa de orchestrator_configs para o eixo e o id dados. */
  const row = (id: number, config_type: string, lookup_id: number) => ({
    id, config_type, lookup_id, page_url: `/rota-${id}`, partner_id: 1, is_integrated: true, integration_method: null,
    integration_details: null, rules: { x: id }, consent_configs: null, page_configs: null, page_faqs: null,
  });

  beforeEach(() => Object.assign(db, { routes: [], error: null, calls: [] }));

  it("o mais específico ganha: evento > vendedor > produto > subcategoria > categoria", async () => {
    const { resolveOrchestratorConfigs } = await load();
    const ids = { eventId: 5, sellerId: 77, productId: 8, subcategoryId: 40, categoryId: 11 };
    const rows = [row(1, "CATEGORY", 11), row(2, "SUBCATEGORY", 40), row(3, "PRODUCT", 8), row(4, "SELLER", 77), row(5, "EVENT", 5)];
    // Tira a mais específica de cada vez: vale sempre a próxima
    for (const expected of ["EVENT", "SELLER", "PRODUCT", "SUBCATEGORY", "CATEGORY"]) {
      db.routes = [...rows];
      const r = await resolveOrchestratorConfigs(ids);
      expect(r.matched_by).toBe(expected);
      expect(r).toMatchObject({ orchestrator_config_id: rows.length, page_url: `/rota-${rows.length}`, rules: { x: rows.length } });
      rows.pop();
    }
  });

  it("sem linha do vendedor, cai para o produto; sem produto, para a categoria", async () => {
    const { resolveOrchestratorConfigs } = await load();
    db.routes = [row(1, "CATEGORY", 11), row(2, "PRODUCT", 8)];
    expect((await resolveOrchestratorConfigs({ sellerId: 77, productId: 8, categoryId: 11 })).matched_by).toBe("PRODUCT");
    db.routes = [row(1, "CATEGORY", 11)];
    expect((await resolveOrchestratorConfigs({ productId: 8, categoryId: 11 })).page_url).toBe("/rota-1");
  });

  it("pergunta só pelos eixos com id válido, numa ida só ao banco, e do perfil certo (PF ou PJ)", async () => {
    const { resolveOrchestratorConfigs } = await load();
    await resolveOrchestratorConfigs({ eventId: 0, productId: 8, categoryId: null, entityType: "J" });
    await resolveOrchestratorConfigs({ eventId: 5, sellerId: 77, productId: 8, subcategoryId: 40, categoryId: 11, entityType: "F" });
    await resolveOrchestratorConfigs({ productId: 8 });
    // Evento, vendedor, produto, subcategoria, categoria e perfil, nesta ordem
    expect(db.calls.map((c) => c.values)).toEqual([
      [null, null, 8, null, null, "PJ"],
      [5, 77, 8, 40, 11, "PF"],
      [null, null, 8, null, null, "PF"],
    ]);
  });

  it("nunca lança: sem eixo, sem linha ou com erro do banco devolve a configuração vazia", async () => {
    const { resolveOrchestratorConfigs } = await load();
    expect((await resolveOrchestratorConfigs({})).matched_by).toBeNull();
    expect(db.calls).toHaveLength(0);
    for (const reply of [{ routes: [] }, { routes: null }, { error: new Error("timeout") }]) {
      Object.assign(db, reply);
      const r = await resolveOrchestratorConfigs({ productId: 8 });
      expect(r).toMatchObject({ matched_by: null, orchestrator_config_id: null, rules: {} });
    }
  });

  it("evento privado: a opção da rota só filtra a lista de ofertas; a simulação não barra", async () => {
    const read = (f: string) => readFileSync(`supabase/functions/${f}`, "utf8");
    for (const f of ["orchestrator/index.ts", "financial-gateway/index.ts", "financial-gateway/simulation-handler.ts", "_shared/orchestrator-configs.ts"]) {
      expect(read(f)).not.toContain("isPrivateEventBlocked(");
    }
    expect(read("_shared/offer-query.ts")).toContain("allow_private_events === false");
    expect(read("_shared/offer-query.ts")).toContain('params.append("searchType", "opened")');
  });
});
