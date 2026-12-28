/**
 * @fileoverview Painel "Atualizar as simulações já feitas?" (Backoffice › Rotas)
 * @path src/features/routes/UpdateSimulationsPanel.tsx
 *
 * Abre ao salvar uma rota em que o WhatsApp ou a validade mudou e há simulação não expirada com o valor antigo. Mostra só o
 * que mudou, desmarcado: o admin escolhe o que muda também nelas. "Voltar" não salva nada. As quantidades vêm da RPC
 * `get_backoffice_route_simulations_impact`; quem grava é a tela Rotas (`save_backoffice_orchestrator_config`).
 *
 * Histórico:
 * - 28/12/2026: criação.
 */
import { useState, type ReactNode } from "react";
import { ArrowRight, RefreshCw, Save, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  simulationsCount, simulationsLabel, storedLabel, validityLabel, validityNote, type RouteImpact, type SimulationsToUpdate,
} from "@/lib/route-simulations";

const fieldLabel = "block text-[10px] font-medium text-muted-foreground uppercase";

/** Uma mudança: caixa de marcar, o valor gravado nas simulações, o novo e o que acontece com elas. */
function ChangeOption({ checked, onChange, title, count, from, to, children }: {
  checked: boolean; onChange: (checked: boolean) => void; title: string; count: number; from: string; to: string; children: ReactNode;
}) {
  return (
    <label className={`block cursor-pointer border p-4 transition-colors ${checked ? "border-foreground bg-card" : "border-border bg-muted"}`}>
      <span className="flex items-center gap-2.5">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-3.5 w-3.5 cursor-pointer accent-foreground" />
        <span className="text-sm font-semibold text-foreground">{title}</span>
      </span>
      <span className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-3 pl-6 text-xs">
        <span className="min-w-0"><span className={fieldLabel}>{count === 1 ? "Gravado nela" : "Gravado nelas"}</span><span className="block truncate text-muted-foreground" title={from}>{from}</span></span>
        <ArrowRight size={14} className="text-muted-foreground" />
        <span className="min-w-0"><span className={fieldLabel}>Novo</span><span className="block truncate font-medium text-foreground" title={to}>{to}</span></span>
      </span>
      <span className="mt-3 block pl-6 text-xs text-foreground">{children}</span>
    </label>
  );
}

/**
 * Painel lateral com a pergunta. `ask` diz quais opções aparecem; `onConfirm` recebe o que foi marcado (nada marcado = salva
 * só a rota).
 */
export function UpdateSimulationsPanel({ ask, impact, whatsapp, validity, isSaving, onBack, onConfirm }: {
  ask: SimulationsToUpdate;
  impact: RouteImpact;
  /** Contato novo da rota; vazio = sem contato. */
  whatsapp: string;
  /** Validade nova da rota, em dias; 0 = não expira. */
  validity: number;
  isSaving: boolean;
  onBack: () => void;
  onConfirm: (options: SimulationsToUpdate) => void;
}) {
  const [marked, setMarked] = useState<SimulationsToUpdate>({ whatsapp: false, validity: false });
  const total = simulationsCount(ask, impact);
  const toUpdate = simulationsCount(marked, impact);
  const remaining = impact.validity - impact.expires_now;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs">
      <div role="dialog" aria-modal="true" aria-labelledby="update-simulations-title" className="flex h-full w-full flex-col overflow-hidden bg-card shadow-2xl animate-in slide-in-from-right duration-300 sm:max-w-xl">
        <div className="flex shrink-0 items-center justify-between border-b border-border bg-card p-4">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 bg-foreground" />
            <h3 id="update-simulations-title" className="text-xs font-semibold uppercase text-foreground sm:text-sm">Atualizar as simulações já feitas?</h3>
          </div>
          <button type="button" onClick={onBack} disabled={isSaving} aria-label="Fechar" className="shrink-0 cursor-pointer p-1 text-muted-foreground hover:bg-accent hover:text-foreground"><X size={18} /></button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          <p className="text-sm leading-relaxed text-foreground">
            <b>{simulationsLabel(total)}</b> desta rota ainda não {total === 1 ? "expirou e guarda os dados de quando foi feita. Marque o que deve mudar nela também." : "expiraram e guardam os dados de quando foram feitas. Marque o que deve mudar nelas também."}
          </p>

          {ask.whatsapp && (
            <ChangeOption checked={marked.whatsapp} onChange={(checked) => setMarked({ ...marked, whatsapp: checked })} title="WhatsApp" count={impact.whatsapp}
              from={storedLabel(impact.whatsapp_from, (contact) => contact || "sem contato")} to={whatsapp || "sem contato"}>
              {whatsapp ? "O botão do WhatsApp passa a abrir o contato novo." : `O botão do WhatsApp some ${impact.whatsapp === 1 ? "dessa simulação" : "dessas simulações"}.`}
            </ChangeOption>
          )}

          {ask.validity && (
            <ChangeOption checked={marked.validity} onChange={(checked) => setMarked({ ...marked, validity: checked })} title="Validade" count={impact.validity}
              from={storedLabel(impact.validity_from, validityLabel)} to={validityLabel(validity)}>
              {impact.expires_now > 0 ? (
                <span className="flex items-start gap-1.5">
                  <TriangleAlert size={14} strokeWidth={1.5} className="mt-px shrink-0" />
                  <span><b>{simulationsLabel(impact.expires_now)} {impact.expires_now === 1 ? "expira" : "expiram"} agora</b> para o cliente{remaining > 0 ? `; ${remaining} ${remaining === 1 ? "continua" : "continuam"} valendo` : ""}.</span>
                </span>
              ) : validityNote(impact.validity_from, validity)}
            </ChangeOption>
          )}

          <p className="text-xs text-muted-foreground">Sem marcar nada, a mudança vale só para as simulações novas. Simulação expirada ou com lote encerrado não muda.</p>
        </div>

        <div className="flex shrink-0 justify-end gap-2 border-t border-border bg-card p-4">
          <Button variant="outline" size="sm" onClick={onBack} disabled={isSaving} className="rounded-none border-border text-foreground shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">Voltar</Button>
          <Button size="sm" onClick={() => onConfirm(marked)} disabled={isSaving} className="cta-gradient border-0 rounded-none text-white font-medium text-xs">
            {isSaving ? <RefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Save className="w-3.5 h-3.5 mr-1.5" />}
            {toUpdate > 0 ? `Salvar rota e atualizar ${simulationsLabel(toUpdate)}` : "Salvar só a rota"}
          </Button>
        </div>
      </div>
    </div>
  );
}
