/**
 * @fileoverview Componente: GeolocationCharts (gráficos do relatório Geolocalização do backoffice)
 * @path src/features/financial-hub/components/shared/renderes/ChartsGeolocation.tsx
 *
 * Três gráficos diários das visitas ao site, um embaixo do outro: País, UF e Município.
 *
 * Regras:
 * 1. Uma barra por dia do período, empilhada por localização, com o total do dia em cima.
 * 2. Pareto 70/30: as localizações entram da maior para a menor, pelo total do período, até somarem
 *    70% das visitas (a que atinge ou passa os 70% ainda entra com cor própria). O resto fica
 *    junto em "Outros", no alto da barra. A divisão é a mesma em todos os dias.
 * 3. "Não identificado" (visita sem localização) conta como qualquer outra localização.
 *
 * Visual igual ao ChartsTraffic: cartões de canto reto e cores do tema. Carregado só quando
 * a tela abre (lazy), para o Recharts ficar fora do pacote inicial.
 *
 * Histórico:
 * - 01/01/2027: nome Geolocalização (antes ChartsOrigin, da tela Origem): arquivo, componente e textos; "origem" passa a ser
 *   "localização", porque Origem agora é o filtro Todas, Superbid ou Nossa página.
 * - 01/01/2027: ponta de cima da pilha arredondada (`BarStack radius={[4, 4, 0, 0]}`), no padrão dos gráficos dos relatórios.
 * - 25/12/2026: comentários nas funções que não tinham (v106). Nada muda na tela.
 * - 23/12/2026: criado junto com a tela /backoffice/origin. Ordem das cores ajustada para o tema
 *   escuro.
 */

import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Bar, BarStack, CartesianGrid, ComposedChart, LabelList, Line, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

/** Parte das visitas com cor própria; o resto vai para "Outros". */
const PARETO_SHARE = 0.7;
const OTHERS_LABEL = "Outros";

// Tokens do tema (adaptam claro/escuro), numa ordem em que as cores vizinhas se separam bem nos
// dois temas (no escuro, chart-1 e chart-2 são quase iguais). Com mais de 5 localizações, as cores se
// repetem mais claras.
const colorOrder = [1, 3, 5, 2, 4];
const seriesColors = colorOrder.map((index) => `hsl(var(--chart-${index}))`);
const repeatedColors = colorOrder.map((index) => `hsl(var(--chart-${index}) / 0.5)`);
const othersColor = "hsl(var(--muted-foreground) / 0.4)";

/**
 * Cor da localização pela posição na barra (0 = a maior). As 5 primeiras usam as cores do tema; da 6ª em diante,
 * as mesmas 5 voltam mais claras.
 */
const colorAt = (index: number) =>
  (index < seriesColors.length ? seriesColors : repeatedColors)[index % seriesColors.length];

/** Localização com o total do período e as visitas de cada dia (na ordem de `days`). */
export type LocationSeries = { name: string; total: number; dayCounts: number[] };

/** Um gráfico: título, localizações da maior para a menor e, em UF e Município, a escolha. */
export type LocationChart = { title: string; series: LocationSeries[]; filter?: ReactNode };

/** Separa as localizações que somam 70% (regra 2) e junta o resto em "Outros". */
function buildPareto(series: LocationSeries[]) {
  const total = series.reduce((sum, item) => sum + item.total, 0);
  const own: LocationSeries[] = [];
  let accumulated = 0;
  for (const item of series) {
    if (accumulated >= total * PARETO_SHARE) break;
    accumulated += item.total;
    own.push(item);
  }
  const stacks = own.map((item, index) => ({
    ...item,
    key: `location${index}`,
    color: colorAt(index),
  }));

  const rest = series.slice(own.length);
  if (rest.length > 0) {
    stacks.push({
      key: "others",
      name: OTHERS_LABEL,
      color: othersColor,
      total: total - accumulated,
      dayCounts: rest[0].dayCounts.map((_, day) =>
        rest.reduce((sum, item) => sum + item.dayCounts[day], 0),
      ),
    });
  }
  return stacks;
}

/**
 * Desenha um cartão por item de `charts` (País, UF e Município), um embaixo do outro.
 * Recebe os números já somados pelo relatório Geolocalização; aqui só separa os 70% e "Outros" (buildPareto) e monta as barras.
 * Todos os gráficos usam os mesmos `days`; `dayCounts` de cada localização segue essa ordem.
 */
export default function GeolocationCharts({
  loading,
  charts,
  days,
  periodLabel,
}: {
  loading: boolean;
  charts: LocationChart[];
  /** Dias do período, já formatados (dd/mm). */
  days: string[];
  periodLabel: string;
}) {
  return (
    <div className="space-y-6">
      {charts.map((chart) => {
        const stacks = buildPareto(chart.series);
        const config: ChartConfig = { total: { label: "Total", color: "hsl(var(--foreground))" } };
        for (const stack of stacks) config[stack.key] = { label: stack.name, color: stack.color };

        const points = days.map((day, index) => {
          const point: Record<string, string | number> = { day, total: 0 };
          let total = 0;
          for (const stack of stacks) {
            point[stack.key] = stack.dayCounts[index];
            total += stack.dayCounts[index];
          }
          point.total = total;
          return point;
        });

        return (
          <div
            key={chart.title}
            className="rounded-none border border-border bg-card p-5 shadow-sm"
          >
            <div className="mb-4 flex min-h-10 items-start justify-between gap-3">
              <div>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-card-foreground">
                  {chart.title}
                </h3>
                <p className="text-xs text-muted-foreground font-medium mt-1">{periodLabel}</p>
              </div>
              {chart.filter}
            </div>

            {loading ? (
              <div className="h-[240px] flex items-center justify-center text-muted-foreground font-medium">
                <Loader2 className="h-4 w-4 animate-spin mr-2 text-foreground" />
                Carregando...
              </div>
            ) : stacks.length === 0 ? (
              <p className="h-[240px] text-sm text-muted-foreground font-medium text-center pt-10">
                Nenhum dado no período.
              </p>
            ) : (
              <ChartContainer config={config} className="h-[264px] w-full min-w-0">
                <ComposedChart data={points} margin={{ top: 24, right: 0, left: 0, bottom: 0 }}>
                  <CartesianGrid
                    vertical={false}
                    strokeDasharray="3 3"
                    stroke="hsl(var(--border))"
                  />
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                    interval="preserveStartEnd"
                  />
                  <YAxis hide />
                  <ChartTooltip
                    cursor={{ fill: "hsl(var(--muted))", opacity: 0.8 }}
                    content={
                      <ChartTooltipContent className="min-w-48 rounded-none shadow-md border-border" />
                    }
                  />
                  {/* itemSorter null: mantém a ordem das barras (o padrão é alfabético). */}
                  <ChartLegend
                    itemSorter={null}
                    content={<ChartLegendContent className="flex-wrap gap-y-1" />}
                  />
                  {/* Pilha com a ponta de cima arredondada, como nos gráficos dos relatórios (`report-ui.tsx`) */}
                  <BarStack radius={[4, 4, 0, 0]}>
                    {stacks.map((stack) => (
                      <Bar
                        key={stack.key}
                        dataKey={stack.key}
                        fill={stack.color}
                        isAnimationActive={false}
                      />
                    ))}
                  </BarStack>
                  {/* Linha invisível: só para escrever o total em cima da barra e no detalhe do dia. */}
                  <Line
                    dataKey="total"
                    stroke="none"
                    legendType="none"
                    dot={false}
                    activeDot={false}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="total"
                      position="top"
                      offset={6}
                      className="fill-foreground"
                      fontSize={11}
                      fontWeight={700}
                      formatter={(value: unknown) => (Number(value) > 0 ? (value as number) : "")}
                    />
                  </Line>
                </ComposedChart>
              </ChartContainer>
            )}
          </div>
        );
      })}
    </div>
  );
}
