// Lettura dello stato delle macchine WorksManager: quanto è recente l'ultima trasmissione
// e se lo stesso design è caricato in versioni diverse su dispositivi diversi.
import { deviceLabel, type DeviceStatus } from "./api";

export const minutesAgo = (iso?: string | null) => (iso ? (Date.now() - new Date(iso).getTime()) / 60000 : Infinity);
export const isToday = (iso?: string | null) => !!iso && new Date(iso).toDateString() === new Date().toDateString();

export type Freshness = "fresh" | "today" | "old" | "none";
export function freshness(iso?: string | null): Freshness {
  if (!iso) return "none";
  return minutesAgo(iso) <= 60 ? "fresh" : isToday(iso) ? "today" : "old";
}

export function relTime(iso?: string | null): string {
  if (!iso) return "mai";
  const m = minutesAgo(iso);
  const hhmm = new Date(iso).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  if (m < 1) return "adesso";
  if (m < 60) return `${Math.round(m)} min fa`;
  if (isToday(iso)) return `oggi alle ${hhmm}`;
  const d = Math.round(m / 1440);
  return d <= 1 ? `ieri alle ${hhmm}` : `${d} giorni fa (${new Date(iso).toLocaleDateString("it-IT")})`;
}

export interface DesignCheck {
  name: string;
  latest: string;
  versions: { v: string; devices: string[] }[];
  mismatch: boolean;
}

export function designCheck(st: DeviceStatus[]): DesignCheck[] {
  const byName = new Map<string, Map<string, string[]>>();
  for (const s of st) for (const d of s.designs) {
    const v = d.version == null ? "?" : String(d.version);
    const m = byName.get(d.name) ?? new Map<string, string[]>();
    m.set(v, [...(m.get(v) ?? []), deviceLabel(s.device)]);
    byName.set(d.name, m);
  }
  return [...byName].map(([name, versions]) => {
    const vs = [...versions.keys()].sort((a, b) => (Number(b) || 0) - (Number(a) || 0));
    return { name, latest: vs[0], versions: vs.map((v) => ({ v, devices: versions.get(v)! })), mismatch: vs.length > 1 };
  }).sort((a, b) => Number(b.mismatch) - Number(a.mismatch) || a.name.localeCompare(b.name, "it"));
}
