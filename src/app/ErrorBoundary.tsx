import { Component, type ReactNode } from 'react';
import i18n from '@/i18n';
import { isPortal } from '@/lib/portal';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error('[cz] render error', error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid min-h-[50vh] place-items-center p-6 text-center" role="alert">
        <div>
          <p className="mb-4 text-lg">{i18n.t('common.somethingWrong')}</p>
          <button type="button" className="rounded-xl bg-[var(--primary)] px-4 py-2 font-semibold text-[var(--primary-ink)]" onClick={() => window.location.assign(isPortal ? './' : '/')}>
            {i18n.t('common.goHome')}
          </button>
        </div>
      </div>
    );
  }
}
