import { useTranslation } from 'react-i18next';
import { Dialog } from '@/components/ui';
import { COUNTRIES, countryName, type Country } from '@/features/countries/registry';

/** Explains why a visible entity is not playable (territory, contested state, disputed area…). */
export function DisabledDialog({ country, onClose }: { country: Country | null; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  if (!country) return null;
  const name = countryName(country.id, lang);
  const code = country.exclusion?.code ?? country.entityType;
  const sovEn = country.exclusion?.sovereign;
  const sov = sovEn ? (COUNTRIES.find((c) => c.playable && c.name === sovEn) ? countryName(COUNTRIES.find((c) => c.playable && c.name === sovEn)!.id, lang) : sovEn) : '';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`${name} · ${t('map.disabledTitle')}`} testId="disabled-dialog">
      <p className="text-sm leading-relaxed">{t(`map.reason.${code}`, { name, sovereign: sov, defaultValue: t('map.reason.special_area', { name }) })}</p>
      {country.exclusion?.note && <p className="mt-3 text-xs text-[var(--muted)]">{t('map.note', { note: country.exclusion.note })}</p>}
    </Dialog>
  );
}
