// @vitest-environment node
/**
 * @fileoverview Testes da leitura das chaves novas da Supabase (`_shared/supabase-keys.ts`).
 * @path src/test/supabase-keys.test.ts
 * Valores falsos de teste (nunca chaves reais): confere a leitura do "default" e que os erros
 * nunca levam o valor da chave.
 *
 * Histórico:
 * - 25/12/2026: histórico no cabeçalho (v121). Os testes não mudam.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const servicePath = '../../supabase/functions/_shared/supabase-keys.ts';

/** Carrega o módulo do Deno com `Deno.env` simulado (tipo local: o tsc do app não lê arquivos do Deno). */
async function load(env: Record<string, string | undefined>) {
  vi.resetModules();
  vi.stubGlobal('Deno', { env: { get: (name: string) => env[name] } });
  return import(/* @vite-ignore */ servicePath) as Promise<{
    getSupabaseSecretKey: () => string;
    getSupabasePublishableKey: () => string;
  }>;
}

afterEach(() => vi.unstubAllGlobals());

describe('supabase-keys', () => {
  it('lê a chave "default" de cada JSON', async () => {
    const m = await load({
      SUPABASE_SECRET_KEYS: '{"default":"sb_secret_teste"}',
      SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_teste"}',
    });
    expect(m.getSupabaseSecretKey()).toBe('sb_secret_teste');
    expect(m.getSupabasePublishableKey()).toBe('sb_publishable_teste');
  });

  it('falha sem a chave, com JSON quebrado ou com prefixo errado, sem mostrar o valor', async () => {
    expect((await load({})).getSupabaseSecretKey).toThrow('ausente');
    expect((await load({ SUPABASE_SECRET_KEYS: 'sb_secret_solto' })).getSupabaseSecretKey).toThrow('JSON');
    const errado = await load({ SUPABASE_PUBLISHABLE_KEYS: '{"default":"eyJ-valor-antigo"}' });
    expect(errado.getSupabasePublishableKey).toThrow('sb_publishable_');
    try {
      errado.getSupabasePublishableKey();
    } catch (e) {
      expect((e as Error).message).not.toContain('eyJ-valor-antigo');
    }
  });
});
