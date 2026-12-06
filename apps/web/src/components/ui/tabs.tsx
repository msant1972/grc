import { cn } from '../../lib/utils';

/** Separadores simples sincronizados com `?tab=` pelo chamador. */
export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: T; label: string; show?: boolean }[];
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-border" role="tablist">
      {tabs
        .filter((t) => t.show !== false)
        .map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={active === t.id}
            onClick={() => onChange(t.id)}
            className={cn(
              '-mb-px border-b-2 px-4 py-2 text-sm whitespace-nowrap transition-colors',
              active === t.id
                ? 'border-primary font-medium text-fg'
                : 'border-transparent text-fg-secondary hover:text-fg',
            )}
          >
            {t.label}
          </button>
        ))}
    </div>
  );
}
