import { useQueries, useQuery } from '@tanstack/react-query';
import { Filter, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  formatScore,
  LevelBadge,
  ScoreBar,
  ScoreValue,
  STATUS_DOT,
  StatusBadge,
  StrengthBadge,
} from '../../components/compliance';
import { Badge } from '../../components/ui/badge';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { api } from '../../lib/api';
import { cn } from '../../lib/utils';
import { ControlDrawer } from './ControlDrawer';
import {
  STATUS_LABELS,
  type Compliance,
  type MappingRow,
  type MappingStrength,
  type MatrixControl,
  type MatrixRequirement,
  type ScopeEntry,
} from './types';

const orgApi = <T,>(path: string) => api<T>(path, { tenant: false });

/** Ligação inversa (vista do pivô): requisito de outro referencial suportado por um controlo ISO. */
interface ReverseLink {
  framework: string;
  code: string;
  title: string;
  strength: MappingStrength;
}

/**
 * Matriz de rastreabilidade cruzada (secções 4.1 e 6.3): requisitos do referencial à esquerda, controlos ISO 27001
 * à direita. Passar o rato (ou focar) um requisito ilumina os controlos que o suportam e o respetivo peso.
 */
export function MatrixTab({
  orgId,
  scope,
  framework,
  onFramework,
  canEditControls,
}: {
  orgId: string;
  scope: ScopeEntry[];
  framework: string;
  onFramework: (code: string) => void;
  canEditControls: boolean;
}) {
  const [gapsOnly, setGapsOnly] = useState(false);
  const [query, setQuery] = useState('');
  // O último requisito sob o rato fica em foco, para se poder mover o rato para o painel lateral sem o perder.
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<MatrixControl | null>(null);

  const data = useQuery({
    queryKey: ['compliance', orgId, framework],
    queryFn: () =>
      orgApi<Compliance>(`/organizations/${orgId}/compliance?framework=${encodeURIComponent(framework)}`),
    enabled: !!framework,
  });
  const c = data.data;
  const isPivot = c?.framework.isPivot ?? false;

  // Vista do pivô: que requisitos dos outros referenciais em âmbito cada controlo ISO suporta.
  const others = scope.filter((s) => !s.framework.isPivot);
  const reverseQueries = useQueries({
    queries: others.map((s) => ({
      queryKey: ['fw-mappings', s.framework.code],
      queryFn: () => api<MappingRow[]>(`/frameworks/${s.framework.code}/mappings`, { tenant: false }),
      enabled: isPivot,
      staleTime: 10 * 60_000,
    })),
  });
  const reverse = useMemo(() => {
    const map = new Map<string, ReverseLink[]>();
    reverseQueries.forEach((q, i) => {
      for (const m of q.data ?? []) {
        const list = map.get(m.targetCode) ?? [];
        list.push({
          framework: others[i]!.framework.shortName,
          code: m.sourceCode,
          title: m.sourceTitle,
          strength: m.strength,
        });
        map.set(m.targetCode, list);
      }
    });
    return map;
  }, [reverseQueries, others]);

  const q = query.trim().toLowerCase();
  const domains = useMemo(
    () =>
      (c?.domains ?? [])
        .map((d) => ({
          ...d,
          requirements: d.requirements.filter(
            (r) =>
              (!gapsOnly || (r.score ?? 100) < 100) &&
              (!q || r.code.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)),
          ),
        }))
        .filter((d) => d.requirements.length > 0),
    [c, gapsOnly, q],
  );

  // Painel direito: controlos ISO do pivô ligados ao referencial (ou, no pivô, o detalhe do controlo).
  const isoControls = useMemo(() => {
    const byId = new Map<string, MatrixControl>();
    for (const d of c?.domains ?? [])
      for (const r of d.requirements) for (const t of r.controls) if (!t.own) byId.set(t.controlId, t);
    return [...byId.values()].sort((a, b) => a.code.localeCompare(b.code, 'pt', { numeric: true }));
  }, [c]);

  const activeId = pinned ?? hover;
  const active = useMemo(
    () => c?.domains.flatMap((d) => d.requirements).find((r) => r.id === activeId) ?? null,
    [c, activeId],
  );
  const highlighted = new Map(
    active?.controls.filter((t) => !t.own).map((t) => [t.controlId, t.strength]) ?? [],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Referencial">
        {scope.map((s) => (
          <button
            key={s.framework.code}
            role="tab"
            aria-selected={s.framework.code === framework}
            onClick={() => {
              onFramework(s.framework.code);
              setPinned(null);
            }}
            className={cn(
              'rounded-full border px-3 py-1 text-sm transition-colors',
              s.framework.code === framework
                ? 'border-primary bg-primary-soft font-medium text-primary dark:text-blue-300'
                : 'border-border text-fg-secondary hover:bg-muted',
            )}
          >
            {s.framework.shortName}
          </button>
        ))}
      </div>

      {data.isLoading && (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      )}
      {data.error && <ErrorText>{data.error.message}</ErrorText>}

      {c && (
        <>
          <Card>
            <div className="grid gap-4 p-5 md:grid-cols-[auto_1fr_auto] md:items-center">
              <div>
                <div className="text-xs text-fg-secondary">{c.framework.name}</div>
                <ScoreValue score={c.score} level={c.level} className="text-3xl" />
              </div>
              <div className="space-y-2">
                <ScoreBar score={c.score} level={c.level} target={c.scope.targetScore} />
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-secondary">
                  {(
                    ['IMPLEMENTED', 'NEEDS_REVIEW', 'IN_PROGRESS', 'NOT_STARTED', 'NOT_APPLICABLE'] as const
                  ).map((k) => (
                    <span key={k} className="inline-flex items-center gap-1.5">
                      <span className={cn('size-2 rounded-full', STATUS_DOT[k])} aria-hidden />
                      {STATUS_LABELS[k]} <span className="font-mono text-fg">{c.counts[k]}</span>
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex flex-col items-start gap-1.5 md:items-end">
                <LevelBadge level={c.level} />
                <span className="text-xs text-fg-muted">
                  Meta {c.scope.targetScore}%{c.mappingVersion ? ` · mapeamento v${c.mappingVersion}` : ''}
                </span>
              </div>
            </div>
          </Card>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-fg-muted" />
              <Input
                placeholder="Filtrar requisitos…"
                className="pl-8"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Filtrar requisitos"
              />
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-fg-secondary">
              <input type="checkbox" checked={gapsOnly} onChange={(e) => setGapsOnly(e.target.checked)} />
              <Filter className="size-3.5" /> Apenas lacunas
            </label>
          </div>

          <div
            className={cn(
              'grid gap-4',
              isPivot ? 'xl:grid-cols-[1fr_380px]' : 'xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]',
            )}
          >
            <Card className="self-start">
              <CardHeader>
                <CardTitle>
                  {isPivot ? 'Cláusulas e controlos do Anexo A' : `Requisitos ${c.framework.shortName}`}
                </CardTitle>
                <span className="text-xs text-fg-muted">
                  {domains.reduce((a, d) => a + d.requirements.length, 0)} visíveis
                </span>
              </CardHeader>
              {domains.length === 0 ? (
                <EmptyState icon={Filter} title="Sem requisitos para mostrar">
                  {gapsOnly ? 'Não há lacunas neste referencial.' : 'Nenhum requisito corresponde ao filtro.'}
                </EmptyState>
              ) : (
                <div className="divide-y divide-border">
                  {domains.map((d) => (
                    <section key={d.code} aria-label={d.title}>
                      <div className="sticky top-0 z-[1] flex items-center gap-3 bg-muted/80 px-5 py-2 backdrop-blur">
                        <h3 className="flex-1 truncate text-xs font-semibold tracking-wide text-fg-secondary uppercase">
                          {d.title}
                        </h3>
                        <ScoreBar score={d.score} level={d.level} size="sm" className="w-24" />
                        <ScoreValue score={d.score} level={d.level} className="w-12 text-right text-xs" />
                      </div>
                      <ul>
                        {d.requirements.map((r) => (
                          <RequirementRow
                            key={r.id}
                            r={r}
                            isPivot={isPivot}
                            active={r.id === activeId}
                            pinned={r.id === pinned}
                            onHover={(id) => id && setHover(id)}
                            onPin={() => setPinned(pinned === r.id ? null : r.id)}
                            onOpenControl={setDrawer}
                          />
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </Card>

            <div className="space-y-4 xl:sticky xl:top-4 xl:self-start">
              {isPivot ? (
                <PivotDetail requirement={active} reverse={reverse} onOpenControl={setDrawer} />
              ) : (
                <Card>
                  <CardHeader>
                    <CardTitle>Controlos ISO 27001 ligados</CardTitle>
                    <span className="text-xs text-fg-muted">{isoControls.length}</span>
                  </CardHeader>
                  <div className="p-4">
                    {active ? (
                      <p className="mb-3 text-xs text-fg-secondary">
                        <span className="font-mono font-medium text-fg">{active.code}</span> —{' '}
                        {active.controls.filter((t) => !t.own).length} controlos ISO
                        {active.own ? ' + controlo próprio' : ''} · requisito em{' '}
                        <ScoreValue score={active.score} level={active.level} />
                      </p>
                    ) : (
                      <p className="mb-3 text-xs text-fg-muted">
                        Passe o rato sobre um requisito para iluminar os controlos que o suportam.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {isoControls.map((t) => {
                        const strength = highlighted.get(t.controlId);
                        const lit = !!active && highlighted.has(t.controlId);
                        return (
                          <button
                            key={t.controlId}
                            type="button"
                            onClick={() => setDrawer(t)}
                            title={`${t.code} — ${t.title} · ${STATUS_LABELS[t.isApplicable ? t.effectiveStatus : 'NOT_APPLICABLE']}`}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-xs transition-all',
                              lit
                                ? strength === 'FULL'
                                  ? 'border-primary bg-primary-soft text-primary ring-2 ring-primary/40 dark:text-blue-300'
                                  : strength === 'PARTIAL'
                                    ? 'border-accent bg-accent-soft text-accent ring-1 ring-accent/40 dark:text-indigo-300'
                                    : 'border-border bg-muted text-fg'
                                : 'border-border text-fg-secondary hover:bg-muted',
                              active && !lit && 'opacity-35',
                            )}
                          >
                            <span
                              className={cn(
                                'size-1.5 rounded-full',
                                STATUS_DOT[t.isApplicable ? t.effectiveStatus : 'NOT_APPLICABLE'],
                              )}
                              aria-hidden
                            />
                            {t.code}
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-4 flex flex-wrap gap-3 border-t border-border pt-3 text-xs text-fg-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2.5 rounded-sm border border-primary bg-primary-soft" /> Total
                        (1,0)
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2.5 rounded-sm border border-accent bg-accent-soft" /> Parcial
                        (0,5)
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2.5 rounded-sm border border-border bg-muted" /> Relacionado
                        (0,25)
                      </span>
                    </div>
                  </div>
                </Card>
              )}
            </div>
          </div>
        </>
      )}

      <ControlDrawer
        orgId={orgId}
        control={drawer}
        canEdit={canEditControls}
        onClose={() => setDrawer(null)}
      />
    </div>
  );
}

function RequirementRow({
  r,
  isPivot,
  active,
  pinned,
  onHover,
  onPin,
  onOpenControl,
}: {
  r: MatrixRequirement;
  isPivot: boolean;
  active: boolean;
  pinned: boolean;
  onHover: (id: string | null) => void;
  onPin: () => void;
  onOpenControl: (c: MatrixControl) => void;
}) {
  const own = r.controls.find((t) => t.own);
  const iso = r.controls.filter((t) => !t.own);
  return (
    <li
      onMouseEnter={() => onHover(r.id)}
      className={cn(
        'border-l-2 px-5 py-3 transition-colors',
        active ? 'border-l-primary bg-primary-soft/40' : 'border-l-transparent',
        pinned && 'bg-primary-soft/60',
      )}
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={() => (isPivot && own ? onOpenControl(own) : onPin())}
          onFocus={() => onHover(r.id)}
          aria-pressed={isPivot ? undefined : pinned}
        >
          <div className="flex items-baseline gap-2">
            <span className="shrink-0 font-mono text-xs font-medium text-fg">{r.code}</span>
            <span className="truncate text-sm text-fg" title={r.title}>
              {r.title}
            </span>
          </div>
          {!isPivot && (
            <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-fg-muted">
              {iso.length > 0 && <span>{iso.length} controlos ISO</span>}
              {iso.length > 0 && own && <span>·</span>}
              {own && <span>controlo próprio</span>}
            </div>
          )}
        </button>
        <div className="flex w-32 shrink-0 items-center gap-2">
          {isPivot && own ? (
            <StatusBadge status={own.effectiveStatus} applicable={own.isApplicable} />
          ) : (
            <>
              <ScoreBar score={r.score} level={r.level} size="sm" />
              <ScoreValue score={r.score} level={r.level} className="w-11 text-right text-xs" />
            </>
          )}
        </div>
      </div>
      {pinned && !isPivot && (
        <ul className="mt-3 space-y-1.5 rounded-md border border-border bg-surface p-2">
          {r.controls.map((t) => (
            <li key={t.controlId}>
              <button
                type="button"
                onClick={() => onOpenControl(t)}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted"
              >
                <span className="w-16 shrink-0 font-mono text-xs">{t.own ? 'Próprio' : t.code}</span>
                <span className="min-w-0 flex-1 truncate text-fg-secondary">{t.own ? r.title : t.title}</span>
                <StrengthBadge strength={t.strength} />
                <StatusBadge status={t.effectiveStatus} applicable={t.isApplicable} />
              </button>
            </li>
          ))}
          <li className="px-2 pt-1 text-xs text-fg-muted">
            Requisito = Σ(estado × peso) / Σ peso = <span className="font-mono">{formatScore(r.score)}</span>
          </li>
        </ul>
      )}
    </li>
  );
}

/** Vista do pivô: para o controlo ISO em foco, os requisitos de NIS2/SOC 2/RGPD que ele suporta. */
function PivotDetail({
  requirement,
  reverse,
  onOpenControl,
}: {
  requirement: MatrixRequirement | null;
  reverse: Map<string, ReverseLink[]>;
  onOpenControl: (c: MatrixControl) => void;
}) {
  const own = requirement?.controls.find((t) => t.own);
  const links = requirement ? (reverse.get(requirement.code) ?? []) : [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Implementar uma vez, cumprir muitas</CardTitle>
      </CardHeader>
      <div className="space-y-3 p-4 text-sm">
        {!requirement || !own ? (
          <p className="text-xs text-fg-muted">
            Passe o rato sobre um controlo ISO para ver os requisitos de outros referenciais em âmbito que ele
            suporta.
          </p>
        ) : (
          <>
            <div>
              <div className="font-mono text-xs text-fg-secondary">{requirement.code}</div>
              <div className="font-medium text-fg">{requirement.title}</div>
              <p className="mt-1 text-xs text-fg-secondary">{requirement.description}</p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={own.effectiveStatus} applicable={own.isApplicable} />
              {own.owner?.fullName && <Badge>{own.owner.fullName}</Badge>}
              <button
                type="button"
                className="ml-auto text-xs font-medium text-primary hover:underline"
                onClick={() => onOpenControl(own)}
              >
                Abrir controlo
              </button>
            </div>
            <div>
              <div className="mb-1.5 text-xs font-semibold tracking-wide text-fg-secondary uppercase">
                Suporta ({links.length})
              </div>
              {links.length === 0 ? (
                <p className="text-xs text-fg-muted">
                  Nenhum requisito dos outros referenciais em âmbito está mapeado para este controlo.
                </p>
              ) : (
                <ul className="space-y-1">
                  {links.map((l) => (
                    <li key={`${l.framework}-${l.code}`} className="flex items-center gap-2 text-xs">
                      <Badge tone="neutral">{l.framework}</Badge>
                      <span className="font-mono">{l.code}</span>
                      <span className="min-w-0 flex-1 truncate text-fg-secondary" title={l.title}>
                        {l.title}
                      </span>
                      <StrengthBadge strength={l.strength} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
