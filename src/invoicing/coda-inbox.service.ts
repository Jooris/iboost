import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDisk, StorageDisk } from '@nestjs/storage';
import type { Actor } from '../auth/actor.js';
import { PaymentsService } from './payments.service.js';

const INBOX = 'inbox/';

export interface InboxRun {
  files: { filename: string; ok: boolean; matched?: number; deviating?: number; unmatched?: number; duplicates?: number; error?: string }[];
}

/**
 * The daily bank statements: the bank (or Isabel) delivers CODA files by SFTP or mail into the
 * `statements` disk's inbox/. Every hour, each file there is imported like an upload, then moved
 * to processed/YYYY-MM/ (or failed/ when it isn't a readable CODA file). Importing is
 * idempotent per bank movement, so a file picked up twice, or by two app instances at once,
 * adds its payments once.
 */
@Injectable()
export class CodaInboxService {
  private readonly logger = new Logger(CodaInboxService.name);
  private running = false;

  constructor(
    @InjectDisk('statements') private readonly disk: StorageDisk,
    private readonly payments: PaymentsService,
  ) {}

  @Cron('0 15 * * * *')
  async tick(): Promise<void> {
    const run = await this.run(null);
    if (run.files.length) this.logger.log(`Bank statements imported: ${run.files.map((f) => `${f.filename} (${f.ok ? 'ok' : f.error})`).join(', ')}`);
  }

  async run(actor: Actor | null): Promise<InboxRun> {
    if (this.running) return { files: [] };
    this.running = true;
    try {
      const files: InboxRun['files'] = [];
      const keys: string[] = [];
      for await (const entry of this.disk.listAll({ prefix: INBOX })) if (!entry.key.endsWith('/')) keys.push(entry.key);
      for (const key of keys) {
        const filename = key.slice(INBOX.length);
        const month = new Date().toISOString().slice(0, 7);
        try {
          const content = (await this.disk.getBuffer(key)).toString('latin1');
          const result = await this.payments.importCoda(actor, content, { filename, source: 'INBOX' });
          await this.disk.move(key, `processed/${month}/${filename}`);
          files.push({ filename, ok: true, ...result });
        } catch (e) {
          if (!(e instanceof BadRequestException)) {
            // A database or storage hiccup: leave the file for the next run.
            this.logger.error(`Bank statement ${filename} not imported: ${(e as Error).message}`);
            files.push({ filename, ok: false, error: (e as Error).message });
            continue;
          }
          await this.disk.move(key, `failed/${filename}`);
          files.push({ filename, ok: false, error: e.message });
        }
      }
      return { files };
    } finally {
      this.running = false;
    }
  }
}
