import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { api, ApiError } from '../../lib/api';
import type { Organization } from '../../lib/types';
import { PageHeader } from '../placeholder/ComingSoon';

/** PLATFORM_SUPER_ADMIN: criação de Holdings e nomeação do primeiro administrador (não acede aos dados dos tenants). */
export function PlatformPage() {
  const holdings = useQuery({
    queryKey: ['holdings'],
    queryFn: () => api<Organization[]>('/platform/holdings', { tenant: false }),
  });
  return (
    <div className="space-y-6">
      <PageHeader
        title="Administração da Plataforma"
        subtitle="Crie Holdings e nomeie o respetivo administrador. A gestão interna de cada grupo é feita pelo próprio grupo."
        actions={<NewHoldingDialog />}
      />
      <Card>
        <CardHeader>
          <CardTitle>Holdings</CardTitle>
        </CardHeader>
        {holdings.isLoading && (
          <div className="flex justify-center py-10">
            <Spinner />
          </div>
        )}
        {holdings.data?.length === 0 && (
          <EmptyState icon={Building2} title="Ainda não há Holdings" action={<NewHoldingDialog />}>
            Comece por criar o primeiro grupo empresarial ou empresa individual.
          </EmptyState>
        )}
        <ul>
          {holdings.data?.map((h) => (
            <li key={h.id} className="flex items-center gap-3 border-b border-border px-5 py-3 last:border-0">
              <Building2 className="size-5 text-primary" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="font-medium text-fg">{h.name}</div>
                <div className="font-mono text-xs text-fg-muted">{h.id}</div>
              </div>
              <AddAdminDialog holding={h} />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function NewHoldingDialog() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [taxId, setTaxId] = useState('');
  const create = useMutation({
    mutationFn: () =>
      api<Organization>('/platform/holdings', {
        method: 'POST',
        body: { name, taxId: taxId || null },
        tenant: false,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['holdings'] });
      setOpen(false);
      setName('');
      setTaxId('');
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button onClick={() => setOpen(true)}>
        <Plus /> Nova Holding
      </Button>
      <DialogContent title="Nova Holding">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <Field label="Nome" htmlFor="h-name">
            <Input
              id="h-name"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </Field>
          <Field label="NIF" htmlFor="h-tax">
            <Input id="h-tax" value={taxId} onChange={(e) => setTaxId(e.target.value)} />
          </Field>
          <ErrorText>{create.error instanceof ApiError ? create.error.message : undefined}</ErrorText>
          <div className="flex justify-end">
            <Button type="submit" loading={create.isPending}>
              Criar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddAdminDialog({ holding }: { holding: Organization }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ email: '', fullName: '', initialPassword: '' });
  const [done, setDone] = useState<string>();
  const add = useMutation({
    mutationFn: () =>
      api(`/platform/holdings/${holding.id}/admins`, {
        method: 'POST',
        tenant: false,
        body: {
          email: form.email,
          ...(form.fullName ? { fullName: form.fullName } : {}),
          ...(form.initialPassword ? { initialPassword: form.initialPassword } : {}),
        },
      }),
    onSuccess: () => {
      setDone(form.email);
      setForm({ email: '', fullName: '', initialPassword: '' });
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) setDone(undefined);
      }}
    >
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <UserPlus /> Nomear administrador
      </Button>
      <DialogContent title="Nomear administrador do grupo" description={holding.name}>
        {done ? (
          <p className="text-sm text-fg">
            <strong>{done}</strong> é agora Administrador do Grupo. No primeiro login terá de configurar o
            MFA.
          </p>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              add.mutate();
            }}
          >
            <Field label="Email" htmlFor="a-email">
              <Input
                id="a-email"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                autoFocus
              />
            </Field>
            <Field label="Nome completo (utilizador novo)" htmlFor="a-name">
              <Input
                id="a-name"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </Field>
            <Field
              label="Palavra-passe inicial (utilizador novo)"
              htmlFor="a-pw"
              hint="Mínimo 12 caracteres."
            >
              <Input
                id="a-pw"
                type="password"
                autoComplete="new-password"
                value={form.initialPassword}
                onChange={(e) => setForm({ ...form, initialPassword: e.target.value })}
              />
            </Field>
            <ErrorText>{add.error instanceof ApiError ? add.error.message : undefined}</ErrorText>
            <div className="flex justify-end">
              <Button type="submit" loading={add.isPending}>
                Nomear
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
