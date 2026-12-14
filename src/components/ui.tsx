import { forwardRef, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { sfx } from '@/lib/audio';
import * as RDialog from '@radix-ui/react-dialog';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { Navigate } from 'react-router-dom';
import { toAppError } from '@/lib/errors';

/** Where old links to a retired (pre-rework) puzzle land: Home with "This link has expired. Play today's puzzle!". */
export const RETIRED_URL = '/?retired=1';

export type ButtonVariant = 'primary' | 'gold' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl';

/**
 * The one button style of the app (also used for links via buttonClass). Primary and gold buttons have
 * a solid "ledge" underneath that presses down on click, which gives the game its arcade feel.
 */
export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className?: string) {
  return clsx(
    'inline-flex select-none items-center justify-center gap-2 rounded-2xl font-game font-extrabold tracking-tight transition-[transform,box-shadow,background-color,filter] duration-100 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none',
    size === 'sm' && 'min-h-9 px-3.5 py-1.5 text-sm',
    size === 'md' && 'min-h-11 px-5 py-2.5 text-[15px]',
    size === 'lg' && 'min-h-13 px-7 py-3 text-lg',
    size === 'xl' && 'min-h-16 px-8 py-4 text-xl sm:text-2xl',
    variant === 'primary' &&
      'bg-[var(--primary)] text-[var(--primary-ink)] shadow-[0_5px_0_0_color-mix(in_oklab,var(--primary)_60%,black)] hover:brightness-110 active:translate-y-[3px] active:shadow-[0_2px_0_0_color-mix(in_oklab,var(--primary)_60%,black)]',
    variant === 'gold' &&
      'bg-[var(--gold)] text-[var(--gold-ink)] shadow-[0_5px_0_0_color-mix(in_oklab,var(--gold)_55%,black)] hover:brightness-105 active:translate-y-[3px] active:shadow-[0_2px_0_0_color-mix(in_oklab,var(--gold)_55%,black)]',
    variant === 'secondary' &&
      'border-2 border-fg/15 bg-[var(--panel-solid)] text-[var(--text)] shadow-[0_4px_0_0_var(--line)] hover:border-fg/30 active:translate-y-[2px] active:shadow-[0_2px_0_0_var(--line)]',
    variant === 'outline' &&
      'border-2 border-[var(--primary)]/60 bg-[var(--primary)]/10 text-[var(--primary)] shadow-[0_4px_0_0_color-mix(in_oklab,var(--primary)_35%,transparent)] hover:bg-[var(--primary)]/15 hover:border-[var(--primary)] active:translate-y-[2px] active:shadow-[0_2px_0_0_color-mix(in_oklab,var(--primary)_35%,transparent)]',
    variant === 'ghost' &&
      'border-2 border-fg/10 bg-fg/[0.04] text-[var(--muted)] hover:border-fg/25 hover:bg-fg/[0.08] hover:text-[var(--text)] active:translate-y-[1px]',
    variant === 'danger' && 'bg-[var(--danger)] text-white shadow-[0_5px_0_0_color-mix(in_oklab,var(--danger)_60%,black)] hover:brightness-110 active:translate-y-[3px]',
    className,
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }>(
  function Button({ variant = 'primary', size = 'md', className, ...rest }, ref) {
    return <button ref={ref} {...rest} className={buttonClass(variant, size, className)} />;
  },
);

export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={clsx('rounded-3xl bg-[var(--panel)] p-5 shadow-[0_18px_50px_-28px_rgba(10,25,40,0.45)] ring-1 ring-fg/10 backdrop-blur', className)}>
      {children}
    </div>
  );
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'good' | 'bad' | 'warn' | 'accent'; className?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold',
        tone === 'neutral' && 'bg-fg/10 text-[var(--text)]',
        tone === 'good' && 'bg-[var(--teal)]/20 text-[var(--teal)]',
        tone === 'bad' && 'bg-[var(--danger)]/20 text-[var(--danger)]',
        tone === 'warn' && 'bg-[var(--gold)]/20 text-[var(--gold)]',
        tone === 'accent' && 'bg-[var(--primary)]/20 text-[var(--primary)]',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function PageSpinner({ label }: { label?: string }) {
  const { t } = useTranslation();
  return (
    <div className="grid min-h-[40vh] place-items-center" role="status" aria-live="polite">
      <div className="flex items-center gap-3 text-[var(--muted)]">
        <span className="cz-spinner" aria-hidden />
        {label ?? t('common.loading')}
      </div>
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  const code = toAppError(error).code;
  if (code === 'puzzle_retired') return <Navigate to={RETIRED_URL} replace />;
  return (
    <div role="alert" className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 p-4 text-sm text-[var(--text)]">
      <p>{t(`errors.${code}`, { defaultValue: t('errors.unknown') })}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}

export function Dialog({ open, onOpenChange, title, children, wide, testId, hideClose }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; children: ReactNode; wide?: boolean | 'xl'; testId?: string; hideClose?: boolean }) {
  const { t } = useTranslation();
  // Soft transition sounds when a dialog opens or closes (not on first render).
  const was = useRef(open);
  useEffect(() => {
    if (was.current !== open) sfx(open ? 'modalOpen' : 'modalClose');
    was.current = open;
  }, [open]);
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="cz-fade fixed inset-0 z-50 bg-[var(--overlay)] backdrop-blur-sm" />
        <RDialog.Content
          data-testid={testId}
          className={clsx(
            'cz-pop cz-scroll fixed start-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100vw-1.5rem)] -translate-y-1/2 overflow-y-auto rounded-3xl bg-[var(--panel-solid)] p-5 text-[var(--text)] shadow-[0_30px_80px_-20px_rgba(5,15,25,0.55)] ring-1 ring-fg/10 sm:p-6 ltr:-translate-x-1/2 rtl:translate-x-1/2 sm:w-[92vw]',
            wide === 'xl' ? 'sm:max-w-3xl' : wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
          )}
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <RDialog.Title className="font-display text-xl sm:text-2xl">{title}</RDialog.Title>
            {!hideClose && (
              <RDialog.Close className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[var(--muted)] hover:bg-fg/10 hover:text-[var(--text)]" aria-label={t('common.close')}>
                ✕
              </RDialog.Close>
            )}
          </div>
          <RDialog.Description className="sr-only">{title}</RDialog.Description>
          {children}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
