import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, FileCheck2, Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent, DrawerContent } from '../../components/ui/dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { useActiveOrg, usePermissions } from '../../hooks/useMe';
import { fmtDateTime, MANAGE_SCOPES, orgApi } from '../../lib/org-api';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import { fmtDate } from '../vciso/types';
import { NewPolicyChooser, TemplateDialog, UploadDialog, type NewMode } from './NewPolicy';
import { Markdown } from '../../components/Markdown';
import { PolicyAiPanel, VersionAiAssist } from './PolicyAi';
import { PolicyControlsCard } from './PolicyControlsCard';

type Scope = 'MANDATORY_GROUP' | 'RECOMMENDED_GROUP' | 'LOCAL';
type VStatus = 'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'PUBLISHED' | 'ARCHIVED';

interface PolicyRow {
  id: string;
  code: string;
  title: string;
  scope: Scope;
  ownerName: string;
  inherited: boolean;
  templateId?: string | null;
  reviewCycleMonths: number;
  nextReviewDate: string | null;
  reviewOverdue: boolean;
  currentVersion: { id: string; versionNumber: string; publishedAt: string | null } | null;
  latestVersion: { id: string; versionNumber: string; status: VStatus } | null;
  acknowledgments: { total: number; done: number; pendingForMe: boolean } | null;
  addendumStatus: VStatus | null;
}

interface Addendum {
  id: string;
  contentMarkdown: string;
  status: VStatus;
  sha256Hash: string | null;
  approvedAt: string | null;
}

interface Version {
  id: string;
  versionNumber: string;
  contentMarkdown: string;
  changeSummary: string | null;
  status: VStatus;
  sha256Hash: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  approvalIp: string | null;
  publishedAt: string | null;
  createdAt: string;
  addendum: Addendum | null;
}

interface PolicyDetail extends Omit<
  PolicyRow,
  'currentVersion' | 'latestVersion' | 'acknowledgments' | 'addendumStatus' | 'ownerName'
> {
  versions: Version[];
  can: {
    author: boolean;
    approve: boolean;
    publish: boolean;
    addendum: boolean;
    approveAddendum: boolean;
    campaign: boolean;
  };
}

interface PendingAck {
  policyVersionId: string;
  policyId: string;
  code: string;
  title: string;
  versionNumber: string;
  requestedAt: string;
}

const SCOPE = {
  MANDATORY_GROUP: ['Obrigatória (grupo)', 'critical'],
  RECOMMENDED_GROUP: ['Recomendada (grupo)', 'accent'],
  LOCAL: ['Local', 'neutral'],
} as const;
export const VSTATUS = {
  DRAFT: ['Rascunho', 'neutral'],
  IN_REVIEW: ['Em revisão', 'warning'],
  APPROVED: ['Aprovada', 'primary'],
  PUBLISHED: ['Publicada', 'success'],
  ARCHIVED: ['Arquivada', 'neutral'],
} as const;

/** Políticas & Aprovações (secção 4.4): ciclo de vida, assinatura com MFA, adendas locais e tomada de conhecimento. */
export function PoliciesPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const groupAuthor =
    org?.orgType === 'HOLDING' &&
    (!!perms?.permissions['policies.group.publish']?.write ||
      !!perms?.permissions['policies.group.approve']?.write);
  const localAuthor =
    !!perms?.permissions['policies.local.approve']?.scopes.some((s) => MANAGE_SCOPES.includes(s)) ||
    !!perms?.permissions['risks.edit']?.scopes.some((s) => MANAGE_SCOPES.includes(s));
  const [creating, setCreating] = useState<NewMode | null>(null);
  const [params, setParams] = useSearchParams();
  const openId = params.get('id');

  const list = useQuery({
    queryKey: ['policies', orgId],
    queryFn: () => orgApi<PolicyRow[]>(`/organizations/${orgId}/policies`),
    enabled: !!orgId,
  });
  const mine = useQuery({
    queryKey: ['policy-acks-mine', orgId],
    queryFn: () => orgApi<PendingAck[]>(`/organizations/${orgId}/policy-acknowledgments/mine`),
    enabled: !!orgId,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Políticas & Aprovações"
        subtitle={`${org?.name ?? ''} · Políticas da entidade e políticas de grupo herdadas, com aprovação assinada (MFA, SHA-256) e tomada de conhecimento.`}
        actions={
          (groupAuthor || localAuthor) && (
            <Button onClick={() => setCreating('choose')}>
              <Plus /> Nova política
            </Button>
          )
        }
      />

      {!!mine.data?.length && (
        <Card className="border-warning/40 bg-warning/5">
          <CardBody className="flex flex-wrap items-center gap-3">
            <BellRing className="size-5 text-warning" aria-hidden />
            <span className="text-sm text-fg">
              Tem <strong>{mine.data.length}</strong> política(s) para ler e confirmar a tomada de
              conhecimento:
            </span>
            {mine.data.map((m) => (
              <Button
                key={m.policyVersionId}
                size="sm"
                variant="secondary"
                onClick={() => setParams({ id: m.policyId })}
              >
                {m.code} v{m.versionNumber}
              </Button>
            ))}
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Biblioteca de políticas</CardTitle>
        </CardHeader>
        {list.isLoading && <Spinner className="mx-auto my-10 block" />}
        <ErrorText>{list.error?.message}</ErrorText>
        {list.data?.length === 0 && (
          <EmptyState icon={FileCheck2} title="Sem políticas">
            Crie a política de segurança da informação e as políticas temáticas. As políticas de grupo da
            Holding aparecem aqui automaticamente.
          </EmptyState>
        )}
        {!!list.data?.length && (
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-fg-secondary">
              <tr>
                <th className="px-5 py-2 font-medium">Política</th>
                <th className="px-3 py-2 font-medium">Âmbito</th>
                <th className="px-3 py-2 font-medium">Versão em vigor</th>
                <th className="px-3 py-2 font-medium">Em curso</th>
                <th className="px-3 py-2 font-medium">Próxima revisão</th>
                <th className="px-3 py-2 font-medium">Conhecimento</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {list.data.map((p) => (
                <tr
                  key={p.id}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => setParams({ id: p.id })}
                >
                  <td className="px-5 py-3">
                    <div className="font-mono text-xs text-fg-secondary">{p.code}</div>
                    <div className="font-medium text-fg">{p.title}</div>
                    {p.inherited && <div className="text-xs text-fg-muted">Herdada de {p.ownerName}</div>}
                  </td>
                  <td className="px-3 py-3">
                    <Badge tone={SCOPE[p.scope][1]}>{SCOPE[p.scope][0]}</Badge>
                    {p.addendumStatus && (
                      <Badge tone="neutral" className="ml-1">
                        Adenda: {VSTATUS[p.addendumStatus][0]}
                      </Badge>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {p.currentVersion ? (
                      `v${p.currentVersion.versionNumber} · ${fmtDate(p.currentVersion.publishedAt)}`
                    ) : (
                      <span className="text-fg-muted">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {p.latestVersion &&
                    p.latestVersion.status !== 'PUBLISHED' &&
                    p.latestVersion.status !== 'ARCHIVED' ? (
                      <Badge tone={VSTATUS[p.latestVersion.status][1]}>
                        v{p.latestVersion.versionNumber} {VSTATUS[p.latestVersion.status][0]}
                      </Badge>
                    ) : (
                      <span className="text-fg-muted">—</span>
                    )}
                  </td>
                  <td
                    className={cn('px-3 py-3 tabular-nums', p.reviewOverdue && 'font-medium text-critical')}
                  >
                    {fmtDate(p.nextReviewDate)}
                  </td>
                  <td className="px-3 py-3">
                    {p.acknowledgments ? (
                      <div className="w-28">
                        <div className="h-1.5 rounded-full bg-muted">
                          <div
                            className="h-1.5 rounded-full bg-success"
                            style={{
                              width: `${(100 * p.acknowledgments.done) / Math.max(1, p.acknowledgments.total)}%`,
                            }}
                          />
                        </div>
                        <div className="mt-1 text-xs text-fg-muted">
                          {p.acknowledgments.done}/{p.acknowledgments.total}
                        </div>
                      </div>
                    ) : (
                      <span className="text-fg-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {orgId && creating === 'choose' && (
        <NewPolicyChooser onPick={setCreating} onClose={() => setCreating(null)} />
      )}
      {orgId && creating === 'template' && (
        <TemplateDialog
          orgId={orgId}
          groupAuthor={groupAuthor}
          onClose={() => setCreating(null)}
          onCreated={(id) => setParams({ id })}
        />
      )}
      {orgId && creating === 'upload' && (
        <UploadDialog
          orgId={orgId}
          groupAuthor={groupAuthor}
          onClose={() => setCreating(null)}
          onCreated={(id) => setParams({ id })}
        />
      )}
      {orgId && creating === 'blank' && (
        <CreateDialog
          orgId={orgId}
          groupAuthor={groupAuthor}
          onClose={() => setCreating(null)}
          onCreated={(id) => setParams({ id })}
        />
      )}
      {orgId && openId && (
        <Dialog open onOpenChange={(o) => !o && setParams({})}>
          <PolicyDrawer orgId={orgId} id={openId} pending={mine.data ?? []} />
        </Dialog>
      )}
    </div>
  );
}

function CreateDialog({
  orgId,
  groupAuthor,
  onClose,
  onCreated,
}: {
  orgId: string;
  groupAuthor: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    code: '',
    title: '',
    scope: (groupAuthor ? 'MANDATORY_GROUP' : 'LOCAL') as Scope,
    reviewCycleMonths: 12,
    contentMarkdown: '',
  });
  const m = useMutation({
    mutationFn: () =>
      orgApi<PolicyDetail>(`/organizations/${orgId}/policies`, {
        method: 'POST',
        body: { ...f, contentMarkdown: f.contentMarkdown || undefined },
      }),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ['policies', orgId] });
      onClose();
      onCreated(p.id);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Nova política" className="w-[min(92vw,42rem)]">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Código" htmlFor="pol-code">
              <Input
                id="pol-code"
                value={f.code}
                onChange={(e) => setF({ ...f, code: e.target.value })}
                required
                placeholder="POL-SI-01"
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Título" htmlFor="pol-title">
                <Input
                  id="pol-title"
                  value={f.title}
                  onChange={(e) => setF({ ...f, title: e.target.value })}
                  required
                />
              </Field>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Âmbito"
              htmlFor="pol-scope"
              hint={groupAuthor ? 'As políticas de grupo aplicam-se a todas as subsidiárias.' : undefined}
            >
              <Select
                id="pol-scope"
                value={f.scope}
                onChange={(e) => setF({ ...f, scope: e.target.value as Scope })}
              >
                {groupAuthor && <option value="MANDATORY_GROUP">Obrigatória para o grupo</option>}
                {groupAuthor && <option value="RECOMMENDED_GROUP">Recomendada para o grupo</option>}
                <option value="LOCAL">Local (só esta entidade)</option>
              </Select>
            </Field>
            <Field label="Ciclo de revisão (meses)" htmlFor="pol-cycle">
              <Input
                id="pol-cycle"
                type="number"
                min={1}
                max={60}
                value={f.reviewCycleMonths}
                onChange={(e) => setF({ ...f, reviewCycleMonths: Number(e.target.value) })}
              />
            </Field>
          </div>
          <Field
            label="Conteúdo (Markdown)"
            htmlFor="pol-content"
            hint="Opcional: cria logo a versão 1.0 em rascunho."
          >
            <Textarea
              id="pol-content"
              rows={8}
              className="font-mono text-xs"
              value={f.contentMarkdown}
              onChange={(e) => setF({ ...f, contentMarkdown: e.target.value })}
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending}>
              Criar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PolicyDrawer({ orgId, id, pending }: { orgId: string; id: string; pending: PendingAck[] }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['policy', orgId, id],
    queryFn: () => orgApi<PolicyDetail>(`/organizations/${orgId}/policies/${id}`),
  });
  const p = q.data;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['policy', orgId, id] });
    void qc.invalidateQueries({ queryKey: ['policies', orgId] });
    void qc.invalidateQueries({ queryKey: ['policy-acks-mine', orgId] });
  };
  const act = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) =>
      orgApi(`/organizations/${orgId}${path}`, { method: 'POST', body }),
    onSuccess: refresh,
  });
  const [, setSearch] = useSearchParams();
  const del = useMutation({
    mutationFn: () => orgApi(`/organizations/${orgId}/policies/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['policies', orgId] });
      setSearch({});
    },
  });
  const [editing, setEditing] = useState<Version | 'new' | null>(null);
  const [addendumFor, setAddendumFor] = useState<Version | null>(null);
  const [acksFor, setAcksFor] = useState<string | null>(null);
  const current = p?.versions.find((v) => v.status === 'PUBLISHED');
  const open = p?.versions.find((v) => ['DRAFT', 'IN_REVIEW', 'APPROVED'].includes(v.status));
  const myPending = current && pending.some((a) => a.policyVersionId === current.id);

  return (
    <DrawerContent
      title={p ? `${p.code} — ${p.title}` : 'Política'}
      description={p ? `${SCOPE[p.scope][0]} · revisão a cada ${p.reviewCycleMonths} meses` : undefined}
    >
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{q.error?.message ?? act.error?.message ?? del.error?.message}</ErrorText>
      {p && (
        <div className="space-y-5">
          {myPending && current && (
            <div className="flex items-center gap-3 rounded-md border border-warning/40 bg-warning/5 p-3 text-sm">
              <span className="flex-1">Leia a versão em vigor e confirme a tomada de conhecimento.</span>
              <Button
                size="sm"
                loading={act.isPending}
                onClick={() => act.mutate({ path: `/policy-versions/${current.id}/acknowledge` })}
              >
                Li e tomei conhecimento
              </Button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {p.can.author && !open && (
              <Button size="sm" onClick={() => setEditing('new')}>
                <Plus /> Nova versão
              </Button>
            )}
            {p.can.campaign && current && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={act.isPending}
                  onClick={() => act.mutate({ path: `/policy-versions/${current.id}/campaign`, body: {} })}
                >
                  Pedir tomada de conhecimento
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAcksFor(current.id)}>
                  Ver confirmações
                </Button>
              </>
            )}
          </div>

          {p.can.author &&
            !p.inherited &&
            !p.versions.some((v) => ['APPROVED', 'PUBLISHED', 'ARCHIVED'].includes(v.status)) && (
              <div className="flex items-center justify-between rounded-md border border-border p-3 text-sm">
                <span className="text-fg-secondary">
                  Esta política nunca foi aprovada e pode ser eliminada.
                </span>
                <Button
                  size="sm"
                  variant="danger"
                  loading={del.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Eliminar a política ${p.code} e todas as suas versões em rascunho/revisão?`,
                      )
                    )
                      del.mutate();
                  }}
                >
                  Eliminar política
                </Button>
              </div>
            )}

          <PolicyControlsCard orgId={orgId} policyId={p.id} canEdit={p.can.author} />

          {p.can.author && (
            <PolicyAiPanel
              orgId={orgId}
              policyId={p.id}
              onApplied={refresh}
              blockedBy={
                open && open.status !== 'DRAFT'
                  ? `A versão ${open.versionNumber} está ${open.status === 'IN_REVIEW' ? 'em revisão' : 'aprovada por publicar'}: não é possível criar um rascunho até ser devolvida ou publicada.`
                  : undefined
              }
            />
          )}

          {p.versions.map((v) => (
            <section
              key={v.id}
              className={cn('rounded-md border border-border', v.status === 'ARCHIVED' && 'opacity-60')}
            >
              <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
                <span className="font-medium text-fg">v{v.versionNumber}</span>
                <Badge tone={VSTATUS[v.status][1]}>{VSTATUS[v.status][0]}</Badge>
                <span className="text-xs text-fg-muted">
                  {fmtDateTime(v.publishedAt ?? v.approvedAt ?? v.createdAt)}
                </span>
                <span className="ml-auto flex flex-wrap gap-1">
                  {p.can.author && v.status === 'DRAFT' && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(v)}>
                        Editar
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => act.mutate({ path: `/policy-versions/${v.id}/submit` })}
                      >
                        Submeter
                      </Button>
                    </>
                  )}
                  {p.can.approve && v.status === 'IN_REVIEW' && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => act.mutate({ path: `/policy-versions/${v.id}/return` })}
                      >
                        Devolver
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => act.mutate({ path: `/policy-versions/${v.id}/approve` })}
                      >
                        Aprovar (MFA)
                      </Button>
                    </>
                  )}
                  {!p.can.approve && v.status === 'IN_REVIEW' && (
                    <span className="text-xs text-fg-muted">
                      Aguarda aprovação de quem tem essa permissão
                    </span>
                  )}
                  {p.can.publish && v.status === 'APPROVED' && (
                    <Button
                      size="sm"
                      onClick={() => act.mutate({ path: `/policy-versions/${v.id}/publish` })}
                    >
                      Publicar
                    </Button>
                  )}
                  {p.can.addendum &&
                    v.status === 'PUBLISHED' &&
                    (!v.addendum || v.addendum.status === 'DRAFT') && (
                      <Button size="sm" variant="secondary" onClick={() => setAddendumFor(v)}>
                        {v.addendum ? 'Editar adenda local' : 'Adenda local'}
                      </Button>
                    )}
                </span>
              </header>
              <div className="space-y-2 px-4 py-3">
                {v.changeSummary && (
                  <p className="text-xs text-fg-secondary">Alterações: {v.changeSummary}</p>
                )}
                <PolicyText title={`${p.code} — v${v.versionNumber}`} text={v.contentMarkdown} />
                {v.sha256Hash && (
                  <p className="text-[11px] text-fg-muted">
                    Aprovada por {v.approvedByName ?? '—'} em {fmtDateTime(v.approvedAt)}{' '}
                    {v.approvalIp && `(IP ${v.approvalIp})`}
                    <span className="block font-mono break-all">SHA-256 {v.sha256Hash}</span>
                  </p>
                )}
                {v.addendum && (
                  <div className="rounded-md bg-muted/60 p-3">
                    <div className="mb-1 flex items-center gap-2 text-xs font-medium text-fg-secondary">
                      Adenda local{' '}
                      <Badge tone={VSTATUS[v.addendum.status][1]}>{VSTATUS[v.addendum.status][0]}</Badge>
                      <span className="ml-auto flex gap-1">
                        {p.can.addendum && v.addendum.status === 'DRAFT' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => act.mutate({ path: `/policy-versions/${v.id}/addendum/submit` })}
                          >
                            Submeter
                          </Button>
                        )}
                        {p.can.approveAddendum && v.addendum.status === 'IN_REVIEW' && (
                          <Button
                            size="sm"
                            onClick={() => act.mutate({ path: `/policy-versions/${v.id}/addendum/approve` })}
                          >
                            Aprovar (MFA)
                          </Button>
                        )}
                        {p.can.addendum && v.addendum.status === 'APPROVED' && (
                          <Button
                            size="sm"
                            onClick={() => act.mutate({ path: `/policy-versions/${v.id}/addendum/publish` })}
                          >
                            Publicar
                          </Button>
                        )}
                      </span>
                    </div>
                    <Markdown>{v.addendum.contentMarkdown}</Markdown>
                  </div>
                )}
              </div>
            </section>
          ))}
          {p.versions.length === 0 && <p className="text-sm text-fg-muted">Ainda sem versões.</p>}
        </div>
      )}
      {p && editing && (
        <VersionDialog
          orgId={orgId}
          policy={p}
          version={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onDone={refresh}
        />
      )}
      {addendumFor && (
        <AddendumDialog
          orgId={orgId}
          version={addendumFor}
          onClose={() => setAddendumFor(null)}
          onDone={refresh}
        />
      )}
      {acksFor && <AcksDialog orgId={orgId} versionId={acksFor} onClose={() => setAcksFor(null)} />}
    </DrawerContent>
  );
}

/** Texto da política renderizado (Markdown), com leitura em ecrã completo. */
function PolicyText({ title, text }: { title: string; text: string }) {
  const [full, setFull] = useState(false);
  return (
    <div className="space-y-1">
      <div className="max-h-96 overflow-auto rounded-md border border-border bg-surface p-4">
        <Markdown>{text}</Markdown>
      </div>
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" onClick={() => setFull(true)}>
          Ler em ecrã completo
        </Button>
      </div>
      {full && (
        <Dialog open onOpenChange={(o) => !o && setFull(false)}>
          <DialogContent title={title} className="w-[min(96vw,60rem)]">
            <Markdown className="text-base">{text}</Markdown>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function VersionDialog({
  orgId,
  policy,
  version,
  onClose,
  onDone,
}: {
  orgId: string;
  policy: PolicyDetail;
  version: Version | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const base = version ?? policy.versions.find((v) => v.status === 'PUBLISHED');
  const [content, setContent] = useState(base?.contentMarkdown ?? '');
  const [preview, setPreview] = useState(false);
  const [summary, setSummary] = useState(version?.changeSummary ?? '');
  const m = useMutation({
    mutationFn: () =>
      version
        ? orgApi(`/organizations/${orgId}/policy-versions/${version.id}`, {
            method: 'PUT',
            body: { contentMarkdown: content, changeSummary: summary || null },
          })
        : orgApi(`/organizations/${orgId}/policies/${policy.id}/versions`, {
            method: 'POST',
            body: { contentMarkdown: content, changeSummary: summary || null },
          }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={version ? `Editar v${version.versionNumber}` : 'Nova versão'}
        className="w-[min(92vw,48rem)]"
      >
        <div className="space-y-4">
          <VersionAiAssist
            orgId={orgId}
            policyId={policy.id}
            policyTemplateId={policy.templateId}
            hasContent={content.trim().length > 0}
            onResult={(md) => {
              setContent(md);
              if (!summary) setSummary('Gerado com IA; requer revisão humana');
            }}
          />
          <Field label="Resumo das alterações" htmlFor="ver-sum">
            <Input id="ver-sum" value={summary} onChange={(e) => setSummary(e.target.value)} />
          </Field>
          <div className="flex items-center justify-between">
            <label htmlFor="ver-content" className="text-sm font-medium text-fg">
              Conteúdo (Markdown)
            </label>
            <div className="flex gap-1" role="tablist" aria-label="Modo do editor">
              {(['edit', 'preview'] as const).map((m) => (
                <Button
                  key={m}
                  size="sm"
                  variant={preview === (m === 'preview') ? 'secondary' : 'ghost'}
                  role="tab"
                  aria-selected={preview === (m === 'preview')}
                  onClick={() => setPreview(m === 'preview')}
                >
                  {m === 'edit' ? 'Editar' : 'Pré-visualizar'}
                </Button>
              ))}
            </div>
          </div>
          {preview ? (
            <div className="max-h-[28rem] min-h-40 overflow-auto rounded-md border border-border p-4">
              {content.trim() ? (
                <Markdown>{content}</Markdown>
              ) : (
                <p className="text-sm text-fg-muted">Sem conteúdo.</p>
              )}
            </div>
          ) : (
            <Textarea
              id="ver-content"
              rows={16}
              className="font-mono text-xs"
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          )}
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={m.isPending} disabled={content.trim().length < 10} onClick={() => m.mutate()}>
              Guardar rascunho
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AddendumDialog({
  orgId,
  version,
  onClose,
  onDone,
}: {
  orgId: string;
  version: Version;
  onClose: () => void;
  onDone: () => void;
}) {
  const [content, setContent] = useState(version.addendum?.contentMarkdown ?? '');
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/policy-versions/${version.id}/addendum`, {
        method: 'PUT',
        body: { contentMarkdown: content },
      }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Adenda local"
        description="Especificidades da entidade que complementam a política de grupo (não a podem contrariar)."
        className="w-[min(92vw,42rem)]"
      >
        <div className="space-y-4">
          <Textarea
            aria-label="Conteúdo da adenda"
            rows={10}
            className="font-mono text-xs"
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={m.isPending} disabled={content.trim().length < 10} onClick={() => m.mutate()}>
              Guardar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AcksDialog({
  orgId,
  versionId,
  onClose,
}: {
  orgId: string;
  versionId: string;
  onClose: () => void;
}) {
  const q = useQuery({
    queryKey: ['policy-acks', orgId, versionId],
    queryFn: () =>
      orgApi<
        {
          userId: string;
          fullName: string;
          isBoardMember: boolean;
          requestedAt: string;
          acknowledgedAt: string | null;
        }[]
      >(`/organizations/${orgId}/policy-versions/${versionId}/acknowledgments`),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Tomadas de conhecimento">
        {q.isLoading && <Spinner className="mx-auto block" />}
        <ul className="max-h-96 divide-y divide-border overflow-auto text-sm">
          {q.data?.map((a) => (
            <li key={a.userId} className="flex items-center gap-2 py-2">
              <span className="flex-1">
                {a.fullName} {a.isBoardMember && <Badge tone="accent">Direção</Badge>}
              </span>
              {a.acknowledgedAt ? (
                <Badge tone="success">{fmtDate(a.acknowledgedAt)}</Badge>
              ) : (
                <Badge tone="warning">Pendente</Badge>
              )}
            </li>
          ))}
          {q.data?.length === 0 && (
            <li className="py-2 text-fg-muted">Ainda não foi pedida a tomada de conhecimento.</li>
          )}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
