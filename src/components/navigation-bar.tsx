'use client';
// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { Button } from './ui/button';
import { ChevronLeft, Circle, Square } from 'lucide-react';
import { cn } from '../lib/cn';
import { resolveDeviceStreamLabels, type DeviceStreamLabels } from '../lib/stream-error';
import type { SystemButton } from './remote-control';

/** Height of the row; the phone box in `DeviceStream` reserves exactly this much under the video. */
export const NAV_BAR_HEIGHT_PX = 36;

interface NavigationBarProps {
  onAction: (keycode: SystemButton) => void;
  /** Extra classes for the bar container. */
  className?: string;
  /** Greys the buttons out, e.g. while the stream is not connected. */
  disabled?: boolean;
  /** Tooltip and accessible names; defaults to the English `DeviceStream` labels. */
  labels?: Pick<DeviceStreamLabels, 'back' | 'home' | 'recentApps'>;
}

const NAV_BUTTON_CLASS = 'size-7 rounded-full text-white/55 hover:bg-white/10 hover:text-white disabled:opacity-30';

export function NavigationBar({ onAction, className, disabled, labels }: NavigationBarProps) {
  const text = resolveDeviceStreamLabels(labels);
  const keys = [
    { keycode: 'BACK', Icon: ChevronLeft, label: text.back },
    { keycode: 'HOME', Icon: Circle, label: text.home },
    { keycode: 'RECENT', Icon: Square, label: text.recentApps },
  ] as const;
  return (
    <div
      className={cn('mobilerun-navigation-bar flex shrink-0 items-center gap-1 bg-black/95 px-3', className)}
      style={{ height: NAV_BAR_HEIGHT_PX }}
    >
      <div className="flex flex-1 items-center justify-around gap-1">
        {keys.map(({ keycode, Icon, label }) => (
          <Button
            key={keycode}
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            onClick={() => onAction(keycode)}
            aria-label={label}
            title={label}
            className={NAV_BUTTON_CLASS}
          >
            <Icon className="size-3.5" />
          </Button>
        ))}
      </div>
    </div>
  );
}
