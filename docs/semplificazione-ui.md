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
- `scegli({ titolo, nota, gruppi })`: foglio dal basso con righe da toccare (un tocco = una scelta);
  risponde con il valore scelto, oppure `null` (×, Esc, tocco fuori).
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

## Passo B — Nuovo rapportino guidato e nomi chiari

### «Nuovo rapportino»: una sola domanda

`nuovoRapportinoGuidato(cliente?)` in `js/modules/nuovo-rapportino.js`, usato da Giornata, Home,
«Il mio lavoro» e dal pulsante «Rapportino» della scheda cliente. Chiede **"per quale lavoro?"**:

- **I tuoi interventi di oggi** ancora da rendicontare: assegnati a me (o con un mio rapportino),
  esclusi gli annullati e quelli in cui il mio rapportino è già completato. Prima quelli con una
  **bozza da riprendere**, poi per orario (senza orario in fondo);
- **Altri interventi di oggi** (solo chi gestisce gli interventi, cioè l'amministratore), con "Di
  *operaio*";
- **Oppure → Lavoro non programmato** (imprevisto o chiamata del momento).

Scegliendo un intervento si usa `rapportinoPerIntervento`: se c'è già una bozza (sul telefono o sul
server) la riprende, altrimenti prepara un rapportino collegato con i dati del cliente. Niente viene
scritto sul server finché non si salva.

Casi particolari:

- **niente da proporre** → si apre subito il rapportino non programmato (nessuna domanda inutile);
- **senza rete** → avviso "Senza rete non vedo gli interventi di oggi…" e solo «Lavoro non programmato»;
- **dalla scheda cliente** → solo gli interventi di oggi di quel cliente (per scheda d'anagrafica, o per
  nome senza maiuscole/spazi); il rapportino non programmato parte con il cliente già scritto;
- doppio tocco → un solo foglio.

L'ufficio (company) non compila rapportini: il pulsante non compare (`data-permesso="rapportini.compila"`).
Per l'operaio, che non programma interventi, «Nuovo rapportino» è il pulsante in evidenza.

### Nomi chiari

| Prima | Dopo |
|---|---|
| Registra imprevisto | **Nuovo rapportino** (guidato) |
| Programma intervento | **Nuovo intervento** |
| Annulla (per chiudere i moduli intervento, assenza, cliente, utente) | **Chiudi** |
| 🔍 sulle schede degli interventi | **Dettagli** |
| 🗑 sui ritorni da programmare | **Elimina** scritto |

"Annulla" resta solo dove vuol dire davvero annullare (es. «Annulla intervento»).
`window.registraImprevisto` resta come vecchio nome e apre il flusso guidato.

Test: `tests/e2e/nuovo-rapportino.e2e.mjs` (operaio, amministratore, ufficio; ordine e filtri delle
proposte, bozza ripresa, senza rete, nessuna proposta, scheda cliente, Esc/×/tocco fuori, nomi).
Aggiornati `giornata`, `workflow-operaio` e `clienti` (scelgono «Lavoro non programmato» quando il
foglio lo chiede).

## Passo C — Una sola ricerca: «Cerca»

Nel menu in basso **Cerca** prende il posto di **Clienti** (anche l'operaio ora ha Cerca). La scheda
(`js/modules/cerca.js`, vista `cerca`) ha tre linguette e **un solo campo di testo**; l'ultima linguetta
usata si ricorda sul telefono (solo comodità). Altro → Anagrafica clienti apre la linguetta Clienti
(`apriCerca("clienti")`).

### Rapportini

- Senza scrivere: i rapportini del **mese** (‹ Dicembre 2026 ›, scritto in italiano qualunque sia la
  lingua del telefono), raggruppati per giorno ("Oggi · giovedì 17", "Ieri · …"), i più recenti in alto.
- Scrivendo: ricerca in **tutti i mesi**, anche negli anni passati. Il server filtra con la parola più
  lunga (`or=(cliente|indirizzo|attivita|note|tipologia ilike *parola*)`, `cercaRapportini` in
  `api-lavori.js`, massimo 300 righe dalla più recente). Poi il telefono controlla **tutte** le parole,
  senza maiuscole e accenti, anche nei materiali, nella descrizione dell'intervento e nei nomi degli
  operai (`cerca-logica.js`). I nomi degli operai non vanno al server: scrivendo solo un nome si guardano
  i 300 rapportini più recenti.
- Filtri rapidi: **operaio** (solo chi consulta tutti i rapportini) e **Solo bozze**.
- Ogni riga: cliente; operai con gli orari (l'operaio vede solo gli orari); il lavoro; i badge per lo
  stato, le foto e "Non programmato". Toccando la riga si apre il rapportino, e **Indietro** riporta a
  Cerca.
- **⋯** sulla riga:
  - **Apri**;
  - **Scarica PDF**: apre il rapportino e prepara il PDF di sempre;
  - **Elimina rapportino**: stessa conferma e stesse regole del passo A (`eliminaRapportinoDaElenco`,
    `motivoNonEliminabileDi`); è spenta con il motivo quando il database non lo consente. L'ufficio
    non la vede.
- **Stampa il mese (PDF)** (senza testo, se ci sono completati): porta a Rapportini → Stampa e report →
  Mese, con lo stesso mese e lo stesso operaio, e prepara il PDF.
- Senza rete: "Senza rete la ricerca non è disponibile…" (le bozze del telefono restano nella Giornata).

Limiti noti: il server non cerca dentro i materiali (colonna JSON) e non ignora gli accenti. Una parola
che compare solo nei materiali si trova se c'è anche un'altra parola presente nel testo.

### Clienti

È l'anagrafica di sempre (`clienti.js`), con:

- le **azioni rapide** sotto ogni riga: **Chiama** (se c'è il telefono), **Intervento** (modulo già
  compilato, per chi pianifica), **Rapportino** (flusso guidato del passo B, per chi compila) e
  **Storico** (scheda cliente aperta su Lavori);
- **Nuovo cliente «…»** in fondo, quando si cerca un nome che non c'è (chi può creare clienti).

### Interventi

- Senza scrivere: gli interventi del mese in **ordine di agenda** (giorni e orari crescenti).
- Scrivendo: ricerca in tutte le date, i più recenti in alto (`cercaInterventi`, stessa regola sulla
  parola).
- Toccando un intervento si apre la sua scheda (dettaglio con le azioni del passo A).

Test:

- `tests/unit/cerca.test.mjs`: parole, dove si cerca, giorni, mesi;
- `tests/e2e/cerca.e2e.mjs`: amministratore, operaio, ufficio; filtro `or` sul server; eliminazione da
  ⋯; stampa del mese; azioni rapide; Nuovo cliente «…»; interventi; tastiera; senza rete.

Aggiornati `clienti` e `scheda-cliente`, che aprono la linguetta Clienti.
