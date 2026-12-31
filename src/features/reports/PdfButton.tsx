/**
 * @fileoverview Botão PDF dos relatórios e do Dashboard: salva a tela como está, pela impressão do navegador
 * @path src/features/reports/PdfButton.tsx
 *
 * Usado por report-ui.tsx (Falhas, Funil, Notificações e Publicações) e pelo Dashboard (src/routes/backoffice.index.lazy.tsx).
 * Mesmo funcionamento do botão do Wallet SBX Reports: a tela recebe a classe "printing" no <html> (estilos em
 * src/index.css), fica na largura da folha, os gráficos se ajustam e o navegador abre a impressão; a pessoa escolhe
 * "Salvar como PDF". Nada é enviado a servidor nem a terceiros.
 * - Sai o que está na tela: tema, filtros, botões marcados, gráficos e tabelas. Ficam fora o menu e os botões de voltar,
 *   Excel e PDF, e a tabela do relatório Falhas (`data-no-print`).
 * - A folha é proporcional ao A4 em pé (1400 × 1980 px). Na impressão, o navegador escolhe o desenho de cada tela pelo papel da
 *   impressora, e não por essa folha; por isso as regras de largura do CSS são fixadas no desenho de computador (os filtros
 *   aparecem, e não o botão "Filtros"), também no celular.
 * - Um quadro não é cortado entre páginas; `data-print-page` começa uma página nova.
 *
 * Histórico:
 * - 31/12/2026: usado também no relatório Falhas (v217). Só o comentário muda.
 * - 30/12/2026: criação (v202).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { FileDown } from "lucide-react";

/** Tamanho e margem da folha. Só existe durante a impressão desta tela, para não mudar as outras impressões do backoffice. */
const PAGE_STYLE = "@page { size: 1400px 1980px; margin: 24px; }";
/** Largura do conteúdo na folha, sem as margens; a mesma de `html.printing main > div`, em src/index.css. */
const CONTENT_WIDTH = 1352;
/** Espera (ms) para os gráficos se ajustarem à largura da folha. */
const RESIZE_WAIT_MS = 600;

/**
 * Fixa as regras de CSS que dependem da largura da tela (`@media` com width) no resultado que têm com a largura da folha.
 * Quem responde se cada regra vale é um iframe vazio dessa largura. Devolve a função que volta tudo como estava.
 */
function fixWidthRules(): () => void {
  const frame = document.createElement("iframe");
  frame.style.cssText = `position:fixed;left:0;top:0;width:${CONTENT_WIDTH}px;height:900px;border:0;visibility:hidden`;
  document.body.append(frame);
  const changed: { media: MediaList; text: string }[] = [];
  /** Percorre as regras, inclusive as que ficam dentro de outras. */
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSMediaRule && rule.media.mediaText.includes("width")) {
        const text = rule.media.mediaText;
        changed.push({ media: rule.media, text });
        rule.media.mediaText = frame.contentWindow?.matchMedia(text).matches ? "all" : "not all";
      }
      const inner = (rule as CSSGroupingRule).cssRules;
      if (inner) visit(inner);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      visit(sheet.cssRules);
    } catch {
      // Folha de estilo de outro endereço: o navegador não deixa ler. As do site são todas dele.
    }
  }
  frame.remove();
  return () => changed.forEach(({ media, text }) => { media.mediaText = text; });
}

/** Prepara a tela, abre a impressão do navegador e, ao fechar, volta tudo como estava. */
export function printPage() {
  const root = document.documentElement;
  if (root.classList.contains("printing")) return;
  const style = document.createElement("style");
  style.textContent = PAGE_STYLE;
  document.head.append(style);
  root.classList.add("printing");
  const restoreWidthRules = fixWidthRules();
  window.addEventListener("afterprint", () => { root.classList.remove("printing"); style.remove(); restoreWidthRules(); }, { once: true });
  window.setTimeout(() => window.print(), RESIZE_WAIT_MS);
}

/** Ícone e texto, como o botão Excel. `disabled`: enquanto a tela carrega. */
export function PdfButton({ disabled }: { disabled?: boolean }) {
  return (
    <button
      type="button" onClick={printPage} disabled={disabled} data-no-print
      className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-brand-accent underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50"
    >
      <FileDown className="h-4 w-4" />
      PDF
    </button>
  );
}
