import { useEffect, useState } from 'react';
import { api, getCached, syncPending } from './lib/api.js';
import { getErrorMessage, pick } from './lib/format.js';
import { ErrorState, LoadingState, PageMessage } from './components/ui.jsx';
import Shell from './components/Shell.jsx';
import AuthPage from './pages/AuthPage.jsx';
import EmergencyPlanPage from './pages/EmergencyPlanPage.jsx';
import SurvivalTipsPage from './pages/SurvivalTipsPage.jsx';
import {
  ChecklistPage, ForecastPage, HelpPage, HouseholdPage, PublicForecastPreview, ResidentHome,
} from './pages/ResidentPages.jsx';

const SESSION_KEY = 'prepnest-session-v1';

function persistSession(session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

export default function App() {
  const [session, setSession] = useState(null);
  const [page, setPage] = useState('home');
  const [guestPreview, setGuestPreview] = useState(false);
  const [guestSurvival, setGuestSurvival] = useState(false);
  const [boot, setBoot] = useState({ loading: true, error: '' });

  useEffect(() => {
    let active = true;
    const restore = async () => {
      let saved;
      try { saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); }
      catch { clearSession(); }
      if (!saved?.token || !saved?.user) {
        if (active) setBoot({ loading: false, error: '' });
        return;
      }
      if (!navigator.onLine) {
        if (active) {
          setSession(saved);
          setPage(getCached('/household')?.profileComplete ? 'home' : 'household');
          setBoot({ loading: false, error: '' });
        }
        return;
      }
      try {
        const data = await api.me(saved.token);
        const user = data.user;
        let refreshToken = saved.refreshToken;
        if (!refreshToken) {
          try { refreshToken = (await api.upgradeSession(saved.token)).refreshToken; }
          catch { /* An older session can still be used until its access token expires. */ }
        }
        if (user.role !== 'resident') {
          clearSession();
          if (active) setBoot({ loading: false, error: 'This version is for residents. Sign in with a resident account or explore the public preview.' });
          return;
        }
        const nextSession = { ...saved, token: JSON.parse(localStorage.getItem(SESSION_KEY) || '{}').token || saved.token, refreshToken, user };
        if (active) {
          setSession(nextSession);
          persistSession(nextSession);
          const complete = pick(data.household, 'profileComplete', 'profile_complete');
          setPage(complete ? 'home' : 'household');
          setBoot({ loading: false, error: '' });
        }
        warmOffline(saved.token);
      } catch (error) {
        if (active) {
          setSession(saved);
          setPage(getCached('/household')?.profileComplete ? 'home' : 'household');
          setBoot({ loading: false, error: error.status === 401 ? 'Your device plan is still available. Sign in again when online to renew syncing.' : '' });
        }
      }
    };
    restore();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const reconnect = () => {
      const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (saved?.token) warmOffline(saved.token);
    };
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, []);

  const warmOffline = async (token) => {
    try {
      await syncPending();
      const results = await Promise.allSettled([api.getHousehold(token), api.getAreas(), api.getFoodStock(token), api.request('/emergency-plan', { token }), api.getOfficialWarnings(token)]);
      const household = results[0].status === 'fulfilled' ? results[0].value : null;
      if (household?.areaId) await api.getDirectory(token, household.areaId);
    } catch { /* A successful sign-in still opens; the next online visit retries. */ }
  };

  const authenticate = (result) => {
    const nextSession = { token: result.token, refreshToken: result.refreshToken, user: result.user };
    persistSession(nextSession);
    setSession(nextSession);
    setPage(result.profileComplete ? 'home' : 'household');
    warmOffline(result.token);
  };

  const canLeave = () => !document.querySelector('[data-dirty="true"]')
    || window.confirm('You have unsaved changes. Leave without saving?');
  const signOut = () => { if (!canLeave()) return; clearSession(); setSession(null); setPage('home'); };
  const navigate = (nextPage) => { if (nextPage !== page && !canLeave()) return; setPage(nextPage); window.scrollTo({ top: 0, behavior: 'instant' }); };

  if (boot.loading) return <div className="grid min-h-screen place-items-center p-4"><div className="w-full max-w-md"><LoadingState label="Restoring your PrepNest session" /></div></div>;

  if (!session) {
    if (guestPreview) return <PublicForecastPreview onClose={() => setGuestPreview(false)} />;
    if (guestSurvival) return <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-line bg-white px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4">
          <strong className="text-lg text-navy">PrepNest</strong>
          <button type="button" onClick={() => setGuestSurvival(false)} className="min-h-11 rounded-card border border-line px-4 font-semibold text-primary hover:bg-blue-50">Back to sign in</button>
        </div>
      </header>
      <main className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6"><SurvivalTipsPage /></main>
    </div>;
    return <>
      {boot.error && <div className="fixed inset-x-4 top-4 z-50 mx-auto max-w-xl"><PageMessage tone="warning">{boot.error}</PageMessage></div>}
      <AuthPage onAuthenticated={authenticate} onViewForecast={() => setGuestPreview(true)} onViewSurvival={() => setGuestSurvival(true)} />
    </>;
  }

  const { token, user } = session;
  const residentPages = {
    home: <ResidentHome token={token} user={user} onNavigate={navigate} />,
    forecast: <ForecastPage onNavigate={navigate} />,
    checklist: <ChecklistPage user={user} token={token} onNavigate={navigate} />,
    household: <HouseholdPage token={token} />,
    help: <HelpPage token={token} />,
    emergency: <EmergencyPlanPage token={token} />,
    survival: <SurvivalTipsPage />,
  };
  const content = residentPages[page] || residentPages.home;

  return <Shell user={user} page={page} onNavigate={navigate} onLogout={signOut}>{boot.error && <div className="mb-4"><PageMessage tone="warning">{boot.error}</PageMessage></div>}{content}</Shell>;
}
