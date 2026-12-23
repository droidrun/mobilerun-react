'use client';
// Copyright 2026 Mobilerun
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState, type ReactNode } from 'react';
import {
  AppWindow,
  Check,
  Clock,
  CreditCard,
  Globe,
  ListChecks,
  Loader2,
  Smartphone,
  X,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '../lib/cn';
import {
  formatRemaining,
  parsePaymentCardDetails,
  parseUserActionDetails,
  remainingMs,
  type ApprovalDecision,
  type PendingApproval,
} from '../lib/task-approval';
import { Button } from './ui/button';

export interface TaskApprovalLabels {
  /** Heading for a `payment_card` approval. */
  paymentCardTitle: string;
  /** Heading for unknown kinds / invalid details (the buttons still show). */
  waiting: string;
  card: string;
  app: string;
  domain: string;
  /** `{time}` is replaced with the remaining time, e.g. `4:32`. */
  timeLeft: string;
  expired: string;
  approve: string;
  deny: string;
  /** Accessible name of the Details/Device switch (below `md`, when a device is given). */
  viewSwitch: string;
  details: string;
  device: string;
  captchaTitle?: string;
  captchaInstruction?: string;
  captchaApprove?: string;
  userActionTitle?: string;
  userActionApprove?: string;
  userActionDeny?: string;
}

const DEFAULT_LABELS: Required<TaskApprovalLabels> = {
  paymentCardTitle: 'Approve payment',
  waiting: 'Waiting for approval',
  card: 'Card',
  app: 'App',
  domain: 'Domain',
  timeLeft: '{time} left',
  expired: 'Approval expired',
  approve: 'Approve',
  deny: 'Deny',
  viewSwitch: 'Approval view',
  details: 'Details',
  device: 'Device',
  captchaTitle: 'Solve the CAPTCHA',
  captchaInstruction: 'Solve it on the phone, then continue.',
  captchaApprove: 'Solved, continue',
  userActionTitle: 'Action needed',
  userActionApprove: 'Done, continue',
  userActionDeny: 'Cancel task',
};

export interface TaskApprovalProps {
  /** The pending approval, e.g. from `useTaskApproval`. Renders nothing when null/undefined. */
  approval?: PendingApproval | null;
  /** Called with the user's decision. The backend decides; this only forwards it. */
  onDecide: (decision: ApprovalDecision) => void;
  /** Disables both buttons (a decision is in flight). */
  isPending?: boolean;
  /** Which button shows the spinner while `isPending`. */
  decision?: ApprovalDecision;
  /** An error to show, e.g. `useTaskApproval().error`. */
  error?: unknown;
  /**
   * Rendered next to the details on md+. Below md a Details/Device switch toggles between the
   * two; the slot stays mounted in both views, e.g. `<DeviceStream />`.
   */
  device?: ReactNode;
  /** Override any user-visible string (i18n). */
  labels?: Partial<TaskApprovalLabels>;
  className?: string;
}

/** Owns the 1 s tick, so nothing ticks while there is no approval. Display only. */
function Countdown({ expiresAt, labels }: { expiresAt: string; labels: TaskApprovalLabels }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const remaining = remainingMs(expiresAt, now);
  return (
    <p
      role="timer"
      className="inline-flex w-fit items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground tabular-nums"
    >
      <Clock className="size-3.5" aria-hidden />
      {remaining > 0 ? labels.timeLeft.replace('{time}', formatRemaining(remaining)) : labels.expired}
    </p>
  );
}

function ApprovalFact({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div className="relative py-3 pl-16 pr-4">
      <dt className="text-xs text-muted-foreground">
        <span
          aria-hidden
          className="absolute left-4 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md bg-muted text-muted-foreground"
        >
          <Icon className="size-4" aria-hidden />
        </span>
        {label}
      </dt>
      <dd className="ml-0 break-words text-sm font-medium">{value}</dd>
    </div>
  );
}

/**
 * Inline card showing a task's pending human approval with a countdown and
 * Approve/Deny buttons. Purely presentational: it renders what the API
 * returned and forwards the decision; the countdown is display only.
 *
 * ```tsx
 * const { approval, decide, isDeciding, decision, error } = useTaskApproval({ taskId, fetchApproval, decide: send });
 * <TaskApproval approval={approval} onDecide={decide} isPending={isDeciding} decision={decision} error={error} />
 * ```
 */
export function TaskApproval({ approval, ...rest }: TaskApprovalProps) {
  if (!approval) return null;
  return <ApprovalCard approval={approval} {...rest} />;
}

type MobileView = 'details' | 'device';

function ApprovalCard({
  approval,
  onDecide,
  isPending = false,
  decision,
  error,
  device,
  labels,
  className,
}: Omit<TaskApprovalProps, 'approval'> & { approval: PendingApproval }) {
  const t = { ...DEFAULT_LABELS, ...labels };
  const card = approval.kind === 'payment_card' ? parsePaymentCardDetails(approval.details) : undefined;
  const userAction = approval.kind === 'user_action' ? parseUserActionDetails(approval.details) : undefined;
  const targetPackage = card?.targetPackage ?? userAction?.targetPackage;
  const hasDevice = !!device;
  const initialView: MobileView = userAction && hasDevice ? 'device' : 'details';
  const [mobileView, setMobileView] = useState(initialView);
  useEffect(() => setMobileView(initialView), [approval.approvalId, initialView]);

  let title = card ? t.paymentCardTitle : t.waiting;
  let instruction: string | undefined;
  let approve = t.approve;
  let deny = t.deny;
  if (userAction) {
    deny = t.userActionDeny ?? DEFAULT_LABELS.userActionDeny;
    if (userAction.reason === 'captcha') {
      title = t.captchaTitle ?? DEFAULT_LABELS.captchaTitle;
      instruction = t.captchaInstruction ?? DEFAULT_LABELS.captchaInstruction;
      approve = t.captchaApprove ?? DEFAULT_LABELS.captchaApprove;
    } else {
      title = t.userActionTitle ?? DEFAULT_LABELS.userActionTitle;
      instruction = userAction.label;
      approve = t.userActionApprove ?? DEFAULT_LABELS.userActionApprove;
    }
  }

  return (
    <section
      aria-label={title}
      className={cn('mobilerun-task-approval flex w-full flex-col gap-4 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-6', className)}
    >
      <header className="flex flex-col gap-2">
        <h3 className="text-base font-semibold">{title}</h3>
        {instruction && <p className="break-words text-sm text-muted-foreground">{instruction}</p>}
        <Countdown expiresAt={approval.expiresAt} labels={t} />
      </header>
      <div
        className="group/approval grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:gap-6"
        data-mobile-view={hasDevice ? mobileView : undefined}
      >
        {hasDevice && (
          <div role="group" aria-label={t.viewSwitch} className="grid w-full grid-cols-2 gap-2 md:hidden">
            <Button
              type="button"
              variant={mobileView === 'details' ? 'default' : 'outline'}
              className={mobileView === 'details' ? undefined : 'text-foreground'}
              aria-pressed={mobileView === 'details'}
              onClick={() => setMobileView('details')}
            >
              <ListChecks aria-hidden />
              {t.details}
            </Button>
            <Button
              type="button"
              variant={mobileView === 'device' ? 'default' : 'outline'}
              className={mobileView === 'device' ? undefined : 'text-foreground'}
              aria-pressed={mobileView === 'device'}
              onClick={() => setMobileView('device')}
            >
              <Smartphone aria-hidden />
              {t.device}
            </Button>
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-4 max-md:contents">
          <div className="max-md:group-data-[mobile-view=device]/approval:hidden">
            {targetPackage && (
              <dl className="divide-y divide-border rounded-lg border border-border">
                {card && <ApprovalFact icon={CreditCard} label={t.card} value={card.card} />}
                <ApprovalFact icon={AppWindow} label={t.app} value={targetPackage} />
                {card?.targetHost && <ApprovalFact icon={Globe} label={t.domain} value={card.targetHost} />}
              </dl>
            )}
          </div>
          <div className="mt-auto flex flex-col gap-4 max-md:order-last">
            {!!error && (
              <p role="alert" className="break-words text-sm text-destructive">
                {error instanceof Error ? error.message : String(error)}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" onClick={() => onDecide('approve')} disabled={isPending}>
                {isPending && decision === 'approve' ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
                {approve}
              </Button>
              <Button type="button" variant="outline" className="text-foreground" onClick={() => onDecide('deny')} disabled={isPending}>
                {isPending && decision === 'deny' ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />}
                {deny}
              </Button>
            </div>
          </div>
        </div>
        {hasDevice && (
          <div className="h-[min(calc(100svh-20rem),520px)] min-h-56 w-full min-w-0 overflow-hidden max-md:group-data-[mobile-view=details]/approval:hidden md:h-[min(56svh,520px)] md:min-h-80 md:w-64">
            {device}
          </div>
        )}
      </div>
    </section>
  );
}
