import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, Dialog } from '@/components/ui';
import { GoogleButton } from './AuthForm';

/** "Save your progress" reminder for guests. Shown only between games (see PlayGateProvider). */
export function SaveProgressDialog({ open, next, onLater, onClose }: { open: boolean; next: string; onLater: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={t('signinPrompt.title')} testId="signin-prompt">
      <p className="text-sm leading-relaxed text-[var(--muted)]">{t('signinPrompt.body')}</p>
      <div className="mt-5 space-y-2">
        <GoogleButton next={next} />
        <Link to={`/login?next=${encodeURIComponent(next)}`} className="block" onClick={onClose}>
          <Button className="w-full" data-testid="signin-prompt-signin">
            {t('signinPrompt.signIn')}
          </Button>
        </Link>
        <Button variant="ghost" className="w-full" onClick={onLater} data-testid="signin-prompt-later">
          {t('signinPrompt.later')}
        </Button>
      </div>
    </Dialog>
  );
}
