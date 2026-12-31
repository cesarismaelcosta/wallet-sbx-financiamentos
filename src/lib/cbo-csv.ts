/**
 * @fileoverview Leitura dos arquivos da CBO (ocupações e sinônimos) para a tela Profissões
 * @path src/lib/cbo-csv.ts
 *
 * Os dois arquivos do Ministério do Trabalho têm o mesmo formato: `CODIGO;TITULO` na primeira linha e, abaixo, o código
 * de 6 números e o nome. Vêm em Windows-1252, e alguns nomes têm espaço dobrado. O arquivo é lido no navegador, sem ir
 * para o servidor; a RPC `import_backoffice_profession_types` valida os itens de novo antes de gravar.
 *
 * Histórico:
 * - 30/12/2026: criação (v209).
 */

/** Linha de um arquivo da CBO. */
export interface CboRow {
  code: string;
  title: string;
}

/** Ocupação com os sinônimos, no formato da RPC de importação. */
export interface CboItem {
  code: string;
  name: string;
  synonyms: string[];
}

/** Texto sem acento, sem maiúscula e sem espaço sobrando, para buscar e comparar nomes. */
export const normalizeText = (text: string) =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Texto do arquivo. Aceita UTF-8 e, se não for, lê como Windows-1252 (o do Ministério). */
export function decodeCboFile(content: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(content);
  } catch {
    return new TextDecoder("windows-1252").decode(content);
  }
}

/** Linhas do arquivo. Lança `invalid_file` sem o cabeçalho da CBO, sem nenhuma linha ou com linha fora do formato. */
export function parseCboCsv(text: string): CboRow[] {
  const [header = "", ...lines] = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (!/^codigo;titulo;?$/.test(normalizeText(header))) throw new Error("invalid_file");
  const rows = lines
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const match = /^"?(\d{6})"?;(.+)$/.exec(line.trim());
      if (!match) throw new Error("invalid_file");
      return { code: match[1], title: match[2].replace(/\s+/g, " ").trim() };
    });
  if (rows.length === 0) throw new Error("invalid_file");
  return rows;
}

/**
 * Junta os dois arquivos: cada ocupação com os seus sinônimos, sem repetir. Lança com o texto para a tela quando os
 * arquivos estão trocados (código repetido nas ocupações) ou são de versões diferentes (sinônimo sem ocupação).
 */
export function buildCboItems(occupations: CboRow[], synonyms: CboRow[]): CboItem[] {
  const items = new Map<string, CboItem>();
  for (const { code, title } of occupations) {
    if (items.has(code)) throw new Error("O arquivo de ocupações tem código repetido. Confira se não escolheu o de sinônimos no lugar.");
    items.set(code, { code, name: title, synonyms: [] });
  }
  for (const { code, title } of synonyms) {
    const item = items.get(code);
    if (!item) throw new Error("Há sinônimo de ocupação que não está no outro arquivo. Baixe os dois de novo, no mesmo dia.");
    if (title !== item.name && !item.synonyms.includes(title)) item.synonyms.push(title);
  }
  return [...items.values()];
}
