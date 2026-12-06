import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileJson, Lock, Pencil, ScrollText, Stamp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { StatusBadge } from '../../components/compliance';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner, Tooltip } from '../../components/ui/misc';
import { useActiveOrg, usePermission } from '../../hooks/useMe';
import { api, download } from '../../lib/api';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import type { Soa, SoaControl, SoaSnapshot } from '../risks/types';

const orgApi = <T,>(path: string, opts: Parameters<typeof api>[1] = {}) =>
  api<T>(path, { ...opts, tenant: false });

/** Declaração de Aplicabilidade (ISO/IEC 27001:2022, 6.1.3 d) com publicação em snapshots imutáveis. */
export function SoaPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const scope = usePermission('frameworks.scope');
  const approve = usePermission('policies.local.approve');
  const qc = useQueryClient();
  const [editing, setEditing] = useState<SoaControl | null>(null);
  const [filter, setFilter] = useState('');
  const [onlyExcluded, setOnlyExcluded] = useState(false);
  const [published, setPublished] = useState<string>();

  const soa = useQuery({
    queryKey: ['soa', orgId],
    queryFn: () => orgApi<Soa>(`/organizations/${orgId}/soa`),
    enabled: !!orgId,
  });
  const snaps = useQuery({
    queryKey: ['soa-snapshots', orgId],
    queryFn: () => orgApi<SoaSnapshot[]>(`/organizations/${orgId}/soa/snapshots`),
    enabled: !!orgId,
  });
  const publish = useMutation({
    mutationFn: () =>
      orgApi<{ versionLabel: string; sha256Hash: string }>(`/organizations/${orgId}/soa/publish`, {
        method: 'POST',
      }),
    onSuccess: (r) => {
      setPublished(`SoA ${r.versionLabel} publicada · SHA-256 ${r.sha256Hash.slice(0, 16)}…`);
      void qc.invalidateQueries({ queryKey: ['soa', orgId] });
      void qc.invalidateQueries({ queryKey: ['soa-snapshots', orgId] });
    },
  });

  const themes = useMemo(() => {
    const m = new Map<string, SoaControl[]>();
    for (const c of soa.data?.controls ?? []) {
      if (onlyExcluded && c.isApplicable) continue;
      if (filter && !`${c.code} ${c.title}`.toLowerCase().includes(filter.toLowerCase())) continue;
      m.set(c.theme, [...(m.get(c.theme) ?? []), c]);
    }
    return [...m];
  }, [soa.data, filter, onlyExcluded]);

  const s = soa.data?.summary;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Declaração de Aplicabilidade"
        subtitle={`${org?.name ?? ''} · ${soa.data?.framework.name ?? 'ISO/IEC 27001:2022'} — 93 controlos do Anexo A.`}
        actions={
          approve.write && (
            <Button
              loading={publish.isPending}
              disabled={!soa.data || !!s?.missingJustification}
              onClick={() =>
                confirm('Publicar uma nova versão imutável da SoA? Será pedida a confirmação MFA.') &&
                publish.mutate()
              }
            >
              <Stamp /> Aprovar e publicar
            </Button>
          )
        }
      />
      {soa.isLoading && <Spinner className="mx-auto block" />}
      <ErrorText>{(soa.error ?? publish.error)?.message}</ErrorText>
      {published && <p className="rounded-md bg-success-soft px-3 py-2 text-sm text-success">{published}</p>}

      {s && (
        <div className="grid gap-4 sm:grid-cols-4">
          {(
            [
              ['Aplicáveis', s.applicable, `de ${s.total}`],
              [
                'Excluídos',
                s.excluded,
                s.missingJustification ? `${s.missingJustification} sem justificação` : 'todos justificados',
              ],
              ['Implementados', s.implemented, 'com evidência válida'],
              [
                'Última versão',
                soa.data!.latestSnapshot?.versionLabel ?? '—',
                soa.data!.latestSnapshot
                  ? new Date(soa.data!.latestSnapshot.approvedAt).toLocaleDateString('pt-PT')
                  : 'por publicar',
              ],
            ] as const
          ).map(([label, value, hint]) => (
            <Card key={label} className="p-4">
              <div className="text-xs text-fg-secondary">{label}</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
              <div
                className={cn(
                  'text-xs',
                  label === 'Excluídos' && s.missingJustification ? 'text-critical' : 'text-fg-muted',
                )}
              >
                {hint}
              </div>
            </Card>
          ))}
        </div>
      )}

      {soa.data && (
        <Card>
          <CardHeader>
            <CardTitle>Controlos do Anexo A</CardTitle>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-fg-secondary">
                <input
                  type="checkbox"
                  checked={onlyExcluded}
                  onChange={(e) => setOnlyExcluded(e.target.checked)}
                />{' '}
                Só excluídos
              </label>
              <Input
                className="h-8 w-56 text-xs"
                placeholder="Filtrar…"
                aria-label="Filtrar controlos"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
          </CardHeader>
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-fg-secondary">
              <tr>
                <th className="w-20 px-5 py-2 font-medium">Código</th>
                <th className="px-3 py-2 font-medium">Controlo</th>
                <th className="px-3 py-2 font-medium">Aplicável</th>
                <th className="px-3 py-2 font-medium">Justificação</th>
                <th className="px-3 py-2 font-medium">Estado</th>
                <th className="w-12 px-5 py-2" />
              </tr>
            </thead>
            {themes.map(([theme, list]) => (
              <tbody key={theme} className="divide-y divide-border">
                <tr className="bg-muted/50">
                  <th colSpan={6} className="px-5 py-1.5 text-left text-xs font-semibold text-fg-secondary">
                    Controlos {theme.toLowerCase()} ({list.length})
                  </th>
                </tr>
                {list.map((c) => (
                  <tr key={c.code} className={cn(!c.isApplicable && 'bg-muted/30')}>
                    <td className="px-5 py-2 font-mono text-xs text-fg-secondary">{c.code}</td>
                    <td className="px-3 py-2">
                      {c.title}
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {c.nis2Required && (
                          <Tooltip content="Exigido por um requisito NIS2 em âmbito: não pode ser excluído.">
                            <Badge tone="critical">
                              <Lock className="size-3" /> NIS2
                            </Badge>
                          </Tooltip>
                        )}
                        {c.scopeOrigin === 'MANDATORY_GROUP' && (
                          <Badge tone="accent">Imposto pela Holding</Badge>
                        )}
                        {c.activeExceptions > 0 && <Badge tone="warning">Exceção ativa</Badge>}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {c.isApplicable ? <Badge tone="success">Sim</Badge> : <Badge>Não</Badge>}
                    </td>
                    <td
                      className={cn(
                        'max-w-sm px-3 py-2 text-xs',
                        !c.isApplicable && !c.justification ? 'text-critical' : 'text-fg-secondary',
                      )}
                    >
                      {c.justification ?? (c.isApplicable ? '—' : 'Falta justificação')}
                    </td>
                    <td className="px-3 py-2">{c.isApplicable && <StatusBadge status={c.status} />}</td>
                    <td className="px-5 py-2 text-right">
                      {scope.write && c.organizationControlId && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Editar aplicabilidade de ${c.code}`}
                          onClick={() => setEditing(c)}
                        >
                          <Pencil />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Versões publicadas</CardTitle>
          <span className="text-xs text-fg-muted">Snapshots imutáveis com SHA-256</span>
        </CardHeader>
        {snaps.data?.length === 0 && (
          <EmptyState icon={ScrollText} title="Ainda sem versões publicadas">
            A publicação congela a SoA atual (aprovação local com MFA) para auditoria e certificação.
          </EmptyState>
        )}
        {!!snaps.data?.length && (
          <ul className="divide-y divide-border">
            {snaps.data.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <Badge tone="primary">{v.versionLabel}</Badge>
                <span>
                  {new Date(v.approvedAt).toLocaleString('pt-PT')} · {v.approvedByName ?? '—'}
                </span>
                <span className="text-xs text-fg-secondary">
                  {v.summary.applicable} aplicáveis · {v.summary.excluded} excluídos · {v.summary.implemented}{' '}
                  implementados
                </span>
                <code className="text-xs text-fg-muted" title={v.sha256Hash}>
                  {v.sha256Hash.slice(0, 12)}…
                </code>
                <div className="ml-auto flex gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void download(
                        `/organizations/${orgId}/soa/snapshots/${v.id}/export?format=csv`,
                        `soa-${v.versionLabel}.csv`,
                      )
                    }
                  >
                    <Download /> CSV
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void download(
                        `/organizations/${orgId}/soa/snapshots/${v.id}/export?format=json`,
                        `soa-${v.versionLabel}.json`,
                      )
                    }
                  >
                    <FileJson /> JSON
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {orgId && editing && (
        <ApplicabilityDialog orgId={orgId} control={editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function ApplicabilityDialog({
  orgId,
  control,
  onClose,
}: {
  orgId: string;
  control: SoaControl;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [isApplicable, setApplicable] = useState(control.isApplicable);
  const [justification, setJ] = useState(control.justification ?? '');
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/soa/controls/${control.organizationControlId}`, {
        method: 'PATCH',
        body: { isApplicable, justification: justification || null },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['soa', orgId] });
      onClose();
    },
  });
  const blocked = !isApplicable && control.nis2Required;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`${control.code} — ${control.title}`}
        description="A justificação é obrigatória para excluir um controlo e recomendada para a inclusão."
      >
        <div className="space-y-4">
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="appl" checked={isApplicable} onChange={() => setApplicable(true)} />{' '}
              Aplicável
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="appl" checked={!isApplicable} onChange={() => setApplicable(false)} />{' '}
              Não aplicável
            </label>
          </div>
          {blocked && (
            <ErrorText>
              Este controlo é exigido por um requisito NIS2 em âmbito e não pode ser excluído.
            </ErrorText>
          )}
          <Field
            label="Justificação"
            htmlFor="soa-j"
            hint={!isApplicable ? 'Mínimo 20 caracteres.' : undefined}
          >
            <textarea
              id="soa-j"
              rows={4}
              value={justification}
              onChange={(e) => setJ(e.target.value)}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={blocked || (!isApplicable && justification.trim().length < 20)}
              onClick={() => m.mutate()}
            >
              Guardar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
