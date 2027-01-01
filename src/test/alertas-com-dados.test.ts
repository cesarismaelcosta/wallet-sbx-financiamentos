// @vitest-environment node
/**
 * @fileoverview Testes do que vai no e-mail de alerta: quem, onde, qual oferta, e nada vazio
 * @path src/test/alertas-com-dados.test.ts
 *
 * Cobre `_shared/alert-details.ts` (busca, máscaras e linhas), `_shared/alert.ts` (e-mail), `_shared/alert-request.ts` (quem fez
 * a chamada), os degraus do aviso em `_shared/rate-limit.ts`, `_shared/dead-letter-alert.ts` e os limites de
 * `_shared/registry.ts`. Banco em memória, sem rede; pessoas, documentos e IPs inventados.
 *
 * Histórico:
 * - 31/12/2026: nomes de parceiro e produto pela função do banco `get_partner_product_names`; nenhuma tabela pela Data API; nomes fora do ar (v227).
 * - 31/12/2026: os bloqueios da hora vêm da função do banco `count_rate_limit_blocks`, e não da tabela; contagem fora do ar (v225).
 * - 31/12/2026: destinatários e fila pela conexão direta; com ela toda fora do ar o alerta não sai, e quem chamou segue (v224).
 * - 31/12/2026: a visita e a simulação são lidas pela conexão direta, nunca pela Data API; banco fora, visita sem dono e contas do IP (v223).
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 29/12/2026: criação (v190).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
type Mail = { subject: string; rendered_content: string; visit_id: string | null; simulation_id: string | null; raw_payload: Row };

const state = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  claims: new Set<string>(),
  session: null as null | { userId: string; login: string },
  directDown: false, // conexão direta com o banco fora do ar
  blocks: {} as Record<string, number>, // bloqueios da última hora por chave (count_rate_limit_blocks)
  countDown: false, // a contagem dos bloqueios falha
  journeyDown: false, // só a leitura da visita e da simulação falha
  namesDown: false, // só a leitura dos nomes de parceiro e produto falha
}));

/** Consulta em memória com o que o código usa do supabase-js: filtros, ordem, limite e linha única. */
function query(table: string) {
  let rows = [...(state.tables[table] ?? [])];
  const q = {
    select: () => q, order: () => q, abortSignal: () => q,
    eq: (name: string, value: unknown) => { rows = rows.filter((r) => r[name] === value); return q; },
    in: (name: string, values: unknown[]) => { rows = rows.filter((r) => values.includes(r[name])); return q; },
    gte: (name: string, value: string) => { rows = rows.filter((r) => String(r[name]) >= value); return q; },
    limit: (n: number) => { rows = rows.slice(0, n); return q; },
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    then: (done: (v: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: rows, error: null }).then(done),
  };
  return q;
}
/**
 * Conexão direta em memória: os destinatários ativos, a fila de e-mails e as seis leituras de visita e de simulação do
 * `alert-details.ts`, com os mesmos filtros, ordem e limite.
 */
async function direct(parts: string[], ...values: unknown[]): Promise<Row[]> {
  if (state.directDown) throw new Error("banco fora");
  const text = parts.join("?").replace(/\s+/g, " ");
  if (text.includes("get_active_alert_recipients")) return [{ result: (state.tables.notification_alert_recipients ?? []).filter((r) => r.is_active) }];
  if (text.includes("INSERT INTO notification_outbox")) {
    const [context_type, visit_id, visit_update_id, simulation_id, simulation_update_id, template_slug, recipient, subject, rendered_content, attachments, raw_payload] = values;
    (state.tables.notification_outbox ??= []).push({ context_type, visit_id, visit_update_id, simulation_id, simulation_update_id, template_slug, recipient, subject, rendered_content, attachments, raw_payload });
    return [];
  }
  if (text.includes("get_partner_product_names")) {
    if (state.namesDown) throw new Error("nomes fora");
    return [{ result: { partners: state.tables.partners, products: state.tables.product_types } }];
  }
  if (state.journeyDown) throw new Error("leitura da visita fora");
  /** Linhas da tabela, da mais nova para a mais antiga. */
  const newest = (table: string) => [...(state.tables[table] ?? [])].sort((x, y) => String(y.created_at ?? "").localeCompare(String(x.created_at ?? "")));
  /** Dono da visita. */
  const owner = (visitId: unknown) => (state.tables.visit_entities ?? []).find((e) => e.visit_id === visitId);
  if (text.includes("FROM simulations")) return (state.tables.simulations ?? []).filter((r) => r.id === values[0]);
  if (text.includes("FROM simulation_offers")) return (state.tables.simulation_offers ?? []).filter((r) => r.simulation_id === values[0]).slice(0, 1);
  if (text.includes("FROM visit_updates")) return newest("visit_updates").filter((r) => r.visit_id === values[0]).slice(0, 20);
  if (text.includes("FROM visit_offers")) return newest("visit_offers").filter((r) => r.visit_id === values[0]).slice(0, 1);
  if (text.includes("ip_address = ?")) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    return newest("visits").filter((v) => v.ip_address === values[0] && String(v.created_at) >= since).slice(0, 100).map((v) => owner(v.id)).filter((e): e is Row => e !== undefined);
  }
  if (text.includes("FROM visits v LEFT JOIN visit_entities")) {
    return newest("visits").filter((v) => v.id === values[0]).map((v) => ({ entity_id: null, email: null, login: null, ...owner(v.id), id: v.id }));
  }
  throw new Error(`consulta sem resposta no teste: ${text}`);
}
const client = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), auth: { getUser: vi.fn() } }));

vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: () => client }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: direct }));
vi.mock("../../supabase/functions/_shared/supabase-keys.ts", () => ({ getSupabaseSecretKey: () => "chave-de-teste" }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/jwt.ts", () => ({ verifySessionToken: async () => ({ valid: true, data: state.session }) }));
vi.mock("../../supabase/functions/_shared/auth.ts", () => ({
  validateRequest: async () => { if (!state.session) throw new Error("UNAUTHORIZED"); return { session_token: "sessao" }; },
}));
vi.mock("../../supabase/functions/_shared/infrastructure.ts", () => ({
  captureInfrastructure: async () => ({ ip_address: "192.0.2.1", city: "São Paulo", state: "SP", country: "BR", user_agent: "Mozilla/5.0 Chrome/140.0 Safari/537", operating_system: "Windows" }),
}));
vi.stubGlobal("Deno", { env: { get: () => "https://projeto.invalid" } });

const root = "../../supabase/functions/_shared/";
const details = await import(/* @vite-ignore */ String(`${root}alert-details.ts`));
const { sendSystemAlert } = await import(/* @vite-ignore */ String(`${root}alert.ts`));
const { alertDeadLetter } = await import(/* @vite-ignore */ String(`${root}dead-letter-alert.ts`));
const { FUNCTION_CONFIGS } = await import(/* @vite-ignore */ String(`${root}registry.ts`));

const VISIT = "11111111-1111-4111-8111-111111111111";
const OTHER_VISIT = "22222222-2222-4222-8222-222222222222";
const SIM = "33333333-3333-4333-8333-333333333333";
const IP = "192.0.2.1";
const CPF = "529.982.247-25"; // número de teste, com dígitos válidos

/** E-mails que entraram na fila. */
const mails = () => (state.tables.notification_outbox ?? []) as unknown as Mail[];
/** Texto do e-mail sem as marcas nem o caractere invisível do domínio. */
const textOf = (mail: Mail) => mail.rendered_content.replace(/<[^>]+>/g, " ").replaceAll("\u200B", "").replace(/\s+/g, " ");
/** Nada vazio nem dado pessoal inteiro no e-mail. */
function expectClean(mail: Mail) {
  const text = textOf(mail);
  expect(text).not.toMatch(/\bnull\b|undefined|N\/A|NaN/);
  expect(text).not.toMatch(/joao\.silva|maria\.souza|529\.?982|Nome da Pessoa/);
  expect(JSON.stringify(mail.raw_payload)).not.toMatch(/:null|joao\.silva|529\.?982/);
}

beforeEach(() => {
  vi.clearAllMocks();
  state.claims = new Set();
  state.session = null;
  state.directDown = false;
  state.journeyDown = false;
  state.namesDown = false;
  state.blocks = {};
  state.countDown = false;
  client.from.mockImplementation(query);
  client.rpc.mockImplementation((name: string, { p_bucket_key }: { p_bucket_key: string }) => ({
    abortSignal: async () => {
      if (name === "count_rate_limit_blocks") {
        if (state.countDown) return { data: null, error: { message: "contagem fora" } };
        return { data: state.blocks[p_bucket_key] ?? 0, error: null };
      }
      const free = !state.claims.has(p_bucket_key);
      state.claims.add(p_bucket_key);
      return { data: free, error: null };
    },
  }));
  const now = new Date().toISOString();
  state.tables = {
    notification_alert_recipients: [{ email: "equipe@example.com", is_active: true, alert_categories: ["SECURITY", "OPERATION", "INTEGRATION"] }],
    visits: [{ id: VISIT, ip_address: IP, created_at: now }, { id: OTHER_VISIT, ip_address: IP, created_at: now }],
    visit_entities: [
      { visit_id: VISIT, entity_id: "12345", email: "joao.silva@empresa.com", login: "joaosilva", name: "Nome da Pessoa" },
      { visit_id: OTHER_VISIT, entity_id: "67890", email: "maria.souza@exemplo.com", login: "mariasouza" },
    ],
    visit_updates: [{ id: "u", visit_id: VISIT, product_id: 7, partner_id: 3, created_at: now }],
    visit_offers: [{ visit_id: VISIT, offer_id: "987654", offer_description: "Caminhão de teste", event_id: "4321", event_description: "Leilão de teste", seller_id: "55", trade_name: "Vendedor Teste" }],
    simulations: [{ id: SIM, visit_id: VISIT, entity_id: "12345", email: "joao.silva@empresa.com", login: "joaosilva", product_id: 7, partner_id: 3, requested_value: 50000, down_payment_amount: null, financed_amount: 50000, installments: 48, installment_value: 1500 }],
    product_types: [{ id: 7, name: "Produto Teste" }],
    partners: [{ id: 3, name: "Parceiro Teste" }],
  };
});

// Vale para todos os testes do arquivo: o alerta não lê nenhuma tabela pela Data API
afterEach(() => {
  expect(client.from).not.toHaveBeenCalled();
});

describe("máscaras", () => {
  it.each([
    ["joao.silva@empresa.com", "jo***@empresa.com"],
    ["jo@empresa.com", "j***@empresa.com"],
    ["sem-arroba", ""],
    [null, ""],
  ])("e-mail %s", (email, shown) => {
    expect(details.maskEmail(email).replaceAll("\u200B", "")).toBe(shown);
  });

  it.each([
    ["joaosilva", "joa***"],
    ["ana", "a***"],
    [CPF, ""],
    ["52998224725", ""],
    ["12.345.678/0001-95", ""],
    ["", ""],
  ])("login %s: mascarado, e documento não vai", (login, shown) => {
    expect(details.maskLogin(login)).toBe(shown);
  });

  it("texto livre: esconde e-mail, CPF, CNPJ e telefone, e não mexe em códigos", () => {
    const text = details.maskText(`Cliente joao.silva@empresa.com, ${CPF}, 52998224725, 12.345.678/0001-95, (11) 91234-5678, oferta 987654, processo 12345678901`);
    expect(text).not.toMatch(/joao|529|12\.345|91234/);
    expect(text).toContain("oferta 987654");
    expect(text).toContain("processo 12345678901");
  });

  it("endereço: só os parâmetros conhecidos", () => {
    expect(details.cleanUrl("/produtos/ofertas?flow=Carros&handoff_token=segredo&visit_sig=x")).toBe("/produtos/ofertas?flow=Carros");
  });
});

describe("e-mail de alerta", () => {
  it("pela simulação, traz cliente, visita, produto, parceiro, oferta, evento e vendedor", async () => {
    await sendSystemAlert(client, { alert: "webhook_token_refused", context: "teste", message: "Falhou.", simulationId: SIM });
    const text = textOf(mails()[0]);
    for (const part of ["jo***@empresa.com, login joa***, usuário 12345", VISIT, SIM, "Produto Teste", "Parceiro Teste", "987654 - Caminhão de teste", "4321 - Leilão de teste", "55 - Vendedor Teste"]) {
      expect(text).toContain(part);
    }
    expect(mails()[0].visit_id).toBe(VISIT);
    expectClean(mails()[0]);
  });

  it("nomes de parceiro e produto fora do ar: o e-mail sai com o resto, sem as duas linhas", async () => {
    state.namesDown = true;
    await sendSystemAlert(client, { alert: "webhook_token_refused", context: "teste", message: "Falhou.", simulationId: SIM });
    const text = textOf(mails()[0]);
    expect(text).toContain("987654 - Caminhão de teste");
    expect(text).not.toMatch(/Produto Teste|Parceiro Teste/);
    expectClean(mails()[0]);
  });

  it("sem visita nem simulação: só o que existe, sem linha vazia e sem null", async () => {
    await sendSystemAlert(client, { alert: "webhook_signature_invalid", context: "teste", message: "Falhou.", rawPayload: { a: null, b: "", c: { d: undefined }, e: "vale" } });
    const text = textOf(mails()[0]);
    for (const label of ["Quem tentou", "Cliente", "Visita", "Simulação", "Oferta", "De onde"]) expect(text).not.toContain(label);
    expect(text).toContain("vale");
    expect(mails()[0].raw_payload).not.toHaveProperty("a");
    expectClean(mails()[0]);
  });

  it("dado pessoal em texto do parceiro e segredo não passam", async () => {
    await sendSystemAlert(client, { alert: "proposal_invalid_data", context: "teste", message: `CPF ${CPF} de joao.silva@empresa.com inválido`, rawPayload: { retorno: `doc ${CPF}`, token: "segredo" } });
    expectClean(mails()[0]);
    expect(mails()[0].rendered_content).not.toContain("segredo");
  });

  it("condições simuladas só no alerta que pede, e só com o que existe", async () => {
    await sendSystemAlert(client, { alert: "partner_result_alert", context: "teste", message: "Recusou.", simulationId: SIM, details: { showConditions: true } });
    const text = textOf(mails()[0]).replaceAll("\u00A0", " ");
    expect(text).toContain("48 parcelas de R$ 1.500,00");
    expect(text).not.toContain("entrada");
  });

  it("falha na busca dos dados da visita: o alerta sai mesmo assim", async () => {
    client.from.mockImplementation(() => { throw new Error("banco fora"); });
    state.journeyDown = true;
    await sendSystemAlert(client, { alert: "webhook_token_refused", context: "teste", message: "Falhou.", simulationId: SIM });
    expect(mails()).toHaveLength(1);
    expect(textOf(mails()[0])).toContain(SIM);
  });

  it("conexão com o banco toda fora: o alerta não sai, e quem chamou segue sem erro", async () => {
    state.directDown = true;
    await expect(sendSystemAlert(client, { alert: "webhook_token_refused", context: "teste", message: "Falhou.", simulationId: SIM })).resolves.toBeUndefined();
    expect(mails()).toHaveLength(0);
  });

  it("ninguém ativo: não entra nada na fila", async () => {
    state.tables.notification_alert_recipients = [{ email: "equipe@example.com", is_active: false, alert_categories: ["SECURITY"] }];
    await sendSystemAlert(client, { alert: "webhook_token_refused", context: "teste", message: "Falhou." });
    expect(mails()).toHaveLength(0);
  });
});

describe("dados da visita e da simulação pela conexão direta", () => {
  /** Manda um alerta com estes ids e devolve o texto do e-mail. */
  const send = async (ids: object, extra: object = {}) => {
    await sendSystemAlert(client, { alert: "webhook_token_refused", context: "teste", message: "Falhou.", ...ids, details: extra });
    return textOf(mails()[mails().length - 1]);
  };

  it("só com a visita: cliente, produto, parceiro e oferta", async () => {
    const text = await send({ visitId: VISIT });
    for (const part of ["Cliente jo***@empresa.com, login joa***, usuário 12345", "Produto Teste", "Parceiro Teste", "987654 - Caminhão de teste"]) expect(text).toContain(part);
    expect(text).not.toContain("67890");
    expectClean(mails()[0]);
  });

  it("com a oferta da simulação gravada, é ela que aparece, e não a última da visita", async () => {
    state.tables.simulation_offers = [{ simulation_id: SIM, offer_id: "111222", offer_description: "Lote simulado" }];
    const text = await send({ simulationId: SIM });
    expect(text).toContain("111222 - Lote simulado");
    expect(text).not.toContain("987654");
    expectClean(mails()[0]);
  });

  it("valores que o banco devolve como texto saem em reais", async () => {
    Object.assign(state.tables.simulations[0], { requested_value: "50000.00", installment_value: "1500.00", partner_id: "3" });
    const text = (await send({ simulationId: SIM }, { showConditions: true })).replaceAll("\u00A0", " ");
    for (const part of ["valor R$ 50.000,00", "48 parcelas de R$ 1.500,00", "Parceiro Teste"]) expect(text).toContain(part);
  });

  it("leitura da visita e da simulação fora: o alerta sai, com a simulação que quem chama informou", async () => {
    state.journeyDown = true;
    const text = await send({ simulationId: SIM });
    expect(text).toContain(SIM);
    expect(text).toContain("Falhou.");
    expectClean(mails()[0]);
  });

  it("leitura da visita fora e id vindo de fora: nada da visita entra no e-mail", async () => {
    state.journeyDown = true;
    const text = await send({ visitId: VISIT }, { untrustedIds: true, who: { userId: "12345", login: "joaosilva" } });
    expect(text).not.toContain("Visita ");
    expect(text).toContain("usuário 12345");
    expectClean(mails()[0]);
  });

  it("visita anônima: a visita aparece, sem cliente e sem linha vazia", async () => {
    state.tables.visit_entities = [];
    const text = await send({ visitId: VISIT });
    expect(text).toContain(`Visita ${VISIT}`);
    expect(text).not.toContain("Cliente");
    expectClean(mails()[0]);
  });

  it("id que não é nosso nem chega ao banco", async () => {
    const text = await send({ visitId: "x' or 1=1 --" });
    expect(text).not.toContain("or 1=1");
    expect(text).not.toContain("Visita ");
  });

  it("contas do IP: sem repetir, sem a própria pessoa, só 24 h, cinco no máximo", async () => {
    const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    const people = Array.from({ length: 8 }, (_, i) => ({ visit_id: `visita-${i}`, entity_id: String(100 + i), email: null, login: `pessoa${i}` }));
    state.tables.visits = [
      ...people.map((p, i) => ({ id: p.visit_id, ip_address: IP, created_at: at(i + 1) })),
      { id: "repetida", ip_address: IP, created_at: at(30) },
      { id: "antiga", ip_address: IP, created_at: at(25 * 60) },
      { id: "outro-ip", ip_address: "192.0.2.99", created_at: at(1) },
    ];
    state.tables.visit_entities = [...people, { ...people[0], visit_id: "repetida" }, { visit_id: "antiga", entity_id: "900", login: "antiga" }, { visit_id: "outro-ip", entity_id: "901", login: "outra" }];
    const list: string[] = await details.recentAccounts(IP, "100");
    expect(list).toHaveLength(6);
    expect(list[0]).toBe("login pes***, usuário 101");
    expect(list[5]).toBe("e mais 2");
    expect(list.join()).not.toMatch(/usuário (100|900|901)/);
    state.directDown = true;
    expect(await details.recentAccounts(IP)).toEqual([]);
    expect(await details.recentAccounts("0.0.0.0")).toEqual([]);
  });
});

describe("limite de chamadas", () => {
  /** Módulo novo a cada teste: a memória da instância começa vazia. */
  async function limit() {
    vi.resetModules();
    return (await import(/* @vite-ignore */ String(`${root}rate-limit.ts`))).alertRateLimitExceeded;
  }
  /** Chamada barrada com este corpo. */
  const request = (body: object, headers: Record<string, string> = {}) =>
    new Request("https://projeto.invalid/f", { method: "POST", body: JSON.stringify(body), headers });
  /** Bloqueios já gravados na hora. */
  const blocks = (fn: string, count: number) => {
    state.blocks = { [`${fn}:${IP}`]: count };
  };

  it("com login: quem tentou, o que fazia, a visita, a oferta e a origem", async () => {
    state.session = { userId: "12345", login: "joaosilva" };
    await (await limit())("financial-gateway", IP, 10, 60, request({ step: "SUBMIT_LEAD", visit_id: VISIT, simulation_id: SIM }));
    const text = textOf(mails()[0]);
    for (const part of ["Quem tentou jo***@empresa.com, login joa***, usuário 12345", "Enviando a proposta", VISIT, SIM, "987654 - Caminhão de teste", "IP 192.0.2.1, São Paulo/SP, Chrome no Windows", "ma***@exemplo.com"]) {
      expect(text).toContain(part);
    }
    expectClean(mails()[0]);
  });

  it("na tela de login: só o que foi digitado, e nunca a senha", async () => {
    await (await limit())("sbx-auth", IP, 10, 60, request({ username: "joaosilva", password: "senha-inventada" }));
    const text = textOf(mails()[0]);
    expect(text).toContain("Tentou entrar com joa*** (login não confirmado)");
    expect(text).not.toContain("Quem tentou");
    expect(JSON.stringify(mails()[0])).not.toContain("senha-inventada");
  });

  it("login digitado com CPF: a linha não aparece", async () => {
    await (await limit())("sbx-auth", IP, 10, 60, request({ username: CPF, password: "x" }));
    expect(textOf(mails()[0])).not.toContain("Tentou entrar com");
    expectClean(mails()[0]);
  });

  it("sem login: as contas do IP, e a visita sem dizer que é do dono dela", async () => {
    await (await limit())("public-gateway", IP, 30, 60, request({ visit_id: VISIT }));
    const text = textOf(mails()[0]);
    expect(text).toContain("Contas que usaram este IP em 24 h");
    expect(text).not.toContain("Quem tentou");
    expect(text).not.toMatch(/Cliente jo/);
    expectClean(mails()[0]);
  });

  it("visita de outra pessoa, ou que não existe, não entra no e-mail", async () => {
    state.session = { userId: "12345", login: "joaosilva" };
    const alert = await limit();
    await alert("financial-gateway", IP, 10, 60, request({ visit_id: OTHER_VISIT }));
    await alert("orchestrator", IP, 10, 60, request({ visit_id: "44444444-4444-4444-8444-444444444444" }));
    for (const mail of mails()) {
      expect(mail.visit_id).toBeNull();
      expect(textOf(mail)).not.toContain("Visita ");
      expect(textOf(mail)).toContain("usuário 12345");
    }
    expect(mails()).toHaveLength(2);
  });

  it("avisa no 1º bloqueio e de novo em 10, 50 e 200, uma vez em cada", async () => {
    const alert = await limit();
    for (let count = 1; count <= 230; count++) {
      blocks("orchestrator", count);
      await alert("orchestrator", IP, 10, 60, request({}));
    }
    expect(mails().map((m) => m.subject)).toEqual([
      expect.stringContaining("limite de chamadas ultrapassado"),
      expect.stringContaining("continua tentando"),
      expect.stringContaining("insistência alta"),
      expect.stringContaining("possível ataque"),
    ]);
    expect(mails().map((m) => m.raw_payload.blocks_last_hour)).toEqual([1, 10, 50, 200]);
  });

  it("contagem dos bloqueios fora do ar: avisa mesmo assim, como 1º bloqueio", async () => {
    state.countDown = true;
    blocks("orchestrator", 60);
    await (await limit())("orchestrator", IP, 10, 60, request({}));
    expect(mails().map((m) => m.raw_payload.blocks_last_hour)).toEqual([1]);
    expect(mails()[0].subject).toContain("limite de chamadas ultrapassado");
  });

  it("outra instância que já avisou: não repete", async () => {
    await (await limit())("orchestrator", IP, 10, 60, request({}));
    await (await limit())("orchestrator", IP, 10, 60, request({}));
    expect(mails()).toHaveLength(1);
  });

  it("fila de e-mails e retornos dos parceiros aceitam 60 por minuto; a financial-gateway continua em 10", () => {
    expect(FUNCTION_CONFIGS["notification-gateway"].rateLimit.maxRequests).toBe(60);
    expect(FUNCTION_CONFIGS["financial-gateway-webhook"].rateLimit.maxRequests).toBe(60);
    expect(FUNCTION_CONFIGS["financial-gateway"].rateLimit.maxRequests).toBe(10);
  });
});

describe("e-mail que falhou em todas as tentativas", () => {
  it("destinatário mascarado, com a visita", async () => {
    await alertDeadLetter(client, { id: "n1", recipient: "joao.silva@empresa.com", template_slug: "modelo", visit_id: VISIT }, 3, "550 joao.silva@empresa.com recusado", "notification-gateway");
    expect(textOf(mails()[0])).toContain("Destinatário jo***@empresa.com");
    expectClean(mails()[0]);
  });

  it("o próprio alerta de falha não gera outro", async () => {
    await alertDeadLetter(client, { id: "n2", raw_payload: { alert_key: "email_dead_letter" } }, 3, "erro", "notification-dispatcher");
    expect(mails()).toHaveLength(0);
  });
});
