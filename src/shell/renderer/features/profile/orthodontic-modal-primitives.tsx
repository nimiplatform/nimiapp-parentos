import { Button, DatePicker, DialogTitle, OverlayShell, Surface, TextareaField, TextField } from '@nimiplatform/kit/ui';
import { useId, type ReactNode } from 'react';
import { AppSelect } from '../../app-shell/app-select.js';
import { datePickerLabels } from '../../app-shell/app-date-picker-labels.js';
import { i18nText } from '../../i18n/index.js';


/* ── Primitives ────────────────────────────────────────── */

/**
 * Orthodontic-modal shell — a registered ParentOS domain composition
 * (PO-KITUI-004) over the platform `OverlayShell` (P-DESIGN-013 / PO-KITUI-005).
 *
 * Owns only the orthodontic-flavored header convention (16px title + circular
 * × close button, in one flex row) and the orthodontic panel sizing
 * (`min-w-[360px] max-w-[460px]`, `rounded-lg`, `p-6` / `gap-3` body layout).
 * Backdrop scrim, panel surface (bg / border / shadow), Escape-to-close, and
 * backdrop-click-to-close are all delegated to `OverlayShell` so this primitive
 * does not redefine primitive visual contract.
 *
 * The sr-only `<DialogTitle>` gives Radix an explicit `aria-labelledby` target,
 * which is strictly stronger than the previous outer-`<div>` `aria-label`.
 */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <OverlayShell
      open
      kind="dialog"
      onClose={onClose}
      panelClassName="w-auto min-w-[360px] max-w-[460px] rounded-lg"
      contentClassName="!p-6 flex flex-col gap-3"
    >
      <DialogTitle className="sr-only">{title}</DialogTitle>
      <div className="flex items-center justify-between">
        <h3 aria-hidden="true" className="m-0 text-[16px] font-semibold text-[var(--nimi-text-primary)]">{title}</h3>
        <Button
          type="button"
          onClick={onClose}
          tone="ghost"
          size="sm"
          className="h-7 min-h-7 w-7 rounded-full px-0 text-[18px]"
          aria-label={i18nText('Orthodontic.modal.common.close')}
        >
          ×
        </Button>
      </div>
      {children}
    </OverlayShell>
  );
}

export function ModalErrorBanner({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <Surface
      role="alert"
      tone="card"
      material="solid"
      elevation="base"
      padding="sm"
      className="flex items-start justify-between gap-2 rounded-md border-[color-mix(in_srgb,var(--nimi-status-danger)_30%,var(--nimi-border-subtle))] bg-[color-mix(in_srgb,var(--nimi-status-danger)_8%,var(--nimi-surface-card))] text-[13px] text-[var(--nimi-status-danger)]"
    >
      <span className="break-words">{message}</span>
      <Button
        type="button"
        onClick={onDismiss}
        tone="ghost"
        size="sm"
        className="h-6 min-h-6 w-6 shrink-0 rounded-full px-0 text-[var(--nimi-status-danger)]"
        aria-label={i18nText('Orthodontic.modal.common.closeError')}
      >
        ×
      </Button>
    </Surface>
  );
}

export function ModalFooter({ onCancel, onSubmit, submitLabel, disabled }: {
  onCancel: () => void;
  onSubmit: () => void;
  submitLabel: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex justify-end gap-2 mt-2">
      <Button type="button" onClick={onCancel} tone="ghost" size="sm">
        {i18nText('Orthodontic.modal.common.cancel')}
      </Button>
      <Button type="button" onClick={onSubmit} disabled={disabled} tone="primary" size="sm">
        {submitLabel}
      </Button>
    </div>
  );
}

export function FieldSelect({ label, value, onChange, options }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="flex flex-col gap-1 text-[14px] text-[var(--nimi-text-muted)]">
      <span>{label}</span>
      <AppSelect
        value={value}
        onChange={onChange}
        options={options}
        contentLayer="dialog"
        className="min-h-9 text-[14px]"
      />
    </div>
  );
}

export function FieldInput({ label, type = 'text', value, onChange, placeholder, required }: {
  label: string;
  type?: 'text' | 'number';
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 text-[14px] text-[var(--nimi-text-muted)]">
      <span>
        {label}
        {required && <span aria-hidden="true" className="ml-1 text-[var(--nimi-status-danger)]">*</span>}
      </span>
      <TextField type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        aria-required={required || undefined}
        className="min-h-9 text-[14px]" />
    </div>
  );
}

// @nimi-authority: rule.parentos.kitui.r003
export function FieldDateInput({ label, value, onChange, placeholder }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1 text-[14px] text-[var(--nimi-text-muted)]">
      <label htmlFor={id}>{label}</label>
      <DatePicker
        id={id}
        value={value}
        onValueChange={onChange}
        placeholder={placeholder}
        maxDate="2100-12-31"
        labels={datePickerLabels()}
        contentLayer="dialog"
        allowClear
        size="sm"
      />
    </div>
  );
}

export function FieldTextarea({ label, value, onChange, placeholder }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="flex flex-col gap-1 text-[14px] text-[var(--nimi-text-muted)]">
      <span>{label}</span>
      <TextareaField
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={3}
        className="text-[14px]"
      />
    </div>
  );
}
