import { Module } from '@nestjs/common';
import { geocoderProvider } from './geocoder.js';
import { GeocodingController } from './geocoding.controller.js';
import { GeocodingPolicy } from './geocoding.policy.js';

@Module({
  controllers: [GeocodingController],
  providers: [geocoderProvider, GeocodingPolicy],
})
export class GeocodingModule {}
