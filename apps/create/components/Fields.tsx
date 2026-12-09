"use client";
// Form pieces used across the steps. Every control has a visible label; help
// text is tied to its control so screen readers read it with the label.

import { useId, type ClipboardEvent, type ReactNode } from "react";

export function TextField({ label, value, onChange, help, placeholder, multiline, rows = 3, focusId, maxLength, onPaste }: {
  label: string; value: string; onChange: (v: string) => void; help?: ReactNode; placeholder?: string; multiline?: boolean; rows?: number; focusId?: string; maxLength?: number;
  onPaste?: (e: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
}) {
  const id = useId();
  const common = { id, value, placeholder, maxLength, onPaste, "aria-describedby": help ? `${id}-help` : undefined, "data-focus-id": focusId, className: "cr-input" };
  return (
    <div className="control">
      <label htmlFor={id}>{label}</label>
      {multiline ? <textarea {...common} rows={rows} onChange={(e) => onChange(e.target.value)} /> : <input {...common} type="text" onChange={(e) => onChange(e.target.value)} />}
      {help ? <p id={`${id}-help`} className="control-help">{help}</p> : null}
    </div>
  );
}

export function NumberField({ label, value, onChange, help }: { label: string; value: number; onChange: (v: number) => void; help?: ReactNode }) {
  const id = useId();
  return (
    <div className="control">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="cr-input cr-number" type="number" step="any" value={Number.isFinite(value) ? value : ""} aria-describedby={help ? `${id}-help` : undefined} onChange={(e) => { const v = Number(e.target.value); if (e.target.value !== "" && Number.isFinite(v)) onChange(v); }} />
      {help ? <p id={`${id}-help`} className="control-help">{help}</p> : null}
    </div>
  );
}

export function SelectField({ label, value, onChange, options, help, focusId }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; help?: ReactNode; focusId?: string;
}) {
  const id = useId();
  return (
    <div className="control">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="select cr-select" value={value} data-focus-id={focusId} aria-describedby={help ? `${id}-help` : undefined} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
      </select>
      {help ? <p id={`${id}-help`} className="control-help">{help}</p> : null}
    </div>
  );
}

export function CheckField({ label, checked, onChange, help }: { label: string; checked: boolean; onChange: (v: boolean) => void; help?: ReactNode }) {
  const id = useId();
  return (
    <div className="control">
      <label className="check" htmlFor={id}>
        <input id={id} type="checkbox" checked={checked} aria-describedby={help ? `${id}-help` : undefined} onChange={(e) => onChange(e.target.checked)} />
        {label}
      </label>
      {help ? <p id={`${id}-help`} className="control-help">{help}</p> : null}
    </div>
  );
}

/** Moves keyboard focus to the element carrying data-focus-id, once it has been drawn. */
export function focusOn(focusId: string) {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(`[data-focus-id="${focusId}"]`);
    if (el) el.focus();
  }));
}
