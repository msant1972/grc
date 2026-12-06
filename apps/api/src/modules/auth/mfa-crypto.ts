import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

const VERSION = 1;

/**
 * Cifra AES-256-GCM dos segredos TOTP. A chave (32 bytes, base64) vem de um ficheiro 0600 fora da base de dados
 * e dos backups da BD (secção 10). Formato: [versão 1B][IV 12B][tag 16B][texto cifrado].
 */
export class MfaCrypto {
  private readonly key: Buffer;

  constructor(keyFile: string) {
    const st = statSync(keyFile);
    if ((st.mode & 0o077) !== 0) {
      throw new Error(`O ficheiro de chave MFA ${keyFile} tem permissões demasiado abertas (exigido 0600).`);
    }
    this.key = Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'base64');
    if (this.key.length !== 32) throw new Error('A chave MFA tem de ter 32 bytes (base64).');
  }

  encrypt(plain: string, aad: string): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(aad));
    const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), ct]);
  }

  /** aad = id do utilizador: um segredo copiado para outra conta não decifra. */
  decrypt(blob: Buffer, aad: string): string {
    if (blob[0] !== VERSION) throw new Error('Versão de cifra MFA desconhecida');
    const iv = blob.subarray(1, 13);
    const tag = blob.subarray(13, 29);
    const ct = blob.subarray(29);
    const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  }
}
