import { generateSecret, generateURI, verify } from 'otplib';

export function newTotpSecret(): string {
  return generateSecret();
}

export function totpUri(issuer: string, label: string, secret: string): string {
  return generateURI({ issuer, label, secret });
}

/**
 * Verifica um código TOTP com tolerância de ±1 passo (30 s) e anti-replay: rejeita passos <= lastStep.
 * Devolve o passo aceite (a gravar em users.mfa_last_used_step) ou null.
 */
export async function verifyTotp(
  secret: string,
  code: string,
  lastStep: number | null,
): Promise<number | null> {
  if (!/^\d{6}$/.test(code)) return null;
  const res = await verify({
    secret,
    token: code,
    epochTolerance: 30,
    ...(lastStep != null ? { afterTimeStep: lastStep } : {}),
  });
  if (!res.valid) return null;
  return 'timeStep' in res && typeof res.timeStep === 'number' ? res.timeStep : null;
}
