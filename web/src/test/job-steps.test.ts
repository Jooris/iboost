import { describe, expect, it } from 'vitest';
import { stepsWithPhotos } from '../pages/job-steps';

const step = (id: string, createdAt: string) => ({ id, fromStatusId: null, toStatusId: id, changedById: null, automatic: false, comment: null, createdAt });
const photo = (id: string, createdAt: string) => ({ id, url: `/p/${id}`, contentType: 'image/jpeg', takenAt: null, createdAt, uploadedById: 'u1' });

describe('stepsWithPhotos', () => {
  it('puts each photo under the status the job had when it was uploaded, newest step first', () => {
    const { steps, earlier } = stepsWithPhotos(
      [step('planned', '2026-12-10T09:41:00Z'), step('in-progress', '2026-12-10T10:35:00Z'), step('done', '2026-12-10T10:36:00Z')],
      [photo('b', '2026-12-10T10:35:40Z'), photo('a', '2026-12-10T10:35:20Z'), photo('late', '2026-12-10T11:00:00Z')],
    );
    expect(steps.map((s) => [s.id, s.photos.map((p) => p.id)])).toEqual([
      ['done', ['late']],
      ['in-progress', ['a', 'b']],
      ['planned', []],
    ]);
    expect(earlier).toEqual([]);
  });

  it('keeps photos from before the first status change apart', () => {
    const { steps, earlier } = stepsWithPhotos([step('planned', '2026-12-10T09:41:00Z')], [photo('a', '2026-12-10T09:00:00Z')]);
    expect(steps[0].photos).toEqual([]);
    expect(earlier.map((p) => p.id)).toEqual(['a']);
  });
});
