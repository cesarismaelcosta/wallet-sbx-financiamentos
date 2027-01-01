/**
 * @fileoverview Testes da tela Parâmetros (Configuração) e da validade só mostrada no Cache de IPs
 * @path src/test/parametros-do-app.test.tsx
 *
 * Cobre `backoffice.settings.lazy.tsx` (lista do banco, Salvar por parâmetro, limites), `backoffice.ip-cache.lazy.tsx` (sem campo
 * de validade) e as funções do banco no baseline (chaves aceitas em `app_setting_rules`, só admin). Banco simulado.
 *
 * Histórico:
 * - 01/01/2027: nomes das UTMs (tipo lista): tabela na tela, salvar a lista, nomes iniciais no banco, utmLabel e a página SBX
 *   Pay gravando sbxpay_direct.
 * - 01/01/2027: rate limit: padrão de cada função igual ao do registry.ts, tela Rate limit só mostra, check_rate_limit e job
 *   ip_geo_cache_cleanup leem pelo padrão da app_setting_rules.
 * - 01/01/2027: criado.
 */
import { readFileSync } from "node:fs";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), component: null as unknown }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@tanstack/react-router", () => ({
  createLazyFileRoute: () => (options: { component: unknown }) => {
    mocks.component = options.component;
    return options;
  },
  Link: ({ children }: { children: unknown }) => children,
}));

const SETTING = {
  key: "ip_geo_cache.validity_hours",
  subject: "Cache de IPs",
  label: "Validade do cache (horas)",
  description: "Cache de IPs: horas em que a localização de um IP é reaproveitada.",
  type: "integer",
  min: 1,
  max: 72,
  value: 24,
  default: 24,
  updated_at: null,
  updated_by: null,
};

let root: Root;
let box: HTMLElement;

/** Digita no campo, como o React espera. */
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.rpc
    .mockReset()
    .mockImplementation(async (name: string) =>
      name === "get_backoffice_app_settings"
        ? { data: { rows: [SETTING] }, error: null }
        : { data: { key: SETTING.key, value: 48 }, error: null },
    );
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

const UTM_SETTING = {
  key: "utm.source_names",
  subject: "Origem do acesso",
  label: "Nome de cada UTM (utm_source) nos gráficos",
  description: null,
  type: "map",
  min: 0,
  max: 100,
  value: { produtos_direct: "Home na Wallet" },
  default: { produtos_direct: "Home na Wallet" },
  options: ["produtos_direct", "utm_nova"],
  updated_at: null,
  updated_by: null,
};

describe("Tela Parâmetros", () => {
  it("lista de nomes das UTMs: as vistas nas visitas entram, a sem nome fica marcada e o Salvar manda a lista", async () => {
    mocks.rpc.mockImplementation(async (name: string) =>
      name === "get_backoffice_app_settings"
        ? { data: { rows: [UTM_SETTING] }, error: null }
        : { data: { key: UTM_SETTING.key, value: {} }, error: null },
    );
    await import("@/routes/backoffice.settings.lazy");
    const Page = mocks.component as () => React.ReactElement;
    await act(async () => root.render(<Page />));
    expect(box.textContent).toContain("Origem do acesso");
    expect(box.textContent).toContain("utm_nova");
    expect(box.textContent).toContain("sem nome");
    const input = box.querySelector('input[aria-label="Nome de utm_nova"]') as HTMLInputElement;
    await act(async () => type(input, "UTM nova"));
    const save = [...box.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Salvar"),
    )!;
    await act(async () => save.click());
    expect(mocks.rpc).toHaveBeenCalledWith("save_backoffice_app_setting", {
      p_key: "utm.source_names",
      p_value: { produtos_direct: "Home na Wallet", utm_nova: "UTM nova" },
    });
  });

  it("nomes iniciais no banco, utmLabel e a página SBX Pay com a UTM própria", async () => {
    const baseline = readFileSync("supabase/migrations/20261217210000_baseline.sql", "utf8");
    const rules = baseline.slice(
      baseline.indexOf("create or replace function public.app_setting_rules()"),
    );
    expect(rules.slice(0, 6000)).toContain('"produtos_direct": "Home na Wallet"');
    expect(rules.slice(0, 6000)).toContain('"sbxpay_direct": "SBX Pay na Wallet"');
    const { utmLabel } = await import("@/lib/utm-names");
    expect(utmLabel({ produtos_direct: "Home na Wallet" }, "produtos_direct")).toBe(
      "Home na Wallet",
    );
    expect(utmLabel({}, "outra")).toBe("outra");
    expect(utmLabel({}, null)).toBe("Orgânico");
    const sbxpay = readFileSync("src/routes/sbxpay.lazy.tsx", "utf8");
    expect(sbxpay).not.toContain('utm_source: "direct"');
    expect(sbxpay).toContain('utm_source: "sbxpay_direct"');
  });

  it("mostra os parâmetros por assunto e salva só o que mudou, dentro dos limites", async () => {
    await import("@/routes/backoffice.settings.lazy");
    const Page = mocks.component as () => React.ReactElement;
    await act(async () => root.render(<Page />));
    expect(box.textContent).toContain("Cache de IPs");
    expect(box.textContent).toContain("De 1 a 72. Padrão: 24.");
    const save = [...box.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Salvar"),
    )!;
    expect(save.disabled).toBe(true);

    const input = box.querySelector("input") as HTMLInputElement;
    await act(async () => type(input, "99"));
    expect(save.disabled).toBe(true);
    expect(box.textContent).toContain("O valor vai de 1 a 72.");

    await act(async () => type(input, "48"));
    expect(save.disabled).toBe(false);
    await act(async () => save.click());
    expect(mocks.rpc).toHaveBeenCalledWith("save_backoffice_app_setting", {
      p_key: SETTING.key,
      p_value: 48,
    });
  });

  it("Cache de IPs só mostra a validade e aponta para Parâmetros", () => {
    const code = readFileSync("src/routes/backoffice.ip-cache.lazy.tsx", "utf8");
    expect(code).not.toContain("save_backoffice_ip_geo_cache_config(");
    expect(code).not.toContain("<Input");
    expect(code).toContain('to="/backoffice/settings"');
  });

  it("rate limit: o padrão de cada função na app_setting_rules é o do registry.ts, e todas estão lá", async () => {
    const { FUNCTION_CONFIGS } = await import("../../supabase/functions/_shared/registry.ts");
    const baseline = readFileSync("supabase/migrations/20261217210000_baseline.sql", "utf8");
    const rules = baseline.slice(
      baseline.indexOf("create or replace function public.app_setting_rules()"),
    );
    const body = rules.slice(0, rules.indexOf("$function$;"));
    const inRules = Object.fromEntries(
      [
        ...body.matchAll(
          /\('rate_limit\.([a-z0-9-]+)', 'Rate limit', '[^']+', 'integer', 1::numeric, 300::numeric, '(\d+)'::jsonb\)/g,
        ),
      ].map((m) => [m[1], Number(m[2])]),
    );
    const inCode = Object.fromEntries(
      Object.entries(FUNCTION_CONFIGS)
        .filter(([, config]) => config.rateLimit)
        .map(([name, config]) => [name, config.rateLimit!.maxRequests]),
    );
    expect(inRules).toEqual(inCode);
  });

  it("check_rate_limit usa o limite que vale, a tela Rate limit só mostra e o job usa o padrão das regras", () => {
    const baseline = readFileSync("supabase/migrations/20261217210000_baseline.sql", "utf8");
    const check = baseline.slice(
      baseline.indexOf('CREATE OR REPLACE FUNCTION "public"."check_rate_limit"('),
    );
    expect(check.slice(0, 2500)).toContain(
      "public.rate_limit_max(split_part(p_bucket_key, ':', 1), p_max_requests)",
    );
    const screen = readFileSync("src/routes/backoffice.rate-limit.lazy.tsx", "utf8");
    expect(screen).toContain('to="/backoffice/settings"');
    expect(screen).not.toContain("save_backoffice_app_setting");
    const crons = readFileSync("supabase/crons.sql", "utf8");
    expect(crons).toContain("from public.app_setting_rules() r");
  });

  it("no banco, só chaves conhecidas, com limites, e só admin", () => {
    const baseline = readFileSync("supabase/migrations/20261217210000_baseline.sql", "utf8");
    const rules = baseline.slice(
      baseline.indexOf("create or replace function public.app_setting_rules()"),
    );
    expect(rules).toContain(
      "('ip_geo_cache.validity_hours', 'Cache de IPs', 'Validade do cache (horas)', 'integer', 1::numeric, 72::numeric, '24'::jsonb)",
    );
    const save = baseline.slice(
      baseline.indexOf("create or replace function public.save_backoffice_app_setting"),
    );
    expect(save.slice(0, 2000)).toContain("v_actor.role != 'admin'");
    expect(save.slice(0, 2000)).toContain("'unknown_setting'");
    expect(baseline).toContain(
      "revoke execute on function public.app_setting_rules() from public, anon, authenticated, service_role;",
    );
    expect(baseline).not.toContain(
      "create or replace function public.save_backoffice_ip_geo_cache_config",
    );
  });
});
