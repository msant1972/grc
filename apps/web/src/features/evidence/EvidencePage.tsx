import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, FileCheck2, KeyRound, Plus, ShieldCheck, Upload, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent, DrawerContent } from '../../components/ui/dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { Tabs } from '../../components/ui/tabs';
import { useActiveOrg, useMe, usePermissions } from '../../hooks/useMe';
import { download, uploadForm } from '../../lib/api';
import { MANAGE_SCOPES, fmtDateTime, orgApi } from '../../lib/org-api';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import { fmtDate } from '../vciso/types';

export type EvStatus = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'REJECTED';
export interface ControlRef {
  organizationControlId: string;
  code: string;
  title: string;
  framework: string;
}
export interface EvidenceRow {
  id: string;
  title: string;
  description: string | null;
  sourceType: 'MANUAL_UPLOAD' | 'API_WEBHOOK' | 'SYSTEM_GENERATED';
  mimeType: string;
  fileSizeBytes: number;
  sha256Hash: string;
  status: EvStatus;
  validFrom: string;
  validUntil: string | null;
  uploadedBy: string | null;
  uploaderName: string | null;
  collectorName: string | null;
  originalFilename: string | null;
  rejectionReason: string | null;
  createdAt: string;
  extension: string;
  daysToExpiry: number | null;
  controls: ControlRef[];
}
interface EvidenceDetail extends EvidenceRow {
  auditRequests: { id: string; auditId: string; description: string; status: string }[];
}
export interface OrgControl {
  id: string;
  code: string;
  title: string;
  framework: string;
  frequency: string | null;
  status: string;
  ownerUserId: string | null;
}
interface Collector {
  id: string;
  name: string;
  code: string;
  title: string;
  framework: string;
  organizationControlId: string | null;
  validityDays: number;
  lastReceivedAt: string | null;
  receivedCount: number;
  isActive: boolean;
  expiresAt: string;
  tokenPrefix: string | null;
  expired: boolean;
  expiresSoon: boolean;
  stale: boolean;
  createdAt: string;
}

export const EV_STATUS: Record<EvStatus, [string, 'success' | 'warning' | 'critical' | 'neutral']> = {
  VALID: ['Válida', 'success'],
  EXPIRING_SOON: ['A expirar', 'warning'],
  EXPIRED: ['Expirada', 'critical'],
  REJECTED: ['Rejeitada', 'neutral'],
};
const SOURCE = {
  MANUAL_UPLOAD: 'Carregamento',
  API_WEBHOOK: 'Coletor automático',
  SYSTEM_GENERATED: 'Sistema',
};
export const fmtSize = (n: number) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} kB` : `${(n / 1048576).toFixed(1)} MB`;

export function useOrgControls(orgId: string | null) {
  return useQuery({
    queryKey: ['evidence-controls', orgId],
    queryFn: () => orgApi<OrgControl[]>(`/organizations/${orgId}/evidences/controls`),
    enabled: !!orgId,
    staleTime: 60_000,
  });
}

/** Cofre de evidências (secção 4.7): carregamento validado, integridade SHA-256, expiração e coletores automáticos. */
export function EvidencePage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const ev = perms?.permissions['evidence.submit'];
  const canSubmit = !!ev?.write;
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as 'vault' | 'collectors' | null) ?? 'vault';
  const openId = params.get('id');
  const [uploading, setUploading] = useState(false);
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next);
  };
  return (
    <div className="space-y-6">
      <PageHeader
        title="Cofre de evidências"
        subtitle={`${org?.name ?? ''} · Ficheiros validados por assinatura, com SHA-256, validade e ligação aos controlos (ISO 27001 7.5).`}
        actions={
          canSubmit && (
            <Button onClick={() => setUploading(true)}>
              <Upload /> Carregar evidência
            </Button>
          )
        }
      />
      <Tabs
        tabs={[
          { id: 'vault', label: 'Evidências' },
          { id: 'collectors', label: 'Coletores automáticos' },
        ]}
        active={tab}
        onChange={(t) => set({ tab: t === 'vault' ? null : t, id: null })}
      />
      {orgId && tab === 'vault' && <Vault orgId={orgId} onOpen={(id) => set({ id })} />}
      {orgId && tab === 'collectors' && <Collectors orgId={orgId} />}
      {orgId && uploading && (
        <UploadDialog orgId={orgId} onClose={() => setUploading(false)} onDone={(id) => set({ id })} />
      )}
      {orgId && openId && (
        <Dialog open onOpenChange={(o) => !o && set({ id: null })}>
          <EvidenceDrawer orgId={orgId} id={openId} onDeleted={() => set({ id: null })} />
        </Dialog>
      )}
    </div>
  );
}

function Vault({ orgId, onOpen }: { orgId: string; onOpen: (id: string) => void }) {
  const [params, setParams] = useSearchParams();
  const control = params.get('control');
  const [status, setStatus] = useState<EvStatus | ''>('');
  const [search, setSearch] = useState('');
  const q = useQuery({
    queryKey: ['evidences', orgId, control],
    queryFn: () =>
      orgApi<EvidenceRow[]>(
        `/organizations/${orgId}/evidences${control ? `?organizationControlId=${control}` : ''}`,
      ),
  });
  const counts = useMemo(() => {
    const c = { VALID: 0, EXPIRING_SOON: 0, EXPIRED: 0, REJECTED: 0 } as Record<EvStatus, number>;
    for (const e of q.data ?? []) c[e.status]++;
    return c;
  }, [q.data]);
  const rows = (q.data ?? []).filter(
    (e) =>
      (!status || e.status === status) &&
      (!search ||
        `${e.title} ${e.originalFilename ?? ''} ${e.controls.map((c) => c.code).join(' ')}`
          .toLowerCase()
          .includes(search.toLowerCase())),
  );
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-4">
        {(Object.keys(EV_STATUS) as EvStatus[]).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus(status === s ? '' : s)}
            className={cn(
              'rounded-lg border border-border bg-surface p-4 text-left transition-colors hover:bg-muted/50',
              status === s && 'ring-2 ring-primary',
            )}
          >
            <div className="text-xs text-fg-secondary">{EV_STATUS[s][0]}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{counts[s]}</div>
          </button>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Evidências</CardTitle>
          <div className="flex items-center gap-2">
            {control && (
              <Badge tone="primary">
                Filtrado por controlo
                <button
                  type="button"
                  aria-label="Remover filtro"
                  onClick={() => {
                    const n = new URLSearchParams(params);
                    n.delete('control');
                    setParams(n);
                  }}
                >
                  <X className="size-3" />
                </button>
              </Badge>
            )}
            <Input
              aria-label="Pesquisar evidências"
              placeholder="Pesquisar título, ficheiro ou controlo…"
              className="h-8 w-64 text-xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </CardHeader>
        {q.isLoading && <Spinner className="mx-auto my-10 block" />}
        <ErrorText>{q.error?.message}</ErrorText>
        {q.data && rows.length === 0 && (
          <EmptyState icon={FileCheck2} title="Sem evidências">
            Carregue documentos, exportações ou capturas que demonstrem a execução dos controlos, ou configure
            um coletor automático.
          </EmptyState>
        )}
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-left text-xs text-fg-secondary">
                <tr>
                  <th className="px-5 py-2 font-medium">Evidência</th>
                  <th className="px-3 py-2 font-medium">Controlos</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                  <th className="px-3 py-2 font-medium">Válida até</th>
                  <th className="px-3 py-2 font-medium">Origem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((e) => (
                  <tr key={e.id} className="cursor-pointer hover:bg-muted/50" onClick={() => onOpen(e.id)}>
                    <td className="px-5 py-3">
                      <div className="font-medium text-fg">{e.title}</div>
                      <div className="text-xs text-fg-muted">
                        {e.extension.toUpperCase()} · {fmtSize(e.fileSizeBytes)} · {fmtDate(e.createdAt)}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        {e.controls.slice(0, 3).map((c) => (
                          <Badge key={c.organizationControlId} tone="primary" title={c.title}>
                            {c.code}
                          </Badge>
                        ))}
                        {e.controls.length > 3 && <Badge>+{e.controls.length - 3}</Badge>}
                        {!e.controls.length && <span className="text-xs text-fg-muted">sem ligação</span>}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={EV_STATUS[e.status][1]}>{EV_STATUS[e.status][0]}</Badge>
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      {fmtDate(e.validUntil)}
                      {e.daysToExpiry !== null && e.daysToExpiry >= 0 && e.daysToExpiry <= 30 && (
                        <div className="text-xs text-warning">{e.daysToExpiry} dias</div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-fg-secondary">
                      {SOURCE[e.sourceType]}
                      <div className="text-fg-muted">{e.collectorName ?? e.uploaderName ?? ''}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

/** Seletor de controlos com pesquisa (vários). */
export function ControlPicker({
  controls,
  value,
  onChange,
  single,
}: {
  controls: OrgControl[];
  value: string[];
  onChange: (v: string[]) => void;
  single?: boolean;
}) {
  const [f, setF] = useState('');
  const list = controls.filter((c) => !f || `${c.code} ${c.title}`.toLowerCase().includes(f.toLowerCase()));
  return (
    <div className="rounded-md border border-border">
      <Input
        aria-label="Filtrar controlos"
        placeholder="Filtrar por código ou título…"
        className="h-8 rounded-b-none border-0 border-b text-xs"
        value={f}
        onChange={(e) => setF(e.target.value)}
      />
      <ul className="max-h-48 overflow-y-auto text-xs">
        {list.slice(0, 200).map((c) => (
          <li key={c.id}>
            <label className="flex cursor-pointer items-start gap-2 px-3 py-1.5 hover:bg-muted/50">
              <input
                type={single ? 'radio' : 'checkbox'}
                name="control-picker"
                checked={value.includes(c.id)}
                onChange={(e) =>
                  onChange(
                    single ? [c.id] : e.target.checked ? [...value, c.id] : value.filter((x) => x !== c.id),
                  )
                }
              />
              <span>
                <span className="font-medium">{c.code}</span> {c.title}
                <span className="text-fg-muted"> · {c.framework}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

function UploadDialog({
  orgId,
  onClose,
  onDone,
}: {
  orgId: string;
  onClose: () => void;
  onDone: (id: string) => void;
}) {
  const qc = useQueryClient();
  const controls = useOrgControls(orgId);
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ title: '', description: '', validFrom: '', validUntil: '' });
  const [ctl, setCtl] = useState<string[]>([]);
  const m = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('file', file!);
      form.append('title', f.title.trim());
      if (f.description.trim()) form.append('description', f.description.trim());
      if (f.validFrom) form.append('validFrom', f.validFrom);
      if (f.validUntil) form.append('validUntil', f.validUntil);
      if (ctl.length) form.append('organizationControlIds', ctl.join(','));
      return uploadForm<EvidenceDetail & { duplicateOf: { id: string; title: string } | null }>(
        `/organizations/${orgId}/evidences/upload`,
        form,
      );
    },
    onSuccess: (e) => {
      void qc.invalidateQueries({ queryKey: ['evidences', orgId] });
      if (e.duplicateOf)
        window.alert(`Atenção: conteúdo idêntico a "${e.duplicateOf.title}" (mesmo SHA-256).`);
      onClose();
      onDone(e.id);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Carregar evidência" className="w-[min(94vw,40rem)]">
        <div className="space-y-4">
          <Field label="Ficheiro (PDF, imagem, Office, CSV, JSON, texto; máx. 50 MB)" htmlFor="ev-file">
            <Input
              id="ev-file"
              type="file"
              onChange={(e) => {
                const x = e.target.files?.[0] ?? null;
                setFile(x);
                if (x && !f.title) setF({ ...f, title: x.name.replace(/\.[^.]+$/, '') });
              }}
            />
          </Field>
          <Field label="Título" htmlFor="ev-title">
            <Input id="ev-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </Field>
          <Field label="Descrição" htmlFor="ev-desc">
            <Textarea
              id="ev-desc"
              rows={2}
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Válida desde" htmlFor="ev-from">
              <Input
                id="ev-from"
                type="date"
                value={f.validFrom}
                onChange={(e) => setF({ ...f, validFrom: e.target.value })}
              />
            </Field>
            <Field label="Válida até (vazio = sem prazo)" htmlFor="ev-until">
              <Input
                id="ev-until"
                type="date"
                value={f.validUntil}
                onChange={(e) => setF({ ...f, validUntil: e.target.value })}
              />
            </Field>
          </div>
          <div>
            <div className="mb-1 text-sm font-medium">Controlos demonstrados ({ctl.length})</div>
            {controls.data && <ControlPicker controls={controls.data} value={ctl} onChange={setCtl} />}
          </div>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={!file || f.title.trim().length < 2}
              onClick={() => m.mutate()}
            >
              <Upload /> Carregar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EvidenceDrawer({ orgId, id, onDeleted }: { orgId: string; id: string; onDeleted: () => void }) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: perms } = usePermissions();
  const canWrite = !!perms?.permissions['evidence.submit']?.write;
  const canReview = !!perms?.permissions['audits.manage']?.scopes.some((s) => MANAGE_SCOPES.includes(s));
  const controls = useOrgControls(orgId);
  const q = useQuery({
    queryKey: ['evidence', orgId, id],
    queryFn: () => orgApi<EvidenceDetail>(`/organizations/${orgId}/evidences/${id}`),
  });
  const e = q.data;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['evidence', orgId, id] });
    void qc.invalidateQueries({ queryKey: ['evidences', orgId] });
  };
  const [verify, setVerify] = useState<{ ok: boolean; actual: string | null; checkedAt?: string } | null>(
    null,
  );
  const [adding, setAdding] = useState('');
  const [editing, setEditing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const verifyM = useMutation({
    mutationFn: () =>
      orgApi<{ ok: boolean; actual: string | null; checkedAt?: string }>(
        `/organizations/${orgId}/evidences/${id}/verify`,
      ),
    onSuccess: setVerify,
  });
  const link = useMutation({
    mutationFn: (organizationControlId: string) =>
      orgApi(`/organizations/${orgId}/evidences/${id}/controls`, {
        method: 'POST',
        body: { organizationControlId },
      }),
    onSuccess: () => {
      setAdding('');
      refresh();
    },
  });
  const unlink = useMutation({
    mutationFn: (oc: string) =>
      orgApi(`/organizations/${orgId}/evidences/${id}/controls/${oc}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const del = useMutation({
    mutationFn: () => orgApi(`/organizations/${orgId}/evidences/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['evidences', orgId] });
      onDeleted();
    },
  });
  const dl = useMutation({
    mutationFn: () =>
      download(
        `/organizations/${orgId}/evidences/${id}/download`,
        e?.originalFilename ?? `evidencia.${e?.extension}`,
      ),
  });
  const linked = new Set(e?.controls.map((c) => c.organizationControlId));
  return (
    <DrawerContent
      title={e?.title ?? 'Evidência'}
      description={e ? `${SOURCE[e.sourceType]} · ${fmtDateTime(e.createdAt)}` : undefined}
    >
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>
        {(q.error ?? link.error ?? unlink.error ?? del.error ?? dl.error ?? verifyM.error)?.message}
      </ErrorText>
      {e && (
        <div className="space-y-6 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={EV_STATUS[e.status][1]}>{EV_STATUS[e.status][0]}</Badge>
            <span className="text-fg-secondary">
              Válida de {fmtDate(e.validFrom)} até {e.validUntil ? fmtDate(e.validUntil) : 'sem prazo'}
            </span>
            {canWrite && (canReview || e.uploadedBy === me?.user.id) && (
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setEditing(true)}>
                Editar
              </Button>
            )}
          </div>
          {e.status === 'REJECTED' && e.rejectionReason && (
            <p className="rounded-md bg-critical-soft px-3 py-2 text-critical">
              Rejeitada: {e.rejectionReason}
            </p>
          )}
          {e.description && <p className="whitespace-pre-wrap text-fg-secondary">{e.description}</p>}
          <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-xs">
            <dt className="text-fg-muted">Ficheiro</dt>
            <dd>{e.originalFilename ?? '—'}</dd>
            <dt className="text-fg-muted">Tipo e tamanho</dt>
            <dd>
              {e.mimeType} · {fmtSize(e.fileSizeBytes)}
            </dd>
            <dt className="text-fg-muted">Carregada por</dt>
            <dd>{e.collectorName ? `Coletor "${e.collectorName}"` : (e.uploaderName ?? '—')}</dd>
            <dt className="text-fg-muted">SHA-256</dt>
            <dd className="font-mono break-all">{e.sha256Hash}</dd>
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" loading={dl.isPending} onClick={() => dl.mutate()}>
              <Download /> Descarregar
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={verifyM.isPending}
              onClick={() => verifyM.mutate()}
            >
              <ShieldCheck /> Verificar integridade
            </Button>
          </div>
          {verify && (
            <p
              className={cn(
                'rounded-md px-3 py-2 text-xs',
                verify.ok ? 'bg-success-soft text-success' : 'bg-critical-soft text-critical',
              )}
            >
              {verify.ok
                ? `Íntegra: o ficheiro confere com o SHA-256 registado (${fmtDateTime(verify.checkedAt)}).`
                : `FALHA DE INTEGRIDADE: hash atual ${verify.actual ?? 'ficheiro em falta'}. O CISO foi notificado.`}
            </p>
          )}

          <section>
            <h3 className="mb-2 font-semibold text-fg">Controlos demonstrados</h3>
            <ul className="divide-y divide-border rounded-md border border-border">
              {e.controls.map((c) => (
                <li key={c.organizationControlId} className="flex items-center gap-2 px-3 py-2">
                  <Badge tone="primary">{c.code}</Badge>
                  <span className="flex-1">{c.title}</span>
                  {canWrite && (
                    <button
                      type="button"
                      aria-label={`Desligar ${c.code}`}
                      className="text-fg-muted hover:text-critical"
                      onClick={() => unlink.mutate(c.organizationControlId)}
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </li>
              ))}
              {!e.controls.length && (
                <li className="px-3 py-2 text-fg-muted">Ainda não ligada a nenhum controlo.</li>
              )}
            </ul>
            {canWrite && controls.data && (
              <div className="mt-2 flex gap-2">
                <Select
                  aria-label="Ligar a controlo"
                  className="h-8 flex-1 text-xs"
                  value={adding}
                  onChange={(x) => setAdding(x.target.value)}
                >
                  <option value="">Ligar a outro controlo…</option>
                  {controls.data
                    .filter((c) => !linked.has(c.id))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.title}
                      </option>
                    ))}
                </Select>
                <Button
                  size="sm"
                  disabled={!adding}
                  loading={link.isPending}
                  onClick={() => link.mutate(adding)}
                >
                  <Plus /> Ligar
                </Button>
              </div>
            )}
          </section>

          {e.auditRequests.length > 0 && (
            <section>
              <h3 className="mb-2 font-semibold text-fg">Entregue em auditorias</h3>
              <ul className="space-y-1 text-xs">
                {e.auditRequests.map((r) => (
                  <li key={r.id}>
                    <a className="text-primary hover:underline" href={`/audits?id=${r.auditId}&tab=pbc`}>
                      {r.description}
                    </a>{' '}
                    <Badge>{r.status}</Badge>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            {canReview && e.status !== 'REJECTED' && (
              <Button size="sm" variant="secondary" onClick={() => setRejecting(true)}>
                Rejeitar
              </Button>
            )}
            {canWrite && (
              <Button
                size="sm"
                variant="ghost"
                className="text-critical"
                loading={del.isPending}
                onClick={() =>
                  window.confirm('Remover definitivamente esta evidência e o ficheiro?') && del.mutate()
                }
              >
                Remover
              </Button>
            )}
          </div>
        </div>
      )}
      {e && editing && (
        <EditEvidence orgId={orgId} e={e} onClose={() => setEditing(false)} onSaved={refresh} />
      )}
      {e && rejecting && (
        <RejectEvidence orgId={orgId} id={e.id} onClose={() => setRejecting(false)} onSaved={refresh} />
      )}
    </DrawerContent>
  );
}

function EditEvidence({
  orgId,
  e,
  onClose,
  onSaved,
}: {
  orgId: string;
  e: EvidenceRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({
    title: e.title,
    description: e.description ?? '',
    validFrom: e.validFrom,
    validUntil: e.validUntil ?? '',
  });
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/evidences/${e.id}`, {
        method: 'PATCH',
        body: {
          title: f.title,
          description: f.description || null,
          validFrom: f.validFrom,
          validUntil: f.validUntil || null,
        },
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Editar evidência">
        <div className="space-y-4">
          <Field label="Título" htmlFor="ee-title">
            <Input id="ee-title" value={f.title} onChange={(x) => setF({ ...f, title: x.target.value })} />
          </Field>
          <Field label="Descrição" htmlFor="ee-desc">
            <Textarea
              id="ee-desc"
              rows={2}
              value={f.description}
              onChange={(x) => setF({ ...f, description: x.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Válida desde" htmlFor="ee-from">
              <Input
                id="ee-from"
                type="date"
                value={f.validFrom}
                onChange={(x) => setF({ ...f, validFrom: x.target.value })}
              />
            </Field>
            <Field label="Válida até" htmlFor="ee-until">
              <Input
                id="ee-until"
                type="date"
                value={f.validUntil}
                onChange={(x) => setF({ ...f, validUntil: x.target.value })}
              />
            </Field>
          </div>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={m.isPending} onClick={() => m.mutate()}>
              Guardar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RejectEvidence({
  orgId,
  id,
  onClose,
  onSaved,
}: {
  orgId: string;
  id: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/evidences/${id}/reject`, { method: 'POST', body: { reason } }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Rejeitar evidência"
        description="A evidência deixa de contar como válida para os controlos ligados."
      >
        <div className="space-y-4">
          <Field label="Motivo" htmlFor="rej-reason">
            <Textarea id="rej-reason" rows={3} value={reason} onChange={(x) => setReason(x.target.value)} />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={m.isPending} disabled={reason.trim().length < 5} onClick={() => m.mutate()}>
              Rejeitar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Collectors({ orgId }: { orgId: string }) {
  const qc = useQueryClient();
  const { data: perms } = usePermissions();
  const roles = perms?.roles ?? [];
  const canManage =
    !!perms?.permissions['evidence.submit']?.scopes.includes('FULL') &&
    roles.some((r) => r !== 'CONTROL_OWNER');
  const controls = useOrgControls(orgId);
  const q = useQuery({
    queryKey: ['collectors', orgId],
    queryFn: () => orgApi<Collector[]>(`/organizations/${orgId}/evidence-collectors`),
  });
  const [creating, setCreating] = useState(false);
  const [token, setToken] = useState<{ name: string; token: string } | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['collectors', orgId] });
  const rotate = useMutation({
    mutationFn: (c: Collector) =>
      orgApi<{ token: string; name: string }>(`/organizations/${orgId}/evidence-collectors/${c.id}/rotate`, {
        method: 'POST',
      }),
    onSuccess: (r) => {
      setToken({ name: r.name, token: r.token });
      refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: (c: Collector) =>
      orgApi(`/organizations/${orgId}/evidence-collectors/${c.id}`, {
        method: 'PATCH',
        body: { isActive: !c.isActive },
      }),
    onSuccess: refresh,
  });
  const del = useMutation({
    mutationFn: (c: Collector) =>
      orgApi(`/organizations/${orgId}/evidence-collectors/${c.id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Coletores automáticos</CardTitle>
        {canManage && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus /> Novo coletor
          </Button>
        )}
      </CardHeader>
      <p className="px-5 pb-3 text-xs text-fg-secondary">
        Cada coletor tem um token próprio, ligado a um controlo. Os sistemas externos (scanners, SIEM,
        backups) enviam evidências para{' '}
        <code className="rounded bg-muted px-1">POST /api/v1/integrations/webhooks/evidence</code> com{' '}
        <code className="rounded bg-muted px-1">Authorization: Bearer &lt;token&gt;</code>. O token só é
        mostrado na criação e na rotação.
      </p>
      <ErrorText>{(q.error ?? rotate.error ?? toggle.error ?? del.error)?.message}</ErrorText>
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      {q.data?.length === 0 && (
        <EmptyState icon={KeyRound} title="Sem coletores">
          Automatize a recolha de evidências recorrentes (varrimentos, relatórios de backups, exportações do
          SIEM).
        </EmptyState>
      )}
      {!!q.data?.length && (
        <table className="w-full text-sm">
          <thead className="border-b border-border text-left text-xs text-fg-secondary">
            <tr>
              <th className="px-5 py-2 font-medium">Coletor</th>
              <th className="px-3 py-2 font-medium">Controlo</th>
              <th className="px-3 py-2 font-medium">Último envio</th>
              <th className="px-3 py-2 font-medium">Token</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {q.data.map((c) => (
              <tr key={c.id} className={cn(!c.isActive && 'opacity-60')}>
                <td className="px-5 py-3">
                  <div className="font-medium">{c.name}</div>
                  <div className="text-xs text-fg-muted">
                    {c.receivedCount} envios · validade das evidências {c.validityDays} dias
                  </div>
                </td>
                <td className="px-3 py-3">
                  <Badge tone="primary">{c.code}</Badge> <span className="text-xs">{c.title}</span>
                </td>
                <td className="px-3 py-3 text-xs">
                  {fmtDateTime(c.lastReceivedAt)}
                  {c.stale && <div className="text-warning">Sem dados dentro do prazo de validade</div>}
                </td>
                <td className="px-3 py-3 text-xs">
                  <code>{c.tokenPrefix ?? '—'}…</code>
                  <div
                    className={cn(
                      c.expired ? 'text-critical' : c.expiresSoon ? 'text-warning' : 'text-fg-muted',
                    )}
                  >
                    {c.expired ? 'Expirado' : `Expira ${fmtDate(c.expiresAt)}`}
                  </div>
                  {!c.isActive && <Badge>Inativo</Badge>}
                </td>
                <td className="space-x-1 px-3 py-3 text-right whitespace-nowrap">
                  {canManage && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => rotate.mutate(c)}>
                        Rodar token
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => toggle.mutate(c)}>
                        {c.isActive ? 'Desativar' : 'Ativar'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-critical"
                        onClick={() => window.confirm(`Remover o coletor "${c.name}"?`) && del.mutate(c)}
                      >
                        Remover
                      </Button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {creating && controls.data && (
        <NewCollector
          orgId={orgId}
          controls={controls.data}
          onClose={() => setCreating(false)}
          onCreated={(r) => {
            refresh();
            setToken(r);
          }}
        />
      )}
      {token && <TokenDialog name={token.name} token={token.token} onClose={() => setToken(null)} />}
    </Card>
  );
}

function NewCollector({
  orgId,
  controls,
  onClose,
  onCreated,
}: {
  orgId: string;
  controls: OrgControl[];
  onClose: () => void;
  onCreated: (r: { name: string; token: string }) => void;
}) {
  const [f, setF] = useState({ name: '', validityDays: 30 });
  const [ctl, setCtl] = useState<string[]>([]);
  const m = useMutation({
    mutationFn: () =>
      orgApi<{ name: string; token: string }>(`/organizations/${orgId}/evidence-collectors`, {
        method: 'POST',
        body: { name: f.name, organizationControlId: ctl[0], validityDays: f.validityDays },
      }),
    onSuccess: (r) => {
      onClose();
      onCreated(r);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Novo coletor automático" className="w-[min(94vw,36rem)]">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
            <Field label="Nome" htmlFor="col-name">
              <Input
                id="col-name"
                value={f.name}
                onChange={(e) => setF({ ...f, name: e.target.value })}
                placeholder="Scanner de vulnerabilidades"
              />
            </Field>
            <Field label="Validade (dias)" htmlFor="col-days">
              <Input
                id="col-days"
                type="number"
                min={1}
                max={730}
                value={f.validityDays}
                onChange={(e) => setF({ ...f, validityDays: Number(e.target.value) })}
              />
            </Field>
          </div>
          <div>
            <div className="mb-1 text-sm font-medium">Controlo de destino</div>
            <ControlPicker controls={controls} value={ctl} onChange={setCtl} single />
          </div>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={f.name.trim().length < 2 || !ctl.length}
              onClick={() => m.mutate()}
            >
              Criar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TokenDialog({ name, token, onClose }: { name: string; token: string; onClose: () => void }) {
  const example = `curl -X POST ${window.location.origin}/api/v1/integrations/webhooks/evidence \\
  -H "Authorization: Bearer ${token}" \\
  -F "file=@relatorio.pdf" -F "title=Relatório semanal"`;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Token do coletor "${name}"`}
        description="Copie-o agora: não volta a ser mostrado."
        className="w-[min(94vw,40rem)]"
      >
        <div className="space-y-3 text-sm">
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded bg-muted px-2 py-1 font-mono text-xs break-all">{token}</code>
            <Button
              size="sm"
              variant="secondary"
              aria-label="Copiar token"
              onClick={() => void navigator.clipboard?.writeText(token)}
            >
              <Copy />
            </Button>
          </div>
          <p className="text-xs text-fg-secondary">Exemplo de envio:</p>
          <pre className="overflow-x-auto rounded bg-muted p-2 text-[11px]">{example}</pre>
          <div className="flex justify-end">
            <Button onClick={onClose}>Fechei e guardei o token</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
