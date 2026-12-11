import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '@/components/ui';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const INSTALLED_STORAGE_KEY = 'clox_app_installed';

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  if (typeof document !== 'undefined' && document.referrer.startsWith('android-app://')) {
    return true;
  }
  if (
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches)
  ) {
    return true;
  }
  try {
    return window.localStorage.getItem(INSTALLED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Home-screen shortcut + app update banners.
 * The shortcut banner is suppressed once the app is already installed / running standalone.
 */
export function PwaPrompt() {
  const { t } = useTranslation('common');
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissedInstall, setDismissedInstall] = useState(false);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isRunningStandalone());

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(swUrl) {
      if (import.meta.env.DEV) {
        // eslint-disable-next-line no-console
        console.info('[CLOX] SW registered', swUrl);
      }
    },
  });

  useEffect(() => {
    if (isInstalled) return;
    const onBeforeInstall = (e: Event) => {
      if (isRunningStandalone()) {
        setIsInstalled(true);
        return;
      }
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setInstallEvent(null);
      try {
        window.localStorage.setItem(INSTALLED_STORAGE_KEY, '1');
      } catch {
        // ignore storage restrictions
      }
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [isInstalled]);

  async function install() {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === 'accepted') {
      setIsInstalled(true);
      try {
        window.localStorage.setItem(INSTALLED_STORAGE_KEY, '1');
      } catch {
        // ignore storage restrictions
      }
    }
    setInstallEvent(null);
  }

  if (needRefresh) {
    return (
      <div className="clox-pwa-banner fixed inset-x-0 bottom-0 z-[60] border-t border-clox-border bg-clox-surface p-4 shadow-clox-2">
        <div className="mx-auto flex max-w-lg flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-clox-text">{t('pwa.updateReady')}</p>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => setNeedRefresh(false)}>
              {t('pwa.later')}
            </Button>
            <Button variant="cta" size="sm" onClick={() => void updateServiceWorker(true)}>
              {t('pwa.update')}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (isInstalled || !installEvent || dismissedInstall) return null;

  return (
    <div className="clox-pwa-banner fixed inset-x-0 bottom-0 z-[60] border-t border-clox-border bg-clox-surface p-4 shadow-clox-2">
      <div className="mx-auto flex max-w-lg flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-clox-text">{t('pwa.installHint')}</p>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => setDismissedInstall(true)}>
            {t('pwa.notNow')}
          </Button>
          <Button variant="cta" size="sm" onClick={() => void install()}>
            {t('pwa.install')}
          </Button>
        </div>
      </div>
    </div>
  );
}
