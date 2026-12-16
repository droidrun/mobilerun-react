// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { expect, mock, test } from 'bun:test';
import { deferred } from './webrtc-test-fixture';
import { runHook, tick } from './test-hook-runner';
import type { UseDeviceStreamOptions, UseDeviceStreamResult } from './use-device-stream';

// Type-only check: extending the legacy options interface keeps compiling.
export interface PanelOptions extends UseDeviceStreamOptions {
  label: string;
}

async function harness() {
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  const stateWrites: unknown[] = [];
  const runner = await runHook<{ useDeviceStream: (options: unknown) => UseDeviceStreamResult }>(
    import.meta.dir + '/use-device-stream.ts',
    {
      stateWrites,
      setTimeout: (fn: () => void) => { timers.set(++nextTimer, fn); return nextTimer; },
      clearTimeout: (id: number) => { timers.delete(id); },
    },
  );
  const render = (options: unknown) => {
    runner.beginRender();
    const result = runner.module.exports.useDeviceStream(options);
    runner.flushEffects();
    return result;
  };
  return {
    render, unmount: runner.unmount, timers, stateWrites,
    fireTimers() {
      const tasks = [...timers.values()];
      timers.clear();
      tasks.forEach(fn => fn());
    },
  };
}

const info = { streamUrl: 'wss://stream.example/ws', streamToken: 'tok', state: 'ready' };
const noStream = { state: 'booting' };

test('a fresh device handle with the same id does not refetch on rerender', async () => {
  const refresh = mock(async () => info);
  const { render } = await harness();
  for (let i = 0; i < 3; i++) render({ device: { id: 'dev_1', refresh }, pollIntervalMs: 0 });
  await tick();
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('a client and device id fetch once across rerenders', async () => {
  const retrieve = mock(async (_id: string) => info);
  const client = { devices: { retrieve } };
  const { render } = await harness();
  render({ client, deviceId: 'dev_1', pollIntervalMs: 0 });
  render({ client, deviceId: 'dev_1', pollIntervalMs: 0 });
  await tick();
  expect(retrieve).toHaveBeenCalledTimes(1);
  expect(retrieve).toHaveBeenCalledWith('dev_1');
});

test('changing the device id refreshes the new handle and cancels the old poll', async () => {
  const oldRefresh = mock(async () => noStream);
  const newRefresh = mock(async () => info);
  const { render, fireTimers } = await harness();
  render({ device: { id: 'dev_1', refresh: oldRefresh }, pollIntervalMs: 20 });
  await tick();
  render({ device: { id: 'dev_2', refresh: newRefresh }, pollIntervalMs: 20 });
  await tick();
  fireTimers();
  await tick();
  expect(newRefresh).toHaveBeenCalledTimes(1);
  expect(oldRefresh).toHaveBeenCalledTimes(1);
});

test('a failed initial fetch retries, clears its error on success, and stops polling', async () => {
  const failure = new Error('temporary failure');
  const refresh = mock(async () => {
    if (refresh.mock.calls.length === 1) throw failure;
    return info;
  });
  const { render, unmount, fireTimers, timers } = await harness();
  const options = { device: { id: 'dev_1', refresh }, pollIntervalMs: 20 };
  render(options);
  await tick();
  expect(render(options).error).toBe(failure);
  fireTimers();
  await tick();
  const result = render(options);
  expect(result.error).toBeUndefined();
  expect(result.streamUrl).toBe(info.streamUrl);
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(timers.size).toBe(0);
  fireTimers();
  await tick();
  expect(refresh).toHaveBeenCalledTimes(2);
  unmount();
});

for (const end of ['unmount', 'disable', 'id change'] as const) {
  test(`a failed fetch does not keep polling after ${end}`, async () => {
    const refresh = mock(async () => { throw new Error('temporary failure'); });
    const { render, unmount, fireTimers, timers } = await harness();
    const options = { device: { id: 'dev_1', refresh }, pollIntervalMs: 20 };
    render(options);
    await tick();
    if (end === 'unmount') unmount();
    else if (end === 'disable') render({ ...options, enabled: false });
    else render({ ...options, device: { id: 'dev_2', refresh: async () => info } });
    expect(timers.size).toBe(0);
    fireTimers();
    await tick();
    expect(refresh).toHaveBeenCalledTimes(1);
    unmount();
  });
}

test('a permanent 404 failure keeps the error without retrying', async () => {
  const failure = { status: 404, message: 'device not found' };
  const refresh = mock(async () => { throw failure; });
  const { render, unmount, fireTimers, timers } = await harness();
  const options = { device: { id: 'dev_1', refresh }, pollIntervalMs: 20 };
  render(options);
  await tick();
  expect(render(options).error).toBe(failure);
  expect(timers.size).toBe(0);
  fireTimers();
  await tick();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(render(options).error).toBe(failure);
  unmount();
});

for (const status of [408, 429, 503]) {
  test(`a transient ${status} failure retries`, async () => {
    const failure = { status };
    const refresh = mock(async () => {
      if (refresh.mock.calls.length === 1) throw failure;
      return info;
    });
    const { render, unmount, fireTimers, timers } = await harness();
    const options = { device: { id: 'dev_1', refresh }, pollIntervalMs: 20 };
    render(options);
    await tick();
    expect(render(options).error).toBe(failure);
    expect(timers.size).toBe(1);
    fireTimers();
    await tick();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(render(options).error).toBeUndefined();
    expect(timers.size).toBe(0);
    unmount();
  });
}

test('resume calls the handle once, then fetches the device again and shows its state', async () => {
  let backend = { ...info, state: 'stopped' };
  const refresh = mock(async () => backend);
  const resume = mock(async () => { backend = { ...backend, state: 'ready' }; });
  const { render } = await harness();
  const options = { device: { id: 'dev_1', refresh, resume }, pollIntervalMs: 0 };
  const first = render(options);
  await tick();
  expect(render(options).state).toBe('stopped');
  await first.resume!();
  expect(resume).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(render(options).state).toBe('ready');
});

test('a failed readiness wait after the write rejects resume and still fetches again', async () => {
  let backend = { ...info, state: 'stopped' };
  const refresh = mock(async () => backend);
  const resume = mock(async () => {
    backend = { ...backend, state: 'ready' };
    throw new Error('ready timeout');
  });
  const { render } = await harness();
  const options = { device: { id: 'dev_1', refresh, resume }, pollIntervalMs: 0 };
  const first = render(options);
  await tick();
  const outcome = await first.resume!().then(() => 'resolved', (error: Error) => error.message);
  expect(outcome).toBe('ready timeout');
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(render(options).state).toBe('ready');
});

test('resume also resolves when its confirming fetch fails, and reports the error', async () => {
  const refresh = mock(async () => info);
  const onError = mock((_error: unknown) => {});
  const { render } = await harness();
  const options = { device: { id: 'dev_1', refresh, resume: async () => ({}) }, pollIntervalMs: 0, onError };
  const first = render(options);
  await tick();
  const failure = new Error('network down');
  refresh.mockImplementationOnce(async () => { throw failure; });
  expect(await first.resume!()).toBeUndefined();
  expect(onError).toHaveBeenCalledWith(failure);
  expect((render(options).error as Error).message).toBe('network down');
});

test('an older pending poll resolving first does not settle resume; its own fetch does', async () => {
  const older = deferred<typeof info>();
  const confirm = deferred<typeof info>();
  const refresh = mock(async () => ({ ...info, state: 'stopped' }));
  const { render } = await harness();
  const options = { device: { id: 'dev_1', refresh, resume: async () => ({}) }, pollIntervalMs: 0 };
  const first = render(options);
  await tick();
  refresh.mockImplementationOnce(() => older.promise);
  first.refetch();
  render(options);
  refresh.mockImplementationOnce(() => confirm.promise);
  let settled = false;
  const resumed = first.resume!().then(() => { settled = true; });
  await tick();
  expect(refresh).toHaveBeenCalledTimes(3);
  older.resolve({ ...info, state: 'stopped' });
  await tick();
  expect(settled).toBe(false);
  confirm.resolve({ ...info, state: 'ready' });
  await resumed;
  expect(settled).toBe(true);
  expect(render(options).state).toBe('ready');
});

test('an older poll result arriving after the confirming fetch does not overwrite its state', async () => {
  const older = deferred<typeof info>();
  const refresh = mock(async () => ({ ...info, state: 'stopped' }));
  const { render } = await harness();
  const options = { device: { id: 'dev_1', refresh, resume: async () => ({}) }, pollIntervalMs: 0 };
  const first = render(options);
  await tick();
  refresh.mockImplementationOnce(() => older.promise);
  first.refetch();
  render(options);
  refresh.mockImplementationOnce(async () => ({ ...info, state: 'ready' }));
  await first.resume!();
  expect(render(options).state).toBe('ready');
  older.resolve({ ...info, state: 'stopped' });
  await tick();
  expect(render(options).state).toBe('ready');
});

test('a confirming fetch that finds no stream URL hands over to the polling fetch', async () => {
  const refresh = mock(async () => info);
  const { render } = await harness();
  const options = { device: { id: 'dev_1', refresh, resume: async () => ({}) }, pollIntervalMs: 3000 };
  const first = render(options);
  await tick();
  refresh.mockImplementationOnce(async () => ({ ...info, streamUrl: '' }));
  await first.resume!();
  expect(refresh).toHaveBeenCalledTimes(2);
  render(options);
  await tick();
  expect(refresh).toHaveBeenCalledTimes(3);
});

test('unmounted while the SDK resume is pending: resume resolves, no fetch, no state update', async () => {
  const sdkResume = deferred<unknown>();
  const refresh = mock(async () => info);
  const { render, unmount, stateWrites } = await harness();
  const device = { id: 'dev_1', refresh, resume: () => sdkResume.promise };
  const first = render({ device, pollIntervalMs: 0 });
  await tick();
  const resumed = first.resume!();
  unmount();
  const writesBefore = stateWrites.length;
  sdkResume.resolve({});
  expect(await resumed).toBeUndefined();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(stateWrites.length).toBe(writesBefore);
});

test('unmounted while the SDK resume is pending: a rejection still rejects resume', async () => {
  const sdkResume = deferred<unknown>();
  const refresh = mock(async () => info);
  const { render, unmount, stateWrites } = await harness();
  const device = { id: 'dev_1', refresh, resume: () => sdkResume.promise };
  const first = render({ device, pollIntervalMs: 0 });
  await tick();
  const outcome = first.resume!().then(() => 'resolved', (error: Error) => error.message);
  unmount();
  const writesBefore = stateWrites.length;
  sdkResume.reject(new Error('ready timeout'));
  expect(await outcome).toBe('ready timeout');
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(stateWrites.length).toBe(writesBefore);
});

test('switching target during the confirming fetch: B does not settle A and A never shows on B', async () => {
  const confirmA = deferred<typeof info>();
  const fetchB = deferred<typeof info>();
  const refreshA = mock(async () => info);
  const refreshB = mock(() => fetchB.promise);
  const { render } = await harness();
  const deviceA = { id: 'dev_a', refresh: refreshA, resume: async () => ({}) };
  const first = render({ device: deviceA, pollIntervalMs: 0 });
  await tick();
  refreshA.mockImplementationOnce(() => confirmA.promise);
  let settled = false;
  const resumed = first.resume!().then(() => { settled = true; });
  await tick();
  const deviceB = { id: 'dev_b', refresh: refreshB, resume: async () => ({}) };
  const optionsB = { device: deviceB, pollIntervalMs: 0 };
  render(optionsB);
  await tick();
  fetchB.resolve({ ...info, streamUrl: 'wss://b.example/ws', state: 'ready' });
  await tick();
  expect(settled).toBe(false);
  confirmA.resolve({ ...info, streamUrl: 'wss://a.example/ws', state: 'ready' });
  await resumed;
  expect(settled).toBe(true);
  expect(render(optionsB).streamUrl).toBe('wss://b.example/ws');
});

test('a confirming fetch finishing after a target switch is not applied', async () => {
  const confirmA = deferred<typeof info>();
  const fetchB = deferred<typeof info>();
  const refreshA = mock(async () => info);
  const deviceA = { id: 'dev_a', refresh: refreshA, resume: async () => ({}) };
  const { render, stateWrites } = await harness();
  const first = render({ device: deviceA, pollIntervalMs: 0 });
  await tick();
  refreshA.mockImplementationOnce(() => confirmA.promise);
  const resumed = first.resume!();
  await tick();
  render({ device: { id: 'dev_b', refresh: () => fetchB.promise }, pollIntervalMs: 0 });
  await tick();
  const writesBefore = stateWrites.length;
  confirmA.resolve({ ...info, state: 'ready' });
  expect(await resumed).toBeUndefined();
  expect(stateWrites.length).toBe(writesBefore);
});

test('unmounted while the confirming fetch is pending: resume resolves and nothing is applied', async () => {
  const confirm = deferred<typeof info>();
  const refresh = mock(async () => info);
  const device = { id: 'dev_1', refresh, resume: async () => ({}) };
  const { render, unmount, stateWrites } = await harness();
  const first = render({ device, pollIntervalMs: 0 });
  await tick();
  refresh.mockImplementationOnce(() => confirm.promise);
  const resumed = first.resume!();
  await tick();
  unmount();
  const writesBefore = stateWrites.length;
  confirm.resolve({ ...info, state: 'ready' });
  expect(await resumed).toBeUndefined();
  expect(stateWrites.length).toBe(writesBefore);
});

test('a resume kept from device A rejects after the hook switched to device B', async () => {
  const refreshA = mock(async () => info);
  const refreshB = mock(async () => info);
  const resumeA = mock(async () => ({}));
  const resumeB = mock(async () => ({}));
  const { render } = await harness();
  const first = render({ device: { id: 'dev_a', refresh: refreshA, resume: resumeA }, pollIntervalMs: 0 });
  await tick();
  render({ device: { id: 'dev_b', refresh: refreshB, resume: resumeB }, pollIntervalMs: 0 });
  await tick();
  const outcome = first.resume!().then(() => 'resolved', (error: Error) => error.message);
  await tick();
  expect(await Promise.race([outcome, tick().then(() => 'pending')])).toContain('device changed');
  render({ device: { id: 'dev_b', refresh: refreshB, resume: resumeB }, pollIntervalMs: 0 });
  await tick();
  expect(resumeA).not.toHaveBeenCalled();
  expect(resumeB).not.toHaveBeenCalled();
  expect(refreshA).toHaveBeenCalledTimes(1);
  expect(refreshB).toHaveBeenCalledTimes(1);
});

test('resume is undefined without a handle method and on the client path', async () => {
  const { render } = await harness();
  const handle = render({ device: { id: 'dev_1', refresh: async () => info }, pollIntervalMs: 0 });
  const client = render({ client: { devices: { retrieve: async () => info } }, deviceId: 'dev_1', pollIntervalMs: 0 });
  expect(handle.resume).toBeUndefined();
  expect(client.resume).toBeUndefined();
});

// Literal metadata before and after the API removal; the original object stays available.
test.each([
  ['new', {
    id: 'dev_1', activeTaskId: '', assignedAt: null, createdAt: '2026-12-14T12:00:00Z',
    name: 'Test device', platform: 'android', state: 'ready', stateMessage: '',
    streamUrl: 'wss://stream.example/ws', taskCount: 0, terminatesAt: null,
    type: 'cloud', updatedAt: '2026-12-14T12:00:00Z',
  } satisfies NonNullable<UseDeviceStreamResult['device']>],
  ['old', {
    id: 'dev_1', activeTaskId: '', assignedAt: null, createdAt: '2026-12-14T12:00:00Z',
    name: 'Test device', platform: 'android', state: 'ready', stateMessage: '',
    streamUrl: 'wss://stream.example/ws', streamToken: 'stale-device-token',
    taskCount: 0, terminatesAt: null, type: 'cloud', updatedAt: '2026-12-14T12:00:00Z',
  } satisfies NonNullable<UseDeviceStreamResult['device']>],
] as const)('%s metadata returns URL/state without a stream credential field', async (_shape, metadata) => {
  const f = await harness();
  const options = { device: { id: 'dev_1', refresh: async () => metadata }, pollIntervalMs: 0 };
  f.render(options);
  await tick();
  const result = f.render(options);
  expect(result.streamUrl).toBe('wss://stream.example/ws');
  expect(result.state).toBe('ready');
  expect(result.device).toBe(metadata);
  expect(result).not.toHaveProperty('streamToken');
  f.unmount();
});
