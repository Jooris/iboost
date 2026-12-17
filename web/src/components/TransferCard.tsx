import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '../api/client';
import type { Role } from '../api/types';
import { useAuth } from '../auth/auth-context';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';
import { Button, Card, Dialog, ErrorMessage } from './ui';

/** The admin screens whose data can be downloaded and uploaded, and who may (the API checks again). */
const TRANSFER_ROLES = {
  users: ['ADMIN'],
  companies: ['ADMIN'],
  schedules: ['ADMIN', 'PLANNER'],
  stock: ['ADMIN', 'PLANNER'],
  fleet: ['ADMIN'],
  items: ['ADMIN'],
  billboards: ['ADMIN'],
  methods: ['ADMIN'],
  lists: ['ADMIN'],
  transitions: ['ADMIN'],
  holidays: ['ADMIN'],
  pricing: ['ADMIN'],
  settings: ['ADMIN'],
} satisfies Record<string, Role[]>;
export type TransferSection = keyof typeof TRANSFER_ROLES;

interface ImportResult {
  dryRun: boolean;
  created: string[];
  updated: string[];
  unchanged: number;
}

const NOTES: Partial<Record<TransferSection, MessageKey>> = {
  users: 'transfer.note.users',
  stock: 'transfer.note.stock',
  lists: 'transfer.note.lists',
};

/**
 * Download and upload of a screen's data as a JSON file. An upload is first checked without
 * saving; the admin sees what is new and what changes, and then imports it.
 */
export function TransferCard({ section }: { section: TransferSection }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);

  const send = (f: File, dryRun: boolean) => {
    const form = new FormData();
    form.append('file', f);
    return api.upload<ImportResult>(`/transfer/${section}${dryRun ? '?dryRun=true' : ''}`, form);
  };
  const preview = useMutation({ mutationFn: (f: File) => send(f, true) });
  const apply = useMutation({
    mutationFn: (f: File) => send(f, false),
    onSuccess: (result) => {
      setDone(result);
      setFile(null);
      void queryClient.invalidateQueries();
    },
  });

  if (!user || !(TRANSFER_ROLES[section] as Role[]).includes(user.role)) return null;

  const pick = (f: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!f) return;
    setDone(null);
    apply.reset();
    setFile(f);
    preview.mutate(f);
  };
  const close = () => {
    setFile(null);
    preview.reset();
    apply.reset();
  };
  const result = preview.data;
  const note = NOTES[section];

  return (
    <Card className="transfer" title={t('transfer.title')} subtitle={t('transfer.about')}>
      <div className="actions transfer-actions">
        <a className="btn btn-secondary" href={`/api/transfer/${section}`} download>
          {t('transfer.download')}
        </a>
        <Button onClick={() => input.current?.click()}>{t('transfer.upload')}</Button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          className="visually-hidden"
          aria-label={t('transfer.upload')}
          tabIndex={-1}
          onChange={(e) => pick(e.target.files?.[0])}
        />
      </div>
      {done && <p className="alert alert-info">{t('transfer.done', { created: done.created.length, updated: done.updated.length, unchanged: done.unchanged })}</p>}
      {file && (
        <Dialog title={t('transfer.check')} open onClose={close}>
          <div className="stack">
            <p>
              <strong>{file.name}</strong>
            </p>
            {preview.isPending && <p className="muted">{t('common.loading')}</p>}
            <ErrorMessage error={preview.error ?? apply.error} />
            {result && (
              <>
                <p>{t('transfer.summary', { created: result.created.length, updated: result.updated.length, unchanged: result.unchanged })}</p>
                {result.created.length + result.updated.length === 0 ? (
                  <p className="muted">{t('transfer.nothing')}</p>
                ) : (
                  <>
                    <KeyList title={t('transfer.created')} keys={result.created} />
                    <KeyList title={t('transfer.updated')} keys={result.updated} />
                    {note && <p className="alert alert-warning">{t(note)}</p>}
                  </>
                )}
              </>
            )}
            <div className="actions">
              <Button onClick={close}>{t('common.cancel')}</Button>
              <Button variant="primary" disabled={!result || result.created.length + result.updated.length === 0} busy={apply.isPending} onClick={() => apply.mutate(file)}>
                {t('transfer.import')}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </Card>
  );
}

const SHOWN = 50;

function KeyList({ title, keys }: { title: string; keys: string[] }) {
  const { t } = useI18n();
  if (keys.length === 0) return null;
  return (
    <div>
      <strong>{title}</strong>
      <ul className="transfer-keys">
        {keys.slice(0, SHOWN).map((k) => (
          <li key={k}>
            <code>{k}</code>
          </li>
        ))}
        {keys.length > SHOWN && <li className="muted">{t('transfer.andMore', { n: keys.length - SHOWN })}</li>}
      </ul>
    </div>
  );
}
