/**
 * @fileoverview AnsweredBanks — logos dos bancos que responderam à proposta (tela Minhas simulações)
 * @path src/features/financial-hub/components/shared/simulations/AnsweredBanks.tsx
 *
 * Cards de Home Equity, Car Equity e imóveis depois da resposta: os bancos que aprovaram, coloridos; sem nenhuma aprovação, os que
 * negaram, menores e em cinza. Quem decide quais bancos entram é a `proposalStage` (`simulations/simulation-rules.ts`).
 * O motivo da recusa não aparece para o cliente. Banco sem logo cadastrado mostra só o nome.
 *
 * Histórico:
 * - 27/12/2026: criação.
 */

import type { BankResponse } from "@/features/financial-hub/simulations/simulation-rules";

/** Logos com o nome embaixo. `denied`: menores e em cinza. */
export function AnsweredBanks({ banks, denied = false }: { banks: BankResponse[]; denied?: boolean }) {
  if (banks.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
      {banks.map((b) => (
        <figure key={b.bank} className="flex flex-col items-center gap-1">
          {b.logo && (
            <img
              src={b.logo}
              alt=""
              loading="lazy"
              className={`rounded-[8px] object-contain ${denied ? "h-10 w-10 opacity-55 grayscale" : "h-12 w-12"}`}
            />
          )}
          <figcaption className="text-[11px] text-neutral-500 dark:text-neutral-400">{b.bank}</figcaption>
        </figure>
      ))}
    </div>
  );
}
