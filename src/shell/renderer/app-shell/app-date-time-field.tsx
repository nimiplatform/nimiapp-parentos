import { useId } from 'react';
import { DatePicker, SelectField } from '@nimiplatform/kit/ui';
import { i18nText } from '../i18n/index.js';
import { datePickerLabels } from './app-date-picker-labels.js';

interface AppDateTimeFieldProps {
  value: string;
  onValueChange: (value: string) => void;
  label: string;
  max?: string;
  allowClear?: boolean;
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

// @nimi-authority: rule.parentos.kitui.r003
// @nimi-authority: rule.parentos.kitui.r004
/** Kit fields compose a local YYYY-MM-DDTHH:mm value; callers own ISO conversion. */
export function AppDateTimeField({ value, onValueChange, label, max, allowClear = true }: AppDateTimeFieldProps) {
  const dateId = useId();
  const [date = '', time = '00:00'] = value.split('T');
  const [hour = '00', minute = '00'] = time.split(':');
  const maxTime = max && date === max.slice(0, 10) ? max.slice(11, 16) : undefined;

  const commit = (nextDate: string, nextTime: string) => {
    if (!nextDate) {
      onValueChange('');
      return;
    }
    const next = `${nextDate}T${nextTime}`;
    onValueChange(max && next > max ? max : next);
  };

  return (
    <div className="flex flex-col gap-2" onMouseDown={(event) => event.stopPropagation()}>
      <label htmlFor={dateId} className="text-[14px] text-[var(--nimi-text-muted)]">{label}</label>
      <DatePicker
        id={dateId}
        labels={datePickerLabels()}
        contentLayer="dialog"
        value={date}
        onValueChange={(next) => commit(next, time)}
        maxDate={max?.slice(0, 10) ?? '2100-12-31'}
        allowClear={allowClear}
        size="sm"
      />
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <SelectField
          value={date ? hour : ''}
          disabled={!date}
          placeholder={i18nText('DateTime.hour')}
          aria-label={`${label} · ${i18nText('DateTime.hour')}`}
          contentLayer="dialog"
          options={HOURS.map((h) => ({ value: h, label: h, disabled: Boolean(maxTime && h > maxTime.slice(0, 2)) }))}
          onValueChange={(next) => commit(date, `${next}:${minute}`)}
        />
        <span aria-hidden="true" className="text-[var(--nimi-text-muted)]">:</span>
        <SelectField
          value={date ? minute : ''}
          disabled={!date}
          placeholder={i18nText('DateTime.minute')}
          aria-label={`${label} · ${i18nText('DateTime.minute')}`}
          contentLayer="dialog"
          options={MINUTES.map((m) => ({ value: m, label: m, disabled: Boolean(maxTime && `${hour}:${m}` > maxTime) }))}
          onValueChange={(next) => commit(date, `${hour}:${next}`)}
        />
      </div>
    </div>
  );
}
