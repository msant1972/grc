import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Field, Input, Select, Textarea } from '../../components/ui/input';
import { ErrorText, Spinner } from '../../components/ui/misc';
import { useActiveOrg, usePermission } from '../../hooks/useMe';
import { orgApi } from '../../lib/org-api';
import { PageHeader } from '../placeholder/ComingSoon';

interface Status {
  applies: boolean;
  classification: string | null;
  officer: { designated: boolean; name: string | null; notifiedAt: string | null; note: string };
  contactPoint: { designated: boolean; notifiedAt: string | null; note: string };
  annualReport: { year: number; deadline: string; mandatory: boolean; status: string | null };
}
interface Report {
  id: string;
  year: number;
  status: 'DRAFT' | 'SIGNED' | 'SUBMITTED';
  activitiesSummary: string | null;
  recommendations: string | null;
  problemsMeasures: string | null;
  otherInfo: string | null;
  snapshot: { total: number; significant: unknown[] };
}
interface Agreement {
  id: string;
  name: string;
  counterparties: string | null;
  tlp: string;
  joinedAt: string;
  withdrawnAt: string | null;
  notifiedAt: string | null;
  withdrawalNotifiedAt: string | null;
  pendingNotification: boolean;
}

const STATUS_LABELS = { DRAFT: 'Rascunho', SIGNED: 'Assinado', SUBMITTED: 'Submetido' } as const;
const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString('pt-PT') : '—');

export function RjcPage() {
  const orgId = useActiveOrg()?.id;
  const qc = useQueryClient();
  const canWrite = usePermission('incidents.manage').write;
  const base = `/organizations/${orgId}/rjc`;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['rjc', orgId] });
  const status = useQuery({
    queryKey: ['rjc', orgId, 'status'],
    queryFn: () => orgApi<Status>(`${base}/status`),
    enabled: !!orgId,
  });
  const reports = useQuery({
    queryKey: ['rjc', orgId, 'reports'],
    queryFn: () => orgApi<Report[]>(`${base}/annual-reports`),
    enabled: !!orgId,
  });
  const agreements = useQuery({
    queryKey: ['rjc', orgId, 'agreements'],
    queryFn: () => orgApi<Agreement[]>(`${base}/agreements`),
    enabled: !!orgId,
  });
  const [open, setOpen] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: (year: number) => orgApi(`${base}/annual-reports`, { method: 'POST', body: { year } }),
    onSuccess: refresh,
  });

  if (status.isLoading) return <Spinner className="mx-auto my-24 block" />;
  const s = status.data;
  if (!s) return <ErrorText>{(status.error as Error | null)?.message ?? 'Erro ao carregar'}</ErrorText>;

  return (
    <div className="space-y-6">
      <PageHeader
        title="RJC — Regime Jurídico da Cibersegurança"
        subtitle="DL n.º 125/2025: responsável de cibersegurança, ponto de contacto, relatório anual e acordos de partilha de informações."
      />
      {!s.applies && (
        <Card>
          <CardBody className="text-sm text-fg-secondary">
            A entidade não está classificada como essencial ou importante; as obrigações abaixo são
            informativas.
          </CardBody>
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Responsável de cibersegurança</CardTitle>
          </CardHeader>
          <CardBody className="space-y-2 text-sm">
            <Badge tone={s.officer.designated ? 'success' : 'critical'}>
              {s.officer.designated ? (s.officer.name ?? 'Designado') : 'Não designado'}
            </Badge>
            <p>Comunicado à autoridade: {fmt(s.officer.notifiedAt)}</p>
            <p className="text-fg-secondary">{s.officer.note}</p>
            <Button asChild size="sm" variant={s.officer.designated ? 'secondary' : 'primary'}>
              <Link to="/governance?tab=contacts">{s.officer.designated ? 'Alterar' : 'Designar'}</Link>
            </Button>
          </CardBody>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Ponto de contacto permanente</CardTitle>
          </CardHeader>
          <CardBody className="space-y-2 text-sm">
            <Badge tone={s.contactPoint.designated ? 'success' : 'critical'}>
              {s.contactPoint.designated ? 'Designado' : 'Não designado'}
            </Badge>
            <p>Comunicado à autoridade: {fmt(s.contactPoint.notifiedAt)}</p>
            <p className="text-fg-secondary">{s.contactPoint.note}</p>
            <Button asChild size="sm" variant={s.contactPoint.designated ? 'secondary' : 'primary'}>
              <Link to="/governance?tab=contacts">{s.contactPoint.designated ? 'Alterar' : 'Designar'}</Link>
            </Button>
          </CardBody>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Relatório anual {s.annualReport.year}</CardTitle>
          </CardHeader>
          <CardBody className="space-y-2 text-sm">
            <Badge tone={s.annualReport.status === 'SUBMITTED' ? 'success' : 'warning'}>
              {s.annualReport.status
                ? STATUS_LABELS[s.annualReport.status as keyof typeof STATUS_LABELS]
                : 'Não iniciado'}
            </Badge>
            <p>
              Prazo: {fmt(s.annualReport.deadline)}{' '}
              {s.annualReport.mandatory ? '(entidade essencial)' : '(entidade importante: a pedido)'}
            </p>
            {canWrite && !s.annualReport.status && (
              <Button loading={create.isPending} onClick={() => create.mutate(s.annualReport.year)}>
                Criar relatório
              </Button>
            )}
            <ErrorText>{(create.error as Error | null)?.message}</ErrorText>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Relatórios anuais (art. 30.º)</CardTitle>
        </CardHeader>
        <CardBody className="space-y-3">
          {reports.data?.map((r) => (
            <div key={r.id} className="rounded-md border border-border p-3">
              <button
                type="button"
                className="flex w-full items-center justify-between text-left"
                onClick={() => setOpen(open === r.id ? null : r.id)}
              >
                <span className="font-medium">
                  {r.year} · {r.snapshot.total} incidentes, {r.snapshot.significant.length} significativos
                </span>
                <Badge tone={r.status === 'DRAFT' ? 'neutral' : 'success'}>{STATUS_LABELS[r.status]}</Badge>
              </button>
              {open === r.id && <ReportEditor base={base} report={r} canWrite={canWrite} onDone={refresh} />}
            </div>
          ))}
          {reports.data?.length === 0 && <p className="text-sm text-fg-secondary">Sem relatórios.</p>}
        </CardBody>
      </Card>

      <AgreementsCard base={base} items={agreements.data ?? []} canWrite={canWrite} onDone={refresh} />
    </div>
  );
}

function ReportEditor({
  base,
  report,
  canWrite,
  onDone,
}: {
  base: string;
  report: Report;
  canWrite: boolean;
  onDone: () => void;
}) {
  const [f, setF] = useState({
    activitiesSummary: report.activitiesSummary ?? '',
    recommendations: report.recommendations ?? '',
    problemsMeasures: report.problemsMeasures ?? '',
    otherInfo: report.otherInfo ?? '',
  });
  const edit = report.status === 'DRAFT' && canWrite;
  const call = useMutation({
    mutationFn: (v: { path?: string; method?: 'PATCH' | 'POST'; body?: unknown }) =>
      orgApi(`${base}/annual-reports/${report.id}${v.path ?? ''}`, {
        method: v.method ?? 'PATCH',
        body: v.body,
      }),
    onSuccess: onDone,
  });
  const download = async () => {
    const r = await orgApi<{ filename: string; markdown: string }>(
      `${base}/annual-reports/${report.id}/export`,
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([r.markdown], { type: 'text/markdown' }));
    a.download = r.filename;
    a.click();
  };
  const fields: [keyof typeof f, string][] = [
    ['activitiesSummary', 'a) Principais atividades'],
    ['recommendations', 'd) Recomendações'],
    ['problemsMeasures', 'e) Problemas identificados e medidas'],
    ['otherInfo', 'Outras informações (utilizadores afetados, distribuição geográfica)'],
  ];
  return (
    <div className="mt-3 space-y-3">
      {fields.map(([k, label]) => (
        <Field key={k} label={label} htmlFor={`${report.id}-${k}`}>
          <Textarea
            id={`${report.id}-${k}`}
            rows={3}
            disabled={!edit}
            value={f[k]}
            onChange={(e) => setF({ ...f, [k]: e.target.value })}
          />
        </Field>
      ))}
      <ErrorText>{(call.error as Error | null)?.message}</ErrorText>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={() => void download()}>
          Exportar Markdown
        </Button>
        {edit && (
          <>
            <Button variant="secondary" onClick={() => call.mutate({ path: '/refresh', method: 'POST' })}>
              Atualizar estatística
            </Button>
            <Button variant="secondary" loading={call.isPending} onClick={() => call.mutate({ body: f })}>
              Guardar
            </Button>
            <Button onClick={() => call.mutate({ body: { ...f, status: 'SIGNED' } })}>
              Assinar (responsável)
            </Button>
          </>
        )}
        {report.status === 'SIGNED' && canWrite && (
          <Button onClick={() => call.mutate({ body: { status: 'SUBMITTED' } })}>
            Marcar como submetido
          </Button>
        )}
      </div>
    </div>
  );
}

function AgreementsCard({
  base,
  items,
  canWrite,
  onDone,
}: {
  base: string;
  items: Agreement[];
  canWrite: boolean;
  onDone: () => void;
}) {
  const [f, setF] = useState({ name: '', counterparties: '', tlp: 'AMBER', joinedAt: '' });
  const add = useMutation({
    mutationFn: () =>
      orgApi(`${base}/agreements`, {
        method: 'POST',
        body: { ...f, counterparties: f.counterparties || null },
      }),
    onSuccess: () => {
      setF({ name: '', counterparties: '', tlp: 'AMBER', joinedAt: '' });
      onDone();
    },
  });
  const patch = useMutation({
    mutationFn: (v: { id: string; body: Record<string, string> }) =>
      orgApi(`${base}/agreements/${v.id}`, { method: 'PATCH', body: v.body }),
    onSuccess: onDone,
  });
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Acordos de partilha de informações (art. 24.º)</CardTitle>
      </CardHeader>
      <CardBody className="space-y-3">
        {items.map((a) => (
          <div
            key={a.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-sm"
          >
            <div>
              <p className="font-medium">
                {a.name} <Badge tone="neutral">TLP:{a.tlp}</Badge>
              </p>
              <p className="text-fg-secondary">
                Adesão {fmt(a.joinedAt)} · notificada à autoridade {fmt(a.notifiedAt)}
                {a.withdrawnAt &&
                  ` · retirada ${fmt(a.withdrawnAt)} (notificada ${fmt(a.withdrawalNotifiedAt)})`}
              </p>
            </div>
            <div className="flex gap-2">
              {a.pendingNotification && <Badge tone="warning">Notificação pendente</Badge>}
              {canWrite && !a.notifiedAt && (
                <Button
                  variant="secondary"
                  onClick={() => patch.mutate({ id: a.id, body: { notifiedAt: today } })}
                >
                  Marcar notificada
                </Button>
              )}
              {canWrite && !a.withdrawnAt && (
                <Button
                  variant="secondary"
                  onClick={() => patch.mutate({ id: a.id, body: { withdrawnAt: today } })}
                >
                  Registar retirada
                </Button>
              )}
              {canWrite && a.withdrawnAt && !a.withdrawalNotifiedAt && (
                <Button
                  variant="secondary"
                  onClick={() => patch.mutate({ id: a.id, body: { withdrawalNotifiedAt: today } })}
                >
                  Retirada notificada
                </Button>
              )}
            </div>
          </div>
        ))}
        {canWrite && (
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Nome" htmlFor="ag-name">
              <Input id="ag-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </Field>
            <Field label="Participantes" htmlFor="ag-cp">
              <Input
                id="ag-cp"
                value={f.counterparties}
                onChange={(e) => setF({ ...f, counterparties: e.target.value })}
              />
            </Field>
            <Field label="TLP" htmlFor="ag-tlp">
              <Select id="ag-tlp" value={f.tlp} onChange={(e) => setF({ ...f, tlp: e.target.value })}>
                {['CLEAR', 'GREEN', 'AMBER', 'AMBER_STRICT', 'RED'].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>
            <Field label="Data de adesão" htmlFor="ag-joined">
              <Input
                id="ag-joined"
                type="date"
                value={f.joinedAt}
                onChange={(e) => setF({ ...f, joinedAt: e.target.value })}
              />
            </Field>
            <div className="sm:col-span-4 flex justify-end">
              <Button
                loading={add.isPending}
                disabled={f.name.trim().length < 2 || !f.joinedAt}
                onClick={() => add.mutate()}
              >
                Adicionar acordo
              </Button>
            </div>
          </div>
        )}
        <ErrorText>{((add.error ?? patch.error) as Error | null)?.message}</ErrorText>
      </CardBody>
    </Card>
  );
}
