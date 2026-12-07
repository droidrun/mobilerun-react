'use client';
// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { Smartphone } from 'lucide-react';
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState, useImperativeHandle } from 'react';
import { cn } from '../lib/cn';
import {
  reconnectPillLabel,
  resolveDeviceStreamLabels,
  type DeviceStreamLabels,
  type StreamError,
} from '../lib/stream-error';
import { STREAM_RECONNECT_MAX_ATTEMPTS } from '../lib/stream-reconnect';
import { RemoteControl, type DeviceStreamHandle, type RemoteControlHandle } from './remote-control';
import { PublishControls } from './publish-controls';
import { INITIAL_PUBLISH_STATE, PublishError, publishCapabilitiesKey, type PublishKind, type DevicePublishCapabilities, type PublishState, type PublishErrorEvent } from '../lib/publish';
import { DeviceStopped } from './device-stopped';
import { NAV_BAR_HEIGHT_PX, NavigationBar } from './navigation-bar';
import { StreamStatusPill } from './stream-status-pill';
import { StreamUnavailable } from './stream-unavailable';
import { useStaticTokenWarning } from '../hooks/use-static-token-warning';
import { useStreamReconnect } from '../hooks/use-stream-reconnect';

// Until the first frame tells the real size, assume a tall phone.
const DEFAULT_VIDEO_RATIO = 9 / 20;

export interface DeviceStreamProps {
  /** Device capability snapshot supplied by your backend; changed values renew the viewer connection. */
  publishCapabilities?: DevicePublishCapabilities;
  onPublishStateChange?: (state: PublishState) => void;
  /** Hide the built-in floating microphone/camera pill. Headless ref methods remain available. */
  hidePublishControls?: boolean;
  streamUrl?: string;
  /**
   * The device's API `state`, e.g. `state` from `useDeviceStream`. `"stopped"` shows the stopped
   * screen (pill and, with `onResume`, a Play button) and never opens the stream, even when
   * `streamUrl` is set. Any other value, or none, leaves the stream behaviour unchanged.
   */
  deviceState?: string;
  /**
   * Called when the Play button of a stopped device is clicked, e.g. `resume` from
   * `useDeviceStream`. The pill reads "Starting" until the promise settles; if `deviceState` is
   * still `stopped` then, the button comes back. Without it a stopped device shows no button.
   */
  onResume?: () => Promise<void>;
  /**
   * Hide the Play button of a stopped device; the "Device stopped" pill stays. Use it when you
   * resume devices elsewhere.
   */
  hideResumeButton?: boolean;
  /**
   * Hide the built-in Back / Home / Recent apps row under the phone picture, for consumers that
   * render their own. The row is as wide as the picture and sits directly under it.
   */
  hideNavigation?: boolean;
  /**
   * @deprecated Static stream key, used for one connection attempt only. Use `tokenProvider`
   * for a fresh stream key on every connection. Logs one console warning per mount.
   */
  streamToken?: string;
  /**
   * Called before every WebSocket attempt, the first connect and each reconnect, and returns
   * a fresh stream token minted by your backend (`POST /v1/identity/stream-keys`). A stream token is never
   * reused for a second connect. A throw, a rejection, an empty stream token or no answer within 10 s
   * fails the attempt with reason `credentials_unavailable`. Wins over `streamToken`.
   */
  tokenProvider?: () => Promise<string>;
  /**
   * Called once per failed connection attempt with the reason, the attempt number and whether
   * the SDK stopped retrying (`final`). The Retry button stays available after a final error.
   */
  onError?: (error: StreamError) => void;
  /** Replaces the built-in English texts. Every key is optional. */
  labels?: Partial<DeviceStreamLabels>;
  hasControl: boolean;
  onHasControlChange?: (hasControl: boolean) => void;
  onConnectionStateChange?: (connected: boolean) => void;
  /**
   * Fired when a reconnect cycle starts (first failure after a healthy
   * stretch) and on wake/manual retry. Use to refetch fresh stream
   * credentials in case the URL is stale. Not fired per retry attempt.
   */
  onStreamHealed?: () => void;
  className?: string;
  /**
   * Label for the corner pill shown while the stream isn't connected (no
   * URL yet, or WebRTC still negotiating). Drive this from the device's
   * state so the user sees what the device is actually doing. While the
   * stream is reconnecting after a drop, a "reconnecting" label takes
   * precedence — that is the actual status then.
   */
  placeholderLabel?: string;
  /**
   * Mutes the device's audio track. Defaults to true; only flip to false in
   * response to a user gesture, otherwise the browser blocks autoplay.
   */
  muted?: boolean;
  /**
   * Fired with the underlying RTCPeerConnection once it is created and with
   * null when it is torn down. Lets consumers observe the connection (e.g.
   * poll getStats() for debugging) without owning its lifecycle.
   */
  onPeerConnectionChange?: (pc: RTCPeerConnection | null) => void;
}

export const DeviceStream = forwardRef<DeviceStreamHandle | RemoteControlHandle, DeviceStreamProps>(function DeviceStream(
  {
    publishCapabilities,
    onPublishStateChange,
    hidePublishControls = false,
    streamUrl,
    deviceState,
    onResume,
    hideNavigation = false,
    hideResumeButton = false,
    streamToken,
    tokenProvider,
    onError,
    labels: labelOverrides,
    hasControl,
    onHasControlChange: setHasControl = () => {},
    onConnectionStateChange,
    onStreamHealed,
    className,
    placeholderLabel,
    muted,
    onPeerConnectionChange,
  }: DeviceStreamProps,
  ref,
) {
  const remoteRef = useRef<DeviceStreamHandle | null>(null);
  const [publishState, setPublishState] = useState<PublishState>(INITIAL_PUBLISH_STATE);
  const [connected, setConnected] = useState(false);
  const [controlOpen, setControlOpen] = useState(false);
  const [videoRatio, setVideoRatio] = useState(DEFAULT_VIDEO_RATIO);
  const videoAreaRef = useRef<HTMLDivElement>(null);
  const [offeredKinds, setOfferedKinds] = useState<PublishKind[]>([]);
  const observers = useRef({ onError, onPublishStateChange });
  observers.current = { onError, onPublishStateChange };
  const publishStateRef = useRef(publishState);
  const disposed = useRef(false);
  useEffect(() => {
    disposed.current = false;
    return () => {
      const state = publishStateRef.current;
      if (['capturing', 'starting', 'accepted', 'active'].includes(state.phase)) {
        const failure = { reason: 'disconnected' as const, message: 'Publishing connection closed' };
        publishStateRef.current = Object.freeze({ ...state, phase: 'error', ...failure });
        observers.current.onPublishStateChange?.(publishStateRef.current);
        observers.current.onError?.({ ...failure, operation: 'publish', attempt: attemptIndex.current, final: true,
          ...(state.mediaSessionId ? { mediaSessionId: state.mediaSessionId } : {}) });
      }
      disposed.current = true;
    };
  }, []);
  const attemptIndex = useRef(1);
  const onPublishError = (error: PublishErrorEvent) => {
    if (!disposed.current) onError?.({ ...error, operation: 'publish', attempt: attemptIndex.current, final: true });
  };
  const updatePublishState = (state: PublishState) => {
    if (disposed.current) return;
    publishStateRef.current = state;
    setPublishState(state);
    onPublishStateChange?.(state);
  };
  useImperativeHandle(ref, () => ({
    openUrl: url => remoteRef.current?.openUrl(url),
    sendKeyEvent: event => remoteRef.current?.sendKeyEvent(event),
    sendSystemKey: button => remoteRef.current?.sendSystemKey(button),
    screenshot: () => remoteRef.current?.screenshot() ?? Promise.reject(new Error('The viewer is not connected')),
    getPublishState: () => publishStateRef.current,
    stopPublish: () => remoteRef.current?.stopPublish() ?? Promise.resolve(),
    startPublish: options => {
      if (disposed.current) return Promise.reject(new PublishError({ reason: 'disconnected', message: 'The session is closed', detail: 'session_closed' }));
      if (remoteRef.current) return remoteRef.current.startPublish(options);
      const failure = { reason: 'disconnected' as const, message: 'The viewer is not connected', detail: 'not_connected' };
      updatePublishState({ phase: 'error', mediaSessionId: null, kinds: [], ...failure });
      onPublishError(failure);
      return Promise.reject(new PublishError(failure));
    },
  }));
  // The reconnect manager pins which URL/token the mounted stream uses:
  // fresh credentials arriving mid-backoff must not restart the connection
  // early (RemoteControl reconnects in place on a url prop change), so
  // RemoteControl below renders from `activeTarget`, never the raw props.
  const stopped = deviceState === 'stopped';
  const target = useMemo(() => ({ url: streamUrl, token: streamToken }), [streamUrl, streamToken]);
  const {
    streamKey,
    activeTarget,
    allowOffline,
    status,
    attempt,
    onConnectionStateChange: onReconnectConnectionChange,
    onConnectionFailed,
    onConnectionAttemptStarted,
    retry,
  } = useStreamReconnect({
    onHeal: onStreamHealed,
    onError,
    target,
    targetKey: `${streamUrl ?? ''}|${streamToken ?? ''}`,
    enabled: !!streamUrl && !stopped,
    watchdogFromSocket: true,
  });

  const capabilitiesKey = publishCapabilitiesKey(publishCapabilities);

  useEffect(() => {
    const state = remoteRef.current?.getPublishState() ?? INITIAL_PUBLISH_STATE;
    publishStateRef.current = state;
    setPublishState(state);
    setConnected(false);
    setControlOpen(false);
    setVideoRatio(DEFAULT_VIDEO_RATIO);
  }, [streamKey, streamUrl, capabilitiesKey]);

  // The stream is unmounted while stopped; report the lost connection and do not keep the old one.
  useEffect(() => {
    if (!stopped) return;
    if (connected) onConnectionStateChange?.(false);
    setConnected(false);
    setControlOpen(false);
  }, [stopped]);

  // Video events do not bubble, so listen in the capture phase on the box around the video.
  const streaming = !stopped && !!streamUrl && status !== 'unavailable';
  useEffect(() => {
    const area = videoAreaRef.current;
    if (!area) return;
    const readRatio = (event: Event) => {
      const { videoWidth, videoHeight } = event.target as HTMLVideoElement;
      const hasSize = videoWidth > 0 && videoHeight > 0;
      if (hasSize) setVideoRatio(videoWidth / videoHeight);
    };
    area.addEventListener('loadedmetadata', readRatio, true);
    area.addEventListener('resize', readRatio, true);
    return () => {
      area.removeEventListener('loadedmetadata', readRatio, true);
      area.removeEventListener('resize', readRatio, true);
    };
  }, [streaming]);

  const handleConnectionStateChange = useCallback(
    (connected: boolean) => {
      setConnected(connected);
      onReconnectConnectionChange(connected);
      onConnectionStateChange?.(connected);
    },
    [onReconnectConnectionChange, onConnectionStateChange],
  );

  // Reset control when stream disconnects
  useEffect(() => {
    if (!streamUrl) {
      setHasControl(false);
    }
  }, [streamUrl, setHasControl]);

  const labels = resolveDeviceStreamLabels(labelOverrides);

  useStaticTokenWarning(!!streamToken && !tokenProvider);

  const reconnectLabel = reconnectPillLabel(labels.disconnected, attempt, STREAM_RECONNECT_MAX_ATTEMPTS);

  const streamLive = connected && status === 'connected';
  const navReady = streamLive && hasControl && controlOpen;
  const navHeight = hideNavigation ? 0 : NAV_BAR_HEIGHT_PX;
  // The widest box that fits the screen area with the row reserved under a picture of this ratio.
  const phoneBoxStyle = { width: `min(100cqw, calc((100cqh - ${navHeight}px) * ${videoRatio}))` };

  const renderScreen = () => {
    if (stopped) return <DeviceStopped labels={labels} onResume={hideResumeButton ? undefined : onResume} />;
    if (!streamUrl) {
      return (
        <>
          <Smartphone className="w-12 h-12 text-muted-foreground/30" />
          <StreamStatusPill label={placeholderLabel ?? labels.connecting} />
        </>
      );
    }
    if (status === 'unavailable') return <StreamUnavailable labels={labels} onRetry={retry} />;
    const video = (
      <>
        <div className="device-stream-wrapper flex items-center justify-center absolute inset-0">
          <RemoteControl
            ref={remoteRef}
            publishCapabilities={publishCapabilities}
            onPublishStateChange={updatePublishState}
            onPublishError={onPublishError}
            onPublishKindsChange={setOfferedKinds}
            key={streamKey}
            onControlChannelChange={setControlOpen}
            url={activeTarget.url ?? streamUrl}
            token={activeTarget.token}
            tokenProvider={tokenProvider}
            allowOffline={allowOffline}
            className="w-full h-full"
            onConnectionStateChange={handleConnectionStateChange}
            onConnectionFailed={onConnectionFailed}
            onConnectionAttemptStarted={() => { attemptIndex.current = attempt + 1; onConnectionAttemptStarted(); }}
            placeholderLabel={status === 'reconnecting' ? reconnectLabel : (placeholderLabel ?? labels.connecting)}
            muted={muted}
            onPeerConnectionChange={onPeerConnectionChange}
          />
        </div>

        <PublishControls capabilities={publishCapabilities} offeredKinds={offeredKinds} hidden={hidePublishControls} connected={streamLive}
          state={publishState} labels={labels}
          start={options => remoteRef.current!.startPublish(options)}
          stop={() => remoteRef.current?.stopPublish() ?? Promise.resolve()} />

        {/* Overlay block when controls are disabled (toggled via header switch) */}
        {!hasControl && (
          <div
            className="absolute inset-0 z-50 bg-transparent cursor-default"
            // stopPropagation blocks clicks but allows scrolling if needed
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
          />
        )}
      </>
    );
    return (
      <div className="mobilerun-phone-box flex shrink-0 flex-col" style={phoneBoxStyle}>
        <div ref={videoAreaRef} className="relative w-full" style={{ aspectRatio: videoRatio }}>
          {video}
        </div>
        {!hideNavigation && (
          <NavigationBar
            labels={labels}
            disabled={!navReady}
            onAction={keycode => remoteRef.current?.sendSystemKey(keycode)}
          />
        )}
      </div>
    );
  };

  return (
    <div
      className={cn(
        'mobilerun-device-stream relative w-full h-full flex flex-col bg-background overflow-hidden',
        className,
      )}
    >
      <div
        className={cn(
          'relative flex min-h-0 w-full flex-1 items-center justify-center',
          streaming && 'mobilerun-device-stream-screen',
        )}
      >
        {renderScreen()}
      </div>
    </div>
  );
});
