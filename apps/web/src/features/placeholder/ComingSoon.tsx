import { Construction } from 'lucide-react';
import { useLocation } from 'react-router';
import { EmptyState } from '../../components/ui/misc';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { ALL_NAV_ITEMS } from '../../layouts/nav';

/** Ecrã de módulo ainda não implementado: explica o que vai existir e em que fase do roteiro. */
export function ComingSoon() {
  const { pathname } = useLocation();
  const item = ALL_NAV_ITEMS.find((i) => i.to === pathname);
  const Icon = item?.icon ?? Construction;
  return (
    <div className="space-y-6">
      <PageHeader title={item?.label ?? 'Página'} />
      <Card>
        <EmptyState icon={Icon} title={`${item?.label ?? 'Este módulo'} — em construção`}>
          <p>{item?.description}</p>
          {item && (
            <p className="mt-3">
              <Badge tone="primary">Disponível na Fase {item.phase} do roteiro</Badge>
            </p>
          )}
        </EmptyState>
      </Card>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold text-fg">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-fg-secondary">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function NotFound() {
  return (
    <Card>
      <EmptyState icon={Construction} title="Página não encontrada">
        O endereço não corresponde a nenhum ecrã da plataforma.
      </EmptyState>
    </Card>
  );
}
