/**
 * Modelo neutro de documento de relatório e renderização em PDF (pdfkit, fontes padrão), CSV e JSON.
 */
import PDFDocument from 'pdfkit';
import { toCsv } from '../../common/util/csv';

export type Cell = string | number | null;

export type Block =
  | { type: 'kv'; items: [string, Cell][] }
  | { type: 'text'; text: string; tone?: 'muted' | 'warning' }
  | { type: 'table'; columns: string[]; rows: Cell[][]; widths?: number[]; primary?: boolean }
  /** Barras horizontais de pontuação (0–max) com a cor do nível de desempenho. */
  | { type: 'bars'; items: { label: string; value: number | null; max?: number; target?: number | null }[] };

export interface ReportSection {
  heading: string;
  blocks: Block[];
}

export interface ReportDoc {
  title: string;
  subtitle?: string;
  organization: string;
  generatedAt: string;
  dataAsOf: string;
  sections: ReportSection[];
}

const LEVEL_COLORS = ['#B91C1C', '#EA580C', '#F59E0B', '#84CC16', '#059669'];
const levelColor = (pct: number) => LEVEL_COLORS[Math.min(4, Math.max(0, Math.floor(pct / 20)))]!;

export const fmt = {
  pct: (v: number | null | undefined) =>
    v === null || v === undefined ? '—' : `${v.toFixed(1).replace('.', ',')}%`,
  num: (v: number | null | undefined, d = 0) =>
    v === null || v === undefined
      ? '—'
      : v.toLocaleString('pt-PT', { minimumFractionDigits: d, maximumFractionDigits: d }),
  eur: (v: number | null | undefined) =>
    v === null || v === undefined ? '—' : `${Math.round(v).toLocaleString('pt-PT')} €`,
  date: (v: string | Date | null | undefined) => {
    if (!v) return '—';
    const d = typeof v === 'string' ? new Date(v) : v;
    return Number.isNaN(d.getTime()) ? String(v) : d.toISOString().slice(0, 10);
  },
};

/** Tabela principal (para CSV): a marcada como primary, senão a primeira. */
export function primaryTable(doc: ReportDoc) {
  const tables = doc.sections.flatMap((s) =>
    s.blocks.filter((b): b is Extract<Block, { type: 'table' }> => b.type === 'table'),
  );
  return tables.find((t) => t.primary) ?? tables[0] ?? null;
}

export function renderCsv(doc: ReportDoc): Buffer {
  const t = primaryTable(doc);
  const csv = t
    ? toCsv(
        t.columns,
        t.rows.map((r) => r.map((c) => (c === null ? '' : String(c)))),
      )
    : toCsv(['Sem dados'], []);
  return Buffer.from(csv, 'utf8');
}

export function renderJson(doc: ReportDoc): Buffer {
  return Buffer.from(JSON.stringify(doc, null, 2), 'utf8');
}

export function renderPdf(doc: ReportDoc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: 'A4',
      margins: { top: 56, bottom: 56, left: 48, right: 48 },
      bufferPages: true,
      info: { Title: doc.title, Author: 'Plataforma vCISO GRC', Subject: doc.organization },
    });
    const chunks: Buffer[] = [];
    pdf.on('data', (c: Buffer) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);

    const left = pdf.page.margins.left;
    const width = pdf.page.width - left - pdf.page.margins.right;
    const bottom = () => pdf.page.height - pdf.page.margins.bottom;
    const ensure = (h: number) => {
      if (pdf.y + h > bottom()) pdf.addPage();
    };

    // Cabeçalho
    pdf.rect(0, 0, pdf.page.width, 6).fill('#1D4ED8');
    pdf.fillColor('#0F172A').font('Helvetica-Bold').fontSize(18).text(doc.title, left, 56, { width });
    if (doc.subtitle) pdf.font('Helvetica').fontSize(11).fillColor('#475569').text(doc.subtitle, { width });
    pdf
      .moveDown(0.3)
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#64748B')
      .text(`${doc.organization} · Dados à data de ${doc.dataAsOf.replace('T', ' ').slice(0, 16)} UTC`, {
        width,
      });
    pdf.moveDown(0.8);

    for (const s of doc.sections) {
      ensure(40);
      pdf.moveDown(0.4);
      pdf.font('Helvetica-Bold').fontSize(12.5).fillColor('#1D4ED8').text(s.heading, left, pdf.y, { width });
      pdf
        .moveTo(left, pdf.y + 2)
        .lineTo(left + width, pdf.y + 2)
        .lineWidth(0.5)
        .strokeColor('#CBD5E1')
        .stroke();
      pdf.moveDown(0.5);

      for (const b of s.blocks) {
        if (b.type === 'text') {
          ensure(20);
          pdf
            .font('Helvetica')
            .fontSize(9.5)
            .fillColor(b.tone === 'warning' ? '#B45309' : b.tone === 'muted' ? '#64748B' : '#0F172A')
            .text(b.text, left, pdf.y, { width });
          pdf.moveDown(0.5);
        } else if (b.type === 'kv') {
          for (const [k, v] of b.items) {
            ensure(16);
            const y = pdf.y;
            pdf
              .font('Helvetica')
              .fontSize(9.5)
              .fillColor('#475569')
              .text(k, left, y, { width: width * 0.55 });
            const h1 = pdf.y - y;
            pdf
              .font('Helvetica-Bold')
              .fillColor('#0F172A')
              .text(v === null ? '—' : String(v), left + width * 0.57, y, { width: width * 0.43 });
            pdf.y = y + Math.max(h1, pdf.y - y) + 2;
          }
          pdf.moveDown(0.5);
        } else if (b.type === 'bars') {
          for (const it of b.items) {
            ensure(18);
            const y = pdf.y;
            const max = it.max ?? 100;
            const labelW = width * 0.38;
            const barX = left + labelW + 6;
            const barW = width - labelW - 70;
            pdf
              .font('Helvetica')
              .fontSize(9)
              .fillColor('#0F172A')
              .text(it.label, left, y + 1, { width: labelW, ellipsis: true, height: 12 });
            pdf.rect(barX, y + 2, barW, 9).fill('#E2E8F0');
            if (it.value !== null) {
              const pct = Math.max(0, Math.min(1, it.value / max));
              pdf.rect(barX, y + 2, barW * pct, 9).fill(levelColor(pct * 100));
            }
            if (it.target !== null && it.target !== undefined) {
              const tx = barX + barW * Math.min(1, it.target / max);
              pdf
                .moveTo(tx, y)
                .lineTo(tx, y + 13)
                .lineWidth(1)
                .dash(2, { space: 1.5 })
                .strokeColor('#0F172A')
                .stroke()
                .undash();
            }
            pdf
              .font('Helvetica-Bold')
              .fontSize(9)
              .fillColor('#0F172A')
              .text(
                it.value === null ? '—' : max === 100 ? fmt.pct(it.value) : fmt.num(it.value),
                barX + barW + 6,
                y + 1,
                { width: 58, align: 'right' },
              );
            pdf.y = y + 16;
          }
          pdf.moveDown(0.5);
        } else if (b.type === 'table') {
          const n = b.columns.length;
          const ws = b.widths && b.widths.length === n ? b.widths : Array(n).fill(1);
          const tot = ws.reduce((a, x) => a + x, 0);
          const colW = ws.map((w) => (w / tot) * width);
          const drawRow = (cells: Cell[], header: boolean, shade: boolean) => {
            pdf.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
            const texts = cells.map((c) => (c === null || c === undefined ? '—' : String(c)));
            const h = Math.max(...texts.map((t, i) => pdf.heightOfString(t, { width: colW[i]! - 6 }))) + 6;
            if (pdf.y + h > bottom()) {
              pdf.addPage();
              if (!header) drawRow(b.columns, true, false);
            }
            const y = pdf.y;
            if (header) pdf.rect(left, y, width, h).fill('#F1F5F9');
            else if (shade) pdf.rect(left, y, width, h).fill('#F8FAFC');
            let x = left;
            texts.forEach((t, i) => {
              pdf.fillColor(header ? '#334155' : '#0F172A').text(t, x + 3, y + 3, { width: colW[i]! - 6 });
              x += colW[i]!;
            });
            pdf.y = y + h;
          };
          ensure(30);
          drawRow(b.columns, true, false);
          if (!b.rows.length) {
            pdf
              .font('Helvetica-Oblique')
              .fontSize(8.5)
              .fillColor('#64748B')
              .text('Sem registos.', left + 3, pdf.y + 3);
            pdf.moveDown(0.3);
          }
          b.rows.forEach((r, i) => drawRow(r, false, i % 2 === 1));
          pdf.moveDown(0.8);
        }
      }
    }

    // Rodapé com paginação
    const range = pdf.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      pdf.switchToPage(i);
      const y = pdf.page.height - 36;
      pdf
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor('#94A3B8')
        .text(`${doc.title} · gerado em ${doc.generatedAt.slice(0, 16).replace('T', ' ')} UTC`, left, y, {
          width: width - 60,
          lineBreak: false,
        })
        .text(`${i + 1} / ${range.count}`, left + width - 60, y, {
          width: 60,
          align: 'right',
          lineBreak: false,
        });
    }
    pdf.end();
  });
}
