import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getErrorDetail } from '@/lib/api';
import { lookupAbn, type AbrLookupResult } from '@/lib/api/compliance';
import { isValidAbnChecksum } from '@/lib/validation';
import { Button, Notice } from '@/components/ui';

export function AbnLookupButton({
  abn,
  onResolved,
}: {
  abn: string;
  onResolved: (result: AbrLookupResult) => void;
}) {
  const { t } = useTranslation();
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'info' | 'error'; text: string } | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      const cleaned = abn.replace(/\s/g, '');
      if (!/^\d{11}$/.test(cleaned)) {
        throw new Error(
          t('abnLookup.enter11Digits', { defaultValue: 'Enter an 11-digit ABN before looking up.' }),
        );
      }
      if (!isValidAbnChecksum(cleaned)) {
        throw new Error(
          t('abnLookup.invalidChecksum', {
            defaultValue: 'Invalid Australian Business Number (ATO Mod-89 checksum failed).',
          }),
        );
      }
      return lookupAbn(cleaned);
    },
    onSuccess: (res) => {
      onResolved(res);
      if (!res.configured) {
        setFeedback({
          tone: 'info',
          text: t('abnLookup.checksumValidOffline', {
            defaultValue:
              'Valid 11-digit ABN checksum. Live ABR entity lookup activates automatically once ABR_GUID is configured.',
          }),
        });
      } else if (res.valid && res.entityName) {
        setFeedback({
          tone: 'success',
          text: t('abnLookup.verified', {
            entityName: res.entityName,
            status: res.abnStatus ?? t('abnLookup.activeStatus', { defaultValue: 'Active' }),
            defaultValue: 'ABR Verified: {{entityName}} ({{status}})',
          }),
        });
      } else {
        setFeedback({
          tone: 'error',
          text:
            res.message ||
            t('abnLookup.notActive', {
              defaultValue: 'ABN not active on the Australian Business Register.',
            }),
        });
      }
    },
    onError: (err) => {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : getErrorDetail(err),
      });
    },
  });

  return (
    <div className="mb-4 -mt-2 space-y-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={mutation.isPending || !abn.trim()}
        onClick={() => {
          setFeedback(null);
          mutation.mutate();
        }}
      >
        {mutation.isPending
          ? t('abnLookup.lookingUp', { defaultValue: 'Looking up ABN…' })
          : t('abnLookup.cta', { defaultValue: 'Look up ABN (ABR)' })}
      </Button>
      {feedback ? (
        <Notice tone={feedback.tone} className="text-xs">
          {feedback.text}
        </Notice>
      ) : null}
    </div>
  );
}
