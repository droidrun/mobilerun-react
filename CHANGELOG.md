# Changelog

## 1.0.0 (unreleased)

### Added

- Show user-action approvals with instructions and controls for continuing or cancelling the task.
  CAPTCHA approvals open on the phone on mobile when a device stream is provided.

### Breaking changes

- Remove static `DeviceStream.streamToken` and `RemoteControl.token` props and the
  `useDeviceStream().streamToken` return field and `useWebRtcConnection`'s `token` option.
  Migrate `useWebRtcConnection({ token })` to `useWebRtcConnection({ tokenProvider })`. Deprecated device tokens are
  removed from the API on 2027-01-31. Device responses with the old field remain valid metadata; the field is ignored.
- Supply `tokenProvider` to active streams. Each call must ask an authenticated backend to
  authorize the device and mint a fresh single-use key, including every reconnect. The backend API
  key and creator role need `stream_key.create`, `device.stream`, and `device.control`.
- Active streams without a provider fail with `credentials_unavailable` before opening a socket.
  URL-less disconnected placeholders remain supported. URL/state, the original device object,
  polling and resume are unchanged. See the [migration guide](docs/stream-tokens.md#migrating-to-100).
- Remove manual URL/token mode from the local example; use its server-backed SDK mode.
