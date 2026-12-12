import "./style.css";
import { completeLogin, isDemo, isLoggedIn, login, logout, userName } from "./auth";
import { CAUSES, WEATHER, doneBefore, emptyReport, today, type Plan, type PlanActivity, type Report } from "./report";
import { makeStore, photoBlob, type Project } from "./store";
import { smConfigured, smLoggedIn, smLoginRedirect } from "./sm/auth";
import { deviceKind, deviceLabel, projectStatus, statusLabel } from "./sm/api";
import { demoStatus } from "./sm/demo";
import { PENDING_MACHINES, openMachines } from "./machines";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const nf = (v: number, d = 1) => v.toLocaleString("it-IT", { maximumFractionDigits: d });

const store = makeStore(isDemo());
let project: Project | null = null;
let plan: Plan | null = null;
let reports: Report[] = [];
let report: Report | null = null;
let me = "";

// ---------- schermate ----------
function show(id: "login" | "projects" | "day" | "machines") {
  for (const s of ["login", "projects", "day", "machines"]) $(`screen-${s}`).hidden = s !== id;
  window.scrollTo(0, 0);
}
let toastTimer: number | undefined;
/** Messaggio in cima alla pagina e, ben visibile, sopra i pulsanti in basso */
function msg(text: string, kind: "" | "ok" | "error" = "") {
  const m = $("msg");
  m.textContent = text;
  m.className = `msg ${kind}`;
  const t = $("toast");
  clearTimeout(toastTimer);
  t.textContent = text;
  t.className = `toast ${kind}`;
  t.hidden = !text;
  if (text && !text.endsWith("…")) toastTimer = window.setTimeout(() => (t.hidden = true), kind === "error" ? 9000 : 4000);
}

// ---------- bozza locale: nulla si perde se il telefono si spegne ----------
const draftKey = () => `tc-rapportini-draft:${project?.id}:${report?.date}`;
function keepDraft() {
  if (!report || report.status !== "bozza") return;
  try { localStorage.setItem(draftKey(), JSON.stringify({ ...report, photos: report.photos.map(({ thumb: _t, ...p }) => p) })); } catch { /* ignora */ }
}
function readDraft(date: string): Report | null {
  try { return JSON.parse(localStorage.getItem(`tc-rapportini-draft:${project?.id}:${date}`) ?? "null"); } catch { return null; }
}
function dropDraft() {
  try { localStorage.removeItem(draftKey()); } catch { /* ignora */ }
}

// ---------- progetti ----------
async function openProjects() {
  show("projects");
  const list = $("project-list");
  list.innerHTML = `<li class="muted">Caricamento dei progetti…</li>`;
  try {
    const ps = await store.projects();
    const render = () => {
      const q = $<HTMLInputElement>("project-search").value.toLowerCase();
      list.innerHTML = ps.filter((p) => p.name.toLowerCase().includes(q))
        .map((p) => `<li><button type="button" data-project="${esc(p.id)}">${esc(p.name)}</button></li>`).join("")
        || `<li class="muted">Nessun progetto trovato.</li>`;
    };
    render();
    $("project-search").oninput = render;
    list.onclick = (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>("[data-project]")?.dataset.project;
      const p = ps.find((x) => x.id === id);
      if (p) openProject(p);
    };
  } catch (e) {
    list.innerHTML = `<li class="error">Errore: ${esc((e as Error).message)}</li>`;
  }
}

async function openProject(p: Project) {
  project = p;
  try { localStorage.setItem("tc-rapportini-project", JSON.stringify(p)); } catch { /* ignora */ }
  show("day");
  $("change-project").textContent = p.name;
  $("report").innerHTML = "";
  $("actions").innerHTML = "";
  msg("Caricamento del cronoprogramma e dei rapportini…");
  try {
    [plan, reports] = await Promise.all([store.plan(p).catch((e) => { console.warn(e); return null; }), store.reports(p)]);
    msg(plan ? "" : "Nessun cronoprogramma salvato nel progetto: puoi comunque registrare lavorazioni fuori programma.");
    let pending: string | null = null;
    try { pending = sessionStorage.getItem("tc-rapportini-wm-pending"); sessionStorage.removeItem("tc-rapportini-wm-pending"); } catch { /* ignora */ }
    openDate(pending || $<HTMLInputElement>("date").value || today());
    if (pending && smLoggedIn()) void importFromWorksManager();
    let machinesPending = false;
    try { machinesPending = sessionStorage.getItem(PENDING_MACHINES) === "1"; sessionStorage.removeItem(PENDING_MACHINES); } catch { /* ignora */ }
    if (machinesPending) { show("machines"); void openMachines(store, p); }
  } catch (e) {
    msg(`Errore: ${(e as Error).message}`, "error");
  }
}

// ---------- giorno ----------
function openDate(date: string) {
  $<HTMLInputElement>("date").value = date;
  const saved = reports.find((r) => r.date === date);
  const draft = readDraft(date);
  // la bozza locale vince solo se è più recente di quella salvata e quella salvata è ancora una bozza
  report = draft && (!saved || (saved.status === "bozza" && draft.savedAt >= saved.savedAt)) ? draft
    : saved ? structuredClone(saved)
    : emptyReport(date, me, plan?.name ?? "");
  if (!saved && !draft) prefillFromPrevious(report);
  renderStrip();
  renderReport();
}

/** Un rapportino nuovo parte dalle imprese e dai mezzi del giorno lavorativo precedente */
function prefillFromPrevious(r: Report) {
  const prev = [...reports].filter((x) => x.date < r.date).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!prev) return;
  r.crews = prev.crews.map((c) => ({ ...c, note: "" }));
  r.equipment = prev.equipment.map((m) => ({ ...m }));
}

function shiftDate(days: number) {
  const d = new Date(`${$<HTMLInputElement>("date").value}T12:00:00`);
  d.setDate(d.getDate() + days);
  openDate(d.toISOString().slice(0, 10));
}

function renderStrip() {
  const cur = report!.date;
  const base = new Date(`${cur}T12:00:00`);
  const cells: string[] = [];
  for (let i = -6; i <= 0; i++) {
    const d = new Date(base);
    d.setDate(d.getDate() + i);
    const iso = d.toISOString().slice(0, 10);
    const r = reports.find((x) => x.date === iso);
    const st = r?.status ?? (readDraft(iso) ? "locale" : "");
    cells.push(`<button type="button" data-date="${iso}" class="day ${iso === cur ? "current" : ""} ${st}">` +
      `<span>${d.toLocaleDateString("it-IT", { weekday: "short" })}</span><strong>${d.getDate()}</strong><i></i></button>`);
  }
  $("days-strip").innerHTML = cells.join("");
}

// ---------- rapportino ----------
const ro = () => report!.status !== "bozza";
const dis = () => (ro() ? " disabled" : "");
const companies = () => [...new Set(reports.flatMap((r) => r.crews.map((c) => c.company)).filter(Boolean))];
const machines = () => [...new Set(reports.flatMap((r) => r.equipment.map((m) => m.name)).filter(Boolean))];

function section(title: string, body: string, extra = "", id = "") {
  return `<section class="card"${id ? ` data-sec="${id}"` : ""}><h2>${title}${extra}</h2>${body}</section>`;
}

function renderReport() {
  const r = report!;
  const badge = $("status-badge");
  badge.textContent = r.status === "bozza" ? (reports.some((x) => x.date === r.date) ? "Bozza" : "Nuovo") : r.status === "inviato" ? "Inviato" : "Approvato";
  badge.className = `badge ${r.status}`;

  const weather = section("Meteo",
    `<div class="chips">${WEATHER.map((w) => `<button type="button" class="chip ${r.weather.condition === w ? "on" : ""}" data-weather="${esc(w)}"${dis()}>${w}</button>`).join("")}</div>
     <div class="row2">
       <label>Min °C <input type="number" inputmode="decimal" data-bind="weather.tMin" data-type="number" value="${r.weather.tMin ?? ""}"${dis()} /></label>
       <label>Max °C <input type="number" inputmode="decimal" data-bind="weather.tMax" data-type="number" value="${r.weather.tMax ?? ""}"${dis()} /></label>
     </div>
     <label class="switch"><input type="checkbox" data-bind="weather.workable" data-type="bool" ${r.weather.workable ? "checked" : ""}${dis()} /> Giornata lavorabile</label>`, "", "weather");

  const crews = section("Maestranze",
    `${r.crews.map((c, i) => `
      <div class="line">
        <input list="dl-companies" placeholder="Impresa" data-bind="crews.${i}.company" value="${esc(c.company)}"${dis()} />
        <div class="row3">
          <label>Persone <input type="number" inputmode="numeric" min="0" data-bind="crews.${i}.people" data-type="number" value="${c.people}"${dis()} /></label>
          <label>Ore/pers. <input type="number" inputmode="decimal" min="0" step="0.5" data-bind="crews.${i}.hours" data-type="number" value="${c.hours}"${dis()} /></label>
          ${ro() ? "" : `<button type="button" class="ghost del" data-del="crews.${i}" aria-label="Rimuovi">✕</button>`}
        </div>
      </div>`).join("")}
     ${ro() ? "" : `<button type="button" class="secondary block" data-add="crews">+ Impresa</button>`}
     <datalist id="dl-companies">${companies().map((c) => `<option value="${esc(c)}">`).join("")}</datalist>`,
    `<span class="total" id="crew-total"></span>`, "crews");

  const equip = section("Mezzi",
    `${r.equipment.map((m, i) => `
      <div class="line">
        ${m.wm ? `<p class="small wm-tag">WorksManager · ${esc(m.wm.kind)}${m.wm.lastReportedAt ? ` · ultima trasmissione ${new Date(m.wm.lastReportedAt).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}` : ""}</p>` : ""}
        <div class="row3">
          <input list="dl-machines" placeholder="Mezzo (es. gru, autobetoniera)" data-bind="equipment.${i}.name" value="${esc(m.name)}"${dis()} />
          <label>Ore <input type="number" inputmode="decimal" min="0" step="0.5" data-bind="equipment.${i}.hours" data-type="number" value="${m.hours ?? ""}" placeholder="${m.wm ? "da inserire" : ""}"${dis()} /></label>
          ${ro() ? "" : `<button type="button" class="ghost del" data-del="equipment.${i}" aria-label="Rimuovi">✕</button>`}
        </div>
      </div>`).join("")}
     ${ro() ? "" : `<div class="row2 eq-actions"><button type="button" class="secondary" data-add="equipment">+ Mezzo</button><button type="button" class="secondary" id="wm-import" title="Aggiunge le macchine WorksManager che hanno trasmesso in questa data">Da WorksManager</button></div>`}
     <datalist id="dl-machines">${machines().map((c) => `<option value="${esc(c)}">`).join("")}</datalist>`);

  const before = doneBefore(reports, r.date);
  const works = section("Lavorazioni eseguite",
    `${r.works.map((w, i) => {
      const a = plan?.activities.find((x) => x.id === w.activityId);
      const prev = before.get(w.activityId);
      const doneQty = (prev?.qty ?? 0) + (w.qty ?? 0);
      const info = a
        ? `Previste ${nf(a.qty)} ${esc(a.unit)} · ${new Date(a.start).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" })}–${new Date(a.end).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" })}` +
          (prev?.qty ? ` · già fatte ${nf(prev.qty)}` : "") + (prev?.percent != null ? ` · ultimo avanz. ${prev.percent}%` : "")
        : "Fuori programma";
      const pct = a && a.qty > 0 && w.qty != null ? Math.min(999, Math.round((doneQty / a.qty) * 100)) : null;
      return `
      <div class="line work">
        <div class="work-head"><strong>${esc(w.label)}</strong>${ro() ? "" : `<button type="button" class="ghost del" data-del="works.${i}" aria-label="Rimuovi">✕</button>`}</div>
        ${a ? "" : `<input placeholder="Descrizione lavorazione" data-bind="works.${i}.label" value="${esc(w.label)}"${dis()} />`}
        <p class="small muted">${info}</p>
        <div class="row2">
          <label>Fatto oggi <span class="unit-in"><input type="number" inputmode="decimal" min="0" step="any" data-bind="works.${i}.qty" data-type="number" value="${w.qty ?? ""}"${dis()} /> ${esc(w.unit || "")}</span></label>
          <label>oppure avanz. totale <span class="unit-in"><input type="number" inputmode="numeric" min="0" max="100" data-bind="works.${i}.percent" data-type="number" value="${w.percent ?? ""}"${dis()} /> %</span></label>
        </div>
        ${pct !== null ? `<div class="progress"><i style="width:${Math.min(100, pct)}%"></i><span>${pct}% della quantità prevista</span></div>` : ""}
        <input placeholder="Note (facoltative)" data-bind="works.${i}.note" value="${esc(w.note)}"${dis()} />
      </div>`;
    }).join("")}
     ${ro() ? "" : `<button type="button" class="secondary block" id="add-work">+ Lavorazione</button>`}`, "", "works");

  const issues = section("Problemi e sospensioni",
    `${r.issues.map((x, i) => `
      <div class="line">
        <select data-bind="issues.${i}.cause"${dis()}>${CAUSES.map((c) => `<option${c === x.cause ? " selected" : ""}>${c}</option>`).join("")}</select>
        <div class="row3">
          <label>Ore perse <input type="number" inputmode="decimal" min="0" step="0.5" data-bind="issues.${i}.hoursLost" data-type="number" value="${x.hoursLost}"${dis()} /></label>
          <input placeholder="Dettagli" data-bind="issues.${i}.note" value="${esc(x.note)}"${dis()} />
          ${ro() ? "" : `<button type="button" class="ghost del" data-del="issues.${i}" aria-label="Rimuovi">✕</button>`}
        </div>
      </div>`).join("")}
     ${ro() ? "" : `<button type="button" class="secondary block" data-add="issues">+ Problema</button>`}`);

  const notes = section("Note del giorno", `<textarea rows="3" data-bind="notes" placeholder="Visite, consegne, disposizioni della DL…"${dis()}>${esc(r.notes)}</textarea>`);

  const photos = section("Foto",
    `<div class="photos">${r.photos.map((p, i) => `
      <figure><img data-photo="${esc(p.fileId)}" src="${p.thumb ?? ""}" alt="" />
        <figcaption><input placeholder="Didascalia" data-bind="photos.${i}.caption" value="${esc(p.caption)}"${dis()} /></figcaption>
        ${ro() ? "" : `<button type="button" class="ghost del" data-del="photos.${i}" aria-label="Rimuovi foto">✕</button>`}
      </figure>`).join("")}</div>
     ${ro() ? "" : `<label class="secondary block file">📷 Aggiungi foto<input id="photo-input" type="file" accept="image/*" multiple hidden /></label>`}`);

  const footer = r.status === "approvato"
    ? `<p class="small muted">Approvato da ${esc(r.approvedBy ?? "")} il ${r.approvedAt ? new Date(r.approvedAt).toLocaleString("it-IT") : ""}. Non più modificabile.</p>`
    : r.status === "inviato"
    ? `<p class="small muted">Inviato da ${esc(r.author)} il ${r.sentAt ? new Date(r.sentAt).toLocaleString("it-IT") : ""}.</p>`
    : "";

  $("report").innerHTML = weather + crews + equip + works + issues + notes + photos + footer;
  $("actions").innerHTML = r.status === "bozza"
    ? `<button type="button" class="secondary" id="save">Salva bozza</button><button type="button" class="primary" id="send">Invia</button>`
    : r.status === "inviato"
    ? `<button type="button" class="secondary narrow" id="pdf">PDF</button><button type="button" class="secondary" id="reopen">Modifica</button><button type="button" class="primary" id="approve">Approva</button>`
    : `<button type="button" class="secondary" id="pdf">Scarica PDF</button>`;
  updateTotals();
  loadPhotoThumbs();
}

function updateTotals() {
  const r = report!;
  const people = r.crews.reduce((s, c) => s + (Number(c.people) || 0), 0);
  const hours = r.crews.reduce((s, c) => s + (Number(c.people) || 0) * (Number(c.hours) || 0), 0);
  const el = document.getElementById("crew-total");
  if (el) el.textContent = people ? `${people} persone · ${nf(hours)} ore` : "";
}

async function loadPhotoThumbs() {
  if (!project) return;
  for (const img of document.querySelectorAll<HTMLImageElement>("img[data-photo]")) {
    if (img.getAttribute("src")) continue;
    try { img.src = await store.photoUrl(project, img.dataset.photo!); } catch { /* resta vuota */ }
  }
}

// ---------- modifica dei campi ----------
function setPath(obj: Record<string, unknown>, path: string, value: unknown) {
  const keys = path.split(".");
  let o = obj as Record<string, unknown>;
  for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[keys.at(-1)!] = value;
}

function onInput(e: Event) {
  const el = e.target as HTMLInputElement;
  const path = el.dataset.bind;
  if (!path || !report || ro()) return;
  const t = el.dataset.type;
  const v = t === "number" ? (el.value === "" ? null : Number(el.value)) : t === "bool" ? el.checked : el.value;
  setPath(report as unknown as Record<string, unknown>, path, v);
  // quantità e percentuale sono alternative
  const m = path.match(/^works\.(\d+)\.(qty|percent)$/);
  if (m && v !== null) {
    const other = m[2] === "qty" ? "percent" : "qty";
    (report.works[Number(m[1])] as unknown as Record<string, unknown>)[other] = null;
    const o = document.querySelector<HTMLInputElement>(`[data-bind="works.${m[1]}.${other}"]`);
    if (o) o.value = "";
  }
  report.savedAt = new Date().toISOString();
  keepDraft();
  updateTotals();
  if (m && e.type === "change") renderReport(); // aggiorna la barra di avanzamento
}

function onClick(e: Event) {
  const t = e.target as HTMLElement;
  if (!report) return;
  const day = t.closest<HTMLElement>("[data-date]");
  if (day) return openDate(day.dataset.date!);
  if (t.closest("#pdf")) return void downloadPdf();
  if (ro() && !t.closest("#reopen, #approve")) return;

  const w = t.closest<HTMLElement>("[data-weather]");
  if (w) { report.weather.condition = report.weather.condition === w.dataset.weather ? "" : w.dataset.weather!; keepDraft(); return renderReport(); }

  const add = t.closest<HTMLElement>("[data-add]")?.dataset.add;
  if (add === "crews") report.crews.push({ company: "", people: 1, hours: 8, note: "" });
  if (add === "equipment") report.equipment.push({ name: "", hours: 8 });
  if (add === "issues") report.issues.push({ cause: CAUSES[0], hoursLost: 0, note: "" });
  if (add) { keepDraft(); return renderReport(); }

  const del = t.closest<HTMLElement>("[data-del]")?.dataset.del;
  if (del) {
    const [k, i] = del.split(".");
    (report[k as "crews"] as unknown[]).splice(Number(i), 1);
    keepDraft();
    return renderReport();
  }
  if (t.closest("#add-work")) return openPicker();
  if (t.closest("#wm-import")) return void importFromWorksManager();
  if (t.closest("#save")) return save("bozza");
  if (t.closest("#send")) return save("inviato");
  if (t.closest("#reopen")) { report.status = "bozza"; return renderReport(); }
  if (t.closest("#approve")) return save("approvato");
}

// ---------- scelta lavorazione ----------
function openPicker() {
  const d = report!.date;
  const inDay = (a: PlanActivity) => a.start.slice(0, 10) <= d && a.end.slice(0, 10) >= d;
  const near = (a: PlanActivity) => Math.abs(new Date(a.start).getTime() - new Date(`${d}T12:00:00`).getTime()) < 14 * 86400000;
  const used = new Set(report!.works.map((w) => w.activityId));
  const render = () => {
    const q = $<HTMLInputElement>("picker-search").value.toLowerCase().split(/\s+/).filter(Boolean);
    const acts = (plan?.activities ?? []).filter((a) => !used.has(a.id) && q.every((w) => a.label.toLowerCase().includes(w)));
    const group = (title: string, list: PlanActivity[]) => list.length
      ? `<h3>${title}</h3><ul class="list">${list.map((a) => `<li><button type="button" data-act="${esc(a.id)}">${esc(a.label)}<small>${nf(a.qty)} ${esc(a.unit)} · ${new Date(a.start).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" })}–${new Date(a.end).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" })}</small></button></li>`).join("")}</ul>` : "";
    const today = acts.filter(inDay);
    const soon = acts.filter((a) => !inDay(a) && near(a));
    const rest = acts.filter((a) => !inDay(a) && !near(a));
    $("picker-list").innerHTML = (group("In programma oggi", today) + group("Nelle due settimane vicine", soon) + (q.length ? group("Altre", rest) : ""))
      || `<p class="muted">${plan ? "Nessuna lavorazione trovata. Cerca per nome o aggiungine una fuori programma." : "Nessun cronoprogramma salvato nel progetto."}</p>`;
  };
  $<HTMLInputElement>("picker-search").value = "";
  $("picker-search").oninput = render;
  render();
  $("picker").hidden = false;
}

function pick(a: PlanActivity | null) {
  report!.works.push(a
    ? { activityId: a.id, label: a.label, unit: a.unit, qty: null, percent: null, note: "" }
    : { activityId: "", label: "", unit: "", qty: null, percent: null, note: "" });
  $("picker").hidden = true;
  keepDraft();
  renderReport();
}

// ---------- foto: ridotte sul telefono prima del caricamento ----------
async function shrink(file: File, max: number, quality: number): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("foto non leggibile"))), "image/jpeg", quality));
}

async function addPhotos(files: FileList) {
  if (!report || !project) return;
  const list = [...files];
  for (const [i, f] of list.entries()) {
    msg(`Caricamento foto ${i + 1} di ${list.length}…`);
    try {
      const [big, small] = await Promise.all([shrink(f, 1600, 0.82), shrink(f, 240, 0.7)]);
      const n = String(report.photos.length + 1).padStart(2, "0");
      const name = `${report.date} - ${n}.jpg`;
      const fileId = await store.uploadPhoto(project, big, name);
      const thumb = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(small); });
      report.photos.push({ fileId, name, caption: "", thumb });
      keepDraft();
      renderReport();
    } catch (e) {
      msg(`Foto non caricata: ${(e as Error).message}`, "error");
      return;
    }
  }
  msg(`${list.length} foto caricate. Ricorda di salvare il rapportino.`, "ok");
}

// ---------- mezzi da WorksManager ----------
const localDay = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

async function importFromWorksManager() {
  if (!report || !project) return;
  if (!store.demo && !smConfigured()) { msg("Il collegamento a WorksManager non è ancora configurato (serve l'accesso alla beta dell'API).", "error"); return; }
  if (!store.demo && !smLoggedIn()) {
    keepDraft();
    msg("Accesso a WorksManager…");
    // al ritorno dall'accesso l'importazione riparte da sola
    try { sessionStorage.setItem("tc-rapportini-wm-pending", report.date); } catch { /* ignora */ }
    await smLoginRedirect();
    return;
  }
  msg("Lettura delle macchine da WorksManager…");
  try {
    const link = await store.wmLink(project);
    if (!link) { msg("Questo cantiere non è collegato a un progetto WorksManager: collegalo dall'estensione «Macchine» in Trimble Connect.", "error"); return; }
    const st = store.demo ? demoStatus() : await projectStatus(link.wmProjectId);
    // l'API dà solo l'ultima trasmissione: si prendono i dispositivi che hanno trasmesso nel giorno del rapportino
    const day = report.date;
    const seen = st.filter((s) => s.coords?.lastReportedAt && localDay(s.coords.lastReportedAt) === day);
    const have = new Set(report.equipment.map((m) => m.wm?.deviceId ?? m.name.toLowerCase()));
    const added = seen.filter((s) => !have.has(s.device.id) && !have.has(statusLabel(s).toLowerCase()) && !have.has(deviceLabel(s.device).toLowerCase()));
    for (const s of added) {
      report.equipment.push({ name: statusLabel(s), hours: null, wm: { deviceId: s.device.id, kind: deviceKind(s.device), lastReportedAt: s.coords?.lastReportedAt ?? null } });
    }
    keepDraft();
    renderReport();
    const past = day !== today();
    msg(added.length
      ? `${added.length} ${added.length === 1 ? "mezzo aggiunto" : "mezzi aggiunti"} da «${link.wmProjectName}». Inserisci le ore: WorksManager non le fornisce.`
      : seen.length ? "Le macchine che hanno trasmesso in questa data sono già nell'elenco."
      : past ? "Nessuna macchina risulta in questa data: WorksManager dà solo l'ultima trasmissione, quindi per i giorni passati vengono trovate solo le macchine ferme da allora."
      : "Nessuna macchina del progetto ha trasmesso oggi.", added.length ? "ok" : "");
  } catch (e) {
    console.error(e);
    if ((e as { needsLogin?: boolean }).needsLogin) {
      keepDraft();
      try { sessionStorage.setItem("tc-rapportini-wm-pending", report.date); } catch { /* ignora */ }
      await smLoginRedirect();
      return;
    }
    msg(`WorksManager: ${(e as Error).message}`, "error");
  }
}

// ---------- PDF ----------
async function buildPdf(r: Report): Promise<Blob> {
  const { reportPdf } = await import("./pdf");
  const thumbs = new Map(report?.photos.map((p) => [p.fileId, p.thumb]) ?? []);
  return reportPdf(r, {
    project: project!.name,
    plan,
    before: doneBefore(reports, r.date),
    photo: async (id) => (await photoBlob(store, project!, id).catch(() => null))
      ?? (thumbs.get(id) ? await (await fetch(thumbs.get(id)!)).blob() : null),
  });
}

async function downloadPdf() {
  if (!report) return;
  msg("Preparazione del PDF…");
  try {
    const blob = await buildPdf(report);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Rapportino ${report.date}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    msg("PDF pronto.", "ok");
  } catch (e) {
    console.error(e);
    msg(`PDF non riuscito: ${(e as Error).message}`, "error");
  }
}

// ---------- salvataggio ----------
function problems(r: Report): { sec: string; text: string }[] {
  const p: { sec: string; text: string }[] = [];
  if (!r.weather.condition) p.push({ sec: "weather", text: "il meteo" });
  if (!r.crews.some((c) => c.company && c.people > 0)) p.push({ sec: "crews", text: "almeno un'impresa con nome e persone" });
  if (r.works.some((w) => !w.label)) p.push({ sec: "works", text: "la descrizione delle lavorazioni fuori programma" });
  return p;
}

async function save(status: Report["status"]) {
  if (!report || !project) return;
  const r: Report = structuredClone(report);
  if (status === "inviato") {
    const missing = problems(r);
    document.querySelectorAll(".card.missing").forEach((c) => c.classList.remove("missing"));
    if (missing.length) {
      for (const m of missing) document.querySelector(`[data-sec="${m.sec}"]`)?.classList.add("missing");
      document.querySelector(`[data-sec="${missing[0].sec}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      msg(`Per inviare manca ${missing.map((m) => m.text).join(" e ")}.`, "error");
      return;
    }
    r.sentAt = new Date().toISOString();
  }
  if (status === "approvato") { r.approvedBy = me; r.approvedAt = new Date().toISOString(); }
  r.status = status;
  r.author = r.author || me;
  r.savedAt = new Date().toISOString();
  r.photos = r.photos.map(({ thumb: _t, ...p }) => p);
  const buttons = [...document.querySelectorAll<HTMLButtonElement>("#actions button")];
  buttons.forEach((b) => (b.disabled = true));
  msg("Salvataggio nel progetto…");
  try {
    await store.saveReport(project, r);
    const thumbs = new Map(report.photos.map((p) => [p.fileId, p.thumb]));
    report = { ...r, photos: r.photos.map((p) => ({ ...p, thumb: thumbs.get(p.fileId) })) };
    reports = [...reports.filter((x) => x.date !== r.date), r];
    dropDraft();
    renderStrip();
    renderReport();
    if (status === "bozza") { msg("Bozza salvata nel progetto.", "ok"); return; }
    // all'invio e all'approvazione si salva anche il PDF con le foto
    msg("Rapportino salvato. Creazione del PDF…");
    try {
      const pdf = await buildPdf(report);
      await store.savePdf(project, r.date, pdf);
      msg(status === "inviato" ? "Rapportino inviato, PDF salvato nella cartella Rapportini." : "Rapportino approvato, PDF aggiornato.", "ok");
    } catch (e) {
      console.error(e);
      msg(`Rapportino salvato, ma il PDF non è riuscito: ${(e as Error).message}. Puoi riprovare con il pulsante PDF.`, "error");
    }
  } catch (e) {
    console.error(e);
    msg(`Salvataggio non riuscito: ${(e as Error).message}. La bozza resta sul telefono: riprova quando c'è rete.`, "error");
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

// ---------- aggiornamenti della pagina (cache di GitHub Pages) ----------
async function checkForUpdate() {
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return;
    const { build } = (await res.json()) as { build?: string };
    if (!build || build === __BUILD_ID__) return;
    $("update-bar").hidden = false;
    $("update-now").onclick = () => {
      if (report) keepDraft();
      const u = new URL(location.href);
      u.searchParams.set("v", build);
      location.replace(u.toString());
    };
  } catch { /* nessun avviso */ }
}

// ---------- avvio ----------
async function start() {
  document.addEventListener("input", onInput);
  document.addEventListener("change", onInput);
  document.addEventListener("click", onClick);
  $("login").onclick = () => login();
  $("logout").onclick = () => logout();
  $("change-project").onclick = () => openProjects();
  $("open-machines").onclick = () => { if (project) { keepDraft(); show("machines"); void openMachines(store, project); } };
  $("m-back").onclick = () => { show("day"); renderReport(); };
  $("prev-day").onclick = () => shiftDate(-1);
  $("next-day").onclick = () => shiftDate(1);
  $<HTMLInputElement>("date").onchange = (e) => { const v = (e.target as HTMLInputElement).value; if (v) openDate(v); };
  $("picker-close").onclick = () => ($("picker").hidden = true);
  $("picker-free").onclick = () => pick(null);
  $("picker-list").onclick = (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
    const a = plan?.activities.find((x) => x.id === id);
    if (a) pick(a);
  };
  document.addEventListener("change", (e) => {
    const el = e.target as HTMLInputElement;
    if (el.id === "photo-input" && el.files?.length) { addPhotos(el.files); el.value = ""; }
  });
  checkForUpdate();
  setInterval(checkForUpdate, 5 * 60 * 1000);

  try {
    await completeLogin();
  } catch (e) {
    show("login");
    $("login-error").textContent = (e as Error).message;
    return;
  }
  if (!isLoggedIn()) { show("login"); return; }
  me = userName();
  $<HTMLInputElement>("date").value = today();
  let last: Project | null = null;
  try { last = JSON.parse(localStorage.getItem("tc-rapportini-project") ?? "null"); } catch { /* ignora */ }
  if (last && (isDemo() ? last.id === "demo" : last.id !== "demo")) openProject(last);
  else openProjects();
}

start();
