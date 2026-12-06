import { describe, expect, it } from 'vitest';
import { checkTransition, type StatusTransition } from './transitions.js';

const transitions: StatusTransition[] = [
  { fromStatusId: 'in-progress', toStatusId: 'finished', allowedRoles: ['INSTALLER'], requiresPhoto: true, requiresComment: false },
  { fromStatusId: 'validated', toStatusId: 'rejected', allowedRoles: ['IMMO_AGENT'], requiresPhoto: false, requiresComment: true },
];

describe('checkTransition', () => {
  it('allows a configured transition for an allowed role', () => {
    expect(
      checkTransition(transitions, { fromStatusId: 'in-progress', toStatusId: 'finished', role: 'INSTALLER', hasPhoto: true }),
    ).toBe(transitions[0]);
  });

  it('refuses a transition that is not configured', () => {
    expect(() =>
      checkTransition(transitions, { fromStatusId: 'finished', toStatusId: 'in-progress', role: 'ADMIN', hasPhoto: true }),
    ).toThrow(/not allowed/);
  });

  it('refuses another role', () => {
    expect(() =>
      checkTransition(transitions, { fromStatusId: 'in-progress', toStatusId: 'finished', role: 'PLANNER', hasPhoto: true }),
    ).toThrow(/role/);
  });

  it('requires a photo or comment when configured', () => {
    expect(() =>
      checkTransition(transitions, { fromStatusId: 'in-progress', toStatusId: 'finished', role: 'INSTALLER', hasPhoto: false }),
    ).toThrow(/photo/);
    expect(() =>
      checkTransition(transitions, {
        fromStatusId: 'validated',
        toStatusId: 'rejected',
        role: 'IMMO_AGENT',
        hasPhoto: false,
        comment: '  ',
      }),
    ).toThrow(/comment/);
  });
});
