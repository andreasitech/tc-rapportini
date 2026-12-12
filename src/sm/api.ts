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
  associatedMachineId?: string | null;
  /** link della risorsa: self, machine, designs, coordinates (forma { rel: { rel, href } }) */
  links?: Record<string, { rel?: string; href?: string; title?: string }> | { rel?: string; href?: string }[];
}
/** Dati della macchina su cui è montato il dispositivo (risorsa "machine", campi non documentati) */
export interface SmMachine { name: string | null; type: string | null; raw: unknown }
export interface SmCoordinates {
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
  if (lat === null || lon === null) return when || correction ? { deviceId, lat: NaN, lon: NaN, correctionSource: correction ?? null, lastReportedAt: when } : null;
  return {
    deviceId,
    lat, lon,
    ellipsoidalHeight: num(pick(inner, ["ellipsoidalHeight", "height", "elevation", "alt", "altitude", "h"]) ?? pick(r, ["ellipsoidalHeight", "height", "elevation"])),
    correctionSource: (pick(inner, ["correctionSource"]) ?? pick(r, ["correctionSource", "correction"])) as string | null ?? null,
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
    raw,
  };
}

export const sm = {
  accounts: () => all<{ id: string; name: string }>("/accounts"),
  projects: () => all<SmProject>("/projects"),
  accountDevices: (accountId: string) => all<SmDevice>(`/accounts/${enc(accountId)}/devices`),
  projectDevices: (projectId: string) => all<SmDevice>(`/projects/${enc(projectId)}/devices`),
  coordinates: async (deviceId: string, href?: string | null) => normalizeCoords(deviceId, await req<unknown>(href ?? `/devices/${enc(deviceId)}/coordinates`)),
  machine: async (href: string) => normalizeMachine(await req<unknown>(href)),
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
