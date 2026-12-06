import { useQuery } from '@tanstack/react-query';
import { orgApi } from '../lib/org-api';

export interface Person {
  id: string;
  fullName: string;
  email: string;
}

/** Pessoas com papel ativo na entidade (responsáveis, formandos, participantes). */
export function usePeople(orgId: string | null | undefined) {
  return useQuery({
    queryKey: ['people', orgId],
    queryFn: () => orgApi<Person[]>(`/organizations/${orgId}/people`),
    enabled: !!orgId,
    staleTime: 60_000,
  });
}
