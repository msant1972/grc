import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Gavel, Landmark, Plus, Scale } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { api } from '../../lib/api';
import {
  ANNEX_LABELS,
  BASIS_LABELS,
  eur,
  fmtDate,
  NIS2_LABELS,
  NIS2_TONES,
  SIZE_LABELS,
  type Nis2Overview,
  type Nis2Result,
  type ScopingVersion,
} from './types';

const orgApi = <T,>(path: string, opts: Parameters<typeof api>[1] = {}) =>
  api<T>(path, { ...opts, tenant: false });

/** Enquadramento NIS2 com histórico de versões imutáveis e efeito de grupo. */
export function Nis2Tab({ orgId, canWrite }: { orgId: string; canWrite: boolean }) {
  const q = useQuery({
    queryKey: ['nis2', orgId],
    queryFn: () => orgApi<Nis2Overview>(`/organizations/${orgId}/nis2-scoping`),
  });
  const [wizard, setWizard] = useState(false);
  const [authority, setAuthority] = useState<ScopingVersion | null>(null);

  if (q.isLoading) return <Spinner className="mx-auto my-16 block" />;
  if (q.error) return <ErrorText>{q.error.message}</ErrorText>;
  const d = q.data!;
  const latest = d.history[0];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Classificação atual</CardTitle>
          </CardHeader>
          <CardBody className="space-y-3">
            {d.classification ? (
              <Badge tone={NIS2_TONES[d.classification]} className="px-3 py-1 text-sm">
                {NIS2_LABELS[d.classification]}
              </Badge>
            ) : (
              <p className="text-sm text-fg-secondary">Ainda sem enquadramento.</p>
            )}
            {latest?.authorityQualification && (
              <p className="flex items-center gap-1.5 text-xs text-fg-secondary">
                <Landmark className="size-3.5" /> Qualificação da autoridade de{' '}
                {fmtDate(latest.authorityDecisionAt)} (prevalece)
              </p>
            )}
            {canWrite && (
              <Button onClick={() => setWizard(true)} className="w-full">
                <Plus /> {latest ? 'Novo enquadramento' : 'Iniciar enquadramento'}
              </Button>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Dados próprios da entidade</CardTitle>
          </CardHeader>
          <CardBody>
            <FiguresList f={d.ownFigures} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Grupo (efeito de grupo)</CardTitle>
          </CardHeader>
          <CardBody>
            <FiguresList f={d.groupFigures} />
            <p className="mt-2 text-xs text-fg-muted">
              Totais de {d.groupFigures.entities} entidades da árvore
              {d.groupFigures.entitiesWithData < d.groupFigures.entities &&
                ` (${d.groupFigures.entities - d.groupFigures.entitiesWithData} sem dados)`}
              . Recomendação 2003/361/CE: empresas ligadas somam efetivos e financeiros.
            </p>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Histórico de versões</CardTitle>
          <span className="text-xs text-fg-muted">Cada enquadramento é uma versão imutável</span>
        </CardHeader>
        {d.history.length === 0 ? (
          <EmptyState icon={Scale} title="Sem enquadramento NIS2">
            O assistente classifica a entidade como essencial, importante ou fora do âmbito, com a
            fundamentação legal.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {d.history.map((h, i) => (
              <li key={h.id} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={NIS2_TONES[h.result]}>{NIS2_LABELS[h.result]}</Badge>
                  {h.authorityQualification && (
                    <Badge tone="accent">
                      <Gavel className="size-3" /> Autoridade: {NIS2_LABELS[h.authorityQualification]}
                    </Badge>
                  )}
                  {i === 0 && <Badge tone="primary">Atual</Badge>}
                  <span className="text-xs text-fg-secondary">
                    {new Date(h.createdAt).toLocaleString('pt-PT')} · {ANNEX_LABELS[h.annex]}
                    {h.sizeCategory && ` · ${SIZE_LABELS[h.sizeCategory]}`}
                    {h.groupEffect ? ' · com efeito de grupo' : ' · sem efeito de grupo'}
                  </span>
                  {canWrite && !h.authorityQualification && (
                    <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setAuthority(h)}>
                      <Landmark /> Registar qualificação da autoridade
                    </Button>
                  )}
                </div>
                <ul className="list-disc space-y-0.5 pl-5 text-sm text-fg-secondary">
                  {h.rationale.split('\n').map((line, j) => (
                    <li key={j}>{line}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {wizard && <ScopingDialog orgId={orgId} overview={d} onClose={() => setWizard(false)} />}
      {authority && <AuthorityDialog orgId={orgId} version={authority} onClose={() => setAuthority(null)} />}
    </div>
  );
}

function FiguresList({
  f,
}: {
  f: { employees: number | null; annualTurnoverEur: number | null; balanceSheetEur: number | null };
}) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt className="text-fg-secondary">Efetivos</dt>
      <dd className="text-right font-medium tabular-nums">{f.employees ?? '—'}</dd>
      <dt className="text-fg-secondary">Volume de negócios</dt>
      <dd className="text-right font-medium tabular-nums">{eur(f.annualTurnoverEur)}</dd>
      <dt className="text-fg-secondary">Balanço total</dt>
      <dd className="text-right font-medium tabular-nums">{eur(f.balanceSheetEur)}</dd>
    </dl>
  );
}

const num = (s: string) => (s.trim() === '' ? null : Number(s));

function ScopingDialog({
  orgId,
  overview,
  onClose,
}: {
  orgId: string;
  overview: Nis2Overview;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const last = overview.history[0];
  const [f, setF] = useState({
    annex: last?.annex ?? 'ANNEX_I',
    sector: last?.sector ?? overview.sector ?? '',
    subsector: last?.subsector ?? '',
    entityType: last?.entityType ?? '',
    basis: last?.sizeIndependentBasis ?? '',
    employees: overview.ownFigures.employees?.toString() ?? '',
    turnover: overview.ownFigures.annualTurnoverEur?.toString() ?? '',
    balance: overview.ownFigures.balanceSheetEur?.toString() ?? '',
    groupEffect: last?.groupEffect ?? true,
    justification: last?.independenceJustification ?? '',
  });
  const set =
    (k: keyof typeof f) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setF({
        ...f,
        [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value,
      });

  const m = useMutation({
    mutationFn: () =>
      orgApi<ScopingVersion>(`/organizations/${orgId}/nis2-scoping`, {
        method: 'POST',
        body: {
          annex: f.annex,
          sector: f.sector || null,
          subsector: f.subsector || null,
          entityType: f.entityType || null,
          sizeIndependentBasis: f.basis || null,
          employees: num(f.employees),
          annualTurnoverEur: num(f.turnover),
          balanceSheetEur: num(f.balance),
          groupEffect: f.groupEffect,
          independenceJustification: f.groupEffect ? null : f.justification,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['nis2', orgId] });
      void qc.invalidateQueries({ queryKey: ['fw-scope', orgId] });
      void qc.invalidateQueries({ queryKey: ['me'] });
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Enquadramento NIS2"
        description="Diretiva (UE) 2022/2555, Art. 2.º e 3.º. O resultado fica registado numa nova versão imutável."
        className="w-[min(94vw,44rem)]"
      >
        <form
          className="max-h-[70vh] space-y-4 overflow-y-auto pr-1"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Setor (anexos da diretiva)" htmlFor="annex">
            <Select id="annex" value={f.annex} onChange={set('annex')}>
              {Object.entries(ANNEX_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Setor" htmlFor="sector">
              <Input id="sector" value={f.sector} onChange={set('sector')} placeholder="ex.: Transportes" />
            </Field>
            <Field label="Subsetor" htmlFor="subsector">
              <Input
                id="subsector"
                value={f.subsector}
                onChange={set('subsector')}
                placeholder="ex.: Rodoviário"
              />
            </Field>
            <Field label="Tipo de entidade" htmlFor="etype">
              <Input id="etype" value={f.entityType} onChange={set('entityType')} />
            </Field>
          </div>
          <Field label="Critério independente da dimensão (se aplicável)" htmlFor="basis">
            <Select id="basis" value={f.basis} onChange={set('basis')}>
              <option value="">Nenhum</option>
              {Object.entries(BASIS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-fg">
              Dados próprios da entidade (último exercício)
            </legend>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Efetivos (UTA)" htmlFor="emp">
                <Input id="emp" type="number" min={0} value={f.employees} onChange={set('employees')} />
              </Field>
              <Field label="Volume de negócios (€)" htmlFor="turn">
                <Input id="turn" type="number" min={0} value={f.turnover} onChange={set('turnover')} />
              </Field>
              <Field label="Balanço total (€)" htmlFor="bal">
                <Input id="bal" type="number" min={0} value={f.balance} onChange={set('balance')} />
              </Field>
            </div>
          </fieldset>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={f.groupEffect} onChange={set('groupEffect')} />
            <span>
              <span className="font-medium">Aplicar efeito de grupo</span>
              <span className="block text-xs text-fg-secondary">
                Soma os dados de todas as entidades da árvore ({overview.groupFigures.employees} efetivos,{' '}
                {eur(overview.groupFigures.annualTurnoverEur)}). Desmarque só com fundamento de independência
                (considerando 16).
              </span>
            </span>
          </label>
          {!f.groupEffect && (
            <Field label="Justificação do grau de independência" htmlFor="just" hint="Mínimo 20 caracteres.">
              <textarea
                id="just"
                rows={3}
                value={f.justification}
                onChange={set('justification')}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              />
            </Field>
          )}
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending}>
              Classificar e registar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AuthorityDialog({
  orgId,
  version,
  onClose,
}: {
  orgId: string;
  version: ScopingVersion;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [qualification, setQ] = useState<Nis2Result>(version.result);
  const [decidedAt, setDate] = useState(new Date().toISOString().slice(0, 10));
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/nis2-scoping/${version.id}/authority`, {
        method: 'POST',
        body: { qualification, decidedAt },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['nis2', orgId] });
      void qc.invalidateQueries({ queryKey: ['me'] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Qualificação da autoridade competente"
        description="A notificação da autoridade (CNCS) prevalece sobre o resultado calculado. Só pode ser registada uma vez por versão."
      >
        <div className="space-y-4">
          <Field label="Qualificação" htmlFor="aq">
            <Select id="aq" value={qualification} onChange={(e) => setQ(e.target.value as Nis2Result)}>
              {Object.entries(NIS2_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Data da decisão" htmlFor="ad">
            <Input id="ad" type="date" value={decidedAt} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={m.isPending} onClick={() => m.mutate()}>
              Registar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
