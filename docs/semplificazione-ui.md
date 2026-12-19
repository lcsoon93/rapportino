# Semplificazione dell'uso quotidiano

Proposte approvate dall'utente sui mockup (dicembre 2026), applicate a passi separati, ognuno con i
suoi test. Nessun cambiamento al database: chi può fare cosa resta deciso dalle policy RLS già
esistenti. L'interfaccia mostra solo le azioni che il ruolo può usare e, quando un'azione esiste ma
non è possibile, la mostra **spenta con il motivo** invece di nasconderla.

Componenti comuni in `js/core/fogli.js`:

- `menuAzioni(ancora, voci)`: menu "⋯" accanto al pulsante (Esc o tocco fuori lo chiudono, frecce
  su/giù tra le voci). Una voce `spenta` resta visibile con il `motivo` e non fa nulla.
- `conferma({ titolo, riepilogo, avviso, si, no, tono })`: domanda dal basso con il riepilogo di cosa
  cambia. I pulsanti dicono l'azione ("Sì, elimina" / "No, tienilo"); il fuoco parte dalla scelta
  prudente. Sostituisce i `confirm()` del browser per le eliminazioni.
- `avvisoBreve(testo)`: messaggio in basso che sparisce da solo (es. "Rapportino eliminato.").

## Passo A — Eliminazioni chiare

### Rapportino: menu ⋯

Nel rapportino aperto, il pulsante **⋯** accanto al titolo apre:

- **Scarica PDF** (spenta finché il rapportino non è sul server: "Prima salva il rapportino sul server");
- **Riapri per modificare** (rapportino completato, solo chi ha `rapportini.riapri`);
- **Elimina rapportino** (in rosso), per chi compila o è amministratore. Spenta, con il motivo, quando
  il database non lo consentirebbe:
  - "Già completato: può eliminarlo solo l'amministratore. Le tue bozze puoi eliminarle tu.";
  - "È di *nome*: può eliminarlo solo chi l'ha scritto o l'amministratore.".
  L'ufficio (company) non compila e non elimina: la voce non compare.

In basso, con il rapportino in bozza, restano solo **Salva bozza** e **Completa**; a rapportino
completato restano **PDF** (e **Riapri** per l'amministratore).

Regole (policy `rapportini_eliminazione`, invariata): amministratore → qualsiasi rapportino;
autore → le proprie **bozze**. La policy dello Storage per le foto (`modifica_rapportino`) è la stessa.

Conferma: cliente; data, operai con orari e totale; stato, numero di foto, intervento collegato.
Avvisi: "Non si può recuperare.", "Vengono eliminate anche le foto.", "Le sue ore escono dal report del
mese." (oppure, se non è mai stato inviato, "viene tolto da questo telefono"), "L'intervento resta in
agenda, senza questo rapportino.".

Eliminazione (`eliminaRapportinoOvunque` in `services/sinc-rapportini.js`), sotto lo stesso blocco
dell'invio automatico (nessun invio in corso può ricrearlo):

1. se è sul server: file delle foto dallo Storage, poi la riga `rapportini` con `select=id` per sapere
   quante righe ha davvero eliminato il database (0 = non consentito → messaggio, niente cambia);
2. poi la copia del telefono (bozza e foto in coda) e il ritorno "da ultimare" non ancora programmato.

Lo stato dell'intervento collegato lo ricalcola il trigger `rapportini_stato_intervento`.
Senza rete l'eliminazione dal server non avviene e lo dice ("Nessuna connessione…").

### Intervento: una scheda, tutte le azioni

Le schede di Agenda → Elenco non hanno più pulsanti: si tocca la scheda e si apre il dettaglio
(lo stesso foglio aperto da Home, Calendario e ricerca). Sotto "Altre azioni":

- **Annulla intervento** (chi pianifica, intervento non completato): "Resta in agenda barrato; gli
  operai lo vedono annullato. Si può ripristinare." Conferma con "Sì, annulla" / "No, lascialo".
- **Ripristina intervento** (intervento annullato): senza conferma, non perde nulla.
- **Elimina intervento** (solo amministratore, permesso `interventi.elimina`): conferma con chi lo perde
  dall'agenda e il consiglio di annullarlo se il lavoro è solo saltato. Se ci sono rapportini resta
  spenta: "Ha 1 rapportino (Mario, 17/12): eliminalo prima, oppure usa «Annulla intervento»."
  (il database lo impedisce comunque: `rapportini.intervento_id … on delete restrict`).

`eliminaIntervento` usa `select=id`: 0 righe → "questo account non può eliminarlo".
Dopo ogni azione la vista sotto il foglio si ridisegna (`ridisegnaVista` in `core/navigation.js`).

Test: `tests/e2e/eliminazioni.e2e.mjs` (amministratore, operaio, ufficio; foto dallo Storage, 0 righe,
bozza mai inviata, Annulla/Ripristina/Elimina, voci spente con il motivo).
