import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router-dom';
import {
  Building2,
  Calculator,
  Calendar,
  Clock,
  Landmark,
  Layers,
  MapPin,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import {
  getErrorDetail,
  getPlatformSettings,
  getRevenueSplitSettings,
  listOpsGeography,
  patchPlatformSettings,
  publishRevenueSplit,
  updateRegionEnabled,
} from '@/lib/api';
import { Button, Field, Notice, Select, StatusPill, useConfirm, useToast } from '@/components/ui';
import { CloxTaxInvoicingPanel } from '@/components/clox-tax-invoicing-panel';
import { LoadingBlock } from '@/components/status-blocks';
import { RevenueSplitStages } from '@/components/revenue-split-stages';
import { grossAdminToCloxPool } from '@/components/revenue-split-tree';
import { AdminRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

export function PlatformSettingsPage() {
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();

  const settings = useQuery({
    queryKey: ['admin', 'platform-settings'],
    queryFn: ({ signal }) => getPlatformSettings({ signal }),
    enabled: role === AdminRole.SUPER_ADMIN,
  });

  const revenueSplit = useQuery({
    queryKey: ['admin', 'revenue-split'],
    queryFn: ({ signal }) => getRevenueSplitSettings({ signal }),
    enabled: role === AdminRole.SUPER_ADMIN,
  });

  const geography = useQuery({
    queryKey: ['ops', 'geography'],
    queryFn: () => listOpsGeography(),
    enabled: role === AdminRole.SUPER_ADMIN,
  });

  const toggleRegionMut = useMutation({
    mutationFn: ({ code, enabled }: { code: string; enabled: boolean }) =>
      updateRegionEnabled(code, enabled),
    onSuccess: async (data) => {
      toast.success(
        t('platformSettings.regionToggleSuccess', {
          code: data.code,
          status: data.enabled
            ? t('platformSettings.regionActive', { defaultValue: 'Active' })
            : t('platformSettings.regionInactive', { defaultValue: 'Inactive' }),
          defaultValue: `Region ${data.code} is now ${data.enabled ? 'Active' : 'Inactive'}.`,
        }),
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ops', 'geography'] }),
        qc.invalidateQueries({ queryKey: ['jobs', 'meta', 'regions'] }),
      ]);
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  // Operational thresholds
  const [rescueBonus, setRescueBonus] = useState('5');
  const [rescueMinPlatform, setRescueMinPlatform] = useState('5');
  const [slaMinutes, setSlaMinutes] = useState('5');
  const [driverDelta, setDriverDelta] = useState('5');
  const [carrierDelta, setCarrierDelta] = useState('10');
  const [clearingDays, setClearingDays] = useState('7');
  const [gstRate, setGstRate] = useState('10');

  // Pricing model parameters (PER_KM vs HOURLY)
  const [perKmRateDollars, setPerKmRateDollars] = useState('2.50');
  const [perKmMinBaseDollars, setPerKmMinBaseDollars] = useState('50.00');
  const [hourlyRateDollars, setHourlyRateDollars] = useState('80.00');
  const [hourlyFloorHours, setHourlyFloorHours] = useState('4.0');
  const [hourlyMinBaseDollars, setHourlyMinBaseDollars] = useState('200.00');

  // Settlement cycle cadence & cutoff
  const [cadenceDays, setCadenceDays] = useState('14');
  const [cutoffHour, setCutoffHour] = useState('4');

  // State Master Tier governance toggle
  const [enableStateTier, setEnableStateTier] = useState<boolean>(false);

  // Stage 1: carrier % of gross. Stage 2: CLOX pool % (sum 100).
  const [carrierShare, setCarrierShare] = useState('70');
  const [cloxSuperShare, setCloxSuperShare] = useState('50');
  const [cloxStateShare, setCloxStateShare] = useState('30');
  const [cloxLocalShare, setCloxLocalShare] = useState('20');

  // Sender platform fee
  const [senderFeePercent, setSenderFeePercent] = useState('0');
  const [senderFeeMode, setSenderFeeMode] = useState<'EXCLUSIVE' | 'INCLUSIVE'>('EXCLUSIVE');
  const [minPlatformPercent, setMinPlatformPercent] = useState('10');

  // Waiting & detention policy (geofence.v1)
  const [freeWaitPickupMins, setFreeWaitPickupMins] = useState('30');
  const [freeWaitDropMins, setFreeWaitDropMins] = useState('60');
  const [waitingRateDollarsPerMin, setWaitingRateDollarsPerMin] = useState('1.00');

  useEffect(() => {
    if (!settings.data) return;
    setRescueBonus(String(settings.data.rescueCarrierBonusPercent ?? 5));
    setRescueMinPlatform(String(settings.data.rescueMinPlatformPercent ?? 5));
    setSlaMinutes(String(Math.round(settings.data.marketplaceRelistSlaMs / 60_000)));
    setDriverDelta(String(settings.data.driverUnavailableScoreDelta));
    setCarrierDelta(String(settings.data.carrierMarketplaceReleaseScoreDelta));
    setClearingDays(String(settings.data.carrierClearingDays ?? 7));
    setGstRate(String(settings.data.gstPercent ?? 10));

    if (settings.data.perKmRateCents != null) {
      setPerKmRateDollars((settings.data.perKmRateCents / 100).toFixed(2));
    }
    if (settings.data.perKmMinBaseCents != null) {
      setPerKmMinBaseDollars((settings.data.perKmMinBaseCents / 100).toFixed(2));
    }
    if (settings.data.hourlyRateCents != null) {
      setHourlyRateDollars((settings.data.hourlyRateCents / 100).toFixed(2));
    }
    if (settings.data.hourlyMinFloorHours != null) {
      setHourlyFloorHours(String(settings.data.hourlyMinFloorHours));
    }
    if (settings.data.hourlyMinBaseCents != null) {
      setHourlyMinBaseDollars((settings.data.hourlyMinBaseCents / 100).toFixed(2));
    }
    if (settings.data.settlementCycleCadenceDays != null) {
      setCadenceDays(String(settings.data.settlementCycleCadenceDays));
    }
    if (settings.data.settlementCutoffHour != null) {
      setCutoffHour(String(settings.data.settlementCutoffHour));
    }
    if (settings.data.enableStateMasterTier != null) {
      setEnableStateTier(Boolean(settings.data.enableStateMasterTier));
    }
    setSenderFeePercent(String(settings.data.senderPlatformFeePercent ?? 0));
    setSenderFeeMode(
      settings.data.senderPlatformFeeMode === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE',
    );
    setMinPlatformPercent(String(settings.data.minPlatformPercent ?? 10));
    if (settings.data.freeWaitPickupMinutes != null) {
      setFreeWaitPickupMins(String(settings.data.freeWaitPickupMinutes));
    }
    if (settings.data.freeWaitDropMinutes != null) {
      setFreeWaitDropMins(String(settings.data.freeWaitDropMinutes));
    }
    if (settings.data.waitingCentsPerMinuteIncGst != null) {
      setWaitingRateDollarsPerMin((settings.data.waitingCentsPerMinuteIncGst / 100).toFixed(2));
    }
  }, [settings.data]);

  useEffect(() => {
    const data = revenueSplit.data;
    if (!data) return;
    const p = data.effective.percents;
    const pool =
      data.cloxPool ??
      data.effective.cloxPool ??
      (p.cloxSuperPercent != null
        ? {
            cloxSuperPercent: p.cloxSuperPercent,
            cloxStatePercent: p.cloxStatePercent ?? 30,
            cloxLocalPercent: p.cloxLocalPercent ?? 20,
          }
        : grossAdminToCloxPool(p.superPercent ?? 15, p.statePercent ?? 10, p.localPercent ?? 5));
    setCarrierShare(String(p.carrierPercent ?? 70));
    setCloxSuperShare(String(pool.cloxSuperPercent));
    setCloxStateShare(String(pool.cloxStatePercent));
    setCloxLocalShare(String(pool.cloxLocalPercent));
  }, [revenueSplit.data]);

  const cloxPoolSum = useMemo(() => {
    return (
      (Number(cloxSuperShare) || 0) +
      (Number(cloxStateShare) || 0) +
      (Number(cloxLocalShare) || 0)
    );
  }, [cloxSuperShare, cloxStateShare, cloxLocalShare]);

  const carrierPct = Number(carrierShare) || 0;
  const cloxPoolPct = Math.max(0, 100 - carrierPct);

  const save = useMutation({
    mutationFn: () => {
      const rescueCarrierBonusPercent = Number(rescueBonus);
      const rescueMinPlatformPercent = Number(rescueMinPlatform);
      const slaMin = Number(slaMinutes);
      const driverUnavailableScoreDelta = Number(driverDelta);
      const carrierMarketplaceReleaseScoreDelta = Number(carrierDelta);
      const carrierClearing = Number(clearingDays);
      const gst = Number(gstRate);

      const perKmRate = Math.round(Number(perKmRateDollars) * 100);
      const perKmMinBase = Math.round(Number(perKmMinBaseDollars) * 100);
      const hourlyRate = Math.round(Number(hourlyRateDollars) * 100);
      const hourlyFloor = Number(hourlyFloorHours);
      const hourlyMinBase = Math.round(Number(hourlyMinBaseDollars) * 100);

      const cycleDays = Number(cadenceDays);
      const cycleCutoff = Number(cutoffHour);
      const feePct = Number(senderFeePercent);
      const minPlat = Number(minPlatformPercent);
      const waitPickup = Number(freeWaitPickupMins);
      const waitDrop = Number(freeWaitDropMins);
      const waitRateCents = Math.round(Number(waitingRateDollarsPerMin) * 100);

      if (
        !Number.isFinite(rescueCarrierBonusPercent) ||
        rescueCarrierBonusPercent < 0 ||
        rescueCarrierBonusPercent > 30 ||
        !Number.isFinite(rescueMinPlatformPercent) ||
        rescueMinPlatformPercent < 0 ||
        rescueMinPlatformPercent > 20 ||
        !Number.isFinite(slaMin) ||
        !Number.isFinite(driverUnavailableScoreDelta) ||
        !Number.isFinite(carrierMarketplaceReleaseScoreDelta) ||
        !Number.isFinite(carrierClearing) ||
        carrierClearing < 0 ||
        !Number.isFinite(gst) ||
        gst < 0 ||
        gst > 100 ||
        !Number.isFinite(perKmRate) ||
        perKmRate <= 0 ||
        !Number.isFinite(perKmMinBase) ||
        perKmMinBase < 0 ||
        !Number.isFinite(hourlyRate) ||
        hourlyRate <= 0 ||
        !Number.isFinite(hourlyFloor) ||
        hourlyFloor < 0.5 ||
        !Number.isFinite(hourlyMinBase) ||
        hourlyMinBase < 0 ||
        !Number.isFinite(cycleDays) ||
        cycleDays < 1 ||
        cycleDays > 90 ||
        !Number.isFinite(cycleCutoff) ||
        cycleCutoff < 0 ||
        cycleCutoff > 23 ||
        !Number.isFinite(feePct) ||
        feePct < 0 ||
        feePct > 30 ||
        !Number.isFinite(minPlat) ||
        minPlat < 1 ||
        minPlat > 50 ||
        !Number.isFinite(waitPickup) ||
        waitPickup < 1 ||
        waitPickup > 240 ||
        !Number.isFinite(waitDrop) ||
        waitDrop < 1 ||
        waitDrop > 240 ||
        !Number.isFinite(waitRateCents) ||
        waitRateCents < 0 ||
        waitRateCents > 50_000
      ) {
        throw new Error(
          t('platformSettings.invalid', {
            defaultValue: 'Please enter valid numbers, pricing rates, and settlement schedule.',
          }),
        );
      }
      return patchPlatformSettings({
        rescueCarrierBonusPercent: Math.round(rescueCarrierBonusPercent),
        rescueMinPlatformPercent: Math.round(rescueMinPlatformPercent),
        marketplaceRelistSlaMs: Math.round(slaMin * 60_000),
        driverUnavailableScoreDelta: Math.round(driverUnavailableScoreDelta),
        carrierMarketplaceReleaseScoreDelta: Math.round(carrierMarketplaceReleaseScoreDelta),
        carrierClearingDays: Math.round(carrierClearing),
        gstPercent: gst,
        perKmRateCents: perKmRate,
        perKmMinBaseCents: perKmMinBase,
        hourlyRateCents: hourlyRate,
        hourlyMinFloorHours: hourlyFloor,
        hourlyMinBaseCents: hourlyMinBase,
        settlementCycleCadenceDays: Math.round(cycleDays),
        settlementCutoffHour: Math.round(cycleCutoff),
        enableStateMasterTier: enableStateTier,
        senderPlatformFeePercent: Math.round(feePct),
        senderPlatformFeeMode: senderFeeMode,
        minPlatformPercent: Math.round(minPlat),
        freeWaitPickupMinutes: Math.round(waitPickup),
        freeWaitDropMinutes: Math.round(waitDrop),
        waitingCentsPerMinuteIncGst: waitRateCents,
      });
    },
    onSuccess: async () => {
      toast.success(t('platformSettings.saveSuccess'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin', 'platform-settings'] }),
        qc.invalidateQueries({ queryKey: ['jobs', 'meta', 'wait-policy'] }),
      ]);
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const toggleStateTierMut = useMutation({
    mutationFn: (enabled: boolean) => patchPlatformSettings({ enableStateMasterTier: enabled }),
    onSuccess: async (data) => {
      setEnableStateTier(Boolean(data.enableStateMasterTier));
      toast.success(
        data.enableStateMasterTier
          ? t('platformSettings.stateTierEnabledToast', {
              defaultValue: 'State Master Tier enabled. 3-tier franchise governance active.',
            })
          : t('platformSettings.stateTierDisabledToast', {
              statePct: Number(cloxStateShare) || 0,
              defaultValue:
                'State Master Tier disabled. State share ({{statePct}}% of CLOX pool) routed to Super Admin (HQ Holding). Direct 2-tier governance active.',
            }),
      );
      await qc.invalidateQueries({ queryKey: ['admin', 'platform-settings'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const handleToggleStateTier = async () => {
    const nextVal = !enableStateTier;
    const ok = await confirm({
      title: nextVal
        ? t('platformSettings.confirmEnableStateTierTitle', {
            defaultValue: 'Enable State Master Franchise Tier?',
          })
        : t('platformSettings.confirmDisableStateTierTitle', {
            defaultValue: 'Disable State Master Tier (Direct HQ Mode)?',
          }),
      description: nextVal
        ? t('platformSettings.confirmEnableStateTierDesc', {
            statePct: Number(cloxStateShare) || 0,
            defaultValue:
              'Enabling the State Master tier activates the 3-tier franchise model. Active State Masters will receive their designated State share ({{statePct}}% of the CLOX pool) on origin freight, and Local BDEs will escalate disputes to State Masters before Super Admin.',
          })
        : t('platformSettings.confirmDisableStateTierDesc', {
            statePct: Number(cloxStateShare) || 0,
            defaultValue:
              'Disabling the State Master tier transitions the platform to a Direct 2-Tier governance model. The State revenue share ({{statePct}}% of the CLOX pool) will automatically route directly to CLOX / Super Admin (HQ Holding). All Local BDE dispute escalations will bypass the State queue and go directly to Super Admin.',
          }),
      confirmLabel: nextVal
        ? t('platformSettings.enableStateTierAction', { defaultValue: 'Enable State Tier' })
        : t('platformSettings.disableStateTierAction', { defaultValue: 'Disable State Tier' }),
      cancelLabel: t('cancel', { defaultValue: 'Cancel' }),
      tone: nextVal ? 'default' : 'destructive',
    });
    if (!ok) return;
    toggleStateTierMut.mutate(nextVal);
  };

  const publishSplitMut = useMutation({
    mutationFn: async () => {
      if (cloxPoolSum !== 100) {
        throw new Error(
          t('platformSettings.cloxPoolSumError', {
            sum: cloxPoolSum,
            defaultValue: `CLOX pool shares must sum to 100% (got ${cloxPoolSum}%)`,
          }),
        );
      }
      const feePct = Number(senderFeePercent);
      const minPlat = Number(minPlatformPercent);
      if (
        !Number.isFinite(feePct) ||
        feePct < 0 ||
        feePct > 30 ||
        !Number.isFinite(minPlat) ||
        minPlat < 1 ||
        minPlat > 50
      ) {
        throw new Error(
          t('platformSettings.invalidFeeSettings', {
            defaultValue: 'Sender fee must be 0–30 and Min CLOX pool must be 1–50.',
          }),
        );
      }

      // Fee / mode / min CLOX live in this card but are PlatformSettings — persist them here
      // so "Publish" in this section does not silently drop fee changes.
      await patchPlatformSettings({
        senderPlatformFeePercent: Math.round(feePct),
        senderPlatformFeeMode: senderFeeMode,
        minPlatformPercent: Math.round(minPlat),
      });

      return publishRevenueSplit({
        carrierPercent: Math.round(carrierPct),
        cloxSuperPercent: Math.round(Number(cloxSuperShare)),
        cloxStatePercent: Math.round(Number(cloxStateShare)),
        cloxLocalPercent: Math.round(Number(cloxLocalShare)),
        notes: 'Updated from Platform Settings',
      });
    },
    onSuccess: async () => {
      toast.success(
        t('platformSettings.saveSplitSuccess', {
          defaultValue: 'Revenue split and sender fee settings published.',
        }),
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin', 'revenue-split'] }),
        qc.invalidateQueries({ queryKey: ['admin', 'platform-settings'] }),
      ]);
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const handlePublishSplit = async () => {
    if (cloxPoolSum !== 100) return;
    const ok = await confirm({
      title: t('platformSettings.confirmPublishSplitTitle', {
        defaultValue: 'Publish Revenue Split & Fee Settings?',
      }),
      description: t('platformSettings.confirmPublishSplitDesc', {
        defaultValue: `Carrier ${carrierPct}% · CLOX ${cloxPoolPct}% (Super ${cloxSuperShare}% / State ${cloxStateShare}% / Local ${cloxLocalShare}% of CLOX). Also saves sender fee ${senderFeePercent}% (${senderFeeMode}) and Min CLOX ${minPlatformPercent}%.`,
      }),
      confirmLabel: t('platformSettings.confirmPublishSplitAction', {
        defaultValue: 'Publish',
      }),
      cancelLabel: t('cancel', { defaultValue: 'Cancel' }),
      tone: 'default',
    });
    if (!ok) return;
    publishSplitMut.mutate();
  };

  const handleSaveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    const ok = await confirm({
      title: t('platformSettings.confirmSaveTitle', {
        defaultValue: 'Save Platform Configuration?',
      }),
      description: t('platformSettings.confirmSaveDesc', {
        defaultValue:
          'This will update marketplace operational SLA thresholds, freight quoting base rates (PER_KM and HOURLY), and the automated settlement disbursement schedule.',
      }),
      confirmLabel: t('platformSettings.confirmSaveAction', {
        defaultValue: 'Save Configuration',
      }),
      cancelLabel: t('cancel', { defaultValue: 'Cancel' }),
      tone: 'default',
    });
    if (!ok) return;
    save.mutate();
  };

  const handlePresetCadence = async (label: string, val: string) => {
    if (cadenceDays === val) return;
    const ok = await confirm({
      title: t('platformSettings.confirmPresetTitle', {
        label,
        defaultValue: `Apply ${label} Cadence Preset?`,
      }),
      description: t('platformSettings.confirmPresetDesc', {
        val,
        defaultValue: `This will set the settlement cycle window to ${val} days in the form. You must click "Save Platform Configuration" to apply the change.`,
      }),
      confirmLabel: t('platformSettings.confirmPresetAction', {
        defaultValue: 'Apply Preset',
      }),
      cancelLabel: t('cancel', { defaultValue: 'Cancel' }),
      tone: 'default',
    });
    if (!ok) return;
    setCadenceDays(val);
  };

  const handleToggleRegion = async (code: string, name: string, enabled: boolean) => {
    const actionLabel = enabled
      ? t('platformSettings.disable', { defaultValue: 'Disable' })
      : t('platformSettings.enable', { defaultValue: 'Enable' });
    const ok = await confirm({
      title: enabled
        ? t('platformSettings.confirmDisableRegionTitle', {
            code,
            name,
            defaultValue: `Disable Region ${code} (${name})?`,
          })
        : t('platformSettings.confirmEnableRegionTitle', {
            code,
            name,
            defaultValue: `Enable Region ${code} (${name})?`,
          }),
      description: enabled
        ? t('platformSettings.confirmDisableRegionDesc', {
            code,
            name,
            defaultValue: `Disabling ${code} (${name}) will suspend new freight bookings originating or terminating in this state and pause carrier dispatch for this region.`,
          })
        : t('platformSettings.confirmEnableRegionDesc', {
            code,
            name,
            defaultValue: `Enabling ${code} (${name}) will allow shippers to post jobs and carriers to receive dispatch offers across this state.`,
          }),
      confirmLabel: actionLabel,
      cancelLabel: t('cancel', { defaultValue: 'Cancel' }),
      tone: enabled ? 'destructive' : 'default',
    });
    if (!ok) return;
    toggleRegionMut.mutate({ code, enabled: !enabled });
  };

  if (role !== AdminRole.SUPER_ADMIN) return <Navigate to="/" replace />;
  if (settings.isLoading || revenueSplit.isLoading) {
    return <LoadingBlock label={t('platformSettings.loading')} />;
  }

  return (
    <div className="max-w-5xl space-y-8 pb-12">
      {/* ─── Page Header ─── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-clox-border pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-clox-md bg-clox-orange/10 text-clox-orange">
              <Sliders className="h-5 w-5" />
            </span>
            <h1 className="font-display text-2xl font-bold text-clox-ink">
              {t('platformSettings.title', { defaultValue: 'Platform Settings' })}
            </h1>
          </div>
          <p className="mt-1.5 text-sm text-clox-mute">
            {t('platformSettings.subtitle', {
              defaultValue:
                'Global operational policies, dynamic revenue distribution, freight pricing models, and regional coverage.',
            })}
          </p>
        </div>
        <div className="inline-flex items-center gap-2 self-start rounded-full border border-clox-border bg-clox-surface px-3 py-1.5 text-xs font-semibold text-clox-ink shadow-sm">
          <ShieldCheck className="h-4 w-4 text-[var(--status-ok)]" />
          <span>
            {t('platformSettings.superAdminPolicyBadge', { defaultValue: 'Super Admin Policy' })}
          </span>
        </div>
      </div>

      {settings.isError ? (
        <Notice tone="error">{getErrorDetail(settings.error)}</Notice>
      ) : null}

      {/* ─── 1. Carrier Share & Revenue Distribution Card ─── */}
      <section className="clox-card space-y-5 p-6 shadow-clox-1">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-clox-border pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-clox-ink">
              {t('platformSettings.revenueSplitCardTitle', {
                defaultValue: 'Carrier | CLOX Revenue Split',
              })}
            </h2>
            <p className="text-xs text-clox-mute">
              {t('platformSettings.revenueSplitCardSubtitle', {
                defaultValue:
                  'Two steps: first Carrier vs CLOX, then how CLOX is shared.',
              })}
            </p>
          </div>
          <Link
            to="/revenue-split"
            className="text-xs font-semibold text-clox-orange hover:underline"
          >
            {t('platformSettings.viewAuditHistory', { defaultValue: 'View Full Split Version History' })} &rarr;
          </Link>
        </div>

        <RevenueSplitStages
          carrierPercent={carrierPct}
          cloxSuperPercent={Number(cloxSuperShare) || 0}
          cloxStatePercent={Number(cloxStateShare) || 0}
          cloxLocalPercent={Number(cloxLocalShare) || 0}
          carrierValue={carrierShare}
          cloxSuperValue={cloxSuperShare}
          cloxStateValue={cloxStateShare}
          cloxLocalValue={cloxLocalShare}
          onCarrierChange={setCarrierShare}
          onCloxSuperChange={setCloxSuperShare}
          onCloxStateChange={setCloxStateShare}
          onCloxLocalChange={setCloxLocalShare}
        />

        <div className="grid gap-4 rounded-clox-md border border-clox-border bg-clox-surface-alt/40 p-4 sm:grid-cols-3">
          <Field
            label={t('platformSettings.senderFeePercent', {
              defaultValue: 'Sender platform fee %',
            })}
            hint={t('platformSettings.senderFeePercentHint', {
              defaultValue:
                'Usage fee on job base before Carrier|CLOX split (0–30). Saved when you Publish below.',
            })}
            value={senderFeePercent}
            onChange={(e) => setSenderFeePercent(e.target.value)}
            inputMode="numeric"
          />
          <Select
            label={t('platformSettings.senderFeeMode', { defaultValue: 'Sender fee mode' })}
            hint={t('platformSettings.senderFeeModeHint', {
              defaultValue: 'Exclusive: A$100 + 2% = A$102 charged. Inclusive: listed amount all-in.',
            })}
            value={senderFeeMode}
            onChange={(e) =>
              setSenderFeeMode(e.target.value === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE')
            }
          >
            <option value="EXCLUSIVE">Exclusive (add on top)</option>
            <option value="INCLUSIVE">Inclusive (all-in price)</option>
          </Select>
          <Field
            label={t('platformSettings.minPlatformPercent', {
              defaultValue: 'Min CLOX pool %',
            })}
            hint={t('platformSettings.minPlatformPercentHint', {
              defaultValue: 'Floor when applying carrier performance uplifts (default 10).',
            })}
            value={minPlatformPercent}
            onChange={(e) => setMinPlatformPercent(e.target.value)}
            inputMode="numeric"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-clox-border-soft pt-3">
          <Button
            type="button"
            variant="cta"
            disabled={publishSplitMut.isPending || cloxPoolSum !== 100}
            onClick={handlePublishSplit}
          >
            {publishSplitMut.isPending
              ? t('loading')
              : t('platformSettings.saveSplit', {
                  defaultValue: 'Publish split & fee settings',
                })}
          </Button>
        </div>
      </section>

      {/* ─── 2. State Master Tier Governance & Revenue Routing Card ─── */}
      <section className="clox-card space-y-5 p-6 shadow-clox-1">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-clox-border pb-3">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-clox-md bg-clox-orange/10 text-clox-orange">
              <Building2 className="h-5 w-5" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-semibold text-clox-ink">
                  {t('platformSettings.stateTierCardTitle', {
                    defaultValue: 'State Master Tier Governance & Revenue Routing',
                  })}
                </h2>
                <StatusPill tone={enableStateTier ? 'ok' : 'neutral'}>
                  {enableStateTier
                    ? t('platformSettings.stateTierActivePill', { defaultValue: 'Active (3-Tier Franchise)' })
                    : t('platformSettings.stateTierDisabledPill', { defaultValue: 'Disabled (Direct 2-Tier HQ)' })}
                </StatusPill>
              </div>
              <p className="mt-0.5 text-xs text-clox-mute">
                {t('platformSettings.stateTierCardSubtitle', {
                  defaultValue:
                    'Toggle State Master franchise participation. When disabled, State share routes to Super Admin and dispute escalations bypass State directly to Super Admin.',
                })}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant={enableStateTier ? 'destructive' : 'primary'}
            disabled={toggleStateTierMut.isPending}
            onClick={handleToggleStateTier}
          >
            {toggleStateTierMut.isPending
              ? t('loading')
              : enableStateTier
              ? t('platformSettings.disableStateTierBtn', { defaultValue: 'Disable State Master Tier' })
              : t('platformSettings.enableStateTierBtn', { defaultValue: 'Enable State Master Tier' })}
          </Button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 pt-1 text-xs">
          <div className="rounded-clox-md border border-clox-border bg-clox-surface-subtle p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-clox-ink">
              <Landmark className="h-4 w-4 text-clox-orange" />
              <span>
                {t('platformSettings.revenueRoutingTitle', {
                  statePct: Number(cloxStateShare) || 0,
                  defaultValue: 'State Revenue Routing ({{statePct}}% of CLOX pool)',
                })}
              </span>
            </div>
            <p className="text-clox-mute leading-relaxed">
              {enableStateTier
                ? t('platformSettings.revenueRoutingActiveDesc', {
                    statePct: Number(cloxStateShare) || 0,
                    defaultValue:
                      'Origin State share ({{statePct}}% of the CLOX pool) is allocated to the active State Master seat assigned to the pickup state/region.',
                  })
                : t('platformSettings.revenueRoutingDisabledDesc', {
                    statePct: Number(cloxStateShare) || 0,
                    defaultValue:
                      'State Master tier is disabled. The State share ({{statePct}}% of the CLOX pool) automatically routes directly to CLOX / Super Admin (HQ Holding).',
                  })}
            </p>
          </div>

          <div className="rounded-clox-md border border-clox-border bg-clox-surface-subtle p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-clox-ink">
              <Layers className="h-4 w-4 text-clox-orange" />
              <span>{t('platformSettings.disputeRoutingTitle', { defaultValue: 'Dispute Adjudication Workflow' })}</span>
            </div>
            <p className="text-clox-mute leading-relaxed">
              {enableStateTier
                ? t('platformSettings.disputeRoutingActiveDesc', {
                    defaultValue:
                      'Standard 3-tier escalation: Local BDE triages locally, escalates to State Master, who may rule or escalate to Super Admin.',
                  })
                : t('platformSettings.disputeRoutingDisabledDesc', {
                    defaultValue:
                      'Direct 2-tier escalation: Local BDE triages locally. All escalations bypass State Master and report directly to Super Admin for binding resolution.',
                  })}
            </p>
          </div>
        </div>
      </section>

      {/* ─── 3. Operational & Platform Parameters Form ─── */}
      <form
        className="space-y-6"
        onSubmit={handleSaveSettings}
        noValidate
      >
        {/* ─── Part A: Operational Thresholds & Marketplace SLA ─── */}
        <section className="clox-card space-y-5 p-6 shadow-clox-1">
          <div className="border-b border-clox-border pb-3">
            <h2 className="font-display text-base font-semibold text-clox-ink">
              {t('platformSettings.operationalCardTitle', {
                defaultValue: 'Operational Thresholds & Marketplace SLA',
              })}
            </h2>
            <p className="text-xs text-clox-mute">
              {t('platformSettings.operationalCardSubtitle', {
                defaultValue:
                  'Configure dispatch timers, reliability score impacts, holding windows, and tax rates.',
              })}
            </p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <Field
              label={t('platformSettings.rescueBonusLabel', {
                defaultValue: 'Rescue Carrier Bonus % (from CLOX)',
              })}
              hint={t('platformSettings.rescueBonusHint', {
                defaultValue:
                  'Extra % shifted from CLOX share to the rescue carrier on pre-trip re-listed loads (0–30). Customer price unchanged.',
              })}
              value={rescueBonus}
              onChange={(e) => setRescueBonus(e.target.value)}
              inputMode="numeric"
              required
            />
            <Field
              label={t('platformSettings.rescueMinPlatformLabel', {
                defaultValue: 'Rescue Min CLOX Share %',
              })}
              hint={t('platformSettings.rescueMinPlatformHint', {
                defaultValue:
                  'Floor for CLOX share on rescue jobs (0–20, default 5% to cover Stripe fees; separate from normal 10% cap).',
              })}
              value={rescueMinPlatform}
              onChange={(e) => setRescueMinPlatform(e.target.value)}
              inputMode="numeric"
              required
            />
            <Field
              label={t('platformSettings.slaLabel', { defaultValue: 'Marketplace Re-list SLA (min)' })}
              hint={t('platformSettings.slaHint', {
                defaultValue: 'Auto re-list pre-trip exceptions still awaiting carrier after this time.',
              })}
              value={slaMinutes}
              onChange={(e) => setSlaMinutes(e.target.value)}
              inputMode="numeric"
              required
            />
            <Field
              label={t('platformSettings.driverDeltaLabel', { defaultValue: 'Driver Score Delta' })}
              hint={t('platformSettings.driverDeltaHint', {
                defaultValue: 'Points deducted when a driver opens DRIVER_UNAVAILABLE.',
              })}
              value={driverDelta}
              onChange={(e) => setDriverDelta(e.target.value)}
              inputMode="numeric"
              required
            />
            <Field
              label={t('platformSettings.carrierDeltaLabel', { defaultValue: 'Carrier Score Delta' })}
              hint={t('platformSettings.carrierDeltaHint', {
                defaultValue: 'Points deducted when a job is released back to marketplace.',
              })}
              value={carrierDelta}
              onChange={(e) => setCarrierDelta(e.target.value)}
              inputMode="numeric"
              required
            />
            <Field
              label={t('platformSettings.clearingDaysLabel', { defaultValue: 'Carrier Clearing Pipeline (Days)' })}
              hint={t('platformSettings.clearingDaysHint', {
                defaultValue: 'Hold period before completed trip freight clears for payout (0 = instant).',
              })}
              value={clearingDays}
              onChange={(e) => setClearingDays(e.target.value)}
              inputMode="numeric"
              required
            />
            <Field
              label={t('platformSettings.gstLabel', { defaultValue: 'GST Rate %' })}
              hint={t('platformSettings.gstHint', {
                defaultValue: 'Applicable Australian Goods & Services Tax percentage (default 10%).',
              })}
              value={gstRate}
              onChange={(e) => setGstRate(e.target.value)}
              inputMode="decimal"
              required
            />
          </div>
        </section>

        {/* ─── Part B: Freight Pricing Models & Base Rates ─── */}
        <section className="clox-card space-y-5 p-6 shadow-clox-1">
          <div className="border-b border-clox-border pb-3">
            <h2 className="font-display text-base font-semibold text-clox-ink">
              {t('platformSettings.pricingTitle', {
                defaultValue: 'Default freight pricing & minimums',
              })}
            </h2>
            <Notice tone="error" className="mt-2.5 text-xs">
              <strong className="font-semibold">
                {t('note', { defaultValue: 'Note:' })}
              </strong>{' '}
              {t('platformSettings.pricingSubtitle', {
                defaultValue:
                  'Platform-wide minimum charges, GST, and minimum hourly booking duration. Rates for individual vehicle types are managed under Vehicle Classes — the default rates below are only used if a vehicle class doesn’t have its own rates set.',
              })}
            </Notice>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            {/* Model 1: PER_KM (Distance-Based) */}
            <div className="flex flex-col justify-between rounded-clox-md border border-clox-border bg-clox-surface-alt/40 p-5 space-y-4">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-clox-border pb-2.5">
                  <span className="font-mono text-xs font-bold uppercase text-clox-orange">
                    {t('platformSettings.perKmBadge', { defaultValue: '1. Distance-Based (PER_KM)' })}
                  </span>
                  <span className="shrink-0 whitespace-nowrap rounded bg-clox-surface px-2 py-0.5 text-[11px] font-medium text-clox-mute border border-clox-border-soft">
                    {t('platformSettings.perKmSubtitle', { defaultValue: 'Point-to-Point Freight' })}
                  </span>
                </div>

                <Field
                  label={t('platformSettings.perKmRateLabel', { defaultValue: 'Base Rate (A$ / km)' })}
                  hint={t('platformSettings.perKmRateHint', {
                    defaultValue: 'Rate per kilometre (e.g. 2.50 = A$2.50/km inc GST).',
                  })}
                  value={perKmRateDollars}
                  onChange={(e) => setPerKmRateDollars(e.target.value)}
                  inputMode="decimal"
                  required
                />

                <Field
                  label={t('platformSettings.perKmMinBaseLabel', {
                    defaultValue: 'Minimum Trip Base Fare (A$ inc GST)',
                  })}
                  hint={t('platformSettings.perKmMinBaseHint', {
                    defaultValue: 'Minimum base fare floor applied to distance jobs (e.g. 50.00 = A$50.00).',
                  })}
                  value={perKmMinBaseDollars}
                  onChange={(e) => setPerKmMinBaseDollars(e.target.value)}
                  inputMode="decimal"
                  required
                />
              </div>

              {/* High-Contrast Theme-Safe Formula Box */}
              <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4 text-xs text-clox-ink shadow-sm space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-clox-ink">
                  <Calculator className="h-4 w-4 text-clox-orange" />
                  <span>{t('platformSettings.pricingFormulaLabel', { defaultValue: 'Pricing Formula:' })}</span>
                </div>
                <div className="rounded border border-clox-border-soft bg-clox-surface-alt px-3 py-2 font-mono text-[11.5px] text-clox-ink break-all">
                  Estimate = max(${perKmMinBaseDollars || '50.00'}, Distance (km) × ${perKmRateDollars || '2.50'})
                </div>
                <p className="text-[11px] text-clox-mute">
                  {t('platformSettings.perKmFormulaDesc', {
                    defaultValue:
                      'Standard distance formula applied from pickup to drop-off, protected by the trip base fare floor.',
                  })}
                </p>
              </div>
            </div>

            {/* Model 2: HOURLY (Time-Based) */}
            <div className="flex flex-col justify-between rounded-clox-md border border-clox-border bg-clox-surface-alt/40 p-5 space-y-4">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-clox-border pb-2.5">
                  <span className="font-mono text-xs font-bold uppercase text-clox-orange">
                    {t('platformSettings.hourlyBadge', { defaultValue: '2. Time-Based (HOURLY)' })}
                  </span>
                  <span className="shrink-0 whitespace-nowrap rounded bg-clox-surface px-2 py-0.5 text-[11px] font-medium text-clox-mute border border-clox-border-soft">
                    {t('platformSettings.hourlySubtitle', { defaultValue: 'Multi-Stop (up to 4 stops)' })}
                  </span>
                </div>

                <Field
                  label={t('platformSettings.hourlyRateLabel', { defaultValue: 'Hourly Rate (A$ / hr)' })}
                  hint={t('platformSettings.hourlyRateHint', {
                    defaultValue: 'Base rate per billable hour (e.g. 80.00 = A$80.00/hr inc GST).',
                  })}
                  value={hourlyRateDollars}
                  onChange={(e) => setHourlyRateDollars(e.target.value)}
                  inputMode="decimal"
                  required
                />

                <div className="grid grid-cols-2 gap-3">
                  <Field
                    label={t('platformSettings.hourlyFloorHoursLabel', { defaultValue: 'Floor Hours' })}
                    hint={t('platformSettings.hourlyFloorHoursHint', { defaultValue: 'Min billable hours (e.g. 4.0).' })}
                    value={hourlyFloorHours}
                    onChange={(e) => setHourlyFloorHours(e.target.value)}
                    inputMode="decimal"
                    required
                  />
                  <Field
                    label={t('platformSettings.hourlyMinBaseLabel', { defaultValue: 'Platform Min Floor (A$)' })}
                    hint={t('platformSettings.hourlyMinBaseHint', { defaultValue: 'Absolute floor (A$200.00).' })}
                    value={hourlyMinBaseDollars}
                    onChange={(e) => setHourlyMinBaseDollars(e.target.value)}
                    inputMode="decimal"
                    required
                  />
                </div>
              </div>

              {/* High-Contrast Theme-Safe Formula Box */}
              <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4 text-xs text-clox-ink shadow-sm space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-clox-ink">
                  <Clock className="h-4 w-4 text-clox-orange" />
                  <span>{t('platformSettings.minBaseChargeLabel', { defaultValue: 'Minimum Base Charge:' })}</span>
                </div>
                <div className="rounded border border-clox-border-soft bg-clox-surface-alt px-3 py-2 font-mono text-[11.5px] text-clox-ink break-all">
                  {hourlyFloorHours || '4.0'} hrs × A${hourlyRateDollars || '80.00'} = A$
                  {(
                    (Number(hourlyFloorHours) || 4) *
                    (Number(hourlyRateDollars) || 80)
                  ).toFixed(2)}{' '}
                  AUD ({t('platformSettings.platformFloor', { defaultValue: 'Platform Floor' })}: A${hourlyMinBaseDollars || '200.00'})
                </div>
                <p className="text-[11px] text-clox-mute">
                  {t('platformSettings.hourlyFormulaDesc', {
                    defaultValue:
                      'Applied across scheduled duration or minimum hours floor for multi-stop freight bookings.',
                  })}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ─── Waiting & Detention Policy (geofence.v1) ─── */}
        <section className="clox-card space-y-5 p-6 shadow-clox-1">
          <div className="border-b border-clox-border pb-3">
            <h2 className="font-display text-base font-semibold text-clox-ink">
              {t('platformSettings.waitingPolicyTitle', {
                defaultValue: 'Waiting & Detention Policy (Loading / Unloading)',
              })}
            </h2>
            <p className="text-xs text-clox-mute">
              {t('platformSettings.waitingPolicySubtitle', {
                defaultValue:
                  'Free waiting time per stop before automatic per-minute Waiting Surcharges apply (surcharge split follows the platform surcharge policy below).',
              })}
            </p>
          </div>

          <div className="grid gap-6 sm:grid-cols-3">
            <Field
              label={t('platformSettings.freeWaitPickupLabel', {
                defaultValue: 'Free Loading Time — Pickup (mins)',
              })}
              hint={t('platformSettings.freeWaitPickupHint', {
                defaultValue: 'Default: 30 minutes free per pickup stop.',
              })}
              value={freeWaitPickupMins}
              onChange={(e) => setFreeWaitPickupMins(e.target.value)}
              inputMode="numeric"
              required
            />
            <Field
              label={t('platformSettings.freeWaitDropLabel', {
                defaultValue: 'Free Unloading Time — Drop-off (mins)',
              })}
              hint={t('platformSettings.freeWaitDropHint', {
                defaultValue: 'Default: 60 minutes free per drop-off stop.',
              })}
              value={freeWaitDropMins}
              onChange={(e) => setFreeWaitDropMins(e.target.value)}
              inputMode="numeric"
              required
            />
            <Field
              label={t('platformSettings.waitingRateLabel', {
                defaultValue: 'Waiting Rate (A$ / min inc GST)',
              })}
              hint={t('platformSettings.waitingRateHint', {
                hourly: (Math.max(0, Number(waitingRateDollarsPerMin) || 0) * 60).toFixed(2),
                defaultValue: `Equivalent to A$${(Math.max(0, Number(waitingRateDollarsPerMin) || 0) * 60).toFixed(2)}/hr inc GST (AU benchmark: A$80–A$120/hr).`,
              })}
              value={waitingRateDollarsPerMin}
              onChange={(e) => setWaitingRateDollarsPerMin(e.target.value)}
              inputMode="decimal"
              required
            />
          </div>
        </section>

        {/* ─── Part C: Settlement Cycle & Payout Schedule ─── */}
        <section className="clox-card space-y-5 p-6 shadow-clox-1">
          <div className="border-b border-clox-border pb-3">
            <h2 className="font-display text-base font-semibold text-clox-ink">
              {t('platformSettings.settlementCycleTitle', {
                defaultValue: 'Settlement Cycle & Payout Schedule',
              })}
            </h2>
            <p className="text-xs text-clox-mute">
              {t('platformSettings.settlementCycleSubtitle', {
                defaultValue:
                  'Rolling settlement cadence and autonomous disbursement sweep hour for carrier and partner net payouts.',
              })}
            </p>
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <Field
                label={t('platformSettings.cadenceLabel', { defaultValue: 'Cycle Cadence (Days)' })}
                hint={t('platformSettings.cadenceHint', {
                  defaultValue: 'Common presets: 7 (Weekly), 14 (Fortnightly), 30 (Monthly).',
                })}
                value={cadenceDays}
                onChange={(e) => setCadenceDays(e.target.value)}
                inputMode="numeric"
                required
              />
              <div className="mt-2 flex items-center gap-2">
                {[
                  {
                    label: t('platformSettings.presetWeekly', { defaultValue: 'Weekly (7d)' }),
                    val: '7',
                  },
                  {
                    label: t('platformSettings.presetFortnightly', { defaultValue: 'Fortnightly (14d)' }),
                    val: '14',
                  },
                  {
                    label: t('platformSettings.presetMonthly', { defaultValue: 'Monthly (30d)' }),
                    val: '30',
                  },
                ].map((preset) => (
                  <button
                    key={preset.val}
                    type="button"
                    onClick={() => handlePresetCadence(preset.label, preset.val)}
                    className={`rounded-clox-sm px-3 py-1.5 text-xs font-semibold transition ${
                      cadenceDays === preset.val
                        ? 'bg-clox-orange text-white shadow-sm'
                        : 'border border-clox-border bg-clox-surface text-clox-mute hover:border-clox-mute hover:text-clox-ink'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <Field
              label={t('platformSettings.cutoffHourLabel', {
                defaultValue: 'Automated Cutoff Hour (0–23 AEST)',
              })}
              hint={t('platformSettings.cutoffHourHint', {
                defaultValue:
                  'Hour of day when autonomous watchdog triggers automated payout run (e.g. 4 = 4:00 AM AEST).',
              })}
              value={cutoffHour}
              onChange={(e) => setCutoffHour(e.target.value)}
              inputMode="numeric"
              required
            />
          </div>

          {/* High-Contrast Policy Callout Box */}
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4 text-xs text-clox-ink shadow-sm space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-clox-ink">
              <Calendar className="h-4 w-4 text-clox-orange" />
              <span>
                {t('platformSettings.activeWatchdogPolicyLabel', {
                  defaultValue: 'Active Settlement Watchdog Policy:',
                })}
              </span>
            </div>
            <p className="text-[11.5px] text-clox-mute">
              {t('platformSettings.activeWatchdogPolicyDesc', {
                cadence: cadenceDays,
                cutoff: cutoffHour,
                defaultValue: `Rolling ${cadenceDays}-day settlement window. Automated autonomous disbursement sweep executes at ${cutoffHour}:00 AM AEST on the scheduled settlement cycle close date.`,
              })}
            </p>
          </div>
        </section>

        {/* ─── Form Submission Action Bar ─── */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-sm">
          {save.isError ? (
            <Notice tone="error">{getErrorDetail(save.error)}</Notice>
          ) : (
            <p className="text-xs text-clox-mute">
              {t('platformSettings.saveBannerHint', {
                defaultValue:
                  'Changes take effect immediately across all newly created bookings and settlement cycles.',
              })}
            </p>
          )}

          <Button type="submit" variant="cta" disabled={save.isPending} className="px-6 py-2.5">
            {save.isPending
              ? t('loading')
              : t('platformSettings.saveAllSettings', { defaultValue: 'Save Platform Configuration' })}
          </Button>
        </div>
      </form>

      {/* ─── 3. Service Regions & Coverage Card ─── */}
      <section className="clox-card space-y-5 p-6 shadow-clox-1">
        <div className="border-b border-clox-border pb-3">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-clox-orange" />
            <h2 className="font-display text-base font-semibold text-clox-ink">
              {t('platformSettings.regionsTitle', {
                defaultValue: 'Service Regions & Marketplace Coverage (Australia)',
              })}
            </h2>
          </div>
          <p className="mt-1 text-xs text-clox-mute">
            {t('platformSettings.regionsSubtitle', {
              defaultValue:
                'Enable or disable Australian states and territories for marketplace operations, carrier coverage, and job matching.',
            })}
          </p>
        </div>

        {geography.isLoading ? (
          <LoadingBlock label={t('loading')} />
        ) : geography.isError ? (
          <Notice tone="error">{getErrorDetail(geography.error)}</Notice>
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {(geography.data?.regions ?? []).map((r) => {
              const isMutating =
                toggleRegionMut.isPending &&
                toggleRegionMut.variables?.code === r.code;
              return (
                <div
                  key={r.code}
                  className="flex flex-col justify-between rounded-clox-md border border-clox-border bg-clox-surface p-4 transition hover:border-clox-border-soft hover:shadow-sm"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-base font-bold text-clox-ink">
                        {r.code}
                      </span>
                      <StatusPill tone={r.enabled ? 'ok' : 'neutral'}>
                        {r.enabled
                          ? t('platformSettings.regionActive', { defaultValue: 'Active' })
                          : t('platformSettings.regionInactive', { defaultValue: 'Inactive' })}
                      </StatusPill>
                    </div>
                    <p className="mt-1.5 truncate text-xs font-medium text-clox-mute" title={r.name}>
                      {r.name}
                    </p>
                  </div>

                  <div className="mt-4 border-t border-clox-border-soft pt-3">
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => handleToggleRegion(r.code, r.name, r.enabled)}
                      className={`w-full rounded-clox-sm px-3 py-1.5 text-xs font-semibold transition shadow-sm ${
                        r.enabled
                          ? 'border border-clox-border bg-clox-surface text-clox-ink hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] hover:border-[var(--status-danger-bd)]'
                          : 'border border-clox-orange bg-clox-orange text-white hover:bg-clox-orange/90'
                      }`}
                    >
                      {isMutating
                        ? t('loading')
                        : r.enabled
                        ? t('platformSettings.disable', { defaultValue: 'Disable' })
                        : t('platformSettings.enable', { defaultValue: 'Enable' })}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <CloxTaxInvoicingPanel settings={settings.data} />
    </div>
  );
}
