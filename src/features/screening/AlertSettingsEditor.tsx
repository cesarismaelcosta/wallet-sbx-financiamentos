/**
 * @fileoverview Screening — editor de envio do e-mail diário (dias, buscas e alertas)
 * @path src/features/screening/AlertSettingsEditor.tsx
 *
 * Usado na tela Backoffice › Screening › Alertas [25/12/2026: saiu da tela Usuários]. Edita:
 * - dias de envio (ISO 1 = seg … 7 = dom; pelo menos 1). O aviso de falha sai todo dia;
 * - buscas ("Todas" = search_ids vazio; desmarcando "Todas", começa com todas marcadas e, se a
 *   última for desmarcada, volta para "Todas");
 * - 8 alertas: 6 de lote, cada um com um seletor ("Não enviar", "Só a quantidade" ou "Com fotos" 5/10/20/30/todos),
 *   e 2 avisos (só liga/desliga).
 * Só monta o valor; quem salva é a tela (save_screening_recipient), e o banco
 * valida de novo (screening_valid_email_alerts, invalid_days, invalid_searches).
 *
 * Histórico:
 * - 25/12/2026: comentários nas funções que não tinham (v106). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  ALERT_KEYS,
  ALERT_LABELS,
  ALERT_LIMITS,
  ALERT_NOTICE_KEYS,
  formatDateTime,
  WEEKDAY_LABELS,
  WEEKDAYS,
  type ScreeningAlertKey,
  type ScreeningAlertLimit,
  type ScreeningAlertSetting,
  type ScreeningSearchOption,
  type ScreeningSendSettings,
  type ScreeningWeekday,
} from "@/features/screening/screening-api";

/** Explicação dos avisos (só liga/desliga). */
const NOTICE_HELP: Partial<Record<ScreeningAlertKey, string>> = {
  run_failed: "Sai todo dia em que a busca agendada falhar, mesmo fora dos dias marcados.",
  run_no_changes: "Sai no lugar do resumo quando não há nada novo nem pré-selecionado aberto.",
};

/** Opção do seletor de um alerta de lote: off, total, 5|10|20|30 ou all. */
function lotChoice(s: ScreeningAlertSetting | undefined): string {
  if (!s) return "off";
  if (s.format === "total") return "total";
  return String(s.limit ?? 10);
}

/** Valor gravado para a opção escolhida (null = alerta desligado). */
function choiceSetting(c: string): ScreeningAlertSetting | null {
  if (c === "off") return null;
  if (c === "total") return { format: "total" };
  return { format: "cards", limit: (c === "all" ? "all" : Number(c)) as ScreeningAlertLimit };
}

/** Problema que impede salvar (o banco também recusa); null = ok. */
export function sendSettingsError(value: ScreeningSendSettings): string | null {
  if (!value.send_days.length) return "Escolha pelo menos um dia de envio.";
  return null;
}

/** Classes de CSS dos botões de dia da semana: azul quando o dia está marcado (`on`), contorno quando não está. */
const chip = (on: boolean) =>
  `h-7 min-w-10 cursor-pointer rounded-none border px-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
    on ? "border-[#2246A7] bg-[#2246A7] text-white" : "border-border bg-card text-foreground hover:border-foreground"
  }`;

/**
 * Editor do e-mail diário de um destinatário: dias de envio, buscas e alertas (regras no cabeçalho).
 * Não guarda nem salva nada: cada mudança devolve o valor inteiro em `onChange`, e quem salva é a tela Alertas.
 * Sem nenhum dia marcado, mostra o erro; quem impede de salvar é a tela, com `sendSettingsError`.
 */
export function AlertSettingsEditor({ value, searches, onChange, disabled, lastSentAt }: {
  value: ScreeningSendSettings;
  searches: ScreeningSearchOption[];
  onChange: (next: ScreeningSendSettings) => void;
  disabled?: boolean;
  /** Último envio (só leitura); undefined = não mostra a linha (cadastro novo). */
  lastSentAt?: string | null;
}) {
  const days = value.send_days;
  const setDays = (next: ScreeningWeekday[]) => onChange({ ...value, send_days: [...new Set(next)].sort() as ScreeningWeekday[] });
  const toggleDay = (d: ScreeningWeekday) => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d]);

  const allSearches = value.search_ids.length === 0;
  // Desmarcar "Todas" começa com todas as buscas marcadas (a pessoa tira as que não quer)
  const setAllSearches = (all: boolean) => onChange({ ...value, search_ids: all ? [] : searches.map((s) => s.id) });
  const toggleSearch = (id: string) => {
    const next = value.search_ids.includes(id) ? value.search_ids.filter((x) => x !== id) : [...value.search_ids, id];
    // Não deixa ficar sem nenhuma busca: a última desmarcada volta para "Todas"
    onChange({ ...value, search_ids: next });
  };

  const setAlert = (key: ScreeningAlertKey, setting: ScreeningAlertSetting | null) => {
    const next = { ...value.email_alerts };
    if (setting) next[key] = setting;
    else delete next[key];
    onChange({ ...value, email_alerts: next });
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Dias de envio */}
      <fieldset className="space-y-1.5">
        <legend className="mb-1.5 text-xs font-medium text-foreground">Dias de envio</legend>
        <div className="flex flex-wrap items-center gap-1">
          {WEEKDAYS.map((d) => (
            <button key={d} type="button" disabled={disabled} aria-pressed={days.includes(d)} className={chip(days.includes(d))} onClick={() => toggleDay(d)}>
              {WEEKDAY_LABELS[d]}
            </button>
          ))}
          <span className="mx-1 h-4 w-px bg-border" />
          <button type="button" disabled={disabled} className="cursor-pointer text-[11px] text-[#2246A7] hover:underline disabled:cursor-not-allowed" onClick={() => setDays([1, 2, 3, 4, 5])}>Seg a sex</button>
          <button type="button" disabled={disabled} className="ml-2 cursor-pointer text-[11px] text-[#2246A7] hover:underline disabled:cursor-not-allowed" onClick={() => setDays(WEEKDAYS)}>Todos</button>
        </div>
        {!days.length && <p className="text-[11px] text-destructive">Escolha pelo menos um dia.</p>}
        <p className="text-[11px] text-muted-foreground">O aviso de busca com falha sai todo dia, para quem tiver esse alerta ligado.</p>
      </fieldset>

      {/* Buscas */}
      <fieldset className="space-y-1.5">
        <legend className="mb-1.5 text-xs font-medium text-foreground">Buscas</legend>
        <Label className="flex cursor-pointer items-center gap-2 text-xs font-normal text-foreground">
          <Checkbox checked={allSearches} disabled={disabled} onCheckedChange={(c) => setAllSearches(!!c)} />
          Todas
        </Label>
        {!allSearches && (
          <div className="ml-6 space-y-1">
            {searches.map((s) => (
              <Label key={s.id} className="flex cursor-pointer items-center gap-2 text-xs font-normal text-foreground">
                <Checkbox checked={value.search_ids.includes(s.id)} disabled={disabled} onCheckedChange={() => toggleSearch(s.id)} />
                {s.name}{!s.is_active && <span className="text-muted-foreground">(inativa)</span>}
              </Label>
            ))}
          </div>
        )}
      </fieldset>

      {/* Alertas */}
      <fieldset className="space-y-1">
        <legend className="mb-1.5 text-xs font-medium text-foreground">Alertas</legend>
        {ALERT_KEYS.map((key) => {
          const setting = value.email_alerts[key];
          const on = !!setting;
          const notice = ALERT_NOTICE_KEYS.includes(key);
          return (
            <div key={key} className="flex min-h-9 flex-wrap items-center gap-2 border-b border-border py-1 last:border-b-0">
              {notice ? (
                <Label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-xs font-normal text-foreground">
                  <Switch checked={on} disabled={disabled} onCheckedChange={(c) => setAlert(key, c ? {} : null)} />
                  <span className="min-w-0">
                    <span className="block">{ALERT_LABELS[key]}</span>
                    <span className="block text-[11px] text-muted-foreground">{NOTICE_HELP[key]}</span>
                  </span>
                </Label>
              ) : (
                <>
                  <span className={`min-w-0 flex-1 text-xs ${on ? "text-foreground" : "text-muted-foreground"}`}>{ALERT_LABELS[key]}</span>
                  <Select
                    value={lotChoice(setting)}
                    disabled={disabled}
                    onValueChange={(c) => setAlert(key, choiceSetting(c))}
                  >
                    <SelectTrigger className="h-8 w-36 rounded-none border-border text-[11px]" aria-label={`Envio de ${ALERT_LABELS[key]}`}><SelectValue /></SelectTrigger>
                    <SelectContent className="rounded-none">
                      <SelectItem value="off" className="text-xs">Não enviar</SelectItem>
                      <SelectItem value="total" className="text-xs">Só a quantidade</SelectItem>
                      {ALERT_LIMITS.map((l) => <SelectItem key={l} value={String(l)} className="text-xs">Com fotos: {l}</SelectItem>)}
                      <SelectItem value="all" className="text-xs">Com fotos: todos</SelectItem>
                    </SelectContent>
                  </Select>
                </>
              )}
            </div>
          );
        })}
      </fieldset>

      {lastSentAt !== undefined && (
        <p className="text-[11px] text-muted-foreground">
          Último envio: {lastSentAt ? formatDateTime(lastSentAt) : "Ainda não recebeu"}
        </p>
      )}
    </div>
  );
}
