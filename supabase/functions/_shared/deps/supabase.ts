/**
 * @fileoverview Cliente do Supabase (`supabase-js`) das Edge Functions
 * @path supabase/functions/_shared/deps/supabase.ts
 *
 * Único lugar com a versão desta biblioteca nas Edge Functions. As funções importam daqui, nunca do endereço externo
 * (o teste `versoes-das-edge-functions` confere). Um arquivo por biblioteca: a função carrega só o que usa.
 * Para atualizar: trocar a versão aqui, rodar os testes e publicar de novo as funções que usam este arquivo, porque cada
 * função leva uma cópia dele quando é publicada.
 * Quem usa: as funções que leem ou gravam no banco pela API do Supabase e os arquivos de `_shared` que recebem o cliente.
 *
 * Histórico:
 * - 29/12/2026: criação (v195).
 */
export { createClient } from "https://esm.sh/@supabase/supabase-js@2.121.0";
export type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.121.0";
