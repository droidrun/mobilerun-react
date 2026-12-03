// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolveDeviceStreamLabels, type DeviceStreamLabels } from '../lib/stream-error';
import { runHook } from '../hooks/test-hook-runner';
import { DeviceStream } from './device-stream';
import { StreamStatusPill } from './stream-status-pill';
import { StreamUnavailable } from './stream-unavailable';

// Compile-time: a labels object written against the previous twelve keys stays assignable.
const previousLabels: DeviceStreamLabels = {
  connecting: 'a', disconnected: 'b', unavailable: 'c', retry: 'd', microphone: 'e', camera: 'f',
  stopMicrophone: 'g', stopCamera: 'h', publishStarting: 'i', publishPermissionDenied: 'j',
  publishNotAllowed: 'k', publishFailed: 'l',
};

const custom = { unavailable: 'Telefon nicht erreichbar', retry: 'Nochmal', connecting: 'Verbinde', disconnected: 'Getrennt' };

describe('labels', () => {
  test('defaults stay English and an undefined override falls back', () => {
    expect(resolveDeviceStreamLabels()).toEqual({
      connecting: 'connecting',
      disconnected: 'reconnecting',
      unavailable: 'device stream unavailable',
      retry: 'Retry',
      microphone: 'Microphone',
      camera: 'Camera',
      stopMicrophone: 'Stop microphone',
      stopCamera: 'Stop camera',
      publishStarting: 'Starting inputs',
      publishPermissionDenied: 'Microphone or camera permission denied',
      publishNotAllowed: 'Publishing is not allowed',
      publishFailed: 'Could not publish inputs',
      back: 'Back',
      home: 'Home',
      recentApps: 'Recent apps',
      resume: 'Resume device',
      stopped: 'Device stopped',
      starting: 'Starting',
    });
    expect(resolveDeviceStreamLabels({ retry: undefined, unavailable: 'x' })).toMatchObject({ retry: 'Retry', unavailable: 'x' });
  });

  test('labels written against the previous keys fall back to English for the new ones', () => {
    expect(resolveDeviceStreamLabels(previousLabels)).toMatchObject({ connecting: 'a', back: 'Back', starting: 'Starting' });
  });

  test('the idle and the connecting pill come from labels', () => {
    const idle = renderToStaticMarkup(<DeviceStream hasControl labels={custom} />);
    expect(idle).toContain('Verbinde');
    expect(idle).not.toContain('>connecting<');
    const connecting = renderToStaticMarkup(<DeviceStream hasControl streamUrl="wss://example.invalid/s" tokenProvider={async () => 'k'} labels={custom} />);
    expect(connecting).toContain('Verbinde');
    expect(connecting).not.toContain('>connecting<');
  });

  test('an explicit placeholderLabel still wins over labels.connecting', () => {
    expect(renderToStaticMarkup(<DeviceStream hasControl placeholderLabel="booting" labels={custom} />)).toContain('booting');
  });

  test('the unavailable view renders both strings from labels with no English left', () => {
    const html = renderToStaticMarkup(<StreamUnavailable labels={custom} onRetry={() => {}} />);
    expect(html).toContain('Telefon nicht erreichbar');
    expect(html).toContain('Nochmal');
    expect(html).not.toContain('Retry');
    expect(html).not.toContain('unavailable');
  });

  test('the Retry button sets a foreground color of its own', () => {
    const html = renderToStaticMarkup(<StreamUnavailable labels={resolveDeviceStreamLabels()} onRetry={() => {}} />);
    expect(html).toMatch(/<button[^>]*class="[^"]*\btext-foreground\b/);
  });
});

test('the component root carries the class the scoped CSS variables hang on', () => {
  expect(renderToStaticMarkup(<DeviceStream hasControl />)).toContain('mobilerun-device-stream');
});

describe('navigation row and stopped device', () => {
  const url = 'wss://example.invalid/s';
  const german = { back: 'Zurück', home: 'Start', recentApps: 'Letzte Apps', resume: 'Gerät starten', stopped: 'Gerät gestoppt' };

  test('a stream URL shows Back, Home and Recent apps under the video, disabled until connected', () => {
    const html = renderToStaticMarkup(<DeviceStream hasControl streamUrl={url} tokenProvider={async () => 'k'} />);
    expect(html).toContain('mobilerun-navigation-bar');
    for (const name of ['Back', 'Home', 'Recent apps']) expect(html).toContain(`aria-label="${name}"`);
    const row = html.slice(html.indexOf('mobilerun-navigation-bar'));
    expect(row.match(/<button[^>]*disabled=""/g)).toHaveLength(3);
    expect(html.indexOf('device-stream-wrapper')).toBeLessThan(html.indexOf('mobilerun-navigation-bar'));
  });

  test('hideNavigation removes the row', () => {
    const html = renderToStaticMarkup(<DeviceStream hasControl hideNavigation streamUrl={url} tokenProvider={async () => 'k'} />);
    expect(html).not.toContain('mobilerun-navigation-bar');
  });

  test('without a stream URL there is no row', () => {
    expect(renderToStaticMarkup(<DeviceStream hasControl />)).not.toContain('mobilerun-navigation-bar');
  });

  test('a stopped device shows the pill and the Play button and never mounts the stream or the row', () => {
    const html = renderToStaticMarkup(
      <DeviceStream hasControl streamUrl={url} deviceState="stopped" onResume={async () => {}} />,
    );
    expect(html).toContain('Device stopped');
    expect(html).toContain('aria-label="Resume device"');
    expect(html).not.toContain('device-stream-wrapper');
    expect(html).not.toContain('mobilerun-navigation-bar');
  });

  test('a stopped device without onResume shows the pill only', () => {
    const html = renderToStaticMarkup(<DeviceStream hasControl deviceState="stopped" />);
    expect(html).toContain('Device stopped');
    expect(html).not.toContain('Resume device');
  });

  test('hideResumeButton keeps the pill and drops the Play button even with onResume', () => {
    const html = renderToStaticMarkup(
      <DeviceStream hasControl hideResumeButton deviceState="stopped" onResume={async () => {}} />,
    );
    expect(html).toContain('Device stopped');
    expect(html).not.toContain('Resume device');
  });

  test('another device state leaves the stream in place', () => {
    const html = renderToStaticMarkup(
      <DeviceStream hasControl streamUrl={url} deviceState="ready" tokenProvider={async () => 'k'} />,
    );
    expect(html).toContain('device-stream-wrapper');
    expect(html).not.toContain('Device stopped');
  });

  test('labels replace the new texts', () => {
    const stopped = renderToStaticMarkup(
      <DeviceStream hasControl deviceState="stopped" onResume={async () => {}} labels={german} />,
    );
    expect(stopped).toContain('Gerät gestoppt');
    expect(stopped).toContain('aria-label="Gerät starten"');
    const live = renderToStaticMarkup(
      <DeviceStream hasControl streamUrl={url} tokenProvider={async () => 'k'} labels={german} />,
    );
    for (const name of ['Zurück', 'Start', 'Letzte Apps']) expect(live).toContain(`aria-label="${name}"`);
    expect(live).not.toContain('aria-label="Back"');
  });
});

describe('status pill icon', () => {
  test('defaults to the spinner', () => {
    expect(renderToStaticMarkup(<StreamStatusPill label="x" />)).toContain('animate-spin');
  });

  test('power shows the power symbol and does not spin', () => {
    const html = renderToStaticMarkup(<StreamStatusPill label="x" icon="power" />);
    expect(html).toContain('lucide-power');
    expect(html).not.toContain('animate-spin');
  });
});

describe('phone box, control channel and stop report', () => {
  type Node = { type: unknown; props: Record<string, any> };
  type Mount = { DeviceStream: (props: Record<string, unknown>, ref: null) => Node };
  const url = 'wss://example.invalid/s';

  function find(tree: unknown, match: (node: Node) => boolean): Node | undefined {
    if (!tree || typeof tree !== 'object') return undefined;
    if (Array.isArray(tree)) return tree.map(child => find(child, match)).find(Boolean);
    const node = tree as Node;
    if (match(node)) return node;
    return find(node.props?.children, match);
  }

  const events = { addEventListener: () => {}, removeEventListener: () => {} };

  // The RemoteControl module is replaced by a stub so its props can be read and called.
  async function mount(initial: Record<string, unknown> = {}) {
    const globals = {
      setTimeout: () => 1,
      clearTimeout: () => {},
      navigator: { onLine: true },
      window: events,
      document: { ...events, visibilityState: 'visible' },
    };
    const stubs = { './remote-control': 'export const RemoteControl = () => null;' };
    const runner = await runHook<Mount>(import.meta.dir + '/device-stream.tsx', globals, { stubs });
    let props: Record<string, unknown> = {
      hasControl: true,
      streamUrl: url,
      tokenProvider: async () => 'k',
      ...initial,
    };
    // `attach` runs after the render and before its effects, as a ref would be set by React.
    const render = (next: Record<string, unknown> = {}, attach?: (tree: Node) => void) => {
      props = { ...props, ...next };
      runner.beginRender();
      const tree = runner.module.exports.DeviceStream(props, null);
      attach?.(tree);
      runner.flushEffects();
      return tree;
    };
    const remote = (tree: Node) => find(tree, node => 'onControlChannelChange' in (node.props ?? {}))!.props;
    const navNode = (tree: Node) => find(tree, node => 'onAction' in (node.props ?? {}));
    const nav = (tree: Node) => navNode(tree)!.props;
    const box = (tree: Node) =>
      find(tree, node => String(node.props?.className).includes('mobilerun-phone-box'))!;
    return { render, remote, nav, navNode, box, unmount: runner.unmount };
  }

  async function connectedStream(extra: Record<string, unknown> = {}) {
    const view = await mount(extra);
    const first = view.render();
    view.remote(first).onConnectionStateChange(true);
    return { ...view, tree: view.render() };
  }

  test('the video and the row share one box sized with the row height and the default ratio', async () => {
    const { render, box, navNode } = await mount();
    const tree = render();
    expect(box(tree).props.style.width).toBe('min(100cqw, calc((100cqh - 36px) * 0.45))');
    expect(find(box(tree), node => 'onAction' in (node.props ?? {}))).toBeDefined();
    expect(navNode(tree)).toBeDefined();
  });

  test('hideNavigation leaves the box without a row and reserves no height', async () => {
    const { render, box, navNode } = await mount({ hideNavigation: true });
    const tree = render();
    expect(navNode(tree)).toBeUndefined();
    expect(box(tree).props.style.width).toBe('min(100cqw, calc((100cqh - 0px) * 0.45))');
  });

  test('loadedmetadata and resize events set the ratio and a new stream resets it', async () => {
    const { render, box } = await mount();
    type Listener = { fn: (event: unknown) => void; capture: unknown };
    const listeners = new Map<string, Listener>();
    const area = {
      addEventListener: (name: string, fn: Listener['fn'], capture: unknown) => {
        listeners.set(name, { fn, capture });
      },
      removeEventListener: () => {},
    };
    const videoArea = (tree: Node) => find(tree, node => 'aspectRatio' in (node.props?.style ?? {}))!;
    render({}, tree => { videoArea(tree).props.ref.current = area; });
    expect([...listeners.keys()].sort()).toEqual(['loadedmetadata', 'resize']);
    expect([...listeners.values()].map(l => l.capture)).toEqual([true, true]);
    listeners.get('loadedmetadata')!.fn({ target: { videoWidth: 1080, videoHeight: 1920 } });
    const sized = render();
    expect(box(sized).props.style.width).toBe('min(100cqw, calc((100cqh - 36px) * 0.5625))');
    expect(videoArea(sized).props.style.aspectRatio).toBe(0.5625);
    listeners.get('resize')!.fn({ target: { videoWidth: 1920, videoHeight: 1080 } });
    expect(box(render()).props.style.width).toContain('* 1.7777');
    listeners.get('resize')!.fn({ target: { videoWidth: 0, videoHeight: 0 } });
    expect(box(render()).props.style.width).toContain('* 1.7777');
    render({ streamUrl: 'wss://example.invalid/other' });
    expect(box(render()).props.style.width).toContain('* 0.45)');
  });

  test('a connected peer with a closed control channel keeps the keys off until it opens', async () => {
    const { render, remote, nav, tree } = await connectedStream();
    expect(nav(tree).disabled).toBe(true);
    remote(tree).onControlChannelChange(true);
    expect(nav(render()).disabled).toBe(false);
    remote(tree).onControlChannelChange(false);
    expect(nav(render()).disabled).toBe(true);
  });

  test('the keys stay disabled without control even when the channel is open', async () => {
    const { render, remote, nav, tree } = await connectedStream();
    remote(tree).onControlChannelChange(true);
    expect(nav(render({ hasControl: false })).disabled).toBe(true);
  });

  test('a stopped device that was connected reports a disconnect once', async () => {
    const onConnectionStateChange = mock((_connected: boolean) => {});
    const { render, remote } = await mount({ onConnectionStateChange });
    remote(render()).onConnectionStateChange(true);
    render();
    render({ deviceState: 'stopped' });
    render({ deviceState: 'stopped' });
    expect(onConnectionStateChange.mock.calls.map(call => call[0])).toEqual([true, false]);
  });

  test('a stopped device that never connected reports nothing', async () => {
    const onConnectionStateChange = mock((_connected: boolean) => {});
    const { render } = await mount({ onConnectionStateChange });
    render();
    render({ deviceState: 'stopped' });
    expect(onConnectionStateChange).not.toHaveBeenCalled();
  });

  test('resuming a stopped device starts with the keys disabled until the new channel opens', async () => {
    const { render, remote, nav, tree } = await connectedStream();
    remote(tree).onControlChannelChange(true);
    expect(nav(render()).disabled).toBe(false);
    render({ deviceState: 'stopped' });
    render({ deviceState: 'ready' });
    const again = render();
    remote(again).onConnectionStateChange(true);
    expect(nav(render()).disabled).toBe(true);
  });
});

describe('RemoteControl control channel report', () => {
  type Mount = { RemoteControl: (props: Record<string, unknown>, ref: null) => unknown };

  function fakeChannel(readyState: string) {
    const listeners = new Map<string, Set<() => void>>();
    return {
      readyState,
      listeners,
      addEventListener: (name: string, fn: () => void) => {
        listeners.set(name, (listeners.get(name) ?? new Set()).add(fn));
      },
      removeEventListener: (name: string, fn: () => void) => listeners.get(name)?.delete(fn),
      emit: (name: string) => listeners.get(name)?.forEach(fn => fn()),
    };
  }

  async function mount(isConnected: boolean, channel: ReturnType<typeof fakeChannel> | null) {
    const connection = {
      publisher: {},
      wsRef: { current: null },
      hoverChannelRef: { current: null },
      dataChannelRef: { current: channel },
      isConnected,
      pendingScreenshotResolversRef: { current: new Map() },
      pendingScreenshotRejectersRef: { current: new Map() },
    };
    const stubs = {
      '../hooks/use-webrtc-connection': 'export const useWebRtcConnection = () => rcConnection;',
      '../hooks/use-scrcpy-input':
        'export const useScrcpyInput = () => ({ handleInteraction() {}, handleKeyboard() {} });',
    };
    const globals = { rcConnection: connection };
    const runner = await runHook<Mount>(import.meta.dir + '/remote-control.tsx', globals, { stubs });
    const reports: boolean[] = [];
    const onControlChannelChange = (open: boolean) => reports.push(open);
    runner.beginRender();
    runner.module.exports.RemoteControl({ onControlChannelChange }, null);
    runner.flushEffects();
    return { reports, unmount: runner.unmount };
  }

  test('an open channel reports true, a closed one reports false and a later open reports true', async () => {
    const open = await mount(true, fakeChannel('open'));
    expect(open.reports).toEqual([true]);
    const channel = fakeChannel('connecting');
    const waiting = await mount(true, channel);
    expect(waiting.reports).toEqual([false]);
    channel.emit('open');
    channel.emit('close');
    channel.emit('open');
    channel.emit('error');
    expect(waiting.reports).toEqual([false, true, false, true, false]);
  });

  test('tearing the connection down reports false and stops listening', async () => {
    const channel = fakeChannel('open');
    const view = await mount(true, channel);
    view.unmount();
    expect(view.reports).toEqual([true, false]);
    expect([...channel.listeners.values()].every(set => set.size === 0)).toBe(true);
  });

  test('nothing is reported before the peer connection is up', async () => {
    const view = await mount(false, fakeChannel('open'));
    expect(view.reports).toEqual([]);
  });
});
