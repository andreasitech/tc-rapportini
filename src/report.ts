// Il rapportino giornaliero di cantiere e il cronoprogramma da cui prende le lavorazioni.

export type Status = "bozza" | "inviato" | "approvato";

export interface CrewRow { company: string; people: number; hours: number; note: string }
export interface EquipRow {
  name: string;
  hours: number | null;
  /** presente se il mezzo è stato importato da WorksManager */
  wm?: { deviceId: string; kind: string; lastReportedAt: string | null };
}
export interface WorkRow {
  activityId: string; // id dell'attività del cronoprogramma ("" = lavorazione fuori programma)
  label: string;
  unit: string;
  qty: number | null; // quantità eseguita oggi
  percent: number | null; // in alternativa: avanzamento complessivo stimato a fine giornata (%)
  note: string;
}
export interface IssueRow { cause: string; hoursLost: number; note: string }
export interface PhotoRef { fileId: string; name: string; caption: string; thumb?: string }

export interface Report {
  app: "tc-rapportini";
  format: 1;
  date: string; // yyyy-mm-dd
  status: Status;
  author: string;
  weather: { condition: string; tMin: number | null; tMax: number | null; workable: boolean; note: string };
  crews: CrewRow[];
  equipment: EquipRow[];
  works: WorkRow[];
  issues: IssueRow[];
  notes: string;
  photos: PhotoRef[];
  scheduleVersion: string; // versione del cronoprogramma da cui vengono le lavorazioni
  savedAt: string;
  sentAt?: string;
  approvedBy?: string;
  approvedAt?: string;
}

export const WEATHER = ["Sereno", "Poco nuvoloso", "Nuvoloso", "Pioggia debole", "Pioggia forte", "Temporale", "Neve", "Nebbia", "Vento forte"];
export const CAUSES = ["Meteo avverso", "Ritardo forniture", "Mancanza manodopera", "Guasto mezzi", "Attesa approvazioni / disegni", "Varianti", "Interferenze con altre imprese", "Sicurezza", "Altro"];

export function emptyReport(date: string, author: string, scheduleVersion: string): Report {
  return {
    app: "tc-rapportini", format: 1, date, status: "bozza", author,
    weather: { condition: "", tMin: null, tMax: null, workable: true, note: "" },
    crews: [], equipment: [], works: [], issues: [], notes: "", photos: [],
    scheduleVersion, savedAt: "",
  };
}

export function isReport(x: unknown): x is Report {
  const r = x as Report;
  return !!r && r.app === "tc-rapportini" && r.format === 1 && typeof r.date === "string";
}

/** Attività del cronoprogramma salvato (formato dell'estensione Cronoprogramma) */
export interface PlanActivity {
  id: string;
  label: string;
  storey: string;
  group: string;
  unit: string;
  qty: number;
  start: string; // ISO
  end: string; // ISO
}

export interface Plan {
  name: string;
  activities: PlanActivity[];
}

export function planFromSnapshot(name: string, snap: unknown): Plan | null {
  const s = snap as { app?: string; schedule?: { activities?: PlanActivity[] } };
  if (s?.app !== "tc-cronoprogramma" || !Array.isArray(s.schedule?.activities)) return null;
  return {
    name,
    activities: s.schedule!.activities!.map((a) => ({
      id: a.id, label: a.label, storey: a.storey, group: a.group, unit: a.unit, qty: a.qty, start: a.start, end: a.end,
    })),
  };
}

/** Quantità già eseguite per attività, sommando i rapportini precedenti alla data indicata */
export function doneBefore(reports: Report[], date: string): Map<string, { qty: number; percent: number | null }> {
  const out = new Map<string, { qty: number; percent: number | null }>();
  for (const r of [...reports].sort((a, b) => a.date.localeCompare(b.date))) {
    if (r.date >= date) continue;
    for (const w of r.works) {
      if (!w.activityId) continue;
      const cur = out.get(w.activityId) ?? { qty: 0, percent: null };
      if (typeof w.qty === "number") cur.qty += w.qty;
      if (typeof w.percent === "number") cur.percent = w.percent;
      out.set(w.activityId, cur);
    }
  }
  return out;
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
