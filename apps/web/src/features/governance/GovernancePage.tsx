import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GraduationCap, Plus, Target, Users } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { Tabs } from '../../components/ui/tabs';
import { useActiveOrg } from '../../hooks/useMe';
import { usePeople } from '../../hooks/usePeople';
import { fmtDateTime, fromLocalInput, orgApi } from '../../lib/org-api';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import { fmtDate } from '../vciso/types';

type Tab = 'training' | 'reviews' | 'objectives' | 'contacts';

interface TrainingRecord {
  id: string;
  userId: string;
  fullName: string;
  courseName: string;
  audience: 'BOARD' | 'STAFF' | 'PRIVILEGED_IT' | 'DEVELOPERS';
  completedAt: string | null;
  validUntil: string | null;
  state: 'PENDING' | 'VALID' | 'EXPIRING' | 'EXPIRED';
}
interface TrainingResponse {
  records: TrainingRecord[];
  stats: {
    members: number;
    trained: number;
    coverage: number;
    boardMembers: number;
    boardTrained: number;
    boardCoverage: number;
    expiringSoon: number;
    expired: number;
  };
  can: { manage: boolean };
}
interface Review {
  id: string;
  title: string | null;
  reviewDate: string;
  inputs: Record<string, unknown>;
  decisions: string;
  attendees: string[];
  approvedAt: string | null;
  approvedByName: string | null;
}
interface Objective {
  id: string;
  title: string;
  kpiCode: string | null;
  targetValue: string | null;
  currentValue: string | null;
  ownerUserId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  status: 'ON_TRACK' | 'AT_RISK' | 'OFF_TRACK' | 'ACHIEVED';
}
interface Contacts {
  cyberOfficerUserId: string | null;
  cyberOfficerName: string | null;
  contactPoint: { name: string; email: string; phone?: string | null; notes?: string | null } | null;
  vendorNotificationHours: number;
  cyberOfficerNotifiedAt: string | null;
  contactPointNotifiedAt: string | null;
  can: { manage: boolean };
}

const AUDIENCE = {
  BOARD: 'Órgão de direção',
  STAFF: 'Colaboradores',
  PRIVILEGED_IT: 'TI privilegiada',
  DEVELOPERS: 'Desenvolvimento',
};
const TSTATE = {
  PENDING: ['Por concluir', 'neutral'],
  VALID: ['Válida', 'success'],
  EXPIRING: ['A expirar', 'warning'],
  EXPIRED: ['Expirada', 'critical'],
} as const;
const OSTATUS = {
  ON_TRACK: ['Em linha', 'success'],
  AT_RISK: ['Em risco', 'warning'],
  OFF_TRACK: ['Desviado', 'critical'],
  ACHIEVED: ['Atingido', 'primary'],
} as const;

/** Formação & Revisão pela Direção (NIS2 Art. 20.º; ISO 27001 6.2, 7.2–7.3 e 9.3) e pontos de contacto. */
export function GovernancePage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) ?? 'training';
  return (
    <div className="space-y-6">
      <PageHeader
        title="Formação & Revisão pela Direção"
        subtitle={`${org?.name ?? ''} · Formação dos órgãos de direção e colaboradores, revisão do SGSI, objetivos e pontos de contacto NIS2.`}
      />
      <Tabs<Tab>
        tabs={[
          { id: 'training', label: 'Formação' },
          { id: 'reviews', label: 'Revisão pela direção' },
          { id: 'objectives', label: 'Objetivos de segurança' },
          { id: 'contacts', label: 'Pontos de contacto' },
        ]}
        active={tab}
        onChange={(t) => setParams({ tab: t })}
      />
      {orgId && tab === 'training' && <TrainingTab orgId={orgId} />}
      {orgId && tab === 'reviews' && <ReviewsTab orgId={orgId} />}
      {orgId && tab === 'objectives' && <ObjectivesTab orgId={orgId} />}
      {orgId && tab === 'contacts' && <ContactsTab orgId={orgId} />}
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'critical' | 'warning';
}) {
  return (
    <Card>
      <CardBody>
        <div className="text-xs text-fg-secondary">{label}</div>
        <div
          className={cn(
            'mt-1 text-2xl font-semibold tabular-nums',
            tone === 'critical' && 'text-critical',
            tone === 'warning' && 'text-warning',
          )}
        >
          {value}
        </div>
        {hint && <div className="text-xs text-fg-muted">{hint}</div>}
      </CardBody>
    </Card>
  );
}

function TrainingTab({ orgId }: { orgId: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['training', orgId],
    queryFn: () => orgApi<TrainingResponse>(`/organizations/${orgId}/training`),
  });
  const [adding, setAdding] = useState(false);
  const del = useMutation({
    mutationFn: (id: string) => orgApi(`/organizations/${orgId}/training/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['training', orgId] }),
  });
  const s = q.data?.stats;
  return (
    <div className="space-y-4">
      {s && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Cobertura (formação válida)"
            value={`${s.coverage}%`}
            hint={`${s.trained} de ${s.members} pessoas`}
          />
          <Stat
            label="Órgão de direção (NIS2 Art. 20.º, n.º 2)"
            value={s.boardMembers ? `${s.boardCoverage}%` : '—'}
            hint={`${s.boardTrained} de ${s.boardMembers} membros`}
            tone={s.boardMembers && s.boardCoverage < 100 ? 'warning' : undefined}
          />
          <Stat
            label="A expirar (30 dias)"
            value={String(s.expiringSoon)}
            tone={s.expiringSoon ? 'warning' : undefined}
          />
          <Stat label="Expiradas" value={String(s.expired)} tone={s.expired ? 'critical' : undefined} />
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Registos de formação</CardTitle>
          {q.data?.can.manage && (
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus /> Registar formação
            </Button>
          )}
        </CardHeader>
        {q.isLoading && <Spinner className="mx-auto my-10 block" />}
        <ErrorText>{(q.error ?? del.error)?.message}</ErrorText>
        {q.data?.records.length === 0 && (
          <EmptyState icon={GraduationCap} title="Sem registos de formação">
            Registe a formação em cibersegurança dos membros da direção (obrigatória na NIS2) e a
            sensibilização dos colaboradores.
          </EmptyState>
        )}
        {!!q.data?.records.length && (
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-fg-secondary">
              <tr>
                <th className="px-5 py-2 font-medium">Pessoa</th>
                <th className="px-3 py-2 font-medium">Formação</th>
                <th className="px-3 py-2 font-medium">Público</th>
                <th className="px-3 py-2 font-medium">Concluída</th>
                <th className="px-3 py-2 font-medium">Válida até</th>
                <th className="px-3 py-2 font-medium">Estado</th>
                <th className="px-5 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {q.data.records.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-2.5 text-fg">{r.fullName}</td>
                  <td className="px-3 py-2.5">{r.courseName}</td>
                  <td className="px-3 py-2.5 text-fg-secondary">{AUDIENCE[r.audience]}</td>
                  <td className="px-3 py-2.5 tabular-nums">{fmtDate(r.completedAt)}</td>
                  <td className="px-3 py-2.5 tabular-nums">{fmtDate(r.validUntil)}</td>
                  <td className="px-3 py-2.5">
                    <Badge tone={TSTATE[r.state][1]}>{TSTATE[r.state][0]}</Badge>
                  </td>
                  <td className="px-5 py-2.5 text-right">
                    {q.data.can.manage && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => confirm('Remover este registo?') && del.mutate(r.id)}
                      >
                        Remover
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {adding && <TrainingDialog orgId={orgId} onClose={() => setAdding(false)} />}
    </div>
  );
}

function TrainingDialog({ orgId, onClose }: { orgId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const people = usePeople(orgId);
  const inAYear = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
  const [f, setF] = useState({
    userId: '',
    courseName: '',
    audience: 'STAFF',
    completedAt: new Date().toISOString().slice(0, 10),
    validUntil: inAYear,
  });
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/training`, {
        method: 'POST',
        body: {
          ...f,
          completedAt: f.completedAt ? fromLocalInput(`${f.completedAt}T12:00`) : null,
          validUntil: f.validUntil || null,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['training', orgId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Registar formação">
        <div className="space-y-4">
          <Field label="Pessoa" htmlFor="tr-user">
            <Select id="tr-user" value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value })}>
              <option value="">Selecione…</option>
              {people.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Formação" htmlFor="tr-course">
            <Input
              id="tr-course"
              value={f.courseName}
              onChange={(e) => setF({ ...f, courseName: e.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Público" htmlFor="tr-aud">
              <Select
                id="tr-aud"
                value={f.audience}
                onChange={(e) => setF({ ...f, audience: e.target.value })}
              >
                {Object.entries(AUDIENCE).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Concluída em" htmlFor="tr-done">
              <Input
                id="tr-done"
                type="date"
                value={f.completedAt}
                onChange={(e) => setF({ ...f, completedAt: e.target.value })}
              />
            </Field>
            <Field label="Válida até" htmlFor="tr-valid">
              <Input
                id="tr-valid"
                type="date"
                value={f.validUntil}
                onChange={(e) => setF({ ...f, validUntil: e.target.value })}
              />
            </Field>
          </div>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={!f.userId || f.courseName.trim().length < 2}
              onClick={() => m.mutate()}
            >
              Registar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const INPUT_LABELS: Record<string, string> = {
  a_previousActions: 'a) Estado das ações de revisões anteriores',
  b_changes: 'b) Alterações em questões internas e externas',
  c_performance: 'c) Desempenho da segurança da informação',
  d_interestedParties: 'd) Feedback das partes interessadas',
  e_riskAssessment: 'e) Resultados da avaliação de riscos e plano de tratamento',
  f_improvementOpportunities: 'f) Oportunidades de melhoria contínua',
};

function ReviewsTab({ orgId }: { orgId: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['reviews', orgId],
    queryFn: () => orgApi<Review[]>(`/organizations/${orgId}/management-reviews`),
  });
  const [editing, setEditing] = useState<Review | 'new' | null>(null);
  const approve = useMutation({
    mutationFn: (id: string) =>
      orgApi(`/organizations/${orgId}/management-reviews/${id}/approve`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['reviews', orgId] }),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Revisões pela direção (ISO/IEC 27001, 9.3)</CardTitle>
        <Button size="sm" onClick={() => setEditing('new')}>
          <Plus /> Preparar revisão
        </Button>
      </CardHeader>
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{(q.error ?? approve.error)?.message}</ErrorText>
      {q.data?.length === 0 && (
        <EmptyState icon={Users} title="Sem revisões registadas">
          A plataforma pré-preenche as entradas da revisão (incidentes, riscos, auditorias, objetivos,
          formação) desde a última revisão aprovada.
        </EmptyState>
      )}
      <ul className="divide-y divide-border">
        {q.data?.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
            <div className="min-w-0 flex-1">
              <div className="font-medium text-fg">{r.title ?? 'Revisão pela direção'}</div>
              <div className="text-xs text-fg-muted">
                {fmtDate(r.reviewDate)} · {r.attendees.length} participante(s)
                {r.approvedAt && ` · aprovada por ${r.approvedByName ?? '—'} em ${fmtDateTime(r.approvedAt)}`}
              </div>
            </div>
            {r.approvedAt ? (
              <Badge tone="success">Aprovada</Badge>
            ) : (
              <Badge tone="warning">Em preparação</Badge>
            )}
            <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
              {r.approvedAt ? 'Ver' : 'Editar'}
            </Button>
            {!r.approvedAt && (
              <Button
                size="sm"
                loading={approve.isPending}
                disabled={!r.decisions.trim()}
                onClick={() => approve.mutate(r.id)}
              >
                Aprovar (MFA)
              </Button>
            )}
          </li>
        ))}
      </ul>
      {editing && (
        <ReviewDialog
          orgId={orgId}
          review={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

function ReviewDialog({
  orgId,
  review,
  onClose,
}: {
  orgId: string;
  review: Review | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const people = usePeople(orgId);
  const agenda = useQuery({
    queryKey: ['review-agenda', orgId],
    queryFn: () =>
      orgApi<{ since: string; inputs: Record<string, unknown> }>(
        `/organizations/${orgId}/management-reviews/agenda`,
      ),
    enabled: !review,
  });
  const inputs = review?.inputs ?? agenda.data?.inputs;
  const [f, setF] = useState({
    title: review?.title ?? `Revisão pela direção ${new Date().getFullYear()}`,
    reviewDate: review?.reviewDate ?? new Date().toISOString().slice(0, 10),
    decisions: review?.decisions ?? '',
    attendees: review?.attendees ?? [],
  });
  const readOnly = !!review?.approvedAt;
  const m = useMutation({
    mutationFn: () =>
      review
        ? orgApi(`/organizations/${orgId}/management-reviews/${review.id}`, { method: 'PATCH', body: f })
        : orgApi(`/organizations/${orgId}/management-reviews`, { method: 'POST', body: { ...f, inputs } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['reviews', orgId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={review ? (f.title ?? 'Revisão') : 'Preparar revisão pela direção'}
        className="max-h-[90vh] w-[min(94vw,56rem)] overflow-y-auto"
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Field label="Título" htmlFor="rv-title">
                <Input
                  id="rv-title"
                  disabled={readOnly}
                  value={f.title}
                  onChange={(e) => setF({ ...f, title: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Data" htmlFor="rv-date">
              <Input
                id="rv-date"
                type="date"
                disabled={readOnly}
                value={f.reviewDate}
                onChange={(e) => setF({ ...f, reviewDate: e.target.value })}
              />
            </Field>
          </div>
          <section>
            <h4 className="mb-2 text-sm font-semibold text-fg">Entradas (9.3.2)</h4>
            {agenda.isLoading && <Spinner />}
            <div className="space-y-2">
              {inputs &&
                Object.entries(inputs).map(([k, v]) => (
                  <details
                    key={k}
                    className="rounded-md border border-border px-3 py-2 text-sm"
                    open={k === 'c_performance'}
                  >
                    <summary className="cursor-pointer font-medium text-fg">{INPUT_LABELS[k] ?? k}</summary>
                    <pre className="mt-2 max-h-56 overflow-auto font-mono text-xs whitespace-pre-wrap text-fg-secondary">
                      {typeof v === 'string' ? v || '—' : JSON.stringify(v, null, 2)}
                    </pre>
                  </details>
                ))}
            </div>
          </section>
          <Field label="Participantes" htmlFor="rv-att">
            <div id="rv-att" className="flex flex-wrap gap-2">
              {people.data?.map((p) => (
                <label
                  key={p.id}
                  className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs"
                >
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={f.attendees.includes(p.id)}
                    onChange={(e) =>
                      setF({
                        ...f,
                        attendees: e.target.checked
                          ? [...f.attendees, p.id]
                          : f.attendees.filter((x) => x !== p.id),
                      })
                    }
                  />
                  {p.fullName}
                </label>
              ))}
            </div>
          </Field>
          <Field label="Decisões e ações (saídas 9.3.3)" htmlFor="rv-dec" hint="Obrigatórias para aprovar.">
            <Textarea
              id="rv-dec"
              rows={6}
              disabled={readOnly}
              value={f.decisions}
              onChange={(e) => setF({ ...f, decisions: e.target.value })}
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          {!readOnly && (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancelar
              </Button>
              <Button loading={m.isPending} disabled={!inputs} onClick={() => m.mutate()}>
                Guardar
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ObjectivesTab({ orgId }: { orgId: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['objectives', orgId],
    queryFn: () => orgApi<Objective[]>(`/organizations/${orgId}/objectives`),
  });
  const [editing, setEditing] = useState<Objective | 'new' | null>(null);
  const del = useMutation({
    mutationFn: (id: string) => orgApi(`/organizations/${orgId}/objectives/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['objectives', orgId] }),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Objetivos de segurança da informação (6.2)</CardTitle>
        <Button size="sm" onClick={() => setEditing('new')}>
          <Plus /> Novo objetivo
        </Button>
      </CardHeader>
      <ErrorText>{(q.error ?? del.error)?.message}</ErrorText>
      {q.data?.length === 0 && (
        <EmptyState icon={Target} title="Sem objetivos">
          Defina objetivos mensuráveis (ex.: 100% de MFA em acessos remotos) com responsável, meta e prazo.
        </EmptyState>
      )}
      {!!q.data?.length && (
        <table className="w-full text-sm">
          <thead className="border-b border-border text-left text-xs text-fg-secondary">
            <tr>
              <th className="px-5 py-2 font-medium">Objetivo</th>
              <th className="px-3 py-2 font-medium">Progresso</th>
              <th className="px-3 py-2 font-medium">Responsável</th>
              <th className="px-3 py-2 font-medium">Prazo</th>
              <th className="px-3 py-2 font-medium">Estado</th>
              <th className="px-5 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {q.data.map((o) => {
              const pct =
                o.targetValue && o.currentValue
                  ? Math.min(100, Math.round((100 * Number(o.currentValue)) / Number(o.targetValue)))
                  : null;
              return (
                <tr key={o.id}>
                  <td className="px-5 py-2.5">
                    <div className="text-fg">{o.title}</div>
                    {o.kpiCode && <div className="font-mono text-xs text-fg-muted">{o.kpiCode}</div>}
                  </td>
                  <td className="px-3 py-2.5">
                    {pct !== null ? (
                      <div className="w-32">
                        <div className="h-1.5 rounded-full bg-muted">
                          <div className="h-1.5 rounded-full bg-primary" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="mt-1 text-xs text-fg-muted">
                          {Number(o.currentValue)} / {Number(o.targetValue)}
                        </div>
                      </div>
                    ) : (
                      <span className="text-fg-muted">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-fg-secondary">{o.ownerName ?? '—'}</td>
                  <td className="px-3 py-2.5 tabular-nums">{fmtDate(o.dueDate)}</td>
                  <td className="px-3 py-2.5">
                    <Badge tone={OSTATUS[o.status][1]}>{OSTATUS[o.status][0]}</Badge>
                  </td>
                  <td className="px-5 py-2.5 text-right whitespace-nowrap">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(o)}>
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => confirm('Remover este objetivo?') && del.mutate(o.id)}
                    >
                      Remover
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {editing && (
        <ObjectiveDialog
          orgId={orgId}
          objective={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

function ObjectiveDialog({
  orgId,
  objective,
  onClose,
}: {
  orgId: string;
  objective: Objective | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const people = usePeople(orgId);
  const [f, setF] = useState({
    title: objective?.title ?? '',
    kpiCode: objective?.kpiCode ?? '',
    targetValue: objective?.targetValue ?? '',
    currentValue: objective?.currentValue ?? '',
    ownerUserId: objective?.ownerUserId ?? '',
    dueDate: objective?.dueDate ?? '',
    status: objective?.status ?? 'ON_TRACK',
  });
  const num = (v: string) => (v === '' ? null : Number(v));
  const m = useMutation({
    mutationFn: () => {
      const body = {
        title: f.title,
        kpiCode: f.kpiCode || null,
        targetValue: num(String(f.targetValue)),
        currentValue: num(String(f.currentValue)),
        ownerUserId: f.ownerUserId || null,
        dueDate: f.dueDate || null,
        status: f.status,
      };
      return objective
        ? orgApi(`/organizations/${orgId}/objectives/${objective.id}`, { method: 'PATCH', body })
        : orgApi(`/organizations/${orgId}/objectives`, { method: 'POST', body });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['objectives', orgId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={objective ? 'Editar objetivo' : 'Novo objetivo'}>
        <div className="space-y-4">
          <Field label="Objetivo" htmlFor="ob-title">
            <Input id="ob-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="KPI" htmlFor="ob-kpi">
              <Input
                id="ob-kpi"
                value={f.kpiCode}
                onChange={(e) => setF({ ...f, kpiCode: e.target.value })}
              />
            </Field>
            <Field label="Meta" htmlFor="ob-target">
              <Input
                id="ob-target"
                type="number"
                value={f.targetValue}
                onChange={(e) => setF({ ...f, targetValue: e.target.value })}
              />
            </Field>
            <Field label="Atual" htmlFor="ob-current">
              <Input
                id="ob-current"
                type="number"
                value={f.currentValue}
                onChange={(e) => setF({ ...f, currentValue: e.target.value })}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Responsável" htmlFor="ob-owner">
              <Select
                id="ob-owner"
                value={f.ownerUserId}
                onChange={(e) => setF({ ...f, ownerUserId: e.target.value })}
              >
                <option value="">—</option>
                {people.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Prazo" htmlFor="ob-due">
              <Input
                id="ob-due"
                type="date"
                value={f.dueDate}
                onChange={(e) => setF({ ...f, dueDate: e.target.value })}
              />
            </Field>
            <Field label="Estado" htmlFor="ob-status">
              <Select
                id="ob-status"
                value={f.status}
                onChange={(e) => setF({ ...f, status: e.target.value as Objective['status'] })}
              >
                {Object.entries(OSTATUS).map(([k, [l]]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={m.isPending} disabled={f.title.trim().length < 3} onClick={() => m.mutate()}>
              Guardar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ContactsTab({ orgId }: { orgId: string }) {
  const qc = useQueryClient();
  const people = usePeople(orgId);
  const q = useQuery({
    queryKey: ['gov-contacts', orgId],
    queryFn: () => orgApi<Contacts>(`/organizations/${orgId}/governance/contacts`),
  });
  const [f, setF] = useState<{
    officer: string;
    name: string;
    email: string;
    phone: string;
    hours: number;
    officerNotified: string;
    contactNotified: string;
  } | null>(null);
  const data = q.data;
  const form = f ?? {
    officer: data?.cyberOfficerUserId ?? '',
    name: data?.contactPoint?.name ?? '',
    email: data?.contactPoint?.email ?? '',
    phone: data?.contactPoint?.phone ?? '',
    hours: data?.vendorNotificationHours ?? 12,
    officerNotified: data?.cyberOfficerNotifiedAt ?? '',
    contactNotified: data?.contactPointNotifiedAt ?? '',
  };
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/governance/contacts`, {
        method: 'PUT',
        body: {
          cyberOfficerUserId: form.officer || null,
          contactPoint:
            form.name && form.email
              ? { name: form.name, email: form.email, phone: form.phone || null }
              : null,
          vendorNotificationHours: Number(form.hours),
          cyberOfficerNotifiedAt: form.officerNotified || null,
          contactPointNotifiedAt: form.contactNotified || null,
        },
      }),
    onSuccess: () => {
      setF(null);
      void qc.invalidateQueries({ queryKey: ['gov-contacts', orgId] });
    },
  });
  const set = (patch: Partial<typeof form>) => setF({ ...form, ...patch });
  const ro = !data?.can.manage;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pontos de contacto (NIS2)</CardTitle>
      </CardHeader>
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      {data && (
        <CardBody className="grid max-w-3xl gap-4 sm:grid-cols-2">
          <Field label="Responsável de cibersegurança" htmlFor="ct-off" hint="Interlocutor perante o CNCS.">
            <Select
              id="ct-off"
              disabled={ro}
              value={form.officer}
              onChange={(e) => set({ officer: e.target.value })}
            >
              <option value="">—</option>
              {people.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Prazo de notificação exigido a fornecedores (h)"
            htmlFor="ct-hours"
            hint="Usado na verificação das cláusulas contratuais."
          >
            <Input
              id="ct-hours"
              type="number"
              min={1}
              max={168}
              disabled={ro}
              value={form.hours}
              onChange={(e) => set({ hours: Number(e.target.value) })}
            />
          </Field>
          <Field label="Ponto de contacto permanente — nome" htmlFor="ct-name">
            <Input
              id="ct-name"
              disabled={ro}
              value={form.name}
              onChange={(e) => set({ name: e.target.value })}
            />
          </Field>
          <Field label="Correio eletrónico" htmlFor="ct-email">
            <Input
              id="ct-email"
              type="email"
              disabled={ro}
              value={form.email}
              onChange={(e) => set({ email: e.target.value })}
            />
          </Field>
          <Field label="Telefone (24/7)" htmlFor="ct-phone">
            <Input
              id="ct-phone"
              disabled={ro}
              value={form.phone ?? ''}
              onChange={(e) => set({ phone: e.target.value })}
            />
          </Field>
          <Field
            label="Responsável comunicado à autoridade em"
            htmlFor="ct-offn"
            hint="RJC, art. 31.º: 20 dias úteis após o início de funções."
          >
            <Input
              id="ct-offn"
              type="date"
              disabled={ro}
              value={form.officerNotified}
              onChange={(e) => set({ officerNotified: e.target.value })}
            />
          </Field>
          <Field
            label="Ponto de contacto comunicado à autoridade em"
            htmlFor="ct-ptn"
            hint="RJC, art. 32.º: 20 dias úteis."
          >
            <Input
              id="ct-ptn"
              type="date"
              disabled={ro}
              value={form.contactNotified}
              onChange={(e) => set({ contactNotified: e.target.value })}
            />
          </Field>
          <div className="flex items-end justify-end sm:col-span-2">
            <ErrorText>{m.error?.message}</ErrorText>
            {!ro && (
              <Button loading={m.isPending} disabled={!f} onClick={() => m.mutate()}>
                Guardar
              </Button>
            )}
          </div>
        </CardBody>
      )}
    </Card>
  );
}
