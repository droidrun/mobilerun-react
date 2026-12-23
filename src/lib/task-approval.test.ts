// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, test } from 'bun:test';
import {
  formatRemaining,
  parsePaymentCardDetails,
  parseUserActionDetails,
  remainingMs,
} from './task-approval';

describe('parsePaymentCardDetails', () => {
  test('accepts label, package and host', () => {
    expect(parsePaymentCardDetails({ label: 'Visa 4242', targetPackage: 'com.shop', targetHost: 'shop.com' })).toEqual({
      card: 'Visa 4242',
      targetPackage: 'com.shop',
      targetHost: 'shop.com',
    });
  });
  test('falls back to credentialName and omits host', () => {
    expect(parsePaymentCardDetails({ credentialName: 'corp', targetPackage: 'com.shop' })).toEqual({
      card: 'corp',
      targetPackage: 'com.shop',
    });
  });
  test('rejects missing package, missing card name and wrong types', () => {
    expect(parsePaymentCardDetails({ label: 'x' })).toBeUndefined();
    expect(parsePaymentCardDetails({ targetPackage: 'com.shop' })).toBeUndefined();
    expect(parsePaymentCardDetails({ label: 1, targetPackage: 'a' })).toBeUndefined();
    expect(parsePaymentCardDetails({ label: 'x', targetPackage: 'a', targetHost: 3 })).toEqual({
      card: 'x',
      targetPackage: 'a',
    });
    expect(parsePaymentCardDetails(null)).toBeUndefined();
    expect(parsePaymentCardDetails('card')).toBeUndefined();
  });
});

describe('parseUserActionDetails', () => {
  test('reads the reason, label and optional app', () => {
    const details = { reason: 'captcha', label: 'Solve it', targetPackage: 'com.shop' };
    expect(parseUserActionDetails(details)).toEqual({
      reason: 'captcha',
      label: 'Solve it',
      targetPackage: 'com.shop',
    });
    expect(parseUserActionDetails({ reason: 'verification', label: 'Confirm it' })).toEqual({
      reason: 'verification',
      label: 'Confirm it',
    });
    expect(parseUserActionDetails({ reason: 'captcha', label: 'Solve it', targetPackage: 7 })).toEqual({
      reason: 'captcha',
      label: 'Solve it',
    });
  });

  test.each([
    ['not an object', 'captcha'],
    ['null', null],
    ['missing reason', { label: 'Solve it' }],
    ['non-string reason', { reason: 7, label: 'Solve it' }],
    ['missing label', { reason: 'captcha' }],
    ['non-string label', { reason: 'captcha', label: 7 }],
  ])('rejects invalid details (%s)', (_name, details) => {
    expect(parseUserActionDetails(details)).toBeUndefined();
  });
});

describe('remaining time', () => {
  const at = '2026-01-01T00:10:00.000Z';
  const base = Date.parse(at);
  test('remainingMs is negative once past and tolerates bad dates', () => {
    expect(remainingMs(at, base - 5000)).toBe(5000);
    expect(remainingMs(at, base + 1)).toBe(-1);
    expect(remainingMs('nope', base)).toBe(0);
  });
  test('formatRemaining', () => {
    expect(formatRemaining(0)).toBe('0s');
    expect(formatRemaining(59_001)).toBe('1m 0s');
    expect(formatRemaining(3_725_000)).toBe('1h 2m 5s');
    expect(formatRemaining(298_000)).toBe('4m 58s');
    expect(formatRemaining(45_000)).toBe('45s');
    expect(formatRemaining(3_600_000)).toBe('1h 0m 0s');
    expect(formatRemaining(-5)).toBe('0s');
  });
});
