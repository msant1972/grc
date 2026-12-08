import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Pencil, Plus, ShieldCheck, Trash2, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { orgIcon } from '../../components/OrgSwitcher';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner, Tooltip } from '../../components/ui/misc';
import { usePermission, usePermissions } from '../../hooks/useMe';
import { api, ApiError } from '../../lib/api';
import {
  NIS2_LABELS,
  ORG_TYPE_LABELS,
  ROLE_LABELS,
  type Member,
  type Organization,
  type OrgType,
  type Role,
} from '../../lib/types';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import { CHILD_TYPES, ROLE_RULES } from './roleRules';

// Pedidos com :orgId no URL não levam X-Organization-Id (o URL já define a organização).
const orgApi = <T,>(path: string, opts: Parameters<typeof api>[1] = {}) =>
  api<T>(path, { ...opts, tenant: false });

export function StructurePage() {
  const activeOrgId = useTenant((s) => s.activeOrgId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const orgManage = usePermission('org.manage');
  const usersManage = usePermission('users.manage');
  const riskEdit = usePermission('risks.edit');

  const tree = useQuery({
    queryKey: ['org-tree', activeOrgId],
    queryFn: () => orgApi<Organization[]>(`/organizations/${activeOrgId}/tree`),
    enabled: !!activeOrgId,
  });

  useEffect(() => setSelectedId(activeOrgId), [activeOrgId]);
  const selected = tree.data?.find((o) => o.id === selectedId) ?? tree.data?.[0];
  const rootDepth = tree.data?.[0]?.path.split('.').length ?? 1;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Estrutura Societária"
        subtitle="Entidades do grupo, utilizadores e papéis (RBAC hierárquico)."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(280px,380px)_1fr]">
        <Card className="self-start">
          <CardHeader>
            <CardTitle>Entidades</CardTitle>
            {orgManage.write && selected && <NewOrgDialog parent={selected} />}
          </CardHeader>
          <div className="py-1.5">
            {tree.isLoading && (
              <div className="flex justify-center py-8">
                <Spinner />
              </div>
            )}
            {tree.data?.map((o) => {
              const Icon = orgIcon(o.orgType);
              const indent = o.path.split('.').length - rootDepth;
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setSelectedId(o.id)}
                  className={cn(
                    'flex w-full items-center gap-2 py-2 pr-4 text-left text-sm hover:bg-muted',
                    selected?.id === o.id && 'bg-primary-soft',
                  )}
                  style={{ paddingLeft: 16 + indent * 18 }}
                >
                  <Icon
                    className={cn(
                      'size-4 shrink-0',
                      o.orgType === 'HOLDING' ? 'text-primary' : 'text-fg-muted',
                    )}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate text-fg">{o.name}</span>
                  {o.nis2Classification === 'ESSENTIAL' && <Badge tone="critical">Essencial</Badge>}
                  {o.nis2Classification === 'IMPORTANT' && <Badge tone="warning">Importante</Badge>}
                </button>
              );
            })}
          </div>
        </Card>

        {selected ? (
          <div className="space-y-6">
            <OrgDetails
              org={selected}
              canManage={orgManage.write}
              hasChildren={!!tree.data?.some((o) => o.parentId === selected.id)}
              onRemoved={() => setSelectedId(selected.parentId)}
            />
            <FrameworksCard org={selected} />
            <ProfileCard org={selected} canEdit={riskEdit.write} />
            {usersManage.write ? (
              <MembersCard org={selected} />
            ) : (
              <Card>
                <EmptyState icon={Users} title="Gestão de utilizadores">
                  O seu papel não permite gerir utilizadores nesta entidade.
                </EmptyState>
              </Card>
            )}
          </div>
        ) : (
          !tree.isLoading && (
            <Card>
              <EmptyState icon={Building2} title="Sem entidades">
                Não há entidades acessíveis neste contexto.
              </EmptyState>
            </Card>
          )
        )}
      </div>
    </div>
  );
}

interface CatalogFw {
  code: string;
  name: string;
  shortName: string;
  mandatory?: boolean;
}
interface ScopeFw {
  framework: { code: string };
  scopeOrigin: 'LOCAL' | 'RECOMMENDED_GROUP' | 'MANDATORY_GROUP';
}

/** Referenciais de cumprimento da entidade: interruptores (a ISO 27001 é obrigatória; só o grupo liga e desliga). */
function FrameworksCard({ org }: { org: Organization }) {
  const qc = useQueryClient();
  const { data: perms } = usePermissions();
  const canToggle = !!perms?.permissions['frameworks.scope'].scopes.includes('GROUP');
  const catalog = useQuery({
    queryKey: ['fw-catalog'],
    queryFn: () => api<CatalogFw[]>('/frameworks', { tenant: false }),
    staleTime: 10 * 60_000,
  });
  const scope = useQuery({
    queryKey: ['org-frameworks', org.id],
    queryFn: () => orgApi<ScopeFw[]>(`/organizations/${org.id}/frameworks`),
  });
  const toggle = useMutation({
    mutationFn: ({ code, active }: { code: string; active: boolean }) =>
      orgApi(`/organizations/${org.id}/frameworks/${code}/active`, { method: 'PUT', body: { active } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['org-frameworks', org.id] });
      void qc.invalidateQueries({ queryKey: ['fw-scope', org.id] });
      void qc.invalidateQueries({ queryKey: ['compliance', org.id] });
    },
  });
  const active = new Map(scope.data?.map((s) => [s.framework.code, s]) ?? []);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Referenciais de cumprimento</CardTitle>
      </CardHeader>
      <CardBody className="space-y-3">
        <p className="text-sm text-fg-secondary">
          A ISO/IEC 27001 é obrigatória em todas as entidades; os restantes referenciais são opcionais.
          {canToggle
            ? ' Ao desligar um referencial, os controlos e o histórico mantêm-se.'
            : ' Só o administrador do Grupo liga e desliga referenciais.'}
        </p>
        {(catalog.isLoading || scope.isLoading) && <Spinner />}
        <ErrorText>{toggle.error?.message ?? scope.error?.message}</ErrorText>
        <ul className="divide-y divide-border">
          {catalog.data?.map((f) => {
            const entry = active.get(f.code);
            const on = !!entry;
            const locked = !!f.mandatory || !canToggle;
            return (
              <li key={f.code} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-fg">{f.name}</div>
                  <div className="flex gap-1.5 pt-0.5">
                    {f.mandatory && <Badge tone="primary">Obrigatório</Badge>}
                    {entry?.scopeOrigin === 'MANDATORY_GROUP' && !f.mandatory && (
                      <Badge tone="accent">Imposto pelo grupo</Badge>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`${f.shortName}${f.mandatory ? ' (obrigatório)' : ''}`}
                  disabled={locked || toggle.isPending}
                  onClick={() => toggle.mutate({ code: f.code, active: !on })}
                  className={cn(
                    'relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                    on ? 'bg-primary' : 'bg-border',
                  )}
                >
                  <span
                    className={cn(
                      'absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform',
                      on && 'translate-x-5',
                    )}
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </CardBody>
    </Card>
  );
}

/** Descrição livre da entidade (tamanho, faturação, sistemas, cloud, backups) usada pela IA para adaptar as políticas. */
function ProfileCard({ org, canEdit }: { org: Organization; canEdit: boolean }) {
  const qc = useQueryClient();
  const [text, setText] = useState(org.profileDescription ?? '');
  useEffect(() => setText(org.profileDescription ?? ''), [org.id, org.profileDescription]);
  const save = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${org.id}/profile`, {
        method: 'PUT',
        body: { profileDescription: text.trim() || null },
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['org-tree'] }),
  });
  const dirty = text.trim() !== (org.profileDescription ?? '').trim();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Perfil da entidade</CardTitle>
      </CardHeader>
      <CardBody className="space-y-3">
        <p className="text-sm text-fg-secondary">
          Descreva a entidade: dimensão, faturação, número de colaboradores, número de sistemas, utilização de
          cloud, backups, etc. A IA usa este texto, juntamente com o template, para gerar políticas adaptadas
          à realidade da entidade.
        </p>
        <textarea
          aria-label="Perfil da entidade"
          rows={6}
          maxLength={4000}
          disabled={!canEdit}
          className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary disabled:opacity-70"
          placeholder="Ex.: PME com 120 colaboradores, faturação de 15 M€, 25 sistemas (ERP, CRM), infraestrutura maioritariamente em Azure, backups diários com cópia externa…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <ErrorText>{save.error?.message}</ErrorText>
        {canEdit && (
          <div className="flex items-center justify-end gap-3">
            <span className="text-xs text-fg-muted">{text.length}/4000</span>
            <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
              Guardar perfil
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function OrgDetails({
  org,
  canManage,
  hasChildren,
  onRemoved,
}: {
  org: Organization;
  canManage: boolean;
  hasChildren: boolean;
  onRemoved: () => void;
}) {
  const qc = useQueryClient();
  const activeOrgId = useTenant((s) => s.activeOrgId);
  const setActiveOrg = useTenant((s) => s.setActiveOrg);
  const remove = useMutation({
    mutationFn: () => orgApi<void>(`/organizations/${org.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      // Se a entidade removida era o contexto ativo, passa-se para a entidade-mãe.
      if (org.id === activeOrgId) setActiveOrg(org.parentId);
      onRemoved();
      void qc.invalidateQueries({ queryKey: ['org-tree'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
  const resetRemove = remove.reset;
  useEffect(() => resetRemove(), [org.id, resetRemove]);

  const removable = org.orgType !== 'HOLDING' && !hasChildren;
  const removeHint =
    org.orgType === 'HOLDING'
      ? 'Uma Holding não pode ser removida aqui'
      : hasChildren
        ? 'Remova primeiro as entidades filhas'
        : 'Remover entidade';

  return (
    <Card>
      <CardHeader>
        <div className="flex min-w-0 items-center gap-2">
          <CardTitle>{org.name}</CardTitle>
          <Badge tone="neutral">{ORG_TYPE_LABELS[org.orgType]}</Badge>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            <EditOrgDialog org={org} />
            <Tooltip content={removeHint}>
              <span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!removable}
                  loading={remove.isPending}
                  aria-label={`Remover ${org.name}`}
                  onClick={() => {
                    if (
                      confirm(
                        `Remover "${org.name}"? São apagados todos os dados desta entidade (riscos, avaliações, evidências, utilizadores atribuídos). Esta ação não pode ser desfeita.`,
                      )
                    )
                      remove.mutate();
                  }}
                >
                  <Trash2 /> Remover
                </Button>
              </span>
            </Tooltip>
          </div>
        )}
      </CardHeader>
      <CardBody>
        {remove.error && (
          <div className="mb-4">
            <ErrorText>
              {remove.error instanceof ApiError ? remove.error.message : 'Erro inesperado'}
            </ErrorText>
          </div>
        )}
        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          <Item label="NIF" value={org.taxId} mono />
          <Item label="Setor" value={org.sector} />
          <Item
            label="Classificação NIS2"
            value={org.nis2Classification ? NIS2_LABELS[org.nis2Classification] : 'Por avaliar'}
          />
          <Item
            label="Perfil regulatório"
            value={org.regulatoryProfile === 'PT' ? 'Portugal (DL 125/2025)' : 'União Europeia'}
          />
          <Item label="Apetite ao risco" value={`≤ ${org.riskAppetiteThreshold}`} mono />
          <Item label="Identificador" value={org.id} mono small />
        </dl>
      </CardBody>
    </Card>
  );
}

function EditOrgDialog({ org }: { org: Organization }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const initial = () => ({
    name: org.name,
    taxId: org.taxId ?? '',
    sector: org.sector ?? '',
    riskAppetiteThreshold: String(org.riskAppetiteThreshold),
    regulatoryProfile: org.regulatoryProfile,
    doraEntityType: org.doraEntityType ?? '',
    doraAuthority: org.doraAuthority ?? '',
    doraNoWeekendDerogation: !!org.doraNoWeekendDerogation,
  });
  const [form, setForm] = useState(initial);
  const save = useMutation({
    mutationFn: () =>
      orgApi<Organization>(`/organizations/${org.id}`, {
        method: 'PATCH',
        body: {
          name: form.name,
          taxId: form.taxId.trim() || null,
          sector: form.sector.trim() || null,
          riskAppetiteThreshold: Number(form.riskAppetiteThreshold),
          regulatoryProfile: form.regulatoryProfile,
          doraEntityType: form.doraEntityType || null,
          doraAuthority: form.doraEntityType === 'FINANCIAL_ENTITY' ? form.doraAuthority || null : null,
          doraNoWeekendDerogation: form.doraEntityType === 'FINANCIAL_ENTITY' && form.doraNoWeekendDerogation,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['org-tree'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
      setOpen(false);
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setForm(initial());
          save.reset();
        }
      }}
    >
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          setForm(initial());
          save.reset();
          setOpen(true);
        }}
      >
        <Pencil /> Editar
      </Button>
      <DialogContent
        title="Editar entidade"
        description={`${ORG_TYPE_LABELS[org.orgType]}. O tipo não pode ser alterado.`}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Nome" htmlFor="edit-name">
            <Input
              id="edit-name"
              required
              minLength={2}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              autoFocus
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="NIF" htmlFor="edit-tax">
              <Input
                id="edit-tax"
                value={form.taxId}
                onChange={(e) => setForm({ ...form, taxId: e.target.value })}
              />
            </Field>
            <Field label="Setor" htmlFor="edit-sector">
              <Input
                id="edit-sector"
                value={form.sector}
                onChange={(e) => setForm({ ...form, sector: e.target.value })}
              />
            </Field>
            <Field label="Perfil regulatório" htmlFor="edit-profile">
              <Select
                id="edit-profile"
                value={form.regulatoryProfile}
                onChange={(e) => setForm({ ...form, regulatoryProfile: e.target.value as 'EU' | 'PT' })}
              >
                <option value="PT">Portugal (DL 125/2025)</option>
                <option value="EU">União Europeia</option>
              </Select>
            </Field>
            <Field
              label="DORA"
              htmlFor="edit-dora"
              hint="Declaração manual: ativa o referencial DORA e as funcionalidades de entidade financeira (incidentes severos, registo de terceiros TIC)."
            >
              <Select
                id="edit-dora"
                value={form.doraEntityType}
                onChange={(e) =>
                  setForm({ ...form, doraEntityType: e.target.value as typeof form.doraEntityType })
                }
              >
                <option value="">Fora do âmbito</option>
                <option value="FINANCIAL_ENTITY">Entidade financeira</option>
                <option value="ICT_THIRD_PARTY_PROVIDER">
                  Prestador de serviços de TIC do setor financeiro
                </option>
              </Select>
            </Field>
            {form.doraEntityType === 'FINANCIAL_ENTITY' && (
              <Field
                label="Autoridade de supervisão (DORA)"
                htmlFor="edit-dora-auth"
                hint="Destinatária das notificações de incidentes severos. CMVM: empresas de investimento, sociedades gestoras de fundos, infraestruturas de mercado, prestadores de serviços de criptoativos (CASP) e demais entidades sob a sua supervisão."
              >
                <Select
                  id="edit-dora-auth"
                  value={form.doraAuthority}
                  onChange={(e) =>
                    setForm({ ...form, doraAuthority: e.target.value as typeof form.doraAuthority })
                  }
                >
                  <option value="">Por indicar</option>
                  <option value="BDP">Banco de Portugal</option>
                  <option value="ASF">ASF</option>
                  <option value="CMVM">CMVM</option>
                </Select>
              </Field>
            )}
            {form.doraEntityType === 'FINANCIAL_ENTITY' && (
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={form.doraNoWeekendDerogation}
                  onChange={(e) => setForm({ ...form, doraNoWeekendDerogation: e.target.checked })}
                />
                <span>
                  Instituição de crédito significativa (MUS), contraparte central ou operador de plataforma de
                  negociação
                  <span className="block text-xs text-fg-secondary">
                    Não beneficia da derrogação de fins de semana e feriados (Reg. Delegado (UE) 2025/301,
                    art. 5.º, n.º 5): os prazos da notificação inicial e do relatório intercalar não são
                    adiados.
                  </span>
                </span>
              </label>
            )}
            <Field label="Apetite ao risco" htmlFor="edit-appetite" hint="Pontuação máxima aceite (1–25).">
              <Input
                id="edit-appetite"
                type="number"
                min={1}
                max={25}
                required
                value={form.riskAppetiteThreshold}
                onChange={(e) => setForm({ ...form, riskAppetiteThreshold: e.target.value })}
              />
            </Field>
          </div>
          <p className="text-xs text-fg-muted">
            A classificação NIS2 resulta do enquadramento no módulo vCISO e não se edita aqui.
          </p>
          <ErrorText>
            {save.error instanceof ApiError ? save.error.message : save.error ? 'Erro inesperado' : undefined}
          </ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={save.isPending}>
              Guardar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Item({
  label,
  value,
  mono,
  small,
}: {
  label: string;
  value: string | null;
  mono?: boolean;
  small?: boolean;
}) {
  return (
    <div>
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className={cn('mt-0.5 text-fg', mono && 'font-mono', small && 'text-xs break-all')}>
        {value || '—'}
      </dd>
    </div>
  );
}

function MembersCard({ org }: { org: Organization }) {
  const qc = useQueryClient();
  const members = useQuery({
    queryKey: ['members', org.id],
    queryFn: () => orgApi<Member[]>(`/organizations/${org.id}/members`),
  });
  const remove = useMutation({
    mutationFn: (id: string) => orgApi<void>(`/organizations/${org.id}/members/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members', org.id] }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Utilizadores e papéis</CardTitle>
        <AddMemberDialog org={org} />
      </CardHeader>
      {members.error && (
        <div className="p-4">
          <ErrorText>{(members.error as Error).message}</ErrorText>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-fg-muted">
              <th className="px-5 py-2.5 font-medium">Utilizador</th>
              <th className="px-3 py-2.5 font-medium">Papel</th>
              <th className="px-3 py-2.5 font-medium">Alcance</th>
              <th className="px-3 py-2.5 font-medium">MFA</th>
              <th className="w-12 px-3 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {members.data?.map((m) => (
              <tr key={m.id} className="border-b border-border last:border-0">
                <td className="px-5 py-2.5">
                  <div className="font-medium text-fg">{m.fullName}</div>
                  <div className="text-xs text-fg-muted">{m.email}</div>
                </td>
                <td className="px-3 py-2.5 text-fg">{ROLE_LABELS[m.role]}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={m.inheritToChildren ? 'primary' : 'neutral'}>
                    {m.inheritToChildren ? 'Sub-árvore' : 'Local'}
                  </Badge>
                </td>
                <td className="px-3 py-2.5">
                  {m.mfaEnabled ? (
                    <Badge tone="success">
                      <ShieldCheck className="size-3" /> Ativo
                    </Badge>
                  ) : (
                    <Badge tone="warning">Pendente</Badge>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <Tooltip content="Remover papel">
                    <button
                      type="button"
                      className="rounded p-1.5 text-fg-muted hover:bg-critical-soft hover:text-critical"
                      onClick={() => {
                        if (confirm(`Remover o papel "${ROLE_LABELS[m.role]}" de ${m.fullName}?`))
                          remove.mutate(m.id);
                      }}
                      aria-label={`Remover papel de ${m.fullName}`}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </Tooltip>
                </td>
              </tr>
            ))}
            {members.data?.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-fg-muted">
                  Ainda não há utilizadores atribuídos a esta entidade.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {remove.error && (
        <div className="p-4">
          <ErrorText>{(remove.error as Error).message}</ErrorText>
        </div>
      )}
    </Card>
  );
}

function NewOrgDialog({ parent }: { parent: Organization }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const types = CHILD_TYPES[parent.orgType];
  const [form, setForm] = useState({ name: '', orgType: types[0] as OrgType, taxId: '', sector: '' });
  const create = useMutation({
    mutationFn: () =>
      orgApi<Organization>(`/organizations/${parent.id}/children`, {
        method: 'POST',
        body: {
          name: form.name,
          orgType: form.orgType,
          taxId: form.taxId || null,
          sector: form.sector || null,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['org-tree'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
      setOpen(false);
      setForm({ name: '', orgType: types[0] as OrgType, taxId: '', sector: '' });
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Plus /> Nova entidade
      </Button>
      <DialogContent title="Nova entidade" description={`Será criada como filha de ${parent.name}.`}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <Field label="Nome" htmlFor="org-name">
            <Input
              id="org-name"
              required
              minLength={2}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              autoFocus
            />
          </Field>
          <Field label="Tipo" htmlFor="org-type">
            <Select
              id="org-type"
              value={form.orgType}
              onChange={(e) => setForm({ ...form, orgType: e.target.value as OrgType })}
            >
              {types.map((t) => (
                <option key={t} value={t}>
                  {ORG_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="NIF" htmlFor="org-tax">
              <Input
                id="org-tax"
                value={form.taxId}
                onChange={(e) => setForm({ ...form, taxId: e.target.value })}
              />
            </Field>
            <Field label="Setor" htmlFor="org-sector" hint="Por omissão, o da entidade-mãe.">
              <Input
                id="org-sector"
                value={form.sector}
                onChange={(e) => setForm({ ...form, sector: e.target.value })}
              />
            </Field>
          </div>
          <ErrorText>
            {create.error instanceof ApiError
              ? create.error.message
              : create.error
                ? 'Erro inesperado'
                : undefined}
          </ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={create.isPending}>
              Criar entidade
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddMemberDialog({ org }: { org: Organization }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const roles = useMemo(
    () => (Object.keys(ROLE_RULES) as Role[]).filter((r) => ROLE_RULES[r].orgTypes.includes(org.orgType)),
    [org.orgType],
  );
  const empty = {
    email: '',
    fullName: '',
    initialPassword: '',
    role: roles[0] as Role,
    inheritToChildren: false,
  };
  const [form, setForm] = useState(empty);
  const rule = ROLE_RULES[form.role];

  const add = useMutation({
    mutationFn: () =>
      orgApi<Member>(`/organizations/${org.id}/members`, {
        method: 'POST',
        body: {
          email: form.email,
          role: form.role,
          inheritToChildren: rule.inherit === 'OPTIONAL' ? form.inheritToChildren : undefined,
          ...(form.fullName ? { fullName: form.fullName } : {}),
          ...(form.initialPassword ? { initialPassword: form.initialPassword } : {}),
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['members', org.id] });
      setOpen(false);
      setForm(empty);
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus /> Atribuir papel
      </Button>
      <DialogContent
        title="Atribuir papel"
        description={`Em ${org.name}. Se o utilizador ainda não existir, é criado e configura o MFA no primeiro login.`}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Field label="Email" htmlFor="m-email">
            <Input
              id="m-email"
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              autoFocus
            />
          </Field>
          <Field label="Papel" htmlFor="m-role">
            <Select
              id="m-role"
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
          </Field>
          {rule.inherit === 'OPTIONAL' ? (
            <label className="flex items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                checked={form.inheritToChildren}
                onChange={(e) => setForm({ ...form, inheritToChildren: e.target.checked })}
                className="size-4 accent-[var(--brand-primary)]"
              />
              Aplicar também às entidades descendentes
            </label>
          ) : (
            <p className="text-xs text-fg-muted">
              Alcance:{' '}
              {rule.inherit === 'ALWAYS'
                ? 'toda a sub-árvore (definido pelo papel)'
                : 'apenas esta entidade (definido pelo papel)'}
            </p>
          )}
          <fieldset className="space-y-3 rounded-md border border-border p-3">
            <legend className="px-1 text-xs text-fg-muted">Apenas para utilizadores novos</legend>
            <Field label="Nome completo" htmlFor="m-name">
              <Input
                id="m-name"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </Field>
            <Field
              label="Palavra-passe inicial"
              htmlFor="m-pw"
              hint="Mínimo 12 caracteres. Comunique-a ao utilizador por um canal seguro."
            >
              <Input
                id="m-pw"
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={form.initialPassword}
                onChange={(e) => setForm({ ...form, initialPassword: e.target.value })}
              />
            </Field>
          </fieldset>
          <ErrorText>
            {add.error instanceof ApiError ? add.error.message : add.error ? 'Erro inesperado' : undefined}
          </ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={add.isPending}>
              Atribuir
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
