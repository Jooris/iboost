import type { MessageKey } from '../i18n/messages';

/** The effects a job type can have (Beheer → Lijsten), in the order the legend and the tooltips show them. */
export const EFFECTS = ['INSTALL', 'STICKER', 'REMOVE', 'SERVICE'] as const;

/** What a stop's colour says: one effect, several (MULTI), or none known (OTHER). */
export type StopEffect = (typeof EFFECTS)[number] | 'MULTI' | 'OTHER';

/**
 * The effects of a stop's jobs, each once and in legend order; a job whose type has no known effect counts as OTHER.
 */
export function effectsOf(effects: (string | undefined)[]): string[] {
  const set = new Set(effects.map((e) => (e && (EFFECTS as readonly string[]).includes(e) ? e : 'OTHER')));
  return [...EFFECTS, 'OTHER'].filter((e) => set.has(e));
}

/** The colour of a stop with these effects: the one effect, MULTI for more, OTHER for none. */
export function stopEffect(effects: string[]): StopEffect {
  if (effects.length > 1) return 'MULTI';
  return (effects[0] as StopEffect | undefined) ?? 'OTHER';
}

/** The CSS class that colours a stop; the legend uses the same ones. */
export const effectClass = (effect: StopEffect) => `eff-${effect.toLowerCase()}`;

export const effectLabel = (effect: StopEffect): MessageKey => `plan.legend.effect.${effect}`;

/**
 * The left stripe of a mixed stop: a band per effect in it, in the colours of the legend.
 * Set as --eff-stripe on the block (see .eff-multi in styles.css).
 */
export function multiStripe(effects: string[]): string {
  const step = 100 / effects.length;
  const bands = effects.map((e, i) => `var(--eff-${e.toLowerCase()}-line) ${i * step}% ${(i + 1) * step}%`);
  return `linear-gradient(to bottom, ${bands.join(', ')})`;
}
