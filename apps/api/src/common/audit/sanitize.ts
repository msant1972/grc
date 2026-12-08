const SENSITIVE = new Set([
  'password',
  'initialpassword',
  'passwordhash',
  'password_hash',
  'mfasecretenc',
  'mfa_secret_enc',
  'tokenhash',
  'token_hash',
  'refreshtokenhash',
  'refresh_token_hash',
  'token',
  'refreshtoken',
  'accesstoken',
  'mfatoken',
  'secret',
  'code',
  'requesterdetailsenc',
  'requester_details_enc',
  'apikey',
  'apikeyenc',
  'api_key_enc',
]);

/** Remove campos sensíveis (recursivamente) antes de gravar no trilho de auditoria (secção 4.8). */
export function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Buffer.isBuffer(value)) return '[binary]';
  if (Array.isArray(value)) return value.map((v) => sanitize(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SENSITIVE.has(k.toLowerCase()) ? '[REDACTED]' : sanitize(v, depth + 1);
  }
  return out;
}
