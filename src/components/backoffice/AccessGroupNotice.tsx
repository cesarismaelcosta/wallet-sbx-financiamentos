/**
 * @fileoverview Backoffice — aviso fixo do grupo Wallet Produtos
 * @path src/components/backoffice/AccessGroupNotice.tsx
 *
 * Lembra o que falta para a pessoa entrar: no backoffice, a inclusão no grupo Wallet Produtos; no
 * Screening, o cadastro no backoffice e a inclusão no grupo. Usado no cadastro e na edição de
 * Usuários do backoffice e de Usuários do Screening. O texto fica em
 * `supabase/functions/_shared/alert-catalog.ts` (ACCESS_GROUP_NOTICE), o mesmo dos e-mails e alertas.
 *
 * [HISTÓRICO]
 * - 2026-12-23: criado.
 *
 * Histórico:
 * - 25/12/2026: comentários nas funções que não tinham (v106). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { Info } from "lucide-react";
import { ACCESS_GROUP_NOTICE } from "../../../supabase/functions/_shared/alert-catalog";

/**
 * Caixa de aviso com ícone, mostrada nos painéis de cadastro e edição de usuários.
 * `area` escolhe o texto: "backoffice" (tela Usuários) ou "screening" (tela Usuários do Screening).
 * Os textos ficam em ACCESS_GROUP_NOTICE (alert-catalog.ts). Só informa: não confere se a pessoa está no grupo.
 */
export function AccessGroupNotice({ area }: { area: keyof typeof ACCESS_GROUP_NOTICE }) {
  return (
    <div className="flex items-start gap-2 rounded-none border border-border bg-muted p-3 text-xs text-foreground">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <p>{ACCESS_GROUP_NOTICE[area]}</p>
    </div>
  );
}
