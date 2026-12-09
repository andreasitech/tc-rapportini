// Configurazione dell'app registrata nella Trimble Developer Console (tipo End-User App).
// Il Client ID non è un segreto: con il flusso PKCE il client secret non serve e non va mai messo qui.

/** Client ID dell'app "Rapportini di cantiere". Vuoto, oppure ?demo nell'indirizzo = modalità demo con dati di esempio. */
export const CLIENT_ID = "ac80dc68-5a65-4724-95f4-d048ed039325";

/**
 * Scope dell'app: il suo nome nella Developer Console, aggiunto a openid.
 * La documentazione Trimble lo indica a volte come "Nome", a volte come "<Client ID>-Nome":
 * si prova il primo e, se Trimble ID lo rifiuta, il secondo. Quello che funziona viene ricordato.
 * Per le prove si può forzare dall'indirizzo: ?scope=NOME
 */
export const APP_NAME = "Rapportini";
export const scopeCandidates = () => [APP_NAME, `${CLIENT_ID}-${APP_NAME}`];

const SCOPE_KEY = "tc-rapportini-scope";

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
