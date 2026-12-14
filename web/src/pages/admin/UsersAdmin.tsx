import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api/client';
import type { AdminUser, Company, Locale, Role } from '../../api/types';
import { useUser } from '../../auth/auth-context';
import { Checkbox, SelectInput, TextInput } from '../../components/form';
import { useFormState } from '../../components/form-state';
import { Button, Chip, Dialog, Empty, ErrorMessage, Loading } from '../../components/ui';
import { useI18n } from '../../i18n/i18n-context';
import type { MessageKey } from '../../i18n/messages';
import { TransferCard } from '../../components/TransferCard';

const ROLES: Role[] = ['ADMIN', 'PLANNER', 'INSTALLER', 'IMMO_ADMIN', 'IMMO_AGENT'];
const IMMO_ROLES: Role[] = ['IMMO_ADMIN', 'IMMO_AGENT'];

export function UsersAdmin() {
  const me = useUser();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [role, setRole] = useState<Role | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<AdminUser | 'new' | null>(null);
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<AdminUser[]>('/users') });
  const companies = useQuery({ queryKey: ['companies'], queryFn: () => api.get<Company[]>('/immo-companies') });
  const companyName = (id: string | null) => companies.data?.find((c) => c.id === id)?.name ?? '';
  const invite = useMutation({ mutationFn: (u: AdminUser) => api.post(`/users/${u.id}/invite`) });
  const roles = me.role === 'ADMIN' ? ROLES : IMMO_ROLES;

  const rows = (users.data ?? []).filter((u) => (!role || u.role === role) && (showInactive || u.active));

  return (
    <section>
      <div className="page-header">
        <h1>{t('admin.users')}</h1>
        <Button variant="primary" onClick={() => setEditing('new')}>
          {t('users.invite')}
        </Button>
      </div>
      <div className="toolbar filters">
        <SelectInput label={t('users.role')} value={role} onChange={setRole} options={roles.map((r) => ({ value: r, label: t(`role.${r}` as MessageKey) }))} empty={t('common.all')} />
        <Checkbox label={t('common.showInactive')} checked={showInactive} onChange={setShowInactive} />
      </div>
      <ErrorMessage error={users.error ?? invite.error} />
      {invite.isSuccess && <p className="alert alert-info">{t('users.invited')}</p>}
      {users.isPending ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty>{t('common.none')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('users.name')}</th>
                <th>{t('auth.email')}</th>
                <th>{t('users.role')}</th>
                <th>{t('users.company')}</th>
                <th>{t('common.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} className={u.active ? '' : 'inactive'}>
                  <td>
                    <button type="button" className="row-link" onClick={() => setEditing(u)}>
                      {u.firstName} {u.lastName}
                    </button>
                  </td>
                  <td className="muted">{u.email}</td>
                  <td>{t(`role.${u.role}` as MessageKey)}</td>
                  <td>{companyName(u.immoCompanyId)}</td>
                  <td>{!u.active ? <Chip tone="off">{t('common.inactive')}</Chip> : u.hasPassword ? <Chip tone="on">{t('users.activeAccount')}</Chip> : <Chip tone="wait">{t('users.pending')}</Chip>}</td>
                  <td className="num">
                    {u.active && (
                      <Button variant="link" busy={invite.isPending && invite.variables?.id === u.id} onClick={() => invite.mutate(u)}>
                        {u.hasPassword ? t('users.sendReset') : t('users.resendInvite')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <UserDialog
          user={editing === 'new' ? null : editing}
          roles={roles}
          companies={companies.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            queryClient.invalidateQueries({ queryKey: ['users'] });
          }}
        />
      )}
      <TransferCard section="users" />
    </section>
  );
}

function UserDialog({ user, roles, companies, onClose, onSaved }: { user: AdminUser | null; roles: Role[]; companies: Company[]; onClose: () => void; onSaved: () => void }) {
  const me = useUser();
  const { t } = useI18n();
  const { values: v, set } = useFormState({
    email: user?.email ?? '',
    firstName: user?.firstName ?? '',
    lastName: user?.lastName ?? '',
    phone: user?.phone ?? '',
    role: user?.role ?? roles[roles.length - 1],
    locale: user?.locale ?? ('nl' as Locale),
    immoCompanyId: user?.immoCompanyId ?? (me.role === 'IMMO_ADMIN' ? me.immoCompanyId : null),
    active: user?.active ?? true,
  });
  const isSelf = user?.id === me.id;
  const save = useMutation({
    mutationFn: () =>
      user
        ? api.patch(`/users/${user.id}`, { firstName: v.firstName, lastName: v.lastName, phone: v.phone || null, locale: v.locale, ...(!isSelf && { role: v.role, active: v.active }) })
        : api.post('/users', {
            email: v.email,
            firstName: v.firstName,
            lastName: v.lastName,
            phone: v.phone || null,
            role: v.role,
            locale: v.locale,
            ...(IMMO_ROLES.includes(v.role) && { immoCompanyId: v.immoCompanyId }),
          }),
    onSuccess: onSaved,
  });

  return (
    <Dialog title={user ? `${user.firstName} ${user.lastName}` : t('users.invite')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {!user && <TextInput label={t('auth.email')} type="email" value={v.email} onChange={(x) => set('email', x)} required />}
        <div className="row">
          <TextInput label={t('users.firstName')} value={v.firstName} onChange={(x) => set('firstName', x)} required />
          <TextInput label={t('users.lastName')} value={v.lastName} onChange={(x) => set('lastName', x)} required />
        </div>
        <TextInput label={t('users.phone')} type="tel" value={v.phone} onChange={(x) => set('phone', x)} />
        <div className="row">
          <SelectInput label={t('users.role')} value={v.role} onChange={(x) => x && set('role', x)} required options={roles.map((r) => ({ value: r, label: t(`role.${r}` as MessageKey) }))} hint={isSelf ? t('users.ownRole') : undefined} />
          <SelectInput label={t('common.language')} value={v.locale} onChange={(x) => x && set('locale', x)} required options={[{ value: 'nl', label: 'Nederlands' }, { value: 'fr', label: 'Français' }, { value: 'en', label: 'English' }]} />
        </div>
        {!user && IMMO_ROLES.includes(v.role) && me.role === 'ADMIN' && (
          <SelectInput label={t('users.company')} value={v.immoCompanyId} onChange={(x) => set('immoCompanyId', x)} required options={companies.filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))} />
        )}
        {user && !isSelf && <Checkbox label={t('common.active')} checked={v.active} onChange={(x) => set('active', x)} hint={t('users.deactivateHint')} />}
        {!user && <p className="field-hint">{t('users.inviteHint')}</p>}
        <ErrorMessage error={save.error} />
        <div className="actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>
            {user ? t('common.save') : t('users.sendInvite')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
