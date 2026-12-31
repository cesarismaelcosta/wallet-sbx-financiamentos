// @vitest-environment node
/**
 * @fileoverview Testes da etapa 1 — catálogo, destino de login e dono da visita.
 * @path src/test/public-gateway-stage1.test.ts
 * Serviços externos simulados; não grava no banco nem chama a Superbid.
 *
 * Histórico:
 * - 31/12/2026: a lista de ofertas usa só a conexão direta (v226).
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 25/12/2026: simula a conexão do banco e o cliente do Supabase, para rodar sem configuração (v119).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ validate: vi.fn(), sign: vi.fn(), sql: vi.fn() }));
vi.mock('../../supabase/functions/_shared/deps/supabase.ts', () => ({ createClient: vi.fn() }));
vi.mock('../../supabase/functions/_shared/db.ts', () => ({ sql: state.sql }));
vi.mock('../../supabase/functions/_shared/auth.ts', () => ({ validateRequest: state.validate }));
vi.mock('../../supabase/functions/_shared/s2s.ts', () => ({ signSigninParameters: state.sign }));
vi.mock('../../supabase/functions/_shared/logger.ts', () => ({ debugLog: vi.fn(), logError: vi.fn() }));
const offerPath = '../../supabase/functions/_shared/offer-query.ts';
const registryPath = '../../supabase/functions/_shared/registry.ts';
const sessionPath = '../../supabase/functions/_shared/session-guard.ts';
const persistPath = '../../supabase/functions/orchestrator/persist-data.ts';
const { readOfferQueryParams, queryOffers } = await import(/* @vite-ignore */ offerPath);
const { FUNCTION_CONFIGS } = await import(/* @vite-ignore */ registryPath);
const { resolveSessionPerimeter } = await import(/* @vite-ignore */ sessionPath);
const { persistVisitData } = await import(/* @vite-ignore */ persistPath);

beforeEach(() => { vi.clearAllMocks(); state.sign.mockResolvedValue('signed-test-intent'); });

describe('etapa 1 pública', () => {
  it('limita catálogo a 60 lotes por página', () => {
    expect(readOfferQueryParams(new URLSearchParams('pageSize=999'), 'production', null).pageSize).toBe(60);
  });
  it('configura 30 chamadas por minuto para o acesso público', () => {
    expect(FUNCTION_CONFIGS['public-gateway']?.rateLimit).toEqual({ maxRequests: 30, windowSeconds: 60 });
  });
  it('não consulta simulações de cliente na listagem anônima', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ total: 1, offers: [{ id: 1 }] }))));
    const result = await queryOffers(readOfferQueryParams(new URLSearchParams('productId=8'), 'production', null));
    expect(state.sql).not.toHaveBeenCalled();
    expect(result.offers[0]?.data.simulation_id).toBeNull();
    expect(result.offers[0]?.data.is_simulated).toBe(false);
    vi.unstubAllGlobals();
  });
  it('assina o destino sem sessão, sem aviso de sessão expirada', async () => {
    state.validate.mockRejectedValue(new Error('UNAUTHORIZED'));
    const result = await resolveSessionPerimeter(new Request('https://app.invalid/offers'), { originPath: '/produtos/ofertas?visit_id=visita-teste', authPath: '/accounts/signin' });
    expect(state.sign).toHaveBeenCalledWith(expect.objectContaining({ visit_id: 'visita-teste', target_url: '/produtos/ofertas?visit_id=visita-teste' }));
    if (result.ok) throw new Error('Sessão inválida foi aceita');
    expect(result.data.fallback_url).toBe('/accounts/signin?handoff_token=signed-test-intent');
  });
  it('mantém o aviso quando a sessão expirou', async () => {
    state.validate.mockRejectedValue(new Error('SESSION_EXPIRED'));
    const result = await resolveSessionPerimeter(new Request('https://app.invalid/offers'), { originPath: '/produtos/ofertas', authPath: '/accounts/signin' });
    if (result.ok) throw new Error('Sessão expirada foi aceita');
    expect(result.data.fallback_url).toBe('/accounts/signin?handoff_token=signed-test-intent&reason=session_expired');
  });
  it('não substitui o dono existente durante a persistência', async () => {
    const statements: string[] = [];
    const transaction = (parts: TemplateStringsArray) => { statements.push(parts.join('?')); return Promise.resolve([{ id: 'test' }]); };
    const sql = { begin: async (callback: (t: typeof transaction) => Promise<unknown>) => callback(transaction) };
    await persistVisitData(sql, 'VISIT', 'visit-test', 'update-test', true, true, true, { entity: { entity_id: 'owner-test' } } as Parameters<typeof persistVisitData>[7], {} as Parameters<typeof persistVisitData>[8]);
    const ownerWrite = statements.find((s) => s.includes('INSERT INTO visit_entities'));
    expect(ownerWrite).toContain('ON CONFLICT (visit_id) DO NOTHING');
    expect(ownerWrite).not.toContain('DO UPDATE');
  });
});