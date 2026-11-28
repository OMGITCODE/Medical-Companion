import { addDaysYmd, ymdInZone } from "@/lib/schedule/time";

/** A dose counts as missed this long after its time (or after its snooze ends). */
export const MISSED_GRACE_MS = 30 * 60 * 1000;

export type DoseStatusT = "PENDING" | "TAKEN" | "MISSED" | "SNOOZED";

export type DoseLike = {
  medicationId: string;
  scheduledAt: Date;
  status: DoseStatusT;
  snoozedUntil: Date | null;
};

/** The time after which an untaken dose becomes MISSED. */
export function missedAfter(d: Pick<DoseLike, "scheduledAt" | "status" | "snoozedUntil">): Date {
  const base = d.status === "SNOOZED" && d.snoozedUntil ? d.snoozedUntil : d.scheduledAt;
  return new Date(base.getTime() + MISSED_GRACE_MS);
}

/** Status as it should be shown now, even if the missed-dose job hasn't run yet. */
export function effectiveStatus(d: DoseLike, now: Date): DoseStatusT {
  if ((d.status === "PENDING" || d.status === "SNOOZED") && missedAfter(d) <= now) return "MISSED";
  return d.status;
}

export type DayAdherence = {
  date: string;
  taken: number;
  missed: number;
  /** Still to come (or within the 30-minute grace period). */
  pending: number;
  /** taken / (taken + missed), 0–100, or null if nothing was due yet. */
  percent: number | null;
};

export type AdherenceReport = {
  range: number;
  timezone: string;
  days: DayAdherence[];
  overall: { taken: number; missed: number; pending: number; percent: number | null };
  byMedication: Record<string, { taken: number; missed: number; percent: number | null }>;
};

function pct(taken: number, missed: number): number | null {
  return taken + missed === 0 ? null : Math.round((100 * taken) / (taken + missed));
}

/** Per-day and per-medicine adherence for the last `range` local days (ending today). */
export function computeAdherence(doses: DoseLike[], now: Date, timeZone: string, range: number): AdherenceReport {
  const today = ymdInZone(now, timeZone);
  const days = new Map<string, DayAdherence>();
  for (let i = range - 1; i >= 0; i--) {
    const date = addDaysYmd(today, -i);
    days.set(date, { date, taken: 0, missed: 0, pending: 0, percent: null });
  }
  const byMed: AdherenceReport["byMedication"] = {};

  for (const d of doses) {
    const day = days.get(ymdInZone(d.scheduledAt, timeZone));
    if (!day) continue;
    const status = effectiveStatus(d, now);
    const med = (byMed[d.medicationId] ??= { taken: 0, missed: 0, percent: null });
    if (status === "TAKEN") {
      day.taken += 1;
      med.taken += 1;
    } else if (status === "MISSED") {
      day.missed += 1;
      med.missed += 1;
    } else {
      day.pending += 1;
    }
  }

  const list = [...days.values()].map((d) => ({ ...d, percent: pct(d.taken, d.missed) }));
  for (const m of Object.values(byMed)) m.percent = pct(m.taken, m.missed);
  const taken = list.reduce((s, d) => s + d.taken, 0);
  const missed = list.reduce((s, d) => s + d.missed, 0);
  const pending = list.reduce((s, d) => s + d.pending, 0);
  return { range, timezone: timeZone, days: list, overall: { taken, missed, pending, percent: pct(taken, missed) }, byMedication: byMed };
}

/** Should a refill alert fire? (Only when the count is known and at/below the threshold.) */
export function needsRefill(pillsRemaining: number | null, refillThreshold: number): boolean {
  return pillsRemaining !== null && pillsRemaining <= refillThreshold;
}

// ---------------------------------------------------------------------------
// Alert / push wording (profile language)
// ---------------------------------------------------------------------------

export function missedDoseMessage(
  lang: string,
  profileName: string,
  med: { name: string; strength: string },
  time: string,
): string {
  return lang === "hi"
    ? `${profileName} ने ${time} बजे की ${med.name} ${med.strength} नहीं ली।`
    : `${profileName} missed ${med.name} ${med.strength} at ${time}.`;
}

export function refillMessage(
  lang: string,
  med: { name: string; strength: string },
  pillsRemaining: number,
): string {
  if (lang === "hi") {
    return pillsRemaining === 0
      ? `${med.name} ${med.strength} खत्म हो गई है। कृपया दोबारा मँगवाएँ।`
      : `${med.name} ${med.strength} कम बची है (${pillsRemaining} बची)। कृपया दोबारा मँगवाएँ।`;
  }
  return pillsRemaining === 0
    ? `${med.name} ${med.strength} has run out. Please arrange a refill.`
    : `${med.name} ${med.strength} is running low (${pillsRemaining} left). Please arrange a refill.`;
}
