import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Network, Pencil, Plus, Server, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { useActiveOrg, usePermissions } from '../../hooks/useMe';
import { api, ApiError, download, uploadForm } from '../../lib/api';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import {
  ASSET_TYPES,
  BIA_DIMENSIONS,
  BIA_WINDOWS,
  CRITICALITY_LABELS,
  CRITICALITY_TONES,
  criticalityOf,
  hoursLabel,
  IMPACT_LABELS,
  mtpdOf,
  type Asset,
  type BiaDimension,
  type BusinessProcess,
  type ImpactMatrix,
} from './types';

const orgApi = <T,>(path: string, opts: Parameters<typeof api>[1] = {}) =>
  api<T>(path, { ...opts, tenant: false });
const MANAGE = ['FULL', 'GROUP', 'LOCAL', 'SUBTREE', 'CHILDREN_ONLY'];
const IMPACT_BG = ['', 'bg-level-5', 'bg-level-4', 'bg-level-3', 'bg-level-2', 'bg-level-1'];
const CIA_BG = ['', 'bg-level-5', 'bg-level-4', 'bg-level-3', 'bg-level-2', 'bg-level-1'];

type Tab = 'bia' | 'assets';

/** Ativos & BIA (Fase 4): análise de impacto no negócio (MTPD/RTO/RPO) e inventário de ativos com CIA. */
export function AssetsPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const scopes = perms?.permissions['risks.edit'].scopes ?? [];
  const manage = scopes.some((s) => MANAGE.includes(s));
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) ?? 'bia';
  return (
    <div className="space-y-6">
      <PageHeader
        title="Ativos & BIA"
        subtitle={`${org?.name ?? ''} · Processos críticos, tempos de recuperação e inventário de ativos (CIA).`}
      />
      <div className="flex gap-1 border-b border-border" role="tablist">
        {(
          [
            ['bia', 'Análise de impacto (BIA)'],
            ['assets', 'Inventário de ativos'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setParams({ tab: id }, { replace: true })}
            className={cn(
              '-mb-px border-b-2 px-4 py-2 text-sm',
              tab === id
                ? 'border-primary font-medium text-fg'
                : 'border-transparent text-fg-secondary hover:text-fg',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {orgId && tab === 'bia' && <BiaTab key={orgId} orgId={orgId} manage={manage} />}
      {orgId && tab === 'assets' && <AssetsTab key={orgId} orgId={orgId} manage={manage} />}
    </div>
  );
}

function useOwners(orgId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['assignable-owners', orgId],
    queryFn: () =>
      orgApi<{ id: string; fullName: string }[]>(`/organizations/${orgId}/controls/assignable-owners`),
    enabled,
    staleTime: 5 * 60_000,
  });
}

// ---------------------------------------------------------------------------
// BIA
// ---------------------------------------------------------------------------

function BiaTab({ orgId, manage }: { orgId: string; manage: boolean }) {
  const q = useQuery({
    queryKey: ['bia', orgId],
    queryFn: () => orgApi<BusinessProcess[]>(`/organizations/${orgId}/bia/processes`),
  });
  const [editing, setEditing] = useState<BusinessProcess | 'new' | null>(null);
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: (id: string) => orgApi(`/organizations/${orgId}/bia/processes/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['bia', orgId] }),
  });
  if (q.isLoading) return <Spinner className="mx-auto my-16 block" />;
  if (q.error) return <ErrorText>{q.error.message}</ErrorText>;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Processos de negócio</CardTitle>
        {manage && (
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus /> Novo processo
          </Button>
        )}
      </CardHeader>
      <ErrorText>{del.error?.message}</ErrorText>
      {q.data!.length === 0 ? (
        <EmptyState icon={Network} title="Sem processos analisados">
          Classifique o impacto da interrupção de cada processo ao longo do tempo: a plataforma deriva o MTPD,
          sugere o RTO e a criticidade.
        </EmptyState>
      ) : (
        <table className="w-full text-sm">
          <thead className="border-b border-border text-left text-xs text-fg-secondary">
            <tr>
              <th className="px-5 py-2 font-medium">Processo</th>
              <th className="px-3 py-2 font-medium">Criticidade</th>
              <th className="px-3 py-2 text-right font-medium">MTPD</th>
              <th className="px-3 py-2 text-right font-medium">RTO</th>
              <th className="px-3 py-2 text-right font-medium">RPO</th>
              <th className="px-3 py-2 font-medium">Impacto no tempo</th>
              <th className="px-3 py-2 text-right font-medium">Ativos</th>
              <th className="w-20 px-5 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {q.data!.map((p) => (
              <tr key={p.id}>
                <td className="px-5 py-3">
                  <div className="font-medium text-fg">{p.name}</div>
                  <div className="text-xs text-fg-muted">
                    {[p.department, p.ownerName].filter(Boolean).join(' · ') || '—'}
                  </div>
                </td>
                <td className="px-3 py-3">
                  <Badge tone={CRITICALITY_TONES[p.criticality]}>{CRITICALITY_LABELS[p.criticality]}</Badge>
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{hoursLabel(p.mtpdHours)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{hoursLabel(p.rtoHours)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{hoursLabel(p.rpoHours)}</td>
                <td className="px-3 py-3">
                  <MiniMatrix m={p.impactMatrix} />
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{p.assets}</td>
                <td className="px-5 py-3 text-right whitespace-nowrap">
                  {manage && (
                    <>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Editar ${p.name}`}
                        onClick={() => setEditing(p)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Remover ${p.name}`}
                        onClick={() => confirm(`Remover o processo «${p.name}»?`) && del.mutate(p.id)}
                      >
                        <Trash2 />
                      </Button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && (
        <ProcessDialog
          orgId={orgId}
          process={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

/** Pré-visualização compacta da matriz (máximo das dimensões por janela). */
function MiniMatrix({ m }: { m: ImpactMatrix }) {
  const max = BIA_WINDOWS.map((_, i) => Math.max(...Object.values(m).map((r) => r[i] ?? 1)));
  return (
    <div className="flex gap-0.5" aria-label="Impacto máximo por janela temporal">
      {max.map((v, i) => (
        <span
          key={i}
          title={`${BIA_WINDOWS[i]}: ${IMPACT_LABELS[v]}`}
          className={cn(
            'flex h-5 w-7 items-center justify-center rounded-sm text-[10px] font-semibold text-white',
            IMPACT_BG[v],
          )}
        >
          {v}
        </span>
      ))}
    </div>
  );
}

const emptyMatrix = (): ImpactMatrix => ({
  FINANCIAL: [1, 1, 2, 3, 3],
  OPERATIONAL: [1, 2, 3, 3, 4],
  LEGAL_REGULATORY: [1, 1, 1, 2, 3],
  REPUTATIONAL: [1, 1, 2, 2, 3],
});

function ProcessDialog({
  orgId,
  process,
  onClose,
}: {
  orgId: string;
  process: BusinessProcess | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const owners = useOwners(orgId, true);
  const [name, setName] = useState(process?.name ?? '');
  const [department, setDepartment] = useState(process?.department ?? '');
  const [ownerUserId, setOwner] = useState(process?.ownerUserId ?? '');
  const [matrix, setMatrix] = useState<ImpactMatrix>(process?.impactMatrix ?? emptyMatrix());
  const [rto, setRto] = useState(process ? String(process.rtoHours) : '');
  const [rpo, setRpo] = useState(process ? String(process.rpoHours) : '');
  const mtpd = mtpdOf(matrix);
  const suggested = Math.max(1, Math.floor(mtpd * 0.75));
  const crit = criticalityOf(mtpd);
  const monotonic = Object.values(matrix).every((r) => r.every((v, i) => i === 0 || v >= r[i - 1]!));

  const setCell = (d: BiaDimension, i: number, v: number) => {
    const row = [...matrix[d]];
    row[i] = v;
    // Mantém a monotonia: as janelas seguintes não ficam abaixo do novo valor.
    for (let j = i + 1; j < row.length; j++) row[j] = Math.max(row[j]!, v);
    setMatrix({ ...matrix, [d]: row });
  };

  const m = useMutation({
    mutationFn: () => {
      const body = {
        name,
        department: department || null,
        ownerUserId: ownerUserId || null,
        impactMatrix: matrix,
        rtoHours: rto === '' ? null : Number(rto),
        rpoHours: rpo === '' ? null : Number(rpo),
      };
      return process
        ? orgApi(`/organizations/${orgId}/bia/processes/${process.id}`, { method: 'PATCH', body })
        : orgApi(`/organizations/${orgId}/bia/processes`, { method: 'POST', body });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['bia', orgId] });
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={process ? 'Editar processo' : 'Novo processo de negócio'}
        description="Classifique o impacto (1–5) de uma interrupção em cada janela temporal."
        className="w-[min(94vw,46rem)]"
      >
        <form
          className="max-h-[72vh] space-y-4 overflow-y-auto pr-1"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Processo" htmlFor="bp-name">
              <Input
                id="bp-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
              />
            </Field>
            <Field label="Departamento" htmlFor="bp-dept">
              <Input id="bp-dept" value={department} onChange={(e) => setDepartment(e.target.value)} />
            </Field>
            <Field label="Responsável" htmlFor="bp-owner">
              <Select id="bp-owner" value={ownerUserId} onChange={(e) => setOwner(e.target.value)}>
                <option value="">—</option>
                {owners.data?.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.fullName}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-fg-secondary">
                <th className="py-1 text-left font-medium">Dimensão</th>
                {BIA_WINDOWS.map((w) => (
                  <th key={w} className="py-1 font-medium">
                    {w}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(Object.keys(BIA_DIMENSIONS) as BiaDimension[]).map((d) => (
                <tr key={d}>
                  <td className="py-1 pr-2 text-fg-secondary">{BIA_DIMENSIONS[d]}</td>
                  {BIA_WINDOWS.map((w, i) => (
                    <td key={w} className="p-0.5">
                      <Select
                        aria-label={`${BIA_DIMENSIONS[d]} — ${w}`}
                        value={matrix[d][i]}
                        onChange={(e) => setCell(d, i, Number(e.target.value))}
                        className={cn(
                          'h-8 text-center text-xs font-semibold text-white',
                          IMPACT_BG[matrix[d][i]!],
                        )}
                      >
                        {[1, 2, 3, 4, 5].map((v) => (
                          <option key={v} value={v} className="bg-surface text-fg">
                            {v} · {IMPACT_LABELS[v]}
                          </option>
                        ))}
                      </Select>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="grid gap-3 rounded-md bg-muted/60 p-3 text-sm sm:grid-cols-3">
            <div>
              <div className="text-xs text-fg-secondary">MTPD (impacto ≥ 4)</div>
              <div className="font-semibold tabular-nums">{hoursLabel(mtpd)}</div>
            </div>
            <div>
              <div className="text-xs text-fg-secondary">RTO sugerido (75 %)</div>
              <div className="font-semibold tabular-nums">{hoursLabel(suggested)}</div>
            </div>
            <div>
              <div className="text-xs text-fg-secondary">Criticidade</div>
              <Badge tone={CRITICALITY_TONES[crit]}>{CRITICALITY_LABELS[crit]}</Badge>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="RTO (horas)"
              htmlFor="bp-rto"
              hint={`Vazio = sugerido (${suggested} h). Não pode exceder o MTPD.`}
            >
              <Input
                id="bp-rto"
                type="number"
                min={0}
                max={mtpd}
                value={rto}
                onChange={(e) => setRto(e.target.value)}
              />
            </Field>
            <Field
              label="RPO (horas)"
              htmlFor="bp-rpo"
              hint="Perda de dados tolerável. Vazio = igual ao RTO."
            >
              <Input id="bp-rpo" type="number" min={0} value={rpo} onChange={(e) => setRpo(e.target.value)} />
            </Field>
          </div>
          <ErrorText>
            {!monotonic ? 'O impacto não pode diminuir com o tempo de interrupção.' : m.error?.message}
          </ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending} disabled={!monotonic || name.trim().length < 2}>
              Guardar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Ativos
// ---------------------------------------------------------------------------

function AssetsTab({ orgId, manage }: { orgId: string; manage: boolean }) {
  const q = useQuery({
    queryKey: ['assets', orgId],
    queryFn: () => orgApi<Asset[]>(`/organizations/${orgId}/assets`),
  });
  const [editing, setEditing] = useState<Asset | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: (id: string) => orgApi(`/organizations/${orgId}/assets/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assets', orgId] }),
  });
  const exp = useMutation({
    mutationFn: () =>
      download(
        `/organizations/${orgId}/assets/export`,
        `ativos-${new Date().toISOString().slice(0, 10)}.xlsx`,
      ),
  });
  if (q.isLoading) return <Spinner className="mx-auto my-16 block" />;
  if (q.error) return <ErrorText>{q.error.message}</ErrorText>;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Inventário de ativos</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            loading={exp.isPending}
            onClick={() => exp.mutate()}
            title="Descarrega o inventário em Excel (serve também de modelo para importar)"
          >
            <Download /> Exportar Excel
          </Button>
          {manage && (
            <Button size="sm" variant="secondary" onClick={() => setImporting(true)}>
              <Upload /> Importar Excel
            </Button>
          )}
          {manage && (
            <Button size="sm" onClick={() => setEditing('new')}>
              <Plus /> Novo ativo
            </Button>
          )}
        </div>
      </CardHeader>
      <ErrorText>{del.error?.message ?? exp.error?.message}</ErrorText>
      {q.data!.length === 0 ? (
        <EmptyState icon={Server} title="Sem ativos inventariados">
          Registe os ativos que suportam os processos críticos e classifique a confidencialidade, integridade
          e disponibilidade.
        </EmptyState>
      ) : (
        <table className="w-full text-sm">
          <thead className="border-b border-border text-left text-xs text-fg-secondary">
            <tr>
              <th className="px-5 py-2 font-medium">Ativo</th>
              <th className="px-3 py-2 font-medium">Tipo</th>
              <th className="px-3 py-2 font-medium">Processo</th>
              <th className="px-3 py-2 text-center font-medium">C · I · D</th>
              <th className="px-3 py-2 text-center font-medium">Criticidade</th>
              <th className="px-3 py-2 font-medium">Responsável</th>
              <th className="px-3 py-2 text-right font-medium">Riscos</th>
              <th className="w-20 px-5 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {q.data!.map((a) => (
              <tr key={a.id}>
                <td className="px-5 py-3 font-medium text-fg">{a.name}</td>
                <td className="px-3 py-3 text-fg-secondary">{ASSET_TYPES[a.assetType] ?? a.assetType}</td>
                <td className="px-3 py-3 text-fg-secondary">{a.processName ?? '—'}</td>
                <td className="px-3 py-3">
                  <div className="flex justify-center gap-0.5">
                    {[a.confidentiality, a.integrity, a.availability].map((v, i) => (
                      <span
                        key={i}
                        title={['Confidencialidade', 'Integridade', 'Disponibilidade'][i]}
                        className={cn(
                          'flex size-6 items-center justify-center rounded-sm text-[11px] font-semibold text-white',
                          CIA_BG[v],
                        )}
                      >
                        {v}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="px-3 py-3 text-center font-semibold tabular-nums">{a.criticality}</td>
                <td className="px-3 py-3 text-fg-secondary">{a.ownerName ?? '—'}</td>
                <td className="px-3 py-3 text-right tabular-nums">{a.risks}</td>
                <td className="px-5 py-3 text-right whitespace-nowrap">
                  {manage && (
                    <>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Editar ${a.name}`}
                        onClick={() => setEditing(a)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Remover ${a.name}`}
                        onClick={() => confirm(`Remover o ativo «${a.name}»?`) && del.mutate(a.id)}
                      >
                        <Trash2 />
                      </Button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && (
        <AssetDialog
          orgId={orgId}
          asset={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {importing && (
        <AssetImportDialog
          orgId={orgId}
          onTemplate={() => exp.mutate()}
          onClose={() => setImporting(false)}
        />
      )}
    </Card>
  );
}

interface ImportResult {
  applied: boolean;
  created: number;
  updated: number;
  unchanged: number;
  errors: { row: number; message: string }[];
}

/** Importação do inventário a partir de Excel: tudo ou nada, com os erros indicados por linha. */
function AssetImportDialog({
  orgId,
  onTemplate,
  onClose,
}: {
  orgId: string;
  onTemplate: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const m = useMutation({
    mutationFn: async () => {
      const form = new FormData();
      form.append('file', file!);
      try {
        return await uploadForm<ImportResult>(`/organizations/${orgId}/assets/import`, form);
      } catch (e) {
        if (e instanceof ApiError && e.status === 413)
          throw new ApiError(413, 'O ficheiro excede o tamanho máximo (5 MB)');
        throw e;
      }
    },
    onSuccess: (r) => {
      if (r.applied) void qc.invalidateQueries({ queryKey: ['assets', orgId] });
    },
  });
  const r = m.data;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Importar ativos de Excel"
        description="Os ativos com o mesmo nome são atualizados; os restantes são criados. Nenhum ativo é removido."
        className="w-[min(94vw,40rem)]"
      >
        <div className="space-y-4 text-sm">
          <ul className="list-disc space-y-1 pl-5 text-fg-secondary">
            <li>
              Use como modelo o ficheiro{' '}
              <button type="button" className="text-primary underline" onClick={onTemplate}>
                exportado
              </button>{' '}
              (colunas Nome, Tipo, Processo de negócio, C, I, D, Responsável). As colunas Criticidade e Riscos
              são calculadas e ignoradas.
            </li>
            <li>O processo tem de existir no BIA da entidade e o responsável é indicado pelo email.</li>
            <li>Se alguma linha tiver erros, nada é importado: corrija o ficheiro e volte a enviar.</li>
          </ul>
          <Field label="Ficheiro (.xlsx, até 5 MB)" htmlFor="asset-import-file">
            <Input
              id="asset-import-file"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                m.reset();
              }}
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          {r?.applied && (
            <div className="rounded-md border border-border bg-muted/40 p-3">
              Importação concluída: <strong>{r.created}</strong> criados, <strong>{r.updated}</strong> atualizados
              {r.unchanged ? (
                <>
                  , <strong>{r.unchanged}</strong> sem alterações
                </>
              ) : null}
              .
            </div>
          )}
          {r && !r.applied && (
            <div className="space-y-2">
              <p className="font-medium text-critical">
                Nada foi importado: {r.errors.length} {r.errors.length === 1 ? 'erro' : 'erros'} no ficheiro.
              </p>
              <div className="max-h-64 overflow-y-auto rounded-md border border-border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-surface text-left text-fg-secondary">
                    <tr>
                      <th className="w-16 px-3 py-1.5 font-medium">Linha</th>
                      <th className="px-3 py-1.5 font-medium">Erro</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {r.errors.map((e, i) => (
                      <tr key={i}>
                        <td className="px-3 py-1.5 tabular-nums">{e.row}</td>
                        <td className="px-3 py-1.5">{e.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              {r?.applied ? 'Fechar' : 'Cancelar'}
            </Button>
            {!r?.applied && (
              <Button disabled={!file} loading={m.isPending} onClick={() => m.mutate()}>
                <Upload /> Importar
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AssetDialog({ orgId, asset, onClose }: { orgId: string; asset: Asset | null; onClose: () => void }) {
  const qc = useQueryClient();
  const owners = useOwners(orgId, true);
  const processes = useQuery({
    queryKey: ['bia', orgId],
    queryFn: () => orgApi<BusinessProcess[]>(`/organizations/${orgId}/bia/processes`),
  });
  const [f, setF] = useState({
    name: asset?.name ?? '',
    assetType: asset?.assetType ?? 'SOFTWARE',
    businessProcessId: asset?.businessProcessId ?? '',
    confidentiality: asset?.confidentiality ?? 3,
    integrity: asset?.integrity ?? 3,
    availability: asset?.availability ?? 3,
    ownerUserId: asset?.ownerUserId ?? '',
  });
  const m = useMutation({
    mutationFn: () => {
      const body = {
        ...f,
        businessProcessId: f.businessProcessId || null,
        ownerUserId: f.ownerUserId || null,
      };
      return asset
        ? orgApi(`/organizations/${orgId}/assets/${asset.id}`, { method: 'PATCH', body })
        : orgApi(`/organizations/${orgId}/assets`, { method: 'POST', body });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['assets', orgId] });
      void qc.invalidateQueries({ queryKey: ['bia', orgId] });
      onClose();
    },
  });
  const cia = [
    ['confidentiality', 'Confidencialidade'],
    ['integrity', 'Integridade'],
    ['availability', 'Disponibilidade'],
  ] as const;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={asset ? 'Editar ativo' : 'Novo ativo'}
        description="Criticidade = máximo de C, I e D (1–5)."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Nome" htmlFor="as-name">
            <Input
              id="as-name"
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
              required
              minLength={2}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tipo" htmlFor="as-type">
              <Select
                id="as-type"
                value={f.assetType}
                onChange={(e) => setF({ ...f, assetType: e.target.value as Asset['assetType'] })}
              >
                {Object.entries(ASSET_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Processo suportado" htmlFor="as-proc">
              <Select
                id="as-proc"
                value={f.businessProcessId}
                onChange={(e) => setF({ ...f, businessProcessId: e.target.value })}
              >
                <option value="">—</option>
                {processes.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {cia.map(([k, label]) => (
              <Field key={k} label={label} htmlFor={`as-${k}`}>
                <Select
                  id={`as-${k}`}
                  value={f[k]}
                  onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })}
                >
                  {[1, 2, 3, 4, 5].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
          <Field label="Responsável" htmlFor="as-owner">
            <Select
              id="as-owner"
              value={f.ownerUserId}
              onChange={(e) => setF({ ...f, ownerUserId: e.target.value })}
            >
              <option value="">—</option>
              {owners.data?.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.fullName}
                </option>
              ))}
            </Select>
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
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
