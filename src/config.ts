// Configurazione dell'app registrata nella Trimble Developer Console (tipo End-User App).
// Il Client ID non è un segreto: con il flusso PKCE il client secret non serve e non va mai messo qui.

/** Client ID dell'app "Rapportini di cantiere". Vuoto, oppure ?demo nell'indirizzo = modalità demo con dati di esempio. */
export const CLIENT_ID = "ac80dc68-5a65-4724-95f4-d048ed039325";

/**
 * Scope dell'app nella Developer Console (il suo "Application Name"), aggiunto a openid.
 * Per le prove si può indicare nell'indirizzo: ?scope=NOME (viene ricordato nel telefono).
 */
const APP_SCOPE = "";

export function scope(): string {
  const fromUrl = new URL(location.href).searchParams.get("scope");
  if (fromUrl) { try { localStorage.setItem("tc-rapportini-scope", fromUrl); } catch { /* ignora */ } }
  let s = fromUrl ?? APP_SCOPE;
  if (!s) { try { s = localStorage.getItem("tc-rapportini-scope") ?? ""; } catch { /* ignora */ } }
  return `openid ${s || CLIENT_ID}`.trim();
}

export const AUTH_BASE = "https://id.trimble.com/oauth";

/** Indirizzo di ritorno dopo il login: la pagina stessa, senza parametri */
export const redirectUri = () => `${location.origin}${location.pathname}`;
