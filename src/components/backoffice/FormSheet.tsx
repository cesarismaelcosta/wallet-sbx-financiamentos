/**
 * @fileoverview Backoffice — painel lateral de formulário (cadastro e edição)
 * @path src/components/backoffice/FormSheet.tsx
 *
 * Padrão dos painéis do Screening ("Busca na Superbid", "Detalhe do lote", "Habilitar financiamento"):
 * - painel à direita, largura sm:max-w-xl, altura toda;
 * - cabeçalho fixo: seção em maiúsculas, título azul (page-header-title) e descrição curta;
 * - corpo que rola, em blocos (FormSheetSection);
 * - rodapé fixo: "Cancelar" (contorno) e a ação principal (azul), lado a lado.
 * Usado nos cadastros de Domínios, Usuários do backoffice e Screening › Alertas e Usuários.
 * Só apresentação: quem valida e salva é a tela (e o banco, de novo). Erro do salvar: toast.error, como no
 * resto do backoffice; o painel continua aberto.
 *
 * Histórico:
 * - 25/12/2026: comentários nas funções que não tinham (v106). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** Bloco do corpo, com título em maiúsculas (mesmo cartão do "Habilitar financiamento"). */
export function FormSheetSection({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-3 rounded-none border border-border bg-card p-4 shadow-xs">
      <h4 className="flex items-center gap-1.5 border-b border-border pb-2 text-[11px] font-semibold uppercase tracking-wider text-foreground">
        {icon}
        {title}
      </h4>
      {children}
    </div>
  );
}

/**
 * Painel lateral do backoffice, usado nos cadastros e nos guias "Como cadastrar".
 * Rodapé, conforme o que a tela informa:
 * - `footer`: mostra esse conteúdo no lugar dos botões;
 * - `onSubmit`: "Cancelar" e o botão principal (`submitLabel`);
 * - nenhum dos dois: só "Fechar".
 * Enquanto salva (`saving`), os botões ficam desligados e o painel não fecha, nem clicando fora.
 */
export function FormSheet({
  open,
  onClose,
  section,
  title,
  description,
  children,
  saving,
  submitLabel = "Salvar",
  submitDisabled,
  onSubmit,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  /** Linha pequena acima do título (ex.: "Screening", "Segurança"). */
  section: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  saving?: boolean;
  submitLabel?: string;
  submitDisabled?: boolean;
  /** Sem onSubmit e sem footer: só o botão "Fechar". */
  onSubmit?: () => void;
  /** Rodapé próprio, no lugar de Cancelar + ação principal. */
  footer?: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <SheetContent side="right" className="flex w-full flex-col rounded-none border-l border-border bg-card p-0 sm:max-w-xl">
        <div className="shrink-0 border-b border-border bg-card p-6">
          <SheetHeader className="space-y-1 text-left">
            <span className="text-[11px] font-bold uppercase tracking-wider text-foreground">{section}</span>
            <SheetTitle className="page-header-title text-left text-[1.875rem] font-medium text-transparent">{title}</SheetTitle>
            {description ? (
              <SheetDescription className="text-xs">{description}</SheetDescription>
            ) : (
              <SheetDescription className="sr-only">{title}</SheetDescription>
            )}
          </SheetHeader>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6 text-xs">{children}</div>

        <div className="shrink-0 flex items-center gap-3 border-t border-border bg-card p-4 shadow-xs">
          {footer ?? (
            <>
              <Button variant="outline" className="h-10 flex-1 rounded-none text-xs font-bold" onClick={onClose} disabled={saving}>
                {onSubmit ? "Cancelar" : "Fechar"}
              </Button>
              {onSubmit && (
                <Button
                  className="cta-gradient h-10 flex-1 rounded-none border-0 text-xs font-bold text-white"
                  disabled={saving || submitDisabled}
                  onClick={onSubmit}
                >
                  {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {submitLabel}
                </Button>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
