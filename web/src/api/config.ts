import { useQuery } from '@tanstack/react-query';
import { api } from './client';
import type { Config, ConfigRow, ListName } from './types';

/** The configurable lists (types, statuses, …), loaded once per session. */
export function useConfig() {
  const query = useQuery({ queryKey: ['config'], queryFn: () => api.get<Config>('/config'), staleTime: 10 * 60_000 });
  const lists = query.data?.lists;
  return {
    ...query,
    /** Active rows of a list, in their configured order. */
    list: (name: ListName): ConfigRow[] => (lists?.[name] ?? []).filter((r) => r.active).sort((a, b) => a.sortOrder - b.sortOrder),
    /** Any row by id (inactive ones too: old data may still point to them). */
    row: (name: ListName, id: string | null | undefined): ConfigRow | undefined => (id ? lists?.[name]?.find((r) => r.id === id) : undefined),
    defaultOf: (name: ListName): ConfigRow | undefined => lists?.[name]?.find((r) => r.isDefault && r.active),
  };
}
