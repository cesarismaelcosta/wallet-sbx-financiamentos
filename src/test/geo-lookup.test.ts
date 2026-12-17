// @vitest-environment node
/**
 * @fileoverview Testes da consulta de geo (`resolveGeoFallback`, ipgeolocation.io).
 * @path src/test/geo-lookup.test.ts
 * Serviço simulado (sem rede, sem chave real): confere a faixa do IP enviada, a leitura da
 * resposta e que falha ou ausência de chave nunca lança erro (quem chamou grava "N/A").
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const servicePath = '../../supabase/functions/_shared/infrastructure.ts';

type GeoValue = { country: string; state: string; city: string };

/** Carrega o módulo do Deno do zero, com `Deno.env` simulado (tipo local: o tsc do app não lê arquivos do Deno). */
async function load(key: string | undefined = 'chave-de-teste') {
  vi.resetModules();
  vi.stubGlobal('Deno', { env: { get: (name: string) => (name === 'IP_GEOLOCATION_API_KEY' ? key : undefined) } });
  return import(/* @vite-ignore */ servicePath) as Promise<{
    anonymizeIp: (ip: string) => string | null;
    parseGeoResponse: (status: number, body: unknown) => GeoValue | null | 'falha';
    resolveGeoFallback: (ip: string) => Promise<GeoValue | null>;
  }>;
}

const okBody = { location: { country_code2: 'BR', state_prov: 'São Paulo', city: 'Campinas' } };

beforeEach(() => vi.restoreAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe('anonymizeIp', () => {
  it('zera o final do IPv4 e mantém só o começo do IPv6', async () => {
    const { anonymizeIp } = await load();
    expect(anonymizeIp('189.40.12.87')).toBe('189.40.12.0');
    expect(anonymizeIp('2804:14C:1a2b:3c4d::5')).toBe('2804:14c:1a2b::');
    expect(anonymizeIp('2804::1')).toBe('2804:0:0::');
    expect(anonymizeIp('999.1.1.1')).toBeNull();
    expect(anonymizeIp('lixo')).toBeNull();
  });
});

describe('parseGeoResponse', () => {
  it('lê país, estado e cidade', async () => {
    const { parseGeoResponse } = await load();
    expect(parseGeoResponse(200, okBody)).toEqual({ country: 'BR', state: 'São Paulo', city: 'Campinas' });
  });

  it('sem cidade, país inválido ou faixa reservada vira null; limite e erro viram falha', async () => {
    const { parseGeoResponse } = await load();
    expect(parseGeoResponse(200, { location: { country_code2: 'BR', city: '' } })).toBeNull();
    expect(parseGeoResponse(200, { location: { country_code2: 'Brasil', city: 'X' } })).toBeNull();
    expect(parseGeoResponse(423, null)).toBeNull();
    expect(parseGeoResponse(429, null)).toBe('falha');
    expect(parseGeoResponse(401, null)).toBe('falha');
  });
});

describe('resolveGeoFallback', () => {
  it('manda só a faixa do IP, com os campos mínimos, e guarda na memória', async () => {
    const { resolveGeoFallback } = await load();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(okBody), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await resolveGeoFallback('189.40.12.87')).toEqual({ country: 'BR', state: 'São Paulo', city: 'Campinas' });
    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]));
    expect(url.origin + url.pathname).toBe('https://api.ipgeolocation.io/v3/ipgeo');
    expect(url.searchParams.get('ip')).toBe('189.40.12.0');
    expect(url.searchParams.get('fields')).toBe('location.country_code2,location.state_prov,location.city');
    // Outro IP da mesma faixa: responde da memória, sem nova consulta
    await resolveGeoFallback('189.40.12.200');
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
});
