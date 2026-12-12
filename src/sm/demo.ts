// Dati di esempio per vedere l'estensione senza accesso all'API (beta su invito)
import type { CompactionSummary, CutfillDetails, DeviceStatus, PasscountSummary, ReportType, SmMachine, SmProject, SmProjectDesign, SmSurface } from "./api";

export const demoProjects: SmProject[] = [
  { id: "trn::profilex:eu-west-1:project:demo-1", name: "Lottizzazione Via Roma" },
  { id: "trn::profilex:eu-west-1:project:demo-2", name: "Variante SP 35" },
];

export function demoStatus(): DeviceStatus[] {
  const now = Date.now();
  const ago = (min: number) => new Date(now - min * 60000).toISOString();
  const base = { lat: 45.4642, lon: 9.19 };
  const MACHINES: Record<string, Omit<SmMachine, "raw">> = {
    "ex-01": { name: "Escavatore CAT 336", type: "Excavator", make: "Caterpillar", model: "336", operator: "Luca Neri", attachment: "Benna 1,6 m³" },
    "ex-02": { name: "Escavatore Komatsu PC210", type: "Excavator", make: "Komatsu", model: "PC210LC", operator: "Paolo Riva", attachment: "Benna da profilatura" },
    "dz-01": { name: "Apripista D6", type: "Dozer", make: "Caterpillar", model: "D6", operator: "Gianni Sala", attachment: "Lama PAT" },
    "gr-01": { name: "Motorgrader 140", type: "Grader", make: "Caterpillar", model: "140", operator: "", attachment: "" },
  };
  const DES: Record<string, string> = { "Piano di posa fondazioni": "des-1", "Scavo vasca": "des-2", "Rilevato strada interna": "des-3" };
  const d = (id: string, name: string, app: string, machine: string | null, dLat: number, dLon: number, minAgo: number | null, design: [string, number][]): DeviceStatus => ({
    device: { id: `trn::profilex:eu-west-1:device:${id}`, name: MACHINES[id] ? `EC520-${id.toUpperCase()}` : name, appName: app, appVersion: "2026.10", associatedMachineId: machine,
      ...(machine ? { internalTemp: 41, totalAppTime: 820, totalAutomaticsTime: 590, connectedDevices: [{ name: "IMU", location: "braccio" }, { name: "IMU", location: "benna" }] }
        : { batteryPercent: 64, internalTemp: 29 }) },
    machine: MACHINES[id] ? { ...MACHINES[id], raw: null } : null,
    coords: minAgo === null ? null : { deviceId: id, lat: base.lat + dLat, lon: base.lon + dLon, ellipsoidalHeight: 168.4 + dLat * 100, correctionSource: "NTRIP", antennaType: "SPS986", radioIntegrity: 92 + Math.round(dLat * 1000) % 8, lastReportedAt: ago(minAgo) },
    designs: design.map(([n, v]) => ({ id: DES[n] ?? n, name: n, version: v })),
  });
  return [
    d("ex-01", "Escavatore CAT 336", "Earthworks", "machine-1", 0.0012, 0.0009, 3, [["Piano di posa fondazioni", 4]]),
    d("ex-02", "Escavatore Komatsu PC210", "Earthworks", "machine-2", -0.0006, 0.0018, 12, [["Piano di posa fondazioni", 3], ["Scavo vasca", 1]]),
    d("dz-01", "Apripista D6", "Earthworks", "machine-3", 0.0004, -0.0011, 41, [["Rilevato strada interna", 2]]),
    d("gr-01", "Motorgrader 140", "Earthworks", "machine-4", -0.0015, -0.0004, 60 * 26, [["Rilevato strada interna", 2]]),
    d("rv-01", "Rover capocantiere", "Siteworks", null, 0.0001, 0.0002, 7, [["Piano di posa fondazioni", 4], ["Rilevato strada interna", 2]]),
    d("rv-02", "Rover topografo", "Siteworks", null, 0, 0, null, []),
  ];
}

export function demoProjectDesigns(): SmProjectDesign[] {
  const ago = (d: number) => new Date(Date.now() - d * 86400000).toISOString();
  return [
    { id: "des-1", name: "Piano di posa fondazioni", version: 4, versionComment: "Quota platea abbassata di 5 cm (variante DL n. 3)", status: "ACTIVE", lastModifiedBy: "Ufficio tecnico", lastModifiedAt: ago(2) },
    { id: "des-2", name: "Scavo vasca", version: 1, versionComment: "Prima emissione", status: "ACTIVE", lastModifiedBy: "Ufficio tecnico", lastModifiedAt: ago(20) },
    { id: "des-3", name: "Rilevato strada interna", version: 3, versionComment: "Pendenza trasversale 2,5%", status: "ACTIVE", lastModifiedBy: "Topografo", lastModifiedAt: ago(1) },
    { id: "des-4", name: "Parcheggio nord", version: 1, status: "ACTIVE", lastModifiedBy: "Ufficio tecnico", lastModifiedAt: ago(30) },
  ];
}

export function demoSurfaces(): SmSurface[] {
  return [
    { id: "srf-1", fileName: "Piano di posa fondazioni v4.ttm", type: "DESIGN_SURFACE" },
    { id: "srf-2", fileName: "Rilevato strada interna v3.ttm", type: "DESIGN_SURFACE" },
    { id: "srf-3", fileName: "Rilievo stato di fatto.ttm", type: "SURVEYED_SURFACE" },
  ];
}

export async function demoReport(type: ReportType): Promise<PasscountSummary | CompactionSummary | CutfillDetails | null> {
  await new Promise((r) => setTimeout(r, 600));
  if (type === "passcountSummary") return { percentEqualsTarget: 58.4, percentGreaterThanTarget: 21.1, percentLessThanTarget: 20.5, totalAreaCoveredSqMeters: 6420, passCountTarget: { minPassCountMachineTarget: 4, maxPassCountMachineTarget: 6, targetVaries: false }, lastContributingCellPassDate: new Date().toISOString() };
  if (type === "cmvSummary") return { percentEqualsTarget: 64.2, percentGreaterThanTarget: 12.7, percentLessThanTarget: 23.1, totalAreaCoveredSqMeters: 5180, minPercent: 80, maxPercent: 120, target: { cmvMachineTarget: 70 } };
  if (type === "mdpSummary") return null; // in demo il compattatore non ha il sensore MDP
  return { percents: [2.1, 4.6, 9.8, 61.5, 12.2, 6.3, 3.5] };
}

export async function demoExport(type: string): Promise<{ blob: Blob; name: string }> {
  await new Promise((r) => setTimeout(r, 900));
  const csv = "Data;Ora;Macchina;Nord;Est;Quota;Passata\n2026-12-11;08:12:03;Escavatore CAT 336;5034211.32;512873.10;168.42;1\n";
  return { blob: new Blob([csv], { type: "text/csv" }), name: `${type}-esempio.csv` };
}
