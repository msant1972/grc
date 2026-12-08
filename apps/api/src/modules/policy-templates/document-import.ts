import { BadRequestException } from '@nestjs/common';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';

export const IMPORT_EXTENSIONS = ['md', 'docx', 'pdf'] as const;

/** Converte uma política carregada (MD, DOCX ou PDF) em Markdown. O PDF só preserva o texto. */
export async function toMarkdown(buf: Buffer, ext: string): Promise<string> {
  let text: string;
  if (ext === 'md') {
    text = buf.toString('utf8');
  } else if (ext === 'docx') {
    // convertToMarkdown existe em runtime mas falta nos tipos do pacote.
    const conv = (
      mammoth as unknown as { convertToMarkdown: (i: { buffer: Buffer }) => Promise<{ value: string }> }
    ).convertToMarkdown;
    const r = await conv({ buffer: buf }).catch(() => {
      throw new BadRequestException('Não foi possível ler o documento Word.');
    });
    text = r.value;
  } else if (ext === 'pdf') {
    const r = await extractText(new Uint8Array(buf), { mergePages: true }).catch(() => {
      throw new BadRequestException('Não foi possível ler o PDF (protegido, danificado ou só com imagens).');
    });
    text = Array.isArray(r.text) ? r.text.join('\n\n') : r.text;
  } else {
    throw new BadRequestException('Formato não suportado');
  }
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\\([.\-_()#!])/g, '$1') // escapes inúteis do conversor DOCX
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
