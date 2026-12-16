import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import { useAuth } from './AuthProvider';
import { GoogleButton } from './AuthForm';
import { track } from '@/lib/analytics';
import { isPortal } from '@/lib/portal';

type Trigger = 'win' | 'streak2' | 'streak7';
const key = (t: Trigger) => `cz.savePrompt.${t}`;
function seen(t: Trigger) {
  try {
    return localStorage.getItem(key(t)) === '1';
  } catch {
    return true; // no storage: never nag
  }
}
function markSeen(t: Trigger) {
  try {
    localStorage.setItem(key(t), '1');
  } catch {
    /* storage unavailable */
  }
}

/** Which soft sign-in ask fits this end screen, if any: the first win, then a 2-day and a 7-day streak. */
export function savePromptTrigger(won: boolean, streak: number, isSeen: (t: Trigger) => boolean = seen): Trigger | null {
  if (streak >= 7 && !isSeen('streak7')) return 'streak7';
  if (streak >= 2 && !isSeen('streak2')) return 'streak2';
  if (won && !isSeen('win')) return 'win';
  return null;
}

/**
 * Soft, dismissible sign-in ask for guests on the end screen (Ahmad 2026-12-16: never force a login).
 * "Save this win and start your streak" after the first win; "Your streak lives only in this browser" at 2 days
 * (again at 7). Each one shows once per browser.
 */
export function SavePrompt({ won, streak }: { won: boolean; streak: number }) {
  const { t } = useTranslation();
  const { isGuest } = useAuth();
  const loc = useLocation();
  const [trigger] = useState(() => (isGuest && !isPortal ? savePromptTrigger(won, streak) : null));
  // The streak arrives a moment after the screen opens; pick up a streak ask then, if there was none.
  const [late, setLate] = useState<Trigger | null>(null);
  const shown = trigger ?? late;
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!trigger && !late && isGuest && !isPortal && streak >= 2) setLate(savePromptTrigger(won, streak));
  }, [trigger, late, isGuest, streak, won]);
  useEffect(() => {
    if (!shown) return;
    markSeen(shown);
    track('signin_prompt_shown', { trigger: shown });
  }, [shown]);
  if (!shown || hidden) return null;
  const next = loc.pathname.replace(/^\/play\//, '/results/');
  return (
    <div className="relative mt-3 rounded-2xl bg-[var(--primary)]/10 px-3 py-3 text-start ring-1 ring-[var(--primary)]/30" data-testid="save-prompt" data-trigger={shown}>
      <p className="font-game font-extrabold">{t(shown === 'win' ? 'savePrompt.winTitle' : 'savePrompt.streakTitle', { count: streak })}</p>
      <p className="mt-0.5 text-sm text-[var(--muted)]">{t(shown === 'win' ? 'savePrompt.winBody' : 'savePrompt.streakBody')}</p>
      <GoogleButton next={next} className="mt-2" />
      <div className="mt-1.5 flex items-center justify-between gap-2 text-sm">
        <Link to={`/login?next=${encodeURIComponent(next)}`} className="font-semibold underline" data-testid="save-prompt-email">
          {t('savePrompt.email')}
        </Link>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setHidden(true);
            track('signin_prompt_later', { trigger: shown });
          }}
          data-testid="save-prompt-later"
        >
          {t('savePrompt.later')}
        </Button>
      </div>
    </div>
  );
}
