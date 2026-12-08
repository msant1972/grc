import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2 } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { ErrorText } from '../../components/ui/misc';
import { orgApi } from '../../lib/org-api';
import { ControlPicker } from './ControlPicker';

interface LinkedControl {
  id: string;
  controlCode: string;
  title: string;
  frameworkCode: string;
  frameworkName: string;
}

/** Controlos (requisitos dos referenciais) abrangidos pela política, agrupados por referencial. */
export function PolicyControlsCard({
  orgId,
  policyId,
  canEdit,
}: {
  orgId: string;
  policyId: string;
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const q = useQuery({
    queryKey: ['policy-controls', orgId, policyId],
    queryFn: () => orgApi<LinkedControl[]>(`/organizations/${orgId}/policies/${policyId}/controls`),
  });
  const groups = new Map<string, LinkedControl[]>();
  for (const c of q.data ?? []) groups.set(c.frameworkName, [...(groups.get(c.frameworkName) ?? []), c]);
  return (
    <section className="space-y-2 rounded-md border border-border p-3">
      <div className="flex items-center gap-2">
        <Link2 className="size-4 text-primary" aria-hidden />
        <span className="text-sm font-medium text-fg">Controlos abrangidos ({q.data?.length ?? 0})</span>
        <span className="flex-1" />
        {canEdit && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            Editar
          </Button>
        )}
      </div>
      <ErrorText>{q.error?.message}</ErrorText>
      {q.data?.length === 0 && (
        <p className="text-xs text-fg-muted">Esta política ainda não está ligada a controlos.</p>
      )}
      {[...groups.entries()].map(([fw, items]) => (
        <div key={fw} className="flex flex-wrap items-center gap-1">
          <Badge tone="accent">{fw}</Badge>
          {items.map((c) => (
            <span key={c.id} title={c.title} className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
              {c.controlCode}
            </span>
          ))}
        </div>
      ))}
      {editing && (
        <EditDialog
          orgId={orgId}
          policyId={policyId}
          current={(q.data ?? []).map((c) => c.id)}
          onClose={() => setEditing(false)}
        />
      )}
    </section>
  );
}

function EditDialog({
  orgId,
  policyId,
  current,
  onClose,
}: {
  orgId: string;
  policyId: string;
  current: string[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [ids, setIds] = useState(current);
  const save = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/policies/${policyId}/controls`, {
        method: 'PUT',
        body: { controlIds: ids },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['policy-controls', orgId, policyId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Controlos abrangidos"
        description="Selecione os requisitos dos referenciais cobertos por esta política."
        className="w-[min(94vw,46rem)]"
      >
        <div className="space-y-4">
          <ControlPicker selected={ids} onChange={setIds} />
          <ErrorText>{save.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={save.isPending} onClick={() => save.mutate()}>
              Guardar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
