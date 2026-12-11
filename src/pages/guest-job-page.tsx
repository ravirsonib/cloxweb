import { useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '@/components/brand-logo';
import { LanguageSwitcher } from '@/components/language-switcher';
import { Button, Field } from '@/components/ui';
import { GUEST_CLAIM_QUERY, loadGuestJobDraft, saveGuestJobDraft } from '@/lib/guest-job-draft';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';
import { JobDraftForm } from '@/pages/jobs-pages';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Public "post a job" entry for brand-new senders: type an email, compose the job.
 * No OTP / registration here — those happen at Publish (register → OTP → CLOX approval).
 */
export function GuestJobPage() {
  const { t } = useTranslation('common');
  const [searchParams] = useSearchParams();
  const role = useAuthStore((s) => s.role);
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);

  const inviteToken = searchParams.get('invite')?.trim() || null;
  const [email, setEmail] = useState(() => loadGuestJobDraft()?.email ?? '');
  const [started, setStarted] = useState(() => Boolean(loadGuestJobDraft()?.email));
  const [error, setError] = useState<string | null>(null);

  // Signed-in senders use the normal create page.
  if (hasHydrated && accessToken && role === AppRole.SENDER) {
    return <Navigate to="/jobs/new" replace />;
  }

  const onStart = (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(value)) {
      setError(t('login.emailInvalid'));
      return;
    }
    saveGuestJobDraft({ email: value });
    setError(null);
    setStarted(true);
  };

  const signInHref = `/login?${new URLSearchParams({
    next: `/jobs/new?${GUEST_CLAIM_QUERY}=1`,
    ...(inviteToken ? { invite: inviteToken } : {}),
  }).toString()}`;

  if (!started) {
    return (
      <main
        className="auth-shell flex min-h-[100dvh] items-center justify-center px-4 py-8 sm:px-6 sm:py-12"
        data-role="sender"
      >
        <form
          onSubmit={onStart}
          className="clox-card w-full max-w-md p-6 shadow-clox-2 sm:p-8"
          noValidate
        >
          <div className="flex items-center justify-between gap-3">
            <BrandLogo variant="default" className="h-9 w-auto object-contain object-left" />
            <LanguageSwitcher />
          </div>
          <h1 className="mt-5 font-display text-3xl font-bold tracking-tight text-clox-ink">
            {t('jobs.guestStartTitle', { defaultValue: 'Post a freight job' })}
          </h1>
          <p className="mt-2 mb-6 text-sm leading-relaxed text-clox-mute">
            {t('jobs.guestStartHint', {
              defaultValue:
                'Enter your email and describe your load. No sign-up or code needed until you publish.',
            })}
          </p>
          <Field
            type="email"
            label={t('login.emailLabel', { defaultValue: 'Email' })}
            placeholder="you@company.com.au"
            autoComplete="email"
            required
            value={email}
            error={error ?? undefined}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" variant="cta" size="block" className="mt-2">
            {t('jobs.guestStartCta', { defaultValue: 'Start job' })}
          </Button>
          {inviteToken ? (
            <p className="mt-3 text-center text-xs text-clox-mute">
              {t('jobs.guestInviteNote', {
                defaultValue: 'Your CLOX invite will be applied when you register.',
              })}
            </p>
          ) : null}
          <p className="mt-5 text-center text-sm text-clox-mute">
            <Link to={signInHref} className="font-semibold text-clox-orange hover:underline">
              {t('jobs.guestSignIn', { defaultValue: 'Already have an account? Sign in' })}
            </Link>
          </p>
        </form>
      </main>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-clox-bg text-clox-text" data-role="sender">
      <header className="sticky top-0 z-40 border-b border-clox-border bg-clox-surface/95 backdrop-blur-[8px] shadow-sm">
        <div className="mx-auto flex h-[58px] max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <BrandLogo variant="default" className="h-8 w-auto object-contain object-left" />
          <div className="flex items-center gap-3">
            <LanguageSwitcher className="shrink-0" />
            <Link
              to={signInHref}
              className="whitespace-nowrap text-sm font-semibold text-clox-orange hover:underline"
            >
              {t('signIn', { defaultValue: 'Sign in' })}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        <JobDraftForm mode="create" guest />
      </main>
    </div>
  );
}
