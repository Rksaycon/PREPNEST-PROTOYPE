import { useEffect, useState } from 'react';
import { CloudSun, ClipboardList, Home, LifeBuoy, LogOut, UserRound, ShieldCheck, BookOpen } from 'lucide-react';
import { getSyncState, syncPending } from '../lib/api.js';
import { Button } from './ui.jsx';

const residentItems = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'forecast', label: 'Forecast', icon: CloudSun },
  { id: 'checklist', label: 'Food stock', icon: ClipboardList },
  { id: 'emergency', label: 'Safety plan', icon: ShieldCheck },
  { id: 'survival', label: 'Survival tips', icon: BookOpen },
  { id: 'help', label: 'Help', icon: LifeBuoy },
];

function NavLink({ item, active, onClick, compact = false }) {
  const Icon = item.icon;
  return <button type="button" onClick={onClick} aria-current={active ? 'page' : undefined}
    className={`group flex min-h-11 w-full items-center gap-3 rounded-card px-3 text-left text-sm font-semibold transition-colors ${active ? 'bg-blue-50 text-primary' : 'text-slate-700 hover:bg-slate-50 hover:text-navy'} ${compact ? 'min-h-[52px] flex-col justify-center gap-1 px-1 py-1 text-[11px]' : ''}`}>
    <Icon className={`shrink-0 ${compact ? 'size-5' : 'size-[18px]'}`} aria-hidden="true" />
    <span>{item.label}</span>
  </button>;
}

export default function Shell({ user, page, onNavigate, onLogout, children }) {
  const go = (id) => { onNavigate(id); };
  const [sync, setSync] = useState(getSyncState);
  useEffect(() => {
    const update = () => setSync(getSyncState());
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    window.addEventListener('prepnest-sync', update);
    const retry = window.setInterval(() => { if (getSyncState().pending) syncPending(); }, 30000);
    syncPending();
    return () => { window.clearInterval(retry); window.removeEventListener('online', update); window.removeEventListener('offline', update); window.removeEventListener('prepnest-sync', update); };
  }, []);

  return <div className="min-h-screen bg-canvas text-ink">
    <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex min-h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
        <a href="#home" onClick={(event) => { event.preventDefault(); go('home'); }} className="inline-flex items-center gap-2.5 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-teal" aria-label="PrepNest home">
          <span className="grid size-9 place-items-center rounded-[9px] bg-primary text-white"><Home className="size-[19px]" aria-hidden="true" /></span>
          <span className="text-lg font-bold tracking-[-0.025em] text-navy">PrepNest</span>
        </a>
        <div className="flex items-center gap-2 sm:gap-3">
          <button type="button" onClick={() => syncPending()} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${sync.pending ? 'bg-amber-100 text-amber-950' : sync.online ? 'bg-emerald-50 text-emerald-900' : 'bg-slate-100 text-slate-700'}`} aria-label={sync.pending ? 'Retry syncing saved changes' : undefined} title={sync.pending ? 'Tap to retry sync' : undefined}>{sync.pending ? `${sync.pending} waiting to sync` : sync.online ? 'Online' : 'Offline · saved on device'}</button>
          <span className="hidden max-w-40 truncate text-sm font-medium text-slate-700 sm:block">{user.name}</span>
          <Button variant="secondary" className="min-h-11 px-3" onClick={() => go('household')} aria-label="Household profile" aria-current={page === 'household' ? 'page' : undefined}><UserRound className="size-4" aria-hidden="true" /><span className="hidden sm:inline">Household</span></Button>
          <Button variant="quiet" className="min-h-10 px-3" onClick={onLogout} aria-label="Sign out"><LogOut className="size-4" aria-hidden="true" /><span className="hidden sm:inline">Sign out</span></Button>
        </div>
      </div>
    </header>

    <div className="mx-auto flex max-w-[1440px]">
      <aside className="sticky top-16 hidden h-[calc(100vh-4rem)] w-60 shrink-0 flex-col border-r border-line bg-white px-4 py-5 lg:flex">
        <p className="mb-3 px-3 text-xs font-bold uppercase tracking-wide text-muted">Your household</p>
        <nav className="flex flex-col gap-1" aria-label="Primary navigation">
          {residentItems.map((item) => <NavLink key={item.id} item={item} active={page === item.id} onClick={() => go(item.id)} />)}
          <NavLink item={{ id: 'household', label: 'Household profile', icon: UserRound }} active={page === 'household'} onClick={() => go('household')} />
        </nav>
        <div className="mt-auto rounded-card border border-line bg-canvas p-3">
          <p className="text-sm font-semibold text-navy">Local information</p>
          <p className="mt-1 text-xs leading-5 text-muted">Follow official instructions during an emergency.</p>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <main className="mx-auto min-h-[calc(100vh-4rem)] w-full max-w-[980px] px-4 pb-32 pt-6 sm:px-6 sm:pt-8 lg:px-8 lg:pb-10">
          {children}
        </main>
      </div>
    </div>

    <nav className="fixed inset-x-0 bottom-0 z-40 grid min-h-[76px] grid-cols-6 border-t border-line bg-white px-2 pb-[calc(8px+env(safe-area-inset-bottom))] pt-2 shadow-[0_-4px_14px_rgba(23,32,51,0.05)] lg:hidden" aria-label="Main navigation">
      {residentItems.map((item) => <NavLink key={item.id} item={item} compact active={page === item.id} onClick={() => go(item.id)} />)}
    </nav>

  </div>;
}
