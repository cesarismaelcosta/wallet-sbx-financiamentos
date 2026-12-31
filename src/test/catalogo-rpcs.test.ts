// @vitest-environment node
/**
 * @fileoverview Testes do catálogo das RPCs do banco (aba "RPCs do banco" da Ajuda do Sandbox)
 * @path src/test/catalogo-rpcs.test.ts
 *
 * Cobre `src/lib/sandbox-rpc-catalog.ts`: cada função aparece uma vez, num grupo e num assunto conhecidos, com objetivo, e o texto
 * do `comment on function` é "<grupo>: <objetivo>". Confere também que os arquivos de "Usada por" existem e citam
 * a função, para o catálogo não ficar para trás quando um arquivo muda. Não lê o banco: a comparação com o banco é
 * feita na própria aba (`get_backoffice_rpc_catalog`).
 *
 * Histórico:
 * - 31/12/2026: toda função está num assunto da aba, e só num (v224).
 * - 31/12/2026: as três funções dos eventos das simulações, só do db_edge_worker (v215).
 * - 26/12/2026: criado com o catálogo das 126 funções.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { RPC_CATALOG, RPC_GROUPS, RPC_SUBJECTS, rpcComment, rpcsOfGroup, rpcsOfSubject } from "@/lib/sandbox-rpc-catalog";

/** Caminho absoluto de um arquivo do repositório. */
const repoFile = (path: string) => resolve(__dirname, "../..", path);

describe("catálogo das RPCs: estrutura", () => {
  it("não repete nenhuma função", () => {
    const names = RPC_CATALOG.map((rpc) => rpc.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("toda função está num dos grupos da aba e tem objetivo", () => {
    for (const rpc of RPC_CATALOG) {
      expect(RPC_GROUPS).toContain(rpc.group);
      expect(rpc.objective.trim().length).toBeGreaterThan(10);
    }
  });

  it("os grupos juntos têm todas as funções", () => {
    const total = RPC_GROUPS.reduce((sum, group) => sum + rpcsOfGroup(group).length, 0);
    expect(total).toBe(RPC_CATALOG.length);
  });

  it("toda função está num assunto da aba, nenhum assunto fica vazio e os assuntos juntos têm todas as funções", () => {
    for (const rpc of RPC_CATALOG) expect(RPC_SUBJECTS, rpc.name).toContain(rpc.subject);
    for (const subject of RPC_SUBJECTS) expect(rpcsOfSubject(subject).length, subject).toBeGreaterThan(0);
    const names = RPC_SUBJECTS.flatMap((subject) => rpcsOfSubject(subject).map((rpc) => rpc.name));
    expect(names.length).toBe(RPC_CATALOG.length);
    expect(new Set(names).size).toBe(RPC_CATALOG.length);
  });

  it("as funções do grupo Screening ficam nos assuntos do Screening", () => {
    for (const rpc of RPC_CATALOG.filter((entry) => entry.group === "Screening")) {
      expect(rpc.subject.startsWith("Screening: "), rpc.name).toBe(true);
    }
  });

  it("o comentário no banco é \"<grupo>: <objetivo>\"", () => {
    const rpc = RPC_CATALOG.find((entry) => entry.name === "save_offer_statuses");
    expect(rpc).toBeDefined();
    if (rpc) expect(rpcComment(rpc)).toBe(`Jornada: ${rpc.objective}`);
  });
});

describe("catálogo das RPCs: segurança das funções da jornada", () => {
  it("as funções da tela Simulações e dos eventos das simulações só executam pelo db_edge_worker", () => {
    for (const name of ["get_customer_simulations", "save_offer_statuses", "save_simulation_events", "claim_pending_simulation_events", "finish_simulation_event"]) {
      const rpc = RPC_CATALOG.find((entry) => entry.name === name);
      expect(rpc?.executors).toEqual(["db_edge_worker"]);
      expect(rpc?.securityDefiner).toBe(true);
    }
  });

  it("a leitura do catálogo no banco é do backoffice (authenticated, com checagem de admin)", () => {
    const rpc = RPC_CATALOG.find((entry) => entry.name === "get_backoffice_rpc_catalog");
    expect(rpc?.executors).toEqual(["authenticated"]);
    expect(rpc?.objective).toContain("Só admin");
  });
});

describe("catálogo das RPCs: \"Usada por\" bate com o código", () => {
  it("todo arquivo citado existe e cita a função", () => {
    for (const rpc of RPC_CATALOG) {
      for (const file of rpc.usedBy) {
        expect(existsSync(repoFile(file)), `${rpc.name}: ${file}`).toBe(true);
        expect(readFileSync(repoFile(file), "utf8"), `${rpc.name} em ${file}`).toContain(rpc.name);
      }
    }
  });
});
