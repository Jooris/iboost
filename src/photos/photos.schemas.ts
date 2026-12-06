import { z } from 'zod';

/** The text fields next to the file in the multipart upload (all optional). */
export const photoFieldsSchema = z
  .strictObject({
    /** When the photo was taken, from the camera (ISO 8601). */
    takenAt: z.iso.datetime({ offset: true }).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
  })
  .refine((f) => (f.lat === undefined) === (f.lng === undefined), { message: 'Give both lat and lng, or neither' });
export type PhotoFields = z.infer<typeof photoFieldsSchema>;

/** Types a phone camera produces, recognised from the file's bytes (not its name). */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/avif'];
export const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
