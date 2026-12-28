/**
 * @fileoverview SeguroAutoSimulationCard — card de uma consulta de seguro (tela Simulações)
 * @path src/features/financial-hub/components/products/insurance/auto/simulations/SeguroAutoSimulationCard.tsx
 *
 * Mesmo desenho do card de empréstimo (`CreditSimulationCard`), mais simples: faixa azul com o produto, tags e botões.
 * O seguro não grava simulação nem valor: o card mostra a consulta (`visit_updates`), com a data na tag preta e, para quem foi
 * ao site do parceiro (REDIRECT_PARTNER_PAGE), a tag azul "Direcionado ao parceiro". "Cotar novamente" abre a rota do seguro;
 * "Continuar pelo WhatsApp" aparece quando a rota tinha contato no dia da consulta.
 * Consulta expirada não chega aqui: a RPC `get_customer_simulations` já a deixa de fora.
 *
 * Histórico:
 * - 28/12/2026: card vertical com a faixa azul, no lugar do `SimulationCard`; tags da consulta e da ida ao parceiro, WhatsApp e
 *   "Cotar novamente".
 * - 26/12/2026: criação.
 */

import { ShieldCheck, TriangleAlert } from "lucide-react";
import { formatDate } from "@/features/financial-hub/components/shared/formatters";
import { SimulationActions } from "@/features/financial-hub/components/shared/simulations/SimulationActions";
import { PhotoBadge } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import type { InsuranceRedirectCardProps } from "@/features/financial-hub/components/shared/simulations/types";

/** Card de uma consulta de seguro. */
export function SeguroAutoSimulationCard({ redirect, onSimulateAgain, simulating, error, partnership }: InsuranceRedirectCardProps) {
  const consulted = formatDate(redirect.created_at);
  const title = redirect.product_name || "Seguro Auto";
  return (
    <article className="flex flex-col overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900">
      {/* Faixa azul, mais baixa que a do empréstimo: não há valor solicitado */}
      <div className="@container relative flex h-[72px] shrink-0 flex-col justify-center overflow-hidden bg-[linear-gradient(135deg,#64A1E7_0%,#2246A7_100%)] p-4 text-white dark:bg-[linear-gradient(135deg,#3F78BD_0%,#1B3885_100%)]">
        <ShieldCheck aria-hidden="true" strokeWidth={1} className="pointer-events-none absolute -right-5 -top-3 h-32 w-32 opacity-[0.28]" />
        <h3 className="relative truncate text-[clamp(11px,4.9cqw,16px)] font-medium uppercase leading-5 tracking-[0.04em]">{title}</h3>
        {partnership?.name && (
          <div className="relative truncate text-[clamp(9px,4cqw,12px)] font-medium leading-[15px]">
            {partnership.label && <span className="text-[clamp(8px,3.4cqw,10px)] font-normal text-white/85">{partnership.label} </span>}
            {partnership.name}
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex flex-col items-start gap-1.5">
          {redirect.redirected && <PhotoBadge>Direcionado ao parceiro</PhotoBadge>}
          <PhotoBadge tone="black">
            Consultado em {consulted.d} <span className="text-[8px] opacity-90">{consulted.h}</span>
          </PhotoBadge>
        </div>
        {error && (
          <p role="alert" className="mt-3 flex items-center gap-1.5 text-[12px] text-neutral-600 dark:text-neutral-300">
            <TriangleAlert size={14} strokeWidth={1.5} className="shrink-0" /> {error}
          </p>
        )}
        {/* Rodapé alinhado embaixo: no computador, todos os cards têm a mesma altura (grade da tela) */}
        <div className="mt-auto pt-3">
          <SimulationActions
            productName={title}
            verb="Cotar"
            whatsappContact={redirect.whatsapp}
            onSimulateAgain={onSimulateAgain}
            simulating={simulating}
          />
        </div>
      </div>
    </article>
  );
}
