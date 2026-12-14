import type { Resort } from '../types';
import catalogue from './client-catalogue';

import { STARTERS } from './starters';

export const CURATED_RESORTS = STARTERS.map(starter => {
  const mapped = catalogue.resorts.find(item => item.sourceIds.includes(starter.sourceIds[0]));
  return !mapped ? starter : { ...starter, locality: mapped.locality, sourceUrl: mapped.sourceUrl,
    sourceIds: mapped.sourceIds, aliases: [...new Set([...starter.aliases, ...mapped.aliases, mapped.name])] };
});

const curatedSourceIds = new Set(CURATED_RESORTS.flatMap(value => value.sourceIds.filter(id => id.startsWith('osm:'))));
const imported: Resort[] = catalogue.resorts
  .filter(value => !value.sourceIds.some(id => curatedSourceIds.has(id)))
  .map(value => ({
    ...value,
    baseElevation: value.baseElevationM,
    upperElevation: value.upperElevationM,
    elevationSource: value.elevationSource as Resort['elevationSource'],
    catalogueStatus: value.catalogueStatus as Resort['catalogueStatus'],
    catalogueSource: 'openskidata', officialReportUrl: value.officialUrl,
  }));

export const RESORTS: Resort[] = [...CURATED_RESORTS, ...imported];
export const resorts = RESORTS;
export const RESORT_REGIONS = [...new Set(RESORTS.map(value => value.region))].sort((a, b) => a.localeCompare(b));
export const CATALOGUE_METADATA = {
  ...catalogue.metadata,
  totalResorts: RESORTS.length,
  curatedResorts: CURATED_RESORTS.length,
  mergedCuratedAreas: catalogue.resorts.length - imported.length,
  downloadUrl: 'https://github.com/kebin20/powder-chaser/blob/main/src/data/japan-resorts.json',
};

export function resortSourceUrl(value: Resort): string {
  return value.sourceUrl;
}

function searchText(value: string) {
  return value.normalize('NFKC').toLowerCase().normalize('NFD').replace(/\p{Mark}/gu, '');
}

let searchableResorts: Map<string, string> | undefined;

function searchIndex() {
  searchableResorts ??= new Map(RESORTS.map(value => [value.id,
    searchText([value.name, value.region, value.regionJapanese, value.locality ?? '', ...value.aliases].join(' ')),
  ]));
  return searchableResorts;
}

/** Search English/Japanese names, aliases, prefectures and localities together. */
export function searchResorts(query: string, region = 'All'): Resort[] {
  const terms = searchText(query).trim().split(/\s+/).filter(Boolean);
  const index = terms.length ? searchIndex() : undefined;
  return RESORTS.filter(value => (region === 'All' || region === value.region)
    && terms.every(term => index?.get(value.id)?.includes(term)));
}
