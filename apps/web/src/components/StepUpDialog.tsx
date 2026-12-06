import { ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, setStepUpHandler } from '../lib/api';
import { useSession } from '../stores/session';
import { Button } from './ui/button';
import { Dialog, DialogContent } from './ui/dialog';
import { Field, Input } from './ui/input';
import { ErrorText } from './ui/misc';

/**
 * Diálogo global de nova verificação MFA (step-up): aberto pelo cliente api() quando uma ação sensível
 * (ex.: publicar a SoA) exige MFA recente. Resolve true com o novo token, ou false se for cancelado.
 */
export function StepUpDialog() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const pending = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    setStepUpHandler(() => {
      // Pedidos em simultâneo partilham o mesmo diálogo.
      pending.current ??= new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setCode('');
        setError(undefined);
        setOpen(true);
      }).finally(() => (pending.current = null));
      return pending.current;
    });
    return () => setStepUpHandler(null);
  }, []);

  const finish = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpen(false);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const r = await api<{ accessToken: string }>('/auth/step-up', {
        method: 'POST',
        body: { code },
        tenant: false,
        noAuthRetry: true,
      });
      useSession.getState().setSession(r.accessToken);
      finish(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código inválido');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && finish(false)}>
      <DialogContent
        title="Confirmar identidade"
        description="Esta ação exige uma verificação MFA recente. Introduza o código da sua aplicação de autenticação."
      >
        <form onSubmit={submit} className="space-y-4">
          <Field label="Código TOTP" htmlFor="stepup-code">
            <Input
              id="stepup-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              className="font-mono tracking-[0.3em]"
            />
          </Field>
          <ErrorText>{error}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => finish(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={busy} disabled={code.length !== 6}>
              <ShieldCheck /> Confirmar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
