// Accesso a Trimble Civil Site Management (dati WorksManager) con Trimble ID: Authorization Code + PKCE.
// Serve un'app della Developer Console abbonata al prodotto "Civil Site Management" (scope site-management):
// ogni app può avere un solo prodotto API, quindi è distinta da quella di Trimble Connect.
//
// Tutte le app stanno su andreasitech.github.io: il token salvato qui vale anche per i rapportini.
// La pagina di ritorno è unica (worksmanager-callback.html in tc-avanzamento) e funziona in due modi:
// - popup (dalle estensioni dentro Trimble Connect): passa il token alla finestra che l'ha aperta e si chiude
// - redirect (dall'app dei rapportini sul telefono): salva il token e torna alla pagina di partenza

/** Client ID dell'app "Macchine WorksManager" nella Developer Console. Vuoto = modalità demo. */
export const SM_CLIENT_ID = "02f8efe7-6e92-4db4-8a0f-7258fa21a33b";
export const SM_SCOPE = "openid site-management";
export const SM_REDIRECT = import.meta.env.DEV || location.hostname === "localhost" ? `${location.origin}/worksmanager-callback.html` : "https://andreasitech.github.io/tc-avanzamento/worksmanager-callback.html";
const AUTH = "https://id.trimble.com/oauth";

const TOKEN_KEY = "tc-sitemgmt-auth";
const PKCE_KEY = "tc-sitemgmt-pkce";

interface Tokens { access: string; refresh?: string; expiresAt: number }

const b64url = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const read = (): Tokens | null => { try { return JSON.parse(localStorage.getItem(TOKEN_KEY) ?? "null"); } catch { return null; } };
const write = (t: Tokens | null) => { try { t ? localStorage.setItem(TOKEN_KEY, JSON.stringify(t)) : localStorage.removeItem(TOKEN_KEY); } catch { /* ignora */ } };

export const smConfigured = () => !!SM_CLIENT_ID;
export const smLoggedIn = () => !!read()?.access;
export const smLogout = () => write(null);

async function authorizeUrl(mode: "popup" | "redirect", returnTo: string): Promise<string> {
  const verifier = random(48);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const state = random(16);
  // localStorage, non sessionStorage: la pagina di ritorno può essere in un'altra finestra
  localStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, mode, returnTo, at: Date.now() }));
  return `${AUTH}/authorize?${new URLSearchParams({
    response_type: "code", client_id: SM_CLIENT_ID, redirect_uri: SM_REDIRECT, scope: SM_SCOPE,
    state, code_challenge: challenge, code_challenge_method: "S256",
  })}`;
}

/**
 * Accesso in una finestra separata (le pagine di login non si aprono dentro l'iframe di Trimble Connect).
 * Dentro l'iframe il browser tiene una memoria separata da quella della finestra di login:
 * per questo i dati PKCE restano qui in memoria e la pagina di ritorno rimanda il codice con postMessage.
 */
export async function smLoginPopup(): Promise<void> {
  const w = window.open("about:blank", "tc-sitemgmt-login", "width=520,height=720");
  if (!w) throw new Error("il browser ha bloccato la finestra di accesso: consenti i popup per questa pagina");
  const verifier = random(48);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const state = `p.${random(16)}`;
  w.location.href = `${AUTH}/authorize?${new URLSearchParams({
    response_type: "code", client_id: SM_CLIENT_ID, redirect_uri: SM_REDIRECT, scope: SM_SCOPE,
    state, code_challenge: challenge, code_challenge_method: "S256",
  })}`;
  const code = await new Promise<string>((resolve, reject) => {
    const timeout = window.setTimeout(() => { done(); reject(new Error("tempo scaduto: riprova l'accesso")); }, 5 * 60 * 1000);
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.data?.type !== "tc-sitemgmt-code" || e.data.state !== state) return;
      done();
      e.data.code ? resolve(e.data.code) : reject(new Error(e.data.error ?? "accesso non riuscito"));
    };
    const done = () => { clearTimeout(timeout); window.removeEventListener("message", onMsg); };
    window.addEventListener("message", onMsg);
  });
  write(await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: SM_REDIRECT, client_id: SM_CLIENT_ID, code_verifier: verifier }));
}

/** Accesso nella stessa finestra (telefono): si torna alla pagina attuale a login completato */
export async function smLoginRedirect(): Promise<void> {
  location.assign(await authorizeUrl("redirect", location.href));
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const res = await fetch(`${AUTH}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(body),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Trimble ID ${res.status}: ${d.error_description ?? d.error ?? ""}`.trim());
  return { access: d.access_token, refresh: d.refresh_token, expiresAt: Date.now() + (Number(d.expires_in) || 3600) * 1000 };
}

/** Dati salvati da smLoginRedirect, se la pagina di ritorno è nella stessa memoria (stesso sito, non iframe) */
export function smPendingRedirect(state: string | null): boolean {
  try {
    const saved = JSON.parse(localStorage.getItem(PKCE_KEY) ?? "null") as { state: string } | null;
    return !!saved && saved.state === state;
  } catch { return false; }
}

/** Eseguita dalla pagina di ritorno nel flusso con redirect: scambia il codice con i token. Restituisce dove tornare. */
export async function smCompleteLogin(): Promise<{ mode: "popup" | "redirect"; returnTo: string }> {
  const url = new URL(location.href);
  const saved = JSON.parse(localStorage.getItem(PKCE_KEY) ?? "null") as { verifier: string; state: string; mode: "popup" | "redirect"; returnTo: string } | null;
  localStorage.removeItem(PKCE_KEY);
  const err = url.searchParams.get("error");
  if (err) throw Object.assign(new Error(url.searchParams.get("error_description") ?? err), { back: saved });
  if (!saved || saved.state !== url.searchParams.get("state")) throw Object.assign(new Error("risposta di accesso non valida, riprova"), { back: saved });
  write(await tokenRequest({ grant_type: "authorization_code", code: url.searchParams.get("code") ?? "", redirect_uri: SM_REDIRECT, client_id: SM_CLIENT_ID, code_verifier: saved.verifier }));
  return { mode: saved.mode, returnTo: saved.returnTo };
}

let refreshing: Promise<Tokens> | null = null;
export async function smToken(): Promise<string> {
  const t = read();
  if (!t) throw Object.assign(new Error("accesso a WorksManager necessario"), { needsLogin: true });
  if (t.expiresAt - Date.now() > 60_000) return t.access;
  if (!t.refresh) { write(null); throw Object.assign(new Error("sessione WorksManager scaduta"), { needsLogin: true }); }
  refreshing ??= tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh, client_id: SM_CLIENT_ID })
    .then((n) => { write({ ...n, refresh: n.refresh ?? t.refresh }); return n; })
    .catch((e) => { write(null); throw Object.assign(e, { needsLogin: true }); })
    .finally(() => { refreshing = null; });
  return (await refreshing).access;
}
