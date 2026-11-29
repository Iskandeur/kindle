/**
 * Calculs purs autour des réveils programmés (self-scheduling, voir docs/self-scheduling.md).
 * Aucune I/O ici — tout est testable sans base ni horloge système (on passe `now` en paramètre).
 */

/** Les unités reconnues, par écriture exacte (insensible à la casse). Rien d'autre n'est accepté. */
const UNIT_MS: Record<string, number> = {};
for (const [ms, mots] of [
  [1_000, ["s", "sec", "secs", "seconde", "secondes", "second", "seconds"]],
  [60_000, ["m", "min", "mins", "minute", "minutes"]],
  [3_600_000, ["h", "hr", "hrs", "heure", "heures", "hour", "hours"]],
  [86_400_000, ["d", "j", "jour", "jours", "day", "days"]],
] as const) {
  for (const mot of mots) UNIT_MS[mot] = ms;
}

/**
 * Parse une durée humaine en millisecondes.
 * Accepte des combinaisons d'« entier + unité » : "2h", "30m", "1d", "90s", "1h30m", "1h 30m",
 * et les unités en toutes lettres de `UNIT_MS` ("30min", "2 heures", "3 jours").
 * Lève sur tout le reste : décimal ("1.5h"), signe ("-2h"), nombre orphelin ("2h30"), unité inconnue
 * ("2 semaines", "500ms"), durée nulle ("0h") ou démesurée. Avant, ces entrées étaient lues de travers
 * sans erreur ("1.5h" valait 5 h).
 */
export function parseDuration(input: string): number {
  const invalide = (): Error => new Error(`Durée invalide : "${input}" (ex: "2h", "30m", "1h30m" ; entiers seulement).`);
  const morceau = /\s*(\d+)\s*([a-zé]+)/iy;
  let ms = 0;
  let pos = 0;
  let m: RegExpExecArray | null;
  morceau.lastIndex = 0;
  while ((m = morceau.exec(input)) !== null) {
    const unite = UNIT_MS[m[2].toLowerCase()];
    if (unite === undefined) throw invalide();
    ms += Number(m[1]) * unite;
    pos = morceau.lastIndex;
  }
  if (pos === 0 || input.slice(pos).trim() !== "") throw invalide();
  if (!Number.isSafeInteger(ms) || ms <= 0) throw invalide();
  return ms;
}

export interface WakeWhen {
  in?: string; // durée relative, ex "2h"
  at?: string; // timestamp absolu ISO 8601
}

/** Calcule l'échéance epoch (ms) d'un réveil. */
export function computeDueAt(when: WakeWhen, now: number = Date.now()): number {
  if (when.at) {
    const t = Date.parse(when.at);
    if (Number.isNaN(t)) throw new Error(`--at invalide : "${when.at}" (attendu ISO 8601).`);
    return t;
  }
  if (when.in) return now + parseDuration(when.in);
  throw new Error("schedule-wake : fournis --in <durée>, --at <ISO> ou --every <durée>.");
}

/**
 * Prochaine échéance d'un réveil récurrent. PUR. Robuste au downtime : si on a raté plusieurs
 * créneaux (daemon arrêté), on saute directement au prochain créneau FUTUR (pas de rafale de
 * rattrapage). `recurrenceMs` doit être > 0.
 */
export function nextOccurrence(dueAt: number, recurrenceMs: number, now: number = Date.now()): number {
  let next = dueAt + recurrenceMs;
  if (next <= now) {
    const missed = Math.ceil((now - dueAt) / recurrenceMs);
    next = dueAt + missed * recurrenceMs;
    if (next <= now) next += recurrenceMs;
  }
  return next;
}
