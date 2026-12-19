import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { getErrorDetail, updateJobReceiver, type JobSummary } from '@/lib/api';
import { Button, Field, Notice, StatusPill, StepChips, useToast } from '@/components/ui';
import { jobStatusTone } from '@/lib/status-tone';
import { optionalPhoneSchema, requiredPhoneSchema } from '@/lib/validation';

type ReceiverWizardStep = 'primary' | 'dropoffs';

export function JobReceiverForm({ jobId, job }: { jobId: string; job: JobSummary }) {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();

  const dropoffs = (job.stops ?? []).filter((s) => s.stopType === 'DROPOFF' && s.id);
  const pickups = (job.stops ?? []).filter((s) => s.stopType === 'PICKUP' && s.id);
  const hasMultiDropoffs = dropoffs.length > 1;
  const [step, setStep] = useState<ReceiverWizardStep>('primary');

  const schema = z.object({
    receiverName: z.string().trim().min(1, t('validation.receiverNameRequired')),
    receiverEmail: z
      .string()
      .trim()
      .min(1, t('validation.receiverEmailRequired'))
      .email(t('validation.receiverEmailInvalid')),
    receiverPhone: requiredPhoneSchema(
      t('validation.receiverPhoneRequired', { defaultValue: 'Enter receiver phone number' }),
      t('validation.receiverPhoneInvalid', {
        defaultValue: 'Enter a valid Australian phone number (e.g. 04xx xxx xxx or +61...)',
      }),
    ),
    receiverAltEmail: z
      .string()
      .trim()
      .optional()
      .refine((v) => !v || z.string().email().safeParse(v).success, {
        message: t('validation.receiverEmailInvalid'),
      }),
    receiverAltPhone: optionalPhoneSchema(
      t('validation.receiverPhoneInvalid', {
        defaultValue: 'Enter a valid Australian phone number (e.g. 04xx xxx xxx or +61...)',
      }),
    ),
  });

  type ReceiverForm = z.infer<typeof schema>;

  const form = useForm<ReceiverForm>({
    resolver: zodResolver(schema),
    defaultValues: {
      receiverName: job.receiverName || '',
      receiverEmail: job.receiverEmail || '',
      receiverPhone: job.receiverPhone || '',
      receiverAltEmail: job.receiverAltEmail || '',
      receiverAltPhone: job.receiverAltPhone || '',
    },
  });

  const [stopReceivers, setStopReceivers] = useState<
    Record<string, { receiverName: string; receiverEmail: string }>
  >(() => {
    const initial: Record<string, { receiverName: string; receiverEmail: string }> = {};
    for (const s of dropoffs) {
      if (!s.id) continue;
      initial[s.id] = {
        receiverName: s.receiverName || job.receiverName || '',
        receiverEmail: s.receiverEmail || job.receiverEmail || '',
      };
    }
    return initial;
  });

  const [stopPickups, setStopPickups] = useState<
    Record<string, { pickupContactName: string; pickupContactEmail: string; pickupContactPhone: string }>
  >(() => {
    const initial: Record<
      string,
      { pickupContactName: string; pickupContactEmail: string; pickupContactPhone: string }
    > = {};
    for (const s of pickups) {
      if (!s.id) continue;
      initial[s.id] = {
        pickupContactName: s.pickupContactName || '',
        pickupContactEmail: s.pickupContactEmail || '',
        pickupContactPhone: s.pickupContactPhone || '',
      };
    }
    return initial;
  });

  const mutation = useMutation({
    mutationFn: (values: ReceiverForm) => {
      const dropoffPatches = dropoffs
        .filter((s): s is typeof s & { id: string } => Boolean(s.id))
        .map((s) => ({
          id: s.id,
          receiverName: stopReceivers[s.id]?.receiverName?.trim() || null,
          receiverEmail: stopReceivers[s.id]?.receiverEmail?.trim() || null,
        }));
      // Only include PICKUP stop patches when actually changed (avoids touching already-completed pickups).
      const pickupPatches = pickups
        .filter((s): s is typeof s & { id: string } => Boolean(s.id))
        .flatMap((s) => {
          const cur = stopPickups[s.id];
          if (!cur) return [];
          const nextName = cur.pickupContactName.trim() || null;
          const nextEmail = cur.pickupContactEmail.trim() || null;
          const nextPhone = cur.pickupContactPhone.trim() || null;
          const changed =
            nextName !== (s.pickupContactName?.trim() || null) ||
            nextEmail !== (s.pickupContactEmail?.trim() || null) ||
            nextPhone !== (s.pickupContactPhone?.trim() || null);
          return changed
            ? [
                {
                  id: s.id,
                  pickupContactName: nextName,
                  pickupContactEmail: nextEmail,
                  pickupContactPhone: nextPhone,
                },
              ]
            : [];
        });
      return updateJobReceiver(jobId, {
        receiverName: values.receiverName.trim(),
        receiverEmail: values.receiverEmail.trim(),
        receiverPhone: values.receiverPhone.trim(),
        receiverAltEmail: values.receiverAltEmail?.trim() || null,
        receiverAltPhone: values.receiverAltPhone?.trim() || null,
        stops: [...dropoffPatches, ...pickupPatches],
      });
    },
    onSuccess: async () => {
      toast.success(t('jobs.receiverUpdated'));
      await qc.invalidateQueries({ queryKey: ['jobs', jobId] });
      navigate(`/jobs/${jobId}`, { replace: true });
    },
  });

  const goNextFromPrimary = async () => {
    const ok = await form.trigger([
      'receiverName',
      'receiverEmail',
      'receiverPhone',
      'receiverAltEmail',
      'receiverAltPhone',
    ]);
    if (!ok) return;
    if (hasMultiDropoffs) {
      setStep('dropoffs');
      return;
    }
    await form.handleSubmit((values) => mutation.mutate(values))();
  };

  const selectReceiverStep = async (next: ReceiverWizardStep) => {
    if (next === step) return;
    if (next === 'dropoffs' && step === 'primary') {
      const ok = await form.trigger([
        'receiverName',
        'receiverEmail',
        'receiverPhone',
        'receiverAltEmail',
        'receiverAltPhone',
      ]);
      if (!ok) return;
    }
    setStep(next);
  };

  const primaryFields = (
    <>
      <Field
        label={t('jobs.receiverName')}
        required
        error={form.formState.errors.receiverName?.message}
        {...form.register('receiverName')}
      />
      <Field
        label={t('jobs.receiverEmail')}
        required
        type="email"
        error={form.formState.errors.receiverEmail?.message}
        {...form.register('receiverEmail')}
      />
      <Field
        label={t('jobs.receiverPhone')}
        required
        type="tel"
        placeholder={t('jobs.placeholderReceiverPhone', { defaultValue: '+61 400 000 000' })}
        error={form.formState.errors.receiverPhone?.message}
        {...form.register('receiverPhone')}
      />
      <div className="grid grid-cols-1 gap-0 sm:grid-cols-2 sm:gap-2">
        <Field
          label={t('jobs.receiverAltEmail', { defaultValue: 'Alternate Email (optional)' })}
          type="email"
          placeholder={t('jobs.placeholderReceiverAltEmail', {
            defaultValue: 'secondary@example.com',
          })}
          error={form.formState.errors.receiverAltEmail?.message}
          {...form.register('receiverAltEmail')}
        />
        <Field
          label={t('jobs.receiverAltPhone', { defaultValue: 'Alternate Phone (optional)' })}
          type="tel"
          placeholder={t('jobs.placeholderReceiverAltPhone', {
            defaultValue: '+61 3 9000 0000',
          })}
          error={form.formState.errors.receiverAltPhone?.message}
          {...form.register('receiverAltPhone')}
        />
      </div>
      {pickups.length > 0 ? (
        <div className="mt-4 space-y-3 border-t border-clox-border-soft pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-clox-mute">
            {t('jobs.pickupContactOptionalTitle', {
              defaultValue: 'Third-party warehouse / pickup contacts (optional)',
            })}
          </p>
          {pickups.map((s) =>
            s.id ? (
              <div
                key={s.id}
                className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-3"
              >
                <p className="mb-2 text-xs font-semibold text-clox-ink">
                  {t('jobs.pickupStopLabel', {
                    defaultValue: 'Pickup: {{suburb}}',
                    suburb: s.suburb ?? `#${s.sequence + 1}`,
                  })}
                </p>
                <div className="grid grid-cols-1 gap-0 sm:grid-cols-3 sm:gap-2">
                  <Field
                    label={t('jobs.pickupContactNameLabel', { defaultValue: 'Site contact name' })}
                    value={stopPickups[s.id]?.pickupContactName ?? ''}
                    onChange={(e) =>
                      setStopPickups((prev) => ({
                        ...prev,
                        [s.id!]: {
                          pickupContactName: e.target.value,
                          pickupContactEmail: prev[s.id!]?.pickupContactEmail ?? '',
                          pickupContactPhone: prev[s.id!]?.pickupContactPhone ?? '',
                        },
                      }))
                    }
                  />
                  <Field
                    label={t('jobs.pickupContactEmailLabel', { defaultValue: 'Site contact email' })}
                    type="email"
                    value={stopPickups[s.id]?.pickupContactEmail ?? ''}
                    onChange={(e) =>
                      setStopPickups((prev) => ({
                        ...prev,
                        [s.id!]: {
                          pickupContactName: prev[s.id!]?.pickupContactName ?? '',
                          pickupContactEmail: e.target.value,
                          pickupContactPhone: prev[s.id!]?.pickupContactPhone ?? '',
                        },
                      }))
                    }
                  />
                  <Field
                    label={t('jobs.pickupContactPhoneLabel', { defaultValue: 'Site contact phone' })}
                    type="tel"
                    value={stopPickups[s.id]?.pickupContactPhone ?? ''}
                    onChange={(e) =>
                      setStopPickups((prev) => ({
                        ...prev,
                        [s.id!]: {
                          pickupContactName: prev[s.id!]?.pickupContactName ?? '',
                          pickupContactEmail: prev[s.id!]?.pickupContactEmail ?? '',
                          pickupContactPhone: e.target.value,
                        },
                      }))
                    }
                  />
                </div>
              </div>
            ) : null,
          )}
        </div>
      ) : null}
    </>
  );

  const dropoffFields = dropoffs.map((s) =>
    s.id ? (
      <div
        key={s.id}
        className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4"
      >
        <p className="mb-3 text-sm font-semibold text-clox-ink">
          {t('jobs.dropoffReceiver', {
            suburb: s.suburb ?? s.sequence,
          })}
        </p>
        <Field
          label={t('jobs.receiverName')}
          value={stopReceivers[s.id]?.receiverName ?? ''}
          onChange={(e) =>
            setStopReceivers((prev) => ({
              ...prev,
              [s.id!]: {
                receiverName: e.target.value,
                receiverEmail: prev[s.id!]?.receiverEmail ?? '',
              },
            }))
          }
        />
        <Field
          label={t('jobs.receiverEmail')}
          type="email"
          value={stopReceivers[s.id]?.receiverEmail ?? ''}
          onChange={(e) =>
            setStopReceivers((prev) => ({
              ...prev,
              [s.id!]: {
                receiverName: prev[s.id!]?.receiverName ?? '',
                receiverEmail: e.target.value,
              },
            }))
          }
        />
      </div>
    ) : null,
  );

  return (
    <div className="max-w-2xl">
      <Link to={`/jobs/${jobId}`} className="text-sm text-clox-orange hover:underline">
        ← {t('jobs.backToJob')}
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-clox-ink">
            {t('jobs.editReceiverTitle')}
          </h1>
          <p className="mt-1 text-sm text-clox-mute">{t('jobs.editReceiverHint')}</p>
        </div>
        <StatusPill tone={jobStatusTone(job.status)}>
          {t(`jobStatuses.${job.status}`, { defaultValue: job.status })}
        </StatusPill>
      </div>

      {hasMultiDropoffs ? (
        <StepChips
          className="mt-4"
          current={step}
          steps={[
            { id: 'primary', label: t('jobs.wizard.stepPrimary') },
            { id: 'dropoffs', label: t('jobs.wizard.stepDropoffs') },
          ]}
          onStepSelect={(id) => void selectReceiverStep(id as ReceiverWizardStep)}
          canSelectStep={() => true}
        />
      ) : null}

      <form
        className="mt-6"
        onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
        noValidate
      >
        {(!hasMultiDropoffs || step === 'primary') && primaryFields}
        {hasMultiDropoffs && step === 'dropoffs' ? (
          <div className="space-y-4">{dropoffFields}</div>
        ) : null}

        {mutation.isError ? (
          <Notice tone="error" className="mt-4">
            {getErrorDetail(mutation.error)}
          </Notice>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center gap-2">
          {hasMultiDropoffs && step === 'dropoffs' ? (
            <Button type="button" variant="secondary" onClick={() => setStep('primary')}>
              {t('jobs.wizard.back')}
            </Button>
          ) : null}
          <Link to={`/jobs/${jobId}`} className="clox-btn clox-btn-ghost">
            {t('jobs.wizard.cancel')}
          </Link>
          {hasMultiDropoffs && step === 'primary' ? (
            <Button type="button" variant="cta" onClick={() => void goNextFromPrimary()}>
              {t('jobs.wizard.next')}
            </Button>
          ) : (
            <Button type="submit" variant="cta" disabled={mutation.isPending}>
              {mutation.isPending ? t('submitting') : t('jobs.saveReceiver')}
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
