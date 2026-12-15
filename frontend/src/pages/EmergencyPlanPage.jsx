import { useEffect, useState } from 'react';
import { Plus, Printer, Save, Trash2 } from 'lucide-react';
import { emergencyPlanApi } from '../lib/emergencyPlanApi.js';
import { getSyncState } from '../lib/api.js';
import { Button, Card, ErrorState, Field, LoadingState, PageHeading, PageMessage, inputClass } from '../components/ui.jsx';

const fields = [
  ['meetingPlace', 'Household meeting place', 'A specific place everyone can identify', 300],
  ['evacuationDestination', 'Planned evacuation destination', 'Include the address and how you plan to get there', 300],
  ['contactName', 'Emergency contact name', 'Someone your household agrees to contact', 120],
  ['contactPhone', 'Emergency contact phone', 'Include the area or country code if needed', 60],
];

export default function EmergencyPlanPage({ token }) {
  const [plan, setPlan] = useState(null);
  const [saved, setSaved] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingSync, setPendingSync] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [newTask, setNewTask] = useState('');
  const dirty = plan && JSON.stringify(plan) !== saved;

  useEffect(() => {
    const update = () => setPendingSync(getSyncState().pending > 0);
    update();
    window.addEventListener('prepnest-sync', update);
    return () => window.removeEventListener('prepnest-sync', update);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    emergencyPlanApi.get(token, controller.signal).then((data) => {
      setPlan(data);
      setSaved(JSON.stringify(data));
    }).catch((error) => {
      if (!controller.signal.aborted) setLoadError(error.message);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, attempt]);

  useEffect(() => {
    const warn = (event) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = (key, value) => { setPlan((current) => ({ ...current, [key]: value })); setSaveError(''); };
  const updateTask = (id, patch) => change('tasks', plan.tasks.map((task) => task.id === id ? { ...task, ...patch } : task));
  const addTask = () => {
    if (!newTask.trim() || plan.tasks.length >= 50) return;
    change('tasks', [...plan.tasks, { id: crypto.randomUUID(), label: newTask.trim(), completed: false }]);
    setNewTask('');
  };
  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setSaveError('');
    try {
      const data = await emergencyPlanApi.save(token, plan);
      setPlan(data);
      setSaved(JSON.stringify(data));
      setPendingSync(getSyncState().pending > 0);
    } catch (error) { setSaveError(error.message); }
    finally { setSaving(false); }
  };

  if (loading) return <LoadingState label="Loading your household emergency plan" />;
  if (loadError) return <ErrorState message={loadError} onRetry={() => setAttempt((value) => value + 1)} />;
  const complete = plan.tasks.filter((task) => task.completed).length;

  return <div className="emergency-plan" data-dirty={dirty ? 'true' : undefined}>
    <style>{`@media print {
      body * { visibility: hidden; }
      header, aside, nav, .emergency-plan > :not(.emergency-print) { display: none !important; }
      main { min-height: 0 !important; padding: 0 !important; }
      .emergency-print, .emergency-print * { visibility: visible; }
      .emergency-print { display: block !important; position: absolute; inset: 0; padding: 24px; background: white; color: black; font: 12pt/1.5 sans-serif; }
      .emergency-print section { break-inside: avoid; margin-bottom: 18px; }
      .emergency-print h1 { font-size: 24pt; font-weight: bold; }
      .emergency-print h2 { font-size: 14pt; font-weight: bold; }
      .emergency-print p, .emergency-print li { white-space: pre-wrap; overflow-wrap: anywhere; }
    }`}</style>
    <PageHeading title="Your emergency plan" description="Agree on where to go, who to contact, and what each person needs to do." action={<Button variant="secondary" onClick={() => window.print()}><Printer className="size-4" aria-hidden="true" />Print plan</Button>} />
    <form onSubmit={save} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-white p-4">
        <div className="text-sm" aria-live="polite">
          <p className="font-semibold text-navy">{dirty ? 'Unsaved changes' : pendingSync ? 'Saved on device; waiting to sync' : plan.updatedAt ? 'Saved to your account' : 'Plan ready to edit'}</p>
          <p className="mt-1 text-muted">{dirty ? 'Save before leaving this page. Printing includes your current edits.' : plan.updatedAt ? `Last saved ${new Date(plan.updatedAt).toLocaleString()}` : 'Add your household details, then save your plan.'}</p>
        </div>
        <Button type="submit" disabled={saving || !dirty}><Save className="size-4" aria-hidden="true" />{saving ? 'Saving…' : 'Save plan'}</Button>
      </div>
      {saveError && <PageMessage tone="danger">Could not save your plan. {saveError} Your edits are still here; try saving again.</PageMessage>}
      <fieldset disabled={saving} className="space-y-5">
        <Card className="p-5">
          <h2 className="mb-4 text-xl font-semibold text-navy">Places and people</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            {fields.map(([key, label, hint, maximum]) => <Field key={key} label={label} hint={hint} htmlFor={`plan-${key}`}>
              <input id={`plan-${key}`} type={key === 'contactPhone' ? 'tel' : 'text'} className={inputClass} maxLength={maximum} value={plan[key]} onChange={(event) => change(key, event.target.value)} aria-describedby={`plan-${key}-hint`} />
            </Field>)}
          </div>
          <p className="mt-4 text-xs leading-5 text-muted">This is your household's chosen destination. Confirm availability and follow local instructions when an emergency occurs.</p>
        </Card>
        <Card className="p-5">
          <Field label="Special actions and notes" htmlFor="plan-notes" hint="Record transport arrangements, accessibility needs, pet arrangements, or who is responsible for each action.">
            <textarea id="plan-notes" className={inputClass} rows={4} maxLength={3000} value={plan.notes} onChange={(event) => change('notes', event.target.value)} aria-describedby="plan-notes-hint" />
          </Field>
        </Card>
        <Card className="p-5">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-xl font-semibold text-navy">Household tasks</h2><span className="text-sm text-muted">{complete} of {plan.tasks.length} complete</span></div>
          <p className="mb-4 text-sm text-muted">Edit these starting ideas to suit your household. Tick a task when it is done.</p>
          <div className="space-y-3">
            {plan.tasks.map((task, index) => <div key={task.id} className="flex items-start gap-2">
              <label className="flex min-h-11 min-w-11 items-center justify-center"><input type="checkbox" className="size-5 accent-blue-600" checked={task.completed} onChange={(event) => updateTask(task.id, { completed: event.target.checked })} aria-label={`Mark task ${index + 1} complete: ${task.label}`} /></label>
              <input className={`${inputClass} min-w-0 flex-1 ${task.completed ? 'text-muted' : ''}`} aria-label={`Task ${index + 1}`} value={task.label} required maxLength={200} onChange={(event) => updateTask(task.id, { label: event.target.value })} />
              <Button variant="quiet" className="px-2" onClick={() => change('tasks', plan.tasks.filter((item) => item.id !== task.id))} aria-label={`Remove task ${index + 1}`}><Trash2 className="size-4" aria-hidden="true" /></Button>
            </div>)}
          </div>
          {!plan.tasks.length && <p className="py-3 text-sm text-muted">No tasks yet. Add an action your household wants to prepare.</p>}
          <div className="mt-5 border-t border-line pt-4">
            <label htmlFor="new-plan-task" className="mb-2 block text-sm font-semibold">Add a household task</label>
            <div className="flex gap-2"><input id="new-plan-task" className={inputClass} value={newTask} maxLength={200} placeholder="For example: Ask Ana to keep a spare key" disabled={plan.tasks.length >= 50} onChange={(event) => setNewTask(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addTask(); } }} /><Button variant="secondary" onClick={addTask} disabled={!newTask.trim() || plan.tasks.length >= 50}><Plus className="size-4" aria-hidden="true" />Add</Button></div>
            {plan.tasks.length >= 50 && <p className="mt-2 text-xs text-muted">Maximum of 50 tasks reached.</p>}
          </div>
        </Card>
      </fieldset>
      <div className="flex justify-end"><Button type="submit" disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save plan'}</Button></div>
    </form>
    <div className="emergency-print hidden">
      <h1>Household emergency plan</h1>
      <p>{dirty ? 'Current draft — includes unsaved changes' : plan.updatedAt ? `Saved ${new Date(plan.updatedAt).toLocaleString()}` : 'Plan has not been saved yet'}</p>
      {fields.map(([key, label]) => <section key={key}><h2>{label}</h2><p>{plan[key] || 'Not yet added'}</p></section>)}
      <section><h2>Special actions and notes</h2><p>{plan.notes || 'Not yet added'}</p></section>
      <section><h2>Household tasks</h2><ul>{plan.tasks.map((task) => <li key={task.id}>{task.completed ? '[Done]' : '[ ]'} {task.label}</li>)}</ul></section>
      <p>Confirm your destination is available and follow local emergency instructions.</p>
    </div>
  </div>;
}
