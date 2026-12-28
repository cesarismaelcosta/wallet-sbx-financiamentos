/**
 * @fileoverview Testes da contagem de simulações da home e do menu do avatar (`fetchSimulationCounts`)
 * @path src/test/contagem-das-simulacoes.test.ts
 *
 * A home e o menu pedem ao mesmo tempo e usam uma chamada só. A resposta não fica guardada: quem simula e volta para a home
 * vê o número novo. Um login nunca recebe a resposta de outro. A rede é simulada.
 *
 * Histórico:
 * - 28/12/2026: criação.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fetchSimulationCounts } from "@/services/simulation";

vi.mock("@/services/session", () => ({ fetchOptions: {}, authHeaders: () => ({}) }));
vi.mock("@/lib/supabase-public-key", () => ({ publicKeyHeaders: () => ({}) }));

const request = vi.fn();
/** Resposta com a quantidade de simulações de cartão. */
const answer = (total: number) => new Response(JSON.stringify({ success: true, counts: [{ product_id: 8, tab: "published", total, current: total }] }));
/** Quantidade de cartão que a chamada devolveu. */
const cardTotal = async (login = "login-a") => (await fetchSimulationCounts(login))[0]?.total;

beforeEach(() => {
  request.mockReset();
  vi.stubGlobal("fetch", request);
});
afterEach(() => vi.unstubAllGlobals());

it("home e menu ao mesmo tempo: uma chamada só, no modo leve", async () => {
  request.mockImplementation(async () => answer(4));
  expect(await Promise.all([cardTotal(), cardTotal()])).toEqual([4, 4]);
  expect(request).toHaveBeenCalledTimes(1);
  expect(String(request.mock.calls[0][0])).toContain("mode=light");
});

it("simulou e voltou para a home em seguida: busca de novo e mostra o número novo", async () => {
  request.mockImplementationOnce(async () => answer(4)).mockImplementationOnce(async () => answer(5));
  expect(await cardTotal()).toBe(4);
  expect(await cardTotal()).toBe(5);
  expect(request).toHaveBeenCalledTimes(2);
});

it("outro login, mesmo com um pedido em andamento, tem a chamada dele", async () => {
  request.mockImplementationOnce(async () => answer(4)).mockImplementationOnce(async () => answer(9));
  expect(await Promise.all([cardTotal("login-a"), cardTotal("login-b")])).toEqual([4, 9]);
  expect(request).toHaveBeenCalledTimes(2);
});

it("falha: quem pediu recebe o erro, e o próximo pedido busca de novo", async () => {
  request.mockRejectedValueOnce(new Error("rede")).mockImplementationOnce(async () => answer(5));
  await expect(fetchSimulationCounts("login-a")).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  expect(await cardTotal()).toBe(5);
});
