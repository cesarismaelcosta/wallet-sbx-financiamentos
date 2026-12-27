/**
 * @fileoverview SimulationActions — botões do rodapé dos cards da tela Simulações
 * @path src/features/financial-hub/components/shared/simulations/SimulationActions.tsx
 *
 * "Simular novamente" e "Continuar pelo WhatsApp", iguais no card com lote (`SimulationCard`) e no de empréstimo
 * (`CreditSimulationCard`). Cada card decide quando mostrar; sem nenhum dos dois, não desenha nada.
 *
 * Histórico:
 * - 27/12/2026: criação. Os botões estavam dentro do `SimulationCard`.
 */

import { ArrowRight, Loader2, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Monta o link do WhatsApp a partir do contato (URL pronta ou número) + mensagem institucional. */
function whatsappUrl(contact: string, productName: string): string {
  const msg = `Olá! Estou na Superbid e gostaria de mais informações sobre ${productName}.`;
  if (contact.startsWith("http")) return `${contact}?text=${encodeURIComponent(msg)}`;
  const digits = contact.replace(/[^0-9]/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

/** Botões do rodapé do card. `productName` entra na mensagem do WhatsApp. */
export function SimulationActions({
  productName,
  whatsappContact,
  onSimulateAgain,
  simulating,
}: {
  productName: string;
  /** Contato do parceiro (integration_details): número ou URL pronta. Sem ele, não há o botão. */
  whatsappContact?: string | null;
  /** Sem ela, não há "Simular novamente". */
  onSimulateAgain?: () => void;
  simulating?: boolean;
}) {
  if (!onSimulateAgain && !whatsappContact) return null;
  return (
    <div className="mt-auto flex flex-col gap-2 pt-2">
      {onSimulateAgain && (
        <Button
          onClick={onSimulateAgain}
          disabled={simulating}
          variant="outline"
          className="group flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-none border border-neutral-200 bg-white text-[13px] font-medium text-neutral-900 shadow-xs transition-all duration-300 ease-out hover:border-neutral-900 hover:bg-neutral-900 hover:text-white dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:border-white dark:hover:bg-white dark:hover:text-neutral-900"
        >
          {simulating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Aguarde...</span>
            </>
          ) : (
            <>
              <span>Simular novamente</span>
              <ArrowRight
                size={15}
                strokeWidth={1.5}
                className="transition-transform duration-300 group-hover:translate-x-1"
              />
            </>
          )}
        </Button>
      )}
      {/* WhatsApp (simples, 1 linha, mesmo estilo do botão Simular novamente). */}
      {whatsappContact && (
        <a
          href={whatsappUrl(whatsappContact, productName)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-10 w-full items-center justify-center gap-2 rounded-none border border-neutral-200 bg-white text-[13px] font-medium text-neutral-900 shadow-xs transition-colors hover:border-neutral-900 hover:bg-neutral-900 hover:text-white dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:border-white dark:hover:bg-white dark:hover:text-neutral-900"
        >
          <MessageCircle size={16} strokeWidth={1.5} />
          Continuar pelo WhatsApp
        </a>
      )}
    </div>
  );
}
