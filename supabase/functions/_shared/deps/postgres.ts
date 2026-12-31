/**
 * @fileoverview Conexão direta com o banco (`postgres.js`) das Edge Functions
 * @path supabase/functions/_shared/deps/postgres.ts
 *
 * Único lugar com a versão desta biblioteca nas Edge Functions. As funções importam daqui, nunca do endereço externo
 * (o teste `versoes-das-edge-functions` confere). Um arquivo por biblioteca: a função carrega só o que usa.
 * Para atualizar: trocar a versão aqui, rodar os testes e publicar de novo as funções que usam este arquivo, porque cada
 * função leva uma cópia dele quando é publicada.
 * Quem usa: só `_shared/db.ts`.
 *
 * Histórico:
 * - 29/12/2026: criação (v195).
 */
// @deno-types="https://deno.land/x/postgresjs@v3.4.8/mod.js"
export { default } from "https://deno.land/x/postgresjs@v3.4.8/mod.js";
