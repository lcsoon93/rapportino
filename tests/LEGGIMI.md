# Test

Nessun test contatta il progetto Supabase di produzione o Groq: database, utenti, limiti e modello
sono finti (server) oppure serviti da un finto Supabase dentro Playwright (browser).

| Comando | Cosa prova | Requisiti |
|---|---|---|
| `node --test tests/unit/*.test.mjs` e `node --experimental-strip-types --test tests/server/*.test.mts` | controllo automatico del rapportino (`tests/unit/`) e assistente AI lato server (`tests/server/`: permessi per ruolo, limiti, errori di Groq, risposte non valide, filtri della ricerca, predittiva, nessuna chiave nelle risposte o nei log) | Node 22 o successivo (usa `--experimental-strip-types` per importare i file `.ts` delle Edge Functions) |
| `node tests/e2e/ai.e2e.mjs`, `node tests/e2e/clienti.e2e.mjs`, `node tests/e2e/scheda-cliente.e2e.mjs` (scheda cliente: campi nuovi, lavori per scheda e per nome, filtri, impianti, documenti, ruoli, offline, database non aggiornato), `node tests/e2e/giornata.e2e.mjs` (La mia giornata: imprevisti, bozze, Veloce/Completo, ritorni da programmare, date locali), `node tests/e2e/workflow-operaio.e2e.mjs`, `node tests/e2e/schede-giornata.e2e.mjs` (orario delle schede: programmato, effettivo dal rapportino o neutro; stato invariato) (più operai, ritorni con risposta persa o errore nelle assegnazioni senza doppioni, ore sovrapposte, fine giornata), `node tests/e2e/pdf-giornata.e2e.mjs`, `node tests/e2e/rapportini-mese.e2e.mjs` (Stampe e report: mese predefinito locale, ritorno ad Altro, rimando a Cerca; PDF del mese: tutti/un operaio, ore effettive, esclusi, cambio mese e anno, mese vuoto, condivisione) e `node tests/e2e/ricerca.e2e.mjs`, `node tests/e2e/assenze.e2e.mjs` (ferie, malattia e permessi: operaio e amministratore, report ore con monte ore dovuto, PDF), `node tests/e2e/eliminazioni.e2e.mjs`, `nuovo-rapportino.e2e.mjs`, `cerca.e2e.mjs`, `home-menu.e2e.mjs` (uso quotidiano: eliminazioni con conferma, «per quale lavoro?», ricerca unica, Home «Oggi» e menu «+ Nuovo»; vedi `docs/semplificazione-ui.md`), `layout-pc.e2e.mjs` (layout da computer a 1440×900: menu laterale, misure col mouse, Oggi su due colonne, tendina «Nuovo», Agenda, settimana a sette colonne, Cerca a righe, pannello a destra, barra del rapportino; telefono invariato) | app nel browser con l'assistente: anteprima, conferma, Annulla, errori API, offline, foto, permessi dei tre ruoli, testi scappati, nessuna richiesta a Groq/Supabase veri; anagrafica clienti: omonimi, autocompletamento in rapportino e intervento, telefono, snapshot, offline e sincronizzazione senza doppioni, conflitti, permessi, compatibilità; orario della giornata in Oggi, report mensile e riepilogo nel PDF (in `pdf-giornata.e2e.mjs`); ricerca dal computer (`search.html`): accesso, operaio escluso, riepilogo, filtri, dettaglio con stampa, CSV e PDF materiali, solo letture | `npm ci --prefix tests` e `npx --prefix tests playwright install chromium` (Playwright 1.66.1 pinnato in `tests/package.json`); jsPDF è quello locale dell’app |
| `bash tests/sql/esegui.sh` | migrazioni su Postgres 16 locale + limiti dell'assistente + RLS per ruolo + anagrafica clienti (`tests/sql/clienti.sql`) + bot Telegram (`tests/sql/telegram.sql`) + assenze (`tests/sql/assenze.sql`: ruoli, orario del permesso, un giorno per persona, rollback) + scheda cliente (`tests/sql/scheda-cliente.sql`: campi nuovi, impianti, documenti e Storage per ruolo, rollback) + rollback e riapplicazione della migrazione clienti | locale: `pg_ctlcluster 16 main start`, utente `postgres`; CI: Postgres 16 con `PGHOST/PGPORT/PGUSER/PGPASSWORD` |

Controllo dei tipi delle Edge Functions (serve Deno): `deno check --frozen supabase/functions/*/index.ts`.

CI: `.github/workflows/ci.yml` esegue controlli statici P0 (`tests/ci/verifica-statica.sh`: niente
pagine legacy, niente librerie JS da CDN, SHA-256 delle copie vendor), unit, server, tutta la suite
E2E in Chromium, SQL su Postgres 16 (inclusa importazione storica in database separato) e Deno check.
La CI parte a ogni push su `main`/`test` e a ogni pull request; per rendere `main` protetta va poi
attivata nelle impostazioni GitHub la regola che richiede pull request e controlli CI verdi.

Niente `package.json` alla radice: Deno (e quindi `supabase functions deploy`) lo userebbe per
risolvere gli import `npm:` delle Edge Functions.

Nel test del PDF della giornata i contesti "telefono" hanno `isMobile`/`hasTouch` (condivisione o
download); il contesto "computer" usa `chromium.launch({ channel: "chromium" })`, che ha il visualizzatore
PDF, e intercetta la richiesta di stampa della cornice (in headless l'anteprima di stampa non esiste).

Nel test E2E il service worker è bloccato (`serviceWorkers: "block"`), altrimenti scavalcherebbe le
regole di Playwright. In WebKit va usato lo stesso contesto; in questo ambiente è installato solo Chromium.

### Importazione delle giornate della vecchia app (SQL)
`tests/sql/importa-rapporti-vecchi.sql` prova la migrazione `20261125090000_importa_rapporti_vecchi.sql` su un
PostgreSQL locale con lo schema del repository (schemi `auth`/`storage` ridotti al minimo): conteggi, nessun doppione
rieseguendo, ore (fascia della scheda / giornata con un solo cliente / nessuna ripartizione inventata), operai senza
account nelle note, foto e firme, nessuna notifica, `rapporti` intatta, operaio mappato in seguito, funzione non
eseguibile dall'app. Database vuoto -> migrazioni in ordine -> `psql -v ON_ERROR_STOP=1 -f tests/sql/importa-rapporti-vecchi.sql`.
`tests/sql/esegui.sh` lo esegue automaticamente in un secondo database isolato.

