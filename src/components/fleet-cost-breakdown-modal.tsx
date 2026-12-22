import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import {
  deleteVehicleCostEntry,
  deleteVehicleFuelLog,
  getErrorDetail,
  listVehicleCosts,
  type VehicleProfitRow,
} from '@/lib/api';
import { Button, Notice, useToast } from '@/components/ui';
import { LoadingBlock } from '@/components/status-blocks';
import { formatDollarsAmount } from '@/lib/currency';
import { formatDate } from '@/lib/datetime';

type Props = {
  row: VehicleProfitRow | null;
  windowParams: { from: string; to: string };
  onClose: () => void;
};

export function FleetCostBreakdownModal({ row, windowParams, onClose }: Props) {
  const { t } = useTranslation('common');
  const toast = useToast();
  const queryClient = useQueryClient();

  const costsQuery = useQuery({
    queryKey: ['carrier', 'vehicle-costs', row?.vehicleId, windowParams.from, windowParams.to],
    queryFn: () => listVehicleCosts(row!.vehicleId, windowParams),
    enabled: Boolean(row),
  });

  const deleteFuelMutation = useMutation({
    mutationFn: (logId: string) => deleteVehicleFuelLog(row!.vehicleId, logId),
    onSuccess: async () => {
      toast.success(t('fleetPlus.entryDeleted', { defaultValue: 'Entry deleted.' }));
      await queryClient.invalidateQueries({ queryKey: ['carrier', 'vehicle-costs', row?.vehicleId] });
      await queryClient.invalidateQueries({ queryKey: ['carrier', 'fleet', 'analytics'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const deleteCostMutation = useMutation({
    mutationFn: (entryId: string) => deleteVehicleCostEntry(row!.vehicleId, entryId),
    onSuccess: async () => {
      toast.success(t('fleetPlus.entryDeleted', { defaultValue: 'Entry deleted.' }));
      await queryClient.invalidateQueries({ queryKey: ['carrier', 'vehicle-costs', row?.vehicleId] });
      await queryClient.invalidateQueries({ queryKey: ['carrier', 'fleet', 'analytics'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  if (!row) return null;
  const rego = row.registration ?? row.label ?? '';
  const deleting = deleteFuelMutation.isPending || deleteCostMutation.isPending;

  const categories = [
    { label: t('fleetPlus.costKinds.FUEL', { defaultValue: 'Fuel' }), amount: row.fuelAud },
    { label: t('fleetPlus.costKinds.WAGE', { defaultValue: 'Driver wages' }), amount: row.wagesAud },
    { label: t('fleetPlus.costKinds.TOLL', { defaultValue: 'Tolls' }), amount: row.tollsAud },
    { label: t('fleetPlus.costKinds.MAINTENANCE', { defaultValue: 'Maintenance' }), amount: row.maintenanceAud },
    { label: t('fleetPlus.depreciationLabel', { defaultValue: 'Depreciation' }), amount: row.depreciationAud },
    { label: t('fleetPlus.costKinds.OTHER', { defaultValue: 'Other' }), amount: row.otherCostsAud },
  ];

  return (
    <div
      className="clox-dialog-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !deleting) onClose();
      }}
    >
      <div className="clox-dialog max-w-2xl" role="dialog" aria-modal="true">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-clox-ink">
              {t('fleetAnalytics.breakdownTitle', {
                rego,
                defaultValue: `Cost breakdown — ${rego}`,
              })}
            </h2>
            <p className="mt-0.5 text-xs text-clox-mute">
              {t('fleetAnalytics.breakdownSubtitle', {
                total: formatDollarsAmount(row.totalCostsAud),
                km: row.distanceKm,
                defaultValue: `Total costs ${formatDollarsAmount(row.totalCostsAud)} across ${row.distanceKm} km`,
              })}
              {row.costPerKmAud != null ? ` · A$${row.costPerKmAud.toFixed(2)}/km` : ''}
              {row.fuelLitersPer100Km != null ? ` · ${row.fuelLitersPer100Km.toFixed(1)} L/100km` : ''}
            </p>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            {t('close', { defaultValue: 'Close' })}
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {categories.map((cat) => (
            <div
              key={cat.label}
              className="rounded-clox-sm border border-clox-border bg-clox-surface-alt px-3 py-2"
            >
              <p className="text-[11px] text-clox-mute">{cat.label}</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-clox-ink">
                {formatDollarsAmount(cat.amount)}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-4 max-h-72 space-y-4 overflow-y-auto pr-1">
          {costsQuery.isLoading ? <LoadingBlock label={t('loading')} /> : null}
          {costsQuery.isError ? (
            <Notice tone="error">{getErrorDetail(costsQuery.error)}</Notice>
          ) : null}

          {costsQuery.data ? (
            <>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-clox-mute">
                  {t('fleetPlus.tabFuelLog', { defaultValue: 'Fuel logs' })} (
                  {costsQuery.data.fuelLogs.length})
                </h3>
                {costsQuery.data.fuelLogs.length === 0 ? (
                  <p className="mt-1 text-xs text-clox-faint">
                    {t('fleetAnalytics.noFuelLogs', { defaultValue: 'No fuel logs in this period.' })}
                  </p>
                ) : (
                  <ul className="mt-1.5 divide-y divide-clox-border-soft rounded-clox-sm border border-clox-border">
                    {costsQuery.data.fuelLogs.map((log) => (
                      <li
                        key={log.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-mono font-medium text-clox-ink">
                            {formatDollarsAmount(log.amountAud)} · {log.liters} L
                            {log.odometerKm != null ? ` · ${log.odometerKm} km` : ''}
                          </p>
                          <p className="truncate text-clox-mute">
                            {formatDate(log.loggedAt)}
                            {log.notes ? ` · ${log.notes}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={deleting}
                          aria-label={t('fleetPlus.deleteEntry', { defaultValue: 'Delete entry' })}
                          onClick={() => deleteFuelMutation.mutate(log.id)}
                          className="rounded p-1 text-clox-faint hover:bg-clox-surface-alt hover:text-[var(--status-danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-clox-mute">
                  {t('fleetPlus.tabCostEntry', { defaultValue: 'Operating costs' })} (
                  {costsQuery.data.costEntries.length})
                </h3>
                {costsQuery.data.costEntries.length === 0 ? (
                  <p className="mt-1 text-xs text-clox-faint">
                    {t('fleetAnalytics.noCostEntries', {
                      defaultValue: 'No operating cost entries in this period.',
                    })}
                  </p>
                ) : (
                  <ul className="mt-1.5 divide-y divide-clox-border-soft rounded-clox-sm border border-clox-border">
                    {costsQuery.data.costEntries.map((entry) => (
                      <li
                        key={entry.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-mono font-medium text-clox-ink">
                            {formatDollarsAmount(entry.amountAud)} ·{' '}
                            {t(`fleetPlus.costKinds.${entry.kind}`, { defaultValue: entry.kind })}
                          </p>
                          <p className="truncate text-clox-mute">
                            {formatDate(entry.loggedAt)}
                            {entry.notes ? ` · ${entry.notes}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={deleting}
                          aria-label={t('fleetPlus.deleteEntry', { defaultValue: 'Delete entry' })}
                          onClick={() => deleteCostMutation.mutate(entry.id)}
                          className="rounded p-1 text-clox-faint hover:bg-clox-surface-alt hover:text-[var(--status-danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
