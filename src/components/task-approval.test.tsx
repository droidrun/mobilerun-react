// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { runHook } from '../hooks/test-hook-runner';
import type { ApprovalDecision, PendingApproval } from '../lib/task-approval';
import { TaskApproval, type TaskApprovalProps } from './task-approval';

const captcha: PendingApproval = {
  approvalId: 'approval-1',
  expiresAt: '2026-01-01T00:10:00.000Z',
  kind: 'user_action',
  details: { reason: 'captcha', label: 'Solve it', targetPackage: 'com.shop' },
};

function render(approval: PendingApproval, props: Partial<TaskApprovalProps> = {}) {
  return renderToStaticMarkup(<TaskApproval approval={approval} onDecide={() => {}} {...props} />);
}

test('CAPTCHA shows instructions, the App fact and both decisions, starting on the phone', () => {
  const html = render(captcha, { device: <div>Live phone</div> });
  expect(html).toContain('>Solve the CAPTCHA</h3>');
  expect(html).toContain('>Solve it on the phone, then continue.</p>');
  expect(html).toContain('>App</dt>');
  expect(html).toContain('>com.shop</dd>');
  expect(html).toContain('>Solved, continue</button>');
  expect(html).toContain('>Cancel task</button>');
  expect(html).toContain('data-mobile-view="device"');
  expect(html).toContain('>Live phone</div>');
});

test('another user action shows the API label and omits the App fact when absent', () => {
  const approval = { ...captcha, details: { reason: 'verification', label: 'Confirm your sign-in.' } };
  const html = render(approval);
  expect(html).toContain('>Action needed</h3>');
  expect(html).toContain('>Confirm your sign-in.</p>');
  expect(html).toContain('>Done, continue</button>');
  expect(html).toContain('>Cancel task</button>');
  expect(html).not.toContain('>App</dt>');
  expect(html).not.toContain('data-mobile-view=');
});

test('user-action labels override the built-in copy', () => {
  const labels = {
    captchaTitle: 'CAPTCHA lösen',
    captchaInstruction: 'Am Telefon lösen.',
    captchaApprove: 'Gelöst, weiter',
    userActionTitle: 'Aktion erforderlich',
    userActionApprove: 'Fertig, weiter',
    userActionDeny: 'Aufgabe abbrechen',
  };
  const captchaHtml = render(captcha, { labels });
  expect(captchaHtml).toContain('>CAPTCHA lösen</h3>');
  expect(captchaHtml).toContain('>Am Telefon lösen.</p>');
  expect(captchaHtml).toContain('>Gelöst, weiter</button>');
  expect(captchaHtml).toContain('>Aufgabe abbrechen</button>');

  const approval = { ...captcha, details: { reason: 'verification', label: 'Confirm it.' } };
  const actionHtml = render(approval, { labels });
  expect(actionHtml).toContain('>Aktion erforderlich</h3>');
  expect(actionHtml).toContain('>Fertig, weiter</button>');
  expect(actionHtml).toContain('>Aufgabe abbrechen</button>');
});

test('payment cards and unrecognized approvals retain the existing copy', () => {
  const payment = {
    ...captcha,
    kind: 'payment_card',
    details: { label: 'Visa 4242', targetPackage: 'com.shop', targetHost: 'shop.example' },
  };
  const cardHtml = render(payment, { device: <div>Live phone</div> });
  expect(cardHtml).toContain('>Approve payment</h3>');
  expect(cardHtml).toContain('>Visa 4242</dd>');
  expect(cardHtml).toContain('>shop.example</dd>');
  expect(cardHtml).toContain('>Approve</button>');
  expect(cardHtml).toContain('>Deny</button>');
  expect(cardHtml).toContain('data-mobile-view="details"');

  const unknown = { ...captcha, kind: 'future_kind' };
  const invalid = { ...captcha, details: { reason: 'captcha' } };
  for (const approval of [unknown, invalid]) {
    const html = render(approval);
    expect(html).toContain('>Waiting for approval</h3>');
    expect(html).toContain('>Approve</button>');
    expect(html).toContain('>Deny</button>');
  }
});

type TestElement = {
  props: {
    children?: unknown;
    onClick?: () => void;
    'data-mobile-view'?: string;
  };
};

function findElement(tree: unknown, match: (node: TestElement) => boolean): TestElement | undefined {
  if (Array.isArray(tree)) return tree.map(child => findElement(child, match)).find(Boolean);
  if (typeof tree !== 'object' || tree === null || !('props' in tree)) return undefined;
  const node = tree as TestElement;
  if (match(node)) return node;
  return findElement(node.props.children, match);
}

function button(tree: TestElement, label: string) {
  return findElement(tree, node => (
    typeof node.props.onClick === 'function'
    && Array.isArray(node.props.children)
    && node.props.children.includes(label)
  ))!.props.onClick!;
}

test('CAPTCHA buttons forward the approve and deny decisions', async () => {
  const runner = await runHook<{ TaskApproval: typeof TaskApproval }>(
    import.meta.dir + '/task-approval.tsx',
    {},
    { stubs: { './ui/button': 'export const Button = () => null;' } },
  );
  const onDecide = mock((_decision: ApprovalDecision) => {});
  const card = runner.module.exports.TaskApproval({ approval: captcha, onDecide })!;
  const renderCard = card.type as (props: typeof card.props) => TestElement;
  runner.beginRender();
  const tree = renderCard(card.props);
  button(tree, 'Solved, continue')();
  button(tree, 'Cancel task')();
  expect(onDecide.mock.calls).toEqual([['approve'], ['deny']]);
  runner.unmount();
});

test('a late device opens its view and refreshing the approval preserves the selected view', async () => {
  const runner = await runHook<{ TaskApproval: typeof TaskApproval }>(
    import.meta.dir + '/task-approval.tsx',
    {},
    { stubs: { './ui/button': 'export const Button = () => null;' } },
  );
  const onDecide = () => {};
  const device = <div>Live phone</div>;
  function renderCard(approval: PendingApproval, device?: TaskApprovalProps['device']) {
    const card = runner.module.exports.TaskApproval({ approval, device, onDecide })!;
    const component = card.type as (props: typeof card.props) => TestElement;
    runner.beginRender();
    const tree = component(card.props);
    runner.flushEffects();
    return tree;
  }
  function mobileView(tree: TestElement) {
    return findElement(tree, node => 'data-mobile-view' in node.props)?.props['data-mobile-view'];
  }

  expect(mobileView(renderCard(captcha))).toBeUndefined();
  renderCard(captcha, device);
  const deviceView = renderCard(captcha, device);
  expect(mobileView(deviceView)).toBe('device');

  button(deviceView, 'Details')();
  const refreshed = { ...captcha };
  renderCard(refreshed, device);
  expect(mobileView(renderCard(refreshed, device))).toBe('details');
  runner.unmount();
});
