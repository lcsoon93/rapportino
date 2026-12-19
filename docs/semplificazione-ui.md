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
- **Giorno**: accanto al mese. Scelto un giorno, il mese lascia il posto a ‹ gio 17 dic › ×: le frecce
  passano al giorno prima o dopo, × torna a tutto il mese. Il server legge solo quel giorno; scegliere un
  giorno di un altro mese porta lì anche il mese. Mese e giorno valgono anche per la linguetta
  Interventi. Scrivendo nel campo il giorno non conta (si cerca in tutti i mesi). Con un giorno scelto,
  «Stampa il giorno (PDF)» porta a Stampe e report → Giorno con lo stesso giorno e operaio.
- Ogni riga: cliente; operai con gli orari (l'operaio vede solo gli orari); il lavoro; i badge per lo
  stato, le foto e "Non programmato". Toccando la riga si apre il rapportino, e **Indietro** riporta a
  Cerca.
- **⋯** sulla riga:
  - **Apri**;
  - **Scarica PDF**: apre il rapportino e prepara il PDF di sempre;
  - **Elimina rapportino**: stessa conferma e stesse regole del passo A (`eliminaRapportinoDaElenco`,
    `motivoNonEliminabileDi`); è spenta con il motivo quando il database non lo consente. L'ufficio
    non la vede.
- **Stampa il mese (PDF)** (senza testo, se ci sono completati): porta a Stampe e report → Mese (passo D),
  con lo stesso mese e lo stesso operaio, e prepara il PDF.
- Senza rete: "Senza rete la ricerca non è disponibile…" (le bozze del telefono restano in Oggi).

Limiti noti: il server non cerca dentro i materiali (colonna JSON) e non ignora gli accenti. Una parola
che compare solo nei materiali si trova se c'è anche un'altra parola presente nel testo.

### Clienti

È l'anagrafica di sempre (`clienti.js`), con:

- le **azioni rapide** sotto ogni riga: **Chiama** (se c'è il telefono), **Intervento** (modulo già
  compilato, per chi pianifica), **Rapportino** (flusso guidato del passo B, per chi compila) e
  **Storico** (scheda cliente aperta su Lavori);
- **Nuovo cliente «…»** in fondo, quando si cerca un nome che non c'è (chi può creare clienti).

### Interventi

- Senza scrivere: gli interventi del mese (o del giorno scelto) in **ordine di agenda** (giorni e orari crescenti).
- Scrivendo: ricerca in tutte le date, i più recenti in alto (`cercaInterventi`, stessa regola sulla
  parola).
- Toccando un intervento si apre la sua scheda (dettaglio con le azioni del passo A).

Test:

- `tests/unit/cerca.test.mjs`: parole, dove si cerca, giorni, mesi, giorno prima/dopo (anche con l'ora legale);
- `tests/e2e/cerca.e2e.mjs`: amministratore, operaio, ufficio; filtro `or` sul server; filtro per
  giorno (rapportini, interventi, stampa del giorno); eliminazione da ⋯; stampa del mese; azioni rapide;
  Nuovo cliente «…»; interventi; tastiera; senza rete.

Aggiornati `clienti` e `scheda-cliente`, che aprono la linguetta Clienti.

## Passo D — Home «Oggi» con 4 pulsanti e menu in basso nuovo

### Menu in basso

Cinque voci, **nelle stesse posizioni per tutti i ruoli**: **Oggi · Agenda · + Nuovo · Cerca · Altro**
(`NAV` in `js/core/permessi.js`, `costruisciNav` in `navigation.js`). "Giornata" si chiama **Oggi**; la voce
"Rapportini" non c'è più: l'elenco è in Cerca, le stampe in Altro.

**+ Nuovo** è il pulsante tondo al centro (sul computer è il pulsante pieno in cima al menu laterale e il
foglio si apre come tendina sotto di lui).
Apre il foglio «Cosa vuoi creare?» (`js/modules/menu-nuovo.js`, con `scegli()`) con le sole voci del ruolo:

| Voce | Amministratore | Ufficio | Operaio |
|---|---|---|---|
| Nuovo intervento | sì | sì | — |
| Nuovo rapportino (flusso guidato del passo B) | sì | — | sì |
| Nuovo cliente (scheda nuova dell'anagrafica) | sì | sì | sì |
| Ferie, malattia o permesso | sì | sì | sì |

Ferie, malattia o permesso apre il modulo che sta in Oggi, già pronto, e lo porta in vista dopo che la
schermata ha finito di caricare (`segnaAssenza`). Un doppio tocco su + Nuovo apre un solo foglio.

### Oggi

- In alto **4 riquadri grandi** con le cose di ogni giorno: quelli permessi al ruolo, nell'ordine
  dell'HTML, al massimo 4 (`disegnaAzioni` in `giornata.js`):
  - amministratore: Nuovo intervento · Nuovo rapportino · Cerca rapportino · Cerca cliente;
  - ufficio: Nuovo intervento · Cerca rapportino · Cerca cliente · Ferie / permesso;
  - operaio: Nuovo rapportino · **I miei rapportini** · Cerca cliente · Ferie / permesso.
  
  Le azioni "Nuovo" sono piene (verdi); le ricerche aprono Cerca sulla linguetta giusta. Due riquadri per
  riga sul telefono, quattro su una riga da tablet e computer.
- I quattro riquadri numerici diventano **una riga**: "3 interventi · 1 completato · 🕒 1h 30m". Lo stato
  di ogni lavoro (in corso, da iniziare…) resta scritto sulla sua scheda.
- "Bozze da completare" si chiama **Da finire**, con il numero ("1 bozza") e **Riprendi** su ogni bozza.
- Il resto della schermata non cambia (interventi di oggi, imprevisti, ritorni, assenze, da inviare).

### Altro e Stampe e report

- La vista `rapporti` diventa **Stampe e report**: PDF del giorno e del mese, report ore (come prima),
  con il ritorno ad Altro e in fondo il rimando «Cerchi un rapportino? → Cerca». L'elenco dei rapportini
  con i filtri per giorno, stato e operaio è stato tolto: la stessa ricerca è in Cerca (raggruppata per
  giorno, con operaio e Solo bozze).
- **Altro** si riordina: in cima **Stampe e report** (con l'impostazione "Foglio unico"), poi
  Consultazione, Assistente AI, Amministrazione; nella seconda colonna Account, Vecchia app, Informazioni.
- Nel menu in basso, Stampe e report e il Report ore del mese evidenziano **Altro**; un rapportino aperto
  non evidenzia nessuna voce.

Test:

- `tests/e2e/home-menu.e2e.mjs` (nuovo): menu uguale per i tre ruoli, voci di + Nuovo per ruolo, riquadri
  per ruolo, riga dei numeri, Da finire, assenza da un'altra schermata, nuovo cliente, Stampe e report in
  Altro, menu laterale sul computer;
- aggiornati `nuovo-rapportino` (riquadri al posto dei pulsanti), `giornata` (contatore "in corso" tolto),
  `rapportini-mese` (al posto dei filtri dell'elenco: Stampe e report, ritorno ad Altro, rimando a Cerca)
  e i commenti di `pdf-giornata`.

## Layout da computer

Sul computer l'app era il telefono ingrandito: comandi da dito, pulsanti a tutta larghezza, una colonna di
schede, settimana in verticale, barra in basso fuori asse. Ora (da 1200 px, col mouse da 960 px):

- **menu laterale da applicazione**: marchio e utente in alto, **+ Nuovo** pulsante pieno sopra le voci,
  voci a elenco con la riga attiva evidenziata; «Cosa vuoi creare?» si apre come tendina sotto «Nuovo»;
- **misure da scrivania** col mouse: campi e pulsanti alti 40 px, pulsanti delle schede della misura del
  testo e a destra, righe più basse con evidenziazione al passaggio del mouse;
- **Oggi**: numeri del giorno accanto al saluto, le 4 cose come pulsanti larghi e bassi, sotto il lavoro di
  oggi a sinistra e una colonna a destra con prossimi giorni, ritorni, assenze, orario e "da inviare";
- **Agenda**: titolo e viste sulla stessa riga, barra con periodo, filtro e «Nuovo intervento»; la
  **settimana a sette colonne** (oggi evidenziato, sabato e domenica in grigio chiaro); il mese a tutta
  larghezza;
- **Cerca**: schede e campo sulla stessa riga; ogni rapportino o intervento è **una riga** (cliente, orari e
  lavoro, stato); i clienti con indirizzo, telefono e azioni rapide sulla stessa riga;
- **dettaglio intervento e scheda cliente** in un pannello a destra: l'elenco resta visibile;
- **rapportino**: due colonne e azioni in basso a destra, allineate al modulo.

Sul telefono e sul tablet touch non cambia nulla. Solo CSS (`css/responsive.css`), più due contenitori in
Oggi (`.mg-principale`, `.mg-lato`: sul telefono stesso ordine di prima) e l'opzione `ancora` di `scegli()`.

Test: `tests/e2e/layout-pc.e2e.mjs` (nuovo, 12 prove a 1440×900 e sul telefono).
