import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Button, buttonClass, Card } from '@/components/ui';
import { rpc } from '@/services/api';

/**
 * Opt-out from the win-back email link (migration 097). Works without signing in: the link is signed. Opening the page
 * changes nothing (mail scanners open links); the player confirms with a button.
 */
export default function UnsubscribePage() {
  const { t } = useTranslation();
  const [q] = useSearchParams();
  const [state, setState] = useState<'ask' | 'busy' | 'done' | 'bad'>(q.get('u') && q.get('t') ? 'ask' : 'bad');
  const confirm = () => {
    setState('busy');
    rpc('winback_unsubscribe', { p_user: q.get('u'), p_token: q.get('t') }, z.boolean()).then(
      (ok) => setState(ok ? 'done' : 'bad'),
      () => setState('bad'),
    );
  };
  return (
    <div className="mx-auto max-w-md p-4">
      <Card data-testid="unsubscribe">
        <h1 className="mb-2 font-display text-2xl">{t('winback.unsubTitle')}</h1>
        {state === 'ask' || state === 'busy' ? (
          <>
            <p className="text-sm">{t('winback.unsubAsk')}</p>
            <Button className="mt-4" onClick={confirm} disabled={state === 'busy'} data-testid="unsubscribe-confirm">
              {t('winback.unsubButton')}
            </Button>
          </>
        ) : (
          <p className="text-sm">{state === 'done' ? t('winback.unsubDone') : t('winback.unsubBad')}</p>
        )}
        <br />
        <Link to="/" className={buttonClass('primary', 'md', 'mt-4')}>
          {t('winback.home')}
        </Link>
      </Card>
    </div>
  );
}
