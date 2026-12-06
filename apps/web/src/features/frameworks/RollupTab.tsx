import { useQuery } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { orgIcon } from '../../components/OrgSwitcher';
import { LevelBadge, ScoreBar, ScoreValue } from '../../components/compliance';
import { Badge } from '../../components/ui/badge';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { ErrorText, Spinner } from '../../components/ui/misc';
import { api } from '../../lib/api';
import { NIS2_LABELS, type Nis2Classification, type OrgType } from '../../lib/types';
import { CERTIFICATION_LABELS, ORIGIN_LABELS, type CatalogFramework, type Rollup } from './types';

/** Roll-up da Holding: cumprimento por entidade da sub-árvore para um referencial (secção 4.1). */
export function RollupTab({
  orgId,
  catalog,
  framework,
  onFramework,
}: {
  orgId: string;
  catalog: CatalogFramework[];
  framework: string;
  onFramework: (c: string) => void;
}) {
  const q = useQuery({
    queryKey: ['rollup', orgId, framework],
    queryFn: () =>
      api<Rollup>(`/organizations/${orgId}/compliance/rollup?framework=${encodeURIComponent(framework)}`, {
        tenant: false,
      }),
    enabled: !!framework,
  });
  const rootDepth = q.data?.entities[0]?.depth ?? 1;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Referencial">
        {catalog.map((f) => (
          <button
            key={f.code}
            role="tab"
            aria-selected={f.code === framework}
            onClick={() => onFramework(f.code)}
            className={
              f.code === framework
                ? 'rounded-full border border-primary bg-primary-soft px-3 py-1 text-sm font-medium text-primary dark:text-blue-300'
                : 'rounded-full border border-border px-3 py-1 text-sm text-fg-secondary hover:bg-muted'
            }
          >
            {f.shortName}
          </button>
        ))}
      </div>
      {q.isLoading && (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      )}
      {q.error && <ErrorText>{q.error.message}</ErrorText>}
      {q.data && (
        <Card>
          <CardHeader>
            <CardTitle>{q.data.framework.name} — consolidado do grupo</CardTitle>
            <div className="flex items-center gap-3">
              <span className="text-xs text-fg-secondary">Média das entidades em âmbito</span>
              <ScoreValue score={q.data.average} level={q.data.level} className="text-lg" />
              <LevelBadge level={q.data.level} />
            </div>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-fg-secondary">
                  <th className="px-5 py-2 font-medium">Entidade</th>
                  <th className="px-3 py-2 font-medium">NIS2</th>
                  <th className="px-3 py-2 font-medium">Âmbito</th>
                  <th className="w-[30%] px-3 py-2 font-medium">Cumprimento (meta)</th>
                  <th className="px-5 py-2 text-right font-medium">Pontuação</th>
                </tr>
              </thead>
              <tbody>
                {q.data.entities.map((e) => {
                  const Icon = orgIcon(e.orgType as OrgType);
                  return (
                    <tr key={e.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                      <td className="px-5 py-2.5">
                        <div
                          className="flex items-center gap-2"
                          style={{ paddingLeft: `${(e.depth - rootDepth) * 1.25}rem` }}
                        >
                          <Icon className="size-4 shrink-0 text-fg-muted" aria-hidden />
                          <span className="truncate">{e.name}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-fg-secondary">
                        {NIS2_LABELS[e.nis2Classification as Exclude<Nis2Classification, null>] ?? '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        {e.inScope ? (
                          <div className="flex flex-wrap gap-1">
                            <Badge tone="neutral">{CERTIFICATION_LABELS[e.certificationStatus!]}</Badge>
                            {e.scopeOrigin === 'MANDATORY_GROUP' && (
                              <Badge tone="accent">
                                <Lock className="size-3" aria-hidden /> {ORIGIN_LABELS.MANDATORY_GROUP}
                              </Badge>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-fg-muted">Fora do âmbito</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {e.inScope && <ScoreBar score={e.score} level={e.level} target={e.targetScore} />}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        {e.inScope ? (
                          <ScoreValue score={e.score} level={e.level} />
                        ) : (
                          <span className="text-fg-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
