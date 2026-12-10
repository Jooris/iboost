import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../api/client';
import type { Company } from '../../api/types';
import { useUser } from '../../auth/auth-context';
import { NumberInput, SelectInput } from '../../components/form';
import { Button, Card, ErrorMessage } from '../../components/ui';
import { useI18n } from '../../i18n/i18n-context';
import { useTestDataEnabled } from './admin-shared';

type Generated = { projects: number; advertisements: number };

/** TEMPORARY: random projects with advertisements, so the planning has work to test with. */
export function TestDataAdmin() {
  const me = useUser();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const enabled = useTestDataEnabled(me.role);
  const companies = useQuery({ queryKey: ['companies'], queryFn: () => api.get<Company[]>('/immo-companies') });
  const [count, setCount] = useState<number | null>(10);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const generate = useMutation({
    mutationFn: () => api.post<Generated>('/test-data/projects', { projects: count, ...(companyId && { immoCompanyId: companyId }) }),
    // Projects, jobs and the planning all changed.
    onSuccess: () => queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' && q.queryKey[0] !== 'test-data' }),
  });

  if (!enabled) return <p className="empty">{t('testData.off')}</p>;

  return (
    <section className="stack">
      <div className="page-header">
        <h1>{t('admin.testData')}</h1>
      </div>
      <p className="muted">{t('testData.intro')}</p>
      <Card>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            generate.mutate();
          }}
        >
          <div className="row">
            <NumberInput label={t('testData.count')} value={count} onChange={setCount} required min={1} max={50} />
            <SelectInput
              label={t('testData.company')}
              value={companyId}
              onChange={setCompanyId}
              empty={t('testData.anyCompany')}
              options={(companies.data ?? []).filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
          <ErrorMessage error={generate.error ?? companies.error} />
          {generate.data && (
            <p role="status">
              {t('testData.done', { projects: generate.data.projects, advertisements: generate.data.advertisements })}{' '}
              <Link to="/planning">{t('nav.planning')}</Link> · <Link to="/projects">{t('nav.projects')}</Link>
            </p>
          )}
          <div className="actions">
            <Button type="submit" variant="primary" busy={generate.isPending}>
              {t('testData.generate')}
            </Button>
          </div>
        </form>
      </Card>
    </section>
  );
}
