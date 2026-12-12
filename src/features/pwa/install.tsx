import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import { isPortal } from '@/lib/portal';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    listeners.forEach((f) => f());
  });
}

const DAILY_KEY = 'cz.dailyFinished';
const DISMISS_KEY = 'cz.installDismissed';
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* storage unavailable */
  }
};

/** Counts finished daily games on this device (once per attempt). */
export function noteDailyFinished(attemptId: string) {
  const seen = new Set((read(DAILY_KEY) ?? '').split(',').filter(Boolean));
  if (seen.has(attemptId)) return;
  seen.add(attemptId);
  write(DAILY_KEY, [...seen].slice(-20).join(','));
}

function standalone(): boolean {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

/** "Add Kliminate to your home screen", offered from the 2nd finished daily on, until installed or dismissed. */
function InstallPromptImpl() {
  const { t } = useTranslation();
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    listeners.add(f);
    return () => void listeners.delete(f);
  }, []);
  const [hidden, setHidden] = useState(() => !!read(DISMISS_KEY));
  const dailies = (read(DAILY_KEY) ?? '').split(',').filter(Boolean).length;
  if (hidden || dailies < 2 || standalone() || (!deferred && !isIos())) return null;
  const dismiss = () => {
    write(DISMISS_KEY, '1');
    setHidden(true);
  };
  return (
    <div className="flex items-center gap-2 rounded-2xl bg-[var(--chip)] px-3 py-2 text-start text-sm" data-testid="install-prompt">
      <span aria-hidden className="text-xl">
        📲
      </span>
      <span className="min-w-0 flex-1">{deferred ? t('pwa.title') : t('pwa.iosHint')}</span>
      {deferred && (
        <Button
          size="sm"
          onClick={async () => {
            const e = deferred;
            deferred = null;
            await e?.prompt();
            await e?.userChoice;
            dismiss();
          }}
        >
          {t('pwa.add')}
        </Button>
      )}
      <button type="button" onClick={dismiss} aria-label={t('pwa.dismiss')} className="px-1 text-[var(--muted)]">
        ✕
      </button>
    </div>
  );
}

/** Hidden in portal builds: portals forbid links to the game elsewhere. */
export const InstallPrompt = (isPortal ? () => null : InstallPromptImpl) as typeof InstallPromptImpl;
