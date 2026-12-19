# Ferie, malattia e permessi

Riquadro **«Ferie, malattia e permessi»** in **Oggi** (la Home), per tutti i ruoli; si apre anche da
**+ Nuovo** → «Ferie, malattia o permesso» e, per operaio e ufficio, dal pulsante «Ferie / permesso».

- **Chi segna**: ognuno le proprie assenze (operai e amministratore, cioè chi lavora sul campo);
  amministratore e azienda anche quelle degli operai (scelta «Operaio» nel modulo).
  Lo decidono le policy RLS della tabella `assenze`; l'app nasconde solo i controlli inutili.
- **Tipi**:
  - **Ferie** e **Malattia**: giornata intera, da un giorno a un periodo (dal–al, al massimo 62 giorni).
    Si segnano i giorni da lunedì a venerdì; un giorno singolo scelto vale anche di sabato o domenica.
  - **Permesso**: un giorno con l'orario (dalle–alle).
  - Note facoltative (300 caratteri).
- **Una assenza per persona e giorno**: i giorni già segnati non cambiano (l'app lo dice); per
  correggere si elimina e si risegna. Elimina: cestino sulla riga (un periodo intero, con conferma).
- **Elenco**: dal mese scorso ai prossimi tre mesi; giorni consecutivi (anche a cavallo del fine
  settimana) raggruppati in un periodo; l'amministratore e l'azienda vedono il nome dell'operaio.
- Serve la connessione (le assenze non passano dalla coda del telefono).

## Report e PDF

- **Report ore del mese** (Altro → Stampe e report → Mese → *Report ore del mese*): per ogni operaio le assenze del
  mese («ferie 3 g. · malattia 1 g. · permesso 3 ore»), anche per chi non ha lavorato. Con
  «Confronta con il monte ore» il monte dovuto di ciascuno è *giorni lavorativi × 9 ore* **meno** le sue
  assenze nei giorni lavorativi (ferie e malattia = 9 ore al giorno; permesso = le sue ore, al massimo 9).
- **PDF report ore**: in fondo la sezione «Ferie, malattia e permessi» con i giorni.
- **PDF dei rapportini del mese**: tabella «Ferie, malattia e permessi» (tutti o l'operaio scelto;
  l'operaio vede solo le sue).

## Database

Migrazione `supabase/migrations/20261202090000_assenze.sql` (solo tabella nuova, trigger e policy;
nessun dato esistente modificato; ripetibile). Annullamento:
`supabase/rollback/20261202090000_assenze_rollback.sql` (elimina anche le assenze segnate).

| Colonna | |
|---|---|
| `operaio_id`, `data` | persona e giorno (unici insieme; non cambiano dopo l'inserimento) |
| `tipo` | `ferie`, `malattia`, `permesso` |
| `dalle`, `alle` | solo per il permesso (obbligatori, fine dopo l'inizio) |
| `note`, `creato_da`, `creato_il`, `aggiornato_il` | `creato_da` e le date le imposta il server |

Policy: lettura delle proprie (account attivo) o di tutti per chi pianifica (`pianifica()`: admin,
company); inserimento, modifica ed eliminazione delle proprie per chi compila (`compila()`: admin,
worker) o di tutti per chi pianifica. Si segnano solo per account attivi `worker` o `admin`. Nessun accesso `anon`.

## Test

`node --test tests/unit/assenze.test.mjs` (periodi, fine settimana, permesso, ore, riepilogo,
raggruppamento), `bash tests/sql/esegui.sh` (`tests/sql/assenze.sql`: permessi per ruolo, orario,
un giorno per persona, identità imposta, disattivati, anon, rollback e riapplicazione) e
`JSPDF=<jspdf.umd.min.js 2.5.1> node tests/e2e/assenze.e2e.mjs` (operaio e amministratore nel browser,
report ore con monte ore dovuto, PDF).
