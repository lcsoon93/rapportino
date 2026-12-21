// Ponte per gli attributi onclick/onchange/oninput dell'HTML.
// Con i moduli ES le funzioni non sono piu' globali: qui si espongono su window SOLO
// quelle richiamate dagli handler inline (in index.html e nell'HTML generato dai moduli).
// Se aggiungi un onclick="nuovaFunzione()" aggiungi qui anche nuovaFunzione.
import { mostraVista } from "./navigation.js";
import { attivaNotificheUI, disattivaNotificheUI, provaNotificaUI, vaiASezione } from "../modules/altro.js";
import { disegnaMese, disegnaSettimana, eliminaGiorno, eliminaGiornoMese, spostaMese, spostaSettimana } from "../modules/calendario.js";
import { apriCliente, chiudiSchedaCliente, eseguiRicerca, importaClientiUI, nuovoClienteUI, nuovoPerCliente } from "../modules/clienti.js";
import { apriGiornoHome, apriIntervento, cambiaOrarioGiorno, firmaIntervento, nuovoRapportino, ripristinaOrarioGiorno } from "../modules/dashboard.js";
import { aggiungiCliente, aggiungiFascia, aggiungiMateriale, aggiungiUrgenza, gestisciFoto, riprendiLavoro, spostaCliente, togliCliente, togliFascia } from "../modules/interventi.js";
import { aggiungiOperaio, togliOperaio } from "../modules/operai.js";
import { apriGiorno, copiaIeri, salvaGiornata, spostaGiorno, svuotaGiornata, vaiOggi } from "../modules/rapportini.js";
import { aggiungiSpesa, calcolaSpese, gestisciAllegatoSpesa, rimuoviAllegatoSpesa } from "../modules/spese.js";
import { esportaBackup, importaBackup } from "../services/backup.js";
import { inviaPDF, inviaPDFMese, inviaPDFSettimana, inviaTesto, inviaTestoMese, inviaTestoSettimana } from "../services/condivisione.js";
import { mostraFotoIntera } from "../services/immagini.js";
import { annullaFirmaOverlay, apriFirmaOverlay, chiudiFirmaOverlay, pulisciFirma, pulisciFirmaOverlay } from "../services/signature.js";
import { sincronizza } from "../services/sync.js";
import { oraAdesso } from "../utils/dom.js";
import { apriCambioPassword, apriPin, esciDallApp } from "../modules/accesso.js";
import { apriModuloIntervento, chiudiModuloIntervento, disegnaInterventi, spostaPeriodoInterventi } from "../modules/gestione-interventi.js";
import { aggiungiFotoRapportino, aggiungiMaterialeRapportino, aggiungiOreRapportino, apriRapportino, chiudiRapportino, completaRapportino, eliminaRapportinoAperto, impostaModalitaRapportino, inviaFotoOra, menuRapportino, nuovoRapportinoAutonomo, pdfRapportino, rapportinoPerIntervento, riapriRapportinoAperto, risolviConflitto, salvaBozzaRapportino } from "../modules/modulo-rapportino.js";
import { nuovoRapportinoGuidato } from "../modules/nuovo-rapportino.js";
import { apriCerca, apriSceltaMese, cercaDigitato, cercaScheda, disegnaCerca, interruttoreBozze, ordineCerca, scegliGiornoCerca, scegliMeseCerca, scegliOperaioCerca, spostaGiornoCerca, spostaMeseCerca, stampaMeseDaCerca, togliGiornoCerca } from "../modules/cerca.js";
import { disegnaArchivio, pdfRapporto, spostaMeseArchivio } from "../modules/consultazione.js";
import { apriMenuNuovo, segnaAssenza } from "../modules/menu-nuovo.js";
import { apriReportOre, azzeraPDFMese, condividiPDFMese, preparaPDFMese, spostaMesePDF, stampaPeriodo } from "../modules/stampa-mese.js";
import { disegnaOrarioGiornata } from "../modules/dashboard.js";
import { annullaModificaUtente, azioneUtente, generaPasswordIniziale, modificaUtente } from "../modules/utenti.js";
import { eliminaBozzaLocale, riprovaInvio, sincronizzaOra } from "../modules/lavoro.js";
import { azzeraFiltriStorico, cambiaDateStorico, cercaStorico, disegnaStorico, pdfClienteStorico, scegliMeseStorico } from "../modules/storico.js";
import { aiAssistente, aiControlloRapportino, aiFotoRapportino, aiPreparaIntervento, aiRicercaStorico, aiSuggerimentiRapportino, aiTestoRapportino, chiudiPannelloAI } from "../modules/assistente-ai.js";
import { apriPDFGiornata, azzeraPDFGiornata, condividiPDFGiornata, impostaPDFFoglioUnico, preparaPDFGiornata } from "../modules/stampa-giornata.js";
import { annullaDaDettaglio, apriDettaglioIntervento, apriFoglioGiornoCal, apriGiornoCal, chiudiDettaglioIntervento, eliminaDaDettaglio, modificaDaDettaglio, rapportinoDaDettaglio, spostaGiornoCal } from "../modules/agenda.js";

import { collegaBotTelegram, statoBotTelegram } from "../modules/telegram-bot.js";
import { apriFormAssenza, chiudiFormAssenza, dataAssenza, eliminaAssenzaUI, salvaAssenzaUI, tipoAssenza } from "../modules/assenze.js";

Object.assign(window, {
  collegaBotTelegram, statoBotTelegram,
  apriFormAssenza, chiudiFormAssenza, dataAssenza, eliminaAssenzaUI, salvaAssenzaUI, tipoAssenza,
  mostraVista,
  apriCerca, apriSceltaMese, cercaDigitato, cercaScheda, disegnaCerca, interruttoreBozze, ordineCerca, scegliGiornoCerca, scegliMeseCerca, scegliOperaioCerca, spostaGiornoCerca, spostaMeseCerca, stampaMeseDaCerca, togliGiornoCerca,
  vaiASezione, attivaNotificheUI, disattivaNotificheUI, provaNotificaUI,
  disegnaMese, disegnaSettimana, eliminaGiorno, eliminaGiornoMese, spostaMese, spostaSettimana,
  apriCliente, chiudiSchedaCliente, eseguiRicerca, importaClientiUI, nuovoClienteUI, nuovoPerCliente,
  apriGiornoHome, apriIntervento, cambiaOrarioGiorno, firmaIntervento, nuovoRapportino, ripristinaOrarioGiorno,
  aggiungiCliente, aggiungiFascia, aggiungiMateriale, aggiungiUrgenza, gestisciFoto, riprendiLavoro, spostaCliente, togliCliente, togliFascia,
  aggiungiOperaio, togliOperaio,
  apriGiorno, copiaIeri, salvaGiornata, spostaGiorno, svuotaGiornata, vaiOggi,
  aggiungiSpesa, calcolaSpese, gestisciAllegatoSpesa, rimuoviAllegatoSpesa,
  esportaBackup, importaBackup,
  inviaPDF, inviaPDFMese, inviaPDFSettimana, inviaTesto, inviaTestoMese, inviaTestoSettimana,
  mostraFotoIntera,
  annullaFirmaOverlay, apriFirmaOverlay, chiudiFirmaOverlay, pulisciFirma, pulisciFirmaOverlay,
  sincronizza,
  oraAdesso,
  apriCambioPassword, apriPin, esciDallApp,
  apriModuloIntervento, chiudiModuloIntervento, disegnaInterventi, spostaPeriodoInterventi,
  aggiungiFotoRapportino, aggiungiMaterialeRapportino, aggiungiOreRapportino, apriRapportino, chiudiRapportino, completaRapportino, impostaModalitaRapportino,
  eliminaRapportinoAperto, inviaFotoOra, menuRapportino, nuovoRapportinoAutonomo, nuovoRapportinoGuidato, pdfRapportino, rapportinoPerIntervento, riapriRapportinoAperto, risolviConflitto, salvaBozzaRapportino,
  eliminaBozzaLocale, riprovaInvio, sincronizzaOra,
  azzeraFiltriStorico, cambiaDateStorico, cercaStorico, disegnaStorico, pdfClienteStorico, scegliMeseStorico,
  disegnaArchivio, pdfRapporto, spostaMeseArchivio,
  apriMenuNuovo, segnaAssenza,
  apriReportOre, azzeraPDFMese, condividiPDFMese, preparaPDFMese, spostaMesePDF, stampaPeriodo, disegnaOrarioGiornata,
  annullaModificaUtente, azioneUtente, generaPasswordIniziale, modificaUtente,
  annullaDaDettaglio, apriDettaglioIntervento, apriFoglioGiornoCal, apriGiornoCal, chiudiDettaglioIntervento, eliminaDaDettaglio, modificaDaDettaglio, rapportinoDaDettaglio, spostaGiornoCal,
  apriPDFGiornata, azzeraPDFGiornata, condividiPDFGiornata, impostaPDFFoglioUnico, preparaPDFGiornata,
  aiAssistente, aiControlloRapportino, aiFotoRapportino, aiPreparaIntervento, aiRicercaStorico, aiSuggerimentiRapportino, aiTestoRapportino, chiudiPannelloAI
});
