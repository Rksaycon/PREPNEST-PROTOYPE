import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, ArrowRight, Bell, BookOpen, Building2, Check, CheckCircle2, ClipboardList,
  CloudRain, CloudSun, Droplet, ExternalLink, FilePlus2, Flame, HeartPulse, Home, LifeBuoy,
  MapPin, PackageCheck, Phone, Plus, RefreshCw, ShieldCheck, Siren, ThermometerSun,
  Trash2, Utensils, Users, Wind, X,
} from 'lucide-react';
import { api, fetchHazardImage, getSyncState } from '../lib/api.js';
import { formatDate, formatQuantity, getErrorMessage, pick } from '../lib/format.js';
import { Badge, Button, Card, EmptyState, ErrorState, Field, inputClass, LoadingState, PageHeading, PageMessage, SectionHeading, StatusBadge } from '../components/ui.jsx';

const hazardTypes = ['Flood', 'Storm', 'Road blockage', 'Infrastructure damage', 'Medical emergency', 'Fire', 'Other'];

function HazardPhoto({ id, token }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let current = true;
    let url = '';
    fetchHazardImage(id, token).then((imageUrl) => { url = imageUrl; if (current) setSrc(imageUrl); else URL.revokeObjectURL(imageUrl); }).catch(() => {});
    return () => { current = false; if (url) URL.revokeObjectURL(url); };
  }, [id, token]);
  if (!src) return null;
  return <img src={src} alt="Photo attached to the hazard report" className="mt-3 max-h-64 w-full rounded-card border border-line object-cover" />;
}

function SupplySummary({ item }) {
  const name = pick(item, 'name') || 'Supply';
  const isWater = /water/i.test(name);
  const unit = pick(item, 'unit', 'unit_code') || '';
  const quantity = Number(pick(item, 'quantityHave', 'quantity_have') ?? 0);
  const target = Number(pick(item, 'targetQuantity', 'target_quantity') ?? 0);
  const days = pick(item, 'daysLeft', 'days_left');
  const low = Boolean(pick(item, 'lowStock', 'low_stock'));
  const ratio = target > 0 ? Math.max(0, Math.min(100, quantity / target * 100)) : 0;
  return <Card className="p-4">
    <div className="flex items-start gap-3">
      <span className={`grid size-10 shrink-0 place-items-center rounded-full ${isWater ? 'bg-blue-50 text-primary' : 'bg-teal-50 text-teal'}`}>
        {isWater ? <Droplet className="size-5" aria-hidden="true" /> : <PackageCheck className="size-5" aria-hidden="true" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-semibold text-navy">{name}</h3><StatusBadge status={low ? 'Need' : 'On track'} /></div>
        <p className="mt-1 text-sm text-muted">{days === null || days === undefined ? 'Days left unavailable' : `${Number(days).toFixed(Number(days) % 1 ? 1 : 0)} days left`} · {formatQuantity(quantity, unit)} of {formatQuantity(target, unit)}</p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${name}: ${formatQuantity(quantity, unit)} stocked out of ${formatQuantity(target, unit)} target`}><div className={`h-full rounded-full ${low ? 'bg-warning' : 'bg-teal'}`} style={{ width: `${ratio}%` }} /></div>
      </div>
    </div>
  </Card>;
}

function AlertCard({ alert, compact = false }) {
  const severity = String(pick(alert, 'severity') || 'info').toLowerCase();
  const severityTone = severity === 'critical' ? 'danger' : severity === 'warning' ? 'warning' : 'info';
  return <Card className={`border-l-4 p-4 ${severity === 'critical' ? 'border-l-danger' : severity === 'warning' ? 'border-l-warning' : 'border-l-primary'}`}>
    <div className="flex items-start gap-3">
      <span className={`grid size-10 shrink-0 place-items-center rounded-full ${severity === 'critical' ? 'bg-red-50 text-danger' : severity === 'warning' ? 'bg-amber-50 text-amber-900' : 'bg-blue-50 text-primary'}`}><AlertTriangle className="size-5" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><Badge tone={severityTone}>{severity === 'critical' ? 'Critical' : severity === 'warning' ? 'Warning' : 'Info'}</Badge><span className="text-xs text-muted">{pick(alert, 'areaName', 'area_name') || 'Your area'} · {formatDate(pick(alert, 'startsAt', 'starts_at'))}</span></div>
        <h3 className="mt-2 font-semibold text-navy">{pick(alert, 'title')}</h3>
        <p className={`mt-1 text-sm leading-6 text-slate-700 ${compact ? 'line-clamp-2' : ''}`}>{pick(alert, 'message')}</p>
        {pick(alert, 'expiresAt', 'expires_at') && <p className="mt-2 text-xs text-muted">Expires {formatDate(pick(alert, 'expiresAt', 'expires_at'))}</p>}
      </div>
    </div>
  </Card>;
}

function foodInventoryKey() { return 'prepnest-food-inventory-preview-v1'; }

const foodCatalog = {
  rice: { name: 'Rice', unit: 'kg', dailyUsePerPerson: 0.18, assumption: 'Approx. 0.18 kg dry rice/person/day (about 3 cooked cups).' },
  canned_food: { name: 'Canned food', unit: 'cans', dailyUsePerPerson: 1, assumption: 'Assumed use: 1 can/person/day.' },
  instant_noodles: { name: 'Instant noodles', unit: 'packs', dailyUsePerPerson: 1, assumption: 'Assumed use: 1 pack/person/day.' },
  ready_meal: { name: 'Ready-to-eat meal', unit: 'packs', dailyUsePerPerson: 1, assumption: 'Assumed use: 1 pack/person/day.' },
  custom: { name: 'Custom food', unit: '', dailyUsePerPerson: 1, assumption: 'Resident-set unit and daily use.' },
};

function readFoodInventory() {
  try {
    const saved = JSON.parse(localStorage.getItem(foodInventoryKey()) || 'null');
    if (!saved || !Array.isArray(saved.items)) return { members: 1, items: [], needsReentry: false };
    const compatible = saved.items.filter((item) => item.foodCode && item.unit && item.quantityAvailable !== undefined);
    return { members: saved.members || 1, items: compatible.map(normalizeFoodItem), needsReentry: compatible.length !== saved.items.length };
  } catch { return { members: 1, items: [], needsReentry: false }; }
}

function normalizeFoodItem(item) {
  const preset = foodCatalog[item.foodCode] || foodCatalog.custom;
  return {
    id: item.id || createFoodItemId(),
    foodCode: item.foodCode || 'custom',
    name: item.name || preset.name,
    unit: item.unit || preset.unit,
    quantityAvailable: Math.max(0, Number(item.quantityAvailable) || 0),
    dailyUsePerPerson: Number(item.dailyUsePerPerson) > 0 ? Number(item.dailyUsePerPerson) : preset.dailyUsePerPerson,
    expiresOn: item.expiresOn || null,
  };
}

const foodItemIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function serializeFoodStockItems(items) {
  return items.map((item) => ({
    id: foodItemIdPattern.test(item.id) ? item.id : createFoodItemId(),
    foodCode: item.foodCode,
    name: item.name.trim(),
    unit: item.unit.trim(),
    quantityAvailable: Number(item.quantityAvailable) || 0,
    dailyUsePerPerson: Number(item.dailyUsePerPerson),
    expiresOn: item.expiresOn || null,
  }));
}

function defaultStockChange(item) { return item.foodCode === 'rice' ? 0.5 : 1; }

function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getFoodItemDays(item, members) {
  const membersCount = Number(members);
  const rate = Number(item.dailyUsePerPerson);
  if (!Number.isFinite(membersCount) || membersCount <= 0 || !Number.isFinite(rate) || rate <= 0) return null;
  const stockDays = Math.max(0, Number(item.quantityAvailable) || 0) / (membersCount * rate);
  const today = localDateString();
  if (item.expiresOn && item.expiresOn < today) return 0;
  if (!item.expiresOn) return stockDays;
  const expiryStart = new Date(`${item.expiresOn}T00:00:00`);
  const todayStart = new Date(`${today}T00:00:00`);
  const expiryWindow = Math.max(1, Math.round((expiryStart.getTime() - todayStart.getTime()) / 86400000) + 1);
  return Math.min(stockDays, expiryWindow);
}

function getFoodItemDurationText(item, members) {
  if (getFoodExpiryState(item).expired) return 'Expired; excluded from the duration estimate.';
  const days = getFoodItemDays(item, members);
  if (days === null) return 'Set household size to estimate';
  const rawDays = Number(item.quantityAvailable) / (Number(members) * Number(item.dailyUsePerPerson));
  const arithmetic = `${item.quantityAvailable} ${item.unit} ÷ (${members} people × ${item.dailyUsePerPerson} ${item.unit}/person/day) = ${rawDays.toFixed(1)} days if served at this rate`;
  return days < rawDays ? `${arithmetic}. Expiry limits estimated availability to ${days.toFixed(1)} days.` : arithmetic;
}

function getFoodExpiryState(item) {
  const today = localDateString();
  const soonThrough = localDateString(new Date(new Date(`${today}T00:00:00`).getTime() + 7 * 86400000));
  return {
    expired: Boolean(item.expiresOn && item.expiresOn < today),
    useSoon: Boolean(item.expiresOn && item.expiresOn >= today && item.expiresOn <= soonThrough),
  };
}

function sortFoodStock(items, members) {
  return [...items].sort((a, b) => {
    const expiryOrder = (a.expiresOn || '9999-12-31').localeCompare(b.expiresOn || '9999-12-31');
    if (expiryOrder) return expiryOrder;
    const aDays = getFoodItemDays(a, members) ?? Number.POSITIVE_INFINITY;
    const bDays = getFoodItemDays(b, members) ?? Number.POSITIVE_INFINITY;
    return aDays - bDays;
  });
}

function FoodRateNote({ item }) {
  const preset = foodCatalog[item.foodCode] || foodCatalog.custom;
  const isOverride = item.foodCode !== 'custom' && Number(item.dailyUsePerPerson) !== preset.dailyUsePerPerson;
  if (item.foodCode === 'rice') return <p className="text-xs leading-5 text-muted">Default: approx. 0.18 kg dry rice/person/day (about 3 cooked cups). <a href="https://www.fnri.dost.gov.ph/images/sources/PinggangPinoy-Adult.pdf" target="_blank" rel="noreferrer" className="font-semibold text-primary underline">FNRI Pinggang Pinoy</a> · <a href="https://foodbuyingguide.fns.usda.gov/AltText/AppendixB_Example9_Cereal_Rice" target="_blank" rel="noreferrer" className="font-semibold text-primary underline">USDA rice yield</a>. {isOverride ? `Current override: ${item.dailyUsePerPerson} ${item.unit}/person/day.` : 'Example only, not a nutrition recommendation.'}</p>;
  const text = item.foodCode === 'custom' ? `Resident-set estimate: ${item.dailyUsePerPerson} ${item.unit}/person/day.` : `${preset.assumption} Example only, not a nutrition recommendation.`;
  return <p className="text-xs leading-5 text-muted">{text}{isOverride ? ` Current override: ${item.dailyUsePerPerson} ${item.unit}/person/day.` : ''}</p>;
}

function createFoodItemId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16); });
}

const pagasaRegions = [
  { value: 'nlprsd', label: 'North Luzon' },
  { value: 'ncrprsd', label: 'Metro Manila' },
  { value: 'slprsd', label: 'South Luzon' },
  { value: 'visprsd', label: 'Visayas' },
  { value: 'minprsd', label: 'Mindanao' },
];

function useOfficialWarnings(token) {
  const [region, setRegion] = useState(() => { try { return localStorage.getItem('prepnest-pagasa-region-v1') || ''; } catch { return ''; } });
  const [state, setState] = useState({ loading: true, error: '', warning: null });
  const load = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: '' }));
    try { setState({ loading: false, error: '', warning: await api.getOfficialWarnings(token, region) }); }
    catch (error) { setState({ loading: false, error: getErrorMessage(error), warning: null }); }
  }, [token, region]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { window.addEventListener('online', load); return () => window.removeEventListener('online', load); }, [load]);
  const chooseRegion = (value) => { setRegion(value); try { localStorage.setItem('prepnest-pagasa-region-v1', value); } catch {} };
  return { ...state, region, chooseRegion, reload: load };
}

function OfficialWarningsCard({ state }) {
  const warning = state.warning;
  const cached = Boolean(warning?._offlineCached);
  const status = warning?.status;
  const tone = status === 'bulletin_available' ? 'warning' : status === 'no_active_cyclone' ? 'info' : 'warning';
  const title = state.loading ? 'Checking PAGASA status…'
    : state.error || status === 'unavailable' ? 'PAGASA status unavailable'
      : status === 'bulletin_available' ? 'PAGASA bulletin available'
        : status === 'no_active_cyclone' ? 'No active cyclone bulletin in the national check'
          : 'PAGASA status unavailable';
  return <Card className="p-4 sm:p-5">
      <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-blue-50 text-primary"><ShieldCheck className="size-5" aria-hidden="true" /></span><div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2"><h2 id="official-warnings-heading" className="font-semibold text-navy">Cyclone bulletin · {warning?.source || 'PAGASA'}</h2><Badge tone={state.loading ? 'info' : tone}>{state.loading ? 'Checking' : cached ? 'Saved copy' : status === 'bulletin_available' ? 'Bulletin available' : status === 'no_active_cyclone' ? 'National check' : 'Unavailable'}</Badge></div>
      {cached && <p className="mt-2 text-sm font-semibold text-amber-900" role="status">Offline copy saved {formatDate(warning._cachedAt)}. It may be outdated; reconnect for the latest bulletin.</p>}
      <p className="mt-2 text-sm font-semibold text-slate-800" role={state.error || status === 'unavailable' ? 'alert' : 'status'}>{title}</p>
      {warning?.headline && <p className="mt-1 text-sm leading-6 text-slate-700">{warning.headline}</p>}
      {state.error && <p className="mt-1 text-sm text-slate-700">{state.error}</p>}
      {warning?.error && <p className="mt-1 text-sm text-slate-700">{warning.error}</p>}
      <p className="mt-2 text-xs leading-5 text-muted">National cyclone-bulletin status only. It does not verify your selected household area, cover every hazard alert, or mean your area is safe.</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">{warning?.issuedAt && <span>Issued {formatDate(warning.issuedAt)}</span>}{warning?.checkedAt && <span>Checked {formatDate(warning.checkedAt)}</span>}</div>
      <div className="mt-3 flex flex-wrap items-center gap-3"><a href={warning?.sourceUrl || 'https://pagasa.dost.gov.ph/'} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline underline-offset-4">Open PAGASA bulletin <ExternalLink className="size-4" aria-hidden="true" /></a>{!state.loading && (state.error || status === 'unavailable') && <Button variant="secondary" onClick={state.reload}><RefreshCw className="size-4" aria-hidden="true" />Retry check</Button>}</div>
      <div className="mt-4 border-t border-line pt-3">
        <Field label="Regional PAGASA bulletin" htmlFor="pagasa-region" hint="Choose a broad region only; this does not match a municipality."><select id="pagasa-region" className={inputClass} value={state.region} onChange={(event) => state.chooseRegion(event.target.value)}><option value="">National bulletin only</option>{pagasaRegions.map((region) => <option key={region.value} value={region.value}>{region.label}</option>)}</select></Field>
        {state.region && !warning?.regional && !state.loading && <p className="mt-3 text-sm text-muted">Regional status is unavailable for the selected broad region.</p>}
        {warning?.regional && <div className="mt-3 rounded-card bg-slate-50 p-3"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-navy">{warning.regional.label || 'Regional update'}</p><Badge tone={warning.regional.status === 'warning_available' || warning.regional.status === 'review_official' ? 'warning' : warning.regional.status === 'no_active_warning' ? 'info' : 'neutral'}>{warning.regional.status === 'warning_available' ? 'Review warning' : warning.regional.status === 'review_official' ? 'Review official page' : warning.regional.status === 'no_active_warning' ? 'No active warning listed' : 'Unavailable'}</Badge></div>{warning.regional.headline && <p className="mt-2 text-sm leading-6 text-slate-700">{warning.regional.headline}</p>}{warning.regional.issuedAt && <p className="mt-1 text-xs text-muted">Regional forecast issued {warning.regional.issuedAt}</p>}<p className="mt-1 text-xs text-muted">Regional context only; this does not verify municipality-level conditions or establish safety.</p><a href={warning.regional.sourceUrl || warning?.sourceUrl || 'https://pagasa.dost.gov.ph/'} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-primary underline">Open regional bulletin <ExternalLink className="size-4" aria-hidden="true" /></a></div>}
      </div>
    </div></div>
  </Card>;
}

function ForecastSections({ onNavigate }) {
  const warningState = useOfficialWarnings();
  const sampleDays = [
    { day: 'Day 1', conditions: 'Showers', high: '29°', low: '24°', rain: '60%' },
    { day: 'Day 2', conditions: 'Rain', high: '28°', low: '23°', rain: '75%' },
    { day: 'Day 3', conditions: 'Cloudy', high: '30°', low: '24°', rain: '35%' },
  ];

  return <div className="space-y-6">
    <PageMessage tone="warning"><strong>Forecast preview data only.</strong> Forecast values below are illustrative, not current or location-specific. See the separate live PAGASA bulletin status below.</PageMessage>

    <section id="official-warnings" aria-labelledby="official-warnings-heading">
      <SectionHeading title="Official warnings" />
      <OfficialWarningsCard state={warningState} />
    </section>

    <section id="forecast" aria-labelledby="forecast-heading">
      <SectionHeading title="Three-day forecast" />
      <Card className="overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white px-4 py-4 sm:px-5"><div><h2 id="forecast-heading" className="font-semibold text-navy">Sample area · Philippines</h2><p className="mt-1 text-sm text-muted">Example forecast values, not a current forecast</p></div><Badge tone="info">Illustrative data</Badge></div>
        <ul className="divide-y divide-line" aria-label="Illustrative three-day forecast">{sampleDays.map((item) => <li key={item.day} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[1fr_1.2fr_0.6fr_0.6fr] sm:px-5"><span className="font-semibold text-navy">{item.day}</span><span className="row-span-2 flex items-center gap-2 text-sm text-slate-700 sm:row-span-1"><CloudRain className="size-4 text-primary" aria-hidden="true" />{item.conditions}</span><span className="justify-self-end text-sm font-medium text-slate-700 sm:justify-self-start"><span className="sr-only">High </span>{item.high} <span className="text-muted">/ {item.low}</span></span><span className="justify-self-end text-sm text-muted sm:justify-self-start">Rain {item.rain}</span></li>)}</ul>
        <p className="border-t border-line bg-slate-50 px-4 py-3 text-xs leading-5 text-muted sm:px-5">A connected forecast will show its agency, issue time, local validity, and uncertainty. Later forecast periods are less certain.</p>
      </Card>
    </section>

    <section id="typhoon" aria-labelledby="typhoon-heading">
      <SectionHeading title="Typhoon information" />
      <Card className="p-4 sm:p-5"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-blue-50 text-primary"><Wind className="size-5" aria-hidden="true" /></span><div><div className="flex flex-wrap items-center gap-2"><h2 id="typhoon-heading" className="font-semibold text-navy">Official track and wind signals</h2><Badge>Connection planned</Badge></div><p className="mt-1 text-sm leading-6 text-slate-700">A live version can show PAGASA’s published track and uncertainty area. No storm track is loaded in this preview. Wind signals and rainfall warnings will be shown separately.</p></div></div></Card>
    </section>

    <section id="outlook" aria-labelledby="outlook-heading">
      <SectionHeading title="Local preparedness outlook" />
      <Card className="border-amber-200 bg-amber-50/70 p-4 sm:p-5"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-amber-800"><AlertTriangle className="size-5" aria-hidden="true" /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 id="outlook-heading" className="font-semibold text-navy">Example: review your flood plan</h2><Badge tone="warning">PrepNest estimate · sample</Badge></div><p className="mt-2 text-sm leading-6 text-slate-700">Example rule: sample rain conditions plus sample flood exposure would prompt a household to review its plan. This is not an official warning or evacuation order.</p><div className="mt-3 flex flex-wrap gap-2 text-xs font-medium text-amber-950"><span className="rounded-full bg-white px-3 py-1.5">Input: sample rainfall</span><span className="rounded-full bg-white px-3 py-1.5">Input: sample exposure</span><span className="rounded-full bg-white px-3 py-1.5">No live risk score</span></div><Button className="mt-4" onClick={() => onNavigate?.('checklist')}><ClipboardList className="size-4" aria-hidden="true" />Open food inventory</Button></div></div></Card>
    </section>

    <section id="sources" aria-labelledby="sources-heading" className="pb-2">
      <SectionHeading title="Trusted sources" />
      <Card className="p-4 sm:p-5"><h2 id="sources-heading" className="font-semibold text-navy">Check current agency information</h2><p className="mt-1 text-sm leading-6 text-slate-700">The cyclone status above is live and national; the forecast values remain illustrative. Check official sources for current local conditions and instructions.</p><div className="mt-3 flex flex-wrap gap-4"><a href="https://pagasa.dost.gov.ph/" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline underline-offset-4">PAGASA <ExternalLink className="size-4" aria-hidden="true" /></a><a href="https://www.phivolcs.dost.gov.ph/" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline underline-offset-4">PHIVOLCS <ExternalLink className="size-4" aria-hidden="true" /></a></div></Card>
    </section>
  </div>;
}

export function ForecastPage({ onNavigate }) {
  return <><PageHeading title="Forecast and local outlook" description="Official information first, with any PrepNest estimate clearly separated." action={<Button variant="secondary" onClick={() => onNavigate('checklist')}><ClipboardList className="size-4" aria-hidden="true" />My plan</Button>} /><ForecastSections onNavigate={onNavigate} /></>;
}

export function PublicForecastPreview({ onClose }) {
  const [guestSize, setGuestSize] = useState(() => {
    try { return Math.min(30, Math.max(1, Number(localStorage.getItem('prepnest-preview-household-size-v1')) || 1)); }
    catch { return 1; }
  });
  const navItems = [
    { href: '#top', label: 'Home', icon: Home },
    { href: '#forecast', label: 'Forecast', icon: CloudSun },
    { href: '#my-plan', label: 'My plan', icon: ClipboardList },
    { href: '#official-warnings', label: 'Warnings', icon: ShieldCheck },
  ];
  return <div className="min-h-screen bg-canvas text-ink" id="top">
    <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur-sm"><div className="mx-auto flex min-h-16 max-w-[1040px] items-center justify-between gap-3 px-4 sm:px-6"><a href="#top" className="inline-flex items-center gap-2.5 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-teal"><span className="grid size-9 place-items-center rounded-[9px] bg-primary text-white"><Home className="size-[19px]" aria-hidden="true" /></span><span className="text-lg font-bold text-navy">PrepNest</span></a><span className="hidden rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 sm:inline">Interactive preview · sample data</span><Button variant="secondary" className="min-h-10 px-3" onClick={onClose}>Sign in</Button></div></header>
    <main className="mx-auto max-w-[1040px] px-4 pb-28 pt-6 sm:px-6 sm:pb-10 sm:pt-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-semibold text-primary">Sample area · Philippines</p><h1 className="mt-1 text-[28px] font-bold leading-tight tracking-[-0.035em] text-navy sm:text-3xl">Your area, ready for what’s next</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Explore the resident flow: official forecasts, a separate preparedness outlook, and a food plan you control.</p></div><Badge tone="warning">No live weather data</Badge></div>
      <ForecastSections onNavigate={() => document.getElementById('my-plan')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })} />
      <section id="my-plan" className="mt-7 scroll-mt-24"><PageMessage tone="info"><strong>Guest preview.</strong> Any inventory you enter stays in this browser and is not synced. <Button className="ml-2" onClick={onClose}>Sign in to save your inventory</Button></PageMessage><div className="mt-4"><PersonalFoodPlan householdSize={guestSize} onGuestSizeChange={(value) => { const next = Math.min(30, Math.max(1, Number(value) || 1)); setGuestSize(next); try { localStorage.setItem('prepnest-preview-household-size-v1', String(next)); } catch {} }} /></div></section>
      <p className="mt-6 text-center text-xs leading-5 text-muted">Your guest inventory stays in this browser. It does not sync to an account.</p>
    </main>
    <nav className="fixed inset-x-0 bottom-0 z-40 grid min-h-[70px] grid-cols-4 border-t border-line bg-white px-2 pb-[calc(6px+env(safe-area-inset-bottom))] pt-2 shadow-[0_-4px_14px_rgba(23,32,51,0.05)] sm:hidden" aria-label="Preview navigation">{navItems.map(({ href, label, icon: Icon }) => <a key={href} href={href} className="flex min-h-11 flex-col items-center justify-center gap-1 rounded text-[11px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-primary"><Icon className="size-5" aria-hidden="true" /><span>{label}</span></a>)}</nav>
  </div>;
}

export function ResidentHome({ token, user, onNavigate }) {
  const [state, setState] = useState({ loading: true, error: '', household: null });
  const [inventory, setInventory] = useState({ loading: true, error: '', data: null });
  const warningState = useOfficialWarnings(token);
  const load = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: '' }));
    try {
      const household = await api.getHousehold(token);
      setState({ loading: false, error: '', household });
    } catch (error) {
      setState((current) => ({ ...current, loading: false, error: getErrorMessage(error) }));
    }
  }, [token]);
  useEffect(() => { load(); }, [load]);
  const loadInventory = useCallback(async () => {
    setInventory((current) => ({ ...current, loading: true, error: '' }));
    try {
      const data = await api.getFoodStock(token);
      setInventory({ loading: false, error: '', data });
    } catch (error) { setInventory({ loading: false, error: getErrorMessage(error), data: null }); }
  }, [token]);
  useEffect(() => { loadInventory(); }, [loadInventory]);
  const stockMembers = Number(inventory.data?.members) || 0;
  const stockItems = inventory.data && Array.isArray(inventory.data.items) ? sortFoodStock(inventory.data.items.filter((item) => item.foodCode && item.unit && item.quantityAvailable !== undefined).map(normalizeFoodItem), stockMembers) : [];

  return <>
    <PageHeading title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, ${user.name.split(' ')[0]}`} description="Official weather information and your household plan in one place." action={<Button variant="secondary" onClick={() => onNavigate('household')}><Users className="size-4" aria-hidden="true" />Household profile</Button>} />
    {state.error && <ErrorState message={state.error} onRetry={load} />}
    {state.loading ? <LoadingState label="Loading your household information" /> : !state.error && <div className="space-y-7">
      {!state.household?.profile_complete && <PageMessage tone="warning"><strong>Finish your household profile.</strong> Add household size and area to personalize your plan. <button type="button" className="ml-2 inline-flex min-h-10 items-center gap-1 font-bold text-navy underline" onClick={() => onNavigate('household')}>Set it up <ArrowRight className="size-4" /></button></PageMessage>}

      <section aria-labelledby="home-forecast-heading"><SectionHeading title="Weather and local outlook" action={<button type="button" onClick={() => onNavigate('forecast')} className="inline-flex min-h-10 shrink-0 items-center gap-1 whitespace-nowrap text-sm font-semibold text-primary hover:underline">Open forecast <ArrowRight className="size-4" aria-hidden="true" /></button>} />
        <div className="space-y-3"><OfficialWarningsCard state={warningState} /><Card className="p-4 sm:p-5"><div className="flex flex-wrap items-center gap-2"><Badge tone="warning">Illustrative forecast</Badge><span className="text-xs text-muted">Not current or location-specific</span></div><h2 id="home-forecast-heading" className="mt-3 font-semibold text-navy">Three-day forecast preview</h2><p className="mt-1 text-sm leading-6 text-slate-700">Sample values are separate from official warnings. Open the forecast page for the complete preview and PAGASA source link.</p><Button className="mt-4" onClick={() => onNavigate('forecast')}><CloudSun className="size-4" aria-hidden="true" />View forecast preview</Button></Card></div>
      </section>

      <section aria-labelledby="home-plan-heading"><SectionHeading title="Food inventory" action={<button type="button" onClick={() => onNavigate('checklist')} className="inline-flex min-h-10 shrink-0 items-center gap-1 whitespace-nowrap text-sm font-semibold text-primary hover:underline">Open inventory <ArrowRight className="size-4" aria-hidden="true" /></button>} />
        <Card className="p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="home-plan-heading" className="font-semibold text-navy">Item-by-item stock estimates</h2><p className="mt-1 text-sm leading-6 text-slate-700">Each estimate is for that food alone, if served at its listed daily rate. It does not measure nutritional adequacy.</p></div><Button onClick={() => onNavigate('checklist')}><ClipboardList className="size-4" aria-hidden="true" />Manage food stock</Button></div>{inventory.loading ? <p className="mt-3 text-sm text-muted" role="status">Loading your food stock…</p> : inventory.error ? <p className="mt-3 text-sm text-danger" role="alert">Could not load your food stock: {inventory.error}</p> : stockItems.length ? <ul className="mt-3 divide-y divide-line">{stockItems.map((item) => { const expiry = getFoodExpiryState(item); return <li key={item.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3"><div><p className="font-medium text-navy">{item.name} <span className="font-normal text-muted">· {item.quantityAvailable} {item.unit}</span></p><p className="text-sm font-semibold tabular-nums text-navy">{getFoodItemDays(item, stockMembers)?.toFixed(1) ?? '—'} days estimated</p><p className="text-xs text-muted">If served at the assumed daily rate · {stockMembers} {stockMembers === 1 ? 'person' : 'people'}</p></div><div className="flex items-center gap-2">{expiry.expired ? <Badge tone="danger">Expired · excluded</Badge> : expiry.useSoon ? <Badge tone="warning">Use soon</Badge> : item.expiresOn ? <Badge tone="success">In date</Badge> : null}</div></li>; })}</ul> : !inventory.error && !inventory.loading ? <p className="mt-3 rounded-card bg-slate-50 p-3 text-sm text-slate-700">No food items recorded yet. Add stock to see a separate estimate for each item.</p> : null}<div className="mt-3 flex flex-wrap gap-2"><Button variant="secondary" onClick={() => onNavigate('household')}><Users className="size-4" aria-hidden="true" />Household profile</Button></div></Card>
      </section>

      <section><SectionHeading title="Useful next steps" /><div className="grid gap-2 sm:grid-cols-2"><ActionRow icon={ClipboardList} label="Update my food and supply plan" onClick={() => onNavigate('checklist')} /><ActionRow icon={LifeBuoy} label="Find official help and information" onClick={() => onNavigate('help')} /></div></section>
    </div>}
  </>;
}

function ActionRow({ icon: Icon, label, onClick }) {
  return <button type="button" onClick={onClick} className="flex min-h-[56px] w-full items-center gap-3 rounded-card border border-line bg-white px-3 text-left text-sm font-semibold text-navy shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-50"><span className="grid size-9 place-items-center rounded-full bg-blue-50 text-primary"><Icon className="size-5" aria-hidden="true" /></span><span className="flex-1">{label}</span><ArrowRight className="size-4 text-muted" aria-hidden="true" /></button>;
}

export function AlertsPage({ token }) {
  const [state, setState] = useState({ loading: true, error: '', alerts: [] });
  const load = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: '' }));
    try { const alerts = await api.getAlerts(token); setState({ loading: false, error: '', alerts: Array.isArray(alerts) ? alerts : [] }); }
    catch (error) { setState({ loading: false, error: getErrorMessage(error), alerts: [] }); }
  }, [token]);
  useEffect(() => { load(); }, [load]);
  return <><PageHeading title="Area alerts" description="Current alerts for your community." />{state.error ? <ErrorState message={state.error} onRetry={load} /> : state.loading ? <LoadingState label="Loading area alerts" /> : state.alerts.length ? <div className="grid gap-3">{state.alerts.map((alert) => <AlertCard key={pick(alert, 'id')} alert={alert} />)}</div> : <EmptyState title="No active alerts" icon={Bell}>When an administrator posts an active alert for your area, it will appear here.</EmptyState>}</>;
}

export function ChecklistPage({ token, onNavigate }) {
  const [householdState, setHouseholdState] = useState({ loading: true, error: '', household: null });
  const loadHousehold = useCallback(async () => {
    setHouseholdState({ loading: true, error: '', household: null });
    try { setHouseholdState({ loading: false, error: '', household: await api.getHousehold(token) }); }
    catch (error) { setHouseholdState({ loading: false, error: getErrorMessage(error), household: null }); }
  }, [token]);
  useEffect(() => {
    loadHousehold();
  }, [loadHousehold]);
  const household = householdState.household;
  const members = Number(household?.members) || 0;
  const notes = pick(household, 'medicalNotes', 'medical_notes');
  return <><PageHeading title="Food inventory" description="Track each food in its own unit and see its estimated duration at a stated daily-use rate." action={<Button variant="secondary" onClick={() => onNavigate('household')}><Users className="size-4" aria-hidden="true" />Household profile</Button>} />
    {householdState.error && <ErrorState message={householdState.error} onRetry={loadHousehold} />}
    {!householdState.loading && household && <PersonalFoodPlan token={token} household={household} />}
    {!householdState.loading && household && <div className="mt-5"><PageMessage tone="info"><strong>Household planning reminder:</strong> {members} {members === 1 ? 'person' : 'people'} · {Number(household.children) || 0} {Number(household.children) === 1 ? 'child' : 'children'} · {Number(household.elderly) || 0} older {Number(household.elderly) === 1 ? 'adult' : 'adults'}. Consider individual needs when estimating food. These details do not change the estimate automatically.{notes ? ` Notes: ${notes}` : ''}</PageMessage></div>}
    {householdState.loading && <LoadingState label="Loading household details" />}
  </>;
}

function PersonalFoodPlan({ token, household, householdSize = 1, onGuestSizeChange }) {
  const accountPlan = Boolean(token);
  const [inventory, setInventory] = useState(() => accountPlan ? { members: household?.members, items: [] } : readFoodInventory());
  const { items } = inventory;
  const [loadState, setLoadState] = useState(accountPlan ? 'loading' : 'ready');
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState({ foodCode: 'rice', name: foodCatalog.rice.name, unit: foodCatalog.rice.unit, dailyUsePerPerson: foodCatalog.rice.dailyUsePerPerson, quantityAvailable: '', expiresOn: '' });
  const [quickAmounts, setQuickAmounts] = useState({});
  const [quickActionState, setQuickActionState] = useState({});
  const [saveState, setSaveState] = useState(accountPlan ? 'Loading your saved inventory.' : 'Saved on this device');
  const members = accountPlan ? Number(inventory.members ?? household?.members) || 0 : Number(householdSize) || 0;
  const sortedItems = sortFoodStock(items, members);
  const quickBusy = Object.values(quickActionState).some((action) => action.status === 'saving');
  const inventoryBusy = quickBusy || saveState === 'Saving to your account…';
  const hasUnsavedChanges = accountPlan && ['Unsaved changes', 'Inventory not saved.', 'Could not save your inventory.', 'Unsaved food-stock change.', 'Saving to your account…'].includes(saveState);

  useEffect(() => {
    const update = () => { if (!getSyncState().pending) setSaveState((current) => current === 'Saved on device; waiting to sync.' ? 'Inventory synced to your account.' : current); };
    window.addEventListener('prepnest-sync', update);
    return () => window.removeEventListener('prepnest-sync', update);
  }, []);

  const loadPlan = useCallback(async () => {
    if (!accountPlan) { setInventory(readFoodInventory()); return; }
    setLoadState('loading'); setLoadError(''); setSaveError('');
    try {
      const data = await api.getFoodStock(token);
      const rows = Array.isArray(data?.items) ? data.items : [];
      const compatible = rows.filter((item) => item.foodCode && item.unit && item.quantityAvailable !== undefined);
      setInventory({ members: data?.members, items: compatible.map(normalizeFoodItem), needsReentry: compatible.length !== rows.length });
      setLoadState('ready'); setSaveState('Loaded from your account. Save changes to update your inventory.');
    } catch (error) { setLoadError(getErrorMessage(error)); setLoadState('error'); }
  }, [accountPlan, token]);
  useEffect(() => { loadPlan(); }, [loadPlan]);

  const commit = (next) => {
    setInventory(next);
    if (!accountPlan) {
      try { localStorage.setItem(foodInventoryKey(), JSON.stringify(next)); setSaveState('Saved on this device'); }
      catch { setSaveState('Changes are available for this visit only'); }
    } else {
      setSaveState('Unsaved changes');
    }
  };
  const updateItem = (id, field, value) => {
    setQuickActionState((current) => { const next = { ...current }; delete next[id]; return next; });
    commit({ ...inventory, items: items.map((item) => item.id === id ? { ...item, [field]: value } : item) });
  };
  const addItem = (event) => {
    event.preventDefault();
    const name = draft.name.trim();
    const preset = foodCatalog[draft.foodCode] || foodCatalog.custom;
    const unit = String(draft.unit || '').trim();
    const dailyUsePerPerson = Number(draft.dailyUsePerPerson);
    if (!name || !unit || !Number.isFinite(dailyUsePerPerson) || dailyUsePerPerson <= 0) return;
    const id = createFoodItemId();
    commit({ ...inventory, items: [...items, normalizeFoodItem({ id, foodCode: draft.foodCode, name, unit, dailyUsePerPerson, quantityAvailable: draft.quantityAvailable, expiresOn: draft.expiresOn || null })] });
    setDraft({ foodCode: 'rice', name: foodCatalog.rice.name, unit: foodCatalog.rice.unit, dailyUsePerPerson: foodCatalog.rice.dailyUsePerPerson, quantityAvailable: '', expiresOn: '' });
    setAddOpen(false);
  };
  const removeItem = (id) => {
    setQuickActionState((current) => { const next = { ...current }; delete next[id]; return next; });
    commit({ ...inventory, items: items.filter((item) => item.id !== id) });
  };
  const saveQuickChange = async (id, nextItems) => {
    const payloadItems = serializeFoodStockItems(nextItems);
    commit({ ...inventory, items: payloadItems });
    if (!accountPlan) {
      setQuickActionState((current) => ({ ...current, [id]: { status: 'saved', message: 'Updated on this device.' } }));
      return;
    }
    setQuickActionState((current) => ({ ...current, [id]: { status: 'saving', nextItems: payloadItems } }));
    try {
      const saved = await api.saveFoodStock(token, { items: payloadItems });
      setInventory((current) => ({ ...current, members: saved?.members ?? current.members, items: Array.isArray(saved?.items) ? saved.items.map(normalizeFoodItem) : payloadItems.map(normalizeFoodItem), needsReentry: false }));
      setSaveState(getSyncState().pending ? 'Saved on device; waiting to sync.' : 'Food stock updated.');
      setQuickActionState((current) => ({ ...current, [id]: { status: 'saved', message: getSyncState().pending ? 'Saved on device; waiting to sync.' : 'Saved to your account.' } }));
    } catch (error) {
      setInventory((current) => ({ ...current, items: payloadItems.map(normalizeFoodItem) }));
      setSaveState('Unsaved food-stock change.');
      setQuickActionState((current) => ({ ...current, [id]: { status: 'error', error: getErrorMessage(error), nextItems: payloadItems } }));
    }
  };
  const changeFoodStock = async (item, action) => {
    const amount = Number(quickAmounts[item.id] ?? defaultStockChange(item));
    if (!Number.isFinite(amount) || amount <= 0) {
      setQuickActionState((current) => ({ ...current, [item.id]: { status: 'error', error: `Enter an amount greater than zero ${item.unit}.` } }));
      return;
    }
    if (action === 'bought' && getFoodExpiryState(item).expired) {
      setQuickActionState((current) => ({ ...current, [item.id]: { status: 'error', error: 'Update this item’s expiry date before adding a new purchase.' } }));
      return;
    }
    const nextItems = items.map((row) => row.id === item.id ? {
      ...row,
      quantityAvailable: Math.max(0, Number(row.quantityAvailable || 0) + (action === 'bought' ? amount : -amount)),
    } : row);
    await saveQuickChange(item.id, nextItems);
  };
  const saveInventory = async () => {
    setSaveState('Saving to your account…'); setSaveError('');
    if (items.some((item) => !item.name.trim() || !item.unit.trim() || !Number.isFinite(Number(item.dailyUsePerPerson)) || Number(item.dailyUsePerPerson) <= 0 || !Number.isFinite(Number(item.quantityAvailable)) || Number(item.quantityAvailable) < 0)) {
      setSaveError('Each food needs a name, unit, daily-use estimate above zero, and stock amount of zero or more.');
      setSaveState('Inventory not saved.');
      return;
    }
    const payloadItems = serializeFoodStockItems(items);
    const payload = { items: payloadItems };
    setInventory({ ...inventory, items: payloadItems });
    try {
      const saved = await api.saveFoodStock(token, payload);
      if (Array.isArray(saved?.items)) setInventory({ ...inventory, members: saved.members ?? inventory.members, items: saved.items.map(normalizeFoodItem), needsReentry: false });
      setSaveState(getSyncState().pending ? 'Saved on device; waiting to sync.' : 'Inventory saved to your account.');
    } catch (error) { setSaveState('Could not save your inventory.'); setSaveError(getErrorMessage(error)); }
  };

  return <div className="food-plan space-y-4" data-dirty={hasUnsavedChanges ? 'true' : undefined}>
    {onGuestSizeChange && <Field label="People in this preview" htmlFor="preview-household-size" hint="1–30 people"><input id="preview-household-size" className={inputClass} type="number" min="1" max="30" value={householdSize} onChange={(event) => onGuestSizeChange(event.target.value)} /></Field>}
    {loadError && <ErrorState message={loadError} onRetry={loadPlan} />}
    {saveError && <PageMessage tone="danger">{saveError}</PageMessage>}
    {accountPlan && loadState === 'ready' && inventory.needsReentry && <PageMessage tone="warning">Some earlier meal-portion entries could not be carried into this unit-based inventory. Re-enter those amounts in kg, cans, packs, or a custom unit; they cannot be converted safely.</PageMessage>}
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted" role="status">{accountPlan ? 'Add food to your account inventory, then save.' : `${saveState}. This preview stays in this browser.`}</p><Button onClick={() => { setAddOpen((open) => !open); if (!addOpen) setTimeout(() => document.getElementById('food-add-form')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 0); }} disabled={accountPlan && loadState !== 'ready'}><Plus className="size-4" aria-hidden="true" />{addOpen ? 'Close form' : 'Add food'}</Button></div>
    {accountPlan && <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-white p-3"><p className="text-sm text-muted" role="status">{saveState}</p><div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => { if (hasUnsavedChanges && !window.confirm('Reload and discard your unsaved food changes?')) return; loadPlan(); }} disabled={loadState === 'loading' || inventoryBusy}>Reload</Button><Button onClick={saveInventory} disabled={loadState !== 'ready' || inventoryBusy}><Check className="size-4" aria-hidden="true" />Save inventory</Button></div></div>}
    <p className="text-sm leading-6 text-muted">Estimates are per food, based on its daily-use rate and your household size. They do not measure nutritional adequacy.</p>
    {accountPlan && loadState === 'ready' && items.length === 0 && !inventory.needsReentry && <PageMessage tone="info">No food recorded yet. Add your first item to see how long it may last.</PageMessage>}
    {accountPlan && loadState === 'loading' && <LoadingState label="Loading your saved food inventory" />}
    {(!accountPlan || loadState === 'ready') && <>
    {addOpen && <Card id="food-add-form" className="scroll-mt-20 p-4 sm:p-5"><form className="grid gap-3 sm:grid-cols-2" onSubmit={addItem}><Field label="Food type" htmlFor="inventory-food-code" required><select id="inventory-food-code" className={inputClass} value={draft.foodCode} onChange={(event) => { const foodCode = event.target.value; const preset = foodCatalog[foodCode]; setDraft((current) => ({ ...current, foodCode, name: foodCode === 'custom' ? '' : preset.name, unit: preset.unit, dailyUsePerPerson: preset.dailyUsePerPerson })); }}>{Object.entries(foodCatalog).map(([code, item]) => <option key={code} value={code}>{item.name}</option>)}</select></Field><Field label={`Amount available (${draft.unit || 'unit'})`} htmlFor="inventory-item-count" required><input id="inventory-item-count" className={inputClass} type="number" min="0" step="any" value={draft.quantityAvailable} onChange={(event) => setDraft((current) => ({ ...current, quantityAvailable: event.target.value }))} required /></Field><Field label="Expiry date (optional)" htmlFor="inventory-item-expiry"><input id="inventory-item-expiry" className={inputClass} type="date" value={draft.expiresOn} onChange={(event) => setDraft((current) => ({ ...current, expiresOn: event.target.value }))} /></Field>{draft.foodCode === 'custom' ? <><Field label="Food name" htmlFor="inventory-item-name" required><input id="inventory-item-name" className={inputClass} maxLength="80" value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} required /></Field><Field label="Unit" htmlFor="inventory-item-unit" required><input id="inventory-item-unit" className={inputClass} maxLength="20" value={draft.unit} onChange={(event) => setDraft((current) => ({ ...current, unit: event.target.value }))} required /></Field><Field label="Daily use per person" htmlFor="inventory-item-rate" hint="Choose the assumed amount in your selected unit."><input id="inventory-item-rate" className={inputClass} type="number" min="0.01" step="any" value={draft.dailyUsePerPerson} onChange={(event) => setDraft((current) => ({ ...current, dailyUsePerPerson: event.target.value }))} required /></Field></> : <p className="self-end rounded-card bg-slate-50 p-3 text-sm leading-5 text-slate-700">{foodCatalog[draft.foodCode].assumption} This is an example, not a nutrition recommendation.</p>}<Button type="submit" disabled={inventoryBusy} className="sm:col-span-2 sm:justify-self-end"><Plus className="size-4" aria-hidden="true" />Add food</Button></form></Card>}
    {items.some((item) => getFoodExpiryState(item).useSoon) && <Card className="border-amber-300 bg-amber-50 p-4"><h2 className="font-semibold text-amber-950">Use first · expiring within 7 days</h2><ul className="mt-2 divide-y divide-amber-200">{sortFoodStock(items.filter((item) => getFoodExpiryState(item).useSoon), members).map((item) => <li key={item.id} className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm text-amber-950"><span className="font-medium">{item.name} · {item.quantityAvailable} {item.unit}</span><span>Expires {item.expiresOn}</span></li>)}</ul></Card>}
    {items.length ? <div className="space-y-3">{sortedItems.map((item) => {
      const days = getFoodItemDays(item, members);
      const expiry = getFoodExpiryState(item);
      const action = quickActionState[item.id];
      return <Card key={item.id} className="p-4 sm:p-5"><div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_44px] sm:items-end"><div className="sm:col-span-3"><h2 className="font-semibold text-navy">{item.name}</h2><p className="mt-1 text-sm text-muted">Estimated duration for {members} {members === 1 ? 'person' : 'people'}</p><p className="mt-1 text-2xl font-bold tabular-nums text-navy">{days === null ? 'Set household size' : `${days.toFixed(1)} days`}</p><details className="mt-2 text-sm text-muted"><summary className="min-h-10 cursor-pointer py-2 font-semibold text-primary">How this was estimated</summary><p className="leading-6">{getFoodItemDurationText(item, members)}</p><FoodRateNote item={item} /></details></div><Field label={`Amount (${item.unit})`} htmlFor={`inventory-count-${item.id}`}><input id={`inventory-count-${item.id}`} className={inputClass} type="number" min="0" step="any" value={item.quantityAvailable} disabled={quickBusy} onChange={(event) => updateItem(item.id, 'quantityAvailable', event.target.value)} /></Field><Field label="Expiry date (optional)" htmlFor={`inventory-expiry-${item.id}`}><input id={`inventory-expiry-${item.id}`} className={inputClass} type="date" value={item.expiresOn || ''} disabled={quickBusy} onChange={(event) => updateItem(item.id, 'expiresOn', event.target.value || null)} /></Field><button type="button" onClick={() => removeItem(item.id)} disabled={quickBusy} aria-label={`Remove ${item.name} from food stock`} className="grid size-11 place-items-center rounded-card text-muted hover:bg-red-50 hover:text-danger disabled:opacity-50"><Trash2 className="size-4" aria-hidden="true" /></button><details className="sm:col-span-3"><summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-primary">Adjust daily-use assumption</summary><Field label={`Daily use per person (${item.unit})`} htmlFor={`inventory-rate-${item.id}`} hint="Advanced override for this food only."><input id={`inventory-rate-${item.id}`} className={inputClass} type="number" min="0.01" step="any" value={item.dailyUsePerPerson} disabled={quickBusy} onChange={(event) => updateItem(item.id, 'dailyUsePerPerson', event.target.value)} /></Field></details><div className="flex flex-wrap items-center gap-2 sm:col-span-3">{expiry.expired ? <Badge tone="danger">Expired · excluded</Badge> : expiry.useSoon ? <Badge tone="warning">Use soon</Badge> : item.expiresOn ? <Badge tone="success">In date</Badge> : null}<span className="text-xs text-muted">{item.expiresOn ? `Expires ${item.expiresOn}` : 'No expiry date'}</span></div><div className="sm:col-span-3 flex flex-wrap items-end gap-2 border-t border-line pt-3"><Field label={`Update amount (${item.unit})`} htmlFor={`quick-amount-${item.id}`}><input id={`quick-amount-${item.id}`} className={`${inputClass} w-28`} type="number" min="0.01" step="any" value={quickAmounts[item.id] ?? defaultStockChange(item)} disabled={quickBusy} onChange={(event) => setQuickAmounts((current) => ({ ...current, [item.id]: event.target.value }))} /></Field><Button variant="secondary" onClick={() => changeFoodStock(item, 'used')} disabled={quickBusy}>Used</Button><Button variant="secondary" onClick={() => changeFoodStock(item, 'bought')} disabled={quickBusy || expiry.expired}>Bought</Button>{action?.status === 'saving' && <p className="text-sm text-muted" role="status">Saving stock…</p>}{action?.status === 'saved' && <p className="text-sm text-success" role="status">{action.message}</p>}{action?.status === 'error' && <><p className="text-sm text-danger" role="alert">{action.error}{action.nextItems ? ' Current quantity is kept as an unsaved change.' : ''}</p>{action.nextItems && <Button variant="secondary" onClick={() => saveQuickChange(item.id, action.nextItems)} disabled={quickBusy}><RefreshCw className="size-4" aria-hidden="true" />Retry save</Button>}</>}</div></div></Card>;
    })}</div> : <EmptyState title="No food in inventory yet" icon={ClipboardList} action={<Button onClick={() => setAddOpen(true)}><Plus className="size-4" aria-hidden="true" />Add food</Button>}>Add each food item and its amount in the listed unit.</EmptyState>}
    </>}
  </div>;
}

export function HouseholdPage({ token }) {
  const [form, setForm] = useState({ areaId: '', members: 1, children: 0, elderly: 0, pets: 0, medicalNotes: '' });
  const [areas, setAreas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');

  useEffect(() => {
    const update = () => { if (!getSyncState().pending) setSaved((current) => current.startsWith('Saved on device; waiting to sync.') ? current.replace('Saved on device; waiting to sync.', 'Household profile synced.') : current); };
    window.addEventListener('prepnest-sync', update);
    return () => window.removeEventListener('prepnest-sync', update);
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [household, areaResult] = await Promise.all([api.getHousehold(token), api.getAreas()]);
      setAreas(Array.isArray(areaResult) ? areaResult : []);
      setForm({ areaId: pick(household, 'areaId', 'area_id') || '', members: pick(household, 'members') ?? 1, children: pick(household, 'children') ?? 0, elderly: pick(household, 'elderly') ?? 0, pets: pick(household, 'pets') ?? 0, medicalNotes: pick(household, 'medicalNotes', 'medical_notes') || '' });
    } catch (err) { setError(getErrorMessage(err)); }
    finally { setLoading(false); }
  }, [token]);
  useEffect(() => { load(); }, [load]);

  const change = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === 'number' ? event.target.value : event.target.value }));
  const save = async (event) => {
    event.preventDefault(); setSaving(true); setSaveError(''); setSaved('');
    try {
      const result = await api.saveHousehold(token, { ...form, members: Number(form.members), children: Number(form.children), elderly: Number(form.elderly), pets: Number(form.pets) });
      setForm((current) => ({ ...current, areaId: pick(result, 'areaId', 'area_id') || current.areaId }));
      setSaved(`${getSyncState().pending ? 'Saved on device; waiting to sync.' : 'Household profile saved.'} Household members set your food duration estimates; other details are reminders for your own planning.`);
    } catch (err) { setSaveError(getErrorMessage(err)); }
    finally { setSaving(false); }
  };

  return <><PageHeading title="Household profile" description="Household members set your food duration estimates. Children, older adults, pets, and medical needs are planning reminders." />
    {error && !loading && <ErrorState message={error} onRetry={load} />}
    {loading ? <LoadingState label="Loading household profile" /> : error ? null : <Card className="max-w-3xl p-5 sm:p-6">
      {saveError && <div className="mb-4"><PageMessage tone="danger">Could not save your household profile. {saveError} Your entries are still here; try again.</PageMessage></div>}
      {saved && <p className="mb-4 rounded-card border border-green-200 bg-green-50 p-3 text-sm font-medium text-green-900" role="status">{saved}</p>}
      <form className="space-y-5" onSubmit={save}>
        <Field label="Community area" htmlFor="household-area" required><select id="household-area" className={inputClass} value={form.areaId} onChange={change('areaId')} required><option value="">Choose an area</option>{areas.map((area) => <option value={area.id} key={area.id}>{area.name}</option>)}</select></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Household members" htmlFor="members" hint="1–30 members" required><input id="members" className={inputClass} type="number" min="1" max="30" value={form.members} onChange={change('members')} required /></Field>
          <Field label="Children" htmlFor="children" hint="Cannot exceed household members"><input id="children" className={inputClass} type="number" min="0" max={form.members} value={form.children} onChange={change('children')} /></Field>
          <Field label="Older adults" htmlFor="elderly" hint="Cannot exceed household members"><input id="elderly" className={inputClass} type="number" min="0" max={form.members} value={form.elderly} onChange={change('elderly')} /></Field>
          <Field label="Pets" htmlFor="pets"><input id="pets" className={inputClass} type="number" min="0" max="50" value={form.pets} onChange={change('pets')} /></Field>
        </div>
        <Field label="Medical needs (optional)" htmlFor="medicalNotes" hint="Only include information you want saved to your household profile."><textarea id="medicalNotes" rows="3" maxLength="1000" className={`${inputClass} resize-y`} value={form.medicalNotes} onChange={change('medicalNotes')} /></Field>
        <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end"><Button variant="secondary" onClick={load} disabled={saving}>Reset</Button><Button type="submit" disabled={saving || !form.areaId}>{saving ? 'Saving…' : 'Save household profile'}</Button></div>
      </form>
    </Card>}
  </>;
}

export function HazardsPage({ token, user }) {
  const [state, setState] = useState({ loading: true, error: '', reports: [] });
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [file, setFile] = useState(null);
  const load = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: '' }));
    try { const reports = await api.getHazards(token); setState({ loading: false, error: '', reports: Array.isArray(reports) ? reports : [] }); }
    catch (error) { setState({ loading: false, error: getErrorMessage(error), reports: [] }); }
  }, [token]);
  useEffect(() => { load(); }, [load]);

  const create = async (event) => {
    event.preventDefault(); setSubmitting(true); setFormError('');
    const formData = new FormData(event.currentTarget);
    if (file) formData.set('image', file);
    try { await api.createHazard(token, formData); event.currentTarget.reset(); setFile(null); setFormOpen(false); await load(); }
    catch (error) { setFormError(getErrorMessage(error)); }
    finally { setSubmitting(false); }
  };

  return <><PageHeading title="Hazard reports" description="See verified reports in your area and track reports you submitted." action={<Button onClick={() => setFormOpen((open) => !open)}><FilePlus2 className="size-4" aria-hidden="true" />{formOpen ? 'Close report form' : 'Report a hazard'}</Button>} />
    {formOpen && <Card className="mb-6 p-5 sm:p-6"><div className="mb-4"><h2 className="text-lg font-semibold text-navy">New hazard report</h2><p className="mt-1 text-sm text-muted">New reports stay pending until a community official reviews them.</p></div>{formError && <PageMessage tone="danger">{formError}</PageMessage>}
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={create}>
        <Field label="Hazard type" htmlFor="hazardType" required><select id="hazardType" name="hazardType" className={inputClass} required><option value="">Choose a type</option>{hazardTypes.map((type) => <option key={type} value={type}>{type}</option>)}</select></Field>
        <Field label="Title" htmlFor="title" hint="5–100 characters" required><input id="title" name="title" className={inputClass} minLength="5" maxLength="100" required /></Field>
        <Field label="Location" htmlFor="locationLabel" hint="Use a place name or street/landmark. GPS is optional and not collected here." required><input id="locationLabel" name="locationLabel" className={inputClass} maxLength="240" required /></Field>
        <Field label="Photo (optional)" htmlFor="image" hint="JPG or PNG, up to 5 MB"><input id="image" name="image" type="file" accept="image/jpeg,image/png" className={`${inputClass} h-auto py-2 file:mr-3 file:rounded file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-navy`} onChange={(event) => { const next = event.target.files?.[0]; setFile(next || null); if (next && next.size > 5 * 1024 * 1024) setFormError('Photo must be 5 MB or smaller.'); else setFormError(''); }} /></Field>
        {file && <p className="text-xs text-muted sm:col-span-2">Selected: {file.name}</p>}
        <Field label="Description" htmlFor="description" hint="10–500 characters" required className="sm:col-span-2"><textarea id="description" name="description" rows="4" minLength="10" maxLength="500" className={`${inputClass} resize-y`} required /></Field>
        <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end"><Button variant="secondary" onClick={() => { setFormOpen(false); setFormError(''); }}>Cancel</Button><Button type="submit" disabled={submitting}>{submitting ? 'Submitting…' : 'Submit report'}</Button></div>
      </form>
    </Card>}
    {state.error ? <ErrorState message={state.error} onRetry={load} /> : state.loading ? <LoadingState label="Loading hazard reports" /> : state.reports.length ? <div className="grid gap-3">{state.reports.map((report) => {
      const status = pick(report, 'status');
      const isMine = pick(report, 'reporterName', 'reporter_name') === user.name;
      return <Card key={pick(report, 'id')} className="p-4 sm:p-5"><div className="flex flex-wrap items-center gap-2"><StatusBadge status={status} /><Badge tone="neutral">{pick(report, 'hazardType', 'hazard_type')}</Badge><span className="ml-auto text-xs text-muted">{formatDate(pick(report, 'createdAt', 'created_at'))}</span></div><h2 className="mt-3 text-base font-semibold text-navy">{pick(report, 'title')}</h2><p className="mt-1 text-sm leading-6 text-slate-700">{pick(report, 'description')}</p><p className="mt-2 flex items-center gap-1.5 text-sm text-muted"><MapPin className="size-4" aria-hidden="true" />{pick(report, 'locationLabel', 'location_label')} · {pick(report, 'areaName', 'area_name')}</p>{status === 'rejected' && pick(report, 'latestReviewReason', 'latest_review_reason') && <PageMessage tone="warning">Official review: {pick(report, 'latestReviewReason', 'latest_review_reason')}</PageMessage>}{pick(report, 'imageAvailable', 'image_available') && <HazardPhoto id={pick(report, 'id')} token={token} />}{isMine && status === 'pending' && <p className="mt-3 text-xs text-muted">Only you and community officials can see this report while it is pending.</p>}</Card>;
    })}</div> : <EmptyState title="No hazard reports yet" icon={Siren}>Verified reports for your area will appear here. You can submit a report if you see a hazard.</EmptyState>}
  </>;
}

export function HelpPage({ token, user }) {
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [household, setHousehold] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(async () => {
    setState({ loading: true, error: '', data: null });
    try {
      const h = household || await api.getHousehold(token);
      if (!household) setHousehold(h);
      const data = await api.getDirectory(token, pick(h, 'areaId', 'area_id'));
      setState({ loading: false, error: '', data });
    } catch (error) { setState({ loading: false, error: getErrorMessage(error), data: null }); }
  }, [token, household, reloadKey]);
  useEffect(() => { load(); }, [load]);

  return <><PageHeading title="Help directory" description={household?.area_name ? `Community services for ${household.area_name}.` : 'Find evacuation centers and emergency contacts in your area.'} />
    {state.error ? <ErrorState message={state.error} onRetry={() => { setHousehold(null); setReloadKey((key) => key + 1); }} /> : state.loading ? <LoadingState label="Loading the help directory" /> : <div className="space-y-7">
      <section><SectionHeading title="Evacuation centers" />{state.data?.centers?.length ? <div className="grid gap-3 md:grid-cols-2">{state.data.centers.map((center) => <Card key={center.id} className="p-4"><div className="flex items-start gap-3"><span className="grid size-10 place-items-center rounded-full bg-teal-50 text-teal"><Building2 className="size-5" aria-hidden="true" /></span><div className="min-w-0"><h2 className="font-semibold text-navy">{center.name}</h2><p className="mt-1 text-sm text-muted">{pick(center, 'centerType', 'center_type')}</p><p className="mt-2 text-sm text-slate-700">{center.address}</p>{center.capacity != null && <p className="mt-1 text-xs text-muted">Listed capacity: {center.capacity}</p>}{center.phone && <a className="mt-3 inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline-offset-4 hover:underline" href={`tel:${center.phone}`}><Phone className="size-4" aria-hidden="true" />{center.phone}</a>}</div></div></Card>)}</div> : <EmptyState title="No centers listed" icon={Building2}>No local centers are listed in this preview. Check your municipality’s official information.</EmptyState>}</section>
      <section><SectionHeading title="Emergency contacts" />{state.data?.contacts?.length ? <div className="grid gap-3 md:grid-cols-2">{state.data.contacts.map((contact) => <Card key={contact.id} className="p-4"><div className="flex items-start gap-3"><span className="grid size-10 place-items-center rounded-full bg-blue-50 text-primary"><Phone className="size-5" aria-hidden="true" /></span><div className="min-w-0"><h2 className="font-semibold text-navy">{contact.name}</h2><p className="mt-1 text-sm text-muted">{pick(contact, 'contactType', 'contact_type')}{contact.organization ? ` · ${contact.organization}` : ''}</p>{contact.center_name && <p className="mt-1 text-sm text-slate-700">{contact.center_name}</p>}{contact.phone && <a className="mt-2 block min-h-10 font-semibold text-primary underline-offset-4 hover:underline" href={`tel:${contact.phone}`}>{contact.phone}</a>}{contact.email && <a className="block min-h-10 break-all font-semibold text-primary underline-offset-4 hover:underline" href={`mailto:${contact.email}`}>{contact.email}</a>}</div></div></Card>)}</div> : <EmptyState title="No emergency contacts listed" icon={Phone}>No local contacts are listed in this preview. Follow official local guidance.</EmptyState>}</section>
      <PageMessage tone="warning">If there is immediate danger, contact your local emergency services. PrepNest is a directory, not an emergency dispatch service.</PageMessage>
    </div>}
  </>;
}
