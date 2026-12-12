// Client dell'API Trimble Civil Site Management (BETA), costruito sulle guide pubbliche:
//   GET /accounts                                    account WorksManager
//   GET /accounts/{accountId}/devices                dispositivi dell'account
//   GET /devices/{deviceId}/coordinates              ultima posizione trasmessa
//   GET /projects                                    progetti WorksManager
//   GET /projects/{projectId}/devices                dispositivi del progetto
//   GET /projects/{projectId}/devices/{id}/designs   design assegnati al dispositivo
// Le risposte elencano gli elementi in "items" e i passi successivi in "links": la lettura è
// tollerante perché la forma esatta dei link e della paginazione non è nelle guide.
import { smToken } from "./auth";

export const SM_BASE = "https://cloud.api.trimble.com/site-management/v1";

export interface SmProject { id: string; name: string }
export interface SmDevice {
  id: string;
  name: string;
  appName?: string;
  appVersion?: string;
  osName?: string;
  operatorName?: string;
  osVersion?: string | null;
  batteryPercent?: number | null;
  powerSource?: string | null;
  internalTemp?: number | null;
  freeSpace?: number | null;
  totalRunTime?: number | null;
  totalAppTime?: number | null;
  totalAutomaticsTime?: number | null;
  licenseCodes?: string | null;
  connectedDevices?: { name?: string | null; serialNumber?: string | null; model?: string | null; location?: string | null }[] | null;
  associatedMachineId?: string | null;
  /** link della risorsa: self, machine, designs, coordinates (forma { rel: { rel, href } }) */
  links?: Record<string, { rel?: string; href?: string; title?: string }> | { rel?: string; href?: string }[];
}
/** Dati della macchina su cui è montato il dispositivo (risorsa "machine", campi non documentati) */
export interface SmMachine {
  name: string | null;
  type: string | null; // es. Excavator
  make?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  operator?: string | null;
  attachment?: string | null;
  raw: unknown;
}

/** Design del progetto WorksManager, nella versione più recente */
export interface SmProjectDesign {
  id: string;
  name: string;
  version: number | null;
  versionComment?: string | null;
  status?: string | null; // ACTIVE, ARCHIVED, DELETED, UNARCHIVED
  publishStatus?: string | null;
  designType?: string | null;
  lastModifiedBy?: string | null;
  lastModifiedAt?: string | null;
  assignedDevices?: { id?: string; name?: string }[];
}

export interface SmSurface { id: string; fileName?: string; type?: string; lastModifiedAt?: string }

export type ReportType = "passcountSummary" | "mdpSummary" | "cmvSummary" | "cutfillDetails";
export type ExportType = "veta" | "machine-passes" | "surface";

export interface PasscountSummary {
  percentEqualsTarget: number; percentGreaterThanTarget: number; percentLessThanTarget: number;
  totalAreaCoveredSqMeters: number;
  passCountTarget: { minPassCountMachineTarget: number; maxPassCountMachineTarget: number; targetVaries: boolean };
  lastContributingCellPassDate?: string;
}
export interface CompactionSummary {
  percentEqualsTarget: number; percentGreaterThanTarget: number; percentLessThanTarget: number;
  totalAreaCoveredSqMeters: number;
  minPercent: number; maxPercent: number;
  target: Record<string, unknown> | null;
}
/** Percentuali dell'area nelle 7 fasce di scavo/riporto, dallo scavo maggiore al riporto maggiore */
export interface CutfillDetails { percents: number[] }
export interface SmCoordinates {
  antennaType?: string | null;
  radioIntegrity?: number | null;
  deviceId: string;
  lat: number;
  lon: number;
  ellipsoidalHeight?: number | null;
  correctionSource?: string | null;
  lastReportedAt?: string | null;
}
export interface SmDesign { id: string; name: string; version?: number | string | null; href?: string }

type Link = { rel?: string; href?: string; name?: string; uri?: string };

/** Il link "successivo" di una pagina, qualunque sia la forma (array di oggetti o mappa rel → href) */
function nextLink(links: unknown): string | null {
  if (!links) return null;
  if (Array.isArray(links)) {
    const l = (links as Link[]).find((x) => /^next$/i.test(x.rel ?? x.name ?? ""));
    return l?.href ?? l?.uri ?? null;
  }
  const m = links as Record<string, unknown>;
  const n = m.next ?? m.Next;
  return typeof n === "string" ? n : (n as Link)?.href ?? null;
}

async function call(pathOrUrl: string, init: { method?: string; body?: unknown; accept?: string } = {}): Promise<Response> {
  const url = /^https?:/.test(pathOrUrl) ? pathOrUrl : `${SM_BASE}${pathOrUrl}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${await smToken()}`,
        Accept: init.accept ?? "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch (e) {
    if ((e as { needsLogin?: boolean }).needsLogin) throw e;
    throw new Error("il browser non riesce a raggiungere l'API di WorksManager (rete o permessi CORS dell'API)");
  }
  if (res.status === 401) throw Object.assign(new Error("accesso a WorksManager scaduto o non autorizzato"), { needsLogin: true });
  if (res.status === 403) throw new Error("l'API non è abilitata per l'account (beta su invito, WorksManager Pro, app creata nell'account abilitato)");
  if (res.status === 404 && init.method === "POST") throw Object.assign(new Error("il progetto non ha dati di produzione delle macchine nel periodo"), { noData: true });
  if (res.status === 422) throw new Error("troppi dati per l'esportazione: scegli un periodo più breve");
  if (!res.ok && res.status !== 202 && res.status !== 204) {
    const d = await res.json().catch(() => null) as { title?: string; detail?: string } | null;
    throw new Error(`WorksManager ${res.status}${d?.title ? `: ${d.title}` : ""}${d?.detail ? ` – ${d.detail}` : ""}`);
  }
  return res;
}

async function req<T>(pathOrUrl: string): Promise<T> {
  const url = /^https?:/.test(pathOrUrl) ? pathOrUrl : `${SM_BASE}${pathOrUrl}`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${await smToken()}`, Accept: "application/json" } });
  } catch (e) {
    if ((e as { needsLogin?: boolean }).needsLogin) throw e;
    // un errore di rete su questo dominio è quasi sempre un blocco CORS del browser
    throw new Error("il browser non riesce a raggiungere l'API di WorksManager (rete o permessi CORS dell'API)");
  }
  if (res.status === 401) throw Object.assign(new Error("accesso a WorksManager scaduto o non autorizzato"), { needsLogin: true });
  if (res.status === 403) throw new Error("l'account non ha accesso all'API (beta su invito, serve WorksManager Pro)");
  if (!res.ok) throw new Error(`WorksManager ${res.status} su ${url.replace(SM_BASE, "")}`);
  return res.json() as Promise<T>;
}

/** Tutte le pagine di una raccolta, seguendo i link "next" (al massimo 50 pagine) */
async function all<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let url: string | null = path;
  for (let i = 0; url && i < 50; i++) {
    const page: { items?: T[]; links?: unknown } | T[] = await req(url);
    if (Array.isArray(page)) { out.push(...page); break; }
    out.push(...(page.items ?? []));
    const next = nextLink(page.links);
    url = next && next !== url ? next : null;
  }
  return out;
}

const enc = encodeURIComponent;

/** "2026-12-11T15:37:58.0000000+00:00" → millisecondi a 3 cifre, leggibile da tutti i browser */
export const normDate = (v: unknown): string | null => {
  if (v === undefined || v === null || v === "") return null;
  const s = String(v).replace(/(\.\d{3})\d+/, "$1");
  return Number.isNaN(new Date(s).getTime()) ? null : s;
};

/** href di un link della risorsa, qualunque sia la forma (mappa o elenco) */
export function linkHref(links: SmDevice["links"], rel: string): string | null {
  if (!links) return null;
  if (Array.isArray(links)) return links.find((l) => l.rel === rel)?.href ?? null;
  return links[rel]?.href ?? null;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
let logged = 0;

/**
 * Le guide mostrano lat, lon, ellipsoidalHeight, lastReportedAt; si accettano anche le forme
 * più comuni (latitude/longitude, oggetti annidati, altri nomi per la data) e si registra in console
 * un esempio della risposta reale, per adattare la lettura ai dati veri.
 */
function normalizeCoords(deviceId: string, raw: unknown): SmCoordinates | null {
  if (logged++ < 2) console.info("[macchine] esempio di risposta coordinate", JSON.stringify(raw));
  const r = (raw ?? {}) as Record<string, unknown>;
  const inner = (r.coordinates ?? r.position ?? r.location ?? r.lastPosition ?? r.geo ?? r) as Record<string, unknown>;
  const pick = (o: Record<string, unknown>, keys: string[]) => { for (const k of keys) if (o?.[k] !== undefined && o[k] !== null) return o[k]; return undefined; };
  const lat = num(pick(inner, ["lat", "latitude", "Lat", "Latitude", "y"]) ?? pick(r, ["lat", "latitude"]));
  const lon = num(pick(inner, ["lon", "lng", "long", "longitude", "Lon", "Longitude", "x"]) ?? pick(r, ["lon", "lng", "longitude"]));
  const when = normDate(pick(r, ["lastReportedAt", "reportedAt", "lastReported", "timestamp", "time", "dateTime", "lastUpdated", "updatedAt"])
    ?? pick(inner, ["lastReportedAt", "reportedAt", "timestamp", "time"]));
  const correction = (pick(inner, ["correctionSource"]) ?? pick(r, ["correctionSource", "correction"])) as string | undefined;
  // l'API può non fornire latitudine e longitudine: si tiene comunque l'ultima trasmissione
  if (lat === null || lon === null) return when || correction ? { deviceId, lat: NaN, lon: NaN, correctionSource: correction ?? null, antennaType: (pick(r, ["antennaType"]) as string | undefined) ?? null, radioIntegrity: num(pick(r, ["radioIntegrity"])), lastReportedAt: when } : null;
  return {
    deviceId,
    lat, lon,
    ellipsoidalHeight: num(pick(inner, ["ellipsoidalHeight", "height", "elevation", "alt", "altitude", "h"]) ?? pick(r, ["ellipsoidalHeight", "height", "elevation"])),
    correctionSource: correction ?? null,
    antennaType: (pick(r, ["antennaType"]) as string | undefined) ?? null,
    radioIntegrity: num(pick(r, ["radioIntegrity"])),
    lastReportedAt: when,
  };
}

let loggedMachine = 0;
function normalizeMachine(raw: unknown): SmMachine {
  if (loggedMachine++ < 1) console.info("[macchine] esempio di risposta machine", JSON.stringify(raw));
  const r = (raw ?? {}) as Record<string, unknown>;
  const str = (...keys: string[]) => { for (const k of keys) { const v = r[k]; if (typeof v === "string" && v.trim()) return v.trim(); } return null; };
  const makeModel = [str("make", "manufacturer", "brand"), str("model")].filter(Boolean).join(" ");
  return {
    name: str("name", "displayName", "machineName", "assetName", "label") ?? (makeModel || null),
    type: str("type", "machineType", "category", "kind", "assetType"),
    make: str("make", "manufacturer", "brand"),
    model: str("model"),
    serialNumber: str("serialNumber"),
    operator: str("operator", "operatorName"),
    attachment: str("attachment"),
    raw,
  };
}

/** Alcune chiamate vogliono il GUID del progetto (l'ultima parte del TRN), altre il TRN intero */
export const projectGuid = (trn: string) => trn.split(":").pop() ?? trn;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Report ed export sono asincroni: la POST risponde 202 con il link "location"; quell'indirizzo
 * risponde 202 (con Retry-After) finché il risultato non è pronto, poi 200 (o 204 se non ci sono dati).
 */
async function startAndWait<T>(postPath: string, body: unknown, onWait?: (s: number) => void, maxMs = 180_000): Promise<{ data: T | null; url: string }> {
  const res = await call(postPath, { method: "POST", body });
  const receipt = await res.json().catch(() => ({})) as { links?: SmDevice["links"] };
  const url = res.headers.get("Location") ?? linkHref(receipt.links, "location");
  if (!url) throw new Error("WorksManager non ha indicato dove trovare il risultato");
  const t0 = Date.now();
  for (;;) {
    const r = await call(url);
    if (r.status === 200) return { data: (await r.json()) as T, url };
    if (r.status === 204) return { data: null, url };
    if (Date.now() - t0 > maxMs) throw new Error("WorksManager sta ancora elaborando: riprova tra qualche minuto");
    const wait = Math.min(15, Math.max(2, Number(r.headers.get("Retry-After")) || 3));
    onWait?.(Math.round((Date.now() - t0) / 1000));
    await sleep(wait * 1000);
  }
}

function compaction(raw: Record<string, unknown>, key: "mdp" | "cmv"): CompactionSummary {
  const n = (k: string) => Number(raw[k]) || 0;
  const K = key === "mdp" ? "Mdp" : "Cmv";
  return {
    percentEqualsTarget: n("percentEqualsTarget"), percentGreaterThanTarget: n("percentGreaterThanTarget"), percentLessThanTarget: n("percentLessThanTarget"),
    totalAreaCoveredSqMeters: n("totalAreaCoveredSqMeters"), minPercent: n(`min${K}Percent`), maxPercent: n(`max${K}Percent`),
    target: (raw[`${key}Target`] as Record<string, unknown>) ?? null,
  };
}

const REPORT_PATH: Record<ReportType, string> = {
  passcountSummary: "passcount/summary", mdpSummary: "mdp/summary", cmvSummary: "cmv/summary", cutfillDetails: "cutfill/details",
};
void REPORT_PATH; // il percorso del risultato arriva dal link "location"

export const sm = {
  accounts: () => all<{ id: string; name: string }>("/accounts"),
  projects: () => all<SmProject>("/projects"),
  accountDevices: (accountId: string) => all<SmDevice>(`/accounts/${enc(accountId)}/devices`),
  projectDevices: (projectId: string) => all<SmDevice>(`/projects/${enc(projectId)}/devices`),
  coordinates: async (deviceId: string, href?: string | null) => normalizeCoords(deviceId, await req<unknown>(href ?? `/devices/${enc(deviceId)}/coordinates`)),
  machine: async (href: string) => normalizeMachine(await req<unknown>(href)),
  projectMachines: async (projectTrn: string) => (await all<unknown>(`/projects/${enc(projectTrn)}/machines`)).map((m) => ({ ...normalizeMachine(m), id: (m as { id?: string }).id ?? "", associatedDeviceId: (m as { associatedDeviceId?: string }).associatedDeviceId ?? null })),
  projectDesigns: (projectTrn: string) => all<SmProjectDesign>(`/projects/${enc(projectGuid(projectTrn))}/designs`),
  designVersions: (projectTrn: string, designId: string) => all<{ version?: number; versionComment?: string; lastModifiedAt?: string; lastModifiedBy?: string }>(`/projects/${enc(projectGuid(projectTrn))}/designs/${enc(designId)}/versions`),
  surfaces: (projectTrn: string) => all<SmSurface>(`/projects/${enc(projectGuid(projectTrn))}/surfaces`),
  reportCatalog: (projectTrn: string) => req<{ items?: { type: ReportType; description?: string }[] }>(`/projects/${enc(projectGuid(projectTrn))}/reports`),
  exportCatalog: (projectTrn: string) => req<{ items?: { type: ExportType; description?: string }[] }>(`/projects/${enc(projectGuid(projectTrn))}/exports`),

  /** Report di produzione su un periodo (date ISO); null = nessun dato */
  async report(projectTrn: string, type: ReportType, opts: { start?: string; end?: string; surfaceId?: string }, onWait?: (s: number) => void) {
    const body = { type, ...(opts.start ? { start: opts.start } : {}), ...(opts.end ? { end: opts.end } : {}), ...(opts.surfaceId ? { surfaceId: opts.surfaceId } : {}) };
    try {
      const { data } = await startAndWait<Record<string, unknown>>(`/projects/${enc(projectGuid(projectTrn))}/reports`, body, onWait);
      if (!data) return null;
      if (type === "passcountSummary") return data as unknown as PasscountSummary;
      if (type === "mdpSummary") return compaction(data, "mdp");
      if (type === "cmvSummary") return compaction(data, "cmv");
      return { percents: Array.isArray(data.percents) ? (data.percents as number[]) : [] } as CutfillDetails;
    } catch (e) {
      if ((e as { noData?: boolean }).noData) return null;
      throw e;
    }
  },

  /** Esportazione su un periodo: avvia, attende e restituisce il file (zip) */
  async exportFile(projectTrn: string, type: ExportType, opts: { start?: string; end?: string; passes?: "all" | "last" }, onWait?: (s: number) => void): Promise<{ blob: Blob; name: string }> {
    const body = { type, units: "metric", coordinates: "ne", temperatureUnit: "c", ...(type === "machine-passes" ? { passes: opts.passes ?? "all" } : {}), ...(opts.start ? { start: opts.start } : {}), ...(opts.end ? { end: opts.end } : {}) };
    const { data, url } = await startAndWait<{ fileName?: string; links?: SmDevice["links"] }>(`/projects/${enc(projectGuid(projectTrn))}/exports`, body, onWait, 600_000);
    const fileUrl = linkHref(data?.links, "file") ?? `${url.replace(/\/$/, "")}/file`;
    const r = await call(fileUrl, { accept: "application/zip, application/octet-stream" });
    return { blob: await r.blob(), name: data?.fileName ?? `${type}.zip` };
  },
  designs: (projectId: string, deviceId: string, href?: string | null) => all<SmDesign>(href ?? `/projects/${enc(projectId)}/devices/${enc(deviceId)}/designs`),
};

/** Limita le richieste in parallelo */
export async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

/** Stato di ogni dispositivo di un progetto: posizione e design, letti in parallelo */
export interface DeviceStatus {
  device: SmDevice;
  machine: SmMachine | null;
  coords: SmCoordinates | null;
  designs: SmDesign[];
  error?: string;
}

export async function projectStatus(projectId: string, progress?: (done: number, total: number) => void): Promise<DeviceStatus[]> {
  const devices = await sm.projectDevices(projectId);
  if (devices[0]) console.info("[macchine] esempio di dispositivo", JSON.stringify(devices[0]));
  let done = 0;
  return pool(devices, 4, async (device) => {
    const machineHref = linkHref(device.links, "machine");
    const [c, d, m] = await Promise.allSettled([
      sm.coordinates(device.id, linkHref(device.links, "coordinates")),
      sm.designs(projectId, device.id, linkHref(device.links, "designs")),
      machineHref ? sm.machine(machineHref) : Promise.resolve(null),
    ]);
    progress?.(++done, devices.length);
    return {
      device,
      machine: m.status === "fulfilled" ? m.value : null,
      coords: c.status === "fulfilled" ? c.value : null,
      designs: d.status === "fulfilled" ? d.value : [],
      error: c.status === "rejected" ? (c.reason as Error).message : undefined,
    };
  });
}

/** Etichetta leggibile di un dispositivo: il nome (per le macchine di solito è la centralina, es. EC520-…) */
export const deviceLabel = (d: SmDevice) => d.name || d.id.split(":").pop() || d.id;

/** Nome da mostrare: quello della macchina se WorksManager lo fornisce, altrimenti quello del dispositivo */
export const statusLabel = (s: { device: SmDevice; machine?: SmMachine | null }) =>
  s.machine?.name && s.machine.name !== s.device.name ? s.machine.name : deviceLabel(s.device);
export const deviceKind = (d: SmDevice) => {
  const a = (d.appName ?? "").toLowerCase();
  return a.includes("earthworks") ? "Macchina (Earthworks)" : a.includes("roadworks") ? "Macchina (Roadworks)"
    : a.includes("groundworks") ? "Macchina (Groundworks)" : a.includes("marineworks") ? "Macchina (Marineworks)"
    : a.includes("siteworks") ? "Rover / tablet (Siteworks)" : d.appName || "Dispositivo";
};
