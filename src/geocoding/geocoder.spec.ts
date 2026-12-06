import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NoGeocoder, PhotonGeocoder, toSuggestion } from './geocoder.js';

const feature = (properties: Record<string, string>, lng = 3.7174, lat = 51.0543) => ({ geometry: { coordinates: [lng, lat] as [number, number] }, properties });

describe('toSuggestion', () => {
  it('turns a house into an address with its coordinates', () => {
    expect(toSuggestion(feature({ housenumber: '12', street: 'Kerkstraat', postcode: '9000', city: 'Gent', osm_key: 'place' }, 3.71743219, 51.0543112))).toEqual({
      label: 'Kerkstraat 12, 9000 Gent',
      street: 'Kerkstraat',
      houseNumber: '12',
      postalCode: '9000',
      city: 'Gent',
      location: { lat: 51.054311, lng: 3.717432 },
    });
  });

  it('takes a street by its name, without a number', () => {
    expect(toSuggestion(feature({ name: 'Veldstraat', postcode: '9000', city: 'Gent', osm_key: 'highway' }))).toMatchObject({ label: 'Veldstraat, 9000 Gent', street: 'Veldstraat', houseNumber: '' });
  });

  it('falls back to the locality when there is no city', () => {
    expect(toSuggestion(feature({ housenumber: '3', street: 'Dorp', postcode: '9830', locality: 'Sint-Martens-Latem' }))?.city).toBe('Sint-Martens-Latem');
  });

  it('skips results the app cannot store as an address', () => {
    expect(toSuggestion(feature({ housenumber: '3', street: 'Dorp', city: 'Gent' }))).toBeNull();
    expect(toSuggestion(feature({ housenumber: '3', postcode: '9000', city: 'Gent' }))).toBeNull();
  });
});

describe('PhotonGeocoder', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for houses and streets in the user’s language, and drops duplicates', async () => {
    const fetch = vi.fn().mockResolvedValue(
      Response.json({
        features: [
          feature({ housenumber: '12', street: 'Kerkstraat', postcode: '9000', city: 'Gent' }),
          feature({ housenumber: '12', street: 'Kerkstraat', postcode: '9000', city: 'Gent' }),
          feature({ name: 'Gent', osm_key: 'place' }),
          feature({ housenumber: '12', street: 'Kerkstraat', postcode: '2000', city: 'Antwerpen' }),
        ],
      }),
    );
    vi.stubGlobal('fetch', fetch);

    const found = await new PhotonGeocoder('http://photon:2322').search('kerkstraat 12', { locale: 'nl', limit: 5, near: { lat: 51, lng: 3.7 } });

    expect(found.map((s) => s.label)).toEqual(['Kerkstraat 12, 9000 Gent', 'Kerkstraat 12, 2000 Antwerpen']);
    const url = new URL(fetch.mock.calls[0][0]);
    expect(url.pathname).toBe('/api');
    expect(url.searchParams.get('q')).toBe('kerkstraat 12');
    expect(url.searchParams.get('lang')).toBe('nl');
    expect(url.searchParams.getAll('layer')).toEqual(['house', 'street']);
    expect([url.searchParams.get('lat'), url.searchParams.get('lon')]).toEqual(['51', '3.7']);
  });

  it('answers 503 when Photon is down', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    await expect(new PhotonGeocoder('http://photon:2322').search('kerk', { locale: 'nl', limit: 5 })).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('answers 503 when Photon answers an error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('boom', { status: 500 })));
    await expect(new PhotonGeocoder('http://photon:2322').search('kerk', { locale: 'nl', limit: 5 })).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

describe('NoGeocoder', () => {
  it('says search is not available', async () => {
    const geocoder = new NoGeocoder();
    expect(geocoder.available).toBe(false);
    await expect(geocoder.search()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
