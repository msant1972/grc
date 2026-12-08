import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Building, Library, Lock, Pencil, Plus, Share2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { LevelBadge, ScoreBar, ScoreValue } from '../../components/compliance';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText } from '../../components/ui/misc';
import { api, ApiError } from '../../lib/api';
import {
  CERTIFICATION_LABELS,
  ORIGIN_LABELS,
  SOC2_CATEGORY_LABELS,
  STATUS_LABELS,
  type CatalogFramework,
  type CertificationStatus,
  type ScopeEntry,
} from './types';

const orgApi = <T,>(path: string, opts: Parameters<typeof api>[1] = {}) =>
  api<T>(path, { ...opts, tenant: false });
const errorText = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : 'Erro inesperado';

const CERT_TONE: Record<CertificationStatus, 'success' | 'primary' | 'warning' | 'critical' | 'neutral'> = {
  CERTIFIED: 'success',
  ATTESTED: 'success',
  AUDIT_SCHEDULED: 'primary',
  READINESS: 'warning',
  NOT_STARTED: 'neutral',
  EXPIRED: 'critical',
  NOT_APPLICABLE: 'neutral',
};

export function ScopeTab({
  orgId,
  scope,
  catalog,
  canWrite,
  canCascade,
  onOpenMatrix,
}: {
  orgId: string;
  scope: ScopeEntry[];
  catalog: CatalogFramework[];
  canWrite: boolean;
  canCascade: boolean;
  onOpenMatrix: (code: string) => void;
}) {
  const available = catalog.filter((f) => !scope.some((s) => s.framework.code === f.code));
  return (
    <div className="space-y-4">
      {(canWrite || canCascade) && (
        <div className="flex flex-wrap justify-end gap-2">
          {canCascade && <CascadeDialog orgId={orgId} catalog={catalog} />}
          {canWrite && available.length > 0 && <ActivateDialog orgId={orgId} available={available} />}
        </div>
      )}
      {scope.length === 0 ? (
        <Card>
          <EmptyState icon={Library} title="Nenhum referencial no âmbito desta entidade">
            {canWrite
              ? 'Ative a ISO 27001 e os regulamentos aplicáveis para começar a medir o cumprimento.'
              : 'O CISO da entidade ainda não definiu o âmbito.'}
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {scope.map((s) => (
            <ScopeCard
              key={s.id}
              orgId={orgId}
              entry={s}
              canWrite={canWrite}
              canCascade={canCascade}
              onOpenMatrix={onOpenMatrix}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ScopeCard({
  orgId,
  entry,
  canWrite,
  canCascade,
  onOpenMatrix,
}: {
  orgId: string;
  entry: ScopeEntry;
  canWrite: boolean;
  canCascade: boolean;
  onOpenMatrix: (code: string) => void;
}) {
  const qc = useQueryClient();
  const locked = entry.scopeOrigin === 'MANDATORY_GROUP' && !canCascade;
  const remove = useMutation({
    mutationFn: () =>
      orgApi<void>(`/organizations/${orgId}/frameworks/${entry.framework.code}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['fw-scope', orgId] }),
  });
  const c = entry.counts;
  return (
    <Card className="flex flex-col">
      <CardHeader className="items-start">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">{entry.framework.shortName}</CardTitle>
            {entry.framework.isPivot && <Badge tone="primary">Pivô</Badge>}
          </div>
          <p className="mt-0.5 truncate text-xs text-fg-secondary" title={entry.framework.name}>
            {entry.framework.name}
          </p>
        </div>
        <Badge tone={CERT_TONE[entry.certificationStatus]}>
          {CERTIFICATION_LABELS[entry.certificationStatus]}
        </Badge>
      </CardHeader>
      <CardBody className="flex flex-1 flex-col gap-4">
        <div className="flex items-end justify-between gap-3">
          <ScoreValue score={entry.score} level={entry.level} className="text-3xl" />
          <LevelBadge level={entry.level} />
        </div>
        <div className="space-y-1.5">
          <ScoreBar score={entry.score} level={entry.level} target={entry.targetScore} />
          <div className="flex justify-between text-xs text-fg-muted">
            <span>
              Meta {entry.targetScore}%
              {entry.targetDate ? ` até ${new Date(entry.targetDate).toLocaleDateString('pt-PT')}` : ''}
            </span>
            <span>{c.total} controlos</span>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          {(['IMPLEMENTED', 'NEEDS_REVIEW', 'IN_PROGRESS', 'NOT_STARTED', 'NOT_APPLICABLE'] as const).map(
            (k) => (
              <div key={k} className="flex justify-between gap-2">
                <dt className="text-fg-secondary">{STATUS_LABELS[k]}</dt>
                <dd className="font-mono tabular-nums">{c[k]}</dd>
              </div>
            ),
          )}
        </dl>
        <div className="flex flex-wrap gap-1.5">
          {entry.scopeOrigin !== 'LOCAL' && (
            <Badge tone={entry.scopeOrigin === 'MANDATORY_GROUP' ? 'accent' : 'neutral'}>
              {entry.scopeOrigin === 'MANDATORY_GROUP' && <Lock className="size-3" aria-hidden />}
              {ORIGIN_LABELS[entry.scopeOrigin]}
            </Badge>
          )}
          {entry.soc2Categories?.map((cat) => (
            <Badge key={cat}>{SOC2_CATEGORY_LABELS[cat] ?? cat}</Badge>
          ))}
        </div>
        {entry.scopeStatement && (
          <p className="line-clamp-3 text-xs text-fg-secondary">{entry.scopeStatement}</p>
        )}
        {remove.error && <ErrorText>{errorText(remove.error)}</ErrorText>}
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3">
          <Button variant="ghost" size="sm" onClick={() => onOpenMatrix(entry.framework.code)}>
            Ver matriz <ArrowRight className="size-3.5" />
          </Button>
          {canWrite && (
            <div className="flex gap-1">
              <EditScopeDialog orgId={orgId} entry={entry} />
              {!locked && !entry.framework.mandatory && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Retirar ${entry.framework.shortName} do âmbito`}
                  loading={remove.isPending}
                  onClick={() => {
                    if (
                      confirm(
                        `Retirar ${entry.framework.shortName} do âmbito? Os controlos e o histórico mantêm-se.`,
                      )
                    )
                      remove.mutate();
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </div>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

interface ScopeForm {
  targetScore: string;
  targetDate: string;
  certificationStatus: CertificationStatus;
  certifiedUntil: string;
  scopeStatement: string;
  soc2Categories: string[];
}

function ScopeFields({
  form,
  set,
  isSoc2,
}: {
  form: ScopeForm;
  set: (f: Partial<ScopeForm>) => void;
  isSoc2: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Meta de cumprimento (%)" htmlFor="target">
          <Input
            id="target"
            type="number"
            min={0}
            max={100}
            value={form.targetScore}
            onChange={(e) => set({ targetScore: e.target.value })}
          />
        </Field>
        <Field label="Data-alvo" htmlFor="targetDate">
          <Input
            id="targetDate"
            type="date"
            value={form.targetDate}
            onChange={(e) => set({ targetDate: e.target.value })}
          />
        </Field>
        <Field label="Certificação / atestação" htmlFor="cert">
          <Select
            id="cert"
            value={form.certificationStatus}
            onChange={(e) => set({ certificationStatus: e.target.value as CertificationStatus })}
          >
            {Object.entries(CERTIFICATION_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Válida até" htmlFor="certUntil">
          <Input
            id="certUntil"
            type="date"
            value={form.certifiedUntil}
            onChange={(e) => set({ certifiedUntil: e.target.value })}
          />
        </Field>
      </div>
      {isSoc2 && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-fg">Categorias TSC em âmbito</legend>
          <div className="grid grid-cols-2 gap-1.5 text-sm">
            {Object.entries(SOC2_CATEGORY_LABELS).map(([k, v]) => (
              <label key={k} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={k === 'SECURITY' || form.soc2Categories.includes(k)}
                  disabled={k === 'SECURITY'}
                  onChange={(e) =>
                    set({
                      soc2Categories: e.target.checked
                        ? [...form.soc2Categories, k]
                        : form.soc2Categories.filter((x) => x !== k),
                    })
                  }
                />
                {v}
                {k === 'SECURITY' && <span className="text-xs text-fg-muted">(sempre)</span>}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Field label="Declaração de âmbito" htmlFor="statement">
        <textarea
          id="statement"
          rows={3}
          className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-muted focus:border-primary"
          placeholder="Ex.: sistemas de informação que suportam as operações logísticas em Portugal"
          value={form.scopeStatement}
          onChange={(e) => set({ scopeStatement: e.target.value })}
        />
      </Field>
    </div>
  );
}

function toPayload(form: ScopeForm, isSoc2: boolean) {
  return {
    targetScore: Number(form.targetScore),
    targetDate: form.targetDate || null,
    certificationStatus: form.certificationStatus,
    certifiedUntil: form.certifiedUntil || null,
    scopeStatement: form.scopeStatement.trim() || null,
    ...(isSoc2
      ? { soc2Categories: ['SECURITY', ...form.soc2Categories.filter((c) => c !== 'SECURITY')] }
      : {}),
  };
}

function ActivateDialog({ orgId, available }: { orgId: string; available: CatalogFramework[] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(available[0]!.code);
  const [form, setForm] = useState<ScopeForm>({
    targetScore: '85',
    targetDate: '',
    certificationStatus: 'READINESS',
    certifiedUntil: '',
    scopeStatement: '',
    soc2Categories: [],
  });
  const fw = available.find((f) => f.code === code) ?? available[0]!;
  const isSoc2 = fw.code === 'SOC2_TSC_2017';
  const m = useMutation({
    mutationFn: () =>
      orgApi<ScopeEntry & { controlsCreated: number }>(`/organizations/${orgId}/frameworks`, {
        method: 'POST',
        body: { framework: fw.code, ...toPayload(form, isSoc2) },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fw-scope', orgId] });
      setOpen(false);
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus className="size-4" /> Ativar referencial
      </Button>
      <DialogContent
        title="Ativar referencial"
        description="Os controlos necessários são instanciados; os controlos ISO já existentes são reutilizados."
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Referencial" htmlFor="fw">
            <Select id="fw" value={fw.code} onChange={(e) => setCode(e.target.value)}>
              {available.map((f) => (
                <option key={f.code} value={f.code}>
                  {f.shortName} — {f.name}
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-xs text-fg-secondary">
            {fw.requirements} requisitos
            {fw.isPivot
              ? ''
              : ` · ${fw.mappedRequirements} mapeados para a ISO 27001 · ${fw.ownControls} controlos próprios`}
          </p>
          <ScopeFields form={form} set={(f) => setForm({ ...form, ...f })} isSoc2={isSoc2} />
          {m.error && <ErrorText>{errorText(m.error)}</ErrorText>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending}>
              Ativar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditScopeDialog({ orgId, entry }: { orgId: string; entry: ScopeEntry }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const isSoc2 = entry.framework.code === 'SOC2_TSC_2017';
  const initial = (): ScopeForm => ({
    targetScore: String(entry.targetScore),
    targetDate: entry.targetDate ?? '',
    certificationStatus: entry.certificationStatus,
    certifiedUntil: entry.certifiedUntil ?? '',
    scopeStatement: entry.scopeStatement ?? '',
    soc2Categories: entry.soc2Categories ?? [],
  });
  const [form, setForm] = useState<ScopeForm>(initial);
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/frameworks/${entry.framework.code}`, {
        method: 'PATCH',
        body: toPayload(form, isSoc2),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fw-scope', orgId] });
      void qc.invalidateQueries({ queryKey: ['compliance', orgId] });
      setOpen(false);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setForm(initial());
        setOpen(o);
      }}
    >
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Editar âmbito de ${entry.framework.shortName}`}
        onClick={() => setOpen(true)}
      >
        <Pencil className="size-3.5" />
      </Button>
      <DialogContent title={`Âmbito — ${entry.framework.shortName}`}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <ScopeFields form={form} set={(f) => setForm({ ...form, ...f })} isSoc2={isSoc2} />
          {m.error && <ErrorText>{errorText(m.error)}</ErrorText>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending}>
              Guardar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** POST /controls/cascade — a Holding impõe ou recomenda um referencial a toda a sub-árvore. */
function CascadeDialog({ orgId, catalog }: { orgId: string; catalog: CatalogFramework[] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(catalog[0]?.code ?? '');
  const [origin, setOrigin] = useState<'MANDATORY_GROUP' | 'RECOMMENDED_GROUP'>('MANDATORY_GROUP');
  const m = useMutation({
    mutationFn: () =>
      orgApi<{ organizations: number; activated: number; controlsCreated: number }>(
        `/organizations/${orgId}/controls/cascade`,
        {
          method: 'POST',
          body: { framework: code, scopeOrigin: origin },
        },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fw-scope'] });
      void qc.invalidateQueries({ queryKey: ['rollup'] });
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) m.reset();
        setOpen(o);
      }}
    >
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Share2 className="size-4" /> Propagar ao grupo
      </Button>
      <DialogContent
        title="Propagar referencial ao grupo"
        description="Ativa o referencial nesta entidade e em todas as descendentes e marca a origem dos controlos."
      >
        {m.data ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-md bg-success-soft p-3 text-sm text-success">
              <Building className="size-4" />
              {m.data.organizations} entidades abrangidas · {m.data.activated} ativações novas ·{' '}
              {m.data.controlsCreated} controlos criados
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setOpen(false)}>Fechar</Button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              m.mutate();
            }}
          >
            <Field label="Referencial" htmlFor="cfw">
              <Select id="cfw" value={code} onChange={(e) => setCode(e.target.value)}>
                {catalog.map((f) => (
                  <option key={f.code} value={f.code}>
                    {f.shortName} — {f.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Natureza"
              htmlFor="origin"
              hint="Um referencial imposto não pode ser retirado pelas subsidiárias."
            >
              <Select id="origin" value={origin} onChange={(e) => setOrigin(e.target.value as typeof origin)}>
                <option value="MANDATORY_GROUP">{ORIGIN_LABELS.MANDATORY_GROUP}</option>
                <option value="RECOMMENDED_GROUP">{ORIGIN_LABELS.RECOMMENDED_GROUP}</option>
              </Select>
            </Field>
            {m.error && <ErrorText>{errorText(m.error)}</ErrorText>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" loading={m.isPending}>
                Propagar
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
