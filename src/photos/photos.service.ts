import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { StorageDisk, type StoredUpload } from '@nestjs/storage';
import { and, eq } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import { toPoint, withLatLng } from '../common/geo.js';
import type { Database, Tx } from '../db/database.js';
import { jobPhotos, jobs, jobStatuses, projects } from '../db/schema.js';
import { jobScope } from '../jobs/jobs.service.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import type { PhotoFields } from './photos.schemas.js';

/** More than enough to show the work; stops a phone from uploading its whole gallery. */
export const MAX_PHOTOS_PER_JOB = 20;

const office = (actor: Actor) => actor.role === 'ADMIN' || actor.role === 'PLANNER';

/**
 * Photos of the work on site. Installers add them while the job is in progress (finishing
 * needs one when the transition says so); ImmoBoost's office can add or remove them until
 * the job is invoiced. Everyone who sees the job sees its photos.
 */
@Injectable()
export class PhotosService {
  private readonly logger = new Logger(PhotosService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly disk: StorageDisk,
  ) {}

  /** Records a stored upload; on any refusal the file is deleted again. */
  async add(actor: Actor, jobId: string, file: StoredUpload, fields: PhotoFields) {
    try {
      return await this.db.transaction(async (tx) => {
        const job = await this.lockJob(tx, actor, jobId);
        this.checkCanChange(actor, job.phase);
        const count = await tx.$count(jobPhotos, eq(jobPhotos.jobId, jobId));
        if (count >= MAX_PHOTOS_PER_JOB) throw new WorkflowError(`A job has at most ${MAX_PHOTOS_PER_JOB} photos`);
        const location = fields.lat !== undefined && fields.lng !== undefined ? toPoint({ lat: fields.lat, lng: fields.lng }) : null;
        const [photo] = await tx
          .insert(jobPhotos)
          .values({
            jobId,
            storageKey: file.key,
            contentType: file.contentType,
            takenAt: fields.takenAt ? new Date(fields.takenAt) : null,
            location,
            uploadedById: actor.id,
          })
          .returning();
        return this.present(photo);
      });
    } catch (error) {
      await this.disk.delete(file.key).catch((e) => this.logger.warn(`Could not delete ${file.key}: ${e}`));
      throw error;
    }
  }

  /** The photo's storage key and type, if the actor may see the job. */
  async find(actor: Actor, jobId: string, photoId: string) {
    const [photo] = await this.db
      .select({ storageKey: jobPhotos.storageKey, contentType: jobPhotos.contentType })
      .from(jobPhotos)
      .innerJoin(jobs, eq(jobs.id, jobPhotos.jobId))
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .where(and(eq(jobPhotos.id, photoId), eq(jobPhotos.jobId, jobId), jobScope(actor)));
    if (!photo) throw new NotFoundException('Photo not found');
    return photo;
  }

  async remove(actor: Actor, jobId: string, photoId: string) {
    const key = await this.db.transaction(async (tx) => {
      const job = await this.lockJob(tx, actor, jobId);
      this.checkCanChange(actor, job.phase);
      const [photo] = await tx.select().from(jobPhotos).where(and(eq(jobPhotos.id, photoId), eq(jobPhotos.jobId, jobId)));
      if (!photo) throw new NotFoundException('Photo not found');
      if (!office(actor) && photo.uploadedById !== actor.id) throw new ForbiddenException('Only your own photos can be removed');
      await tx.delete(jobPhotos).where(eq(jobPhotos.id, photoId));
      return photo.storageKey;
    });
    // After the commit: a failed delete leaves an orphan file, never a photo without its file.
    await this.disk.delete(key).catch((e) => this.logger.warn(`Could not delete ${key}: ${e}`));
  }

  private async lockJob(tx: Tx, actor: Actor, jobId: string) {
    const [job] = await tx
      .select({ id: jobs.id, phase: jobStatuses.phase })
      .from(jobs)
      .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .where(and(eq(jobs.id, jobId), jobScope(actor)))
      .for('update', { of: jobs });
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }

  private checkCanChange(actor: Actor, phase: string) {
    if (office(actor)) {
      if (phase === 'INVOICED' || phase === 'CANCELLED') throw new WorkflowError('The photos of this job can no longer change');
    } else if (phase !== 'IN_PROGRESS') {
      throw new WorkflowError('Photos can be added while the job is in progress');
    }
  }

  private present(photo: typeof jobPhotos.$inferSelect) {
    const { storageKey: _key, ...rest } = withLatLng(photo);
    return { ...rest, url: `/api/jobs/${photo.jobId}/photos/${photo.id}` };
  }
}
