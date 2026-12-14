/**
 * @fileoverview Screening — ligação entre a tela aberta e o item "Atualizar ofertas" do menu
 * @path src/features/screening/list-sync.ts
 *
 * A tela avisa quando (re)carrega a lista (o painel guarda a última busca concluída e mostra
 * "Novos dados" quando outra termina depois) e recarrega quando o painel pede ("Recarregar lista").
 * Por eventos da janela, porque o painel fica no layout e a lista em cada tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect } from "react";

/** A tela (re)carregou a lista. */
export const LIST_LOADED_EVENT = "screening:list-loaded";
/** "Recarregar lista" no painel: a tela aberta recarrega. */
export const LIST_RELOAD_EVENT = "screening:list-reload";

/**
 * Liga a tela ao painel do menu.
 * @param loadedAt Muda quando a tela (re)carrega a lista.
 * @param onReload Recarrega a lista da tela.
 */
export function useScreeningListSync(loadedAt: number, onReload: () => void) {
  useEffect(() => {
    window.dispatchEvent(new Event(LIST_LOADED_EVENT));
  }, [loadedAt]);
  useEffect(() => {
    window.addEventListener(LIST_RELOAD_EVENT, onReload);
    return () => window.removeEventListener(LIST_RELOAD_EVENT, onReload);
  }, [onReload]);
}
