import { Controller, Get, Query } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { CurrentUser } from '@nestjs/authentication';
import type { Actor } from '../auth/actor.js';
import { Geocoder } from './geocoder.js';
import { GeocodingPolicy } from './geocoding.policy.js';
import { searchAddressSchema, type SearchAddress } from './geocoding.schemas.js';

@Controller('geocoding')
export class GeocodingController {
  constructor(private readonly geocoder: Geocoder) {}

  /** Whether address search is set up: the app hides it otherwise. */
  @Get('status')
  @Can(GeocodingPolicy, 'search')
  status() {
    return { available: this.geocoder.available };
  }

  /** Address suggestions for what was typed so far. 503 when search is not set up or down. */
  @Get('search')
  @Can(GeocodingPolicy, 'search')
  search(@CurrentUser() actor: Actor, @Query({ schema: searchAddressSchema }) query: SearchAddress) {
    const near = query.lat !== undefined && query.lng !== undefined ? { lat: query.lat, lng: query.lng } : undefined;
    return this.geocoder.search(query.q, { locale: query.lang ?? actor.locale, limit: query.limit, near });
  }
}
