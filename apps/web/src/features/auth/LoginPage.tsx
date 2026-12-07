import { KeyRound, ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/button';
import { Field, Input } from '../../components/ui/input';
import { ErrorText } from '../../components/ui/misc';
import { api, ApiError } from '../../lib/api';
import type { SessionUser } from '../../lib/types';
import { useSession } from '../../stores/session';

type Step =
  | { kind: 'credentials' }
  | { kind: 'enroll'; mfaToken: string; secret: string; otpauthUrl: string }
  | { kind: 'code'; mfaToken: string };

type LoginResponse =
  | { status: 'MFA_REQUIRED' | 'MFA_ENROLLMENT_REQUIRED'; mfaToken: string }
  | { status: 'AUTHENTICATED'; accessToken: string; user: SessionUser };

export function LoginPage() {
  const [step, setStep] = useState<Step>({ kind: 'credentials' });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setError(undefined);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Não foi possível contactar o servidor.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-3 flex size-12 items-center justify-center rounded-xl bg-sidebar text-white">
            <ShieldCheck className="size-6" aria-hidden />
          </div>
          <h1 className="text-xl font-semibold text-fg">Plataforma GRC &amp; vCISO</h1>
          <p className="mt-1 text-sm text-fg-secondary">ISO/IEC 27001 · NIS2 · SOC 2 · RGPD</p>
        </div>

        <div className="rounded-lg border border-border bg-surface p-6 shadow-sm">
          {step.kind === 'credentials' && (
            <CredentialsForm
              busy={busy}
              onSubmit={(email, password) =>
                run(async () => {
                  const r = await api<LoginResponse>('/auth/login', {
                    method: 'POST',
                    body: { email, password },
                    anonymous: true,
                    tenant: false,
                  });
                  if (r.status === 'AUTHENTICATED') {
                    // Dispositivo de confiança (7 dias): sem pedido de código.
                    useSession.getState().setSession(r.accessToken, r.user);
                  } else if (r.status === 'MFA_REQUIRED') {
                    setStep({ kind: 'code', mfaToken: r.mfaToken });
                  } else {
                    const e = await api<{ secret: string; otpauthUrl: string }>('/auth/mfa/enroll', {
                      method: 'POST',
                      body: { mfaToken: r.mfaToken },
                      anonymous: true,
                      tenant: false,
                    });
                    setStep({ kind: 'enroll', mfaToken: r.mfaToken, ...e });
                  }
                })
              }
            />
          )}
          {step.kind === 'enroll' && <EnrollPanel secret={step.secret} otpauthUrl={step.otpauthUrl} />}
          {(step.kind === 'enroll' || step.kind === 'code') && (
            <CodeForm
              busy={busy}
              enrolling={step.kind === 'enroll'}
              onBack={() => setStep({ kind: 'credentials' })}
              onSubmit={(code, rememberDevice) =>
                run(async () => {
                  const r = await api<{ accessToken: string; user: SessionUser }>('/auth/mfa/verify', {
                    method: 'POST',
                    body: { mfaToken: step.mfaToken, code, rememberDevice },
                    anonymous: true,
                    tenant: false,
                  });
                  useSession.getState().setSession(r.accessToken, r.user);
                })
              }
            />
          )}
          <div className="mt-4">
            <ErrorText>{error}</ErrorText>
          </div>
        </div>
        <p className="mt-6 text-center text-xs text-fg-muted">
          A autenticação de dois fatores (MFA) é obrigatória para todos os utilizadores.
        </p>
      </div>
    </div>
  );
}

function CredentialsForm({
  busy,
  onSubmit,
}: {
  busy: boolean;
  onSubmit: (email: string, password: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  return (
    <form
      className="space-y-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit(email, password);
      }}
    >
      <Field label="Email" htmlFor="email">
        <Input
          id="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoFocus
        />
      </Field>
      <Field label="Palavra-passe" htmlFor="password">
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      <Button type="submit" className="w-full" loading={busy}>
        Entrar
      </Button>
    </form>
  );
}

function EnrollPanel({ secret, otpauthUrl }: { secret: string; otpauthUrl: string }) {
  const [qr, setQr] = useState<string>();
  useEffect(() => {
    void QRCode.toDataURL(otpauthUrl, { margin: 1, width: 192 }).then(setQr);
  }, [otpauthUrl]);
  return (
    <div className="mb-5 space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-fg">Configurar autenticação de dois fatores</h2>
        <p className="mt-1 text-sm text-fg-secondary">
          Leia o código QR com uma aplicação autenticadora (Microsoft Authenticator, Google Authenticator,
          1Password…).
        </p>
      </div>
      <div className="flex justify-center rounded-md bg-white p-3">
        {qr ? (
          <img src={qr} alt="Código QR para configurar o MFA" className="size-48" />
        ) : (
          <div className="size-48" />
        )}
      </div>
      <p className="text-xs text-fg-muted">
        Ou introduza a chave manualmente:{' '}
        <code className="font-mono text-[11px] break-all text-fg-secondary select-all">{secret}</code>
      </p>
    </div>
  );
}

function CodeForm({
  busy,
  enrolling,
  onSubmit,
  onBack,
}: {
  busy: boolean;
  enrolling: boolean;
  onSubmit: (code: string, rememberDevice: boolean) => void;
  onBack: () => void;
}) {
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(false);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(code, remember);
      }}
    >
      {!enrolling && (
        <div className="flex items-center gap-3">
          <KeyRound className="size-5 text-primary" aria-hidden />
          <p className="text-sm text-fg-secondary">
            Introduza o código de 6 dígitos da sua aplicação autenticadora.
          </p>
        </div>
      )}
      <Field label="Código de verificação" htmlFor="code">
        <Input
          id="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          autoFocus
          className="text-center font-mono text-lg tracking-[0.4em]"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm text-fg-secondary">
        <input
          type="checkbox"
          checked={remember}
          onChange={(e) => setRemember(e.target.checked)}
          className="size-4 accent-[var(--color-primary)]"
        />
        Recordar este dispositivo durante 7 dias
      </label>
      <Button type="submit" className="w-full" loading={busy} disabled={code.length !== 6}>
        {enrolling ? 'Ativar e entrar' : 'Verificar'}
      </Button>
      <button
        type="button"
        onClick={onBack}
        className="w-full text-center text-xs text-fg-muted hover:text-fg"
      >
        Voltar ao início
      </button>
    </form>
  );
}
