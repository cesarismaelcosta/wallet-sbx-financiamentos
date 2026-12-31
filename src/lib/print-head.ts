/**
 * @fileoverview Cabeçalho da página para a impressão: estilos e fontes, sem os scripts
 * @path src/lib/print-head.ts
 *
 * As fichas e a Ajuda são impressas num iframe temporário, que recebe os estilos da página. Os scripts ficam de fora: a
 * impressão não precisa deles, e a CSP (lib/security-headers.ts) os recusaria, porque o navegador não copia o código que
 * os autoriza. Sem o script do tema, a impressão sai sempre no tema claro.
 *
 * Usado por: fichas de Simulações, Consultas e Rotas, e o PDF da Ajuda do Sandbox.
 *
 * Histórico:
 * - 30/12/2026: criação (v208).
 */

/** HTML do `<head>` da página aberta, sem nenhum `<script>`. */
export function printHead(): string {
  const head = document.head.cloneNode(true) as HTMLHeadElement;
  head.querySelectorAll("script").forEach((script) => script.remove());
  return head.innerHTML;
}
