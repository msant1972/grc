import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { ScoreBar, formatScore } from '../../components/compliance';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Field, Input, Select, Textarea } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { useActiveOrg, usePermission } from '../../hooks/useMe';
import { ApiError } from '../../lib/api';
import { orgApi } from '../../lib/org-api';
import { PageHeader } from '../placeholder/ComingSoon';

type LevelCode = 'BASICO' | 'SUBSTANCIAL' | 'ELEVADO';
type CheckStatus = 'NOT_ASSESSED' | 'MET' | 'PARTIAL' | 'NOT_MET';

const LEVEL_LABELS: Record<LevelCode, string> = {
  BASICO: 'Básico',
  SUBSTANCIAL: 'Substancial',
  ELEVADO: 'Elevado',
};
const CHECK_LABELS: Record<CheckStatus, string> = {
  NOT_ASSESSED: 'Por avaliar',
  MET: 'Cumprida',
  PARTIAL: 'Parcial',
  NOT_MET: 'Não cumprida',
};
const CHECK_TONES: Record<CheckStatus, 'neutral' | 'success' | 'warning' | 'critical'> = {
  NOT_ASSESSED: 'neutral',
  MET: 'success',
  PARTIAL: 'warning',
  NOT_MET: 'critical',
};
const level5 = (s: number | null) =>
  s === null ? null : s >= 80 ? 5 : s >= 60 ? 4 : s >= 40 ? 3 : s >= 20 ? 2 : 1;

interface MeasureItem {
  id: string;
  level: LevelCode;
  measure: string;
  verification: string;
  status: CheckStatus;
  notes: string | null;
}
type PublicGroup = 'A' | 'B';
interface PublicMeasure {
  id: string;
  group: PublicGroup;
  code: string;
  area: string;
  measure: string;
  verification: string;
  status: CheckStatus;
  notes: string | null;
}
interface PublicEntity {
  group: PublicGroup | null;
  preview: { group: PublicGroup; measures: number }[];
  measures: PublicMeasure[];
  summary: {
    group: PublicGroup;
    measures: number;
    MET: number;
    PARTIAL: number;
    NOT_MET: number;
    NOT_ASSESSED: number;
    verifiedPct: number | null;
  } | null;
}

interface QnrcsControl {
  code: string;
  title: string;
  objective: string;
  category: string;
  score: number | null;
  hasValidEvidence: boolean;
  measures: MeasureItem[];
}
interface Overview {
  active: boolean;
  notice: {
    level: LevelCode | null;
    notifiedAt: string | null;
    reference: string | null;
    riskScore: number | null;
    publicGroup: PublicGroup | null;
  };
  publicEntity: PublicEntity | null;
  score?: number | null;
  objectives: {
    code: string;
    name: string;
    score: number | null;
    categories: {
      code: string;
      title: string;
      score: number | null;
      requiredControls: number;
      controlsFullyMet: number;
    }[];
  }[];
  controls: QnrcsControl[];
  levels: { level: LevelCode; measures: number; controls: number }[];
  summary: {
    level: LevelCode;
    measures: number;
    MET: number;
    PARTIAL: number;
    NOT_MET: number;
    NOT_ASSESSED: number;
    verifiedPct: number | null;
    requiredControls: number;
  } | null;
}

/** QNRCS (Reg. 756/2026): nível comunicado pelo CNCS, leitura por objetivo e verificação das medidas mínimas (Anexo III). */
export function QnrcsPage() {
  const org = useActiveOrg();
  const orgId = org?.id;
  const qc = useQueryClient();
  const canManage = usePermission('org.manage').write;
  const canCheck = usePermission('risks.edit').write;
  const [objective, setObjective] = useState<string>('ALL');
  const q = useQuery({
    queryKey: ['qnrcs', orgId],
    queryFn: () => orgApi<Overview>(`/organizations/${orgId}/qnrcs`),
    enabled: !!orgId,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['qnrcs', orgId] });
    void qc.invalidateQueries({ queryKey: ['fw-scope', orgId] });
  };

  if (q.isLoading) return <Spinner className="mx-auto my-24 block" />;
  if (q.error || !q.data)
    return <ErrorText>{(q.error as Error | null)?.message ?? 'Erro ao carregar'}</ErrorText>;
  const d = q.data;
  const controls = d.controls.filter((c) => objective === 'ALL' || c.objective === objective);

  return (
    <div className="space-y-6">
      <PageHeader
        title="QNRCS"
        subtitle={`${org?.name ?? ''} · Quadro Nacional de Referência para a Cibersegurança (Regulamento n.º 756/2026, CNCS): 6 objetivos, 22 categorias, 107 controlos.`}
      />
      <NoticeCard
        key={orgId}
        orgId={orgId!}
        notice={d.notice}
        levels={d.levels}
        canManage={canManage}
        onSaved={refresh}
      />

      <PublicEntityCard
        key={`pub-${orgId}-${d.notice.publicGroup ?? ''}`}
        orgId={orgId!}
        data={d.publicEntity}
        group={d.notice.publicGroup}
        canManage={canManage}
        canCheck={canCheck}
        onSaved={refresh}
      />

      {!d.active ? (
        <EmptyState icon={ShieldCheck} title="QNRCS fora do âmbito desta entidade">
          Registe o nível comunicado pelo CNCS (ou ative o referencial em Referenciais & Matriz) para ver os
          controlos e as medidas mínimas.
        </EmptyState>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-6">
            {d.objectives.map((o) => (
              <Card
                key={o.code}
                className="cursor-pointer"
                onClick={() => setObjective(objective === o.code ? 'ALL' : o.code)}
              >
                <CardBody className={objective === o.code ? 'ring-2 ring-primary rounded-lg' : ''}>
                  <div className="text-xs text-fg-muted">{o.code}</div>
                  <div className="font-medium">{o.name}</div>
                  <div className="mt-2 text-2xl font-semibold">{formatScore(o.score)}</div>
                  <ScoreBar score={o.score} level={level5(o.score)} size="sm" className="mt-2" />
                </CardBody>
              </Card>
            ))}
          </div>

          {d.summary ? (
            <Card>
              <CardHeader>
                <CardTitle>Medidas mínimas — nível {LEVEL_LABELS[d.summary.level]} (cumulativo)</CardTitle>
              </CardHeader>
              <CardBody className="space-y-3">
                <div className="flex flex-wrap gap-2 text-sm">
                  <Badge tone="neutral">
                    {d.summary.measures} medidas em {d.summary.requiredControls} controlos
                  </Badge>
                  <Badge tone="success">{d.summary.MET} cumpridas</Badge>
                  <Badge tone="warning">{d.summary.PARTIAL} parciais</Badge>
                  <Badge tone="critical">{d.summary.NOT_MET} não cumpridas</Badge>
                  <Badge tone="neutral">{d.summary.NOT_ASSESSED} por avaliar</Badge>
                </div>
                <ScoreBar score={d.summary.verifiedPct} level={level5(d.summary.verifiedPct)} />
                <p className="text-xs text-fg-muted">
                  Percentagem verificada = cumpridas + metade das parciais. O critério de verificação de cada
                  medida é satisfeito pelas evidências ligadas ao controlo (menu Evidências).
                </p>
              </CardBody>
            </Card>
          ) : (
            <Card>
              <CardBody className="text-sm text-fg-secondary">
                Sem nível registado não há medidas mínimas aplicáveis. Registe o nível comunicado pelo CNCS
                para as ver.
              </CardBody>
            </Card>
          )}

          {d.summary && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-fg">
                Controlos com medidas mínimas {objective !== 'ALL' && `· objetivo ${objective}`}
              </h2>
              {controls.map((c) => (
                <ControlCard key={c.code} orgId={orgId!} control={c} canCheck={canCheck} onSaved={refresh} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function NoticeCard({
  orgId,
  notice,
  levels,
  canManage,
  onSaved,
}: {
  orgId: string;
  notice: Overview['notice'];
  levels: Overview['levels'];
  canManage: boolean;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    level: notice.level ?? '',
    notifiedAt: notice.notifiedAt ?? '',
    reference: notice.reference ?? '',
    riskScore: notice.riskScore?.toString() ?? '',
  });
  const save = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}`, {
        method: 'PATCH',
        body: form.level
          ? {
              qnrcsLevel: form.level,
              qnrcsLevelNotifiedAt: form.notifiedAt || null,
              qnrcsLevelReference: form.reference.trim() || null,
              qnrcsRiskScore: form.riskScore === '' ? null : Number(form.riskScore),
            }
          : { qnrcsLevel: null },
      }),
    onSuccess: onSaved,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Nível de conformidade comunicado pelo CNCS</CardTitle>
      </CardHeader>
      <CardBody className="space-y-4">
        <p className="text-sm text-fg-secondary">
          O nível (Básico 0–99, Substancial 100–199, Elevado 200–1200 pontos) resulta da matriz de risco do
          Anexo II, cujas matrizes setoriais são publicadas pelo CNCS. A plataforma não o calcula: registe o
          nível e a notificação recebida (art. 9.º, n.º 5).
        </p>
        <div className="grid gap-3 md:grid-cols-4">
          <Field label="Nível" htmlFor="qn-level">
            <Select
              id="qn-level"
              disabled={!canManage}
              value={form.level}
              onChange={(e) => setForm({ ...form, level: e.target.value })}
            >
              <option value="">Não comunicado</option>
              {levels.map((l) => (
                <option key={l.level} value={l.level}>
                  {LEVEL_LABELS[l.level]} ({l.measures} medidas)
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Data da notificação" htmlFor="qn-date">
            <Input
              id="qn-date"
              type="date"
              disabled={!canManage || !form.level}
              value={form.notifiedAt}
              onChange={(e) => setForm({ ...form, notifiedAt: e.target.value })}
            />
          </Field>
          <Field label="Referência da notificação" htmlFor="qn-ref">
            <Input
              id="qn-ref"
              disabled={!canManage || !form.level}
              value={form.reference}
              onChange={(e) => setForm({ ...form, reference: e.target.value })}
            />
          </Field>
          <Field label="Pontuação (0–1200)" htmlFor="qn-score">
            <Input
              id="qn-score"
              type="number"
              min={0}
              max={1200}
              disabled={!canManage || !form.level}
              value={form.riskScore}
              onChange={(e) => setForm({ ...form, riskScore: e.target.value })}
            />
          </Field>
        </div>
        {canManage && (
          <div className="flex items-center gap-3">
            <Button onClick={() => save.mutate()} loading={save.isPending}>
              Guardar
            </Button>
            {save.isError && (
              <ErrorText>{save.error instanceof ApiError ? save.error.message : 'Erro ao guardar'}</ErrorText>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

const GROUP_LABELS: Record<PublicGroup, string> = {
  A: 'Grupo A (inclui as medidas do Grupo B)',
  B: 'Grupo B',
};

/** Anexo IV: medidas mínimas das entidades públicas relevantes (Grupos A e B; o A acumula o B, art. 30.º, n.º 3). */
function PublicEntityCard({
  orgId,
  data,
  group,
  canManage,
  canCheck,
  onSaved,
}: {
  orgId: string;
  data: PublicEntity | null;
  group: PublicGroup | null;
  canManage: boolean;
  canCheck: boolean;
  onSaved: () => void;
}) {
  const [value, setValue] = useState<string>(group ?? '');
  const save = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}`, { method: 'PATCH', body: { qnrcsPublicGroup: value || null } }),
    onSuccess: onSaved,
  });
  const preview = data?.preview ?? [];
  const s = data?.summary;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Entidade pública relevante — Anexo IV</CardTitle>
      </CardHeader>
      <CardBody className="space-y-4">
        <p className="text-sm text-fg-secondary">
          As entidades públicas relevantes aplicam as medidas do Anexo IV em vez das do Anexo III. O Grupo A
          aplica também as medidas do Grupo B. A qualificação é declarada pela entidade.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Qualificação" htmlFor="qn-group">
            <Select
              id="qn-group"
              disabled={!canManage}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            >
              <option value="">Não aplicável</option>
              {preview.map((p) => (
                <option key={p.group} value={p.group}>
                  {GROUP_LABELS[p.group]} — {p.measures} medidas
                </option>
              ))}
            </Select>
          </Field>
          {canManage && (
            <Button onClick={() => save.mutate()} disabled={value === (group ?? '')} loading={save.isPending}>
              Guardar
            </Button>
          )}
          {save.isError && (
            <ErrorText>{save.error instanceof ApiError ? save.error.message : 'Erro ao guardar'}</ErrorText>
          )}
        </div>
        {s && data && (
          <>
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge tone="neutral">{s.measures} medidas</Badge>
              <Badge tone="success">{s.MET} cumpridas</Badge>
              <Badge tone="warning">{s.PARTIAL} parciais</Badge>
              <Badge tone="critical">{s.NOT_MET} não cumpridas</Badge>
              <Badge tone="neutral">{s.NOT_ASSESSED} por avaliar</Badge>
            </div>
            <ScoreBar score={s.verifiedPct} level={level5(s.verifiedPct)} />
            <div className="space-y-3">
              {data.measures.map((m) => (
                <MeasureRow
                  key={m.id}
                  orgId={orgId}
                  m={m}
                  canCheck={canCheck}
                  onSaved={onSaved}
                  path={`public-measures/${m.id}`}
                  badge={`${m.group} · ${m.code}`}
                  title={m.area}
                />
              ))}
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
}

function ControlCard({
  orgId,
  control,
  canCheck,
  onSaved,
}: {
  orgId: string;
  control: QnrcsControl;
  canCheck: boolean;
  onSaved: () => void;
}) {
  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <span className="font-mono text-sm font-semibold">{control.code}</span>
            <span className="ml-2 text-sm text-fg-secondary">{control.title}</span>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={control.hasValidEvidence ? 'success' : 'neutral'}>
              {control.hasValidEvidence ? 'Com evidência válida' : 'Sem evidência válida'}
            </Badge>
            <span className="text-sm font-medium">{formatScore(control.score)}</span>
          </div>
        </div>
        {control.measures.map((m) => (
          <MeasureRow key={m.id} orgId={orgId} m={m} canCheck={canCheck} onSaved={onSaved} />
        ))}
      </CardBody>
    </Card>
  );
}

function MeasureRow({
  orgId,
  m,
  canCheck,
  onSaved,
  path,
  badge,
  title,
}: {
  orgId: string;
  m: Pick<MeasureItem, 'id' | 'measure' | 'verification' | 'status' | 'notes'> & { level?: LevelCode };
  canCheck: boolean;
  onSaved: () => void;
  path?: string;
  badge?: string;
  title?: string;
}) {
  const [status, setStatus] = useState<CheckStatus>(m.status);
  const [notes, setNotes] = useState(m.notes ?? '');
  const dirty = status !== m.status || notes !== (m.notes ?? '');
  const save = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/qnrcs/${path ?? `measures/${m.id}`}`, {
        method: 'PUT',
        body: { status, notes: notes.trim() || null },
      }),
    onSuccess: onSaved,
  });
  return (
    <div className="rounded-md border border-border p-3 text-sm">
      <div className="mb-1 flex items-center gap-2">
        <Badge tone="accent">{badge ?? LEVEL_LABELS[m.level!]}</Badge>
        {title && <span className="font-medium">{title}</span>}
        <Badge tone={CHECK_TONES[m.status]}>{CHECK_LABELS[m.status]}</Badge>
      </div>
      <p>{m.measure}</p>
      <p className="mt-1 text-fg-secondary">
        <span className="font-medium">Critério de verificação: </span>
        {m.verification}
      </p>
      {canCheck && (
        <div className="mt-3 grid gap-2 md:grid-cols-[180px_1fr_auto]">
          <Select
            aria-label="Estado da medida"
            value={status}
            onChange={(e) => setStatus(e.target.value as CheckStatus)}
          >
            {(Object.keys(CHECK_LABELS) as CheckStatus[]).map((s) => (
              <option key={s} value={s}>
                {CHECK_LABELS[s]}
              </option>
            ))}
          </Select>
          <Textarea
            aria-label="Notas"
            rows={1}
            placeholder="Notas / referência da evidência"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
            Guardar
          </Button>
        </div>
      )}
      {save.isError && <ErrorText>Erro ao guardar</ErrorText>}
    </div>
  );
}
