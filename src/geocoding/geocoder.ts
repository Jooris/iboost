import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** An address found by the geocoder, in the fields the app stores. */
export interface AddressSuggestion {
  /** One line to show in the list, e.g. "Kerkstraat 12, 9000 Gent". */
  label: string;
  street: string;
  /** Empty when a street was found rather than a house. */
  houseNumber: string;
  postalCode: string;
  city: string;
  location: { lat: number; lng: number };
}

export interface SearchOptions {
  locale: string;
  limit: number;
  /** Prefer results near this point. */
  near?: { lat: number; lng: number };
}

/** Turns typed text into address suggestions. */
export abstract class Geocoder {
  abstract readonly available: boolean;
  abstract search(query: string, options: SearchOptions): Promise<AddressSuggestion[]>;
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string;
    street?: string;
    housenumber?: string;
    postcode?: string;
    city?: string;
    district?: string;
    locality?: string;
    countrycode?: string;
    osm_key?: string;
    type?: string;
  };
}

/** Photon (OpenStreetMap search), self-hosted: see scripts/photon-prepare.sh. */
export class PhotonGeocoder extends Geocoder {
  readonly available = true;
  private readonly logger = new Logger(PhotonGeocoder.name);

  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs = 3000,
  ) {
    super();
  }

  async search(query: string, { locale, limit, near }: SearchOptions): Promise<AddressSuggestion[]> {
    const url = new URL('/api', this.baseUrl);
    url.searchParams.set('q', query);
    url.searchParams.set('lang', locale);
    // Ask for more than shown: features without a postcode or city are dropped below.
    url.searchParams.set('limit', String(limit * 2));
    url.searchParams.append('layer', 'house');
    url.searchParams.append('layer', 'street');
    if (near) {
      url.searchParams.set('lat', String(near.lat));
      url.searchParams.set('lon', String(near.lng));
    }
    let body: { features?: PhotonFeature[] };
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      body = (await response.json()) as typeof body;
    } catch (error) {
      this.logger.warn(`Address search failed: ${error instanceof Error ? error.message : String(error)}`);
      throw new ServiceUnavailableException('Address search is not available right now');
    }
    const seen = new Set<string>();
    const suggestions: AddressSuggestion[] = [];
    for (const feature of body.features ?? []) {
      const s = toSuggestion(feature);
      if (!s || seen.has(s.label)) continue;
      seen.add(s.label);
      suggestions.push(s);
      if (suggestions.length === limit) break;
    }
    return suggestions;
  }
}

/** A Photon feature as an address; null when it lacks a street, postcode or city. */
export function toSuggestion({ geometry, properties: p }: PhotonFeature): AddressSuggestion | null {
  const isHouse = !!p.housenumber;
  const street = isHouse ? p.street : (p.street ?? p.name);
  const city = p.city ?? p.locality ?? p.district;
  if (!street || !p.postcode || !city) return null;
  const houseNumber = p.housenumber ?? '';
  const [lng, lat] = geometry.coordinates;
  return {
    label: `${street}${houseNumber ? ` ${houseNumber}` : ''}, ${p.postcode} ${city}`,
    street,
    houseNumber,
    postalCode: p.postcode,
    city,
    location: { lat: +lat.toFixed(6), lng: +lng.toFixed(6) },
  };
}

/** Without a geocoder, addresses are typed in full and placed on the map by hand. */
export class NoGeocoder extends Geocoder {
  readonly available = false;
  search(): Promise<AddressSuggestion[]> {
    return Promise.reject(new ServiceUnavailableException('Address search is not set up'));
  }
}

/** Photon when PHOTON_URL is set; otherwise no address search. */
export const geocoderProvider = {
  provide: Geocoder,
  inject: [ConfigService],
  useFactory: (config: ConfigService): Geocoder => {
    const url = config.get<string>('PHOTON_URL');
    if (url) return new PhotonGeocoder(url);
    new Logger('Geocoding').warn('PHOTON_URL is not set: no address suggestions');
    return new NoGeocoder();
  },
};
