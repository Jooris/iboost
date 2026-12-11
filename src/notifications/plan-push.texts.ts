import type { Actor } from '../auth/actor.js';

type Locale = Actor['locale'];

/** What happened to one day plan since the last notification about it. */
export interface PlanPushSummary {
  /** The plan was published: the installer gets it for the first time (or again). */
  published: boolean;
  added: number;
  removed: number;
  moved: number;
}

const TEXTS: Record<
  Locale,
  {
    changedTitle: string;
    publishedTitle: string;
    published: (day: string) => string;
    /** The first count names the stops; the others follow it ("1 stop erbij, 1 eraf"). */
    added: (n: number, first: boolean) => string;
    removed: (n: number, first: boolean) => string;
    moved: (n: number, first: boolean) => string;
  }
> = {
  nl: {
    changedTitle: 'Planning gewijzigd',
    publishedTitle: 'Nieuwe planning',
    published: (day) => `Je planning voor ${day} staat klaar`,
    added: (n, first) => `${n} ${first ? (n === 1 ? 'stop ' : 'stops ') : ''}erbij`,
    removed: (n, first) => `${n} ${first ? (n === 1 ? 'stop ' : 'stops ') : ''}eraf`,
    moved: (n, first) => `${n} ${first ? (n === 1 ? 'stop ' : 'stops ') : ''}verschoven`,
  },
  fr: {
    changedTitle: 'Planning modifié',
    publishedTitle: 'Nouveau planning',
    published: (day) => `Votre planning du ${day} est prêt`,
    added: (n, first) => `${n} ${first ? (n === 1 ? 'arrêt ' : 'arrêts ') : ''}en plus`,
    removed: (n, first) => `${n} ${first ? (n === 1 ? 'arrêt ' : 'arrêts ') : ''}en moins`,
    moved: (n, first) => `${n} ${first ? (n === 1 ? 'arrêt ' : 'arrêts ') : ''}${n === 1 ? 'déplacé' : 'déplacés'}`,
  },
  en: {
    changedTitle: 'Plan changed',
    publishedTitle: 'New plan',
    published: (day) => `Your plan for ${day} is ready`,
    added: (n, first) => `${n} ${first ? (n === 1 ? 'stop ' : 'stops ') : ''}added`,
    removed: (n, first) => `${n} ${first ? (n === 1 ? 'stop ' : 'stops ') : ''}removed`,
    moved: (n, first) => `${n} ${first ? (n === 1 ? 'stop ' : 'stops ') : ''}moved`,
  },
};

const LANGUAGE_TAG: Record<Locale, string> = { nl: 'nl-BE', fr: 'fr-BE', en: 'en-GB' };

/** "maandag 14/12" (as the language writes it inside a sentence). */
function dayName(locale: Locale, date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const weekday = new Intl.DateTimeFormat(LANGUAGE_TAG[locale], { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, day)));
  return `${weekday} ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
}

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

/**
 * Title and text of the notification about one day plan, in the installer's language: "Planning
 * gewijzigd" + "Maandag 14/12: 1 stop erbij, 1 eraf", or "Nieuwe planning" + "Je planning voor
 * maandag 14/12 staat klaar". Null when there is nothing to tell.
 */
export function planPushText(locale: Locale, date: string, summary: PlanPushSummary): { title: string; body: string } | null {
  const t = TEXTS[locale];
  const day = dayName(locale, date);
  if (summary.published) return { title: t.publishedTitle, body: t.published(day) };
  const counts = (['added', 'removed', 'moved'] as const).filter((kind) => summary[kind] > 0);
  if (counts.length === 0) return null;
  const parts = counts.map((kind, i) => t[kind](summary[kind], i === 0));
  return { title: t.changedTitle, body: `${capitalize(day)}: ${parts.join(', ')}` };
}

const CLOSED_TEXTS: Record<Locale, { title: (name: string) => string; open: (n: number) => string; allDone: string; review: (day: string) => string }> = {
  nl: {
    title: (name) => `${name} sloot de werkdag af`,
    open: (n) => `${n} ${n === 1 ? 'taak' : 'taken'} niet af, terug bij in te plannen.`,
    allDone: 'Alles is af.',
    review: (day) => `Bekijk de planning van ${day}.`,
  },
  fr: {
    title: (name) => `${name} a clôturé sa journée`,
    open: (n) => `${n} ${n === 1 ? 'tâche non terminée, remise' : 'tâches non terminées, remises'} à planifier.`,
    allDone: 'Tout est terminé.',
    review: (day) => `Vérifiez le planning du ${day}.`,
  },
  en: {
    title: (name) => `${name} closed the working day`,
    open: (n) => `${n} ${n === 1 ? 'job' : 'jobs'} not done, back to be planned.`,
    allDone: 'Everything is done.',
    review: (day) => `Review the plan for ${day}.`,
  },
};

/**
 * For the planner, when an installer closed their day: "Jan Peeters sloot de werkdag af" + "2 taken
 * niet af, terug bij in te plannen. Bekijk de planning van dinsdag 15/12."
 */
export function dayClosedPushText(locale: Locale, installerName: string, openCount: number, reviewDate: string): { title: string; body: string } {
  const t = CLOSED_TEXTS[locale];
  return { title: t.title(installerName), body: `${openCount > 0 ? t.open(openCount) : t.allDone} ${t.review(dayName(locale, reviewDate))}` };
}
