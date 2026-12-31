/**
 * @fileoverview SimulationActions — botões do rodapé dos cards da tela Simulações
 * @path src/features/financial-hub/components/shared/simulations/SimulationActions.tsx
 *
 * "Simular novamente" e "Continuar pelo WhatsApp", iguais no card com lote (`SimulationCard`), no de empréstimo
 * (`CreditSimulationCard`) e no de seguro, que diz "Cotar" no lugar de "Simular" (`verb`). Cada card decide quando mostrar; sem nenhum dos dois, não desenha nada.
 * Um embaixo do outro. Com `sideBySide` e os dois na tela, ficam lado a lado a partir de `lg` (card horizontal), com o texto
 * curto: "Simular" e "WhatsApp".
 *
 * Histórico:
 * - 29/12/2026: a seta de "Simular novamente" anda só com o mouse no botão (`group/cta`), não no card inteiro (v194).
 * - 28/12/2026: `message`: texto pronto do WhatsApp, usado nos três produtos da FlowCredi (v165).
 * - 28/12/2026: `verb`: "Cotar novamente" no seguro.
 * - 27/12/2026: `sideBySide`: os dois botões lado a lado no card horizontal de imóveis, que ficava alto com um embaixo do outro.
 * - 27/12/2026: criação. Os botões estavam dentro do `SimulationCard`.
 */

import { ArrowRight, Loader2, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Botão lado a lado, só no card horizontal: os dois com a mesma largura (daí a margem interna igual) e a letra menor. */
const SIDE_BY_SIDE_BUTTON = "lg:w-auto lg:min-w-0 lg:flex-1 lg:px-2 lg:text-xs";

/** Monta o link do WhatsApp a partir do contato (URL pronta ou número) + a mensagem pronta ou, sem ela, a institucional. */
function whatsappUrl(contact: string, productName: string, message?: string | null): string {
  const msg = message ?? `Olá! Estou na Superbid e gostaria de mais informações sobre ${productName}.`;
  if (contact.startsWith("http")) return `${contact}?text=${encodeURIComponent(msg)}`;
  const digits = contact.replace(/[^0-9]/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

/** Botões do rodapé do card. `productName` entra na mensagem do WhatsApp, quando não há `message`. */
export function SimulationActions({
  productName,
  whatsappContact,
  message,
  onSimulateAgain,
  simulating,
  sideBySide = false,
  verb = "Simular",
}: {
  productName: string;
  /** Contato do parceiro (integration_details): número ou URL pronta. Sem ele, não há o botão. */
  whatsappContact?: string | null;
  /** Mensagem pronta do WhatsApp. */
  message?: string | null;
  /** Sem ela, não há "Simular novamente". */
  onSimulateAgain?: () => void;
  simulating?: boolean;
  /** Com os dois botões, põe um ao lado do outro no card horizontal (`lg`). Com um só, nada muda. */
  sideBySide?: boolean;
  /** Verbo do botão: "Simular" ou, no seguro, "Cotar". */
  verb?: string;
}) {
  if (!onSimulateAgain && !whatsappContact) return null;
  const inRow = sideBySide && Boolean(onSimulateAgain) && Boolean(whatsappContact);
  return (
    <div className={`mt-auto flex flex-col gap-2 pt-2 ${inRow ? "lg:flex-row" : ""}`}>
      {onSimulateAgain && (
        <Button
          onClick={onSimulateAgain}
          disabled={simulating}
          variant="outline"
          className={`group/cta flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-none border border-neutral-200 bg-white text-[13px] font-medium text-neutral-900 shadow-xs transition-all duration-300 ease-out hover:border-neutral-900 hover:bg-neutral-900 hover:text-white dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:border-white dark:hover:bg-white dark:hover:text-neutral-900 ${inRow ? SIDE_BY_SIDE_BUTTON : ""}`}
        >
          {simulating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Aguarde...</span>
            </>
          ) : (
            <>
              <span>{verb}<span className={inRow ? "lg:hidden" : undefined}> novamente</span></span>
              <ArrowRight
                size={15}
                strokeWidth={1.5}
                className="transition-transform duration-300 group-hover/cta:translate-x-1"
              />
            </>
          )}
        </Button>
      )}
      {/* WhatsApp (simples, 1 linha, mesmo estilo do botão Simular novamente). */}
      {whatsappContact && (
        <a
          href={whatsappUrl(whatsappContact, productName, message)}
          target="_blank"
          rel="noopener noreferrer"
          className={`flex h-10 w-full items-center justify-center gap-2 rounded-none border border-neutral-200 bg-white text-[13px] font-medium text-neutral-900 shadow-xs transition-colors hover:border-neutral-900 hover:bg-neutral-900 hover:text-white dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:border-white dark:hover:bg-white dark:hover:text-neutral-900 ${inRow ? SIDE_BY_SIDE_BUTTON : ""}`}
        >
          <MessageCircle size={16} strokeWidth={1.5} />
          <span><span className={inRow ? "lg:hidden" : undefined}>Continuar pelo </span>WhatsApp</span>
        </a>
      )}
    </div>
  );
}
