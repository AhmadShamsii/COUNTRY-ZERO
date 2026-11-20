/**
 * Library expansion (third batch). Every question here is generated from a template over
 * data/generated/facts.json, so every answer set comes mechanically from a cited dataset:
 *   neighbours (mledoze, one-sided borders dropped), UN M49 regions, lines of latitude and
 *   longitude (Natural Earth 1:50m, borderline countries left unknown), languages and currencies
 *   (mledoze), calling codes (mledoze), area, population and GDP (World Bank), energy and CO₂ (OWID).
 * Templates only choose WHICH questions to ask (thresholds, which country or region); they never
 * type in an answer. All of them start as "pending_review": an administrator approves them
 * (one by one or in a confirmed bulk action) before they can appear in a game.
 *
 * Questions whose statement names a data year newer than an older seed question record that older
 * question in `supersedes`, so the freshness audit can retire the older one once this one is live.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AttributeRule, LeakageRisk } from '../../src/lib/engine/types';
import type { I18n, SeedQuestion } from './seed-questions';

export interface LibraryQuestion extends SeedQuestion {
  supersedes?: string[];
  freshness: 'static' | 'stable' | 'periodic';
  minMatches?: number;
}

const ROOT = resolve(import.meta.dirname, '../..');
const FACTS = JSON.parse(readFileSync(resolve(ROOT, 'data/generated/facts.json'), 'utf8')) as {
  attributes: { id: string; referencePeriod: string }[];
  facts: Record<string, Record<string, { v: unknown }>>;
};
const REGISTRY = JSON.parse(readFileSync(resolve(ROOT, 'src/data/countries.json'), 'utf8')) as { id: string; playable: boolean; names: Record<string, string> }[];
const PLAYABLE = REGISTRY.filter((c) => c.playable);
const t = (en: string, es: string, fr: string, de: string, pt: string, ar: string): I18n => ({ en, es, fr, de, pt, ar });
const attrWithPrefix = (prefix: string) => {
  const ids = FACTS.attributes.map((a) => a.id).filter((id) => new RegExp(`^${prefix}_(\\d{4})$`).test(id));
  if (ids.length !== 1) throw new Error(`expected one ${prefix}_<year> attribute, found ${ids.join(',')}`);
  return { id: ids[0], year: Number(ids[0].slice(-4)) };
};

const PENDING = 'pending_review' as const;
const note = (extra: string) => `Answer set computed mechanically from the cited dataset (scripts/build-data.ts). Not hand-entered. ${extra}`.trim();
const rule = (attribute: string, operator: AttributeRule['operator'], value?: number | string): AttributeRule => (value === undefined ? { attribute, operator } : { attribute, operator, value });

// Number formatting per language (statement text only).
const fmt = (n: number, lang: keyof I18n) => {
  const s = Math.trunc(n).toString();
  if (n < 10_000) return s;
  const sep = { en: ',', es: ' ', fr: ' ', de: '.', pt: '.', ar: ',' }[lang];
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
};

const out: LibraryQuestion[] = [];
const q = (x: Omit<LibraryQuestion, 'status' | 'verificationNotes'> & { verificationNotes?: string }) =>
  out.push({ status: PENDING, verificationNotes: note(x.verificationNotes ?? ''), ...x });

// ---------------------------------------------------------------- land neighbours
const THE = new Set(['USA', 'GBR', 'NLD', 'CAF', 'COD', 'COG', 'PHL', 'GMB', 'BHS', 'ARE', 'DOM', 'CZE']);
const AR_NAME: Record<string, string> = { COD: 'جمهورية الكونغو الديمقراطية' };
const neighboursOf = (id: string) => ((FACTS.facts[id]?.neighbours?.v as string[]) ?? []).filter((n) => PLAYABLE.some((p) => p.id === n));
for (const c of PLAYABLE) {
  const n = neighboursOf(c.id).length;
  if (n < 4) continue;
  const N = c.names;
  const en = `${THE.has(c.id) ? 'the ' : ''}${N.en}`;
  q({
    key: `borders_${c.id.toLowerCase()}`, family: 'borders_with', category: 'geography', difficulty: n >= 9 ? 2 : n >= 6 ? 3 : 4, leakage: 'medium', freshness: 'stable',
    rule: rule('neighbours', 'contains', c.id), sourceId: 'mledoze', referencePeriod: 'current', minMatches: 4,
    verificationNotes: `${c.id} has ${n} playable land neighbours. Borders listed by only one side are dropped. The country itself is never eliminated by this question.`,
    statement: t(
      `Eliminate countries that share a land border with ${en}.`,
      `Elimina los países que comparten frontera terrestre con este país: ${N.es}.`,
      `Éliminez les pays qui partagent une frontière terrestre avec ce pays : ${N.fr}.`,
      `Eliminiere Länder, die eine Landgrenze mit diesem Land teilen: ${N.de}.`,
      `Elimine os países que fazem fronteira terrestre com este país: ${N.pt}.`,
      `استبعد الدول التي تشترك في حدود برية مع هذه الدولة: ${AR_NAME[c.id] ?? N.ar}.`,
    ),
  });
}

// ---------------------------------------------------------------- UN M49 regions
const REGIONS: Record<string, [string, string, string, string, string, number]> = {
  'Western Asia': ['Asia Occidental', 'Asie occidentale', 'Westasien', 'Ásia Ocidental', 'غرب آسيا', 2],
  'Eastern Africa': ['África Oriental', 'Afrique orientale', 'Ostafrika', 'África Oriental', 'شرق أفريقيا', 3],
  'Western Africa': ['África Occidental', 'Afrique de l’Ouest', 'Westafrika', 'África Ocidental', 'غرب أفريقيا', 3],
  'Southern Europe': ['Europa Meridional', 'Europe méridionale', 'Südeuropa', 'Europa Meridional', 'جنوب أوروبا', 2],
  Caribbean: ['Caribe', 'Caraïbes', 'Karibik', 'Caribe', 'منطقة البحر الكاريبي', 2],
  'South America': ['América del Sur', 'Amérique du Sud', 'Südamerika', 'América do Sul', 'أمريكا الجنوبية', 1],
  'South-eastern Asia': ['Asia Sudoriental', 'Asie du Sud-Est', 'Südostasien', 'Sudeste Asiático', 'جنوب شرق آسيا', 2],
  'Eastern Europe': ['Europa Oriental', 'Europe orientale', 'Osteuropa', 'Europa Oriental', 'شرق أوروبا', 2],
  'Northern Europe': ['Europa Septentrional', 'Europe septentrionale', 'Nordeuropa', 'Europa Setentrional', 'شمال أوروبا', 2],
  'Southern Asia': ['Asia Meridional', 'Asie du Sud', 'Südasien', 'Ásia Meridional', 'جنوب آسيا', 2],
  'Middle Africa': ['África Central', 'Afrique centrale', 'Zentralafrika', 'África Central', 'وسط أفريقيا', 3],
  'Western Europe': ['Europa Occidental', 'Europe occidentale', 'Westeuropa', 'Europa Ocidental', 'غرب أوروبا', 2],
  'Central America': ['América Central', 'Amérique centrale', 'Mittelamerika', 'América Central', 'أمريكا الوسطى', 2],
  'Northern Africa': ['África Septentrional', 'Afrique du Nord', 'Nordafrika', 'África Setentrional', 'شمال أفريقيا', 2],
  'Southern Africa': ['África Austral', 'Afrique australe', 'Südliches Afrika', 'África Austral', 'الجنوب الأفريقي', 3],
  'Eastern Asia': ['Asia Oriental', 'Asie de l’Est', 'Ostasien', 'Ásia Oriental', 'شرق آسيا', 1],
  Micronesia: ['Micronesia', 'Micronésie', 'Mikronesien', 'Micronésia', 'ميكرونيزيا', 4],
  'Central Asia': ['Asia Central', 'Asie centrale', 'Zentralasien', 'Ásia Central', 'آسيا الوسطى', 2],
  Melanesia: ['Melanesia', 'Mélanésie', 'Melanesien', 'Melanésia', 'ميلانيزيا', 4],
  Polynesia: ['Polinesia', 'Polynésie', 'Polynesien', 'Polinésia', 'بولينيزيا', 4],
};
for (const [en, [es, fr, de, pt, ar, difficulty]] of Object.entries(REGIONS)) {
  q({
    key: `region_${en.toLowerCase().replace(/[^a-z]+/g, '_')}`, family: 'un_region', category: 'geography', difficulty, leakage: 'medium', freshness: 'stable',
    rule: rule('un_m49_region', 'contains', en), sourceId: 'un_m49', referencePeriod: 'UN M49', minMatches: 3,
    statement: t(
      `Eliminate countries in ${en} (UN geographic region).`,
      `Elimina los países de esta región geográfica de la ONU: ${es}.`,
      `Éliminez les pays de cette région géographique de l’ONU : ${fr}.`,
      `Eliminiere Länder in dieser geografischen UN-Region: ${de}.`,
      `Elimine os países desta região geográfica da ONU: ${pt}.`,
      `استبعد دول هذه المنطقة الجغرافية حسب تصنيف الأمم المتحدة: ${ar}.`,
    ),
  });
}

// ---------------------------------------------------------------- lines of latitude / longitude
const MAP_NOTE = 'Uses each country’s own land as drawn on the game map (Natural Earth 1:50m), so separately drawn territories such as Greenland do not count for Denmark. Countries where the line only grazes the edge or runs between islands are left unknown.';
const LINES: [string, number, I18n][] = [
  ['crosses_equator', 2, t('Eliminate countries that the Equator passes through.', 'Elimina los países por los que pasa el ecuador.', 'Éliminez les pays traversés par l’équateur.', 'Eliminiere Länder, durch die der Äquator verläuft.', 'Elimine os países atravessados pela linha do Equador.', 'استبعد الدول التي يمر بها خط الاستواء.')],
  ['crosses_tropic_cancer', 3, t('Eliminate countries that the Tropic of Cancer passes through.', 'Elimina los países por los que pasa el trópico de Cáncer.', 'Éliminez les pays traversés par le tropique du Cancer.', 'Eliminiere Länder, durch die der nördliche Wendekreis verläuft.', 'Elimine os países atravessados pelo Trópico de Câncer.', 'استبعد الدول التي يمر بها مدار السرطان.')],
  ['crosses_tropic_capricorn', 3, t('Eliminate countries that the Tropic of Capricorn passes through.', 'Elimina los países por los que pasa el trópico de Capricornio.', 'Éliminez les pays traversés par le tropique du Capricorne.', 'Eliminiere Länder, durch die der südliche Wendekreis verläuft.', 'Elimine os países atravessados pelo Trópico de Capricórnio.', 'استبعد الدول التي يمر بها مدار الجدي.')],
  ['crosses_arctic_circle', 2, t('Eliminate countries that the Arctic Circle passes through.', 'Elimina los países por los que pasa el círculo polar ártico.', 'Éliminez les pays traversés par le cercle polaire arctique.', 'Eliminiere Länder, durch die der nördliche Polarkreis verläuft.', 'Elimine os países atravessados pelo Círculo Polar Ártico.', 'استبعد الدول التي تمر بها الدائرة القطبية الشمالية.')],
  ['crosses_prime_meridian', 3, t('Eliminate countries that the Prime Meridian (0° longitude) passes through.', 'Elimina los países por los que pasa el meridiano de Greenwich (0° de longitud).', 'Éliminez les pays traversés par le méridien de Greenwich (0° de longitude).', 'Eliminiere Länder, durch die der Nullmeridian (0° Länge) verläuft.', 'Elimine os países atravessados pelo meridiano de Greenwich (0° de longitude).', 'استبعد الدول التي يمر بها خط غرينتش (خط الطول صفر).')],
  ['entirely_southern_hemisphere', 3, t('Eliminate countries that lie entirely in the Southern Hemisphere.', 'Elimina los países situados por completo en el hemisferio sur.', 'Éliminez les pays situés entièrement dans l’hémisphère sud.', 'Eliminiere Länder, die vollständig auf der Südhalbkugel liegen.', 'Elimine os países situados inteiramente no Hemisfério Sul.', 'استبعد الدول الواقعة بالكامل في نصف الكرة الجنوبي.')],
  ['entirely_western_hemisphere', 4, t('Eliminate countries that lie entirely west of the Prime Meridian (Western Hemisphere).', 'Elimina los países situados por completo al oeste del meridiano de Greenwich (hemisferio occidental).', 'Éliminez les pays situés entièrement à l’ouest du méridien de Greenwich (hémisphère occidental).', 'Eliminiere Länder, die vollständig westlich des Nullmeridians liegen (Westhalbkugel).', 'Elimine os países situados inteiramente a oeste do meridiano de Greenwich (Hemisfério Ocidental).', 'استبعد الدول الواقعة بالكامل غرب خط غرينتش (نصف الكرة الغربي).')],
];
for (const [attribute, difficulty, statement] of LINES) {
  q({ key: `line_${attribute}`, family: attribute, category: 'geography', difficulty, leakage: 'medium', freshness: 'static', rule: rule(attribute, 'is_true'), sourceId: 'ne_admin0', referencePeriod: 'Natural Earth v5', verificationNotes: MAP_NOTE, statement });
}

// ---------------------------------------------------------------- languages (mledoze) not covered by the seed pool
const LANGUAGES: Record<string, [string, string, string, string, string, string, number]> = {
  rus: ['Russian', 'el ruso', 'le russe', 'Russisch', 'o russo', 'الروسية', 2],
  deu: ['German', 'el alemán', 'l’allemand', 'Deutsch', 'o alemão', 'الألمانية', 2],
  ita: ['Italian', 'el italiano', 'l’italien', 'Italienisch', 'o italiano', 'الإيطالية', 3],
  nld: ['Dutch', 'el neerlandés', 'le néerlandais', 'Niederländisch', 'o neerlandês', 'الهولندية', 3],
  swa: ['Swahili', 'el suajili', 'le swahili', 'Swahili', 'o suaíli', 'السواحيلية', 3],
  msa: ['Malay', 'el malayo', 'le malais', 'Malaiisch', 'o malaio', 'الملايوية', 4],
  tam: ['Tamil', 'el tamil', 'le tamoul', 'Tamil', 'o tâmil', 'التاميلية', 4],
  sot: ['Sotho', 'el sesoto', 'le sotho', 'Sesotho', 'o soto', 'السوتو', 5],
  tsn: ['Tswana', 'el setsuana', 'le tswana', 'Setswana', 'o tswana', 'التسوانية', 5],
};
for (const [code, [en, es, fr, de, pt, ar, difficulty]] of Object.entries(LANGUAGES)) {
  const frStatement = /^l’/.test(fr) ? `Éliminez les pays où ${fr} est une langue officielle ou nationale.` : `Éliminez les pays où ${fr} est une langue officielle ou nationale.`;
  q({
    key: `lang_${code}`, family: `lang_${code}`, category: 'culture', difficulty, leakage: 'low', freshness: 'stable', rule: rule('languages', 'contains', code), sourceId: 'mledoze', referencePeriod: 'current', minMatches: 3,
    verificationNotes: 'Dataset lists official and national languages; manual review recommended before approval.',
    statement: t(
      `Eliminate countries where ${en} is an official or national language.`,
      `Elimina los países donde ${es} es lengua oficial o nacional.`,
      frStatement,
      `Eliminiere Länder, in denen ${de} Amts- oder Nationalsprache ist.`,
      `Elimine os países onde ${pt} é língua oficial ou nacional.`,
      `استبعد الدول التي تكون فيها ${ar} لغة رسمية أو وطنية.`,
    ),
  });
}

// ---------------------------------------------------------------- shared currencies (mledoze)
const CURRENCIES: Record<string, I18n & { d: number }> = {
  XCD: { ...t('Eliminate countries that use the East Caribbean dollar.', 'Elimina los países que usan el dólar del Caribe Oriental.', 'Éliminez les pays qui utilisent le dollar des Caraïbes orientales.', 'Eliminiere Länder, die den Ostkaribischen Dollar verwenden.', 'Elimine os países que usam o dólar do Caribe Oriental.', 'استبعد الدول التي تستخدم دولار شرق الكاريبي.'), d: 4 },
  ZAR: { ...t('Eliminate countries where the South African rand is an official currency.', 'Elimina los países donde el rand sudafricano es moneda oficial.', 'Éliminez les pays où le rand sud-africain est une monnaie officielle.', 'Eliminiere Länder, in denen der Südafrikanische Rand offizielles Zahlungsmittel ist.', 'Elimine os países onde o rand sul-africano é moeda oficial.', 'استبعد الدول التي يكون فيها الراند الجنوب أفريقي عملة رسمية.'), d: 4 },
  AUD: { ...t('Eliminate countries that use the Australian dollar.', 'Elimina los países que usan el dólar australiano.', 'Éliminez les pays qui utilisent le dollar australien.', 'Eliminiere Länder, die den Australischen Dollar verwenden.', 'Elimine os países que usam o dólar australiano.', 'استبعد الدول التي تستخدم الدولار الأسترالي.'), d: 4 },
};
for (const [code, { d, ...statement }] of Object.entries(CURRENCIES)) {
  q({ key: `cur_${code.toLowerCase()}`, family: `cur_${code.toLowerCase()}`, category: 'economy', difficulty: d, leakage: 'low', freshness: 'stable', rule: rule('currencies', 'contains', code), sourceId: 'mledoze', referencePeriod: 'current', minMatches: 3, statement });
}

// ---------------------------------------------------------------- calling codes (mledoze)
for (const root of ['+2', '+3', '+4', '+5', '+6', '+7', '+8', '+9']) {
  q({
    key: `dial_plus${root.slice(1)}`, family: 'dial', category: 'other', difficulty: root === '+7' ? 3 : 4, leakage: 'low', freshness: 'stable', rule: rule('calling_code_root', 'contains', root), sourceId: 'mledoze', referencePeriod: 'current', minMatches: 2,
    statement: t(
      `Eliminate countries whose international calling code starts with ${root}.`,
      `Elimina los países cuyo prefijo telefónico internacional empieza por ${root}.`,
      `Éliminez les pays dont l’indicatif téléphonique international commence par ${root}.`,
      `Eliminiere Länder, deren internationale Vorwahl mit ${root} beginnt.`,
      `Elimine os países cujo código telefónico internacional começa por ${root}.`,
      `استبعد الدول التي يبدأ رمز الاتصال الدولي لها بـ ‎${root}.`,
    ),
  });
}

// ---------------------------------------------------------------- area (mledoze) and population / GDP (World Bank)
type Num = { key: string; attr: string; op: 'gt' | 'lt'; v: number; d: number; cat: string; fam: string; src: string; s: I18n; supersedes?: string[]; fresh?: 'stable' | 'periodic' };
const numeric: Num[] = [
  { key: 'area_gt_1m', attr: 'area_km2', op: 'gt', v: 1_000_000, d: 2, cat: 'geography', fam: 'area', src: 'mledoze', fresh: 'stable', s: t('Eliminate countries larger than 1,000,000 km².', 'Elimina los países de más de 1 000 000 km².', 'Éliminez les pays de plus de 1 000 000 km².', 'Eliminiere Länder, die größer als 1.000.000 km² sind.', 'Elimine os países com mais de 1.000.000 km².', 'استبعد الدول التي تزيد مساحتها على مليون كيلومتر مربع.') },
  { key: 'area_gt_300k', attr: 'area_km2', op: 'gt', v: 300_000, d: 3, cat: 'geography', fam: 'area', src: 'mledoze', fresh: 'stable', s: t('Eliminate countries larger than 300,000 km².', 'Elimina los países de más de 300 000 km².', 'Éliminez les pays de plus de 300 000 km².', 'Eliminiere Länder, die größer als 300.000 km² sind.', 'Elimine os países com mais de 300.000 km².', 'استبعد الدول التي تزيد مساحتها على 300 ألف كيلومتر مربع.') },
  { key: 'area_lt_10k', attr: 'area_km2', op: 'lt', v: 10_000, d: 3, cat: 'geography', fam: 'area', src: 'mledoze', fresh: 'stable', s: t('Eliminate countries smaller than 10,000 km².', 'Elimina los países de menos de 10 000 km².', 'Éliminez les pays de moins de 10 000 km².', 'Eliminiere Länder, die kleiner als 10.000 km² sind.', 'Elimine os países com menos de 10.000 km².', 'استبعد الدول التي تقل مساحتها عن 10 آلاف كيلومتر مربع.') },
  { key: 'area_lt_1000', attr: 'area_km2', op: 'lt', v: 1_000, d: 3, cat: 'geography', fam: 'area', src: 'mledoze', fresh: 'stable', s: t('Eliminate countries smaller than 1,000 km².', 'Elimina los países de menos de 1000 km².', 'Éliminez les pays de moins de 1 000 km².', 'Eliminiere Länder, die kleiner als 1.000 km² sind.', 'Elimine os países com menos de 1.000 km².', 'استبعد الدول التي تقل مساحتها عن ألف كيلومتر مربع.') },
  { key: 'pop_gt_200m', attr: 'population', op: 'gt', v: 200_000_000, d: 2, cat: 'demographics', fam: 'population', src: 'wb_population', s: t('Eliminate countries with a population greater than 200 million.', 'Elimina los países con una población superior a 200 millones.', 'Éliminez les pays de plus de 200 millions d’habitants.', 'Eliminiere Länder mit mehr als 200 Millionen Einwohnern.', 'Elimine os países com população superior a 200 milhões.', 'استبعد الدول التي يزيد عدد سكانها على 200 مليون نسمة.') },
  { key: 'pop_lt_100k', attr: 'population', op: 'lt', v: 100_000, d: 4, cat: 'demographics', fam: 'population', src: 'wb_population', s: t('Eliminate countries with a population of less than 100,000.', 'Elimina los países con una población inferior a 100 000 habitantes.', 'Éliminez les pays de moins de 100 000 habitants.', 'Eliminiere Länder mit weniger als 100.000 Einwohnern.', 'Elimine os países com população inferior a 100 mil habitantes.', 'استبعد الدول التي يقل عدد سكانها عن 100 ألف نسمة.') },
  { key: 'density_gt_500', attr: 'population_density', op: 'gt', v: 500, d: 3, cat: 'demographics', fam: 'density', src: 'derived', s: t('Eliminate countries with more than 500 people per square kilometre.', 'Elimina los países con más de 500 habitantes por kilómetro cuadrado.', 'Éliminez les pays de plus de 500 habitants au kilomètre carré.', 'Eliminiere Länder mit mehr als 500 Einwohnern pro Quadratkilometer.', 'Elimine os países com mais de 500 habitantes por quilômetro quadrado.', 'استبعد الدول التي تزيد كثافتها السكانية على 500 نسمة لكل كيلومتر مربع.') },
  { key: 'density_lt_10', attr: 'population_density', op: 'lt', v: 10, d: 4, cat: 'demographics', fam: 'density', src: 'derived', s: t('Eliminate countries with fewer than 10 people per square kilometre.', 'Elimina los países con menos de 10 habitantes por kilómetro cuadrado.', 'Éliminez les pays de moins de 10 habitants au kilomètre carré.', 'Eliminiere Länder mit weniger als 10 Einwohnern pro Quadratkilometer.', 'Elimine os países com menos de 10 habitantes por quilômetro quadrado.', 'استبعد الدول التي تقل كثافتها السكانية عن 10 نسمات لكل كيلومتر مربع.') },
  { key: 'gdppc_gt_60k', attr: 'gdp_per_capita_usd', op: 'gt', v: 60_000, d: 3, cat: 'economy', fam: 'gdppc', src: 'derived', s: t('Eliminate countries with a GDP per person above 60,000 US dollars.', 'Elimina los países con un PIB por habitante superior a 60 000 dólares estadounidenses.', 'Éliminez les pays dont le PIB par habitant dépasse 60 000 dollars américains.', 'Eliminiere Länder mit einem BIP pro Kopf von über 60.000 US-Dollar.', 'Elimine os países com PIB per capita acima de 60 mil dólares americanos.', 'استبعد الدول التي يتجاوز نصيب الفرد فيها من الناتج المحلي 60 ألف دولار أمريكي.') },
  { key: 'gdppc_lt_1000', attr: 'gdp_per_capita_usd', op: 'lt', v: 1_000, d: 4, cat: 'economy', fam: 'gdppc', src: 'derived', s: t('Eliminate countries with a GDP per person below 1,000 US dollars.', 'Elimina los países con un PIB por habitante inferior a 1000 dólares estadounidenses.', 'Éliminez les pays dont le PIB par habitant est inférieur à 1 000 dollars américains.', 'Eliminiere Länder mit einem BIP pro Kopf von unter 1.000 US-Dollar.', 'Elimine os países com PIB per capita abaixo de mil dólares americanos.', 'استبعد الدول التي يقل نصيب الفرد فيها من الناتج المحلي عن ألف دولار أمريكي.') },
];
// Ten-year population change, with the years taken from the data.
const popChange = FACTS.attributes.find((a) => a.id === 'population_change_pct_10y')!;
const [y0, y1] = popChange.referencePeriod.split('–');
numeric.push(
  { key: `popchange10_negative_${y1}`, attr: 'population_change_pct_10y', op: 'lt', v: 0, d: 4, cat: 'demographics', fam: 'popchange', src: 'derived', supersedes: ['popchange_negative'], s: t(`Eliminate countries whose population shrank between ${y0} and ${y1}.`, `Elimina los países cuya población disminuyó entre ${y0} y ${y1}.`, `Éliminez les pays dont la population a diminué entre ${y0} et ${y1}.`, `Eliminiere Länder, deren Bevölkerung zwischen ${y0} und ${y1} geschrumpft ist.`, `Elimine os países cuja população diminuiu entre ${y0} e ${y1}.`, `استبعد الدول التي انخفض عدد سكانها بين عامي ${y0} و${y1}.`) },
  { key: `popchange10_gt_25_${y1}`, attr: 'population_change_pct_10y', op: 'gt', v: 25, d: 4, cat: 'demographics', fam: 'popchange', src: 'derived', supersedes: ['popchange_gt_25'], s: t(`Eliminate countries whose population grew by more than 25% between ${y0} and ${y1}.`, `Elimina los países cuya población creció más de un 25 % entre ${y0} y ${y1}.`, `Éliminez les pays dont la population a augmenté de plus de 25 % entre ${y0} et ${y1}.`, `Eliminiere Länder, deren Bevölkerung zwischen ${y0} und ${y1} um mehr als 25 % gewachsen ist.`, `Elimine os países cuja população cresceu mais de 25% entre ${y0} e ${y1}.`, `استبعد الدول التي زاد عدد سكانها بأكثر من 25٪ بين عامي ${y0} و${y1}.`) },
);

// ---------------------------------------------------------------- energy and CO₂ (OWID, latest year with broad coverage)
type Src = I18n; // "from <source>" phrase per language
const SRC: Record<string, Src> = {
  renewables: t('renewables', 'fuentes renovables', 'des renouvelables', 'erneuerbaren Quellen', 'fontes renováveis', 'مصادر متجددة'),
  coal: t('coal', 'carbón', 'du charbon', 'Kohle', 'carvão', 'الفحم'),
  fossil: t('fossil fuels', 'combustibles fósiles', 'des combustibles fossiles', 'fossilen Brennstoffen', 'combustíveis fósseis', 'الوقود الأحفوري'),
  hydro: t('hydropower', 'energía hidroeléctrica', 'de l’hydroélectricité', 'Wasserkraft', 'energia hidrelétrica', 'الطاقة الكهرومائية'),
  solar: t('solar power', 'energía solar', 'du solaire', 'Solarenergie', 'energia solar', 'الطاقة الشمسية'),
  wind: t('wind power', 'energía eólica', 'de l’éolien', 'Windkraft', 'energia eólica', 'طاقة الرياح'),
  gas: t('natural gas', 'gas natural', 'du gaz naturel', 'Erdgas', 'gás natural', 'الغاز الطبيعي'),
  oil: t('oil', 'petróleo', 'du pétrole', 'Öl', 'petróleo', 'النفط'),
  nuclear: t('nuclear power', 'energía nuclear', 'du nucléaire', 'Kernenergie', 'energia nuclear', 'الطاقة النووية'),
  low_carbon: t('low-carbon sources (renewables and nuclear)', 'fuentes bajas en carbono (renovables y nuclear)', 'de sources bas carbone (renouvelables et nucléaire)', 'kohlenstoffarmen Quellen (Erneuerbare und Kernkraft)', 'fontes de baixo carbono (renováveis e nuclear)', 'مصادر منخفضة الكربون (المتجددة والنووية)'),
};
const share = (src: string, op: 'gt' | 'lt', pct: number, year: number): I18n => {
  const S = SRC[src];
  const more = op === 'gt';
  return t(
    `Eliminate countries that got ${more ? 'more' : 'less'} than ${pct}% of their electricity from ${S.en} in ${year}.`,
    `Elimina los países que obtuvieron ${more ? 'más' : 'menos'} del ${pct} % de su electricidad de ${S.es} en ${year}.`,
    `Éliminez les pays dont ${more ? 'plus' : 'moins'} de ${pct} % de l’électricité provenait ${S.fr} en ${year}.`,
    `Eliminiere Länder, die ${year} ${more ? 'mehr' : 'weniger'} als ${pct} % ihres Stroms aus ${S.de} bezogen.`,
    `Elimine os países que obtiveram ${more ? 'mais' : 'menos'} de ${pct}% da sua eletricidade de ${S.pt} em ${year}.`,
    `استبعد الدول التي حصلت على ${more ? 'أكثر' : 'أقل'} من ${pct}٪ من كهربائها من ${S.ar} في عام ${year}.`,
  );
};
const SHARES: [string, 'gt' | 'lt', number, number, string, string[]?][] = [
  ['renewables', 'gt', 80, 4, 'climate', ['renew_gt_80']],
  ['renewables', 'gt', 50, 3, 'climate'],
  ['renewables', 'lt', 10, 4, 'climate', ['renew_lt_10']],
  ['coal', 'gt', 40, 4, 'climate', ['coal_gt_40']],
  ['coal', 'gt', 20, 4, 'climate'],
  ['fossil', 'gt', 90, 4, 'climate', ['fossil_gt_90']],
  ['fossil', 'lt', 10, 4, 'climate'],
  ['hydro', 'gt', 50, 4, 'science_nature', ['hydro_gt_50']],
  ['hydro', 'gt', 80, 5, 'science_nature'],
  ['solar', 'gt', 10, 4, 'science_nature'],
  ['wind', 'gt', 20, 4, 'science_nature'],
  ['wind', 'gt', 10, 4, 'science_nature'],
  ['gas', 'gt', 50, 4, 'economy'],
  ['oil', 'gt', 50, 4, 'economy'],
  ['nuclear', 'gt', 30, 4, 'science_nature'],
  ['low_carbon', 'gt', 80, 4, 'climate'],
];
for (const [src, op, pct, d, cat, supersedes] of SHARES) {
  const a = attrWithPrefix(`${src}_share_elec_pct`);
  numeric.push({ key: `${src}_share_${op}_${pct}_${a.year}`, attr: a.id, op, v: pct, d, cat, fam: `${src}_share`, src: 'owid_energy', supersedes, s: share(src, op, pct, a.year) });
}
{
  const a = attrWithPrefix('nuclear_share_elec_pct');
  const Y = a.year;
  numeric.push({ key: `nuclear_any_${Y}`, attr: a.id, op: 'gt', v: 0, d: 4, cat: 'science_nature', fam: 'nuclear', src: 'owid_energy', supersedes: ['nuclear_power'], s: t(`Eliminate countries that generated electricity from nuclear power in ${Y}.`, `Elimina los países que generaron electricidad con energía nuclear en ${Y}.`, `Éliminez les pays qui ont produit de l’électricité d’origine nucléaire en ${Y}.`, `Eliminiere Länder, die ${Y} Strom aus Kernenergie erzeugt haben.`, `Elimine os países que geraram eletricidade a partir de energia nuclear em ${Y}.`, `استبعد الدول التي ولّدت الكهرباء من الطاقة النووية في عام ${Y}.`) });
  const e = attrWithPrefix('electricity_per_capita_kwh');
  const E = e.year;
  numeric.push(
    { key: `elec_pc_gt_10000_${E}`, attr: e.id, op: 'gt', v: 10_000, d: 4, cat: 'economy', fam: 'elec_pc', src: 'owid_energy', s: t(`Eliminate countries that generated more than 10,000 kWh of electricity per person in ${E}.`, `Elimina los países que generaron más de 10 000 kWh de electricidad por persona en ${E}.`, `Éliminez les pays qui ont produit plus de 10 000 kWh d’électricité par habitant en ${E}.`, `Eliminiere Länder, die ${E} mehr als 10.000 kWh Strom pro Kopf erzeugt haben.`, `Elimine os países que geraram mais de 10.000 kWh de eletricidade por pessoa em ${E}.`, `استبعد الدول التي ولّدت أكثر من 10 آلاف كيلوواط ساعة من الكهرباء للفرد في عام ${E}.`) },
    { key: `elec_pc_lt_500_${E}`, attr: e.id, op: 'lt', v: 500, d: 4, cat: 'economy', fam: 'elec_pc', src: 'owid_energy', s: t(`Eliminate countries that generated less than 500 kWh of electricity per person in ${E}.`, `Elimina los países que generaron menos de 500 kWh de electricidad por persona en ${E}.`, `Éliminez les pays qui ont produit moins de 500 kWh d’électricité par habitant en ${E}.`, `Eliminiere Länder, die ${E} weniger als 500 kWh Strom pro Kopf erzeugt haben.`, `Elimine os países que geraram menos de 500 kWh de eletricidade por pessoa em ${E}.`, `استبعد الدول التي ولّدت أقل من 500 كيلوواط ساعة من الكهرباء للفرد في عام ${E}.`) },
  );
  const c = attrWithPrefix('co2_per_capita_t');
  const C = c.year;
  const co2pc = (op: 'gt' | 'lt', v: number, word: I18n): I18n => {
    const m = op === 'gt';
    return t(
      `Eliminate countries that emitted ${m ? 'more' : 'less'} than ${v} ${word.en} of CO₂ per person in ${C}.`,
      `Elimina los países que emitieron ${m ? 'más' : 'menos'} de ${v} ${word.es} de CO₂ por persona en ${C}.`,
      `Éliminez les pays qui ont émis ${m ? 'plus' : 'moins'} de ${v} ${word.fr} de CO₂ par habitant en ${C}.`,
      `Eliminiere Länder, die ${C} ${m ? 'mehr' : 'weniger'} als ${v} ${word.de} CO₂ pro Kopf ausgestoßen haben.`,
      `Elimine os países que emitiram ${m ? 'mais' : 'menos'} de ${v} ${word.pt} de CO₂ por pessoa em ${C}.`,
      `استبعد الدول التي أطلقت ${m ? 'أكثر' : 'أقل'} من ${v} ${word.ar} من ثاني أكسيد الكربون للفرد في عام ${C}.`,
    );
  };
  const tonnes = t('tonnes', 'toneladas', 'tonnes', 'Tonnen', 'toneladas', 'أطنان');
  const tonne = t('tonne', 'tonelada', 'tonne', 'Tonne', 'tonelada', 'طن');
  numeric.push(
    { key: `co2pc_gt_10_${C}`, attr: c.id, op: 'gt', v: 10, d: 4, cat: 'climate', fam: 'co2', src: 'owid_co2', supersedes: ['co2_gt_10'], s: co2pc('gt', 10, tonnes) },
    { key: `co2pc_gt_15_${C}`, attr: c.id, op: 'gt', v: 15, d: 4, cat: 'climate', fam: 'co2', src: 'owid_co2', s: co2pc('gt', 15, tonnes) },
    { key: `co2pc_lt_1_${C}`, attr: c.id, op: 'lt', v: 1, d: 3, cat: 'climate', fam: 'co2', src: 'owid_co2', supersedes: ['co2_lt_1'], s: co2pc('lt', 1, tonne) },
  );
  const m = attrWithPrefix('co2_mt');
  numeric.push(
    { key: `co2_total_gt_500_${m.year}`, attr: m.id, op: 'gt', v: 500, d: 3, cat: 'climate', fam: 'co2_total', src: 'owid_co2', s: t(`Eliminate countries that emitted more than 500 million tonnes of CO₂ in ${m.year}.`, `Elimina los países que emitieron más de 500 millones de toneladas de CO₂ en ${m.year}.`, `Éliminez les pays qui ont émis plus de 500 millions de tonnes de CO₂ en ${m.year}.`, `Eliminiere Länder, die ${m.year} mehr als 500 Millionen Tonnen CO₂ ausgestoßen haben.`, `Elimine os países que emitiram mais de 500 milhões de toneladas de CO₂ em ${m.year}.`, `استبعد الدول التي أطلقت أكثر من 500 مليون طن من ثاني أكسيد الكربون في عام ${m.year}.`) },
  );
}
for (const n of numeric) {
  q({
    key: n.key, family: n.fam, category: n.cat, difficulty: n.d, leakage: 'low', freshness: n.fresh ?? 'periodic',
    rule: rule(n.attr, n.op, n.v), sourceId: n.src, supersedes: n.supersedes, statement: n.s,
    referencePeriod: FACTS.attributes.find((a) => a.id === n.attr)!.referencePeriod,
  });
}
void fmt;
void ((x: LeakageRisk) => x);

export const LIBRARY_QUESTIONS: LibraryQuestion[] = out;
