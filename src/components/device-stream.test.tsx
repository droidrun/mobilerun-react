// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolveDeviceStreamLabels, type DeviceStreamLabels } from '../lib/stream-error';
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
