import { useEffect } from 'react';
import type { Labels } from '../api/types';
import { Field } from './ui';

/**
 * The option a select without an empty option shows while its value matches none: the first.
 * Undefined when the value is one of the options, or there are none.
 */
function shownDefault<V extends string>(value: V | null | undefined, options: V[]): V | undefined {
  if (value != null && options.includes(value)) return undefined;
  return options[0];
}

export function TextInput({ label, value, onChange, required, hint, type = 'text', ...rest }: { label: string; value: string | null | undefined; onChange: (v: string) => void; required?: boolean; hint?: string; type?: string; maxLength?: number; placeholder?: string; pattern?: string; autoComplete?: string; disabled?: boolean }) {
  return (
    <Field label={label} hint={hint}>
      <input type={type} value={value ?? ''} required={required} onChange={(e) => onChange(e.target.value)} {...rest} />
    </Field>
  );
}

/** A number, or null when empty (unless required). */
export function NumberInput({ label, value, onChange, required, hint, min, max, step }: { label: string; value: number | null | undefined; onChange: (v: number | null) => void; required?: boolean; hint?: string; min?: number; max?: number; step?: number | 'any' }) {
  return (
    <Field label={label} hint={hint}>
      <input
        type="number"
        inputMode="decimal"
        value={value ?? ''}
        required={required}
        min={min}
        max={max}
        step={step ?? 1}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        className="narrow"
      />
    </Field>
  );
}

export function SelectInput<V extends string>({ label, value, onChange, options, required, empty, hint }: { label: string; value: V | null | undefined; onChange: (v: V | null) => void; options: { value: V; label: string }[]; required?: boolean; empty?: string; hint?: string }) {
  // Without an empty option the browser shows the first option when the value matches none of
  // them: make that the value too, so what is shown is what gets submitted.
  const hasEmpty = empty !== undefined || !required;
  const shown = hasEmpty ? undefined : shownDefault(value, options.map((o) => o.value));
  // Only when the shown default changes: onChange is usually a new function on every render.
  useEffect(() => {
    if (shown !== undefined) onChange(shown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);
  return (
    <Field label={label} hint={hint}>
      <select value={value ?? ''} required={required} onChange={(e) => onChange(e.target.value === '' ? null : (e.target.value as V))}>
        {hasEmpty && <option value="">{empty ?? '—'}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Checkbox({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <div className="checkbox">
      <label>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

/** Pick several of a list, as checkboxes. */
export function CheckboxGroup<V extends string>({ label, values, onChange, options, hint }: { label: string; values: V[]; onChange: (v: V[]) => void; options: { value: V; label: string }[]; hint?: string }) {
  return (
    <fieldset className="checkbox-group">
      <legend className="field-label">{label}</legend>
      <div className="checkbox-options">
        {options.map((o) => (
          <label key={o.value}>
            <input
              type="checkbox"
              checked={values.includes(o.value)}
              onChange={(e) => onChange(e.target.checked ? [...values, o.value] : values.filter((v) => v !== o.value))}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {hint && <span className="field-hint">{hint}</span>}
    </fieldset>
  );
}

/** A text in the three languages. */
export function LabelsInput({ label, value, onChange }: { label: string; value: Labels; onChange: (v: Labels) => void }) {
  return (
    <fieldset className="labels-input">
      <legend className="field-label">{label}</legend>
      {(['nl', 'fr', 'en'] as const).map((l) => (
        <label key={l} className="labels-row">
          <span className="lang">{l.toUpperCase()}</span>
          <input required value={value[l]} onChange={(e) => onChange({ ...value, [l]: e.target.value })} maxLength={200} />
        </label>
      ))}
    </fieldset>
  );
}
