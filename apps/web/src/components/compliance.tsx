import { cn } from '../lib/utils';
import {
  STATUS_LABELS,
  STATUS_TONES,
  STRENGTH_LABELS,
  STRENGTH_WEIGHT,
  type ControlStatus,
  type Level,
  type MappingStrength,
} from '../features/frameworks/types';
import { Badge } from './ui/badge';

const LEVEL_BG: Record<string, string> = {
  '5': 'bg-level-5',
  '4': 'bg-level-4',
  '3': 'bg-level-3',
  '2': 'bg-level-2',
  '1': 'bg-level-1',
  na: 'bg-level-na',
};
const LEVEL_TEXT: Record<string, string> = {
  '5': 'text-level-5-text',
  '4': 'text-level-4-text',
  '3': 'text-level-3-text',
  '2': 'text-level-2-text',
  '1': 'text-level-1-text',
  na: 'text-level-na-text',
};
const LEVEL_NAMES: Record<string, string> = {
  '5': 'Forte',
  '4': 'Bom',
  '3': 'Moderado',
  '2': 'Fraco',
  '1': 'Crítico',
  na: 'Sem dados',
};
const GRADES: Record<string, string> = { '5': 'A', '4': 'B', '3': 'C', '2': 'D', '1': 'E', na: '—' };

const key = (l: Level) => (l === null ? 'na' : String(l));

export function formatScore(score: number | null): string {
  if (score === null) return '—';
  return `${score.toLocaleString('pt-PT', { maximumFractionDigits: score >= 10 ? 0 : 1 })}%`;
}

/**
 * Barra de progresso com a escala de 5 níveis (secção 5.1). A meta é um traço sobreposto que não altera a cor;
 * o valor numérico acompanha sempre a cor.
 */
export function ScoreBar({
  score,
  level,
  target,
  className,
  size = 'md',
}: {
  score: number | null;
  level: Level;
  target?: number | null;
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div
      className={cn(
        'relative w-full overflow-visible rounded-full bg-muted',
        size === 'sm' ? 'h-1.5' : 'h-2',
        className,
      )}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={score ?? undefined}
      aria-label={`Cumprimento ${formatScore(score)}${target != null ? `, meta ${target}%` : ''}`}
    >
      <div
        className={cn('h-full rounded-full transition-[width] duration-500', LEVEL_BG[key(level)])}
        style={{ width: `${Math.max(0, Math.min(100, score ?? 0))}%` }}
      />
      {target != null && (
        <span
          className="absolute -top-1 -bottom-1 w-0.5 rounded bg-fg/70"
          style={{ left: `calc(${Math.min(100, target)}% - 1px)` }}
          title={`Meta: ${target}%`}
          aria-hidden
        />
      )}
    </div>
  );
}

/** Valor com a cor de texto do nível (nunca a cor sozinha). */
export function ScoreValue({
  score,
  level,
  className,
}: {
  score: number | null;
  level: Level;
  className?: string;
}) {
  return (
    <span className={cn('font-mono font-semibold tabular-nums', LEVEL_TEXT[key(level)], className)}>
      {formatScore(score)}
    </span>
  );
}

export function LevelBadge({ level }: { level: Level }) {
  const k = key(level);
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs font-medium',
        LEVEL_TEXT[k],
      )}
    >
      <span className={cn('size-2 rounded-full', LEVEL_BG[k])} aria-hidden />
      {level ? `${level} — ${LEVEL_NAMES[k]} (${GRADES[k]})` : LEVEL_NAMES[k]}
    </span>
  );
}

export function StatusBadge({
  status,
  applicable = true,
  className,
}: {
  status: ControlStatus;
  applicable?: boolean;
  className?: string;
}) {
  const s = applicable ? status : 'NOT_APPLICABLE';
  return (
    <Badge tone={STATUS_TONES[s]} className={className}>
      {STATUS_LABELS[s]}
    </Badge>
  );
}

export const STATUS_DOT: Record<ControlStatus | 'NOT_APPLICABLE', string> = {
  IMPLEMENTED: 'bg-success',
  NEEDS_REVIEW: 'bg-warning',
  IN_PROGRESS: 'bg-warning',
  NOT_STARTED: 'bg-critical',
  NOT_APPLICABLE: 'bg-neutral',
};

export function StrengthBadge({ strength }: { strength: MappingStrength | null }) {
  if (!strength) return <Badge tone="accent">Controlo próprio · 1,0</Badge>;
  const tone = strength === 'FULL' ? 'primary' : strength === 'PARTIAL' ? 'accent' : 'neutral';
  return (
    <Badge tone={tone}>
      {STRENGTH_LABELS[strength]} · {STRENGTH_WEIGHT[strength]}
    </Badge>
  );
}
