/**
 * @fileoverview Teste dos logos dos bancos do seed: as duas versões existem na pasta, no tamanho do padrão
 * @path src/test/logos-dos-bancos.test.ts
 *
 * Todo banco de `supabase/seed.sql` precisa ter, em `supabase/storage/logos/`, a versão de tela (400x400) e a de e-mail
 * (96x96); duas antigas têm 1 pixel a menos num lado, e por isso a folga de 1. Confere também que todo código de parceiro do seed aponta para um banco que está nele, sem código repetido.
 *
 * Histórico:
 * - 29/12/2026: banco Volpi Tech e os códigos novos da Fandi e da FlowCredi (v179).
 * - 28/12/2026: criação.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SEED = readFileSync("supabase/seed.sql", "utf8");
/** Bancos do seed: número, nome e começo do nome do arquivo do logo. */
const BANKS = [...SEED.matchAll(/\{"id":(\d+),"name":"([^"]+)","logo_url":"[^"]*\/logos\/([a-z0-9_]+)_400_400\.png","is_active"/g)].map((m) => ({ id: Number(m[1]), name: m[2], slug: m[3] }));
/** Códigos dos parceiros do seed: parceiro, banco e código. */
const CODES = [...(SEED.match(/insert into public\.financial_institution_partners[\s\S]*?;/)?.[0] ?? "").matchAll(/\((\d+), (\d+), '([^']+)'/g)].map((m) => ({ partner: m[1], bank: Number(m[2]), code: m[3] }));

/** Largura e altura de um PNG, lidas do começo do arquivo. */
function pngSize(path: string): [number, number] {
  const file = readFileSync(path);
  return [file.readUInt32BE(16), file.readUInt32BE(20)];
}

describe("logos dos bancos do seed", () => {
  it("lê os bancos e os códigos do seed", () => {
    expect(BANKS.map((b) => b.name)).toEqual(expect.arrayContaining(["C6", "CarBank", "Porto Bank", "Kuna", "Volpi Tech"]));
    expect(new Set(BANKS.map((b) => b.id)).size).toBe(BANKS.length);
  });

  it.each(BANKS)("$name tem as versões de tela e de e-mail", ({ slug }) => {
    for (const [suffix, side] of [["400_400", 400], ["email_96", 96]] as const) {
      const path = `supabase/storage/logos/${slug}_${suffix}.png`;
      expect(existsSync(path), path).toBe(true);
      for (const length of pngSize(path)) expect(Math.abs(length - side), path).toBeLessThanOrEqual(1);
    }
  });

  it("cada código aponta para um banco do seed, sem repetir no mesmo parceiro", () => {
    const ids = BANKS.map((b) => b.id);
    expect(CODES.filter((c) => !ids.includes(c.bank))).toEqual([]);
    expect(new Set(CODES.map((c) => `${c.partner}:${c.code.toLowerCase()}`)).size).toBe(CODES.length);
    const fandi = Object.fromEntries(CODES.filter((c) => c.partner === "2").map((c) => [c.code, c.bank]));
    expect(fandi).toMatchObject({ "330": 336, "337": 468, "340": 393, "385": 9004, "317": 623, "318": 422, "329": 341, "332": 613, "345": 33 });
    const flow = Object.fromEntries(CODES.filter((c) => c.partner === "3").map((c) => [c.code, c.bank]));
    expect(flow).toMatchObject({ AP11_SANTANDER: 33, Santander: 33, BB: 1, C6: 336, CREDITAS: 342, VOLPI_TECH: 9005 });
  });
});
