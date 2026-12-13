import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '@/components/brand-logo';
import { LanguageSwitcher } from '@/components/language-switcher';
import { Notice } from '@/components/ui';
import { GUEST_CLAIM_QUERY } from '@/lib/guest-job-draft';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';
import { GuestPostJobWizard } from '@/pages/jobs/guest-post-job-wizard';

/**
 * Public "post a job" entry for brand-new senders: compose the load, route,
 * and truck guidance first — registration & OTP happen at Publish.
 */
export function GuestJobPage() {
  const { t } = useTranslation('common');
  const [searchParams] = useSearchParams();
  const role = useAuthStore((s) => s.role);
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);

  const inviteToken = searchParams.get('invite')?.trim() || null;

  // Signed-in senders use the normal create page.
  if (hasHydrated && accessToken && role === AppRole.SENDER) {
    return <Navigate to="/jobs/new" replace />;
  }

  const signInHref = `/login?${new URLSearchParams({
    next: `/jobs/new?${GUEST_CLAIM_QUERY}=1`,
    ...(inviteToken ? { invite: inviteToken } : {}),
  }).toString()}`;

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
              <span className="sm:hidden">{t('signIn', { defaultValue: 'Sign in' })}</span>
              <span className="hidden sm:inline">
                {t('jobs.guestSignIn', { defaultValue: 'Already have an account? Sign in' })}
              </span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        {inviteToken ? (
          <Notice tone="info" className="mb-4 text-xs">
            {t('jobs.guestInviteNote', {
              defaultValue: 'Your CLOX invite will be applied when you register.',
            })}
          </Notice>
        ) : null}
        <GuestPostJobWizard />
      </main>
    </div>
  );
}
