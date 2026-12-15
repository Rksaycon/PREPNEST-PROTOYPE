import { AlertCircle, CheckCircle2, LoaderCircle, RefreshCw } from 'lucide-react';

export function Button({ children, variant = 'primary', className = '', type = 'button', disabled, onClick, ...props }) {
  const variants = {
    primary: 'bg-primary text-white hover:bg-blue-700 border-primary',
    secondary: 'bg-white text-navy hover:bg-blue-50 border-line',
    success: 'bg-success text-white hover:bg-green-700 border-success',
    danger: 'bg-danger text-white hover:bg-red-700 border-danger',
    quiet: 'bg-transparent text-primary hover:bg-blue-50 border-transparent',
  };
  return <button type={type} disabled={disabled} onClick={onClick} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-card border px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${variants[variant]} ${className}`} {...props}>{children}</button>;
}

export function Card({ children, className = '', as: Tag = 'section', ...props }) {
  return <Tag className={`rounded-card border border-line bg-paper shadow-card ${className}`} {...props}>{children}</Tag>;
}

export function PageHeading({ title, description, action, eyebrow }) {
  return <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div className="min-w-0">{eyebrow && <p className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">{eyebrow}</p>}<h1 className="text-[28px] font-bold leading-tight tracking-[-0.035em] text-navy">{title}</h1>{description && <p className="mt-1 max-w-2xl text-sm leading-6 text-muted sm:text-base">{description}</p>}</div>
    {action && <div className="shrink-0">{action}</div>}
  </div>;
}

export function SectionHeading({ title, action }) {
  return <div className="mb-3 flex min-h-9 items-center justify-between gap-3"><h2 className="text-[20px] font-semibold leading-snug tracking-[-0.02em] text-navy">{title}</h2>{action}</div>;
}

export function Badge({ children, tone = 'neutral', className = '' }) {
  const tones = {
    neutral: 'border-line bg-slate-100 text-slate-700',
    info: 'border-blue-200 bg-blue-50 text-navy',
    success: 'border-green-200 bg-green-50 text-green-800',
    warning: 'border-amber-300 bg-amber-100 text-amber-950',
    danger: 'border-red-200 bg-red-50 text-red-800',
    teal: 'border-teal-200 bg-teal-50 text-teal-900',
  };
  return <span className={`inline-flex min-h-6 items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${tones[tone] || tones.neutral} ${className}`}>{children}</span>;
}

export function StatusBadge({ status }) {
  const value = String(status || '').toLowerCase();
  const tone = value === 'verified' || value === 'packed' || value === 'active' || value === 'on track' ? 'success'
    : value === 'pending' || value === 'warning' || value === 'need' ? 'warning'
      : value === 'rejected' || value === 'critical' || value === 'inactive' ? 'neutral'
        : value === 'info' ? 'info' : 'neutral';
  return <Badge tone={tone}>{value ? value[0].toUpperCase() + value.slice(1) : 'Unknown'}</Badge>;
}

export function LoadingState({ label = 'Loading information' }) {
  return <div className="flex min-h-36 items-center justify-center gap-3 rounded-card border border-line bg-paper p-6 text-sm font-medium text-muted" role="status"><LoaderCircle className="size-5 animate-spin text-primary" aria-hidden="true" /><span>{label}…</span></div>;
}

export function ErrorState({ message, onRetry, compact = false }) {
  return <div className={`flex ${compact ? 'items-start' : 'min-h-36 items-center'} gap-3 rounded-card border border-red-200 bg-red-50 p-4 text-sm text-red-900`} role="alert"><AlertCircle className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" /><div className="min-w-0 flex-1"><p className="font-semibold">Could not load this information</p><p className="mt-1 break-words leading-5">{message}</p>{onRetry && <Button variant="secondary" className="mt-3 min-h-10" onClick={onRetry}><RefreshCw className="size-4" aria-hidden="true" />Try again</Button>}</div></div>;
}

export function EmptyState({ title, children, icon: Icon, action }) {
  return <div className="rounded-card border border-dashed border-slate-300 bg-white/70 px-5 py-9 text-center">
    {Icon && <span className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-blue-50 text-primary"><Icon className="size-5" aria-hidden="true" /></span>}
    <h3 className="text-base font-semibold text-navy">{title}</h3>
    {children && <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-muted">{children}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>;
}

export function InlineSuccess({ children }) {
  return <p className="flex items-center gap-2 text-sm font-medium text-green-800" role="status"><CheckCircle2 className="size-4" aria-hidden="true" />{children}</p>;
}

export function Field({ label, hint, error, required = false, className = '', children, htmlFor }) {
  return <div className={className}><label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold text-ink">{label}{required && <span className="ml-1 text-danger" aria-hidden="true">*</span>}</label>{children}{hint && !error && <p className="mt-1 text-xs leading-5 text-muted" id={`${htmlFor}-hint`}>{hint}</p>}{error && <p className="mt-1 text-xs font-medium text-danger" id={`${htmlFor}-error`}>{error}</p>}</div>;
}

export const inputClass = 'min-h-11 w-full rounded-card border border-line bg-white px-3 py-2 text-sm text-ink shadow-sm placeholder:text-slate-500 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-slate-100';

export function PageMessage({ children, tone = 'info' }) {
  const style = tone === 'warning' ? 'border-amber-300 bg-amber-50 text-amber-950' : tone === 'danger' ? 'border-red-200 bg-red-50 text-red-900' : 'border-blue-200 bg-blue-50 text-navy';
  return <div className={`rounded-card border p-4 text-sm leading-6 ${style}`} role="status">{children}</div>;
}
