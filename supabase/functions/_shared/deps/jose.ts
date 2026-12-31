/**
 * @fileoverview Assinatura e conferência de tokens (`jose`) das Edge Functions
 * @path supabase/functions/_shared/deps/jose.ts
 *
 * Único lugar com a versão desta biblioteca nas Edge Functions. As funções importam daqui, nunca do endereço externo
 * (o teste `versoes-das-edge-functions` confere). Um arquivo por biblioteca: a função carrega só o que usa.
 * Para atualizar: trocar a versão aqui, rodar os testes e publicar de novo as funções que usam este arquivo, porque cada
 * função leva uma cópia dele quando é publicada.
 * Quem usa: `_shared/jwt.ts` e `_shared/s2s.ts`.
 *
 * Histórico:
 * - 29/12/2026: criação (v195).
 */
export { jwtVerify, SignJWT } from "https://deno.land/x/jose@v4.15.5/index.ts";
