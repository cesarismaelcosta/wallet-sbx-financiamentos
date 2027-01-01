/**
 * @fileoverview Testes do grupo que recebe o alerta de uma resposta de parceiro (tela Resultados)
 * @path src/test/alerta-grupo-da-resposta.test.tsx
 *
 * Cobre `alertPartnerResult` (`_shared/partner-results.ts`), o envio por grupo (`_shared/alert.ts`), o painel "3. Alerta" de
 * `src/routes/backoffice.results.lazy.tsx` e, no baseline e no seed, a coluna `alert_group` e a saída de `result_types`.
 * Banco, RPCs e e-mail simulados, sem rede; nenhum dado real.
 *
 * Histórico:
 * - 31/12/2026: nome do parceiro pela função do banco `get_partner_product_names` (v227).
 * - 31/12/2026: destinatários e fila pela conexão direta (v224).
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 29/12/2026: criado com o campo "Quem recebe" (v180).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALERT_GROUPS, PARTNER_RESULT_ALERT_GROUPS } from "../../supabase/functions/_shared/alert-catalog";
import { Route } from "@/routes/backoffice.results.lazy";

type Sent = { recipient: string; raw_payload: { alert_key: string; alert_group: string }; rendered_content: string };
type Person = { email: string; alert_categories: string[] };

const state = vi.hoisted(() => ({
  rpc: vi.fn(), success: vi.fn(), error: vi.fn(),
  sent: [] as unknown[], people: [] as unknown[],
}));
vi.mock("@tanstack/react-router", () => ({ createLazyFileRoute: () => (options: object) => ({ options }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: state.rpc } }));
vi.mock("@/integrations/auth/AuthContext", () => ({ useAuth: () => ({ backofficeUser: { role: "admin" } }) }));
vi.mock("sonner", () => ({ toast: { success: state.success, error: state.error } }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({
  // Conexão direta: destinatários ativos e fila de e-mails
  sql: async (text: TemplateStringsArray, ...values: unknown[]) => {
    const query = text.join("?");
    if (query.includes("get_partner_product_names")) return [{ result: { partners: [{ id: 2, name: "Parceiro X" }], products: [] } }];
    if (query.includes("get_active_alert_recipients")) return [{ result: state.people }];
    if (query.includes("INSERT INTO notification_outbox")) state.sent.push({ recipient: values[6], rendered_content: values[8], raw_payload: values[10] });
    return [];
  },
}));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/supabase-keys.ts", () => ({ getSupabaseSecretKey: () => "chave-de-teste" }));
// Cliente do Supabase: nenhuma tabela é lida por ele
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({
  createClient: () => ({
    from: () => { throw new Error("nenhuma tabela é lida pela chave secreta"); },
  }),
}));

const people: Person[] = [
  { email: "integracao@example.com", alert_categories: ["INTEGRATION"] },
  { email: "operacao@example.com", alert_categories: ["OPERATION"] },
  { email: "seguranca@example.com", alert_categories: ["SECURITY"] },
];

beforeEach(() => {
  vi.stubGlobal("Deno", { env: { get: () => "https://example.invalid" } });
  vi.clearAllMocks();
  state.sent = [];
  state.people = people;
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("envio do alerta da resposta", () => {
  /** Dispara o alerta de uma resposta e devolve o que entrou na fila de e-mails. */
  async function send(alert_group: string | null, alert_enabled = true): Promise<Sent[]> {
    const file = "../../supabase/functions/_shared/partner-results.ts";
    const { alertPartnerResult } = (await import(/* @vite-ignore */ file)) as {
      alertPartnerResult: (partnerId: number, text: string, row: object) => Promise<void>;
    };
    await alertPartnerResult(2, "Resposta de teste", { alert_enabled, alert_group, alert_action: "Conferir." });
    return state.sent as Sent[];
  }

  it.each([
    ["INTEGRATION", "integracao@example.com", "Integração"],
    ["OPERATION", "operacao@example.com", "Operação"],
    ["SECURITY", "seguranca@example.com", "Segurança"],
  ])("grupo %s: só quem é do grupo recebe, e o e-mail diz o grupo", async (group, email, label) => {
    const [mail] = await send(group);
    expect(mail.recipient).toBe(email);
    expect(mail.raw_payload).toMatchObject({ alert_key: "partner_result_alert", alert_group: group });
    expect(mail.rendered_content).toContain(label);
  });

  it("sem grupo, ou com um que não se escolhe nesta tela, vai para Operação", async () => {
    await send(null);
    await send("ACCESS");
    expect((state.sent as Sent[]).map((m) => m.recipient)).toEqual(["operacao@example.com", "operacao@example.com"]);
  });

  it("grupo sem ninguém ativo: vai para todos, com o aviso no e-mail", async () => {
    state.people = people.slice(1);
    const [mail] = await send("INTEGRATION");
    expect(mail.recipient).toBe("operacao@example.com;seguranca@example.com");
    expect(mail.rendered_content).toContain("não tem destinatário ativo");
  });

  it("alerta desligado não envia nada", async () => {
    expect(await send("INTEGRATION", false)).toHaveLength(0);
  });
});

describe("tela Resultados: quem recebe o alerta", () => {
  let root: Root;
  let box: HTMLElement;
  const row = {
    id: "02080001", partner_id: 2, status_id: 8, description: "Resposta de teste", is_confirmed: true, alert_enabled: false,
    alert_group: null as string | null, alert_action: null, created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z",
    updated_by: null, simulations_count: 0,
  };

  /** Abre a tela com uma resposta cadastrada e clica em Editar. */
  async function edit(values: Partial<typeof row> = {}) {
    state.rpc.mockImplementation(async (name: string) => ({
      data: name === "get_backoffice_result_partner_types"
        ? { results: [{ ...row, ...values }], statuses: [{ id: 8, name: "Falha", stage_name: null }], partners: [{ id: 2, name: "Parceiro X" }] }
        : 0,
      error: null,
    }));
    const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;
    await act(async () => { root.render(<Page />); });
    await press("Editar");
  }
  /** Clica no botão com este texto (o painel abre fora da caixa da tela). */
  async function press(text: string) {
    const button = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
    if (!button) throw new Error(`Sem o botão ${text}`);
    await act(async () => { button.click(); });
  }
  /** Liga ou desliga "Avisa a equipe". */
  const toggleAlert = () => act(async () => { document.querySelector<HTMLElement>("#result-alert")!.click(); });
  /** Chamadas de gravação feitas ao banco. */
  const saves = () => state.rpc.mock.calls.filter(([name]) => name === "update_backoffice_result_partner_type");

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    box = document.body.appendChild(document.createElement("div"));
    root = createRoot(box);
  });
  afterEach(async () => {
    await act(async () => { root.unmount(); });
    box.remove();
  });

  it("ao ligar o alerta, mostra a explicação dos três grupos antes de salvar; Acesso fica de fora", async () => {
    await edit();
    expect(document.body.textContent).not.toContain("Quem recebe");
    await toggleAlert();
    for (const group of PARTNER_RESULT_ALERT_GROUPS) {
      expect(document.body.textContent).toContain(`${ALERT_GROUPS[group].label}: ${ALERT_GROUPS[group].description}`);
    }
    expect(document.body.textContent).not.toContain(ALERT_GROUPS.ACCESS.description);
  });

  it("alerta ligado sem grupo: avisa e não grava", async () => {
    await edit();
    await toggleAlert();
    await press("Salvar");
    expect(state.error).toHaveBeenCalledWith("Escolha quem recebe o alerta.");
    expect(saves()).toHaveLength(0);
  });

  it("grava o grupo da resposta", async () => {
    await edit({ alert_enabled: true, alert_group: "SECURITY" });
    expect(document.querySelector('[aria-label="Quem recebe"]')?.textContent).toContain("Segurança");
    await press("Salvar");
    expect(saves()[0][1]).toMatchObject({ p_id: "02080001", p_alert_enabled: true, p_alert_group: "SECURITY" });
  });

  it("alerta desligado grava sem grupo", async () => {
    await edit();
    await press("Salvar");
    expect(saves()[0][1]).toMatchObject({ p_alert_enabled: false, p_alert_group: null });
  });
});

describe("banco: coluna alert_group e fim de result_types", () => {
  /** Arquivo da pasta supabase, com quebra de linha única. */
  const file = (path: string) => readFileSync(resolve(__dirname, "../../supabase", path), "utf8").replace(/\r\n/g, "\n");
  const baseline = file("migrations/20261217210000_baseline.sql");
  const seed = file("seed.sql");

  it("baseline: colunas na ordem combinada e os mesmos grupos da tela", () => {
    const start = baseline.indexOf('CREATE TABLE IF NOT EXISTS "public"."result_partner_types"');
    const table = baseline.slice(start, baseline.indexOf(");\n", start));
    expect([...table.matchAll(/^ {4}"(\w+)"/gm)].map((m) => m[1])).toEqual([
      "id", "partner_id", "status_id", "description", "is_confirmed", "alert_enabled", "alert_group", "alert_action",
      "created_at", "updated_at", "created_by", "updated_by",
    ]);
    const check = table.split("\n").find((l) => l.includes("result_partner_types_alert_group_check")) ?? "";
    expect([...check.matchAll(/'(\w+)'/g)].map((m) => m[1])).toEqual([...PARTNER_RESULT_ALERT_GROUPS]);
  });

  it("baseline e seed não criam nem preenchem result_types", () => {
    expect(baseline).not.toContain('"public"."result_types"');
    expect(seed).not.toContain("public.result_types");
    expect(seed).not.toContain('"result_id"');
  });

  it("seed: resposta com alerta tem grupo; a SBX Pay tem uma resposta só", () => {
    const start = seed.indexOf("null::public.result_partner_types, '") + "null::public.result_partner_types, '".length;
    const rows = JSON.parse(seed.slice(start, seed.indexOf("');\n", start)).replace(/''/g, "'")) as {
      partner_id: number; description: string; alert_enabled: boolean; alert_group: string | null;
    }[];
    const withAlert = rows.filter((r) => r.alert_enabled);
    expect(withAlert).toHaveLength(2);
    expect(withAlert.every((r) => r.alert_group === "OPERATION")).toBe(true);
    expect(rows.filter((r) => r.partner_id === 1).map((r) => r.description)).toEqual(["Condição comercial gerada."]);
  });
});
