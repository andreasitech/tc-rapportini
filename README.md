# Rapportini di cantiere

App web per smartphone con cui il capocantiere (o un delegato) compila il rapportino giornaliero. I dati vengono salvati nel progetto Trimble Connect. Si può aggiungere alla schermata Home come un'app.

https://andreasitech.github.io/tc-rapportini/

## Cosa contiene un rapportino

- meteo (condizione, temperature, giornata lavorabile)
- maestranze per impresa (persone, ore), precompilate dal giorno precedente
- mezzi con le ore; con **Da WorksManager** si aggiungono le macchine del progetto WorksManager collegato (estensione *Macchine*) che hanno trasmesso nel giorno del rapportino (l'API dà solo l'ultima trasmissione e non le ore, che restano da inserire)
- lavorazioni eseguite, scelte dal cronoprogramma salvato con l'estensione *Cronoprogramma dal modello*: quantità fatta oggi oppure avanzamento totale in %, con il progressivo rispetto alla quantità prevista; ammesse lavorazioni fuori programma
- problemi e sospensioni con causa e ore perse
- note e foto (ridotte sul telefono a 1600 px prima del caricamento)
- stato: bozza → inviato → approvato (un rapportino approvato non si modifica più)

## Schermata Macchine

Dal pulsante **🚜 Macchine** in alto: le macchine WorksManager del cantiere (stesso progetto collegato con l'estensione *Macchine* in Trimble Connect). Mostra macchine attive oggi, dispositivi senza segnale da più di un giorno, **design caricati in versioni diverse** (con le macchine sulla versione vecchia), mappa con l'ultima posizione e l'elenco dei dispositivi. Si aggiorna ogni 2 minuti mentre è aperta. La libreria della mappa (Leaflet) si carica solo qui.

## Dove finiscono i dati

Nel progetto Trimble Connect scelto:

- `Rapportini/Rapportino AAAA-MM-GG.pdf`: il rapportino impaginato con le foto, creato all'invio e aggiornato all'approvazione
- `Rapportini/Dati/Rapportino AAAA-MM-GG.json`: i dati, letti dall'app e dalla dashboard di avanzamento; per ogni data vale il file più recente
- `Rapportini/Foto/AAAA-MM-GG - NN.jpg`
- il cronoprogramma viene letto dall'ultima versione in `Cronoprogramma/`

Finché un rapportino non è salvato nel progetto, la bozza resta nel telefono: niente si perde senza rete.

## Accesso

Trimble ID con Authorization Code + PKCE, senza client secret. Configurazione in `src/config.ts`: scope `openid connect` (scope del prodotto Trimble Connect; per le prove `?scope=VALORE` nell'indirizzo), `CLIENT_ID` dell'app *End-User App* registrata nella Trimble Developer Console, con redirect URI `https://andreasitech.github.io/tc-rapportini/`. Con `CLIENT_ID` vuoto, oppure aprendo l'indirizzo con `?demo`, l'app funziona in **modalità demo** con dati salvati nel browser (`?demo=0` per uscire).

## Sviluppo

```bash
npm install
npm run dev      # http://localhost:5175
npm run build
```

Ogni push su `main` viene pubblicato su GitHub Pages. Quando esce una versione nuova, l'app mostra la barra «Nuova versione disponibile».

## Struttura

| File | Cosa fa |
|---|---|
| `src/auth.ts` | accesso con Trimble ID (PKCE), rinnovo del token |
| `src/store.ts` | lettura e scrittura nel progetto Trimble Connect; versione demo nel browser |
| `src/report.ts` | formato del rapportino, lettura del cronoprogramma, progressivi |
| `src/machines.ts`, `src/sm/` | schermata Macchine e accesso all'API WorksManager (Civil Site Management) |
| `src/pdf.ts` | PDF del rapportino (jsPDF, caricato solo quando serve) |
| `src/main.ts` | interfaccia |
