// PDF del rapportino, generato sul telefono: intestazione, tabelle e foto.
// Le librerie si caricano solo quando serve un PDF.
import type { Plan, Report } from "./report";

export interface PdfContext {
  project: string;
  plan: Plan | null;
  before: Map<string, { qty: number; percent: number | null }>; // eseguito nei giorni precedenti
  photo: (fileId: string) => Promise<Blob | null>;
}

const BLUE: [number, number, number] = [0, 99, 163];
const GREY: [number, number, number] = [107, 122, 135];
// i font standard del PDF non hanno alcuni segni tipografici: si sostituiscono
const t = (s: unknown) => String(s ?? "").replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, "...");
const n = (v: number) => v.toLocaleString("it-IT", { maximumFractionDigits: 1 });
const dateIt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

async function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(b); });
}
async function imageSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((res) => { const i = new Image(); i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => res({ w: 4, h: 3 }); i.src = url; });
}

export async function reportPdf(r: Report, ctx: PdfContext): Promise<Blob> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210, M = 14;
  let y = 16;
  const last = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const ensure = (h: number) => { if (y + h > 282) { doc.addPage(); y = 16; } };
  const title = (s: string) => {
    ensure(14);
    doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(...BLUE).text(t(s), M, y);
    y += 2;
  };
  const table = (head: string[], body: (string | number)[][], widths?: Record<number, number | "auto">, align?: Record<number, "right" | "center">) => {
    autoTable(doc, {
      startY: y, margin: { left: M, right: M },
      head: [head.map(t)], body: body.map((row) => row.map((c) => t(c))),
      styles: { font: "helvetica", fontSize: 8.5, cellPadding: 1.6, lineColor: [221, 227, 233], lineWidth: 0.1, textColor: [28, 43, 54] },
      headStyles: { fillColor: [233, 238, 243], textColor: [28, 43, 54], fontStyle: "bold" },
      columnStyles: Object.fromEntries(Object.entries({ ...(widths ?? {}) }).map(([k, w]) => [k, { cellWidth: w, halign: align?.[Number(k)] }])),
      didParseCell: (d) => { if (d.section === "body" && align?.[d.column.index]) d.cell.styles.halign = align[d.column.index]; },
    });
    y = last() + 7;
  };

  // intestazione
  doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(28, 43, 54).text("Rapportino giornaliero di cantiere", M, y);
  const status = r.status === "approvato" ? "APPROVATO" : r.status === "inviato" ? "INVIATO" : "BOZZA";
  doc.setFontSize(9).setTextColor(...(r.status === "approvato" ? [29, 107, 58] as [number, number, number] : BLUE)).text(status, W - M, y, { align: "right" });
  y += 7;
  doc.setFont("helvetica", "normal").setFontSize(10.5).setTextColor(28, 43, 54).text(t(ctx.project), M, y);
  y += 5.5;
  const d = dateIt(r.date);
  doc.text(t(d.charAt(0).toUpperCase() + d.slice(1)), M, y);
  y += 5;
  doc.setFontSize(8.5).setTextColor(...GREY).text(t(`Compilato da ${r.author || "-"}${r.sentAt ? ` - inviato il ${new Date(r.sentAt).toLocaleString("it-IT")}` : ""}${r.scheduleVersion ? ` - cronoprogramma: ${r.scheduleVersion}` : ""}`), M, y);
  y += 3;
  doc.setDrawColor(...BLUE).setLineWidth(0.5).line(M, y, W - M, y);
  y += 8;

  // meteo
  title("Meteo");
  const temps = [r.weather.tMin != null ? `min ${r.weather.tMin} °C` : "", r.weather.tMax != null ? `max ${r.weather.tMax} °C` : ""].filter(Boolean).join(" / ");
  table(["Condizioni", "Temperature", "Giornata lavorabile"], [[r.weather.condition || "-", temps || "-", r.weather.workable ? "sì" : "no"]]);

  // maestranze e mezzi
  title("Maestranze");
  if (r.crews.length) {
    const people = r.crews.reduce((s, c) => s + (c.people || 0), 0);
    const hours = r.crews.reduce((s, c) => s + (c.people || 0) * (c.hours || 0), 0);
    table(["Impresa", "Persone", "Ore per persona", "Ore totali"],
      [...r.crews.map((c) => [c.company || "-", c.people, n(c.hours), n((c.people || 0) * (c.hours || 0))]), ["Totale", people, "", n(hours)]],
      { 0: "auto", 1: 22, 2: 30, 3: 24 }, { 1: "right", 2: "right", 3: "right" });
  } else table(["Impresa"], [["Nessuna impresa indicata"]]);

  if (r.equipment.length) {
    title("Mezzi");
    table(["Mezzo", "Origine", "Ore"], r.equipment.map((m) => [m.name || "-", m.wm ? `WorksManager - ${m.wm.kind}` : "", m.hours != null ? n(m.hours) : "-"]), { 0: "auto", 1: 60, 2: 20 }, { 2: "right" });
  }

  // lavorazioni
  title("Lavorazioni eseguite");
  if (r.works.length) {
    table(["Lavorazione", "Previsto", "Fatto oggi", "Progressivo", "Note"], r.works.map((w) => {
      const a = ctx.plan?.activities.find((x) => x.id === w.activityId);
      const prev = ctx.before.get(w.activityId);
      const today = w.qty != null ? `${n(w.qty)} ${w.unit}` : w.percent != null ? `avanz. ${w.percent}%` : "-";
      const tot = w.qty != null ? (prev?.qty ?? 0) + w.qty : null;
      const prog = tot != null ? `${n(tot)} ${w.unit}${a && a.qty > 0 ? ` (${Math.round((tot / a.qty) * 100)}%)` : ""}` : w.percent != null ? `${w.percent}%` : "-";
      return [w.label || "-", a ? `${n(a.qty)} ${a.unit}` : "fuori programma", today, prog, w.note || ""];
    }), { 0: 52, 1: 26, 2: 24, 3: 30, 4: "auto" }, { 1: "right", 2: "right", 3: "right" });
  } else table(["Lavorazione"], [["Nessuna lavorazione registrata"]]);

  if (r.issues.length) {
    title("Problemi e sospensioni");
    table(["Causa", "Ore perse", "Dettagli"], r.issues.map((x) => [x.cause, n(x.hoursLost), x.note || ""]), { 0: 50, 1: 20, 2: "auto" }, { 1: "right" });
  }

  if (r.notes.trim()) {
    title("Note del giorno");
    y += 3;
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(28, 43, 54);
    for (const line of doc.splitTextToSize(t(r.notes), W - 2 * M) as string[]) { ensure(5); doc.text(line, M, y); y += 4.4; }
    y += 4;
  }

  // foto: due per riga
  if (r.photos.length) {
    title(`Foto (${r.photos.length})`);
    y += 3;
    const colW = (W - 2 * M - 6) / 2;
    let col = 0, rowH = 0;
    for (const p of r.photos) {
      const blob = await ctx.photo(p.fileId).catch(() => null);
      if (!blob) continue;
      const url = await blobToDataUrl(blob);
      const { w, h } = await imageSize(url);
      const ih = Math.min(colW * (h / w), 66);
      const iw = ih * (w / h);
      if (col === 0) ensure(ih + 10);
      const x = M + col * (colW + 6);
      doc.addImage(url, "JPEG", x, y, iw, ih);
      doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...GREY).text(t(p.caption || p.name), x, y + ih + 4, { maxWidth: colW });
      rowH = Math.max(rowH, ih + 8);
      col = (col + 1) % 2;
      if (col === 0) { y += rowH; rowH = 0; }
    }
    if (col === 1) y += rowH;
    y += 2;
  }

  // firme / approvazione
  ensure(20);
  y += 2;
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(28, 43, 54);
  doc.text("Il capocantiere", M, y);
  doc.text(r.status === "approvato" ? t(`Approvato da ${r.approvedBy ?? ""} il ${r.approvedAt ? new Date(r.approvedAt).toLocaleString("it-IT") : ""}`) : "Visto / approvazione", W / 2 + 4, y);
  doc.setDrawColor(...GREY).setLineWidth(0.2).line(M, y + 12, M + 70, y + 12).line(W / 2 + 4, y + 12, W - M, y + 12);
  doc.setFontSize(9).text(t(r.author || ""), M, y + 10);

  // piè di pagina
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(...GREY)
      .text(t(`${ctx.project} - rapportino del ${new Date(`${r.date}T12:00:00`).toLocaleDateString("it-IT")}`), M, 291)
      .text(`Pagina ${i} di ${pages}`, W - M, 291, { align: "right" });
  }
  return doc.output("blob");
}
