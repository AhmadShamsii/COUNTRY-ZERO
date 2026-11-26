import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { buttonClass } from '@/components/ui';

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto grid max-w-md place-items-center gap-4 py-24 text-center">
      <p className="font-display text-6xl text-[var(--primary)]">404</p>
      <p>{t('common.notFound')}</p>
      <Link to="/" className={buttonClass('primary', 'lg')}>{t('common.goHome')}</Link>
    </div>
  );
}
