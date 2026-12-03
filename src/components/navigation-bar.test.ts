// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { expect, mock, test } from 'bun:test';
import { runHook } from '../hooks/test-hook-runner';

type Node = { type: unknown; props: Record<string, unknown> };
type Mod = { NavigationBar: (p: { onAction: (k: string) => void; disabled?: boolean }) => Node };
const renderRoot = async () => {
  const runner = await runHook<Mod>(import.meta.dir + '/navigation-bar.tsx');
  runner.beginRender();
  return runner.module.exports.NavigationBar({ onAction: () => {} });
};

function buttons(tree: unknown): Node[] {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(buttons);
  const node = tree as Node;
  const own = typeof node.props?.['aria-label'] === 'string' ? [node] : [];
  return [...own, ...buttons(node.props?.children)];
}

async function render(disabled?: boolean) {
  const runner = await runHook<Mod>(import.meta.dir + '/navigation-bar.tsx');
  const onAction = mock((_key: string) => {});
  runner.beginRender();
  return { onAction, buttons: buttons(runner.module.exports.NavigationBar({ onAction, disabled })) };
}

test('Back, Home and Recent apps send BACK, HOME and RECENT', async () => {
  const { onAction, buttons: found } = await render();
  expect(found.map(b => b.props['aria-label'])).toEqual(['Back', 'Home', 'Recent apps']);
  for (const button of found) (button.props.onClick as () => void)();
  expect(onAction.mock.calls.map(c => c[0])).toEqual(['BACK', 'HOME', 'RECENT']);
});

test('disabled reaches every button', async () => {
  expect((await render(true)).buttons.every(b => b.props.disabled === true)).toBe(true);
  expect((await render(false)).buttons.some(b => b.props.disabled === true)).toBe(false);
});

test('every nav button is type=button so a host form is not submitted', async () => {
  const { buttons: found } = await render();
  expect(found.map(b => b.props.type)).toEqual(['button', 'button', 'button']);
});

test('the row is 36px high and does not shrink, the height the phone box reserves', async () => {
  const root = await renderRoot();
  expect(root.props.style).toEqual({ height: 36 });
  expect(String(root.props.className)).toContain('shrink-0');
});
