'use client';
// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Mobilerun } from '@mobilerun/sdk';

/**
 * The device object as returned by `@mobilerun/sdk`. Derived from the client so
 * this package stays in lock-step with whatever SDK version the consumer
 * installs (peer dependency) instead of pinning a copied type.
 */
type SdkDevice = Awaited<ReturnType<Mobilerun['devices']['retrieve']>>;

/**
 * The part of an `@mobilerun/sdk` device object (`sdk.devices.get(id)`) this
 * hook needs. Structural so these types compile against `@mobilerun/sdk` < 6.2,
 * which has no `Device` export.
 */
export interface SdkDeviceHandle {
  id: string;
  /**
   * The client behind the handle. With `id` it keys the effect, so a fresh
   * handle per render does not refetch.
   */
  api?: unknown;
  /** Re-fetches the device and resolves with its current info. */
  refresh(): PromiseLike<SdkDevice>;
  /** Resumes a stopped device (SDK 6.2+). Handles without it make the hook return no `resume`. */
  resume?(options?: { waitReady?: boolean; readyTimeoutMs?: number }): PromiseLike<unknown>;
}

interface UseDeviceStreamBase {
  /** Pause fetching when false (e.g. dialog closed). Defaults to true. */
  enabled?: boolean;
  /**
   * While the device has no `streamUrl` yet (still spinning up), re-fetch every
   * `pollIntervalMs`. Failed fetches retry at the same interval for transient
   * errors, excluding 4xx statuses except 408/429. Set to 0 to disable polling.
   * Defaults to 3000ms.
   */
  pollIntervalMs?: number;
  /** Called for every failed fetch attempt. */
  onError?: (error: unknown) => void;
}

/** Options for a configured `Mobilerun` client plus a device id. */
export interface UseDeviceStreamOptions extends UseDeviceStreamBase {
  /** A configured `@mobilerun/sdk` client instance. */
  client: Mobilerun;
  /** The device to stream. */
  deviceId: string;
  device?: undefined;
}

/** Options for an SDK device object from `sdk.devices.get(id)` (SDK 6.2+). */
export interface UseDeviceStreamDeviceOptions extends UseDeviceStreamBase {
  device: SdkDeviceHandle;
  client?: undefined;
  deviceId?: undefined;
}

export interface UseDeviceStreamResult {
  /** WebRTC signaling URL — feed straight into `<DeviceStream streamUrl />`. */
  streamUrl?: string;
  /** @deprecated Device token (legacy). Obtain a fresh stream token from your backend with `<DeviceStream tokenProvider />`. */
  streamToken?: string;
  /** The device's lifecycle state (`ready`, `assigned`, ...). */
  state?: string;
  /** The full device object from the SDK, if loaded. */
  device?: SdkDevice;
  /** True until the first fetch resolves. */
  isLoading: boolean;
  /** The last fetch error, if any. */
  error?: unknown;
  /**
   * Re-fetch the stream URL and device state. Wire this into
   * `<DeviceStream onStreamHealed={refetch} />` so a reconnect pulls a fresh URL.
   */
  refetch: () => void;
  /**
   * Resumes the stopped device and re-fetches its state, resolving once the device is ready
   * (`Device.resume`, SDK 6.2+) and that re-fetch has finished, whether it succeeded or failed.
   * Pass it to `<DeviceStream onResume={resume} />` together with `deviceState={state}`. Rejects
   * with the API's error, e.g. for a device that cannot be resumed, and when the device handle
   * changed since this function was created. Undefined on the `{ client, deviceId }` path and for
   * handles without `resume`.
   */
  resume?: () => Promise<void>;
}

/**
 * Resolves the WebRTC stream URL and device state via `@mobilerun/sdk`,
 * polling while the device is still coming up. Pair with `<DeviceStream />`:
 *
 * ```tsx
 * const { streamUrl, state, refetch } = useDeviceStream({ device });
 * // getFreshStreamToken calls your authenticated backend's stream-token endpoint.
 * return (
 *   <DeviceStream
 *     streamUrl={streamUrl}
 *     tokenProvider={getFreshStreamToken}
 *     hasControl
 *     placeholderLabel={state}
 *     onStreamHealed={refetch}
 *   />
 * );
 * ```
 *
 * `device` comes from `sdk.devices.get(id)`. An existing `{ client, deviceId }`
 * call keeps working.
 */
export function useDeviceStream({
  client,
  deviceId,
  device: deviceHandle,
  enabled = true,
  pollIntervalMs = 3000,
  onError,
}: UseDeviceStreamOptions | UseDeviceStreamDeviceOptions): UseDeviceStreamResult {
  const [loaded, setLoaded] = useState<{ targetId: string; device: SdkDevice } | undefined>(undefined);
  const [isLoading, setIsLoading] = useState<boolean>(enabled);
  const [error, setError] = useState<unknown>(undefined);

  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  // Keyed by id + client, not handle identity: a fresh handle per render is fine.
  const targetId = deviceHandle?.id ?? deviceId;
  const source = deviceHandle?.api ?? client;
  // Hide the old URL in the switch render, before effects or a backoff retry can run.
  const device = loaded?.targetId === targetId ? loaded?.device : undefined;

  // Bumping this triggers a re-fetch without changing the polling cadence.
  const [fetchEpoch, setFetchEpoch] = useState(0);
  const refetch = useCallback(() => setFetchEpoch((e) => e + 1), []);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Every device fetch takes a number when it starts; an older result never replaces a newer one.
  const lastStartedFetch = useRef(0);
  const lastAppliedFetch = useRef(0);
  const applyFetched = (fetchNumber: number, id: string, next: SdkDevice) => {
    if (fetchNumber <= lastAppliedFetch.current) return;
    lastAppliedFetch.current = fetchNumber;
    setLoaded({ targetId: id, device: next });
    setError(undefined);
  };

  const hasResume = !!deviceHandle?.resume;
  const handleRef = useRef(deviceHandle);
  handleRef.current = deviceHandle;
  const stillCurrent = () => mounted.current && handleRef.current?.id === targetId;
  // The fetch that confirms a resume. It settles when this fetch has, never because of another one.
  const confirmResume = async (handle: SdkDeviceHandle) => {
    if (!stillCurrent()) return;
    const fetchNumber = ++lastStartedFetch.current;
    try {
      const next = await handle.refresh();
      if (!stillCurrent()) return;
      applyFetched(fetchNumber, handle.id, next);
      // Nobody polls for a device that is still coming up: hand over to the fetch effect.
      if (!next.streamUrl && pollIntervalMs > 0) refetch();
    } catch (err) {
      if (!stillCurrent()) return;
      setError(err);
      onErrorRef.current?.(err);
    }
  };
  // Keyed like the fetch effect: a fresh handle per render keeps the same function.
  const resumeCallback = useCallback(async () => {
    const handle = handleRef.current;
    // A kept callback must never wake the device the hook switched to.
    const switched = handle?.id !== targetId;
    if (!handle || switched) throw new Error('The device changed since this resume was created');
    try {
      await handle.resume?.();
    } finally {
      // The write may have succeeded before a readiness wait rejected.
      await confirmResume(handle);
    }
  }, [source, targetId, pollIntervalMs, refetch]);
  const resume = hasResume ? resumeCallback : undefined;

  useEffect(() => {
    if (!enabled || !targetId) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      const fetchNumber = ++lastStartedFetch.current;
      try {
        const next = await (deviceHandle ? deviceHandle.refresh() : client!.devices.retrieve(targetId!));
        if (cancelled) return;
        applyFetched(fetchNumber, targetId, next);
        // Keep polling until the backend hands us a stream URL.
        if (!next.streamUrl && pollIntervalMs > 0) {
          pollTimer = setTimeout(load, pollIntervalMs);
        }
      } catch (err) {
        if (cancelled) return;
        setError(err);
        onErrorRef.current?.(err);
        const status = (err as { status?: number } | null | undefined)?.status;
        const permanent = typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429;
        if (pollIntervalMs > 0 && !permanent) {
          pollTimer = setTimeout(load, pollIntervalMs);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    setIsLoading(true);
    void load();

    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [source, targetId, enabled, pollIntervalMs, fetchEpoch]);

  return {
    streamUrl: device?.streamUrl || undefined,
    streamToken: device?.streamToken || undefined,
    state: device?.state,
    device,
    isLoading,
    error,
    refetch,
    resume,
  };
}
