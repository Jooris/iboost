import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/auth-context';
import { homeFor } from '../auth/roles';
import { Button, ErrorMessage, Field } from '../components/ui';
import { useI18n } from '../i18n/i18n-context';

function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <img src="/favicon.svg" alt="" width={40} height={40} />
          <span>ImmoBoost</span>
        </div>
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  );
}

export function SignInPage() {
  const { t } = useI18n();
  const { user, signIn } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (user) return <Navigate to={homeFor(user.role)} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const signedIn = await signIn(email, password);
      navigate(homeFor(signedIn.role), { replace: true });
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? new ApiError(401, [t('auth.invalid')]) : err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title={t('auth.signIn')}>
      <form onSubmit={submit} className="stack">
        <Field label={t('auth.email')}>
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t('auth.password')}>
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <ErrorMessage error={error} />
        <Button type="submit" variant="primary" busy={busy}>
          {t('auth.signIn')}
        </Button>
        <Link to="/forgot-password" className="muted-link">
          {t('auth.forgot')}
        </Link>
      </form>
    </AuthCard>
  );
}

export function ForgotPasswordPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/password/forgot', { email });
      setSent(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title={t('auth.forgotTitle')}>
      {sent ? (
        <p className="alert alert-info">{t('auth.forgotSent')}</p>
      ) : (
        <form onSubmit={submit} className="stack">
          <p className="muted">{t('auth.forgotIntro')}</p>
          <Field label={t('auth.email')}>
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <ErrorMessage error={error} />
          <Button type="submit" variant="primary" busy={busy}>
            {t('auth.sendLink')}
          </Button>
        </form>
      )}
      <Link to="/sign-in" className="muted-link">
        {t('auth.backToSignIn')}
      </Link>
    </AuthCard>
  );
}

/** From an invitation or reset email: choose a password, then you are signed in. */
export function SetPasswordPage() {
  const { t } = useI18n();
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== repeat) {
      setError(new ApiError(400, [t('auth.mismatch')]));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/password/set', { token, password });
      await refresh();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? new ApiError(401, [t('auth.linkExpired')]) : err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title={t('auth.setTitle')}>
      <form onSubmit={submit} className="stack">
        <Field label={t('auth.newPassword')} hint={t('auth.passwordHint')}>
          <input type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label={t('auth.repeatPassword')}>
          <input type="password" autoComplete="new-password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </Field>
        <ErrorMessage error={error} />
        <Button type="submit" variant="primary" busy={busy} disabled={!token}>
          {t('auth.setPassword')}
        </Button>
      </form>
    </AuthCard>
  );
}
