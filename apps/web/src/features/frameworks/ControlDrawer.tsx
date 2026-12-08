import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { StatusBadge } from '../../components/compliance';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Dialog, DrawerContent } from '../../components/ui/dialog';
import { Field, Input, Select } from '../../components/ui/input';
import { ErrorText } from '../../components/ui/misc';
import { useSession } from '../../stores/session';
import { api, ApiError } from '../../lib/api';
import {
  ORIGIN_LABELS,
  STATUS_LABELS,
  type CatalogFramework,
  type ControlStatus,
  type MatrixControl,
  type Owner,
} from './types';

const orgApi = <T,>(path: string, opts: Parameters<typeof api>[1] = {}) =>
  api<T>(path, { ...opts, tenant: false });

interface UpdateResult {
  implementationStatus: ControlStatus;
  statusAdjusted: boolean;
  message?: string;
}

interface ControlLinksData {
  policies: {
    id: string;
    code: string;
    title: string;
    scope: string;
    inherited: boolean;
    versionStatus: string | null;
    versionNumber: string | null;
  }[];
  evidences: { id: string; title: string; status: string; validUntil: string | null }[];
}

/** Políticas e evidências ligadas ao requisito nesta entidade. */
function ControlLinks({ orgId, controlId }: { orgId: string; controlId: string }) {
  const q = useQuery({
    queryKey: ['control-links', orgId, controlId],
    queryFn: () => orgApi<ControlLinksData>(`/organizations/${orgId}/controls/${controlId}/links`),
  });
  if (!q.data) return null;
  const { policies, evidences } = q.data;
  return (
    <section className="space-y-2 rounded-md border border-border p-3 text-sm">
      <div className="font-medium text-fg">Políticas e evidências</div>
      {policies.length === 0 ? (
        <div className="flex gap-2 rounded-md bg-warning-soft p-2 text-xs text-warning">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> Sem política associada a este
          controlo.
        </div>
      ) : (
        <ul className="space-y-1">
          {policies.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2">
              <Link to={`/policies?id=${p.id}`} className="text-primary hover:underline">
                {p.code} — {p.title}
              </Link>
              {p.inherited && <Badge tone="accent">Grupo</Badge>}
              {p.versionStatus && (
                <Badge tone={p.versionStatus === 'PUBLISHED' ? 'success' : 'neutral'}>
                  v{p.versionNumber} {p.versionStatus}
                </Badge>
              )}
            </li>
          ))}
        </ul>
      )}
      {evidences.length === 0 ? (
        <p className="text-xs text-fg-muted">Sem evidências no cofre associadas.</p>
      ) : (
        <ul className="space-y-1">
          {evidences.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-2">
              <Link to={`/evidence?id=${e.id}`} className="text-primary hover:underline">
                {e.title}
              </Link>
              <Badge
                tone={e.status === 'VALID' ? 'success' : e.status === 'EXPIRING_SOON' ? 'warning' : 'neutral'}
              >
                {e.status}
              </Badge>
              {e.validUntil && (
                <span className="text-xs text-fg-muted">
                  até {new Date(e.validUntil).toLocaleDateString('pt-PT')}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Painel lateral do controlo: estado, responsável, prazo e justificação (PATCH /organizations/:orgId/controls/:id). */
export function ControlDrawer({
  orgId,
  control,
  canEdit,
  onClose,
}: {
  orgId: string;
  control: MatrixControl | null;
  canEdit: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const me = useSession((s) => s.user);
  const [status, setStatus] = useState<ControlStatus>('NOT_STARTED');
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState('');
  const [justification, setJustification] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!control) return;
    setStatus(control.status);
    setOwner(control.owner?.id ?? '');
    setDue(control.dueDate ?? '');
    setJustification(control.justification ?? '');
    setNotice(null);
  }, [control]);

  const catalog = useQuery({
    queryKey: ['fw-catalog'],
    queryFn: () => api<CatalogFramework[]>('/frameworks', { tenant: false }),
    staleTime: 10 * 60_000,
  });
  const frameworkName =
    catalog.data?.find((f) => f.code === control?.frameworkCode)?.name ?? control?.frameworkCode;

  const owners = useQuery({
    queryKey: ['assignable-owners', orgId],
    queryFn: () => orgApi<Owner[]>(`/organizations/${orgId}/controls/assignable-owners`),
    enabled: !!control && canEdit,
    staleTime: 60_000,
  });

  const save = useMutation({
    mutationFn: () =>
      orgApi<UpdateResult>(`/organizations/${orgId}/controls/${control!.orgControlId}`, {
        method: 'PATCH',
        body: {
          implementationStatus: status,
          ownerUserId: owner || null,
          dueDate: due || null,
          justification: justification.trim() || null,
        },
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['compliance', orgId] });
      void qc.invalidateQueries({ queryKey: ['fw-scope', orgId] });
      if (r.statusAdjusted) {
        setStatus(r.implementationStatus);
        setNotice(r.message ?? 'Sem evidência válida: o controlo ficou em revisão.');
      } else onClose();
    },
  });

  // CONTROL_OWNER: só edita os controlos de que é responsável (o servidor confirma).
  const editable = canEdit && !!control?.orgControlId;
  const errorMessage =
    save.error instanceof ApiError || save.error instanceof Error ? save.error.message : null;

  return (
    <Dialog open={!!control} onOpenChange={(o) => !o && onClose()}>
      {control && (
        <DrawerContent
          title={`${control.own && control.frameworkCode !== 'ISO27001_2022' ? 'Controlo próprio' : control.code} — ${control.title}`}
          description={frameworkName}
        >
          <div className="space-y-5">
            {control.description && <p className="text-sm text-fg-secondary">{control.description}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={control.effectiveStatus} applicable={control.isApplicable} />
              {control.scopeOrigin && control.scopeOrigin !== 'LOCAL' && (
                <Badge tone="accent">
                  <Lock className="size-3" aria-hidden /> {ORIGIN_LABELS[control.scopeOrigin]}
                </Badge>
              )}
              {control.hasValidEvidence ? (
                <Badge tone="success">
                  <CheckCircle2 className="size-3" aria-hidden /> Evidência válida
                </Badge>
              ) : (
                <Badge tone="neutral">Sem evidência válida</Badge>
              )}
            </div>

            {control.status === 'IMPLEMENTED' && control.effectiveStatus !== 'IMPLEMENTED' && (
              <div className="flex gap-2 rounded-md bg-warning-soft p-3 text-sm text-warning">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                Declarado implementado, mas sem evidência válida e não expirada: conta como «Em revisão»
                (50%).
              </div>
            )}
            {!control.isApplicable && (
              <div className="rounded-md bg-neutral-soft p-3 text-sm text-fg-secondary">
                Excluído na Declaração de Aplicabilidade: não conta para o cumprimento.
                {control.justification && <div className="mt-1 italic">{control.justification}</div>}
              </div>
            )}

            <ControlLinks orgId={orgId} controlId={control.controlId} />

            {editable ? (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  save.mutate();
                }}
              >
                <Field
                  label="Estado de implementação"
                  htmlFor="status"
                  hint="«Implementado» exige uma evidência válida associada; sem ela fica «Em revisão»."
                >
                  <Select
                    id="status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ControlStatus)}
                  >
                    {(['NOT_STARTED', 'IN_PROGRESS', 'NEEDS_REVIEW', 'IMPLEMENTED'] as const).map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABELS[s]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Responsável" htmlFor="owner">
                  <Select
                    id="owner"
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                    disabled={owners.isError}
                  >
                    <option value="">— Sem responsável —</option>
                    {(
                      owners.data ??
                      (control.owner
                        ? [{ id: control.owner.id, fullName: control.owner.fullName ?? '', email: '' }]
                        : [])
                    ).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName}
                        {u.id === me?.id ? ' (eu)' : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Prazo" htmlFor="due">
                  <Input id="due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
                </Field>
                <Field label="Notas de implementação" htmlFor="just">
                  <textarea
                    id="just"
                    rows={4}
                    className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary"
                    value={justification}
                    onChange={(e) => setJustification(e.target.value)}
                  />
                </Field>
                {notice && (
                  <div
                    className="flex gap-2 rounded-md bg-warning-soft p-3 text-sm text-warning"
                    role="status"
                  >
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {notice}
                  </div>
                )}
                {errorMessage && <ErrorText>{errorMessage}</ErrorText>}
                <div className="flex justify-end gap-2 border-t border-border pt-4">
                  <Button type="button" variant="ghost" onClick={onClose}>
                    {notice ? 'Fechar' : 'Cancelar'}
                  </Button>
                  <Button type="submit" loading={save.isPending}>
                    Guardar
                  </Button>
                </div>
              </form>
            ) : (
              <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
                <dt className="text-fg-secondary">Estado declarado</dt>
                <dd>{STATUS_LABELS[control.status]}</dd>
                <dt className="text-fg-secondary">Responsável</dt>
                <dd>{control.owner?.fullName ?? '—'}</dd>
                <dt className="text-fg-secondary">Prazo</dt>
                <dd>{control.dueDate ? new Date(control.dueDate).toLocaleDateString('pt-PT') : '—'}</dd>
                {!control.orgControlId && (
                  <dd className="col-span-2 text-xs text-fg-muted">
                    Controlo ainda não instanciado nesta entidade.
                  </dd>
                )}
              </dl>
            )}
          </div>
        </DrawerContent>
      )}
    </Dialog>
  );
}
