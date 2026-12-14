import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Bookmark, Trash2 } from 'lucide-react';
import {
  createSenderSavedAddress,
  deleteSenderSavedAddress,
  getErrorDetail,
  type SenderSavedAddress,
} from '@/lib/api';
import { Button, useConfirm, useToast } from '@/components/ui';

type Props = {
  role: 'PICKUP' | 'DROPOFF';
  addresses: SenderSavedAddress[];
  /** Optional set of active AU state codes (e.g. from regionsMeta). Hides saved addresses in inactive states. */
  allowedStates?: Set<string> | null;
  currentAddress: {
    addressLine: string;
    suburb: string;
    state: string;
    postcode: string;
    lat?: number | null;
    lng?: number | null;
    contactName?: string;
    contactPhone?: string;
    contactEmail?: string;
  };
  onSelect: (addr: SenderSavedAddress) => void;
};

export function SenderSavedAddressPicker({
  role,
  addresses,
  allowedStates,
  currentAddress,
  onSelect,
}: Props) {
  const { t } = useTranslation('common');
  const toast = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [savingOpen, setSavingOpen] = useState(false);
  const [label, setLabel] = useState('');

  const matching = addresses.filter((a) => {
    if (a.role !== 'BOTH' && a.role !== role) return false;
    if (allowedStates && allowedStates.size > 0) {
      return allowedStates.has(a.state.trim().toUpperCase());
    }
    return true;
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      createSenderSavedAddress({
        label: label.trim() || currentAddress.suburb.trim() || 'Saved location',
        role,
        addressLine: currentAddress.addressLine.trim(),
        suburb: currentAddress.suburb.trim(),
        state: currentAddress.state.trim(),
        postcode: currentAddress.postcode.trim(),
        ...(typeof currentAddress.lat === 'number' && typeof currentAddress.lng === 'number'
          ? { lat: currentAddress.lat, lng: currentAddress.lng }
          : {}),
        defaultContactName: currentAddress.contactName?.trim() || null,
        defaultContactPhone: currentAddress.contactPhone?.trim() || null,
        defaultContactEmail: currentAddress.contactEmail?.trim() || null,
      }),
    onSuccess: async () => {
      toast.success(
        t('jobs.savedAddressAdded', { defaultValue: 'Address saved to your address book.' }),
      );
      setLabel('');
      setSavingOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['sender', 'saved-addresses'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteSenderSavedAddress(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['sender', 'saved-addresses'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const canSaveCurrent =
    currentAddress.addressLine.trim().length >= 2 &&
    currentAddress.suburb.trim().length >= 2 &&
    /^\d{4}$/.test(currentAddress.postcode.trim());

  return (
    <div className="mb-3 space-y-2">
      {matching.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-clox-mute">
            <Bookmark className="h-3 w-3" aria-hidden />
            {t('jobs.savedAddressesLabel', { defaultValue: 'Saved:' })}
          </span>
          {matching.map((addr) => (
            <span
              key={addr.id}
              className="inline-flex items-center gap-1 rounded-full border border-clox-border bg-clox-surface px-2.5 py-0.5 text-xs text-clox-ink"
            >
              <button
                type="button"
                onClick={() => onSelect(addr)}
                className="font-medium hover:text-clox-orange"
                title={`${addr.addressLine}, ${addr.suburb} ${addr.state} ${addr.postcode}`}
              >
                {addr.label} ({addr.suburb})
              </button>
              <button
                type="button"
                aria-label={t('jobs.deleteSavedAddress', { defaultValue: 'Delete saved address' })}
                disabled={deleteMutation.isPending}
                onClick={() => {
                  void (async () => {
                    const ok = await confirm({
                      title: t('jobs.deleteSavedAddressTitle', {
                        defaultValue: 'Delete saved address?',
                      }),
                      description: t('jobs.deleteSavedAddressBody', {
                        label: addr.label,
                        defaultValue: `Remove "${addr.label}" from your saved addresses?`,
                      }),
                      confirmLabel: t('delete', { defaultValue: 'Delete' }),
                      tone: 'destructive',
                    });
                    if (ok) deleteMutation.mutate(addr.id);
                  })();
                }}
                className="text-clox-faint hover:text-[var(--status-danger)]"
              >
                <Trash2 className="h-3 w-3" aria-hidden />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {canSaveCurrent ? (
        savingOpen ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t('jobs.savedAddressLabelPlaceholder', {
                defaultValue: 'Label (e.g. Melbourne Warehouse)',
              })}
              className="w-56 rounded border border-clox-border bg-clox-surface px-2.5 py-1 text-xs text-clox-ink"
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending
                ? t('submitting', { defaultValue: 'Saving…' })
                : t('jobs.saveAddressConfirm', { defaultValue: 'Save' })}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setSavingOpen(false);
                setLabel('');
              }}
            >
              {t('cancel', { defaultValue: 'Cancel' })}
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setSavingOpen(true)}
            className="inline-flex items-center gap-1 text-xs font-medium text-clox-orange hover:underline"
          >
            <Bookmark className="h-3 w-3" aria-hidden />
            {t('jobs.saveThisAddress', { defaultValue: 'Save address for future bookings' })}
          </button>
        )
      ) : null}
    </div>
  );
}
