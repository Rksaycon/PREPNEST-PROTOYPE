import { useEffect, useState } from 'react';
import { BookOpen, CloudSun, HeartHandshake, LockKeyhole, Mail, ShieldCheck, UserRound, Warehouse } from 'lucide-react';
import { api } from '../lib/api.js';
import { getErrorMessage, pick } from '../lib/format.js';
import { Button, Card, ErrorState, Field, inputClass, LoadingState, PageMessage } from '../components/ui.jsx';

export default function AuthPage({ onAuthenticated, onViewForecast, onViewSurvival }) {
  const [mode, setMode] = useState('login');
  const [areas, setAreas] = useState([]);
  const [areasLoading, setAreasLoading] = useState(false);
  const [areasError, setAreasError] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [values, setValues] = useState({ name: '', email: '', password: '', areaId: '' });

  const loadAreas = async () => {
    setAreasLoading(true);
    setAreasError('');
    try {
      const result = await api.getAreas();
      setAreas(Array.isArray(result) ? result : []);
    } catch (error) {
      setAreasError(getErrorMessage(error));
    } finally {
      setAreasLoading(false);
    }
  };

  useEffect(() => { if (mode === 'register' && !areas.length) loadAreas(); }, [mode]);

  const setField = (name) => (event) => setValues((current) => ({ ...current, [name]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    setFormError('');
    if (mode === 'register') {
      if (values.name.trim().length < 1) return setFormError('Enter your name.');
      if (!values.areaId) return setFormError('Choose your community area.');
      if (values.password.length < 10) return setFormError('Use a password with at least 10 characters.');
    }
    setSubmitting(true);
    try {
      const result = mode === 'login'
        ? await api.login({ email: values.email.trim(), password: values.password })
        : await api.register({ name: values.name.trim(), email: values.email.trim(), password: values.password, areaId: values.areaId });
      if (result.user?.role !== 'resident') {
        setFormError('This version is for residents. Open the public forecast preview or sign in with a resident account.');
        return;
      }
      onAuthenticated({ token: result.accessToken, refreshToken: result.refreshToken, user: result.user, profileComplete: Boolean(result.profileComplete) });
    } catch (error) {
      setFormError(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  const signInDemo = async () => {
    setSubmitting(true); setFormError('');
    try {
      const result = await api.login({ email: 'resident@local.test', password: 'local-demo-only-change-me' });
      onAuthenticated({ token: result.accessToken, refreshToken: result.refreshToken, user: result.user, profileComplete: Boolean(result.profileComplete) });
    } catch (error) { setFormError(getErrorMessage(error)); }
    finally { setSubmitting(false); }
  };

  return <div className="grid min-h-screen bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(420px,0.9fr)]">
    <aside className="relative hidden overflow-hidden bg-navy px-12 py-14 text-white lg:flex lg:flex-col lg:justify-between">
      <div>
        <div className="inline-flex items-center gap-3 text-xl font-bold"><span className="grid size-11 place-items-center rounded-xl bg-primary"><Warehouse className="size-6" /></span>PrepNest</div>
        <div className="mt-20 max-w-xl">
          <p className="text-4xl font-bold leading-tight tracking-[-0.035em]">Know what’s coming. Prepare your household.</p>
          <p className="mt-5 max-w-lg text-lg leading-8 text-blue-100">Check official weather information, track your food stock, and keep a safety plan for your household.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-card border border-white/20 bg-white/10 p-4"><ShieldCheck className="size-5 text-emerald-200" /><p className="mt-3 text-sm font-semibold">Official information first</p><p className="mt-1 text-xs leading-5 text-blue-100">Warnings stay linked to their source and issue time.</p></div>
        <div className="rounded-card border border-white/20 bg-white/10 p-4"><HeartHandshake className="size-5 text-amber-200" /><p className="mt-3 text-sm font-semibold">Your household plan</p><p className="mt-1 text-xs leading-5 text-blue-100">Choose food and supplies, then track what you have.</p></div>
      </div>
      <p className="text-xs text-blue-100">Follow official instructions during an emergency.</p>
    </aside>

    <main className="flex min-h-screen items-center justify-center px-4 py-8 sm:px-8">
      <Card className="w-full max-w-[460px] p-5 sm:p-8">
        <div className="mb-6 lg:hidden"><div className="inline-flex items-center gap-2.5 text-lg font-bold text-navy"><span className="grid size-9 place-items-center rounded-[9px] bg-primary text-white"><Warehouse className="size-[19px]" /></span>PrepNest</div></div>
        <h1 className="text-[28px] font-bold leading-tight tracking-[-0.035em] text-navy">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
        <p className="mt-2 text-sm leading-6 text-muted">{mode === 'login' ? 'Sign in to see your household readiness and local information.' : 'Start a household profile to estimate how long each food item may last.'}</p>

        {formError && <PageMessage tone="danger"><strong>We could not continue.</strong><br />{formError}</PageMessage>}

        <form className="mt-6 space-y-4" onSubmit={submit} noValidate>
          {mode === 'register' && <Field label="Your name" htmlFor="name" required>
            <div className="relative"><UserRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" /><input id="name" name="name" autoComplete="name" className={`${inputClass} pl-10`} value={values.name} onChange={setField('name')} required maxLength={120} /></div>
          </Field>}

          <Field label="Email address" htmlFor="email" required>
            <div className="relative"><Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" /><input id="email" name="email" type="email" autoComplete="email" className={`${inputClass} pl-10`} value={values.email} onChange={setField('email')} required /></div>
          </Field>

          <Field label="Password" htmlFor="password" hint={mode === 'register' ? 'At least 10 characters.' : undefined} required>
            <div className="relative"><LockKeyhole className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" /><input id="password" name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} className={`${inputClass} pl-10`} value={values.password} onChange={setField('password')} required minLength={mode === 'register' ? 10 : 1} /></div>
          </Field>

          {mode === 'register' && <Field label="Community area" htmlFor="areaId" hint="This sets the local information shown in PrepNest." required>
            {areasLoading ? <LoadingState label="Loading areas" /> : areasError ? <ErrorState message={areasError} onRetry={loadAreas} compact /> : areas.length === 0 ? <PageMessage tone="warning">No community areas are available in this preview yet.</PageMessage> : <select id="areaId" name="areaId" className={inputClass} value={values.areaId} onChange={setField('areaId')} required><option value="">Choose an area</option>{areas.map((area) => <option key={area.id} value={area.id}>{pick(area, 'name')}</option>)}</select>}
          </Field>}

          <Button type="submit" disabled={submitting || (mode === 'register' && (areasLoading || !areas.length))} className="mt-2 w-full">{submitting ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</Button>
        </form>
        {import.meta.env.DEV && import.meta.env.VITE_ENABLE_LOCAL_DEMO === 'true' && mode === 'login' && <Button type="button" variant="secondary" className="mt-3 w-full" disabled={submitting} onClick={signInDemo}>Use local demo resident</Button>}

        <p className="mt-5 text-center text-sm text-muted">
          {mode === 'login' ? 'New to PrepNest?' : 'Already have an account?'}{' '}
          <button type="button" className="min-h-11 font-semibold text-primary underline decoration-transparent underline-offset-4 hover:decoration-current" onClick={() => { setFormError(''); setMode(mode === 'login' ? 'register' : 'login'); }}>{mode === 'login' ? 'Create an account' : 'Sign in'}</button>
        </p>
        <Button type="button" variant="secondary" className="mt-3 w-full" onClick={onViewForecast}><CloudSun className="size-4" aria-hidden="true" />Explore forecast preview</Button>
        <Button type="button" variant="secondary" className="mt-3 w-full" onClick={onViewSurvival}><BookOpen className="size-4" aria-hidden="true" />Read survival tips</Button>
        <p className="mt-4 border-t border-line pt-4 text-center text-xs leading-5 text-muted">Emergency guidance and alerts shown by the service should be checked against official local instructions.</p>
      </Card>
    </main>
  </div>;
}
