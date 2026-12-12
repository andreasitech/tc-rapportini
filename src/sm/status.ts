// Lettura dello stato delle macchine WorksManager: quanto è recente l'ultima trasmissione
// e quali macchine lavorano su una versione di design diversa da quella ufficiale del progetto.
// Condiviso tra l'estensione Macchine (tc-avanzamento) e l'app dei rapportini (copia).
import { statusLabel, type DeviceStatus, type SmProjectDesign } from "./api";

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
  id: string;
  name: string;
  /** versione di riferimento: quella del progetto WorksManager, o la più alta in uso se il progetto non risponde */
  official: string;
  officialFromProject: boolean;
  status?: string | null;
  versionComment?: string | null;
  lastModifiedBy?: string | null;
  lastModifiedAt?: string | null;
  devices: { label: string; v: string; outdated: boolean }[];
  mismatch: boolean;
}

export function designCheck(st: DeviceStatus[], project: SmProjectDesign[] = []): DesignCheck[] {
  const byId = new Map<string, DesignCheck>();
  const key = (id: string | undefined, name: string) => id || `name:${name}`;
  for (const d of project) {
    if (d.status && /DELETED/i.test(d.status)) continue;
    byId.set(key(d.id, d.name), {
      id: d.id, name: d.name, official: d.version == null ? "?" : String(d.version), officialFromProject: d.version != null,
      status: d.status, versionComment: d.versionComment, lastModifiedBy: d.lastModifiedBy, lastModifiedAt: d.lastModifiedAt,
      devices: [], mismatch: false,
    });
  }
  for (const s of st) for (const d of s.designs) {
    const k = byId.has(key(d.id, d.name)) ? key(d.id, d.name) : [...byId.keys()].find((x) => byId.get(x)!.name === d.name) ?? key(d.id, d.name);
    const c = byId.get(k) ?? { id: d.id, name: d.name, official: "?", officialFromProject: false, devices: [], mismatch: false };
    c.devices.push({ label: statusLabel(s), v: d.version == null ? "?" : String(d.version), outdated: false });
    byId.set(k, c);
  }
  for (const c of byId.values()) {
    if (!c.officialFromProject) {
      const vs = c.devices.map((x) => Number(x.v)).filter((n) => Number.isFinite(n));
      c.official = vs.length ? String(Math.max(...vs)) : "?";
    }
    for (const dv of c.devices) dv.outdated = c.official !== "?" && dv.v !== c.official;
    c.mismatch = c.devices.some((x) => x.outdated);
  }
  return [...byId.values()].sort((a, b) =>
    Number(b.mismatch) - Number(a.mismatch) || Number(b.devices.length > 0) - Number(a.devices.length > 0) || a.name.localeCompare(b.name, "it"));
}
