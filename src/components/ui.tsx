import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import * as RDialog from '@radix-ui/react-dialog';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { toAppError } from '@/lib/errors';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg' }>(
  function Button({ variant = 'primary', size = 'md', className, ...rest }, ref) {
    return (
      <button
        ref={ref}
        {...rest}
        className={clsx(
          'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--coral)] disabled:cursor-not-allowed disabled:opacity-50',
          size === 'sm' && 'px-3 py-1.5 text-sm',
          size === 'md' && 'px-4 py-2.5 text-sm',
          size === 'lg' && 'px-6 py-3.5 text-base',
          variant === 'primary' && 'bg-[var(--coral)] text-[#1a0d06] shadow-[0_8px_24px_-8px_var(--coral)] hover:brightness-110 active:translate-y-px',
          variant === 'secondary' && 'border border-white/15 bg-white/5 text-[var(--text)] hover:bg-white/10',
          variant === 'ghost' && 'text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)]',
          variant === 'danger' && 'bg-[var(--danger)] text-white hover:brightness-110',
          className,
        )}
      />
    );
  },
);

export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={clsx('rounded-2xl border border-white/10 bg-[var(--panel)] p-5 shadow-[0_20px_60px_-30px_rgba(0,0,0,0.8)] backdrop-blur', className)}>
      {children}
    </div>
  );
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'good' | 'bad' | 'warn' | 'accent'; className?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold',
        tone === 'neutral' && 'bg-white/10 text-[var(--text)]',
        tone === 'good' && 'bg-[var(--teal)]/20 text-[var(--teal)]',
        tone === 'bad' && 'bg-[var(--danger)]/20 text-[#ff8fa6]',
        tone === 'warn' && 'bg-[var(--gold)]/20 text-[var(--gold)]',
        tone === 'accent' && 'bg-[var(--coral)]/20 text-[var(--coral)]',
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
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="cz-fade fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
        <RDialog.Content
          data-testid={testId}
          className={clsx(
            'cz-pop cz-scroll fixed start-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100vw-1.5rem)] -translate-y-1/2 overflow-y-auto rounded-2xl border border-white/10 bg-[var(--panel-solid)] p-5 text-[var(--text)] shadow-2xl ltr:-translate-x-1/2 rtl:translate-x-1/2 sm:w-[92vw]',
            wide === 'xl' ? 'sm:max-w-3xl' : wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
          )}
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <RDialog.Title className="font-display text-xl font-bold">{title}</RDialog.Title>
            {!hideClose && (
              <RDialog.Close className="rounded-lg p-1 text-[var(--muted)] hover:bg-white/10 hover:text-white" aria-label={t('common.close')}>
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
