import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { LogEntry } from '../api/types';
import { useI18n } from '../i18n/i18n-context';
import { Button, ErrorMessage, Field, Loading, StatusBadge } from './ui';

/**
 * ImmoBoost's internal comments on a job or project, in the full log: every comment and every
 * status step (who, when, remark), oldest first, with a box to add a comment. On a project the
 * log covers all its jobs, and a comment can be about one of them.
 */
export function CommentsLog({ target, jobs = [] }: { target: { kind: 'job' | 'project'; id: string }; jobs?: { id: string; name: string }[] }) {
  const { t, label, date, time } = useI18n();
  const config = useConfig();
  const queryClient = useQueryClient();
  const base = `/${target.kind === 'job' ? 'jobs' : 'projects'}/${target.id}`;
  const key = ['log', target.kind, target.id];
  const log = useQuery({ queryKey: key, queryFn: () => api.get<LogEntry[]>(`${base}/log`) });
  const [body, setBody] = useState('');
  const [about, setAbout] = useState('');
  const add = useMutation({
    mutationFn: () => api.post<LogEntry[]>(`${base}/comments`, { body, ...(about && { jobId: about }) }),
    onSuccess: (entries) => {
      setBody('');
      queryClient.setQueryData(key, entries);
    },
  });
  const jobName = (jobId: string | null, typeId: string | null) =>
    target.kind === 'project' && jobId ? (jobs.find((j) => j.id === jobId)?.name ?? label(config.row('job-types', typeId ?? '')?.label)) : null;

  return (
    <section className="comments-log" aria-label={t('comments.title')}>
      <h2>💬 {t('comments.title')}</h2>
      <p className="muted small-text">{t('comments.intro')}</p>
      <ErrorMessage error={log.error} />
      {log.isPending ? (
        <Loading />
      ) : (log.data ?? []).length === 0 ? (
        <p className="muted small-text">{t('comments.none')}</p>
      ) : (
        <ol className="plain log-list">
          {log.data!.map((e) => {
            const about = jobName(e.jobId, e.jobTypeId);
            const aboutLink = about && e.jobId && (
              <Link to={`/jobs/${e.jobId}`} className="log-about">
                {about}
              </Link>
            );
            return e.kind === 'COMMENT' ? (
              <li key={e.id} className="log-entry log-comment">
                <div className="log-head">
                  <strong>{e.authorName}</strong>
                  {aboutLink}
                  <span className="muted small-text">
                    {date(e.createdAt)} {time(e.createdAt)}
                  </span>
                </div>
                <p className="prewrap">{e.body}</p>
              </li>
            ) : (
              <li key={e.id} className="log-entry log-status">
                <div className="log-head">
                  <StatusBadge row={config.row('job-statuses', e.toStatusId)} />
                  {aboutLink}
                  <span className="muted small-text">
                    {e.changedByName ?? t('jobs.bySystem')} · {date(e.createdAt)} {time(e.createdAt)}
                    {e.automatic ? ` · ${t('jobs.automatic')}` : ''}
                  </span>
                </div>
                {e.comment && <p className="quote prewrap">“{e.comment}”</p>}
              </li>
            );
          })}
        </ol>
      )}
      <form
        className="stack comment-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (body.trim()) add.mutate();
        }}
      >
        {target.kind === 'project' && jobs.length > 0 && (
          <Field label={t('comments.about')}>
            <select value={about} onChange={(e) => setAbout(e.target.value)}>
              <option value="">{t('comments.aboutProject')}</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={t('comments.new')}>
          <textarea rows={3} value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} />
        </Field>
        <ErrorMessage error={add.error} />
        <div className="actions">
          <Button type="submit" variant="primary" disabled={!body.trim()} busy={add.isPending}>
            {t('comments.add')}
          </Button>
        </div>
      </form>
    </section>
  );
}
