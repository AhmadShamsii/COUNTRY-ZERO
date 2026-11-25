/**
 * Hand-maintained inputs for the canonical country registry.
 * Generated output: src/data/countries.json (run `pnpm data:build`).
 *
 * Playable set = 193 UN member states + 2 UN General Assembly non-member
 * observer states (Holy See, State of Palestine) = 195.
 */

// ISO 3166-1 alpha-3 codes of the 193 UN member states.
export const UN_MEMBER_STATES = `AFG AGO ALB AND ARE ARG ARM ATG AUS AUT AZE BDI BEL BEN BFA BGD BGR BHR BHS BIH BLR BLZ BOL BRA BRB BRN BTN BWA CAF CAN CHE CHL CHN CIV CMR COD COG COL COM CPV CRI CUB CYP CZE DEU DJI DMA DNK DOM DZA ECU EGY ERI ESP EST ETH FIN FJI FRA FSM GAB GBR GEO GHA GIN GMB GNB GNQ GRC GRD GTM GUY HND HRV HTI HUN IDN IND IRL IRN IRQ ISL ISR ITA JAM JOR JPN KAZ KEN KGZ KHM KIR KNA KOR KWT LAO LBN LBR LBY LCA LIE LKA LSO LTU LUX LVA MAR MCO MDA MDG MDV MEX MHL MKD MLI MLT MMR MNE MNG MOZ MRT MUS MWI MYS NAM NER NGA NIC NLD NOR NPL NRU NZL OMN PAK PAN PER PHL PLW PNG POL PRK PRT PRY QAT ROU RUS RWA SAU SDN SEN SGP SLB SLE SLV SMR SOM SRB SSD STP SUR SVK SVN SWE SWZ SYC SYR TCD TGO THA TJK TKM TLS TON TTO TUN TUR TUV TZA UGA UKR URY USA UZB VCT VEN VNM VUT WSM YEM ZAF ZMB ZWE`.split(/\s+/);

export const UN_OBSERVER_STATES = ['VAT', 'PSE'];

/** Registry id -> Natural Earth ADM0_A3 where they differ. */
export const GEOMETRY_ID_OVERRIDES: Record<string, string> = {
  PSE: 'PSX', // Natural Earth code for Palestine
  SSD: 'SDS', // Natural Earth code for South Sudan
  // VAT: Holy See is the sovereign entity; its territory is Vatican City State,
  // which Natural Earth stores as ADM0_A3 = VAT. Same code, so no override needed.
};

/** Canonical English display names where the dataset's common name is not preferred. */
export const NAME_OVERRIDES: Record<string, { en: string; extraAliases?: string[]; i18n?: Record<string, string> }> = {
  VAT: {
    en: 'Holy See',
    extraAliases: ['Vatican City', 'Vatican', 'Vatican City State'],
    i18n: { es: 'Santa Sede', fr: 'Saint-Siège', de: 'Heiliger Stuhl', pt: 'Santa Sé', ar: 'الكرسي الرسولي' },
  },
  PSE: { en: 'State of Palestine', extraAliases: ['Palestine'] },
  CIV: { en: "Côte d'Ivoire", extraAliases: ['Ivory Coast', 'Cote dIvoire'] },
  CPV: { en: 'Cabo Verde', extraAliases: ['Cape Verde'] },
  TUR: { en: 'Türkiye', extraAliases: ['Turkey', 'Turkiye'] },
  CZE: { en: 'Czechia', extraAliases: ['Czech Republic'] },
  SWZ: { en: 'Eswatini', extraAliases: ['Swaziland'] },
  MKD: { en: 'North Macedonia', extraAliases: ['Macedonia'] },
  COD: { en: 'Democratic Republic of the Congo', extraAliases: ['DR Congo', 'DRC', 'Congo-Kinshasa'] },
  COG: { en: 'Republic of the Congo', extraAliases: ['Congo', 'Congo-Brazzaville'] },
  FSM: { en: 'Micronesia', extraAliases: ['Federated States of Micronesia'] },
  TLS: { en: 'Timor-Leste', extraAliases: ['East Timor'] },
  MMR: { en: 'Myanmar', extraAliases: ['Burma'] },
};

/** Natural Earth features that are drawn as non-playable entities, with a reason code. */
export type NonPlayableKind = 'contested_state' | 'territory' | 'antarctica' | 'special_area';

export const CONTESTED_STATES = new Set(['KOS', 'SAH', 'TWN', 'CYN', 'SOL']);
export const SPECIAL_AREAS = new Set(['KAS']); // Siachen Glacier
export const ANTARCTICA = new Set(['ATA']);

/**
 * Disputed-area overlays (Natural Earth 10m "admin_0_disputed_areas" BRK_A3 codes).
 * Drawn on top of country polygons, never selectable, and labelled as disputed
 * so that the game does not silently present them as belonging to one country.
 * Areas that duplicate an admin-0 entity already on the map (Kosovo, Taiwan,
 * Western Sahara, Northern Cyprus, Somaliland, Falklands, ...) or that cover
 * the territory of a playable state (West Bank, Gaza Strip) are not included.
 */
export const DISPUTED_OVERLAYS = [
  'B05', 'B09', 'B08', 'B07', 'B06', 'B45', // Kashmir region
  'B00', // Arunachal Pradesh
  'B89', 'C02', 'C03', // Crimea, Donetsk, Luhansk
  'B35', 'B37', 'B36', // Abkhazia, South Ossetia, Transnistria
  'B16', // Golan Heights
  'B93', 'B94', 'B13', 'B17', // Hala'ib Triangle, Bir Tawil, Abyei, Ilemi Triangle
  'B56', // Guayana Esequiba
  'B29', // Kuril Islands
];

/** Continent groups used by the game (fixed, not derived at runtime). Oceania plays with the Americas (2026-11-25). */
export const CONTINENT_FROM_M49: Record<string, 'asia' | 'europe' | 'africa' | 'americas_oceania'> = {
  Asia: 'asia',
  Oceania: 'americas_oceania',
  Europe: 'europe',
  Africa: 'africa',
  Americas: 'americas_oceania',
};

/** Countries that must never be the hidden country. */
export const NEVER_HIDDEN = ['ISR'];
