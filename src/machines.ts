// Schermata "Macchine" dell'app: le macchine WorksManager del cantiere viste dal telefono.
// Stessi dati dell'estensione Macchine in Trimble Connect; la mappa si carica solo qui.
import { smConfigured, smLoggedIn, smLoginRedirect } from "./sm/auth";
import { deviceKind, deviceLabel, projectStatus, sm, statusLabel, type DeviceStatus, type SmProjectDesign } from "./sm/api";
import { demoProjectDesigns, demoStatus } from "./sm/demo";
import { designCheck, freshness, isToday, minutesAgo, relTime } from "./sm/status";
import type { Project, Store } from "./store";
import type * as Leaflet from "leaflet";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

let L: typeof Leaflet | null = null;
let map: Leaflet.Map | null = null;
let layer: Leaflet.LayerGroup | null = null;
let status: DeviceStatus[] = [];
let projectDesigns: SmProjectDesign[] = [];
let timer: number | undefined;

export const PENDING_MACHINES = "tc-rapportini-machines-pending";

function note(text: string, kind: "" | "error" = "") {
  const n = $("m-msg");
  n.textContent = text;
  n.className = `msg ${kind}`;
}

/** Apre la schermata e carica i dati; si aggiorna da sola ogni 2 minuti finché resta aperta */
export async function openMachines(store: Store, project: Project) {
  $("m-project").textContent = project.name;
  $("m-refresh").onclick = () => load(store, project);
  await load(store, project);
  clearInterval(timer);
  timer = window.setInterval(() => { if (!$("screen-machines").hidden) load(store, project); else clearInterval(timer); }, 2 * 60 * 1000);
}

async function load(store: Store, project: Project) {
  const body = $("m-body");
  if (!store.demo && !smConfigured()) {
    body.hidden = true;
    note("Il collegamento a WorksManager non è ancora configurato: serve l'accesso alla beta dell'API Civil Site Management.");
    return;
  }
  if (!store.demo && !smLoggedIn()) {
    body.hidden = true;
    note("");
    $("m-login").hidden = false;
    $("m-login").onclick = async () => {
      try { sessionStorage.setItem(PENDING_MACHINES, "1"); } catch { /* ignora */ }
      await smLoginRedirect();
    };
    return;
  }
  $("m-login").hidden = true;
  note("Lettura delle macchine…");
  try {
    const link = await store.wmLink(project);
    if (!link) {
      body.hidden = true;
      note("Questo cantiere non è ancora collegato a un progetto WorksManager. Il collegamento si fa una volta dall'estensione «Macchine» in Trimble Connect, dal computer.");
      return;
    }
    $("m-link").textContent = `WorksManager: ${link.wmProjectName}`;
    if (store.demo) { status = demoStatus(); projectDesigns = demoProjectDesigns(); }
    else {
      [status, projectDesigns] = await Promise.all([
        projectStatus(link.wmProjectId, (d, t) => note(`Lettura delle macchine… ${d} di ${t}`)),
        sm.projectDesigns(link.wmProjectId).catch(() => [] as SmProjectDesign[]),
      ]);
    }
    body.hidden = false;
    render();
    note(`Aggiornato alle ${new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}${store.demo ? " · dati di esempio" : ""}`);
  } catch (e) {
    console.error(e);
    if ((e as { needsLogin?: boolean }).needsLogin) {
      $("m-login").hidden = false;
      body.hidden = true;
      note("Accesso a WorksManager scaduto: accedi di nuovo.", "error");
    } else note(`WorksManager: ${(e as Error).message}`, "error");
  }
}

function render() {
  const st = [...status].sort((a, b) => minutesAgo(a.coords?.lastReportedAt) - minutesAgo(b.coords?.lastReportedAt));
  const today = st.filter((s) => isToday(s.coords?.lastReportedAt)).length;
  const fresh = st.filter((s) => freshness(s.coords?.lastReportedAt) === "fresh").length;
  const silent = st.filter((s) => minutesAgo(s.coords?.lastReportedAt) > 1440).length;
  const designs = designCheck(st, projectDesigns);
  const bad = designs.filter((d) => d.mismatch);

  $("m-kpis").innerHTML = [
    ["Attive oggi", `${today}/${st.length}`, `${fresh} nell'ultima ora`, today ? "good" : ""],
    ["Senza segnale", String(silent), "da più di un giorno", silent ? "warn" : "good"],
    ["Design", bad.length ? `${bad.length} da allineare` : "allineati", bad.length ? "versioni diverse in uso" : "stessa versione ovunque", bad.length ? "bad" : "good"],
  ].map(([l, v, s, k]) => `<div class="mkpi ${k}"><span>${l}</span><strong>${v}</strong><small>${s}</small></div>`).join("");

  $("m-designs").innerHTML = bad.length ? bad.map((d) => `
    <div class="mdesign">
      <strong>⚠ ${esc(d.name)}</strong>
      ${d.devices.filter((x) => x.outdated).map((x) => `<p>${esc(x.label)} su <b>v${esc(x.v)}</b>: la versione ${d.officialFromProject ? "ufficiale" : "più recente"} è v${esc(d.official)}</p>`).join("")}
      ${d.versionComment ? `<p class="small">Ultima modifica: «${esc(d.versionComment)}»</p>` : ""}
    </div>`).join("") : "";
  $("m-designs").hidden = !bad.length;

  $("m-list").innerHTML = st.map((s) => {
    const f = freshness(s.coords?.lastReportedAt);
    return `<li data-dev="${esc(s.device.id)}">
      <i class="pin ${f}"></i>
      <div><strong>${esc(statusLabel(s))}</strong>${statusLabel(s) !== deviceLabel(s.device) ? `<small>${esc(deviceLabel(s.device))}</small>` : ""}
        <small>${esc(s.machine?.type ?? deviceKind(s.device))}${s.machine?.make || s.machine?.model ? ` · ${esc([s.machine?.make, s.machine?.model].filter(Boolean).join(" "))}` : ""}</small>
        ${s.machine?.operator ? `<small>Operatore: ${esc(s.machine.operator)}</small>` : ""}
        <small class="${f === "old" || f === "none" ? "warn" : ""}">Ultima trasmissione: ${relTime(s.coords?.lastReportedAt)}</small>
        ${s.designs.length ? `<small>Design: ${s.designs.map((d) => {
          const off = projectDesigns.find((p) => p.id === d.id)?.version;
          const old = off != null && d.version != null && String(off) !== String(d.version);
          return `${esc(d.name)} <span class="${old ? "bad" : ""}">v${esc(d.version ?? "?")}${old ? ` (ufficiale v${esc(off)})` : ""}</span>`;
        }).join(", ")}</small>` : ""}
      </div>
    </li>`;
  }).join("") || `<li class="muted">Nessun dispositivo nel progetto WorksManager.</li>`;
  $("m-list").onclick = (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-dev]")?.dataset.dev;
    const s = status.find((x) => x.device.id === id);
    if (s?.coords && Number.isFinite(s.coords.lat) && map) { map.setView([s.coords.lat, s.coords.lon], 18); $("m-map").scrollIntoView({ behavior: "smooth", block: "center" }); }
  };
  void renderMap(st);
}

async function renderMap(st: DeviceStatus[]) {
  const withPos = st.filter((s) => s.coords && Number.isFinite(s.coords.lat) && Number.isFinite(s.coords.lon));
  $("m-map").hidden = !withPos.length;
  $("m-legend").hidden = !withPos.length;
  $("m-nomap").hidden = !!withPos.length || !st.length;
  if (!withPos.length) return;
  if (!L) {
    const mod = await import("leaflet");
    await import("leaflet/dist/leaflet.css");
    L = (mod as unknown as { default: typeof Leaflet }).default ?? (mod as unknown as typeof Leaflet);
  }
  if (!map) {
    map = L.map("m-map", { zoomControl: true });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 20, maxNativeZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>',
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
  }
  layer!.clearLayers();
  const pts: [number, number][] = [];
  for (const s of st) {
    const c = s.coords;
    if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lon)) continue;
    L.marker([c.lat, c.lon], {
      icon: L.divIcon({ className: "", html: `<div class="map-pin ${freshness(c.lastReportedAt)}"><span>${esc(statusLabel(s))}</span></div>`, iconSize: [0, 0] }),
    }).bindPopup(`<strong>${esc(statusLabel(s))}</strong><br>${relTime(c.lastReportedAt)}`).addTo(layer!);
    pts.push([c.lat, c.lon]);
  }
  if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.3), { maxZoom: 18 });
  else map.setView([42.5, 12.5], 5);
  setTimeout(() => map?.invalidateSize(), 60);
}
