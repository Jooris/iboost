import type { JobDetail } from '../api/types';

type Step = JobDetail['history'][number];
type Photo = JobDetail['photos'][number];

/**
 * A job's status changes, newest first, each with the photos uploaded while it was the job's
 * status (from that change until the next). Photos uploaded before the first change are in
 * `earlier`.
 */
export function stepsWithPhotos(history: Step[], photos: Photo[]): { steps: (Step & { photos: Photo[] })[]; earlier: Photo[] } {
  const at = (s: string) => new Date(s).getTime();
  const steps = [...history].sort((a, b) => at(a.createdAt) - at(b.createdAt)).map((h) => ({ ...h, photos: [] as Photo[] }));
  const earlier: Photo[] = [];
  for (const photo of [...photos].sort((a, b) => at(a.createdAt) - at(b.createdAt))) {
    const step = steps.findLast((s) => at(s.createdAt) <= at(photo.createdAt));
    (step ? step.photos : earlier).push(photo);
  }
  return { steps: steps.reverse(), earlier };
}
