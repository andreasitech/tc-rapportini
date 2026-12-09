// Configurazione dell'app registrata nella Trimble Developer Console (tipo End-User App).
// Il Client ID non è un segreto: con il flusso PKCE il client secret non serve e non va mai messo qui.

/** Client ID dell'app "Rapportini di cantiere". Vuoto, oppure ?demo nell'indirizzo = modalità demo con dati di esempio. */
export const CLIENT_ID = "ac80dc68-5a65-4724-95f4-d048ed039325";

/**
 * Scope richiesto oltre a openid. Le app della Developer Console abbonate al prodotto
 * Trimble Connect usano lo scope del prodotto ("connect"); le integrazioni registrate
 * alla vecchia maniera usano il nome dell'app ("Rapportini" non è riconosciuto da Trimble ID).
 * Per le prove si può forzare dall'indirizzo: ?scope=VALORE (viene ricordato nel telefono).
 */
export const APP_NAME = "Rapportini";
export const scopeCandidates = () => ["connect", `${CLIENT_ID}-${APP_NAME}`];

const SCOPE_KEY = "tc-rapportini-scope-v2";

export function appScope(): string {
  const fromUrl = new URL(location.href).searchParams.get("scope");
  if (fromUrl) { try { localStorage.setItem(SCOPE_KEY, fromUrl); } catch { /* ignora */ } return fromUrl; }
  try { return localStorage.getItem(SCOPE_KEY) || scopeCandidates()[0]; } catch { return scopeCandidates()[0]; }
}

export function setAppScope(s: string) {
  try { localStorage.setItem(SCOPE_KEY, s); } catch { /* ignora */ }
}

export const scope = () => `openid ${appScope()}`;

export const AUTH_BASE = "https://id.trimble.com/oauth";

/** Indirizzo di ritorno dopo il login: la pagina stessa, senza parametri */
export const redirectUri = () => `${location.origin}${location.pathname}`;
