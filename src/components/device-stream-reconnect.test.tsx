// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import * as reconnect from '../hooks/use-stream-reconnect';

type ReconnectArgs = Parameters<typeof reconnect.useStreamReconnect>[0];
const seen: ReconnectArgs[] = [];
const actual = { ...reconnect };

// Pass-through spy: records what DeviceStream hands the reconnect controller.
mock.module('../hooks/use-stream-reconnect', () => ({
  ...actual,
  useStreamReconnect: (args: ReconnectArgs) => {
    seen.push(args);
    return actual.useStreamReconnect(args);
  },
}));
const { DeviceStream } = await import('./device-stream');

const url = 'wss://example.invalid/s';
const render = (deviceState?: string) =>
  renderToStaticMarkup(<DeviceStream hasControl streamUrl={url} deviceState={deviceState} tokenProvider={async () => 'k'} />);

beforeEach(() => { seen.length = 0; });

test('the reconnect controller is disabled while the device is stopped', () => {
  render('stopped');
  expect(seen.at(-1)?.enabled).toBe(false);
});

test('the reconnect controller is enabled again for a retained URL once the device is ready', () => {
  render('ready');
  expect(seen.at(-1)?.enabled).toBe(true);
  render(undefined);
  expect(seen.at(-1)?.enabled).toBe(true);
});

test('the reconnect controller stays disabled without a URL', () => {
  renderToStaticMarkup(<DeviceStream hasControl deviceState="ready" />);
  expect(seen.at(-1)?.enabled).toBe(false);
});

test('historical static credentials do not enter the reconnect target', () => {
  const historical = { streamToken: 'stale-device-token' };
  renderToStaticMarkup(<DeviceStream {...historical} hasControl streamUrl={url} tokenProvider={async () => 'fresh'} />);
  expect(seen.at(-1)?.target).toEqual({ url: 'wss://example.invalid/s' });
  expect(seen.at(-1)?.targetKey).toBe('wss://example.invalid/s');
});
