import { useEffect, useState } from 'react';
import { Check, Clock, ExternalLink, MapPin, Navigation, Package, Truck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, StatusPill } from '@/components/ui';
import { cn } from '@/lib/cn';
import type { RunSheetStop } from '@/lib/trip-stops';

export type CurrentStopCardProps = {
  activeStop: RunSheetStop;
  isLastStop: boolean;
  actionsLocked: boolean;
  // Pickup actions
  arrivePickupPending: boolean;
  onArrivePickup: (stop: RunSheetStop) => void;
  departStopPending: boolean;
  onDepartStop: (stop: RunSheetStop) => void;
  // Drop-off actions
  canNotifyApproaching: boolean;
  notifyDisabledReason: string | null;
  notifyPending: boolean;
  onNotifyApproaching: (jobStopId?: string) => void;
  canArriveAtDropoff: boolean;
  arriveDropoffPending: boolean;
  onArriveAtDropoff: () => void;
  canLeaveDropoff: boolean;
  leaveDropoffPending: boolean;
  onLeaveDropoff: () => void;
};

function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function CurrentStopCard({
  activeStop,
  isLastStop,
  actionsLocked,
  arrivePickupPending,
  onArrivePickup,
  departStopPending,
  onDepartStop,
  canNotifyApproaching,
  notifyDisabledReason,
  notifyPending,
  onNotifyApproaching,
  canArriveAtDropoff,
  arriveDropoffPending,
  onArriveAtDropoff,
  canLeaveDropoff,
  leaveDropoffPending,
  onLeaveDropoff,
}: CurrentStopCardProps) {
  const { t } = useTranslation();
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isAtStop = activeStop.state === 'at_stop';
  const progress = activeStop.progress;

  useEffect(() => {
    if (!isAtStop || !progress?.freeWaitEndsAt) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [isAtStop, progress?.freeWaitEndsAt]);

  const hasCoords = activeStop.stop.lat != null && activeStop.stop.lng != null;
  const freeWaitEndsMs = progress?.freeWaitEndsAt
    ? new Date(progress.freeWaitEndsAt).getTime()
    : null;
  const freeWaitRemainingMin =
    freeWaitEndsMs != null ? Math.ceil((freeWaitEndsMs - nowMs) / 60_000) : null;
  const hasOverage = (progress?.waitOverageMinutes ?? 0) > 0;
  const podFinalized = progress?.podStatus === 'FINALIZED';

  return (
    <section
      aria-label={t('trips.currentStopAria', { defaultValue: 'Current stop' })}
      className="rounded-clox-md border-2 border-clox-orange/40 bg-clox-surface p-4 shadow-sm space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-mono text-sm font-bold text-white shadow-sm',
              activeStop.isPickup ? 'bg-[#0f766e]' : 'bg-clox-orange',
            )}
          >
            {activeStop.stopNumber}
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-clox-orange">
              {t('trips.currentStopLabel', { defaultValue: 'Current Stop' })}
            </p>
            <h2 className="font-display text-base font-bold text-clox-ink">
              {activeStop.heading}
            </h2>
          </div>
        </div>
        <StatusPill tone={isAtStop ? 'ok' : 'info'}>
          {isAtStop
            ? activeStop.isPickup
              ? t('trips.statusAtPickup', { defaultValue: 'At site · Loading' })
              : podFinalized
                ? t('trips.statusPodDone', { defaultValue: 'POD done · Ready to depart' })
                : t('trips.statusAtDropoff', { defaultValue: 'At site · Unloading' })
            : t('trips.statusEnRoute', { defaultValue: 'En route' })}
        </StatusPill>
      </div>

      <div className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/50 px-3 py-2.5 text-sm space-y-1">
        <div className="flex items-start justify-between gap-2">
          <p className="font-medium text-clox-ink flex items-start gap-1.5">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-clox-orange" aria-hidden />
            <span>
              {activeStop.addressSummary ||
                activeStop.placeLabel ||
                t('trips.addressUnavailable', { defaultValue: 'Address not specified' })}
            </span>
          </p>
          {hasCoords ? (
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${activeStop.stop.lat},${activeStop.stop.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1 rounded-clox-sm border border-clox-border bg-clox-surface px-2.5 py-1 text-xs font-semibold text-clox-orange hover:bg-clox-surface-alt"
            >
              <Navigation className="h-3.5 w-3.5" aria-hidden />
              {t('trips.navigateBtn', { defaultValue: 'Navigate' })}
              <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-clox-mute">
          {activeStop.stop.receiverName ? (
            <span>
              {t('trips.stopReceiver', {
                defaultValue: 'Receiver: {{name}}',
                name: activeStop.stop.receiverName,
              })}
            </span>
          ) : null}
          {activeStop.stop.weightKg != null && activeStop.stop.weightKg > 0 ? (
            <span className="inline-flex items-center gap-1">
              <Package className="h-3.5 w-3.5" aria-hidden />
              {activeStop.stop.weightKg.toLocaleString()} kg
            </span>
          ) : null}
        </div>
      </div>

      {isAtStop && progress?.enteredAt ? (
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 rounded-clox-sm border px-3 py-2 text-xs',
            hasOverage || (freeWaitRemainingMin != null && freeWaitRemainingMin <= 0)
              ? 'border-[var(--status-danger)]/40 bg-red-50/70 text-[var(--status-danger)]'
              : freeWaitRemainingMin != null && freeWaitRemainingMin <= 10
                ? 'border-[var(--status-warn)]/40 bg-amber-50/70 text-[var(--status-warn)]'
                : 'border-clox-border-soft bg-clox-surface-alt/40 text-clox-mute',
          )}
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Clock className="h-3.5 w-3.5" aria-hidden />
            {t('trips.stopEntered', {
              time: formatTimeShort(progress.enteredAt),
            })}
          </span>
          {hasOverage ? (
            <span className="font-semibold">
              {t('trips.stopOverage', { min: progress.waitOverageMinutes })}
            </span>
          ) : progress.freeWaitEndsAt ? (
            <span className="font-medium">
              {freeWaitRemainingMin != null && freeWaitRemainingMin > 0
                ? t('trips.freeWaitRemaining', {
                    defaultValue: 'Free wait ends {{time}} ({{min}}m left)',
                    time: formatTimeShort(progress.freeWaitEndsAt),
                    min: freeWaitRemainingMin,
                  })
                : t('trips.stopFreeWaitEnds', {
                    time: formatTimeShort(progress.freeWaitEndsAt),
                  })}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Context-aware stop actions */}
      <div className="space-y-2 pt-1">
        {activeStop.isPickup ? (
          isAtStop ? (
            <>
              <Button
                type="button"
                variant="cta"
                size="block"
                disabled={actionsLocked || departStopPending}
                onClick={() => onDepartStop(activeStop)}
              >
                {departStopPending
                  ? t('loading')
                  : t('trips.departPickupCta', {
                      defaultValue: 'Finished Loading · Depart {{role}}',
                      role: activeStop.roleLabel,
                    })}
              </Button>
              <p className="text-xs text-clox-mute">
                {t('trips.departPickupHint', {
                  defaultValue:
                    'Tap once loaded and leaving site to advance to the next stop on your run sheet.',
                })}
              </p>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="cta"
                size="block"
                disabled={actionsLocked || arrivePickupPending || !hasCoords}
                onClick={() => onArrivePickup(activeStop)}
              >
                {arrivePickupPending
                  ? t('loading')
                  : t('trips.arrivePickupCta', {
                      defaultValue: "I've Arrived at {{role}}",
                      role: activeStop.roleLabel,
                    })}
              </Button>
              <p className="text-xs text-clox-mute">
                {hasCoords
                  ? t('trips.arrivePickupHint', {
                      defaultValue:
                        'Records your arrival at this pickup and starts the free-wait timer.',
                    })
                  : t('trips.arriveAtDropoffNoCoords')}
              </p>
            </>
          )
        ) : /* DROPOFF */ isAtStop ? (
          canLeaveDropoff ? (
            <>
              <Button
                type="button"
                variant="cta"
                size="block"
                disabled={leaveDropoffPending}
                onClick={onLeaveDropoff}
              >
                {leaveDropoffPending
                  ? t('loading')
                  : isLastStop
                    ? t('trips.leaveFinalDropoffCta', {
                        defaultValue: 'Leave {{role}} · Complete Trip',
                        role: activeStop.roleLabel,
                      })
                    : t('trips.leaveNextDropoffCta', {
                        defaultValue: 'Depart {{role}} → Next Stop',
                        role: activeStop.roleLabel,
                      })}
              </Button>
              <p className="text-xs text-clox-mute">{t('trips.leaveDropoffHint')}</p>
            </>
          ) : (
            <p className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/60 px-3 py-2 text-xs font-medium text-clox-ink">
              {t('trips.completePodBelowHint', {
                defaultValue:
                  'Capture receiver signature and delivery photo in the Proof of Delivery section below for {{role}}.',
                role: activeStop.roleLabel,
              })}
            </p>
          )
        ) : (
          <>
            <Button
              type="button"
              variant="secondary"
              size="block"
              disabled={actionsLocked || !canNotifyApproaching || notifyPending}
              onClick={() => onNotifyApproaching(activeStop.stop.id)}
            >
              {canNotifyApproaching
                ? t('trips.notifyApproachingForStop', {
                    defaultValue: 'Notify Receiver Approaching ({{role}})',
                    role: activeStop.roleLabel,
                  })
                : notifyDisabledReason === 'already_sent' || Boolean(progress?.approachingNotifiedAt)
                  ? t('trips.notifyApproachingDone')
                  : t('trips.notifyApproaching')}
            </Button>
            <Button
              type="button"
              variant="cta"
              size="block"
              disabled={actionsLocked || !canArriveAtDropoff || arriveDropoffPending}
              onClick={onArriveAtDropoff}
            >
              {arriveDropoffPending
                ? t('loading')
                : t('trips.arriveDropoffForStop', {
                    defaultValue: "I've Arrived at {{role}}",
                    role: activeStop.roleLabel,
                  })}
            </Button>
            <p className="text-xs text-clox-mute">
              {canNotifyApproaching
                ? t('trips.notifyApproachingHint')
                : notifyDisabledReason === 'already_sent'
                  ? t('trips.notifyApproachingDoneHint')
                  : t('trips.arriveAtDropoffHint')}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

export type RunSheetTimelineProps = {
  stops: RunSheetStop[];
  tripStarted: boolean;
};

export function RunSheetTimeline({ stops, tripStarted }: RunSheetTimelineProps) {
  const { t } = useTranslation();
  if (stops.length === 0) return null;

  const doneCount = stops.filter((s) => s.state === 'completed').length;

  return (
    <section className="mt-6" aria-label={t('trips.runSheetTitle', { defaultValue: 'Run Sheet' })}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display font-semibold text-clox-ink flex items-center gap-1.5">
          <Truck className="h-4 w-4 text-clox-orange" aria-hidden />
          {t('trips.runSheetTitle', { defaultValue: 'Run Sheet · Stop Sequence' })}
        </h2>
        <span className="font-mono text-xs text-clox-mute">
          {t('trips.runSheetProgressCount', {
            defaultValue: '{{done}} / {{total}} stops completed',
            done: doneCount,
            total: stops.length,
          })}
        </span>
      </div>

      <ol className="mt-2.5 space-y-2">
        {stops.map((entry) => {
          const isDone = entry.state === 'completed';
          const isCurrent = tripStarted && entry.isActive;
          const progress = entry.progress;
          const overage = (progress?.waitOverageMinutes ?? 0) > 0;

          return (
            <li
              key={entry.key}
              className={cn(
                'rounded-clox-md border px-3 py-2.5 text-xs transition',
                isCurrent
                  ? 'border-clox-orange/60 bg-orange-50/40 dark:bg-orange-950/20'
                  : isDone
                    ? 'border-clox-border-soft bg-clox-surface-alt/40'
                    : 'border-clox-border bg-clox-surface',
              )}
            >
              <div className="flex items-start gap-2.5">
                <span
                  className={cn(
                    'mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold text-white',
                    isDone
                      ? 'bg-emerald-600'
                      : isCurrent
                        ? 'bg-clox-orange ring-2 ring-clox-orange/30'
                        : entry.isPickup
                          ? 'bg-[#0f766e]/80'
                          : 'bg-slate-600/80',
                  )}
                >
                  {isDone ? <Check className="h-3.5 w-3.5" aria-hidden /> : entry.stopNumber}
                </span>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-semibold text-clox-ink">
                      Stop {entry.stopNumber} · {entry.roleLabel}
                      {entry.placeLabel ? ` — ${entry.placeLabel}` : ''}
                    </span>
                    <StatusPill
                      tone={
                        isDone
                          ? 'ok'
                          : isCurrent
                            ? entry.state === 'at_stop'
                              ? 'ok'
                              : 'warn'
                            : 'neutral'
                      }
                    >
                      {isDone
                        ? t('trips.stopStateDone', { defaultValue: 'Done' })
                        : isCurrent
                          ? entry.state === 'at_stop'
                            ? t('trips.stopStateAtSite', { defaultValue: 'At site' })
                            : t('trips.stopStateCurrent', { defaultValue: 'Next stop' })
                          : t('trips.stopStateUpcoming', { defaultValue: 'Upcoming' })}
                    </StatusPill>
                  </div>

                  {entry.addressSummary && entry.addressSummary !== entry.placeLabel ? (
                    <p className="text-clox-mute">{entry.addressSummary}</p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-clox-mute">
                    {progress?.enteredAt ? (
                      <span>
                        {t('trips.stopEntered', {
                          time: formatTimeShort(progress.enteredAt),
                        })}
                      </span>
                    ) : null}
                    {progress?.exitedAt ? (
                      <span>
                        {t('trips.stopDeparted', {
                          defaultValue: 'Departed {{time}}',
                          time: formatTimeShort(progress.exitedAt),
                        })}
                      </span>
                    ) : null}
                    {entry.isDropoff && progress?.approachingNotifiedAt && !progress.enteredAt ? (
                      <span className="text-clox-ink">
                        {t('trips.stopApproachingNotified', {
                          defaultValue: 'Receiver notified',
                        })}
                      </span>
                    ) : null}
                    {entry.isDropoff && progress?.podStatus && progress.podStatus !== 'PENDING' ? (
                      <span className="font-mono text-clox-ink">
                        POD: {progress.podStatus}
                      </span>
                    ) : null}
                    {progress?.freeWaitEndsAt && !progress.exitedAt && !overage ? (
                      <span className="font-medium text-[var(--status-warn)]">
                        {t('trips.stopFreeWaitEnds', {
                          time: formatTimeShort(progress.freeWaitEndsAt),
                        })}
                      </span>
                    ) : null}
                    {overage ? (
                      <span className="font-medium text-[var(--status-danger)]">
                        {t('trips.stopOverage', { min: progress!.waitOverageMinutes })}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
