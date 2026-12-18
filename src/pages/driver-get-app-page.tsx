import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router-dom';
import { LoadingBlock } from '@/components/status-blocks';
import { Notice } from '@/components/ui';
import { getDriverOnboarding } from '@/lib/api';
import {
  detectMobilePlatform,
  getDriverAppLinks,
  isDriverMobileAppOnly,
} from '@/lib/driver-mobile-handoff';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

export function DriverGetAppPage() {
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.role);
  const email = useAuthStore((s) => s.email);
  const mobileOnly = isDriverMobileAppOnly();

  const onboarding = useQuery({
    queryKey: ['driver', 'onboarding'],
    queryFn: () => getDriverOnboarding(),
    enabled: role === AppRole.DRIVER && mobileOnly,
    staleTime: 60_000,
  });

  if (role !== AppRole.DRIVER) {
    return <Navigate to="/" replace />;
  }

  if (!mobileOnly) {
    return <Navigate to="/trips" replace />;
  }

  if (onboarding.isLoading) {
    return <LoadingBlock label={t('driverOnboarding.loading')} />;
  }

  // Never show "Registration Complete" to a driver who has not finished onboarding.
  if (onboarding.isError || !onboarding.data || onboarding.data.step !== 'complete') {
    return <Navigate to="/driver/onboarding" replace />;
  }

  const isPendingReview = onboarding.data.driver.status === 'PENDING_REVIEW';
  const isSuspended = onboarding.data.driver.status === 'SUSPENDED';
  const { iosUrl, androidUrl, deepLink } = getDriverAppLinks();
  const platform = detectMobilePlatform();

  return (
    <div className="mx-auto max-w-xl space-y-5 py-4">
      <div className="rounded-2xl border border-clox-border bg-clox-surface p-6 shadow-sm">
        <span
          className={
            isSuspended
              ? 'inline-flex items-center rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800'
              : 'inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700'
          }
        >
          {isSuspended
            ? t('driverOnboarding.mobileHandoffBadgeSuspended', {
                defaultValue: 'Action Required — Driver Suspended',
              })
            : isPendingReview
              ? t('driverOnboarding.mobileHandoffBadgePending', {
                  defaultValue: 'Registration Submitted — Under Review',
                })
              : t('driverOnboarding.mobileHandoffBadge', {
                  defaultValue: 'Registration Complete',
                })}
        </span>

        <h1 className="mt-3 font-display text-2xl font-bold text-clox-ink">
          {t('driverOnboarding.mobileHandoffTitle', {
            defaultValue: 'Continue in the CLOX Driver App',
          })}
        </h1>
        <p className="mt-2 text-sm text-clox-mute">
          {isSuspended
            ? t('driverOnboarding.mobileHandoffBodySuspended', {
                defaultValue:
                  'Your driver profile is currently suspended (for example, due to an expired licence or carrier hold). Review your profile below or contact your transport company to reactivate before taking trips in the app.',
              })
            : isPendingReview
              ? t('driverOnboarding.mobileHandoffBodyPending', {
                  defaultValue:
                    'Your licence details have been submitted for Ops verification. You can install and sign in on the CLOX Driver app now — trips will appear as soon as your profile is approved.',
                })
              : t('driverOnboarding.mobileHandoffBody', {
                  defaultValue:
                    'Your driver account is registered on web. For live trips, GPS geofencing, Proof of Delivery (POD), and fatigue diary, please use the CLOX Driver mobile app.',
                })}
        </p>

        {email ? (
          <Notice
            tone="info"
            className="mt-4"
            title={t('driverOnboarding.mobileHandoffSignInTitle', {
              defaultValue: 'How to sign in on the app',
            })}
          >
            {t('driverOnboarding.mobileHandoffSignInBody', {
              email,
              defaultValue: `Open the CLOX Driver app and sign in using ${email} with a one-time code (OTP).`,
            })}
          </Notice>
        ) : null}

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          {deepLink ? (
            <a
              href={deepLink}
              className="clox-btn clox-btn-cta inline-flex items-center justify-center"
            >
              {t('driverOnboarding.openDriverApp', {
                defaultValue: 'Open CLOX Driver App',
              })}
            </a>
          ) : null}

          {iosUrl && (platform === 'ios' || platform === 'desktop') ? (
            <a
              href={iosUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="clox-btn clox-btn-secondary inline-flex items-center justify-center"
            >
              {t('driverOnboarding.downloadIos', {
                defaultValue: 'Download on App Store (iOS)',
              })}
            </a>
          ) : null}

          {androidUrl && (platform === 'android' || platform === 'desktop') ? (
            <a
              href={androidUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="clox-btn clox-btn-secondary inline-flex items-center justify-center"
            >
              {t('driverOnboarding.downloadAndroid', {
                defaultValue: 'Get it on Google Play (Android)',
              })}
            </a>
          ) : null}
        </div>

        {!iosUrl && !androidUrl ? (
          <p className="mt-3 text-xs text-clox-faint">
            {t('driverOnboarding.mobileHandoffStoreFallback', {
              defaultValue:
                'Search for "CLOX Driver" in the Apple App Store or Google Play Store if the app is not yet installed on your phone.',
            })}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-clox-border bg-clox-surface px-4 py-3 text-sm">
        <Link to="/driver/onboarding" className="font-medium text-clox-accent hover:underline">
          {t('driverOnboarding.reviewOnboardingLink', {
            defaultValue: 'Review profile / renew licence',
          })}
        </Link>
        <Link to="/account" className="text-clox-mute hover:text-clox-ink hover:underline">
          {t('nav.cabAccount', { defaultValue: 'Account & Sign out' })}
        </Link>
      </div>
    </div>
  );
}
