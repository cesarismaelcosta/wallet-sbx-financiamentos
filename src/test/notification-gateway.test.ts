// @vitest-environment node
/**
 * @fileoverview Testes do gateway de notificações — trava de envio e falhas após o envio.
 * @path src/test/notification-gateway.test.ts
 * Usa SMTP e banco simulados para não enviar mensagens nem modificar dados reais.
 *
 * Histórico:
 * - 31/12/2026: a fila é lida e gravada pela conexão direta; arquivar e tirar da fila é uma operação só; tentativas, desistência e banco
 *   fora (v224).
 * - 31/12/2026: a conexão direta com o banco também é simulada, porque o alerta passou a usá-la (v223). Os testes não mudam.
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 25/12/2026: histórico no cabeçalho (v121). Os testes não mudam.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  handler: undefined as undefined | ((req: Request) => Promise<{ status: number; data: Record<string, unknown> }>),
  sendMail: vi.fn(), log: vi.fn(), alert: vi.fn(), from: vi.fn(),
  /** O que foi pedido ao banco, na ordem: nome da operação e valores. */
  calls: [] as { name: string; values: unknown[] }[],
  /** Resposta do arquivamento; Error = falha do banco. */
  archived: true as boolean | Error,
  /** Linha da fila lida depois de uma falha no envio; Error = banco fora. */
  current: null as null | Record<string, unknown> | Error,
  // Linha devolvida pela trava ('processing' -> 'sending'); null = não conseguiu travar
  claimed: null as null | Record<string, unknown>,
}));

vi.mock('../../supabase/functions/_shared/deps/http.ts', () => ({ serve: vi.fn() }));
vi.mock('../../supabase/functions/_shared/server.ts', () => ({
  withSecurity: (_name: string, handler: typeof state.handler) => { state.handler = handler; return handler; },
}));
vi.mock('../../supabase/functions/_shared/db.ts', () => ({
  // Conexão direta: reconhece as cinco operações do gateway na fila
  sql: async (text: TemplateStringsArray, ...values: unknown[]) => {
    const query = text.join('?').replace(/\s+/g, ' ');
    const reply = (name: string, value: unknown) => {
      state.calls.push({ name, values });
      if (value instanceof Error) throw value;
      return value;
    };
    if (query.includes("SET status = 'sending'") && query.includes("AND status = 'processing'")) return reply('travar', state.claimed ? [state.claimed] : []);
    if (query.includes('archive_sent_notification')) return reply('arquivar', state.archived instanceof Error ? state.archived : [{ result: state.archived }]);
    if (query.includes('SET error_message')) return reply('anotar', []);
    if (query.includes('SET status = ?')) return reply('falha', []);
    if (query.includes('SELECT id, recipient')) return reply('ler', state.current instanceof Error ? state.current : state.current ? [state.current] : []);
    throw new Error(`consulta sem resposta no teste: ${query}`);
  },
}));
vi.mock('../../supabase/functions/_shared/logger.ts', () => ({ logError: state.log }));
vi.mock('../../supabase/functions/_shared/alert.ts', () => ({ sendSystemAlert: state.alert }));
vi.mock('../../supabase/functions/_shared/internal-signature.ts', () => ({ verifyInternalCall: async () => true }));
vi.mock('../../supabase/functions/_shared/deps/nodemailer.ts', () => ({ default: { createTransport: () => ({ sendMail: state.sendMail }) } }));
vi.mock('../../supabase/functions/_shared/deps/encoding.ts', () => ({ encodeBase64: vi.fn() }));
vi.mock('../../supabase/functions/_shared/deps/supabase.ts', () => ({ createClient: () => ({ from: state.from }) }));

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
  state.calls = [];
  state.archived = true;
  state.current = null;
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
    expect(state.calls).toEqual([{ name: 'travar', values: ['test-notification'] }]);
  });

  it('envia, arquiva e tira da fila numa operação só, sem usar a chave secreta', async () => {
    expect(await dispatch()).toEqual({ status: 200, data: { status: 'success', id: 'test-notification' } });
    expect(state.sendMail).toHaveBeenCalledTimes(1);
    expect(state.calls.map((call) => call.name)).toEqual(['travar', 'arquivar']);
    expect(state.from).not.toHaveBeenCalled();
  });

  it.each([
    ['falha do banco', new Error('Falha simulada'), 'Falha simulada'],
    ['não estava mais em envio', false, 'a notificação não estava mais em envio'],
  ])('preserva a fila e não agenda reenvio quando o arquivamento falha após enviar: %s', async (_case, archived, reason) => {
    state.archived = archived;
    const result = await dispatch();
    expect(state.sendMail).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ status: 200, data: { status: 'sent_not_archived', id: 'test-notification' } });
    expect(state.calls.map((call) => call.name)).toEqual(['travar', 'arquivar', 'anotar']); // nunca 'falha', que reagendaria
    expect(state.calls[2].values).toEqual([`Enviada; falha ao arquivar: ${reason}`, 'test-notification']);
  });
});

describe('envio que falha', () => {
  beforeEach(() => { state.sendMail.mockRejectedValue(new Error('SMTP fora')); });

  it('ainda há tentativa: volta para a fila, sem aviso', async () => {
    state.current = { id: 'test-notification', retry_count: 0, max_retries: 3 };
    expect(await dispatch()).toEqual({ status: 400, data: { error: 'SMTP fora' } });
    expect(state.calls.at(-1)).toEqual({ name: 'falha', values: ['pending', 1, 'SMTP fora', 'test-notification'] });
    expect(state.alert).not.toHaveBeenCalled();
  });

  it('última tentativa: desiste e avisa a equipe', async () => {
    state.current = { id: 'test-notification', retry_count: 2, max_retries: 3, recipient: 'joao.silva@example.invalid' };
    await dispatch();
    expect(state.calls.at(-1)).toEqual({ name: 'falha', values: ['dead_letter', 3, 'SMTP fora', 'test-notification'] });
    expect(state.alert).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(state.alert.mock.calls[0][1])).not.toContain('joao.silva');
  });

  it('banco fora ao gravar a tentativa: a resposta continua a do erro do envio', async () => {
    state.current = new Error('banco fora');
    expect(await dispatch()).toEqual({ status: 400, data: { error: 'SMTP fora' } });
    expect(state.alert).not.toHaveBeenCalled();
  });
});
