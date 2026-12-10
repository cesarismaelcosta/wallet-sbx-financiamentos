/**
 * @fileoverview Screening — buscas e filtros (configuração)
 * @path src/routes/backoffice_.screening.config.lazy.tsx
 *
 * Por busca (Carros, Caminhões, Imóveis…):
 * - filtros e alertas: filtro da API de ofertas, palavra de financiamento (lote com ela = Habilitado),
 *   idade máxima do veículo (anos, pelo ano de fabricação), subcategorias aceitas (vazio = todas), termos de alerta na descrição, distância
 *   máxima da capital da UF (alerta), tabela FIPE (20261206140000), valor mínimo em % da FIPE (corte) e
 *   se a busca está ativa;
 * - agentes de vendas liberados (código e nome do manager na Superbid; só lotes deles entram);
 * - vendedores bloqueados (código, nome e motivo; lotes deles nunca entram).
 *
 * Todos os perfis veem; só admin do Screening altera (as funções do banco conferem de novo).
 * Ao salvar busca, agente ou vendedor, o banco recalcula na hora os lotes já gravados
 * (Pré-selecionado ⇄ Fora dos filtros), sem nova busca na Superbid.
 * "Busca na Superbid" (`SearchPanel.tsx`) no cabeçalho, como nas demais telas.
 * Banco: get_screening_config, save_screening_search, save_screening_manager,
 * save_screening_blocked_seller (ver `src/features/screening/screening-api.ts`).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Save, ToggleLeft, ToggleRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useScreeningAuth } from "@/integrations/auth/ScreeningAuthContext";
import {
  fetchScreeningConfig,
  formatDateTime,
  saveScreeningBlockedSeller,
  saveScreeningManager,
  saveScreeningSearch,
  type ScreeningConfig,
  type ScreeningSearch,
} from "@/features/screening/screening-api";
import { ScreeningSearchButton } from "@/features/screening/SearchPanel";
import { SkeletonLines } from "@/features/screening/ScreeningOfferRow";

export const Route = createLazyFileRoute("/backoffice_/screening/config")({
  component: ScreeningConfigPage,
});

const inputClass = "h-9 rounded-none border-border text-xs focus-visible:ring-1 focus-visible:ring-foreground";
const labelClass = "text-[10px] font-semibold uppercase tracking-wider text-muted-foreground";
const headerClass = "border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground";

function ScreeningConfigPage() {
  const { screeningUser } = useScreeningAuth();
  const isAdmin = screeningUser?.role === "admin";
  const [config, setConfig] = useState<ScreeningConfig | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState(() => Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await fetchScreeningConfig();
      setConfig(result);
      setLoadedAt(Date.now());
      setSelectedId((current) => current ?? result.searches[0]?.id ?? null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const search = config?.searches.find((s) => s.id === selectedId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Buscas e filtros</h1>
          <p className="text-sm text-muted-foreground">
            {isAdmin ? "Filtros, alertas, agentes liberados e vendedores bloqueados de cada busca." : "Somente leitura: alterações são feitas por um administrador do Screening."}
          </p>
        </div>
        <ScreeningSearchButton loadedAt={loadedAt} onReload={() => void load()} />
      </div>

      {loading && !config ? (
        <div className="space-y-4 rounded-none border border-border bg-card p-6"><SkeletonLines lines={8} /></div>
      ) : (
        <>
          {/* Buscas */}
          <div className="flex flex-wrap gap-1 border-b border-border">
            {config?.searches.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedId(s.id)}
                className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-xs transition-colors ${
                  s.id === selectedId ? "border-brand-accent font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {s.name} {!s.is_active && <span className="text-muted-foreground">(inativa)</span>}
              </button>
            ))}
          </div>

          {search && (
            <>
              <SearchForm key={`${search.id}:${search.updated_at}`} search={search} isAdmin={isAdmin} onSaved={load} />
              <ManagersSection key={`m:${search.id}`} search={search} isAdmin={isAdmin} onSaved={load} />
              <BlockedSellersSection key={`b:${search.id}`} search={search} isAdmin={isAdmin} onSaved={load} />
            </>
          )}

        </>
      )}
    </div>
  );
}

// =========================================================================
// FILTROS E ALERTAS DA BUSCA
// =========================================================================

/** Lista "a, b; c" ou uma por linha → itens sem vazios. */
const splitList = (text: string) => text.split(/[\n,;]+/).map((v) => v.trim()).filter(Boolean);

function SearchForm({ search, isAdmin, onSaved }: { search: ScreeningSearch; isAdmin: boolean; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(search.name);
  const [offerFilter, setOfferFilter] = useState(search.offer_filter);
  const [maxAge, setMaxAge] = useState(search.max_age_years?.toString() ?? "");
  const [maxKm, setMaxKm] = useState(search.max_mileage_km?.toString() ?? "");
  const [minValue, setMinValue] = useState(search.min_offer_value?.toString() ?? "");
  // % mínimo da FIPE: só carros e caminhões (FIPE gravada pelo motor e pelo "Consultar FIPE")
  const [minFipe, setMinFipe] = useState(search.min_fipe_percent?.toString().replace(".", ",") ?? "");
  // Tabela FIPE da busca: definida = consulta a FIPE e só aprova com FIPE encontrada
  const [fipeType, setFipeType] = useState<string>(search.fipe_vehicle_type ?? "");
  const [maxDamaged, setMaxDamaged] = useState(search.max_damaged_items?.toString() ?? "");
  const [badEngine, setBadEngine] = useState(!!search.exclude_bad_engine);
  const [subcategories, setSubcategories] = useState(search.allowed_subcategory_ids.join(", "));
  // Canal do evento (20261208100000): aceitos (vazio = qualquer) e se evento sem canal passa
  const [channels, setChannels] = useState((search.allowed_channel_ids ?? []).join(", "));
  const [noChannel, setNoChannel] = useState(search.allow_no_channel ?? true);
  const [terms, setTerms] = useState(search.alert_terms.join("\n"));
  const [exclusionTerms, setExclusionTerms] = useState((search.exclusion_terms ?? []).join("\n"));
  const [distance, setDistance] = useState(search.max_capital_distance_km?.toString() ?? "");
  const [active, setActive] = useState(search.is_active);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const subcategoryIds = splitList(subcategories);
    if (subcategoryIds.some((v) => !/^\d+$/.test(v))) return toast.error("Subcategorias: só códigos numéricos.");
    const channelIds = splitList(channels);
    if (channelIds.some((v) => !/^\d{1,3}$/.test(v))) return toast.error("Canais: só códigos numéricos (1 Corporativo, 3 Judicial, 4 PME, 5 GOV).");
    if (maxAge && !/^\d{1,2}$/.test(maxAge)) return toast.error("Idade máxima: número de anos (1 a 99).");
    if (distance && !/^\d+$/.test(distance)) return toast.error("Distância: número inteiro de km.");
    const fipePercent = minFipe.trim().replace(",", ".");
    if (fipePercent && !(/^\d{1,3}(\.\d{1,2})?$/.test(fipePercent) && Number(fipePercent) > 0 && Number(fipePercent) <= 100)) {
      return toast.error("% mínimo da FIPE: de 1 a 100.");
    }
    setSaving(true);
    try {
      await saveScreeningSearch({
        id: search.id,
        name: name.trim(),
        offer_filter: offerFilter.trim(),
        max_age_years: maxAge,
        max_mileage_km: maxKm.replace(/\D/g, ""),
        min_offer_value: minValue.replace(/\./g, "").replace(",", "."),
        fipe_vehicle_type: fipeType,
        min_fipe_percent: fipePercent,
        max_damaged_items: maxDamaged,
        exclude_bad_engine: badEngine,
        allowed_subcategory_ids: subcategoryIds,
        allowed_channel_ids: channelIds,
        allow_no_channel: noChannel,
        alert_terms: splitList(terms),
        exclusion_terms: splitList(exclusionTerms),
        max_capital_distance_km: distance,
        is_active: active,
      });
      toast.success("Busca salva. Os lotes já gravados foram recalculados.");
      // Avisa o menu lateral (busca ativada/inativada ou renomeada)
      window.dispatchEvent(new Event("screening:searches-changed"));
      await onSaved();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-4 rounded-none border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Filtros e alertas</h2>
        <div className="flex items-center gap-2 text-xs">
          <Switch checked={active} onCheckedChange={setActive} disabled={!isAdmin} id="search-active" />
          <Label htmlFor="search-active" className="text-xs">{active ? "Busca ativa" : "Busca inativa"}</Label>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label className={labelClass}>Nome</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!isAdmin} className={inputClass} maxLength={80} />
        </div>
        <div className="space-y-1.5">
          <Label className={labelClass}>Palavra de financiamento (lote com ela = Habilitado) · da rota, só consulta</Label>
          {/* Só consulta: a palavra é configurada na rota (Backoffice › Rotas, offer_query_keyword) */}
          <Input
            value={search.financing_keyword ?? "Sem palavra na rota (a busca não marca Habilitados)"}
            readOnly
            disabled
            title="Configurada na rota, em Backoffice › Rotas"
            className={`${inputClass} cursor-default bg-muted text-muted-foreground`}
          />
        </div>
        <div className="space-y-1.5 md:col-span-2">
          <Label className={labelClass}>Filtro da API de ofertas</Label>
          <Input value={offerFilter} onChange={(e) => setOfferFilter(e.target.value)} disabled={!isAdmin} className={`${inputClass} font-mono`} maxLength={500} />
        </div>
        <div className="border-b border-border pb-1 pt-3 md:col-span-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-foreground">Filtros que retiram da lista</div>
          <div className="text-[11px] text-muted-foreground">O lote vai para Fora dos filtros, com o motivo em tag no card.</div>
        </div>
        <div className="space-y-1.5">
          <Label className={labelClass}>Subcategorias aceitas (códigos; vazio = todas)</Label>
          <Input value={subcategories} onChange={(e) => setSubcategories(e.target.value)} disabled={!isAdmin} className={inputClass} />
        </div>
        <div className="space-y-1.5">
          <Label className={labelClass}>Canais do evento aceitos (1 Corporativo, 3 Judicial, 4 PME, 5 GOV; vazio = todos)</Label>
          <Input value={channels} onChange={(e) => setChannels(e.target.value)} disabled={!isAdmin} className={inputClass} placeholder="Ex.: 1, 4" />
        </div>
        <div className="flex items-center gap-2 pt-5">
          <Switch checked={noChannel} onCheckedChange={setNoChannel} disabled={!isAdmin} id="search-no-channel" />
          <Label htmlFor="search-no-channel" className="text-xs text-foreground">Aceitar evento sem canal (ex.: Auto Arremate)</Label>
        </div>
        <div className="space-y-1.5">
          <Label className={labelClass}>Idade máxima em anos (pelo ano de fabricação; vazio = sem filtro)</Label>
          <Input value={maxAge} onChange={(e) => setMaxAge(e.target.value)} disabled={!isAdmin} className={inputClass} inputMode="numeric" maxLength={2} />
        </div>
        <div className="space-y-1.5">
          <Label className={labelClass}>Quilometragem máxima (pelo texto do lote; vazio = sem limite)</Label>
          <Input value={maxKm} onChange={(e) => setMaxKm(e.target.value)} disabled={!isAdmin} className={inputClass} inputMode="numeric" maxLength={9} />
        </div>
        <div className="space-y-1.5">
          <Label className={labelClass}>Valor mínimo em R$ (lance atual ou valor de venda; vazio = sem mínimo)</Label>
          <Input value={minValue} onChange={(e) => setMinValue(e.target.value)} disabled={!isAdmin} className={inputClass} inputMode="decimal" maxLength={12} />
        </div>
        <div className="space-y-1.5">
          <Label className={labelClass}>Tabela FIPE (definida = consulta a FIPE e só aprova com FIPE encontrada)</Label>
          <select value={fipeType} onChange={(e) => setFipeType(e.target.value)} disabled={!isAdmin} className={`${inputClass} w-full border border-input bg-background px-3`}>
            <option value="">Nenhuma</option>
            <option value="cars">Carros</option>
            <option value="trucks">Caminhões</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <Label className={labelClass}>Valor mínimo em % da FIPE (abaixo disso, Fora dos filtros; vazio = sem corte)</Label>
          <Input value={minFipe} onChange={(e) => setMinFipe(e.target.value)} disabled={!isAdmin} className={inputClass} inputMode="decimal" maxLength={6} placeholder="Ex.: 40" />
        </div>
        <div className="space-y-1.5">
          <Label className={labelClass}>Máximo de itens avariados no laudo (vazio = sem limite)</Label>
          <Input value={maxDamaged} onChange={(e) => setMaxDamaged(e.target.value)} disabled={!isAdmin} className={inputClass} inputMode="numeric" maxLength={3} />
        </div>
        <div className="flex items-center gap-2 pt-5">
          <Switch checked={badEngine} onCheckedChange={setBadEngine} disabled={!isAdmin} id="search-bad-engine" />
          <Label htmlFor="search-bad-engine" className="text-xs text-foreground">Tirar da lista motor desmontado, avariado, fundido ou que não funciona (laudo)</Label>
        </div>
        <div className="space-y-1.5">
          <Label className={labelClass}>Termos que tiram da lista: título ou descrição (um por linha)</Label>
          <Textarea value={exclusionTerms} onChange={(e) => setExclusionTerms(e.target.value)} disabled={!isAdmin} rows={4} className="rounded-none border-border text-xs focus-visible:ring-1 focus-visible:ring-foreground" />
        </div>
        <div className="border-b border-border pb-1 pt-3 md:col-span-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-foreground">Alertas (não retiram)</div>
          <div className="text-[11px] text-muted-foreground">Só avisam no card; o lote continua na lista.</div>
        </div>
        <div className="space-y-1.5">
          <Label className={labelClass}>Distância máxima da capital da UF, em km (alerta)</Label>
          <Input value={distance} onChange={(e) => setDistance(e.target.value)} disabled={!isAdmin} className={inputClass} inputMode="numeric" />
        </div>
        <div className="space-y-1.5">
          <Label className={labelClass}>Termos de alerta no título ou na descrição (um por linha)</Label>
          <Textarea value={terms} onChange={(e) => setTerms(e.target.value)} disabled={!isAdmin} rows={4} className="rounded-none border-border text-xs focus-visible:ring-1 focus-visible:ring-foreground" />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>Código: {search.search_key} · Alterado em {formatDateTime(search.updated_at)}{search.updated_by ? ` por ${search.updated_by}` : ""}</span>
        {isAdmin && (
          <Button size="sm" className="cta-gradient rounded-none border-0 text-xs text-white" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} Salvar busca
          </Button>
        )}
      </div>
    </section>
  );
}

// =========================================================================
// AGENTES LIBERADOS
// =========================================================================

function ManagersSection({ search, isAdmin, onSaved }: { search: ScreeningSearch; isAdmin: boolean; onSaved: () => Promise<void> }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const save = async (managerId: number, managerName: string | null, isActive: boolean, key: string) => {
    setBusy(key);
    try {
      await saveScreeningManager(search.id, managerId, managerName, isActive);
      toast.success(`${isActive ? "Agente liberado" : "Agente desligado"}. Os lotes já gravados foram recalculados.`);
      if (key === "new") { setCode(""); setName(""); }
      await onSaved();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const add = () => {
    if (!/^\d+$/.test(code.trim())) return toast.error("Informe o código do agente (número).");
    void save(Number(code.trim()), name.trim() || null, true, "new");
  };

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-foreground">Agentes de vendas liberados</h2>
      <p className="text-[11px] text-muted-foreground">Só lotes de agente liberado entram na pré-seleção. Sem agente liberado, a busca não pré-seleciona nada.</p>
      <div className="overflow-x-auto rounded-none border border-border bg-card shadow-xs">
        <table className="w-full text-xs">
          <thead>
            <tr className={headerClass}>
              <th className="px-3 py-2.5">Código</th>
              <th className="px-3 py-2.5">Agente</th>
              <th className="px-3 py-2.5">Situação</th>
              <th className="px-3 py-2.5">Alterado</th>
              <th className="w-32 px-3 py-2.5 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {search.managers.length === 0 ? (
              <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">Nenhum agente liberado.</td></tr>
            ) : search.managers.map((m) => (
              <tr key={m.id} className="border-b border-border hover:bg-muted">
                <td className="px-3 py-2.5 font-mono">{m.manager_id}</td>
                <td className="px-3 py-2.5 font-medium text-foreground">{m.manager_name || "—"}</td>
                <td className="px-3 py-2.5">{m.is_active ? <span className="text-success">Liberado</span> : <span className="text-muted-foreground">Desligado</span>}</td>
                <td className="px-3 py-2.5 text-muted-foreground">{formatDateTime(m.updated_at)}{m.updated_by ? ` · ${m.updated_by}` : ""}</td>
                <td className="px-3 py-2.5 text-right">
                  {isAdmin && (
                    <Button variant="ghost" size="sm" className="h-7 rounded-none px-2 text-xs" disabled={busy === m.id}
                      onClick={() => void save(m.manager_id, m.manager_name, !m.is_active, m.id)}>
                      {m.is_active ? <><ToggleLeft className="mr-1 h-4 w-4 text-destructive" /> Desligar</> : <><ToggleRight className="mr-1 h-4 w-4 text-success" /> Liberar</>}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {isAdmin && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1"><Label className={labelClass}>Código do agente</Label><Input value={code} onChange={(e) => setCode(e.target.value)} className={`${inputClass} w-36`} inputMode="numeric" /></div>
          <div className="space-y-1"><Label className={labelClass}>Nome do agente</Label><Input value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} w-64`} maxLength={200} /></div>
          <Button variant="outline" size="sm" className="h-9 rounded-none text-xs" onClick={add} disabled={busy === "new"}>
            {busy === "new" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />} Liberar agente
          </Button>
        </div>
      )}
    </section>
  );
}

// =========================================================================
// VENDEDORES BLOQUEADOS
// =========================================================================

function BlockedSellersSection({ search, isAdmin, onSaved }: { search: ScreeningSearch; isAdmin: boolean; onSaved: () => Promise<void> }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const save = async (sellerId: string, sellerName: string | null, sellerReason: string | null, isActive: boolean, key: string) => {
    setBusy(key);
    try {
      await saveScreeningBlockedSeller(search.id, sellerId, sellerName, sellerReason, isActive);
      toast.success(`${isActive ? "Vendedor bloqueado" : "Vendedor desbloqueado"}. Os lotes já gravados foram recalculados.`);
      if (key === "new") { setCode(""); setName(""); setReason(""); }
      await onSaved();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const add = () => {
    if (!code.trim()) return toast.error("Informe o código do vendedor.");
    if (!reason.trim()) return toast.error("Informe o motivo do bloqueio.");
    void save(code.trim(), name.trim() || null, reason.trim(), true, "new");
  };

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-foreground">Vendedores bloqueados</h2>
      <p className="text-[11px] text-muted-foreground">Lotes de vendedor bloqueado nunca entram na pré-seleção.</p>
      <div className="overflow-x-auto rounded-none border border-border bg-card shadow-xs">
        <table className="w-full text-xs">
          <thead>
            <tr className={headerClass}>
              <th className="px-3 py-2.5">Código</th>
              <th className="px-3 py-2.5">Vendedor</th>
              <th className="px-3 py-2.5">Motivo</th>
              <th className="px-3 py-2.5">Situação</th>
              <th className="w-36 px-3 py-2.5 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {search.blocked_sellers.length === 0 ? (
              <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">Nenhum vendedor bloqueado.</td></tr>
            ) : search.blocked_sellers.map((b) => (
              <tr key={b.id} className="border-b border-border hover:bg-muted">
                <td className="px-3 py-2.5 font-mono">{b.seller_id}</td>
                <td className="px-3 py-2.5 font-medium text-foreground">{b.seller_name || "—"}</td>
                <td className="px-3 py-2.5 text-muted-foreground">{b.reason}</td>
                <td className="px-3 py-2.5">{b.is_active ? <span className="text-destructive">Bloqueado</span> : <span className="text-muted-foreground">Desbloqueado</span>}</td>
                <td className="px-3 py-2.5 text-right">
                  {isAdmin && (
                    <Button variant="ghost" size="sm" className="h-7 rounded-none px-2 text-xs" disabled={busy === b.id}
                      onClick={() => void save(b.seller_id, b.seller_name, null, !b.is_active, b.id)}>
                      {b.is_active ? <><ToggleRight className="mr-1 h-4 w-4 text-success" /> Desbloquear</> : <><ToggleLeft className="mr-1 h-4 w-4 text-destructive" /> Bloquear</>}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {isAdmin && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1"><Label className={labelClass}>Código do vendedor</Label><Input value={code} onChange={(e) => setCode(e.target.value)} className={`${inputClass} w-36`} maxLength={50} /></div>
          <div className="space-y-1"><Label className={labelClass}>Nome do vendedor</Label><Input value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} w-56`} maxLength={200} /></div>
          <div className="space-y-1"><Label className={labelClass}>Motivo *</Label><Input value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputClass} w-72`} maxLength={500} /></div>
          <Button variant="outline" size="sm" className="h-9 rounded-none text-xs" onClick={add} disabled={busy === "new"}>
            {busy === "new" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />} Bloquear vendedor
          </Button>
        </div>
      )}
    </section>
  );
}
