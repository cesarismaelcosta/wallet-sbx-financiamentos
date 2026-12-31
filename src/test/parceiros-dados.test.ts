// @vitest-environment node
/**
 * @fileoverview Testes do que entra dos parceiros: texto da resposta, status, nome do banco, código FIPE e payload
 * @path src/test/parceiros-dados.test.ts
 *
 * Cobre `_shared/partner-results.ts` (`partnerResultText`, `statusFromTable`), `_shared/financial-institutions.ts`
 * (`normalizeInstitution`), `_shared/fipe.ts` (`normalizeFipeCode`) e `_shared/hydrate-data.ts` (`pickThin`).
 * Banco e cliente do Supabase simulados; nenhum dado real.
 *
 * Histórico:
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 29/12/2026: linha de teste com o grupo do alerta (`alert_group`) (v180).
 * - 25/12/2026: criado (estratégia de testes, camada de dados dos parceiros).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: vi.fn() }));

const SHARED = "../../supabase/functions/_shared";
const STATUS = { APROVADA: 1, RECUSADA: 2, EM_ANALISE: 3, COM_CONDICOES: 9, PRE_APROVADO: 12, NEGADO: 13 };

describe("partnerResultText: resposta do parceiro sem dado pessoal", () => {
  /** Carrega o tratamento do texto da resposta do parceiro. */
  const load = async () => ((await import(/* @vite-ignore */ `${SHARED}/partner-results.ts`)) as { partnerResultText: (v: unknown) => string }).partnerResultText;

  it("esconde CPF, CNPJ e e-mail, com ou sem pontuação", async () => {
    const t = await load();
    expect(t("CPF 123.456.789-01 recusado")).toBe("CPF ***.***.***-** recusado");
    expect(t("CPF 12345678901 recusado")).toBe("CPF ***.***.***-** recusado");
    expect(t("CNPJ 12.345.678/0001-99 sem cadastro")).toBe("CNPJ **.***.***/****-** sem cadastro");
    expect(t("Avisar fulano@empresa.com.br")).toBe("Avisar ***@***");
  });

  it("corta em 500 caracteres e tira espaços das pontas; vazio vira texto vazio", async () => {
    const t = await load();
    expect(t(`  ${"a".repeat(600)}  `)).toHaveLength(500);
    expect(t(null)).toBe("");
    expect(t(undefined)).toBe("");
  });
});

describe("statusFromTable: o status da tabela Resultados só vale se confirmado", () => {
  type Row = { id: string; status_id: number | null; is_confirmed: boolean; alert_enabled: boolean; alert_group: string | null; alert_action: string | null };
  /** Carrega a escolha do status (código x tabela Resultados). */
  const load = async () => ((await import(/* @vite-ignore */ `${SHARED}/partner-results.ts`)) as { statusFromTable: (code: number, row: Row) => number }).statusFromTable;
  /** Linha da tabela Resultados com o status e a confirmação dados. */
  const row = (status_id: number | null, is_confirmed: boolean): Row => ({ id: "x", status_id, is_confirmed, alert_enabled: false, alert_group: null, alert_action: null });

  it("linha não confirmada ou sem status: vale o status do código", async () => {
    const s = await load();
    expect(s(STATUS.EM_ANALISE, row(STATUS.RECUSADA, false))).toBe(STATUS.EM_ANALISE);
    expect(s(STATUS.EM_ANALISE, row(null, true))).toBe(STATUS.EM_ANALISE);
  });

  it("linha confirmada troca o status do código", async () => {
    const s = await load();
    expect(s(STATUS.EM_ANALISE, row(STATUS.RECUSADA, true))).toBe(STATUS.RECUSADA);
  });

  it("aprovação nunca é trocada pela tabela, nem a tabela cria aprovação", async () => {
    const s = await load();
    expect(s(STATUS.PRE_APROVADO, row(STATUS.NEGADO, true))).toBe(STATUS.PRE_APROVADO);
    expect(s(STATUS.COM_CONDICOES, row(STATUS.RECUSADA, true))).toBe(STATUS.COM_CONDICOES);
    expect(s(STATUS.NEGADO, row(STATUS.PRE_APROVADO, true))).toBe(STATUS.NEGADO);
  });
});

describe("normalizeInstitution e normalizeFipeCode", () => {
  it("nome do banco sem acento, minúsculo e sem espaço nas pontas (para achar no de-para)", async () => {
    const { normalizeInstitution } = (await import(/* @vite-ignore */ `${SHARED}/financial-institutions.ts`)) as { normalizeInstitution: (v: unknown) => string };
    expect(normalizeInstitution("  Itaú Unibanco ")).toBe("itau unibanco");
    expect(normalizeInstitution("BANCO BRADESCO")).toBe(normalizeInstitution("banco bradesco"));
    expect(normalizeInstitution(null)).toBe("");
  });

  it("código FIPE vira 000000-0; tamanho errado vira vazio", async () => {
    const { normalizeFipeCode } = (await import(/* @vite-ignore */ `${SHARED}/fipe.ts`)) as { normalizeFipeCode: (c: string | null) => string | null };
    expect(normalizeFipeCode("0010046")).toBe("001004-6");
    expect(normalizeFipeCode("001004-6")).toBe("001004-6");
    expect(normalizeFipeCode("123")).toBeNull();
    expect(normalizeFipeCode(null)).toBeNull();
  });
});

describe("pickThin: do navegador só passam as chaves permitidas", () => {
  it("descarta regras, preço, cliente e qualquer chave que não está na lista", async () => {
    const { pickThin } = (await import(/* @vite-ignore */ `${SHARED}/hydrate-data.ts`)) as { pickThin: (raw: unknown) => Record<string, unknown> };
    const thin = pickThin({
      visit_id: "v1", offer_id: 10, simulation_details: { prazo: 48 },
      rules: { max_installments: 999 }, page_configs: {}, consent_configs: {}, entity: { entity_id: "outro" },
      offer_value: 1, __proto__: { admin: true },
    });
    expect(Object.keys(thin).sort()).toEqual(["offer_id", "simulation_details", "visit_id"]);
    expect(thin).not.toHaveProperty("rules");
    expect(thin).not.toHaveProperty("entity");
    expect((thin as { admin?: boolean }).admin).toBeUndefined();
  });

  it("payload vazio vira objeto vazio", async () => {
    const { pickThin } = (await import(/* @vite-ignore */ `${SHARED}/hydrate-data.ts`)) as { pickThin: (raw: unknown) => Record<string, unknown> };
    expect(pickThin(null)).toEqual({});
    expect(pickThin(undefined)).toEqual({});
  });
});
