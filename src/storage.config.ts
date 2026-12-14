import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { LocalDisk, S3Disk, StorageModule } from '@nestjs/storage';

/**
 * File storage. Two disks. `statements` holds bank statements (CODA): the bank's daily delivery
 * drops them in `inbox/`, the scheduled import moves them to `processed/` or `failed/`. Locally it
 * is CODA_INBOX_DIR (default STORAGE_ROOT/statements), so an SFTP account can write straight into
 * it; with S3, the `statements/` prefix of the bucket.
 *
 * `photos`: S3 (or an S3-compatible store such as Cloudflare R2 or
 * MinIO) when S3_BUCKET is set, otherwise a local folder for development. Files are private
 * and only served through the API, after its access checks. Credentials come from
 * AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY.
 */
export const storageModule = StorageModule.forRootAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService) => {
    const bucket = config.get<string>('S3_BUCKET');
    const photos = bucket
      ? new S3Disk({
          bucket,
          region: config.get<string>('S3_REGION'),
          endpoint: config.get<string>('S3_ENDPOINT'),
          forcePathStyle: config.get<string>('S3_FORCE_PATH_STYLE') === 'true',
          prefix: 'photos/',
        })
      : new LocalDisk({ root: resolve(config.get<string>('STORAGE_ROOT', 'var/storage'), 'photos') });
    const statements = bucket
      ? new S3Disk({
          bucket,
          region: config.get<string>('S3_REGION'),
          endpoint: config.get<string>('S3_ENDPOINT'),
          forcePathStyle: config.get<string>('S3_FORCE_PATH_STYLE') === 'true',
          prefix: 'statements/',
        })
      : new LocalDisk({ root: resolve(config.get<string>('CODA_INBOX_DIR') ?? resolve(config.get<string>('STORAGE_ROOT', 'var/storage'), 'statements')) });
    return { default: 'photos', disks: { photos, statements } };
  },
});
