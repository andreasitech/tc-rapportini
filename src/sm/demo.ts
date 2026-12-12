// Dati di esempio per vedere l'estensione senza accesso all'API (beta su invito)
import type { DeviceStatus, SmProject } from "./api";

export const demoProjects: SmProject[] = [
  { id: "trn::profilex:eu-west-1:project:demo-1", name: "Lottizzazione Via Roma" },
  { id: "trn::profilex:eu-west-1:project:demo-2", name: "Variante SP 35" },
];

export function demoStatus(): DeviceStatus[] {
  const now = Date.now();
  const ago = (min: number) => new Date(now - min * 60000).toISOString();
  const base = { lat: 45.4642, lon: 9.19 };
  const d = (id: string, name: string, app: string, machine: string | null, dLat: number, dLon: number, minAgo: number | null, design: [string, number][]): DeviceStatus => ({
    device: { id: `trn::profilex:eu-west-1:device:${id}`, name, appName: app, appVersion: "2026.10", associatedMachineId: machine },
    machine: null,
    coords: minAgo === null ? null : { deviceId: id, lat: base.lat + dLat, lon: base.lon + dLon, ellipsoidalHeight: 168.4 + dLat * 100, correctionSource: "VRS", lastReportedAt: ago(minAgo) },
    designs: design.map(([n, v], i) => ({ id: `${id}-d${i}`, name: n, version: v })),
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
