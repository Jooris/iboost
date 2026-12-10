import { describe, expect, it } from 'vitest';
import { planPushText } from './plan-push.texts.js';

const changed = { published: false, added: 0, removed: 0, moved: 0 };

describe('planPushText', () => {
  it('counts what changed, naming the stops once', () => {
    // 2026-12-14 is a Monday.
    expect(planPushText('nl', '2026-12-14', { ...changed, added: 1, removed: 1 })).toEqual({ title: 'Planning gewijzigd', body: 'Maandag 14/12: 1 stop erbij, 1 eraf' });
    expect(planPushText('nl', '2026-12-14', { ...changed, moved: 3 })?.body).toBe('Maandag 14/12: 3 stops verschoven');
    expect(planPushText('fr', '2026-12-14', { ...changed, added: 2, moved: 2 })).toEqual({ title: 'Planning modifié', body: 'Lundi 14/12: 2 arrêts en plus, 2 déplacés' });
    expect(planPushText('en', '2026-12-14', { ...changed, removed: 1, moved: 1 })).toEqual({ title: 'Plan changed', body: 'Monday 14/12: 1 stop removed, 1 moved' });
  });

  it('says a published plan is ready', () => {
    const published = { ...changed, published: true, added: 1 };
    expect(planPushText('nl', '2026-12-14', published)).toEqual({ title: 'Nieuwe planning', body: 'Je planning voor maandag 14/12 staat klaar' });
    expect(planPushText('fr', '2026-12-14', published)?.body).toBe('Votre planning du lundi 14/12 est prêt');
    expect(planPushText('en', '2026-12-14', published)?.body).toBe('Your plan for Monday 14/12 is ready');
  });

  it('has nothing to say when the changes cancel out', () => {
    expect(planPushText('nl', '2026-12-14', changed)).toBeNull();
  });
});
