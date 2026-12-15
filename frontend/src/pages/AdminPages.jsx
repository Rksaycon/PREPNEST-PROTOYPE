import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowRight, Bell, Building2, Check, ChevronDown,
  ClipboardList, FilePlus2, LifeBuoy, MapPin, Phone, Plus, RefreshCw,
  ShieldCheck, Siren, Trash2, UserRound, Users, X,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { formatDate, formatQuantity, getErrorMessage, pick } from '../lib/format.js';
import { Badge, Button, Card, EmptyState, ErrorState, Field, inputClass, LoadingState, PageHeading, PageMessage, SectionHeading, StatusBadge } from '../components/ui.jsx';

const riskOptions = ['flood', 'storm', 'drought', 'heat', 'other'];

function StatCard({ label, value, icon: Icon, tone = 'blue' }) {
  const tones = { blue: 'bg-blue-50 text-primary', amber: 'bg-amber-50 text-amber-900', green: 'bg-green-50 text-success', red: 'bg-red-50 text-danger' };
  return <Card className="p-4"><div className="flex items-center justify-between gap-3"><span className="text-sm font-medium text-muted">{label}</span><span className={`grid size-10 place-items-center rounded-full ${tones[tone]}`}><Icon className="size-5" aria-hidden="true" /></span></div><p className="mt-3 text-3xl font-bold leading-none tracking-[-0.04em] text-navy">{value ?? '—'}</p></Card>;
}

export function AdminOverview({ token, onNavigate }) {
  const [state, setState] = useState({ loading: true, error: '', areas: [] });
  const load = useCallback(async () => {
    setState({ loading: true, error: '', areas: [] });
    try { const areas = await api.getAdminSummary(token); setState({ loading: false, error: '', areas: Array.isArray(areas) ? areas : [] }); }
    catch (error) { setState({ loading: false, error: getErrorMessage(error), areas: [] }); }
  }, [token]);
  useEffect(() => { load(); }, [load]);
  const totals = useMemo(() => state.areas.reduce((result, area) => ({
    pending: result.pending + Number(pick(area, 'pendingHazards', 'pending_hazards') || 0),
    verified: result.verified + Number(pick(area, 'verifiedHazards', 'verified_hazards') || 0),
    alerts: result.alerts + Number(pick(area, 'activeAlerts', 'active_alerts') || 0),
    vulnerable: result.vulnerable + Number(pick(area, 'vulnerableHouseholds', 'vulnerable_households') || 0),
  }), { pending: 0, verified: 0, alerts: 0, vulnerable: 0 }), [state.areas]);

  return <><PageHeading title="Official dashboard" description="Review community reports and active alerts by area." action={<Button variant="secondary" onClick={load}><RefreshCw className="size-4" aria-hidden="true" />Refresh</Button>} />
    {state.error ? <ErrorState message={state.error} onRetry={load} /> : state.loading ? <LoadingState label="Loading dashboard summary" /> : <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Pending reports" value={totals.pending} icon={Siren} tone="amber" />
        <StatCard label="Verified reports" value={totals.verified} icon={ShieldCheck} tone="green" />
        <StatCard label="Active alerts" value={totals.alerts} icon={Bell} tone="red" />
        <StatCard label="Households needing care" value={totals.vulnerable} icon={Users} />
      </div>
      <section className="mt-8" aria-labelledby="area-summary-heading"><SectionHeading title="Area summary" action={<Button variant="secondary" onClick={() => onNavigate('admin-areas')}>Manage areas <ArrowRight className="size-4" /></Button>} />
        {state.areas.length ? <div className="overflow-hidden rounded-card border border-line bg-white shadow-card"><div className="hidden grid-cols-[minmax(0,1.5fr)_repeat(4,minmax(88px,0.7fr))] gap-4 border-b border-line bg-slate-50 px-4 py-3 text-xs font-bold uppercase tracking-wide text-muted sm:grid"><span>Area</span><span>Pending</span><span>Verified</span><span>Alerts</span><span>Households</span></div>{state.areas.map((area) => <div key={pick(area, 'areaId', 'area_id')} className="grid gap-2 border-b border-line px-4 py-4 last:border-0 sm:grid-cols-[minmax(0,1.5fr)_repeat(4,minmax(88px,0.7fr))] sm:items-center sm:gap-4"><strong className="text-sm text-navy">{pick(area, 'areaName', 'area_name')}</strong><span className="text-sm text-muted sm:text-ink"><span className="sm:hidden">Pending reports: </span>{pick(area, 'pendingHazards', 'pending_hazards') ?? 0}</span><span className="text-sm text-muted sm:text-ink"><span className="sm:hidden">Verified reports: </span>{pick(area, 'verifiedHazards', 'verified_hazards') ?? 0}</span><span className="text-sm text-muted sm:text-ink"><span className="sm:hidden">Active alerts: </span>{pick(area, 'activeAlerts', 'active_alerts') ?? 0}</span><span className="text-sm text-muted sm:text-ink"><span className="sm:hidden">Households with vulnerable members: </span>{pick(area, 'vulnerableHouseholds', 'vulnerable_households') ?? 0}</span></div>)}</div> : <EmptyState title="No community areas yet" icon={MapPin} action={<Button onClick={() => onNavigate('admin-areas')}><Plus className="size-4" />Add area</Button>}>Add an area before creating alerts or registering residents.</EmptyState>}
      </section>
      <section className="mt-8"><SectionHeading title="Review queue" /><div className="grid gap-3 sm:grid-cols-3"><QuickLink icon={Siren} title="Review reports" description={`${totals.pending} waiting for review`} onClick={() => onNavigate('admin-hazards')} /><QuickLink icon={Bell} title="Manage alerts" description={`${totals.alerts} active in your communities`} onClick={() => onNavigate('admin-alerts')} /><QuickLink icon={Building2} title="Manage directory" description="Centers and emergency contacts" onClick={() => onNavigate('admin-directory')} /></div></section>
    </>}
  </>;
}

function QuickLink({ icon: Icon, title, description, onClick }) {
  return <button type="button" onClick={onClick} className="flex min-h-[112px] items-start gap-3 rounded-card border border-line bg-white p-4 text-left shadow-card hover:border-blue-300 hover:bg-blue-50"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-blue-50 text-primary"><Icon className="size-5" /></span><span><span className="block font-semibold text-navy">{title}</span><span className="mt-1 block text-sm leading-5 text-muted">{description}</span></span></button>;
}

export function AdminHazards({ token }) {
  const [filter, setFilter] = useState('pending');
  const [state, setState] = useState({ loading: true, error: '', reports: [] });
  const [workingId, setWorkingId] = useState('');
  const [rejecting, setRejecting] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const load = useCallback(async () => {
    setState({ loading: true, error: '', reports: [] });
    try { const reports = await api.getHazards(token, filter === 'all' ? {} : { status: filter }); setState({ loading: false, error: '', reports: Array.isArray(reports) ? reports : [] }); }
    catch (error) { setState({ loading: false, error: getErrorMessage(error), reports: [] }); }
  }, [token, filter]);
  useEffect(() => { load(); }, [load]);

  const review = async (report, decision, reviewReason = null) => {
    const id = pick(report, 'id'); setWorkingId(id); setMessage('');
    try { await api.reviewHazard(token, id, { decision, ...(reviewReason ? { reason: reviewReason } : {}) }); setRejecting(''); setReason(''); setMessage(`Report marked ${decision}.`); await load(); }
    catch (error) { setMessage(getErrorMessage(error)); }
    finally { setWorkingId(''); }
  };

  return <><PageHeading title="Hazard reports" description="Review reports before making them visible to residents." action={<Button variant="secondary" onClick={load}><RefreshCw className="size-4" />Refresh</Button>} />
    <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter hazard reports">{[['pending','Pending'],['verified','Verified'],['rejected','Rejected'],['all','All']].map(([value,label]) => <button key={value} type="button" onClick={() => setFilter(value)} aria-pressed={filter === value} className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${filter === value ? 'border-primary bg-primary text-white' : 'border-line bg-white text-slate-700 hover:bg-blue-50'}`}>{label}</button>)}</div>
    {message && <PageMessage tone={message.includes('marked') ? 'info' : 'danger'}>{message}</PageMessage>}
    {state.error ? <ErrorState message={state.error} onRetry={load} /> : state.loading ? <LoadingState label="Loading hazard reports" /> : state.reports.length ? <div className="grid gap-3">{state.reports.map((report) => {
      const id = pick(report, 'id');
      return <Card key={id} className="p-4 sm:p-5"><div className="flex flex-wrap items-center gap-2"><StatusBadge status={pick(report, 'status')} /><Badge>{pick(report, 'hazardType','hazard_type')}</Badge><span className="ml-auto text-xs text-muted">{formatDate(pick(report, 'createdAt','created_at'))}</span></div><h2 className="mt-3 text-lg font-semibold text-navy">{pick(report, 'title')}</h2><p className="mt-1 text-sm leading-6 text-slate-700">{pick(report, 'description')}</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted"><span className="inline-flex items-center gap-1"><MapPin className="size-4" />{pick(report, 'locationLabel','location_label')} · {pick(report, 'areaName','area_name')}</span><span>Reported by {pick(report, 'reporterName','reporter_name') || 'Resident'}</span></div>
        {pick(report, 'imageAvailable','image_available') && <p className="mt-2 inline-flex items-center gap-1 text-xs text-muted"><Badge tone="info">Photo attached</Badge></p>}
        {pick(report, 'status') === 'pending' && <div className="mt-4 border-t border-line pt-4">{rejecting === id ? <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); if (reason.trim()) review(report, 'rejected', reason.trim()); }}><Field label="Reason for rejecting" htmlFor={`reason-${id}`} hint="The reporter can see this reason." required><textarea id={`reason-${id}`} className={`${inputClass} resize-y`} rows="2" maxLength="1000" value={reason} onChange={(event) => setReason(event.target.value)} required /></Field><div className="flex flex-wrap gap-2"><Button variant="danger" type="submit" disabled={!reason.trim() || workingId === id}>{workingId === id ? 'Saving…' : 'Confirm rejection'}</Button><Button variant="secondary" onClick={() => { setRejecting(''); setReason(''); }}>Cancel</Button></div></form> : <div className="flex flex-wrap gap-2"><Button variant="success" onClick={() => review(report,'verified')} disabled={workingId === id}><Check className="size-4" />Verify report</Button><Button variant="secondary" onClick={() => { setRejecting(id); setReason(''); }} disabled={workingId === id}><X className="size-4" />Reject</Button></div>}</div>}
      </Card>;
    })}</div> : <EmptyState title={`No ${filter === 'all' ? '' : `${filter} `}reports`} icon={Siren}>{filter === 'pending' ? 'There are no reports waiting for review.' : 'Try another status filter or refresh the list.'}</EmptyState>}
  </>;
}

export function AdminAlerts({ token }) {
  const [areas, setAreas] = useState([]);
  const [state, setState] = useState({ loading: true, error: '', alerts: [] });
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: '' }));
    try { const [alerts, areaResult] = await Promise.all([api.getAlerts(token, { includeExpired: true }), api.getAdminAreas(token)]); setState({ loading: false, error: '', alerts: Array.isArray(alerts) ? alerts : [] }); setAreas(Array.isArray(areaResult) ? areaResult : []); }
    catch (error) { setState((current) => ({ ...current, loading: false, error: getErrorMessage(error) })); }
  }, [token]);
  useEffect(() => { load(); }, [load]);

  const create = async (event) => {
    event.preventDefault(); setSaving(true); setFormError(''); setNotice('');
    const data = new FormData(event.currentTarget);
    const startsLocal = data.get('startsAt'); const expiresLocal = data.get('expiresAt');
    try {
      await api.createAlert(token, { areaId: data.get('areaId'), title: data.get('title').trim(), message: data.get('message').trim(), severity: data.get('severity'), startsAt: startsLocal ? new Date(startsLocal).toISOString() : new Date().toISOString(), expiresAt: new Date(expiresLocal).toISOString() });
      event.currentTarget.reset(); setFormOpen(false); setNotice('Alert published for the selected area.'); await load();
    } catch (error) { setFormError(getErrorMessage(error)); }
    finally { setSaving(false); }
  };

  const remove = async (alert) => {
    if (!window.confirm(`Delete “${pick(alert,'title')}”? Residents will no longer see this alert.`)) return;
    setNotice('');
    try { await api.deleteAlert(token, pick(alert,'id')); setNotice('Alert deleted.'); await load(); }
    catch (error) { setNotice(getErrorMessage(error)); }
  };

  const now = Date.now();
  return <><PageHeading title="Area alerts" description="Publish an area-specific alert with a severity and expiry." action={<Button onClick={() => setFormOpen((open) => !open)}><FilePlus2 className="size-4" />{formOpen ? 'Close form' : 'Create alert'}</Button>} />
    {notice && <PageMessage tone={notice.includes('deleted') || notice.includes('published') ? 'info' : 'danger'}>{notice}</PageMessage>}
    {formOpen && <Card className="mb-6 p-5 sm:p-6"><h2 className="text-lg font-semibold text-navy">New area alert</h2>{formError && <PageMessage tone="danger">{formError}</PageMessage>}
      <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={create}>
        <Field label="Area" htmlFor="alert-area" required><select id="alert-area" name="areaId" className={inputClass} required><option value="">Choose an area</option>{areas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}</select></Field>
        <Field label="Severity" htmlFor="alert-severity" required><select id="alert-severity" name="severity" className={inputClass}><option value="info">Info</option><option value="warning">Warning</option><option value="critical">Critical</option></select></Field>
        <Field label="Title" htmlFor="alert-title" required><input id="alert-title" name="title" className={inputClass} maxLength="120" required /></Field>
        <Field label="Starts at (local time)" htmlFor="alert-starts"><input id="alert-starts" name="startsAt" className={inputClass} type="datetime-local" /></Field>
        <Field label="Expires at (local time)" htmlFor="alert-expires" required><input id="alert-expires" name="expiresAt" className={inputClass} type="datetime-local" required /></Field>
        <Field label="Message" htmlFor="alert-message" required className="sm:col-span-2"><textarea id="alert-message" name="message" className={`${inputClass} resize-y`} rows="4" maxLength="2000" required /></Field>
        <p className="text-xs leading-5 text-muted sm:col-span-2">Use clear instructions and verify the content before publishing. The selected local times are converted to timestamps by your browser.</p>
        <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end"><Button variant="secondary" onClick={() => { setFormOpen(false); setFormError(''); }}>Cancel</Button><Button type="submit" disabled={saving || !areas.length}>{saving ? 'Publishing…' : 'Publish alert'}</Button></div>
      </form>
    </Card>}
    {state.error ? <ErrorState message={state.error} onRetry={load} /> : state.loading ? <LoadingState label="Loading alerts" /> : state.alerts.length ? <div className="grid gap-3">{state.alerts.map((alert) => {
      const starts = new Date(pick(alert,'startsAt','starts_at')).getTime(); const expires = new Date(pick(alert,'expiresAt','expires_at')).getTime(); const active = starts <= now && now < expires;
      return <Card key={pick(alert,'id')} className="p-4 sm:p-5"><div className="flex flex-wrap items-center gap-2"><StatusBadge status={pick(alert,'severity')} /><Badge tone={active ? 'success' : 'neutral'}>{active ? 'Active' : starts > now ? 'Scheduled' : 'Expired'}</Badge><span className="ml-auto text-xs text-muted">{pick(alert,'areaName','area_name')}</span></div><h2 className="mt-3 font-semibold text-navy">{pick(alert,'title')}</h2><p className="mt-1 text-sm leading-6 text-slate-700">{pick(alert,'message')}</p><p className="mt-2 text-xs leading-5 text-muted">Starts {formatDate(pick(alert,'startsAt','starts_at'))} · Expires {formatDate(pick(alert,'expiresAt','expires_at'))}</p><div className="mt-3 flex justify-end"><Button variant="secondary" className="min-h-10" onClick={() => remove(alert)}><Trash2 className="size-4" />Delete</Button></div></Card>;
    })}</div> : <EmptyState title="No alerts yet" icon={Bell} action={<Button onClick={() => setFormOpen(true)}><Plus className="size-4" />Create an alert</Button>}>Alerts are shown to residents while they are active.</EmptyState>}
  </>;
}

export function AdminDirectory({ token }) {
  const [areas, setAreas] = useState([]);
  const [areaId, setAreaId] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const areaList = await api.getAdminAreas(token); setAreas(Array.isArray(areaList) ? areaList : []);
      const selected = areaId || areaList?.[0]?.id || '';
      setAreaId(selected);
      if (selected) setData(await api.getDirectory(token, selected)); else setData({ centers: [], contacts: [] });
    } catch (err) { setError(getErrorMessage(err)); }
    finally { setLoading(false); }
  }, [token, areaId]);
  useEffect(() => { load(); }, [load]);

  const deactivate = async (kind, item) => {
    const label = kind === 'center' ? item.name : item.name;
    if (!window.confirm(`Deactivate ${label}?`)) return;
    setNotice('');
    try { if (kind === 'center') await api.deleteCenter(token, item.id); else await api.deleteContact(token, item.id); setNotice(`${kind === 'center' ? 'Center' : 'Contact'} deactivated.`); await load(); }
    catch (err) { setNotice(getErrorMessage(err)); }
  };

  const submit = async (event) => {
    event.preventDefault(); setSaving(true); setNotice('');
    const fields = new FormData(event.currentTarget);
    try {
      if (form === 'center') await api.createCenter(token, { areaId, name: fields.get('name'), centerType: fields.get('centerType'), address: fields.get('address'), phone: fields.get('phone') || null, capacity: fields.get('capacity') ? Number(fields.get('capacity')) : null });
      if (form === 'contact') await api.createContact(token, { areaId, centerId: fields.get('centerId') || null, name: fields.get('name'), organization: fields.get('organization') || null, contactType: fields.get('contactType'), phone: fields.get('phone') || null, email: fields.get('email') || null });
      setForm(''); setNotice('Directory entry created.'); await load();
    } catch (err) { setNotice(getErrorMessage(err)); }
    finally { setSaving(false); }
  };

  return <><PageHeading title="Help directory" description="Manage evacuation centers and emergency contacts by area." action={<div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => setForm('center')}><Plus className="size-4" />Add center</Button><Button onClick={() => setForm('contact')}><Plus className="size-4" />Add contact</Button></div>} />
    <div className="mb-5 max-w-sm"><Field label="Community area" htmlFor="directory-area"><select id="directory-area" className={inputClass} value={areaId} onChange={(event) => setAreaId(event.target.value)}><option value="">Choose an area</option>{areas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}</select></Field></div>
    {notice && <PageMessage tone={notice.includes('created') || notice.includes('deactivated') ? 'info' : 'danger'}>{notice}</PageMessage>}
    {form && <Card className="mb-6 p-5"><div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold text-navy">{form === 'center' ? 'Add evacuation center' : 'Add emergency contact'}</h2><button className="grid size-11 place-items-center rounded-full hover:bg-slate-100" onClick={() => setForm('')} aria-label="Close form"><X className="size-5" /></button></div>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
        {form === 'center' ? <>
          <Field label="Center name" htmlFor="center-name" required><input id="center-name" name="name" className={inputClass} maxLength="160" required /></Field>
          <Field label="Center type" htmlFor="center-type" required><input id="center-type" name="centerType" className={inputClass} maxLength="60" placeholder="Evacuation center, clinic…" required /></Field>
          <Field label="Address" htmlFor="center-address" required className="sm:col-span-2"><input id="center-address" name="address" className={inputClass} maxLength="300" required /></Field>
          <Field label="Phone" htmlFor="center-phone"><input id="center-phone" name="phone" type="tel" className={inputClass} maxLength="40" /></Field>
          <Field label="Capacity" htmlFor="center-capacity"><input id="center-capacity" name="capacity" type="number" min="0" className={inputClass} /></Field>
        </> : <>
          <Field label="Contact name" htmlFor="contact-name" required><input id="contact-name" name="name" className={inputClass} maxLength="160" required /></Field>
          <Field label="Contact type" htmlFor="contact-type" required><input id="contact-type" name="contactType" className={inputClass} maxLength="60" placeholder="Emergency, clinic…" required /></Field>
          <Field label="Organization" htmlFor="contact-org"><input id="contact-org" name="organization" className={inputClass} maxLength="160" /></Field>
          <Field label="Related center" htmlFor="contact-center"><select id="contact-center" name="centerId" className={inputClass}><option value="">No linked center</option>{(data?.centers || []).map((center) => <option key={center.id} value={center.id}>{center.name}</option>)}</select></Field>
          <Field label="Phone" htmlFor="contact-phone"><input id="contact-phone" name="phone" type="tel" className={inputClass} maxLength="40" /></Field>
          <Field label="Email" htmlFor="contact-email"><input id="contact-email" name="email" type="email" className={inputClass} maxLength="254" /></Field>
          <p className="text-xs text-muted sm:col-span-2">Provide at least a phone number or email address.</p>
        </>}
        <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end"><Button variant="secondary" onClick={() => setForm('')}>Cancel</Button><Button type="submit" disabled={saving || !areaId}>{saving ? 'Saving…' : 'Save entry'}</Button></div>
      </form>
    </Card>}
    {error ? <ErrorState message={error} onRetry={load} /> : loading ? <LoadingState label="Loading directory" /> : !areaId ? <EmptyState title="Add a community area first" icon={MapPin}>Create an area to manage local centers and emergency contacts.</EmptyState> : <div className="space-y-7">
      <section><SectionHeading title="Evacuation centers" />{data?.centers?.length ? <div className="grid gap-3 md:grid-cols-2">{data.centers.map((center) => <Card key={center.id} className="p-4"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-teal-50 text-teal"><Building2 className="size-5" /></span><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><h3 className="font-semibold text-navy">{center.name}</h3><button onClick={() => deactivate('center',center)} className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-red-50 hover:text-danger" aria-label={`Deactivate ${center.name}`}><Trash2 className="size-4" /></button></div><p className="text-sm text-muted">{pick(center,'centerType','center_type')} · {center.address}</p>{center.phone && <a href={`tel:${center.phone}`} className="mt-1 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-primary"><Phone className="size-4" />{center.phone}</a>}{center.capacity != null && <p className="text-xs text-muted">Listed capacity: {center.capacity}</p>}</div></div></Card>)}</div> : <EmptyState title="No centers listed for this area" icon={Building2} action={<Button onClick={() => setForm('center')}><Plus className="size-4" />Add center</Button>}>Add evacuation centers or clinics to the resident help directory.</EmptyState>}</section>
      <section><SectionHeading title="Emergency contacts" />{data?.contacts?.length ? <div className="grid gap-3 md:grid-cols-2">{data.contacts.map((contact) => <Card key={contact.id} className="p-4"><div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-blue-50 text-primary"><Phone className="size-5" /></span><div className="min-w-0"><h3 className="font-semibold text-navy">{contact.name}</h3><p className="text-sm text-muted">{pick(contact,'contactType','contact_type')}{contact.organization ? ` · ${contact.organization}` : ''}</p>{contact.phone && <p className="mt-1 text-sm text-slate-700">{contact.phone}</p>}{contact.email && <p className="break-all text-sm text-slate-700">{contact.email}</p>}{contact.center_name && <p className="mt-1 text-xs text-muted">{contact.center_name}</p>}</div></div><button onClick={() => deactivate('contact',contact)} className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-red-50 hover:text-danger" aria-label={`Deactivate ${contact.name}`}><Trash2 className="size-4" /></button></div></Card>)}</div> : <EmptyState title="No emergency contacts listed" icon={Phone} action={<Button onClick={() => setForm('contact')}><Plus className="size-4" />Add contact</Button>}>Create emergency contacts for residents in this area.</EmptyState>}</section>
    </div>}
  </>;
}

export function AdminSupplies({ token }) {
  const [state, setState] = useState({ loading: true, error: '', items: [] });
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => { setState({ loading: true, error: '', items: [] }); try { const items = await api.getSupplyItems(token); setState({ loading: false, error: '', items: Array.isArray(items) ? items : [] }); } catch (error) { setState({ loading: false, error: getErrorMessage(error), items: [] }); } }, [token]);
  useEffect(() => { load(); }, [load]);
  const create = async (event) => { event.preventDefault(); setSaving(true); setNotice(''); const fields = new FormData(event.currentTarget); try { await api.createSupplyItem(token, { name: fields.get('name'), unitCode: fields.get('unitCode'), qtyPerPersonPerDay: Number(fields.get('qtyPerPersonPerDay')), extraChildPerDay: Number(fields.get('extraChildPerDay') || 0), extraElderlyPerDay: Number(fields.get('extraElderlyPerDay') || 0), extraPetPerDay: Number(fields.get('extraPetPerDay') || 0), targetDays: Number(fields.get('targetDays')) }); event.currentTarget.reset(); setOpen(false); setNotice('Supply item added.'); await load(); } catch (error) { setNotice(getErrorMessage(error)); } finally { setSaving(false); } };
  const setActive = async (item, isActive) => { setNotice(''); try { await api.updateSupplyItem(token, item.id, { isActive }); setNotice(isActive ? 'Supply item reactivated.' : 'Supply item deactivated.'); await load(); } catch (error) { setNotice(getErrorMessage(error)); } };
  return <><PageHeading title="Supply items" description="Manage the quantities used to build household checklists." action={<Button onClick={() => setOpen((current) => !current)}><Plus className="size-4" />{open ? 'Close form' : 'Add supply item'}</Button>} />
    {notice && <PageMessage tone={notice.includes('added') || notice.includes('deactivated') || notice.includes('reactivated') ? 'info' : 'danger'}>{notice}</PageMessage>}
    {open && <Card className="mb-6 p-5"><h2 className="text-lg font-semibold text-navy">New supply item</h2><form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={create}><Field label="Item name" htmlFor="supply-name" required><input id="supply-name" name="name" className={inputClass} maxLength="120" required /></Field><Field label="Unit" htmlFor="unit-code" hint="For example: L, kg, or pieces" required><input id="unit-code" name="unitCode" className={inputClass} maxLength="24" required /></Field><Field label="Per person per day" htmlFor="qty-person" required><input id="qty-person" name="qtyPerPersonPerDay" type="number" min="0" step="0.001" className={inputClass} required /></Field><Field label="Extra per child per day" htmlFor="qty-child"><input id="qty-child" name="extraChildPerDay" type="number" min="0" step="0.001" className={inputClass} defaultValue="0" /></Field><Field label="Extra per older adult per day" htmlFor="qty-elderly"><input id="qty-elderly" name="extraElderlyPerDay" type="number" min="0" step="0.001" className={inputClass} defaultValue="0" /></Field><Field label="Extra per pet per day" htmlFor="qty-pet"><input id="qty-pet" name="extraPetPerDay" type="number" min="0" step="0.001" className={inputClass} defaultValue="0" /></Field><Field label="Target days" htmlFor="target-days" required><input id="target-days" name="targetDays" type="number" min="1" max="365" className={inputClass} defaultValue="7" required /></Field><div className="flex items-end justify-end"><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Create item'}</Button></div><p className="text-xs leading-5 text-muted sm:col-span-2">Set quantities from a cited local guidance source before presenting them as preparedness advice.</p></form></Card>}
    {state.error ? <ErrorState message={state.error} onRetry={load} /> : state.loading ? <LoadingState label="Loading supply items" /> : state.items.length ? <div className="grid gap-3">{state.items.map((item) => <Card key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-navy">{item.name}</h2><StatusBadge status={pick(item,'isActive','is_active') ? 'Active' : 'Inactive'} /></div><p className="mt-1 text-sm text-muted">{formatQuantity(item.qty_per_person_per_day,`${item.unit_code} per person / day`)} · {item.target_days} target days</p><p className="mt-1 text-xs leading-5 text-muted">Extra per day: child {formatQuantity(item.extra_child_per_day,item.unit_code)}, older adult {formatQuantity(item.extra_elderly_per_day,item.unit_code)}, pet {formatQuantity(item.extra_pet_per_day,item.unit_code)}</p></div><Button variant="secondary" className="min-h-10 shrink-0" onClick={() => setActive(item,!pick(item,'isActive','is_active'))}>{pick(item,'isActive','is_active') ? 'Deactivate' : 'Reactivate'}</Button></Card>)}</div> : <EmptyState title="No supply items" icon={ClipboardList} action={<Button onClick={() => setOpen(true)}><Plus className="size-4" />Add item</Button>}>Add supply items for residents to include in their household checklist.</EmptyState>}
  </>;
}

export function AdminAreas({ token }) {
  const [state, setState] = useState({ loading: true, error: '', areas: [] });
  const [name, setName] = useState('');
  const [risks, setRisks] = useState([]);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => { setState({ loading: true, error: '', areas: [] }); try { const areas = await api.getAdminAreas(token); setState({ loading: false, error: '', areas: Array.isArray(areas) ? areas : [] }); } catch (error) { setState({ loading: false, error: getErrorMessage(error), areas: [] }); } }, [token]);
  useEffect(() => { load(); }, [load]);
  const create = async (event) => { event.preventDefault(); setSaving(true); setNotice(''); try { await api.createArea(token,{ name:name.trim(), riskTypes:risks }); setName(''); setRisks([]); setNotice('Area created.'); await load(); } catch(error) { setNotice(getErrorMessage(error)); } finally { setSaving(false); } };
  const update = async (area) => { const nextName = window.prompt('Update area name', area.name); if (!nextName?.trim() || nextName.trim() === area.name) return; try { await api.updateArea(token,area.id,{name:nextName.trim()}); setNotice('Area updated.'); await load(); } catch(error) { setNotice(getErrorMessage(error)); } };
  const remove = async (area) => { if (!window.confirm(`Delete area “${area.name}”? This may fail if existing records depend on it.`)) return; try { await api.deleteArea(token,area.id); setNotice('Area deleted.'); await load(); } catch(error) { setNotice(getErrorMessage(error)); } };
  const toggleRisk = (risk) => setRisks((current) => current.includes(risk) ? current.filter((value) => value !== risk) : [...current, risk]);
  return <><PageHeading title="Community areas" description="Set up the areas used for household profiles, alerts, and local directories." />
    {notice && <PageMessage tone={notice.includes('created') || notice.includes('updated') || notice.includes('deleted') ? 'info' : 'danger'}>{notice}</PageMessage>}
    <Card className="mb-6 p-5"><h2 className="text-lg font-semibold text-navy">Add an area</h2><form className="mt-4 space-y-4" onSubmit={create}><Field label="Area name" htmlFor="area-name" required><input id="area-name" className={inputClass} value={name} onChange={(event) => setName(event.target.value)} maxLength="160" required /></Field><fieldset><legend className="mb-2 text-sm font-semibold text-ink">Risk types</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{riskOptions.map((risk) => <label key={risk} className="inline-flex min-h-11 items-center gap-2 text-sm capitalize text-slate-700"><input type="checkbox" checked={risks.includes(risk)} onChange={() => toggleRisk(risk)} className="size-4 accent-primary" />{risk}</label>)}</div></fieldset><Button type="submit" disabled={saving || !name.trim()}>{saving ? 'Saving…' : 'Create area'}</Button></form></Card>
    {state.error ? <ErrorState message={state.error} onRetry={load} /> : state.loading ? <LoadingState label="Loading community areas" /> : state.areas.length ? <div className="grid gap-3 sm:grid-cols-2">{state.areas.map((area) => <Card key={area.id} className="p-4"><div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold text-navy">{area.name}</h2><div className="mt-2 flex flex-wrap gap-1.5">{(pick(area,'riskTypes','risk_types') || []).map((risk) => <Badge key={risk} tone="neutral" className="capitalize">{risk}</Badge>)}</div></div><div className="flex gap-1"><button className="grid size-10 place-items-center rounded-full text-muted hover:bg-blue-50 hover:text-primary" onClick={() => update(area)} aria-label={`Edit ${area.name}`}><UserRound className="size-4" /></button><button className="grid size-10 place-items-center rounded-full text-muted hover:bg-red-50 hover:text-danger" onClick={() => remove(area)} aria-label={`Delete ${area.name}`}><Trash2 className="size-4" /></button></div></div></Card>)}</div> : <EmptyState title="No community areas yet" icon={MapPin}>Add an area to let residents register and officials target local alerts.</EmptyState>}
  </>;
}

export function AdminUsers({ token, currentUser }) {
  const [state, setState] = useState({ loading: true, error: '', users: [] });
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => { setState({ loading: true, error: '', users: [] }); try { const users = await api.getUsers(token); setState({ loading: false, error: '', users: Array.isArray(users) ? users : [] }); } catch (error) { setState({ loading: false, error: getErrorMessage(error), users: [] }); } }, [token]);
  useEffect(() => { load(); }, [load]);
  const update = async (user, body) => { setNotice(''); try { await api.updateUser(token,user.id,body); setNotice(`${user.name} updated.`); await load(); } catch(error) { setNotice(getErrorMessage(error)); } };
  return <><PageHeading title="Users" description="Review account roles and active status. Use administrator access only when needed." action={<Button variant="secondary" onClick={load}><RefreshCw className="size-4" />Refresh</Button>} />
    {notice && <PageMessage tone={notice.endsWith('updated.') ? 'info' : 'danger'}>{notice}</PageMessage>}
    {state.error ? <ErrorState message={state.error} onRetry={load} /> : state.loading ? <LoadingState label="Loading users" /> : state.users.length ? <div className="grid gap-3">{state.users.map((user) => {
      const isSelf = user.id === currentUser.id; const active = pick(user,'isActive','is_active'); const role = pick(user,'role');
      return <Card key={user.id} className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-navy">{user.name}</h2><Badge tone={role === 'admin' ? 'info' : 'neutral'}>{role === 'admin' ? 'Administrator' : 'Resident'}</Badge>{isSelf && <Badge>Current account</Badge>}</div><p className="mt-1 break-all text-sm text-muted">{user.email}</p><p className="mt-1 text-xs text-muted">{pick(user,'areaName','area_name') || 'No area'} · {pick(user,'profileComplete','profile_complete') ? 'Profile complete' : 'Profile incomplete'}</p></div><div className="flex flex-wrap items-center gap-2"><select aria-label={`Role for ${user.name}`} className={`${inputClass} min-h-10 w-auto`} value={role} disabled={isSelf} onChange={(event) => update(user,{role:event.target.value})}><option value="resident">Resident</option><option value="admin">Administrator</option></select><Button variant={active ? 'secondary' : 'success'} className="min-h-10" disabled={isSelf && active} onClick={() => update(user,{isActive:!active})}>{active ? 'Deactivate' : 'Activate'}</Button></div></Card>;
    })}</div> : <EmptyState title="No user accounts" icon={Users}>Registered users will appear here.</EmptyState>}
  </>;
}

export function AdminManage({ onNavigate }) {
  const entries = [
    { id:'admin-directory', title:'Help directory', description:'Evacuation centers and emergency contacts', icon:Building2 },
    { id:'admin-supplies', title:'Supply items', description:'Checklist quantities and target days', icon:ClipboardList },
    { id:'admin-areas', title:'Community areas', description:'Risk types and resident areas', icon:MapPin },
    { id:'admin-users', title:'Users', description:'Roles and account access', icon:Users },
  ];
  return <><PageHeading title="Manage PrepNest" description="Choose an area of the system to update." /><div className="grid gap-3 sm:grid-cols-2">{entries.map((entry) => <button key={entry.id} type="button" onClick={() => onNavigate(entry.id)} className="flex min-h-28 items-center gap-4 rounded-card border border-line bg-white p-4 text-left shadow-card hover:border-blue-300 hover:bg-blue-50"><span className="grid size-11 shrink-0 place-items-center rounded-full bg-blue-50 text-primary"><entry.icon className="size-5" aria-hidden="true" /></span><span className="min-w-0 flex-1"><span className="block font-semibold text-navy">{entry.title}</span><span className="mt-1 block text-sm leading-5 text-muted">{entry.description}</span></span><ArrowRight className="size-4 text-muted" aria-hidden="true" /></button>)}</div></>;
}
