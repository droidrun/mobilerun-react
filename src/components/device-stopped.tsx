'use client';
// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { Play } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../lib/cn';
import type { ResolvedDeviceStreamLabels } from '../lib/stream-error';
import { Button } from './ui/button';
import { StreamStatusPill } from './stream-status-pill';

interface DeviceStoppedProps {
  labels: ResolvedDeviceStreamLabels;
  /** Without it the view shows only the pill. */
  onResume?: () => Promise<void>;
}

// Shown on hover, keyboard focus and on touch screens, as in the Cloud phone grid.
const REVEAL_CLASS =
  'opacity-0 pointer-events-none transition-opacity ' +
  'group-hover/resume:opacity-100 group-hover/resume:pointer-events-auto ' +
  'focus-visible:opacity-100 focus-visible:pointer-events-auto ' +
  'any-pointer-coarse:opacity-100 any-pointer-coarse:pointer-events-auto ' +
  '[@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto';

/**
 * The screen of a stopped device: status pill and a round Play button. After a click the pill
 * reads "Starting" until `onResume` settles. If the caller still reports `stopped` by then, the
 * button comes back; otherwise this view unmounts.
 */
export function DeviceStopped({ labels, onResume }: DeviceStoppedProps) {
  const [resuming, setResuming] = useState(false);
  const canResume = !!onResume && !resuming;
  const resume = async () => {
    setResuming(true);
    try {
      await onResume?.();
    } catch {
      // The caller reports the failure; the button comes back below.
    } finally {
      setResuming(false);
    }
  };
  return (
    <>
      <StreamStatusPill
        label={resuming ? labels.starting : labels.stopped}
        icon={resuming ? 'spinner' : 'power'}
      />
      {canResume && (
        <div className="group/resume absolute inset-0 z-2 flex items-center justify-center">
          <Button
            type="button"
            size="icon"
            aria-label={labels.resume}
            title={labels.resume}
            onClick={resume}
            className={cn('size-14 rounded-full shadow-lg', REVEAL_CLASS)}
          >
            <Play className="size-6 fill-current" />
          </Button>
        </div>
      )}
    </>
  );
}
