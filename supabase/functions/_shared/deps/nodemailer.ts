/**
 * @fileoverview Envio de e-mail por SMTP (`nodemailer`) das Edge Functions
 * @path supabase/functions/_shared/deps/nodemailer.ts
 *
 * Único lugar com a versão desta biblioteca nas Edge Functions. As funções importam daqui, nunca do endereço externo
 * (o teste `versoes-das-edge-functions` confere). Um arquivo por biblioteca: a função carrega só o que usa.
 * Para atualizar: trocar a versão aqui, rodar os testes e publicar de novo as funções que usam este arquivo, porque cada
 * função leva uma cópia dele quando é publicada.
 * Quem usa: só a `notification-gateway`.
 *
 * Histórico:
 * - 29/12/2026: criação (v195).
 */
export { default } from "npm:nodemailer@10.6.7";
