# Rapportino — COMP.HAS assistance SRL

Web app per i rapporti di lavoro: interventi, rapportini con orari, materiali, foto e firma, PDF,
anagrafica clienti, ferie e permessi, notifiche, assistente AI e bot Telegram. Pensata per iPhone,
usabile anche dal computer. Pubblicata con GitHub Pages: https://lcsoon93.github.io/rapportino/

- **Tecnologia**: HTML, CSS e JavaScript a moduli ES, senza framework né build. jsPDF 4.2.1 e
  supabase-js 2.120.1 sono copie locali pinnate in `js/vendor/` (versioni e SHA-256 in
  `js/vendor/LEGGIMI.txt`); nessuna libreria JavaScript arriva da CDN e jsPDF si carica solo
  alla generazione del PDF. Pagine con Content-Security-Policy e referrer policy via meta tag.
  Backend: Supabase
  (database con RLS, Auth, Storage, Edge Functions).
- **Accesso**: username e password, oppure PIN di 6 cifre. Nessuna registrazione pubblica.
- **Ruoli**: `admin` (amministratore, lavora anche come operaio), `company` (ufficio), `worker` (operaio).

## Come si usa

Menu in basso, uguale per tutti: **Oggi · Agenda · + Nuovo · Cerca · Altro**.

| Schermata | Cosa c'è |
|---|---|
| **Oggi** | 4 pulsanti per le cose di ogni giorno (secondo il ruolo), interventi di oggi, imprevisti, **Da finire** (bozze), ritorni da programmare, ferie e permessi, rapportini ancora da inviare dal telefono |
| **Agenda** | interventi in elenco, per giorno, settimana e mese; dal giorno, «Invia PDF» della giornata |
| **+ Nuovo** | intervento, rapportino (chiede «per quale lavoro?»), cliente, ferie/malattia/permesso: solo le voci del ruolo |
| **Cerca** | una sola ricerca su rapportini, clienti e interventi; dal menu ⋯ PDF ed eliminazione |
| **Altro** | Stampe e report (PDF del giorno e del mese, report ore), storico, assistente AI, utenti, bot Telegram, account, archivio della vecchia app |

Chi può fare cosa:

| Funzione | Amministratore | Ufficio | Operaio |
|---|---|---|---|
| Programmare e assegnare interventi | sì | sì | — |
| Compilare rapportini (anche senza rete) | sì | — | sì, i propri |
| Vedere i rapportini | tutti | tutti | i propri |
| Anagrafica clienti | tutto | crea e modifica | consulta e crea |
| Ferie, malattia, permessi | di tutti | di tutti | i propri |
| Report ore del mese, orario della giornata | sì | — | — |
| Gestione utenti, bot Telegram | sì | — | — |

Sul computer l'app ha un layout da scrivania: menu laterale con «+ Nuovo», Oggi su due colonne, settimana a
sette colonne, Cerca a righe di tabella, dettagli in un pannello a destra; i pulsanti PDF aprono la stampa.
Amministratore e ufficio hanno anche `search.html` (riepilogo del mese, filtri, export dei materiali).

## Ore: una regola sola

- **Dal cliente**: l'orario segnato nel rapportino (dalle–alle) e la durata, stampati nella pagina del cliente.
- **Giornata**: 08:00–17:00 = 9 ore per ogni operaio che ha lavorato quel giorno. Si cambia solo da Oggi
  («Orario della giornata»), giorno per giorno; lì c'è anche «Escludi dal monte ore».
- **Assenze**: ferie, malattia e permessi si tolgono dal monte ore nel report del mese.
- Il rapportino si completa anche senza ore (il controllo mostra solo un'attenzione); un operaio senza
  orario non compare negli orari del cliente.
- Le giornate della vecchia app restano consultabili in Altro → Archivio e contano nel report mensile.

## Sicurezza in breve

- La protezione vera è nel database (RLS e trigger); l'interfaccia nasconde solo ciò che il ruolo non usa
  (`js/core/permessi.js`).
- Nessuna password o chiave segreta nel codice: service_role, chiave Groq e token Telegram stanno solo nei
  secret di Supabase. Nel frontend c'è solo la chiave pubblica «anon».
- Account disattivati e password temporanee scadute non entrano.

## Struttura

| Percorso | Contenuto |
|---|---|
| `index.html`, `css/`, `js/` | l'app: `js/core` (avvio, navigazione, permessi), `js/modules` (schermate), `js/services` (dati, sincronizzazione, PDF), `js/utils` |
| `search.html` | ricerca dal computer (amministratore e ufficio) |
| `sw.js`, `manifest.webmanifest`, `assets/` | app installabile, icone e logo |
| `supabase/migrations`, `supabase/rollback` | schema del database, in ordine di data, con i rollback |
| `supabase/functions` | Edge Functions: `accesso`, `pin`, `cambia-password`, `utenti`, `inizializza`, `notifiche`, `ai`, `telegram` |
| `tests/` | test unitari, delle Edge Functions, end-to-end (browser) e SQL |
| `docs/` | documentazione (sotto) |

Dove mettere le mani:

- Nuova schermata → `js/modules/`; servizio usato da più schermate → `js/services/`; funzione pura → `js/utils/`.
- Funzioni chiamate da `onclick` nell'HTML → esporle in `js/core/azioni-html.js`.
- Fogli e menu comuni (⋯, conferme, scelte) → `js/core/fogli.js`.
- PDF → `js/services/pdf/` (stile comune in `comune.js`); stampa sul computer → `js/services/stampa.js`.
- Stili: `css/variables.css` (colori), `components.css`, `responsive.css`.

## Eseguire, provare, pubblicare

```
python3 -m http.server 8000                                   # poi http://localhost:8000/ (i moduli non vanno da file://)
node --test tests/unit/*.test.mjs                             # logica pura
node --experimental-strip-types --test tests/server/*.test.mts   # Edge Functions ai e telegram (Node 22+)
npm ci --prefix tests && npx --prefix tests playwright install chromium
for f in tests/e2e/*.e2e.mjs; do node "$f" || break; done        # app nel browser (Playwright)
bash tests/sql/esegui.sh                                      # migrazioni e RLS su Postgres 16 locale
```

Nessun test tocca la produzione: Supabase e Groq sono finti. Dettagli in `tests/LEGGIMI.md`.
La CI GitHub Actions (`.github/workflows/ci.yml`) esegue controlli statici, unit, server, E2E
Chromium, SQL su Postgres 16 e `deno check` a ogni push su `main`/`test` e a ogni pull request.

Pubblicazione:

- **App**: merge/push su `main` solo con CI verde (GitHub Pages, aggiornamento in pochi minuti).
  Il ramo `test` serve per provare le novità senza modificare l'app pubblicata.
- **Database**: le migrazioni di `supabase/migrations`, in ordine, prima del frontend che le usa.
- **Edge Functions**: `supabase functions deploy <nome>`.

## Documentazione

| File | Contenuto |
|---|---|
| `docs/tecnico.md` | struttura dei file, dipendenze ed eventi, formato dei dati, sicurezza, notifiche, computer e `search.html`, anagrafica, AI, messa in produzione |
| `docs/interventi-rapportini.md` | modello dati, regole del database, migrazioni e rollback con SQL completo |
| `docs/semplificazione-ui.md` | uso quotidiano: Oggi, + Nuovo, Cerca, eliminazioni, Stampe e report |
| `docs/assenze.md` | ferie, malattia e permessi: chi li segna, regole, report ore |
| `docs/telegram.md` | bot Telegram: rapportini e interventi da messaggi e vocali, attivazione, costi |
| `docs/flussi-ricorrenti.md` | progetto (non ancora realizzato): manutenzioni e interventi periodici |
| `docs/verifica-pre-produzione.md` | documento storico del rilascio di login e ruoli |
| `docs/briefing.md` | riepilogo del progetto per chi riprende il lavoro |
| `tests/LEGGIMI.md` | come eseguire i test |
