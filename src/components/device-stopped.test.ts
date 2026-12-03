// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { expect, mock, test } from 'bun:test';
import { resolveDeviceStreamLabels } from '../lib/stream-error';
import { runHook, tick } from '../hooks/test-hook-runner';

type Node = { type: unknown; props: Record<string, unknown> };
type Mod = { DeviceStopped: (p: { labels: unknown; onResume?: () => Promise<void> }) => unknown };

const labels = resolveDeviceStreamLabels();

function find(tree: unknown, match: (n: Node) => boolean): Node | undefined {
  if (!tree || typeof tree !== 'object') return undefined;
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const hit = find(child, match);
      if (hit) return hit;
    }
    return undefined;
  }
  const node = tree as Node;
  if (match(node)) return node;
  return find(node.props?.children, match);
}

async function view() {
  const runner = await runHook<Mod>(import.meta.dir + '/device-stopped.tsx');
  const render = (onResume?: () => Promise<void>) => {
    runner.beginRender();
    return runner.module.exports.DeviceStopped({ labels, onResume });
  };
  const pill = (tree: unknown) => find(tree, n => typeof n.props?.label === 'string')?.props.label;
  const icon = (tree: unknown) => find(tree, n => typeof n.props?.label === 'string')?.props.icon;
  const button = (tree: unknown) => find(tree, n => n.props?.['aria-label'] === 'Resume device');
  return { render, pill, icon, button, stateWrites: () => runner };
}

test('click calls onResume once, hides the button and shows Starting', async () => {
  const { render, pill, button } = await view();
  const onResume = mock(() => new Promise<void>(() => {}));
  const first = render(onResume);
  expect(pill(first)).toBe('Device stopped');
  (button(first)!.props.onClick as () => void)();
  expect(onResume).toHaveBeenCalledTimes(1);
  const second = render(onResume);
  expect(pill(second)).toBe('Starting');
  expect(button(second)).toBeUndefined();
});

test('a rejected onResume brings the button back', async () => {
  const { render, pill, button } = await view();
  const first = render(async () => { throw new Error('refused'); });
  (button(first)!.props.onClick as () => void)();
  await tick();
  const second = render(async () => {});
  expect(pill(second)).toBe('Device stopped');
  expect(button(second)).toBeDefined();
});

test('an onResume that resolves while the device stays stopped brings the button back', async () => {
  const { render, pill, button } = await view();
  const first = render(async () => {});
  (button(first)!.props.onClick as () => void)();
  expect(pill(render(async () => {}))).toBe('Starting');
  await tick();
  const second = render(async () => {});
  expect(pill(second)).toBe('Device stopped');
  expect(button(second)).toBeDefined();
});

test('without onResume there is no button', async () => {
  const { render, button } = await view();
  expect(button(render())).toBeUndefined();
});

test('the stopped pill carries the power icon and the resuming pill the spinner', async () => {
  const { render, icon, button } = await view();
  const onResume = () => new Promise<void>(() => {});
  const first = render(onResume);
  expect(icon(first)).toBe('power');
  (button(first)!.props.onClick as () => void)();
  expect(icon(render(onResume))).toBe('spinner');
});
