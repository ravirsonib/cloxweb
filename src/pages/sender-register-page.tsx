import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { getErrorDetail, isAxiosError, peekCompanyInvite, registerSender } from '@/lib/api';
import { clearBrowserSession } from '@/lib/auth-session';
import { BrandLogo } from '@/components/brand-logo';
import { Button, Field, Notice } from '@/components/ui';
import { optionalPhoneSchema, requiredPhoneSchema } from '@/lib/validation';

type Form = {
  name: string;
  email: string;
  phone: string;
  alternateEmail?: string;
  alternatePhone?: string;
  acceptedTerms: boolean;
};

export function SenderRegisterPage() {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite')?.trim() || undefined;
  const emailPrefill = searchParams.get('email')?.trim().toLowerCase() || '';
  const nextPath = searchParams.get('next')?.trim() || undefined;
  const [showAltContact, setShowAltContact] = useState(false);

  const invitePeek = useQuery({
    queryKey: ['public', 'company-invite', inviteToken],
    queryFn: () => peekCompanyInvite(inviteToken!),
    enabled: Boolean(inviteToken),
    retry: false,
  });

  const schema = z.object({
    name: z.string().trim().min(2, t('validation.nameRequired')).max(120),
    email: z
      .string()
      .trim()
      .min(1, t('validation.emailRequired'))
      .email(t('validation.emailInvalid')),
    phone: requiredPhoneSchema(t('validation.phoneRequired'), t('validation.phoneInvalid')),
    alternateEmail: z
      .string()
      .trim()
      .email(t('validation.emailInvalid'))
      .or(z.literal(''))
      .optional(),
    alternatePhone: optionalPhoneSchema(t('validation.phoneInvalid')),
    acceptedTerms: z.boolean().refine((value) => value === true, {
      message: t('validation.termsRequired'),
    }),
  });

  const form = useForm<Form>({
    resolver: zodResolver(schema) as any,
    defaultValues: {
      name: '',
      email: emailPrefill,
      phone: '',
      alternateEmail: '',
      alternatePhone: '',
      acceptedTerms: false,
    },
  });

  useEffect(() => {
    void clearBrowserSession();
  }, []);

  useEffect(() => {
    if (!invitePeek.data) return;
    form.setValue('email', invitePeek.data.email);
    if (invitePeek.data.legalNameHint) {
      form.setValue('name', invitePeek.data.legalNameHint);
    }
  }, [invitePeek.data, form]);

  const mutation = useMutation({
    mutationFn: async (values: Form) => {
      await clearBrowserSession();
      return registerSender({
        name: values.name.trim(),
        email: values.email.trim(),
        phone: values.phone.trim(),
        alternateEmail: values.alternateEmail?.trim() || undefined,
        alternatePhone: values.alternatePhone?.trim() || undefined,
        acceptedTerms: values.acceptedTerms,
        inviteToken,
      });
    },
    onSuccess: (_data, values) => {
      const targetEmail = values.email.trim().toLowerCase();
      const qs = new URLSearchParams({
        switch: '1',
        autoSend: '1',
        email: targetEmail,
      });
      if (nextPath?.startsWith('/') && !nextPath.startsWith('//')) {
        qs.set('next', nextPath);
      } else if (!inviteToken) {
        // Organic draft-first: after OTP, open job compose.
        qs.set('next', '/jobs/new');
      } else {
        // Invite register-first without next → verification wizard.
        qs.set('next', '/sender/onboarding');
      }
      navigate(`/login?${qs.toString()}`, {
        replace: true,
        state: { email: targetEmail },
      });
    },
  });

  return (
    <main
      className="auth-shell flex min-h-[100dvh] items-center justify-center px-4 py-8 sm:px-6 sm:py-12"
      data-role="sender"
    >
      <div className="clox-card w-full max-w-lg p-6 shadow-clox-2 sm:p-8">
        <BrandLogo variant="default" className="h-9 w-auto object-contain object-left" />
        <h1 className="mt-4 font-display text-3xl font-bold text-clox-ink">
          {t('senderRegister.title')}
        </h1>
        <p className="mt-2 text-sm text-clox-mute">{t('senderRegister.subtitle')}</p>
        <Notice tone="info" className="mt-3 text-xs">
          {t('senderRegister.docsPrepHint', {
            defaultValue:
              'Have handy for verification (PDF or clear photo): ABN & business/ID verification document (or Photo ID for personal accounts).',
          })}
        </Notice>
        {inviteToken && invitePeek.isSuccess ? (
          <Notice tone="info" className="mt-3">
            {t('growth.inviteSubtitle')}
            {invitePeek.data.inviterName
              ? ` (${invitePeek.data.inviterName})`
              : ''}
          </Notice>
        ) : null}
        {inviteToken && invitePeek.isError ? (
          <Notice tone="warn" className="mt-3">
            {t('growth.expired')} — {t('growth.hqOwner')}
          </Notice>
        ) : null}

        <form
          className="mt-6"
          onSubmit={form.handleSubmit((v) => mutation.mutate(v as unknown as Form))}
          noValidate
        >
          <Field
            label={t('senderRegister.nameLabel', { defaultValue: 'Your full name' })}
            placeholder={t('senderRegister.namePlaceholder', { defaultValue: 'e.g. Alex Smith' })}
            required
            error={form.formState.errors.name?.message}
            {...form.register('name')}
          />
          <Field
            type="email"
            label={t('email')}
            placeholder="name@company.com.au"
            required
            error={form.formState.errors.email?.message}
            {...form.register('email')}
          />
          <Field
            label={t('phone')}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="0412 345 678"
            required
            error={form.formState.errors.phone?.message}
            {...form.register('phone')}
          />
          {showAltContact ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field
                label={t('alternateEmailOptional', { defaultValue: 'Alternate email (optional)' })}
                type="email"
                error={form.formState.errors.alternateEmail?.message}
                {...form.register('alternateEmail')}
              />
              <Field
                label={t('alternatePhoneOptional', { defaultValue: 'Alternate phone (optional)' })}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                error={form.formState.errors.alternatePhone?.message}
                {...form.register('alternatePhone')}
              />
            </div>
          ) : (
            <div className="mb-4">
              <button
                type="button"
                onClick={() => setShowAltContact(true)}
                className="text-xs font-medium text-clox-mute hover:text-clox-orange hover:underline"
              >
                + {t('senderRegister.addAltContact', { defaultValue: 'Add alternate email or phone (optional)' })}
              </button>
            </div>
          )}
          <label className="mb-4 flex items-start gap-2 text-sm text-clox-mute">
            <input type="checkbox" className="mt-1 accent-clox-accent" {...form.register('acceptedTerms')} />
            <span>
              {t('acceptTerms')}
              {form.formState.errors.acceptedTerms?.message ? (
                <span className="mt-1 block text-[12px] font-medium text-[var(--status-danger)]" role="alert">
                  {form.formState.errors.acceptedTerms.message}
                </span>
              ) : null}
            </span>
          </label>

          {mutation.isError ? (
            <Notice tone="error" className="mb-4">
              <p>{getErrorDetail(mutation.error)}</p>
              {(() => {
                const status = isAxiosError(mutation.error) ? mutation.error.response?.status : undefined;
                const detail = getErrorDetail(mutation.error);
                const isConflict =
                  status === 409 || /already\s+(registered|exists|in use)/i.test(detail);
                const typedEmail = form.getValues('email')?.trim().toLowerCase();
                if (!isConflict || !typedEmail) return null;
                const loginQs = new URLSearchParams({
                  switch: '1',
                  autoSend: '1',
                  email: typedEmail,
                });
                if (nextPath?.startsWith('/') && !nextPath.startsWith('//')) {
                  loginQs.set('next', nextPath);
                }
                return (
                  <p className="mt-2">
                    <Link
                      to={`/login?${loginQs.toString()}`}
                      className="font-semibold text-clox-orange hover:underline"
                    >
                      {t('senderRegister.signInExisting', {
                        defaultValue: 'Sign in with this email instead →',
                      })}
                    </Link>
                  </p>
                );
              })()}
            </Notice>
          ) : null}

          <Button type="submit" variant="cta" size="block" disabled={mutation.isPending}>
            {mutation.isPending ? t('creating') : t('senderRegister.createAccount')}
          </Button>
        </form>

        <p className="mt-4 text-center text-sm text-clox-mute">
          {t('alreadyRegistered')}{' '}
          <Link
            to={
              nextPath?.startsWith('/') && !nextPath.startsWith('//')
                ? `/login?switch=1&next=${encodeURIComponent(nextPath)}`
                : '/login?switch=1'
            }
            className="font-semibold text-clox-orange hover:underline"
          >
            {t('signIn')}
          </Link>
        </p>
      </div>
    </main>
  );
}
