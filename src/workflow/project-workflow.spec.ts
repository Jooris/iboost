import { describe, expect, it } from 'vitest';
import {
  planAddAdvertisement,
  planJobPhaseChange,
  planMarkSigned,
  planRemoveAdvertisement,
  planRequestClose,
  planServiceRequest,
  WorkflowError,
  type AdvertisementSnapshot,
  type JobSnapshot,
  type ProjectSnapshot,
} from './project-workflow.js';

const project = (over: Partial<ProjectSnapshot> = {}): ProjectSnapshot => ({
  id: 'p1',
  phase: 'OPEN',
  urgencyId: 'u-normal',
  ...over,
});

const ad = (id: string, over: Partial<AdvertisementSnapshot> = {}): AdvertisementSnapshot => ({
  id,
  phase: 'ACTIVE',
  urgencyId: 'u-normal',
  stickerApplicable: true,
  hasSignedSticker: false,
  ...over,
});

const job = (id: string, advertisementId: string, over: Partial<JobSnapshot> = {}): JobSnapshot => ({
  id,
  advertisementId,
  jobTypeId: 'jt-install',
  effect: 'INSTALL',
  phase: 'ACCEPTED',
  ...over,
});

const repairType = { id: 'jt-repair', effect: 'SERVICE' as const, customerRequestable: true };

describe('planAddAdvertisement', () => {
  it('defaults the urgency to the project', () => {
    expect(planAddAdvertisement(project({ urgencyId: 'u-high' }))).toEqual({
      urgencyId: 'u-high',
      job: { jobTypeId: null, effect: 'INSTALL', urgencyId: 'u-high' },
    });
  });

  it('keeps an explicit urgency', () => {
    expect(planAddAdvertisement(project(), 'u-urgent').urgencyId).toBe('u-urgent');
  });

  it('is refused once the project is no longer open', () => {
    expect(() => planAddAdvertisement(project({ phase: 'SIGNED' }))).toThrow(WorkflowError);
  });
});

describe('planServiceRequest', () => {
  it('creates a job of the requested type', () => {
    const plan = planServiceRequest(project(), ad('a1'), [], repairType, 'Blown over');
    expect(plan.createJobs).toEqual([
      { advertisementId: 'a1', jobTypeId: 'jt-repair', effect: 'SERVICE', urgencyId: 'u-normal', description: 'Blown over' },
    ]);
  });

  it('refuses a type customers may not request', () => {
    expect(() =>
      planServiceRequest(project(), ad('a1'), [], { ...repairType, customerRequestable: false }, 'x'),
    ).toThrow(/cannot be requested/);
  });

  it('refuses a second open request of the same type', () => {
    const jobs = [job('j1', 'a1', { jobTypeId: 'jt-repair', effect: 'SERVICE', phase: 'PLANNED' })];
    expect(() => planServiceRequest(project(), ad('a1'), jobs, repairType, 'again')).toThrow(/already open/);
  });

  it('allows another request type next to an open one', () => {
    const jobs = [job('j1', 'a1', { jobTypeId: 'jt-change', effect: 'SERVICE', phase: 'PLANNED' })];
    expect(planServiceRequest(project(), ad('a1'), jobs, repairType, 'x').createJobs).toHaveLength(1);
  });

  it('refuses work on an advertisement not on site or being removed', () => {
    expect(() => planServiceRequest(project(), ad('a1', { phase: 'REQUESTED' }), [], repairType, 'x')).toThrow(
      WorkflowError,
    );
    const jobs = [job('j1', 'a1', { effect: 'REMOVE', phase: 'REQUESTED' })];
    expect(() => planServiceRequest(project(), ad('a1'), jobs, repairType, 'x')).toThrow(/being removed/);
  });
});

describe('planRemoveAdvertisement', () => {
  it('creates a remove job for an active advertisement and cancels pending work', () => {
    const jobs = [job('j1', 'a1', { effect: 'SERVICE', phase: 'PLANNED' })];
    const plan = planRemoveAdvertisement(project(), ad('a1'), jobs);
    expect(plan.cancelJobIds).toEqual(['j1']);
    expect(plan.createJobs).toEqual([
      { advertisementId: 'a1', jobTypeId: null, effect: 'REMOVE', urgencyId: 'u-normal', dependsOnJobId: undefined },
    ]);
  });

  it('cancels an advertisement whose install has not started', () => {
    const jobs = [job('j1', 'a1', { phase: 'PLANNED' })];
    const plan = planRemoveAdvertisement(project(), ad('a1', { phase: 'REQUESTED' }), jobs);
    expect(plan.cancelJobIds).toEqual(['j1']);
    expect(plan.createJobs).toEqual([]);
    expect(plan.advertisementChanges).toEqual([{ id: 'a1', phase: 'CANCELLED' }]);
  });

  it('removes after an install that is in progress', () => {
    const jobs = [job('j1', 'a1', { phase: 'IN_PROGRESS' })];
    const plan = planRemoveAdvertisement(project(), ad('a1', { phase: 'REQUESTED' }), jobs);
    expect(plan.cancelJobIds).toEqual([]);
    expect(plan.createJobs[0]).toMatchObject({ effect: 'REMOVE', dependsOnJobId: 'j1' });
  });

  it('refuses a second removal', () => {
    const jobs = [job('j1', 'a1', { effect: 'REMOVE', phase: 'REQUESTED' })];
    expect(() => planRemoveAdvertisement(project(), ad('a1'), jobs)).toThrow(/already requested/);
  });
});

describe('planMarkSigned', () => {
  it('stickers advertisements whose type takes a sticker', () => {
    const ads = [
      ad('a1'),
      ad('a2', { stickerApplicable: false }),
      ad('a3', { hasSignedSticker: true }),
      ad('a4', { phase: 'REMOVED' }),
    ];
    const plan = planMarkSigned(project(), ads, []);
    expect(plan.projectPhase).toBe('SIGNED');
    expect(plan.createJobs).toEqual([
      { advertisementId: 'a1', jobTypeId: null, effect: 'STICKER', urgencyId: 'u-normal', dependsOnJobId: undefined },
    ]);
  });

  it('makes the sticker wait for a pending install', () => {
    const jobs = [job('j1', 'a1', { phase: 'REQUESTED' })];
    const plan = planMarkSigned(project(), [ad('a1', { phase: 'REQUESTED' })], jobs);
    expect(plan.createJobs[0]).toMatchObject({ effect: 'STICKER', dependsOnJobId: 'j1' });
  });

  it('skips advertisements already being stickered or removed', () => {
    const jobs = [
      job('j1', 'a1', { effect: 'STICKER', phase: 'REQUESTED' }),
      job('j2', 'a2', { effect: 'REMOVE', phase: 'PLANNED' }),
    ];
    expect(planMarkSigned(project(), [ad('a1'), ad('a2')], jobs).createJobs).toEqual([]);
  });

  it('is refused unless the project is open', () => {
    expect(() => planMarkSigned(project({ phase: 'SIGNED' }), [], [])).toThrow(WorkflowError);
  });
});

describe('planRequestClose', () => {
  it('removes every advertisement on site and cancels the rest', () => {
    const ads = [ad('a1'), ad('a2', { phase: 'REQUESTED' }), ad('a3', { phase: 'REMOVED' })];
    const jobs = [
      job('j1', 'a1', { effect: 'STICKER', phase: 'REQUESTED' }),
      job('j2', 'a2', { phase: 'PLANNED' }),
    ];
    const plan = planRequestClose(project({ phase: 'SIGNED', urgencyId: 'u-high' }), ads, jobs);
    expect(plan.projectPhase).toBe('CLOSING');
    expect(plan.cancelJobIds.sort()).toEqual(['j1', 'j2']);
    expect(plan.createJobs).toEqual([
      { advertisementId: 'a1', jobTypeId: null, effect: 'REMOVE', urgencyId: 'u-high', dependsOnJobId: undefined },
    ]);
    expect(plan.advertisementChanges).toEqual([{ id: 'a2', phase: 'CANCELLED' }]);
  });

  it('keeps a removal that was already requested', () => {
    const jobs = [job('j1', 'a1', { effect: 'REMOVE', phase: 'PLANNED' })];
    const plan = planRequestClose(project(), [ad('a1')], jobs);
    expect(plan.cancelJobIds).toEqual([]);
    expect(plan.createJobs).toEqual([]);
    expect(plan.projectPhase).toBe('CLOSING');
  });

  it('closes at once when nothing is on site', () => {
    const plan = planRequestClose(project(), [ad('a1', { phase: 'REQUESTED' })], [job('j1', 'a1', { phase: 'REQUESTED' })]);
    expect(plan.projectPhase).toBe('CLOSED');
  });

  it('is refused for a project already closing', () => {
    expect(() => planRequestClose(project({ phase: 'CLOSING' }), [], [])).toThrow(WorkflowError);
  });
});

describe('planJobPhaseChange', () => {
  it('puts an installed advertisement on site when the work is done', () => {
    const j = job('j1', 'a1', { phase: 'IN_PROGRESS' });
    const plan = planJobPhaseChange(project(), j, 'WORK_DONE', [ad('a1', { phase: 'REQUESTED' })], [j]);
    expect(plan.advertisementChanges).toEqual([{ id: 'a1', phase: 'ACTIVE' }]);
    expect(plan.projectPhase).toBeUndefined();
  });

  it('applies no effect on review steps (validated, approved, rejected)', () => {
    const j = job('j1', 'a1', { phase: 'WORK_DONE' });
    for (const to of ['WORK_DONE', 'ACCEPTED', 'REQUESTED'] as const) {
      expect(planJobPhaseChange(project(), j, to, [ad('a1')], [j]).advertisementChanges).toEqual([]);
    }
  });

  it('records the sticker', () => {
    const j = job('j1', 'a1', { effect: 'STICKER', phase: 'IN_PROGRESS' });
    expect(planJobPhaseChange(project({ phase: 'SIGNED' }), j, 'WORK_DONE', [ad('a1')], [j]).advertisementChanges).toEqual([
      { id: 'a1', hasSignedSticker: true },
    ]);
  });

  it('cancels the advertisement when its only install is cancelled', () => {
    const j = job('j1', 'a1', { phase: 'PLANNED' });
    const plan = planJobPhaseChange(project(), j, 'CANCELLED', [ad('a1', { phase: 'REQUESTED' })], [j]);
    expect(plan.advertisementChanges).toEqual([{ id: 'a1', phase: 'CANCELLED' }]);
  });

  it('closes a closing project after the last removal', () => {
    const r1 = job('r1', 'a1', { effect: 'REMOVE', phase: 'IN_PROGRESS' });
    const r2 = job('r2', 'a2', { effect: 'REMOVE', phase: 'WORK_DONE' });
    const ads = [ad('a1'), ad('a2', { phase: 'REMOVED' })];
    expect(planJobPhaseChange(project({ phase: 'CLOSING' }), r1, 'WORK_DONE', ads, [r1, r2]).projectPhase).toBe('CLOSED');
  });

  it('keeps a closing project open while removals remain', () => {
    const r1 = job('r1', 'a1', { effect: 'REMOVE', phase: 'IN_PROGRESS' });
    const r2 = job('r2', 'a2', { effect: 'REMOVE', phase: 'PLANNED' });
    expect(
      planJobPhaseChange(project({ phase: 'CLOSING' }), r1, 'WORK_DONE', [ad('a1'), ad('a2')], [r1, r2]).projectPhase,
    ).toBeUndefined();
  });

  it('does not close when an install finishes before its removal', () => {
    const install = job('i1', 'a1', { phase: 'IN_PROGRESS' });
    const remove = job('r1', 'a1', { effect: 'REMOVE', phase: 'REQUESTED' });
    const ads = [ad('a1', { phase: 'REQUESTED' })];
    expect(
      planJobPhaseChange(project({ phase: 'CLOSING' }), install, 'WORK_DONE', ads, [install, remove]).projectPhase,
    ).toBeUndefined();
  });
});
