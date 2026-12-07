import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { useActiveOrg, usePermissions } from '../../hooks/useMe';
import { ApiError } from '../../lib/api';
import { MANAGE_SCOPES, orgApi } from '../../lib/org-api';
import { PageHeader } from '../placeholder/ComingSoon';
import { fmtDate } from '../vciso/types';

const TYPES: Record<string, string> = {
  VULNERABILITY_ASSESSMENT: 'Avaliação de vulnerabilidades',
  NETWORK_SECURITY: 'Análise de segurança de redes',
  GAP_ANALYSIS: 'Análise de lacunas',
  SOURCE_CODE_REVIEW: 'Revisão de código',
  SCENARIO_BASED: 'Teste baseado em cenários',
  PERFORMANCE: 'Teste de desempenho',
  PENETRATION: 'Teste de penetração',
  TLPT: 'TLPT (testes avançados baseados em ameaças)',
  OTHER: 'Outro',
};
const STATUS: Record<string, [string, 'neutral' | 'warning' | 'success']> = {
  PLANNED: ['Planeado', 'neutral'],
  IN_PROGRESS: ['Em curso', 'warning'],
  COMPLETED: ['Concluído', 'success'],
  CANCELLED: ['Cancelado', 'neutral'],
};

interface Test {
  id: string;
  title: string;
  testType: string;
  status: string;
  scheduledDate: string;
  executedDate: string | null;
  testerKind: 'INTERNAL' | 'EXTERNAL';
  testerName: string | null;
  independent: boolean;
  coversCriticalFunction: boolean;
  findingsTotal: number;
  findingsOpen: number;
  scope: string | null;
  summary: string | null;
}
interface Programme {
  year: number;
  completedThisYear: number;
  criticalFunctionTestsThisYear: number;
  annualCriticalCoverageMet: boolean;
  lastTlptDate: string | null;
  nextTlptDue: string | null;
  tlptAttention: boolean;
  overdue: number;
  openFindings: number;
}

/** Testes de resiliência operacional digital (DORA, arts. 24.º a 27.º): programa anual e TLPT trienal. */
export function ResiliencePage() {
  const orgId = useActiveOrg()?.id;
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const canManage = !!perms?.permissions['risks.edit']?.scopes.some((s) => MANAGE_SCOPES.includes(s));
  const [editing, setEditing] = useState<Test | 'new' | null>(null);
  const q = useQuery({
    queryKey: ['resilience', orgId],
    queryFn: () =>
      orgApi<{ tests: Test[]; programme: Programme }>(`/organizations/${orgId}/resilience-tests`),
    enabled: !!orgId,
    retry: false,
  });
  const notFinancial = q.error instanceof ApiError && q.error.status === 400;
  const p = q.data?.programme;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Testes de resiliência (DORA)"
        subtitle={`${org?.name ?? ''} · Programa de testes de resiliência operacional digital (arts. 24.º a 27.º).`}
        actions={
          canManage &&
          !notFinancial && (
            <Button onClick={() => setEditing('new')}>
              <Plus /> Novo teste
            </Button>
          )
        }
      />
      {q.isLoading && <Spinner className="mx-auto my-16 block" />}
      {notFinancial && (
        <EmptyState icon={FlaskConical} title="Fora do âmbito do DORA">
          Declare a entidade como entidade financeira (Estrutura societária → Editar) para gerir o programa de
          testes.
        </EmptyState>
      )}
      {q.error && !notFinancial && <ErrorText>{q.error.message}</ErrorText>}
      {p && (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <Card>
              <CardBody>
                <div className="text-xs text-fg-muted">Concluídos em {p.year}</div>
                <div className="text-2xl font-semibold">{p.completedThisYear}</div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="text-xs text-fg-muted">Funções críticas testadas (anual)</div>
                <div className="mt-1">
                  <Badge tone={p.annualCriticalCoverageMet ? 'success' : 'high'}>
                    {p.annualCriticalCoverageMet
                      ? `Cobertas (${p.criticalFunctionTestsThisYear})`
                      : 'Sem teste este ano'}
                  </Badge>
                </div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="text-xs text-fg-muted">TLPT (de três em três anos)</div>
                <div className="mt-1 text-sm">
                  último: {fmtDate(p.lastTlptDate)} · próximo: {fmtDate(p.nextTlptDue)}
                </div>
                {p.tlptAttention && <Badge tone="high">Requer atenção</Badge>}
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="text-xs text-fg-muted">Em atraso / constatações abertas</div>
                <div className="text-2xl font-semibold">
                  {p.overdue} / {p.openFindings}
                </div>
              </CardBody>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Testes</CardTitle>
            </CardHeader>
            {q.data!.tests.length === 0 && (
              <EmptyState icon={FlaskConical} title="Sem testes registados">
                Planeie testes anuais para os sistemas que apoiam funções críticas ou importantes.
              </EmptyState>
            )}
            <ul className="divide-y divide-border">
              {q.data!.tests.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-fg">{t.title}</div>
                    <div className="text-xs text-fg-muted">
                      {TYPES[t.testType]} · {t.testerKind === 'INTERNAL' ? 'interno' : 'externo'}
                      {t.testerName && ` (${t.testerName})`} · {fmtDate(t.executedDate ?? t.scheduledDate)}
                    </div>
                  </div>
                  {t.coversCriticalFunction && <Badge tone="accent">Função crítica</Badge>}
                  {!t.independent && <Badge tone="warning">Não independente</Badge>}
                  {t.findingsTotal > 0 && (
                    <Badge tone={t.findingsOpen ? 'high' : 'success'}>
                      {t.findingsOpen}/{t.findingsTotal} em aberto
                    </Badge>
                  )}
                  <Badge tone={STATUS[t.status]![1]}>{STATUS[t.status]![0]}</Badge>
                  {canManage && (
                    <Button size="sm" variant="ghost" onClick={() => setEditing(t)}>
                      Editar
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
      {orgId && editing && (
        <TestDialog
          orgId={orgId}
          test={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function TestDialog({ orgId, test, onClose }: { orgId: string; test?: Test; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    title: test?.title ?? '',
    testType: test?.testType ?? 'PENETRATION',
    status: test?.status ?? 'PLANNED',
    scheduledDate: test?.scheduledDate ?? new Date().toISOString().slice(0, 10),
    executedDate: test?.executedDate ?? '',
    testerKind: test?.testerKind ?? 'EXTERNAL',
    testerName: test?.testerName ?? '',
    independent: test?.independent ?? true,
    coversCriticalFunction: test?.coversCriticalFunction ?? false,
    findingsTotal: String(test?.findingsTotal ?? 0),
    findingsOpen: String(test?.findingsOpen ?? 0),
    scope: test?.scope ?? '',
    summary: test?.summary ?? '',
  });
  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...f,
        executedDate: f.executedDate || null,
        testerName: f.testerName.trim() || null,
        scope: f.scope.trim() || null,
        summary: f.summary.trim() || null,
        findingsTotal: Number(f.findingsTotal),
        findingsOpen: Number(f.findingsOpen),
      };
      return test
        ? orgApi(`/organizations/${orgId}/resilience-tests/${test.id}`, { method: 'PATCH', body })
        : orgApi(`/organizations/${orgId}/resilience-tests`, { method: 'POST', body });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['resilience', orgId] });
      onClose();
    },
  });
  const locked = test?.status === 'COMPLETED';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={test ? 'Editar teste' : 'Novo teste'} className="w-[min(94vw,40rem)]">
        <div className="space-y-4">
          <Field label="Título" htmlFor="t-title">
            <Input id="t-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tipo" htmlFor="t-type">
              <Select
                id="t-type"
                value={f.testType}
                onChange={(e) => setF({ ...f, testType: e.target.value })}
              >
                {Object.entries(TYPES).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Estado" htmlFor="t-status">
              <Select id="t-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
                {Object.entries(STATUS).map(([k, [l]]) => (
                  <option key={k} value={k} disabled={locked && k !== 'COMPLETED'}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Data prevista" htmlFor="t-sched">
              <Input
                id="t-sched"
                type="date"
                value={f.scheduledDate}
                onChange={(e) => setF({ ...f, scheduledDate: e.target.value })}
              />
            </Field>
            <Field label="Data de execução" htmlFor="t-exec">
              <Input
                id="t-exec"
                type="date"
                value={f.executedDate}
                onChange={(e) => setF({ ...f, executedDate: e.target.value })}
              />
            </Field>
            <Field label="Testador" htmlFor="t-kind">
              <Select
                id="t-kind"
                value={f.testerKind}
                onChange={(e) => setF({ ...f, testerKind: e.target.value as 'INTERNAL' | 'EXTERNAL' })}
              >
                <option value="EXTERNAL">Externo</option>
                <option value="INTERNAL">Interno</option>
              </Select>
            </Field>
            <Field label="Nome / entidade" htmlFor="t-name">
              <Input
                id="t-name"
                value={f.testerName}
                onChange={(e) => setF({ ...f, testerName: e.target.value })}
              />
            </Field>
            <Field label="Constatações (total)" htmlFor="t-ft">
              <Input
                id="t-ft"
                type="number"
                min={0}
                value={f.findingsTotal}
                onChange={(e) => setF({ ...f, findingsTotal: e.target.value })}
              />
            </Field>
            <Field label="Constatações em aberto" htmlFor="t-fo">
              <Input
                id="t-fo"
                type="number"
                min={0}
                value={f.findingsOpen}
                onChange={(e) => setF({ ...f, findingsOpen: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Âmbito" htmlFor="t-scope">
            <Textarea
              id="t-scope"
              rows={2}
              value={f.scope}
              onChange={(e) => setF({ ...f, scope: e.target.value })}
            />
          </Field>
          <Field label="Resumo dos resultados" htmlFor="t-sum">
            <Textarea
              id="t-sum"
              rows={2}
              value={f.summary}
              onChange={(e) => setF({ ...f, summary: e.target.value })}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.coversCriticalFunction}
              onChange={(e) => setF({ ...f, coversCriticalFunction: e.target.checked })}
            />
            Cobre sistemas que apoiam funções críticas ou importantes
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.independent}
              onChange={(e) => setF({ ...f, independent: e.target.checked })}
            />
            Realizado por parte independente (art. 24.º, n.º 4)
          </label>
          <ErrorText>{save.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={save.isPending}
              disabled={f.title.trim().length < 3}
              onClick={() => save.mutate()}
            >
              Guardar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
