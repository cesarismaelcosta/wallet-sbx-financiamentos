/**
 * @fileoverview Componente: RelatoriosPage (Página de Relatórios do Backoffice)
 * @path src/routes/backoffice.reports.lazy.tsx
 * @route /backoffice/reports
 *
 * Cada cartão abre o relatório na própria tela: Falhas (src/features/reports/FailuresReport.tsx),
 * Funil (src/features/reports/FunnelReport.tsx), Geolocalização (src/features/reports/GeolocationReport.tsx),
 * Notificações (src/features/reports/NotificationsReport.tsx) e Publicações
 * (src/features/reports/PublicationsReport.tsx), em ordem alfabética. Só entra cartão de relatório que existe.
 *
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO ARQUITETURA: ZERO-RADIUS & NEUTRAL PURITY
 * =========================================================================
 * [ATUALIZAÇÃO DE DESIGN SYSTEM]:
 * 1. Zero-Radius: Remoção absoluta de cantos arredondados nos cards, badges,
 *    ícones e botões. Adoção total do `rounded-none`.
 * 2. Neutral Purity: Extinção de referências a cores de marca ou vars globais
 *    (`primary`, `accent`, `muted-foreground`). Transição para a paleta
 *    estrita de `neutral-900` a `neutral-50`.
 * 3. Interactions: Hover states repensados para contrastes institucionais
 *    (ex: ícone inverte de fundo cinza para fundo preto).
 * =========================================================================
 *
 * [BANCO] Nenhuma RPC é chamada aqui. O SQL de cada relatório está no comentário do arquivo dele: FailuresReport.tsx, FunnelReport.tsx,
 * GeolocationReport.tsx, NotificationsReport.tsx e PublicationsReport.tsx.
 *
 * Histórico:
 * - 01/01/2027: cartão Origem passa a se chamar Geolocalização, entre Funil e Notificações (ordem alfabética).
 * - 01/01/2027: cartão Origem (ícone de localização das ofertas), entre Notificações e Publicações; antes era a tela Origem do
 *   menu Segurança.
 * - 31/12/2026: cartão Falhas, o primeiro (v217).
 * - 30/12/2026: cartão Notificações, entre Funil e Publicações (v202).
 * - 25/12/2026: caminho do arquivo no cabeçalho (v114). Nada muda no funcionamento.
 * - 25/12/2026: SQL da RPC de Publicações passa para PublicationsReport.tsx, que a chama (v104).
 * - 25/12/2026: cartão Funil, antes de Publicações (v97); RPC do Funil documentada em
 *   src/features/reports/FunnelReport.tsx; comentários passam a citar o baseline (supabase/migrations/20261217210000_baseline.sql), versão única do banco, no lugar das migrations apagadas (v95).
 */

import { useState } from "react";
import { createLazyFileRoute } from "@tanstack/react-router";
import { ArrowRight, Filter, Mail, MapPin, Tags, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FailuresReport } from "@/features/reports/FailuresReport";
import { FunnelReport } from "@/features/reports/FunnelReport";
import { NotificationsReport } from "@/features/reports/NotificationsReport";
import { GeolocationReport } from "@/features/reports/GeolocationReport";
import { PublicationsReport } from "@/features/reports/PublicationsReport";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";

export const Route = createLazyFileRoute("/backoffice/reports")({
  component: RelatoriosPage,
});

type Report = "failures" | "funnel" | "geolocation" | "notifications" | "publications";
const REPORTS: { key: Report; icon: LucideIcon; title: string; text: string }[] = [
  { key: "failures", icon: TriangleAlert, title: "Falhas", text: "O que deu errado e por quê, por área do sistema." },
  { key: "funnel", icon: Filter, title: "Funil", text: "Da visita ao resultado, por grupo de produto." },
  { key: "geolocation", icon: MapPin, title: "Geolocalização", text: "De onde vêm as visitas ao site, por país, UF e município." },
  { key: "notifications", icon: Mail, title: "Notificações", text: "E-mails enviados e com erro, por tipo." },
  { key: "publications", icon: Tags, title: "Publicações", text: "Ofertas e eventos com financiamento no ar e com simulação." },
];

function RelatoriosPage() {
  const [open, setOpen] = useState<Report | null>(null);
  if (open === "failures") return <FailuresReport onBack={() => setOpen(null)} />;
  if (open === "funnel") return <FunnelReport onBack={() => setOpen(null)} />;
  if (open === "notifications") return <NotificationsReport onBack={() => setOpen(null)} />;
  if (open === "geolocation") return <GeolocationReport onBack={() => setOpen(null)} />;
  if (open === "publications") return <PublicationsReport onBack={() => setOpen(null)} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-header-title">Relatórios</h1>
        <p className="text-sm text-muted-foreground">Exporte os principais indicadores da sua operação de serviços e produtos financeiros.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {REPORTS.map((report) => (
          <div key={report.key} className="group rounded-none border border-border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-muted-foreground hover:shadow-sm">
            <GradientIcon icon={report.icon} size={24} />
            <h3 className="mt-4 text-sm font-medium text-foreground">{report.title}</h3>
            <p className="mt-1 text-xs text-muted-foreground leading-relaxed">{report.text}</p>
            <div className="mt-5 flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setOpen(report.key)}
                className="group/view rounded-none border-border text-foreground font-medium shadow-xs text-xs h-8 hover:bg-primary hover:text-primary-foreground hover:border-primary"
              >
                Visualizar
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover/view:translate-x-1" strokeWidth={1.25} />
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
