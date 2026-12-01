// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CustomTodoComposer } from './timeline-custom-todos.js';

it('keeps the todo draft open when a recurrence unit is chosen in the portalled list', async () => {
  Element.prototype.scrollIntoView = vi.fn();
  render(<CustomTodoComposer childId="child-1" onAdded={vi.fn()} onChanged={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '添加日常待办...' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '记录阅读' } });
  fireEvent.click(screen.getByTitle('设置重复'));
  fireEvent.click(screen.getByRole('button', { name: '自定义' }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: '重复周期单位' }), { key: 'Enter' });
  const week = await screen.findByRole('option', { name: '周' });
  fireEvent.mouseDown(week);
  fireEvent.click(week);
  fireEvent.click(screen.getByRole('button', { name: '确定' }));

  expect(screen.getByDisplayValue('记录阅读')).toBeTruthy();
  expect(screen.getByRole('button', { name: '每周' })).toBeTruthy();
});
