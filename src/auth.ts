// Accesso con Trimble ID: Authorization Code con PKCE, senza client secret.
// I token restano nel telefono (localStorage); il refresh token si rinnova a ogni uso (serial PKCE).
import { AUTH_BASE, CLIENT_ID, appScope, redirectUri, scope, scopeCandidates, setAppScope } from "./config";

interface Tokens {
  access: string;
  refresh?: string;
  idToken?: string;
  expiresAt: number; // ms
}

const KEY = "tc-rapportini-auth";
const PKCE_KEY = "tc-rapportini-pkce";

const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));

function read(): Tokens | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; }
}
function write(t: Tokens | null) {
  try { t ? localStorage.setItem(KEY, JSON.stringify(t)) : localStorage.removeItem(KEY); } catch { /* ignora */ }
}

// ?demo nell'indirizzo apre la modalità demo (ricordata per la sessione); ?demo=0 la chiude
const demoParam = new URL(location.href).searchParams.get("demo");
if (demoParam !== null) {
  try { demoParam === "0" ? sessionStorage.removeItem("tc-rapportini-demo-mode") : sessionStorage.setItem("tc-rapportini-demo-mode", "1"); } catch { /* ignora */ }
}
export const isDemo = () => {
  if (!CLIENT_ID) return true;
  try { return sessionStorage.getItem("tc-rapportini-demo-mode") === "1"; } catch { return false; }
};
export const isLoggedIn = () => isDemo() || !!read()?.access;

/** Porta l'utente alla pagina di accesso di Trimble ID */
export async function login() {
  const verifier = random(48);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const state = random(16);
  sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state }));
  const q = new URLSearchParams({
    response_type: "code", client_id: CLIENT_ID, redirect_uri: redirectUri(), scope: scope(),
    state, code_challenge: challenge, code_challenge_method: "S256",
  });
  location.assign(`${AUTH_BASE}/authorize?${q}`);
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const res = await fetch(`${AUTH_BASE}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`accesso non riuscito (${res.status}) ${data.error_description ?? data.error ?? ""}`.trim());
  return {
    access: data.access_token,
    refresh: data.refresh_token,
    idToken: data.id_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  };
}

/** Al ritorno da Trimble ID: scambia il codice con i token. Restituisce true se c'era un login da completare. */
export async function completeLogin(): Promise<boolean> {
  const url = new URL(location.href);
  const code = url.searchParams.get("code");
  const err = url.searchParams.get("error");
  if (!code && !err) return false;
  history.replaceState(null, "", redirectUri());
  if (err) {
    const desc = url.searchParams.get("error_description") ?? err;
    // scope rifiutato: si prova la forma alternativa, una volta sola
    const tried = appScope();
    const next = scopeCandidates().find((c) => c !== tried);
    const retried = sessionStorage.getItem("tc-rapportini-scope-retry");
    if (/scope/i.test(`${err} ${desc}`) && next && !retried) {
      sessionStorage.setItem("tc-rapportini-scope-retry", "1");
      setAppScope(next);
      await login();
      return true;
    }
    sessionStorage.removeItem("tc-rapportini-scope-retry");
    throw new Error(`Trimble ID: ${desc} (scope usato: "${scope()}")`);
  }
  sessionStorage.removeItem("tc-rapportini-scope-retry");
  const saved = JSON.parse(sessionStorage.getItem(PKCE_KEY) ?? "null") as { verifier: string; state: string } | null;
  sessionStorage.removeItem(PKCE_KEY);
  if (!saved || saved.state !== url.searchParams.get("state")) throw new Error("risposta di accesso non valida: riprova");
  write(await tokenRequest({
    grant_type: "authorization_code", code: code!, redirect_uri: redirectUri(), client_id: CLIENT_ID, code_verifier: saved.verifier,
  }));
  return true;
}

let refreshing: Promise<Tokens> | null = null;

/** Token valido per le API, rinnovato se sta per scadere */
export async function accessToken(): Promise<string> {
  const t = read();
  if (!t) throw new Error("sessione scaduta: accedi di nuovo");
  if (t.expiresAt - Date.now() > 60_000) return t.access;
  if (!t.refresh) { write(null); throw new Error("sessione scaduta: accedi di nuovo"); }
  refreshing ??= tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh, client_id: CLIENT_ID })
    .then((n) => { write({ ...n, refresh: n.refresh ?? t.refresh, idToken: n.idToken ?? t.idToken }); return n; })
    .catch((e) => { write(null); throw e; })
    .finally(() => { refreshing = null; });
  return (await refreshing).access;
}

export function logout() {
  const t = read();
  write(null);
  if (isDemo()) { location.reload(); return; }
  const q = new URLSearchParams({ post_logout_redirect_uri: redirectUri(), ...(t?.idToken ? { id_token_hint: t.idToken } : {}) });
  location.assign(`${AUTH_BASE}/logout?${q}`);
}

/** Nome dell'utente dal token d'identità, se presente */
export function userName(): string {
  const t = read();
  if (!t?.idToken) return isDemo() ? "Utente demo" : "";
  try {
    const p = JSON.parse(atob(t.idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return [p.given_name, p.family_name].filter(Boolean).join(" ") || p.name || p.email || "";
  } catch { return ""; }
}
