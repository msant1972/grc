import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '../lib/utils';

/** Estilos dos elementos Markdown (sem HTML em bruto: o react-markdown ignora-o). */
const components: Components = {
  h1: (p) => (
    <h1 className="mt-6 mb-3 border-b border-border pb-2 text-2xl font-semibold text-fg first:mt-0" {...p} />
  ),
  h2: (p) => <h2 className="mt-6 mb-2 text-xl font-semibold text-fg first:mt-0" {...p} />,
  h3: (p) => <h3 className="mt-5 mb-2 text-lg font-semibold text-fg first:mt-0" {...p} />,
  h4: (p) => <h4 className="mt-4 mb-1.5 text-base font-semibold text-fg first:mt-0" {...p} />,
  h5: (p) => <h5 className="mt-3 mb-1 text-sm font-semibold text-fg first:mt-0" {...p} />,
  h6: (p) => <h6 className="mt-3 mb-1 text-sm font-semibold text-fg-secondary first:mt-0" {...p} />,
  p: (p) => <p className="my-3 leading-relaxed" {...p} />,
  ul: (p) => <ul className="my-3 list-disc space-y-1 pl-6" {...p} />,
  ol: (p) => <ol className="my-3 list-decimal space-y-1 pl-6" {...p} />,
  li: (p) => <li className="leading-relaxed [&>ol]:my-1 [&>p]:my-1 [&>ul]:my-1" {...p} />,
  strong: (p) => <strong className="font-semibold text-fg" {...p} />,
  em: (p) => <em className="italic" {...p} />,
  a: ({ href, ...p }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary underline underline-offset-2 hover:opacity-80"
      {...p}
    />
  ),
  blockquote: (p) => (
    <blockquote
      className="my-3 border-l-4 border-primary/40 bg-muted/50 py-1 pr-3 pl-4 text-fg-secondary"
      {...p}
    />
  ),
  hr: () => <hr className="my-6 border-border" />,
  code: ({ className, children, ...p }) =>
    className ? (
      <code className={cn('font-mono text-xs', className)} {...p}>
        {children}
      </code>
    ) : (
      <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]" {...p}>
        {children}
      </code>
    ),
  pre: (p) => <pre className="my-3 overflow-x-auto rounded-md bg-muted p-3" {...p} />,
  table: (p) => (
    <div className="my-4 overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm" {...p} />
    </div>
  ),
  thead: (p) => <thead className="bg-muted" {...p} />,
  th: (p) => <th className="border border-border px-3 py-1.5 font-semibold text-fg" {...p} />,
  td: (p) => <td className="border border-border px-3 py-1.5 align-top" {...p} />,
};

/** Renderização de Markdown (títulos, listas, tabelas GFM, citações, código) com o estilo da aplicação. */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn('text-sm break-words text-fg', className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
