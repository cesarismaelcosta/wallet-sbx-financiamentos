// @vitest-environment node
/**
 * @fileoverview Testes do gateway de notificações — trava de envio e falhas após o envio.
 * @path src/test/notification-gateway.test.ts
 * Usa SMTP e banco simulados para não enviar mensagens nem modificar dados reais.
 *
 * Histórico:
 * - 31/12/2026: a conexão direta com o banco também é simulada, porque o alerta passou a usá-la (v223). Os testes não mudam.
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 25/12/2026: histórico no cabeçalho (v121). Os testes não mudam.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  handler: undefined as undefined | ((req: Request) => Promise<{ status: number; data: Record<string, unknown> }>),
  sendMail: vi.fn(), insert: vi.fn(), update: vi.fn(), remove: vi.fn(), log: vi.fn(),
  archiveError: null as null | { message: string },
  // Linha devolvida pela trava ('processing' -> 'sending'); null = não conseguiu travar
  claimed: null as null | Record<string, unknown>,
  cleanupError: null as null | { message: string },
}));

vi.mock('../../supabase/functions/_shared/deps/http.ts', () => ({ serve: vi.fn() }));
vi.mock('../../supabase/functions/_shared/server.ts', () => ({
  withSecurity: (_name: string, handler: typeof state.handler) => { state.handler = handler; return handler; },
}));
vi.mock('../../supabase/functions/_shared/db.ts', () => ({ sql: async () => [] }));
vi.mock('../../supabase/functions/_shared/logger.ts', () => ({ logError: state.log }));
vi.mock('../../supabase/functions/_shared/alert.ts', () => ({ sendSystemAlert: vi.fn() }));
vi.mock('../../supabase/functions/_shared/internal-signature.ts', () => ({ verifyInternalCall: async () => true }));
vi.mock('../../supabase/functions/_shared/deps/nodemailer.ts', () => ({ default: { createTransport: () => ({ sendMail: state.sendMail }) } }));
vi.mock('../../supabase/functions/_shared/deps/encoding.ts', () => ({ encodeBase64: vi.fn() }));
vi.mock('../../supabase/functions/_shared/deps/supabase.ts', () => ({ createClient: () => ({
  from: () => ({
    select: () => ({ eq: () => ({ single: async () => ({ data: { id: 'test-notification', recipient: 'test@example.invalid', channel: 'email', rendered_content: 'Teste' }, error: null }) }) }),
    insert: (row: unknown) => { state.insert(row); return Promise.resolve({ error: state.archiveError }); },
    // Serve à trava (update().eq().eq().select().maybeSingle()) e às gravações simples (update().eq())
    update: (row: unknown) => {
      state.update(row);
      const query = {
        eq: () => query,
        select: () => query,
        maybeSingle: async () => ({ data: state.claimed, error: null }),
        then: (resolve: (value: { error: null }) => unknown) => Promise.resolve({ error: null }).then(resolve),
      };
      return query;
    },
    delete: () => { state.remove(); return { eq: async () => ({ error: state.cleanupError }) }; },
  }),
}) }));

/** Executa a função com uma notificação fictícia e serviços simulados. */
async function dispatch() {
  const servicePath = '../../supabase/functions/notification-gateway/index.ts';
  await import(/* @vite-ignore */ servicePath);
  if (!state.handler) throw new Error('Handler não registrado');
  return state.handler(new Request('https://example.invalid/notification', {
    method: 'POST', body: JSON.stringify({ id: 'test-notification' }),
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  state.archiveError = null;
  state.cleanupError = null;
  state.claimed = { id: 'test-notification', recipient: 'test@example.invalid', channel: 'email', rendered_content: 'Teste' };
  state.sendMail.mockResolvedValue({});
  // Chave secreta no formato novo (JSON com "default", _shared/supabase-keys.ts); o resto, texto fixo de teste
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => (name === 'SUPABASE_SECRET_KEYS' ? '{"default":"sb_secret_test-only"}' : 'test-only') },
  });
});

describe('notificações v19', () => {
  it('não envia quando não consegue travar (chamada repetida)', async () => {
    state.claimed = null;
    const result = await dispatch();
    expect(result).toEqual({ status: 409, data: { status: 'not_claimable', id: 'test-notification' } });
    expect(state.sendMail).not.toHaveBeenCalled();
    expect(state.update).toHaveBeenCalledTimes(1);
    expect(state.update).toHaveBeenCalledWith({ status: 'sending', updated_at: expect.any(String) });
  });

  it('preserva a fila e não agenda reenvio quando o arquivamento falha após enviar', async () => {
    state.archiveError = { message: 'Falha simulada' };
    const result = await dispatch();
    expect(state.sendMail).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ status: 200, data: { status: 'sent_not_archived', id: 'test-notification' } });
    expect(state.remove).not.toHaveBeenCalled();
    expect(state.update).toHaveBeenCalledTimes(2); // trava + motivo da falha
    expect(state.update).toHaveBeenCalledWith({ error_message: 'Enviada; falha ao arquivar: Falha simulada', updated_at: expect.any(String) });
  });

  it('registra falha de limpeza sem reagendar a mensagem enviada e arquivada', async () => {
    state.cleanupError = { message: 'Falha simulada' };
    const result = await dispatch();
    expect(result.status).toBe(200);
    expect(result.data['status']).toBe('success');
    expect(state.insert).toHaveBeenCalledTimes(1);
    expect(state.remove).toHaveBeenCalledTimes(1);
    expect(state.log).toHaveBeenCalledWith('notification-gateway: enviada e arquivada, mas falhou ao remover da Outbox', state.cleanupError, { notification_id: 'test-notification' });
    expect(state.update).toHaveBeenCalledTimes(1); // só a trava
  });
});