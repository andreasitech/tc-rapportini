// Configurazione dell'app registrata nella Trimble Developer Console (tipo End-User App).
// Il Client ID non è un segreto: con il flusso PKCE il client secret non serve e non va mai messo qui.

/** Client ID dell'app "Rapportini di cantiere". Vuoto = modalità demo con dati di esempio. */
export const CLIENT_ID = "";

/** Scope richiesti a Trimble ID: openid + lo scope dell'app indicato nella Developer Console */
export const SCOPE = "openid";

export const AUTH_BASE = "https://id.trimble.com/oauth";

/** Indirizzo di ritorno dopo il login: la pagina stessa, senza parametri */
export const redirectUri = () => `${location.origin}${location.pathname}`;
