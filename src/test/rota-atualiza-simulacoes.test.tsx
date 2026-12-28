/**
 * @fileoverview Testes da pergunta ao salvar uma rota: mudar também as simulações já feitas
 * @path src/test/rota-atualiza-simulacoes.test.tsx
 *
 * Cobre `src/lib/route-simulations.ts` (o que mudou, o que perguntar, quantidades e textos),
 * `src/features/routes/UpdateSimulationsPanel.tsx` e a gravação em `src/routes/backoffice.routes.lazy.tsx`. Confere no
 * baseline quem executa as três funções do banco. As RPCs são simuladas, sem rede: quais simulações mudam é conta do banco
 * (`route_simulations_to_update`) e não é testada aqui.
 *
 * Histórico:
 * - 28/12/2026: a consulta de seguro também muda o WhatsApp, sem perder o resto do que está gravado nela.
 * - 28/12/2026: criado com o painel "Atualizar as simulações já feitas?".
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  changedInRoute, optionsToAsk, routeValidity, routeWhatsapp, savedMessage, simulationsCount, storedLabel, validityLabel,
  validityNote, type RouteImpact,
} from "@/lib/route-simulations";
import { Route } from "@/routes/backoffice.routes.lazy";

const state = vi.hoisted(() => ({ rpc: vi.fn(), success: vi.fn(), alert: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({ createLazyFileRoute: () => (options: object) => ({ options }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: state.rpc } }));
vi.mock("sonner", () => ({ toast: { success: state.success, error: vi.fn() } }));
vi.mock("@/features/financial-hub/components/shared/renderes/PanelProduct", () => ({ PanelProduct: () => null }));

const OLD_CONTACT = "https://example.invalid/antigo";
const NEW_CONTACT = "https://example.invalid/novo";
const BOTH = { whatsapp: true, validity: true };
const NONE = { whatsapp: false, validity: false };

/** Quantidades do banco: 9 simulações mudam o WhatsApp, 5 a validade (2 expiram), 10 ao todo. */
const impact = (values: Partial<RouteImpact> = {}): RouteImpact => ({
  whatsapp: 9, validity: 5, total: 10, expires_now: 2, whatsapp_from: [OLD_CONTACT], validity_from: [30], ...values,
});

describe("pergunta ao salvar a rota: regras", () => {
  it("lê o contato e a validade como o banco: link antes do número, zero ou inválido não expira", () => {
    expect(routeWhatsapp({ integration_details: { urlWhatsApp: "", whatsapp_number: "123" } })).toBe("123");
    expect(routeWhatsapp({})).toBe("");
    expect(routeValidity({ rules: { simulation_validity_days: 30 } })).toBe(30);
    for (const rules of [null, {}, { simulation_validity_days: 0 }, { simulation_validity_days: -1 }, { simulation_validity_days: 1.5 }]) {
      expect(routeValidity({ rules })).toBe(0);
    }
  });

  it("só o que mudou conta como mudança", () => {
    const before = { integration_details: { urlWhatsApp: OLD_CONTACT }, rules: { simulation_validity_days: 30 } };
    expect(changedInRoute(before, before)).toEqual(NONE);
    expect(changedInRoute(before, { ...before, integration_details: { urlWhatsApp: NEW_CONTACT } })).toEqual({ whatsapp: true, validity: false });
    expect(changedInRoute(before, { ...before, rules: {} })).toEqual({ whatsapp: false, validity: true });
  });

  it("não pergunta do que não atinge simulação: cartão sem validade, rota sem WhatsApp gravado nas simulações", () => {
    expect(optionsToAsk(BOTH, impact({ validity: 0 }))).toEqual({ whatsapp: true, validity: false });
    expect(optionsToAsk(BOTH, impact({ whatsapp: 0 }))).toEqual({ whatsapp: false, validity: true });
    expect(optionsToAsk({ whatsapp: true, validity: false }, impact())).toEqual({ whatsapp: true, validity: false });
  });

  it("com as duas marcadas, a simulação que muda nas duas conta uma vez", () => {
    expect(simulationsCount(BOTH, impact())).toBe(10);
    expect(simulationsCount({ whatsapp: true, validity: false }, impact())).toBe(9);
    expect(simulationsCount({ whatsapp: false, validity: true }, impact())).toBe(5);
    expect(simulationsCount(NONE, impact())).toBe(0);
  });

  it("textos: valor gravado, validade maior e menor, aviso com a quantidade do banco", () => {
    expect([0, 1, 30].map(validityLabel)).toEqual(["não expira", "1 dia", "30 dias"]);
    expect(storedLabel([30], validityLabel)).toBe("30 dias");
    expect(storedLabel([30, 0], validityLabel)).toBe("valores diferentes");
    expect(validityNote([30], 45)).toContain("por mais tempo");
    expect(validityNote([30], 0)).toContain("por mais tempo");
    for (const from of [[30], [0], [10, 30]]) expect(validityNote(from, 20)).toContain("passam a valer 20 dias");
    expect(savedMessage(NONE, 0)).toBe("Rota salva. A mudança vale para as simulações novas.");
    expect(savedMessage(BOTH, 1)).toBe("Rota salva e 1 simulação atualizada.");
    expect(savedMessage(BOTH, 10)).toBe("Rota salva e 10 simulações atualizadas.");
    expect(savedMessage(BOTH, 0)).toBe("Rota salva. Nenhuma simulação precisou mudar.");
  });
});

describe("pergunta ao salvar a rota: tela", () => {
  let box: HTMLDivElement;
  let root: Root;
  /** Resposta da contagem em cada teste. */
  let counted: { data: unknown; error: { message: string } | null };

  /** Rota de exemplo, com contato e 30 dias de validade. */
  const ROUTE = {
    id: 2, lookup_id: "2", config_type: "CATEGORY", entity_type: "PF+PJ", page_url: "/financiamentos/veiculos", integration_method: "API",
    partner_id: 2, is_active: true, integration_details: { urlWhatsApp: OLD_CONTACT }, rules: { simulation_validity_days: 30 },
  };

  /** Botão pelo texto. */
  const button = (text: string) => Array.from(document.querySelectorAll("button")).find((item) => item.textContent?.trim() === text);
  /** Clica no botão com aquele texto. */
  const click = async (text: string) => {
    const target = button(text);
    if (!target) throw new Error(`botão não encontrado: ${text}`);
    await act(async () => { target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })); target.click(); });
  };
  /** Digita num campo, trocando o valor atual. */
  const type = async (current: string, value: string) => {
    const input = Array.from(document.querySelectorAll("input")).find((item) => item.value === current);
    if (!input) throw new Error(`campo não encontrado: ${current}`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  /** Marca a opção com aquele título. */
  const mark = async (title: string) => {
    const option = Array.from(document.querySelectorAll('[role="dialog"] label')).find((item) => item.textContent?.startsWith(title));
    await act(async () => { option?.querySelector("input")?.click(); });
  };
  /** Chamadas de uma RPC. */
  const calls = (name: string) => state.rpc.mock.calls.filter(([fn]) => fn === name);
  const panel = () => document.querySelector('[role="dialog"]');

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.stubGlobal("alert", state.alert);
    counted = { data: impact(), error: null };
    state.rpc.mockImplementation(async (name: string) => {
      if (name === "get_backoffice_orchestrator_data") {
        return { data: { configs: [ROUTE], products: [], categories: [{ id: 2, name: "Carros" }], partners: [{ id: 2, name: "Parceiro" }] }, error: null };
      }
      return name === "get_backoffice_route_simulations_impact" ? counted : { data: { updated_simulations: 8 }, error: null };
    });
    box = document.body.appendChild(document.createElement("div"));
    root = createRoot(box);
    const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;
    await act(async () => root.render(<Page />));
    await click("Edit");
    await click("Regras & Integração");
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    box.remove();
    vi.unstubAllGlobals();
  });

  it("sem mudança no WhatsApp nem na validade, salva direto, sem contar nem perguntar", async () => {
    await click("Salvar Rota");
    expect(panel()).toBeNull();
    expect(calls("get_backoffice_route_simulations_impact")).toHaveLength(0);
    expect(calls("save_backoffice_orchestrator_config")).toHaveLength(1);
    expect(calls("save_backoffice_orchestrator_config")[0][1].p_payload).not.toHaveProperty("update_simulations");
  });

  it("mudou só o WhatsApp: só a opção dele, desmarcada; Voltar não salva", async () => {
    await type(OLD_CONTACT, NEW_CONTACT);
    await click("Salvar Rota");
    expect(panel()?.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
    expect(panel()?.querySelector("input")?.checked).toBe(false);
    expect(panel()?.textContent).toContain("9 simulações desta rota");
    expect(panel()?.textContent).toContain(NEW_CONTACT);
    expect(panel()?.textContent).not.toContain("Validade");
    await click("Voltar");
    expect(panel()).toBeNull();
    expect(calls("save_backoffice_orchestrator_config")).toHaveLength(0);
  });

  it("mudou só a validade: só a opção dela, com quantas expiram agora", async () => {
    await type("30", "15");
    await click("Salvar Rota");
    expect(panel()?.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
    expect(panel()?.textContent).toContain("2 simulações expiram agora para o cliente; 3 continuam valendo.");
  });

  it("todas expiram: não diz que 0 continuam valendo", async () => {
    counted = { data: impact({ validity: 1, expires_now: 1 }), error: null };
    await type("30", "15");
    await click("Salvar Rota");
    expect(panel()?.textContent).toContain("1 simulação expira agora para o cliente.");
    expect(panel()?.textContent).toContain("Gravado nela30 dias");
  });

  it("sem marcar nada, salva só a rota e avisa que vale para as novas", async () => {
    await type(OLD_CONTACT, NEW_CONTACT);
    await click("Salvar Rota");
    await click("Salvar só a rota");
    expect(calls("save_backoffice_orchestrator_config")[0][1].p_payload.update_simulations).toEqual(NONE);
    expect(state.success).toHaveBeenCalledWith("Rota salva. A mudança vale para as simulações novas.");
  });

  it("marcando, a rota e a escolha vão na mesma gravação, e o aviso usa a quantidade do banco", async () => {
    await type(OLD_CONTACT, NEW_CONTACT);
    await type("30", "15");
    await click("Salvar Rota");
    await mark("Validade");
    expect(button("Salvar rota e atualizar 5 simulações")).toBeDefined();
    await mark("WhatsApp");
    await click("Salvar rota e atualizar 10 simulações");
    const saves = calls("save_backoffice_orchestrator_config");
    expect(saves).toHaveLength(1);
    expect(saves[0][1].p_payload).toMatchObject({ id: 2, integration_details: { urlWhatsApp: NEW_CONTACT }, rules: { simulation_validity_days: 15 }, update_simulations: BOTH });
    expect(state.success).toHaveBeenCalledWith("Rota salva e 8 simulações atualizadas.");
    expect(panel()).toBeNull();
  });

  it("nenhuma simulação atingida: salva direto", async () => {
    counted = { data: impact({ whatsapp: 0, validity: 0, total: 0, expires_now: 0 }), error: null };
    await type(OLD_CONTACT, NEW_CONTACT);
    await click("Salvar Rota");
    expect(panel()).toBeNull();
    expect(calls("save_backoffice_orchestrator_config")).toHaveLength(1);
  });

  it("erro ao contar: não salva e não mostra a mensagem do banco", async () => {
    counted = { data: null, error: { message: "detalhe interno" } };
    await type(OLD_CONTACT, NEW_CONTACT);
    await click("Salvar Rota");
    expect(calls("save_backoffice_orchestrator_config")).toHaveLength(0);
    expect(state.alert).toHaveBeenCalledWith("Erro ao salvar: não foi possível contar as simulações desta rota. Tente novamente.");
  });
});

describe("pergunta ao salvar a rota: funções do banco", () => {
  const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20261217210000_baseline.sql"), "utf8").replace(/\r/g, "");
  /** Código de uma função no baseline. */
  const source = (name: string) => {
    const start = sql.indexOf(`CREATE OR REPLACE FUNCTION "public"."${name}"`);
    return sql.slice(start, sql.indexOf("\nALTER FUNCTION", start));
  };

  it("contar e salvar exigem admin; a função interna não é executada por ninguém de fora", () => {
    for (const name of ["save_backoffice_orchestrator_config", "get_backoffice_route_simulations_impact"]) {
      expect(source(name)).toContain("if v_actor.role is null or v_actor.role != 'admin' then raise exception 'forbidden'; end if;");
      expect(sql).toContain(`GRANT ALL ON FUNCTION "public"."${name}"("p_payload" "jsonb") TO "authenticated";`);
    }
    expect(sql).toContain('REVOKE ALL ON FUNCTION "public"."route_simulations_to_update"("p_payload" "jsonb") FROM PUBLIC, "anon", "authenticated", "service_role";');
    expect(sql).not.toContain('GRANT ALL ON FUNCTION "public"."route_simulations_to_update"');
  });

  it("contar e salvar usam a mesma função para saber quais mudam", () => {
    for (const name of ["save_backoffice_orchestrator_config", "get_backoffice_route_simulations_impact"]) {
      expect(source(name)).toContain("public.route_simulations_to_update(p_payload)");
    }
  });

  it("consulta de seguro entra na conta e muda WhatsApp e validade, cada um só quando marcado", () => {
    expect(source("route_simulations_to_update")).toContain("vu.product_id in (9, 10) and vu.action in ('CONSULT', 'REDIRECT', 'CONTACT')");
    const save = source("save_backoffice_orchestrator_config");
    const visits = save.slice(save.indexOf("visits_done as ("));
    expect(visits).toContain("case when c.whatsapp then jsonb_build_object('integration_details', coalesce(nullif(vu.raw_payload->'integration_details', 'null'::jsonb), '{}'::jsonb) ||");
    expect(visits).toContain("case when c.validity then jsonb_build_object('rules'");
  });
});
