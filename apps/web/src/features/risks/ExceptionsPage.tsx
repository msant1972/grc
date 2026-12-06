import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, FileWarning, Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { useActiveOrg, usePermissions } from '../../hooks/useMe';
import { api } from '../../lib/api';
import { cn } from '../../lib/utils';
import { useSession, useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import { fmtDate } from '../vciso/types';
import {
  EXCEPTION_STATUS_LABELS,
  EXCEPTION_STATUS_TONES,
  type ControlException,
  type ExceptionStatus,
  type Risk,
  type Soa,
} from './types';

const orgApi = <T,>(path: string, opts: Parameters<typeof api>[1] = {}) =>
  api<T>(path, { ...opts, tenant: false });
const MANAGE = ['FULL', 'GROUP', 'LOCAL', 'SUBTREE', 'CHILDREN_ONLY'];

/** Quantificação & Exceções: exceções temporárias a controlos (Fase 4); a quantificação financeira chega na Fase 7. */
export function ExceptionsPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const userId = useSession((s) => s.user?.id);
  const { data: perms } = usePermissions();
  const p = perms?.permissions['exceptions.approve'];
  const canRequest = !!p?.write;
  const canDecide = !!p?.scopes.some((s) => MANAGE.includes(s));
  const [status, setStatus] = useState<ExceptionStatus | ''>('');
  const [requesting, setRequesting] = useState(false);
  const [deciding, setDeciding] = useState<ControlException | null>(null);
  const qc = useQueryClient();

  const list = useQuery({
    queryKey: ['exceptions', orgId, status],
    queryFn: () =>
      orgApi<ControlException[]>(`/organizations/${orgId}/exceptions${status ? `?status=${status}` : ''}`),
    enabled: !!orgId && !!p?.read,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => orgApi(`/organizations/${orgId}/exceptions/${id}/revoke`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['exceptions', orgId] }),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quantificação & Exceções"
        subtitle={`${org?.name ?? ''} · Exceções temporárias a controlos (máximo 12 meses), com aprovação e expiração automática.`}
        actions={
          canRequest && (
            <Button onClick={() => setRequesting(true)}>
              <Plus /> Pedir exceção
            </Button>
          )
        }
      />

      {p?.read && (
        <Card>
          <CardHeader>
            <CardTitle>Exceções a controlos</CardTitle>
            <Select
              aria-label="Filtrar por estado"
              className="h-8 w-40 text-xs"
              value={status}
              onChange={(e) => setStatus(e.target.value as ExceptionStatus | '')}
            >
              <option value="">Todos os estados</option>
              {Object.entries(EXCEPTION_STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </CardHeader>
          {list.isLoading && <Spinner className="mx-auto my-10 block" />}
          <ErrorText>{(list.error ?? revoke.error)?.message}</ErrorText>
          {list.data?.length === 0 && (
            <EmptyState icon={FileWarning} title="Sem exceções">
              Quando um controlo não pode ser cumprido temporariamente, peça uma exceção com justificação,
              controlos compensatórios e prazo.
            </EmptyState>
          )}
          {!!list.data?.length && (
            <table className="w-full text-sm">
              <thead className="border-b border-border text-left text-xs text-fg-secondary">
                <tr>
                  <th className="px-5 py-2 font-medium">Controlo</th>
                  <th className="px-3 py-2 font-medium">Justificação</th>
                  <th className="px-3 py-2 font-medium">Pedido por</th>
                  <th className="px-3 py-2 font-medium">Expira</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                  <th className="px-5 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {list.data.map((e) => (
                  <tr key={e.id} className="align-top">
                    <td className="px-5 py-3">
                      <div className="font-mono text-xs text-fg-secondary">{e.controlCode}</div>
                      <div className="text-fg">{e.controlTitle}</div>
                      {e.scopeOrigin === 'MANDATORY_GROUP' && (
                        <Badge tone="accent" className="mt-1">
                          Imposto pela Holding
                        </Badge>
                      )}
                    </td>
                    <td className="max-w-md px-3 py-3">
                      <p className="text-fg">{e.justification}</p>
                      {e.compensatingControls && (
                        <p className="mt-1 text-xs text-fg-secondary">
                          Compensatórios: {e.compensatingControls}
                        </p>
                      )}
                      {e.riskTitle && <p className="mt-1 text-xs text-fg-secondary">Risco: {e.riskTitle}</p>}
                      {e.decisionNotes && (
                        <p className="mt-1 text-xs text-fg-secondary">Decisão: {e.decisionNotes}</p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-fg-secondary">
                      {e.requestedByName ?? '—'}
                      <div className="text-xs text-fg-muted">{fmtDate(e.createdAt)}</div>
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      {fmtDate(e.expiresAt)}
                      {e.effectiveStatus === 'APPROVED' && (
                        <div
                          className={cn(
                            'text-xs',
                            e.daysToExpiry <= 14 ? 'font-medium text-high' : 'text-fg-muted',
                          )}
                        >
                          {e.daysToExpiry} dias
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={EXCEPTION_STATUS_TONES[e.effectiveStatus]}>
                        {EXCEPTION_STATUS_LABELS[e.effectiveStatus]}
                      </Badge>
                      {e.approvedByName && (
                        <div className="mt-1 text-xs text-fg-muted">por {e.approvedByName}</div>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      {canDecide && e.status === 'REQUESTED' && e.requestedBy !== userId && (
                        <Button size="sm" onClick={() => setDeciding(e)}>
                          Decidir
                        </Button>
                      )}
                      {canDecide && e.effectiveStatus === 'APPROVED' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => confirm('Revogar esta exceção?') && revoke.mutate(e.id)}
                        >
                          Revogar
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      <Card>
        <EmptyState icon={Calculator} title="Quantificação financeira do risco">
          <p>Perda esperada anual (ALE) por simulação de Monte Carlo e índice de risco de ransomware.</p>
          <p className="mt-3">
            <Badge tone="primary">Disponível na Fase 7 do roteiro</Badge>
          </p>
        </EmptyState>
      </Card>

      {orgId && requesting && <RequestDialog orgId={orgId} onClose={() => setRequesting(false)} />}
      {orgId && deciding && (
        <DecisionDialog orgId={orgId} exception={deciding} onClose={() => setDeciding(null)} />
      )}
    </div>
  );
}

function RequestDialog({ orgId, onClose }: { orgId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const soa = useQuery({
    queryKey: ['soa', orgId],
    queryFn: () => orgApi<Soa>(`/organizations/${orgId}/soa`),
  });
  const risks = useQuery({
    queryKey: ['risks', orgId, 'all'],
    queryFn: () => orgApi<Risk[]>(`/organizations/${orgId}/risks`),
  });
  const max = new Date();
  max.setMonth(max.getMonth() + 12);
  const [f, setF] = useState({
    organizationControlId: '',
    riskId: '',
    justification: '',
    compensatingControls: '',
    expiresAt: new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10),
  });
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/exceptions`, {
        method: 'POST',
        body: { ...f, riskId: f.riskId || null, compensatingControls: f.compensatingControls || null },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['exceptions', orgId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Pedir exceção"
        description="A exceção é aprovada pelo CISO (de grupo, nos controlos impostos pela Holding) e expira automaticamente."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Controlo" htmlFor="ex-ctl">
            <Select
              id="ex-ctl"
              value={f.organizationControlId}
              onChange={(e) => setF({ ...f, organizationControlId: e.target.value })}
              required
            >
              <option value="">Selecione…</option>
              {soa.data?.controls
                .filter((c) => c.organizationControlId)
                .map((c) => (
                  <option key={c.code} value={c.organizationControlId!}>
                    {c.code} — {c.title}
                  </option>
                ))}
            </Select>
          </Field>
          <ErrorText>{soa.error?.message}</ErrorText>
          <Field label="Justificação" htmlFor="ex-just" hint="Mínimo 20 caracteres.">
            <textarea
              id="ex-just"
              rows={3}
              value={f.justification}
              onChange={(e) => setF({ ...f, justification: e.target.value })}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </Field>
          <Field label="Controlos compensatórios" htmlFor="ex-comp">
            <textarea
              id="ex-comp"
              rows={2}
              value={f.compensatingControls}
              onChange={(e) => setF({ ...f, compensatingControls: e.target.value })}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Risco associado" htmlFor="ex-risk">
              <Select id="ex-risk" value={f.riskId} onChange={(e) => setF({ ...f, riskId: e.target.value })}>
                <option value="">—</option>
                {risks.data?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Expira em" htmlFor="ex-exp" hint="Máximo 12 meses.">
              <Input
                id="ex-exp"
                type="date"
                min={new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}
                max={max.toISOString().slice(0, 10)}
                value={f.expiresAt}
                onChange={(e) => setF({ ...f, expiresAt: e.target.value })}
              />
            </Field>
          </div>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              type="submit"
              loading={m.isPending}
              disabled={!f.organizationControlId || f.justification.trim().length < 20}
            >
              Pedir
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DecisionDialog({
  orgId,
  exception,
  onClose,
}: {
  orgId: string;
  exception: ControlException;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState('');
  const m = useMutation({
    mutationFn: (decision: 'APPROVED' | 'REJECTED') =>
      orgApi(`/organizations/${orgId}/exceptions/${exception.id}/decision`, {
        method: 'POST',
        body: { decision, notes: notes || null },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['exceptions', orgId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Exceção a ${exception.controlCode}`}
        description={exception.controlTitle ?? undefined}
      >
        <div className="space-y-4 text-sm">
          <p>{exception.justification}</p>
          {exception.compensatingControls && (
            <p className="text-fg-secondary">Compensatórios: {exception.compensatingControls}</p>
          )}
          <p className="text-fg-secondary">
            Pedida por {exception.requestedByName} · expira a {fmtDate(exception.expiresAt)}
          </p>
          <Field
            label="Notas da decisão"
            htmlFor="dec-notes"
            hint="Obrigatórias na recusa (≥ 10 caracteres)."
          >
            <textarea
              id="dec-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button
              variant="danger"
              loading={m.isPending && m.variables === 'REJECTED'}
              disabled={notes.trim().length < 10}
              onClick={() => m.mutate('REJECTED')}
            >
              Recusar
            </Button>
            <Button loading={m.isPending && m.variables === 'APPROVED'} onClick={() => m.mutate('APPROVED')}>
              Aprovar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
