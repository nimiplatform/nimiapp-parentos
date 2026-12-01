// @vitest-environment jsdom
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/index.js';
import { AppDateTimeField } from './app-date-time-field.js';

function Field({ initial, max }: { initial: string; max?: string }) {
  const [value, setValue] = useState(initial);
  return <>
    <AppDateTimeField label="记录时间" value={value} onValueChange={setValue} max={max} />
    <output data-testid="value">{value}</output>
  </>;
}

async function select(label: string, value: string) {
  fireEvent.keyDown(await screen.findByRole('combobox', { name: label }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: value }));
}

describe('AppDateTimeField', () => {
  const initialLanguage = i18n.language;
  afterEach(async () => { await i18n.changeLanguage(initialLanguage); });
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('edits hours and minutes without changing the local calendar date', async () => {
    render(<Field initial="2026-10-27T23:45" />);
    await select('记录时间 · 小时', '00');
    await select('记录时间 · 分钟', '05');
    expect(screen.getByTestId('value').textContent).toBe('2026-10-27T00:05');
  });

  it('keeps time on date changes and clamps a later time to the request maximum', async () => {
    await i18n.changeLanguage('en');
    render(<Field initial="2026-10-27T23:45" max="2026-10-28T10:15" />);
    fireEvent.click(screen.getByLabelText('记录时间'));
    fireEvent.click(within(await screen.findByRole('listbox', { name: 'Day' })).getByRole('option', { name: '28' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(screen.getByTestId('value').textContent).toBe('2026-10-28T10:15');
    fireEvent.keyDown(screen.getByRole('combobox', { name: '记录时间 · Hour' }), { key: 'Enter' });
    expect((await screen.findByRole('option', { name: '11' })).getAttribute('aria-disabled')).toBe('true');
  });

  it('clears an optional end time and requires a date before time selection', () => {
    render(<Field initial="2026-10-27T09:35" />);
    fireEvent.click(screen.getByRole('button', { name: '清除日期' }));
    expect(screen.getByTestId('value').textContent).toBe('');
    expect(screen.getByRole('combobox', { name: '记录时间 · 小时' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('combobox', { name: '记录时间 · 分钟' }).hasAttribute('disabled')).toBe(true);
  });
});
