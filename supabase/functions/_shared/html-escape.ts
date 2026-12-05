/**
 * @fileoverview Escape de HTML para os e-mails montados nas Edge Functions
 * @path supabase/functions/_shared/html-escape.ts
 *
 * Todo texto que vem de fora (descrição do lote e do evento, escritas pelo vendedor na Superbid;
 * nome, documento, e-mail e telefone digitados pelo cliente) passa por aqui antes de entrar no
 * HTML do e-mail, para não virar marcação (link ou bloco falso). Acentos não mudam; só & < > " '.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

/** Texto seguro para o corpo e para atributos do HTML. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
