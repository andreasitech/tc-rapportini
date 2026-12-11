// Dove vivono i dati: nel progetto Trimble Connect (cartelle "Rapportini" e "Rapportini/Foto",
// cronoprogramma letto da "Cronoprogramma"), oppure nel browser in modalità demo.
// Chiamate alla Core API 2.0 come nell'SDK ufficiale trimble-connect-sdk.
import { accessToken } from "./auth";
import { isReport, planFromSnapshot, type Plan, type Report } from "./report";

export interface Project { id: string; name: string; origin: string; rootId?: string }

export interface Store {
  readonly demo: boolean;
  projects(): Promise<Project[]>;
  plan(p: Project): Promise<Plan | null>;
  reports(p: Project): Promise<Report[]>;
  saveReport(p: Project, r: Report): Promise<void>;
  uploadPhoto(p: Project, blob: Blob, name: string): Promise<string>; // id del file
  photoUrl(p: Project, fileId: string): Promise<string>;
  /** Salva il PDF del rapportino nella cartella Rapportini */
  savePdf(p: Project, date: string, blob: Blob): Promise<void>;
  /** Progetto WorksManager collegato al cantiere (salvato dall'estensione Macchine in "Macchine/") */
  wmLink(p: Project): Promise<{ wmProjectId: string; wmProjectName: string } | null>;
}

/** Contenuto di una foto già caricata, per inserirla nel PDF */
export async function photoBlob(store: Store, p: Project, fileId: string): Promise<Blob | null> {
  const url = await store.photoUrl(p, fileId);
  if (!url) return null;
  const res = await fetch(url);
  return res.ok ? res.blob() : null;
}

const MASTER = "https://app.connect.trimble.com/tc/api/2.0/";
const api = (origin: string, path: string) => `https:${origin.startsWith("//") ? origin : `//${origin}`}/tc/api/2.0/${path}`;

interface Item { id: string; name: string; type: string; modifiedOn?: string; createdOn?: string }

async function req<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const e = new Error(`${method} ${url.replace(/^https:\/\/[^/]+\/tc\/api\/2\.0\//, "").split("?")[0]} → ${res.status} ${text.slice(0, 160)}`) as Error & { status?: number };
    e.status = res.status;
    throw e;
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Limita le richieste in parallelo */
async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

const fileDate = (i: Item) => new Date(i.modifiedOn ?? i.createdOn ?? 0).getTime();

class TrimbleStore implements Store {
  readonly demo = false;
  private folders = new Map<string, string>();

  async projects(): Promise<Project[]> {
    const servers = await req<{ origin: string }[]>(`${MASTER}regions`);
    const lists = await Promise.all(servers.map((s) =>
      req<{ id: string; name: string; rootId?: string }[]>(api(s.origin, "projects?fullyLoaded=false"))
        .then((ps) => ps.map((p) => ({ id: p.id, name: p.name, rootId: p.rootId, origin: s.origin })))
        .catch(() => [] as Project[])));
    const seen = new Set<string>();
    return lists.flat().filter((p) => !seen.has(p.id) && seen.add(p.id)).sort((a, b) => a.name.localeCompare(b.name, "it"));
  }

  private async root(p: Project): Promise<string> {
    if (p.rootId) return p.rootId;
    const full = await req<{ rootId: string }>(api(p.origin, `projects/${p.id}`));
    return (p.rootId = full.rootId);
  }

  private items(p: Project, folderId: string) {
    return req<Item[]>(api(p.origin, `folders/${folderId}/items`));
  }

  /** Cartella figlia con quel nome; se create è true e manca, la crea */
  private async folder(p: Project, parentId: string, name: string, create: boolean): Promise<string | null> {
    const key = `${p.id}/${parentId}/${name}`;
    if (this.folders.has(key)) return this.folders.get(key)!;
    const found = (await this.items(p, parentId)).find((i) => i.type === "FOLDER" && i.name === name);
    if (found) { this.folders.set(key, found.id); return found.id; }
    if (!create) return null;
    const made = await req<Item>(api(p.origin, "folders"), "POST", { name, parentId });
    this.folders.set(key, made.id);
    return made.id;
  }

  private async download(p: Project, fileId: string): Promise<unknown> {
    const { url } = await req<{ url: string }>(api(p.origin, `files/fs/${fileId}/downloadurl`));
    const res = await fetch(url);
    if (!res.ok) throw new Error(`download → ${res.status}`);
    return res.json();
  }

  private async upload(p: Project, parentId: string, name: string, blob: Blob): Promise<Item> {
    const init = await req<{ uploadId: string; uploadURL: string }>(api(p.origin, "files/fs/initiate"), "POST", { parentId, parentType: "FOLDER", name });
    const put = await fetch(init.uploadURL, { method: "PUT", body: blob });
    if (!put.ok) throw new Error(`caricamento → ${put.status}`);
    return req<Item>(api(p.origin, "files/fs/commit"), "POST", { uploadId: init.uploadId });
  }

  async plan(p: Project): Promise<Plan | null> {
    const folder = await this.folder(p, await this.root(p), "Cronoprogramma", false);
    if (!folder) return null;
    const files = (await this.items(p, folder))
      .filter((i) => i.type === "FILE" && /^Cronoprogramma - .*\.json$/i.test(i.name))
      .sort((a, b) => fileDate(b) - fileDate(a));
    if (!files.length) return null;
    const name = files[0].name.replace(/^Cronoprogramma - /, "").replace(/\.json$/i, "");
    return planFromSnapshot(name, await this.download(p, files[0].id));
  }

  async reports(p: Project): Promise<Report[]> {
    const folder = await this.folder(p, await this.root(p), "Rapportini", false);
    if (!folder) return [];
    // i dati stanno in Rapportini/Dati; i primi rapportini erano direttamente in Rapportini
    const data = await this.folder(p, folder, "Dati", false);
    const all = [...await this.items(p, folder), ...(data ? await this.items(p, data) : [])];
    const files = all.filter((i) => i.type === "FILE" && /^Rapportino \d{4}-\d{2}-\d{2}.*\.json$/i.test(i.name));
    // per ogni data vale il file più recente (le correzioni possono creare file con suffisso)
    const latest = new Map<string, Item>();
    for (const f of files) {
      const d = f.name.slice(11, 21);
      const cur = latest.get(d);
      if (!cur || fileDate(f) > fileDate(cur)) latest.set(d, f);
    }
    const loaded = await pool([...latest.values()], 6, (f) => this.download(p, f.id).catch(() => null));
    return loaded.filter(isReport);
  }

  /** Carica un file; se Trimble Connect rifiuta lo stesso nome, aggiunge l'ora come suffisso */
  private async uploadNamed(p: Project, folder: string, base: string, ext: string, blob: Blob) {
    try {
      await this.upload(p, folder, `${base}.${ext}`, blob);
    } catch (e) {
      if ((e as { status?: number }).status !== 409) throw e;
      const t = new Date().toTimeString().slice(0, 5).replace(":", "");
      await this.upload(p, folder, `${base} ${t}.${ext}`, blob);
    }
  }

  async saveReport(p: Project, r: Report): Promise<void> {
    const base = (await this.folder(p, await this.root(p), "Rapportini", true))!;
    const folder = (await this.folder(p, base, "Dati", true))!;
    await this.uploadNamed(p, folder, `Rapportino ${r.date}`, "json", new Blob([JSON.stringify(r, null, 1)], { type: "application/json" }));
  }

  async wmLink(p: Project) {
    const folder = await this.folder(p, await this.root(p), "Macchine", false);
    if (!folder) return null;
    const files = (await this.items(p, folder)).filter((i) => i.type === "FILE" && i.name.startsWith("Collegamento WorksManager"))
      .sort((a, b) => fileDate(b) - fileDate(a));
    if (!files.length) return null;
    const d = (await this.download(p, files[0].id)) as { app?: string; wmProjectId?: string; wmProjectName?: string };
    return d?.app === "tc-macchine" && d.wmProjectId ? { wmProjectId: d.wmProjectId, wmProjectName: d.wmProjectName ?? "" } : null;
  }

  async savePdf(p: Project, date: string, blob: Blob): Promise<void> {
    const folder = (await this.folder(p, await this.root(p), "Rapportini", true))!;
    await this.uploadNamed(p, folder, `Rapportino ${date}`, "pdf", blob);
  }

  async uploadPhoto(p: Project, blob: Blob, name: string): Promise<string> {
    const base = (await this.folder(p, await this.root(p), "Rapportini", true))!;
    const folder = (await this.folder(p, base, "Foto", true))!;
    return (await this.upload(p, folder, name, blob)).id;
  }

  async photoUrl(p: Project, fileId: string): Promise<string> {
    return (await req<{ url: string }>(api(p.origin, `files/fs/${fileId}/downloadurl`))).url;
  }
}

// ---------- demo ----------

class DemoStore implements Store {
  readonly demo = true;
  private key = "tc-rapportini-demo";
  private photos = new Map<string, string>();
  private all(): Report[] {
    try { return JSON.parse(localStorage.getItem(this.key) ?? "[]"); } catch { return []; }
  }
  async projects() {
    return [{ id: "demo", name: "Cantiere di esempio – Via Roma 12", origin: "demo" }];
  }
  async plan(): Promise<Plan> {
    // stesso schema dell'estensione Cronoprogramma, edificio di esempio
    const start = new Date();
    start.setDate(start.getDate() - 20);
    const acts: Plan["activities"] = [];
    const add = (id: string, label: string, storey: string, group: string, unit: string, qty: number, from: number, days: number) => {
      const s = new Date(start); s.setDate(s.getDate() + from);
      const e = new Date(s); e.setDate(e.getDate() + days);
      acts.push({ id, label, storey, group, unit, qty, start: s.toISOString(), end: e.toISOString() });
    };
    add("fondazioni@Edificio", "Fondazioni", "Edificio", "Strutture", "m³", 156, 0, 15);
    add("solai@Interrato", "Solai – Interrato", "Interrato", "Strutture", "m²", 440, 14, 10);
    add("pilastri@Interrato", "Pilastri – Interrato", "Interrato", "Strutture", "m³", 10.8, 24, 3);
    add("setti@Interrato", "Setti e muri portanti – Interrato", "Interrato", "Strutture", "m³", 25.2, 24, 5);
    add("travi@Interrato", "Travi – Interrato", "Interrato", "Strutture", "m³", 18, 29, 4);
    add("solai@Piano terra", "Solai – Piano terra", "Piano terra", "Strutture", "m²", 440, 33, 10);
    add("impianti@Interrato", "Impianti – Interrato", "Interrato", "Impianti", "m", 540, 36, 20);
    add("pilastri@Piano terra", "Pilastri – Piano terra", "Piano terra", "Strutture", "m³", 10.8, 46, 3);
    return { name: "Baseline contratto (demo)", activities: acts };
  }
  async reports() { return this.all(); }
  async saveReport(_p: Project, r: Report) {
    const list = this.all().filter((x) => x.date !== r.date);
    list.push(r);
    // le miniature non si salvano nel browser per non riempire lo spazio
    try { localStorage.setItem(this.key, JSON.stringify(list.map((x) => ({ ...x, photos: x.photos.map(({ thumb: _t, ...ph }) => ph) })))); }
    catch { throw new Error("spazio del browser esaurito"); }
  }
  async uploadPhoto(_p: Project, blob: Blob) {
    const id = `demo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.photos.set(id, URL.createObjectURL(blob));
    return id;
  }
  async photoUrl(_p: Project, fileId: string) { return this.photos.get(fileId) ?? ""; }
  async wmLink() { return { wmProjectId: "demo", wmProjectName: "Lottizzazione Via Roma (demo)" }; }
  async savePdf(_p: Project, date: string, blob: Blob) {
    // in demo il PDF si scarica sul dispositivo
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Rapportino ${date}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
}

export const makeStore = (demo: boolean): Store => (demo ? new DemoStore() : new TrimbleStore());
