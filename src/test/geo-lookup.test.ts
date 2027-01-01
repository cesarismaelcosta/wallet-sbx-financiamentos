// @vitest-environment node
/**
 * @fileoverview Testes da consulta de geo (`resolveGeoFallback`, ipgeolocation.io).
 * @path src/test/geo-lookup.test.ts
 * Serviço simulado (sem rede, sem chave real): confere o IP enviado, a leitura da
 * resposta e que falha ou ausência de chave nunca lança erro (quem chamou grava "N/A").
 *
 * Histórico:
 * - 01/01/2027: espera do cache de 1 s: demora maior escreve a linha no log; resposta em 500 ms usa o cache.
 * - 01/01/2027: cache de IPs no banco (simulado): IP no cache não consulta o serviço; resposta boa vai para o cache; cache
 *   que falha, demora ou não existe segue para o serviço; uma linha de log por consulta real.
 * - 25/12/2026: histórico no cabeçalho (v121). Os testes não mudam.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const servicePath = '../../supabase/functions/_shared/infrastructure.ts';

type GeoValue = { country: string; state: string; city: string };
type GeoCacheStore = { read: (ip: string) => Promise<GeoValue | null>; save: (ip: string, value: GeoValue) => Promise<void> };

/** Cache de IPs do banco simulado: guarda numa lista e conta as leituras e gravações. */
function fakeStore(initial: Record<string, GeoValue> = {}) {
  const rows = new Map(Object.entries(initial));
  const store = {
    read: vi.fn(async (ip: string) => rows.get(ip) ?? null),
    save: vi.fn(async (ip: string, value: GeoValue) => {
      rows.set(ip, value);
    }),
  };
  return { store, rows };
}

/** Carrega o módulo do Deno do zero, com `Deno.env` simulado (tipo local: o tsc do app não lê arquivos do Deno). */
async function load(key: string | undefined = 'chave-de-teste') {
  vi.resetModules();
  vi.stubGlobal('Deno', { env: { get: (name: string) => (name === 'IP_GEOLOCATION_API_KEY' ? key : undefined) } });
  return import(/* @vite-ignore */ servicePath) as Promise<{
    parseGeoResponse: (status: number, body: unknown) => GeoValue | null | 'falha';
    resolveGeoFallback: (ip: string) => Promise<GeoValue | null>;
    setGeoCacheStore: (store: GeoCacheStore | null | undefined) => void;
  }>;
}

const okBody = { location: { country_code2: 'BR', state_prov: 'São Paulo', city: 'Campinas' } };

beforeEach(() => vi.restoreAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe('parseGeoResponse', () => {
  it('lê país, estado e cidade', async () => {
    const { parseGeoResponse } = await load();
    expect(parseGeoResponse(200, okBody)).toEqual({ country: 'BR', state: 'São Paulo', city: 'Campinas' });
  });

  it('sem cidade grava o país e N/A; país inválido ou IP reservado vira null; limite e erro viram falha', async () => {
    const { parseGeoResponse } = await load();
    expect(parseGeoResponse(200, { location: { country_code2: 'BR', city: '' } })).toEqual({ country: 'BR', state: 'N/A', city: 'N/A' });
    expect(parseGeoResponse(200, { location: { country_code2: 'Brasil', city: 'X' } })).toBeNull();
    expect(parseGeoResponse(423, null)).toBeNull();
    expect(parseGeoResponse(429, null)).toBe('falha');
    expect(parseGeoResponse(401, null)).toBe('falha');
  });
});

describe('resolveGeoFallback', () => {
  it('manda o IP, com os campos mínimos, e guarda na memória', async () => {
    const { resolveGeoFallback } = await load();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(okBody), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await resolveGeoFallback('189.40.12.87')).toEqual({ country: 'BR', state: 'São Paulo', city: 'Campinas' });
    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]));
    expect(url.origin + url.pathname).toBe('https://api.ipgeolocation.io/v3/ipgeo');
    expect(url.searchParams.get('ip')).toBe('189.40.12.87');
    expect(url.searchParams.get('fields')).toBe('location.country_code2,location.state_prov,location.city');
    // Mesmo IP de novo: responde da memória, sem nova consulta
    await resolveGeoFallback('189.40.12.87');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sem chave não consulta', async () => {
    const { resolveGeoFallback } = await load('');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await resolveGeoFallback('8.8.8.8')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falha do serviço devolve null e pausa as consultas seguintes', async () => {
    const { resolveGeoFallback } = await load();
    const fetchMock = vi.fn(async () => new Response('{}', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await resolveGeoFallback('8.8.8.8')).toBeNull();
    expect(await resolveGeoFallback('1.1.1.1')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sem banco (testes, função sem DB_POOLER_URL), consulta o serviço como antes', async () => {
    const { resolveGeoFallback, setGeoCacheStore } = await load();
    setGeoCacheStore(null);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(okBody), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await resolveGeoFallback('200.10.10.10')).toEqual({ country: 'BR', state: 'São Paulo', city: 'Campinas' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('cache de IPs no banco', () => {
  it('IP no cache: devolve do banco, sem consultar o serviço, e guarda na memória', async () => {
    const { resolveGeoFallback, setGeoCacheStore } = await load();
    const { store } = fakeStore({ '177.1.1.1': { country: 'BR', state: 'Paraná', city: 'Curitiba' } });
    setGeoCacheStore(store);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await resolveGeoFallback('177.1.1.1')).toEqual({ country: 'BR', state: 'Paraná', city: 'Curitiba' });
    expect(await resolveGeoFallback('177.1.1.1')).toEqual({ country: 'BR', state: 'Paraná', city: 'Curitiba' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.read).toHaveBeenCalledTimes(1);
  });

  it('IP fora do cache: consulta o serviço uma vez, escreve a linha de log sem o IP e grava no cache', async () => {
    const { resolveGeoFallback, setGeoCacheStore } = await load();
    const { store, rows } = fakeStore();
    setGeoCacheStore(store);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(okBody), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(await resolveGeoFallback('189.40.12.87')).toEqual({ country: 'BR', state: 'São Paulo', city: 'Campinas' });
    await vi.waitFor(() => expect(store.save).toHaveBeenCalledTimes(1));
    expect(rows.get('189.40.12.87')).toEqual({ country: 'BR', state: 'São Paulo', city: 'Campinas' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const lines = log.mock.calls.map((call) => String(call[0]));
    expect(lines).toContain('[sbX Infrastructure] Consulta ao ipgeolocation.io.');
    expect(lines.join(' ')).not.toContain('189.40.12.87');
  });

  it('falha do serviço não grava no cache', async () => {
    const { resolveGeoFallback, setGeoCacheStore } = await load();
    const { store } = fakeStore();
    setGeoCacheStore(store);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 429 })));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await resolveGeoFallback('8.8.8.8')).toBeNull();
    expect(store.save).not.toHaveBeenCalled();
  });

  it('cache que falha na leitura ou na gravação: consulta o serviço e responde normalmente', async () => {
    const { resolveGeoFallback, setGeoCacheStore } = await load();
    setGeoCacheStore({
      read: vi.fn(async () => { throw new Error('banco fora'); }),
      save: vi.fn(async () => { throw new Error('banco fora'); }),
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(okBody), { status: 200 })));
    expect(await resolveGeoFallback('189.40.12.88')).toEqual({ country: 'BR', state: 'São Paulo', city: 'Campinas' });
  });

  it('cache que demora mais de 1 s: não espera, escreve a linha no log sem o IP e consulta o serviço', async () => {
    const { resolveGeoFallback, setGeoCacheStore } = await load();
    setGeoCacheStore({
      read: () => new Promise((resolve) => setTimeout(() => resolve({ country: 'BR', state: 'X', city: 'Y' }), 3000)),
      save: vi.fn(async () => {}),
    });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(okBody), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const started = Date.now();
    expect(await resolveGeoFallback('189.40.12.89')).toEqual({ country: 'BR', state: 'São Paulo', city: 'Campinas' });
    expect(Date.now() - started).toBeLessThan(2500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const lines = warn.mock.calls.map((call) => String(call[0]));
    expect(lines).toContain('[sbX Infrastructure] Cache de IPs sem resposta em 1 s.');
    expect(lines.join(' ')).not.toContain('189.40.12.89');
  });

  it('cache que responde em menos de 1 s (ex.: primeira conexão): usa o cache e não consulta o serviço', async () => {
    const { resolveGeoFallback, setGeoCacheStore } = await load();
    setGeoCacheStore({
      read: () => new Promise((resolve) => setTimeout(() => resolve({ country: 'BR', state: 'RJ', city: 'Rio de Janeiro' }), 500)),
      save: vi.fn(async () => {}),
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await resolveGeoFallback('189.40.12.91')).toEqual({ country: 'BR', state: 'RJ', city: 'Rio de Janeiro' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('resposta inválida do cache é ignorada', async () => {
    const { resolveGeoFallback, setGeoCacheStore } = await load();
    setGeoCacheStore({ read: vi.fn(async () => ({ country: 'Brasil', state: 'X', city: 'Y' })), save: vi.fn(async () => {}) });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(okBody), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await resolveGeoFallback('189.40.12.90')).toEqual({ country: 'BR', state: 'São Paulo', city: 'Campinas' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
