/**
 * @fileoverview Fontes carregadas com prioridade, antes de o navegador ler o CSS
 * @path src/lib/fonts.ts
 *
 * As fontes estão em `src/assets/fonts/` e são declaradas em `fonts.css`. Aqui ficam só as que aparecem no alto da página:
 * - Inter e JetBrains Mono, em toda página (`MAIN_FONT_LINKS`, no `head` do `__root.tsx`);
 * - Instrument Serif, só nas páginas que a usam no título (`preloadSerif`: home e /sbxpay).
 * Pôr aqui uma fonte que a página não usa atrasa a página à toa. O texto não depende disto: ele já vem pronto no HTML.
 *
 * Histórico:
 * - 29/12/2026: criação (v177).
 */
import { preload } from "react-dom";
import interUrl from "@/assets/fonts/inter-latin.woff2?url";
import monoUrl from "@/assets/fonts/jetbrains-mono-latin.woff2?url";
import serifUrl from "@/assets/fonts/instrument-serif-italic-latin.woff2?url";

/** Links do `head` para as fontes usadas em todas as páginas. `crossOrigin` é obrigatório em fonte, mesmo do próprio site. */
export const MAIN_FONT_LINKS = [interUrl, monoUrl].map((href) => ({
  rel: "preload",
  as: "font",
  type: "font/woff2",
  href,
  crossOrigin: "anonymous" as const,
}));

/** Pede com prioridade a fonte dos títulos em itálico. Chamar ao desenhar a página; repetir não baixa de novo. */
export function preloadSerif(): void {
  preload(serifUrl, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
}
