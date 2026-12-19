// «+ Nuovo»: il pulsante tondo al centro del menu in basso, uguale in ogni schermata (sul computer il
// pulsante pieno in cima al menu laterale, con il foglio aperto come tendina sotto di lui).
// Apre un foglio con le sole cose che il ruolo può creare (le regole vere restano le policy sul server):
//   amministratore: intervento, rapportino, cliente, assenza
//   ufficio:        intervento, cliente, assenza
//   operaio:        rapportino, cliente, assenza
// Anche il riquadro «Ferie / permesso» della Home passa da segnaAssenza().
import { puo } from "../core/permessi.js";
import { scegli } from "../core/fogli.js";
import { mostraVista, vistaCorrente } from "../core/navigation.js";
import { apriModuloIntervento } from "./gestione-interventi.js";
import { nuovoRapportinoGuidato } from "./nuovo-rapportino.js";
import { apriSchedaCliente } from "./clienti.js";
import { apriFormAssenza } from "./assenze.js";
import { attendiGiornata } from "./giornata.js";

// voci del foglio, nell'ordine in cui compaiono
export function vociNuovo(){
  return [
    puo("interventi.gestisci") && { id: "nu-intervento", testo: "Nuovo intervento", sotto: "Programma un lavoro e assegnalo agli operai", icona: "cal", valore: "intervento" },
    puo("rapportini.compila") && { id: "nu-rapportino", testo: "Nuovo rapportino", sotto: "Registra un lavoro fatto, con o senza intervento", icona: "pen", valore: "rapportino" },
    puo("clienti.crea") && { id: "nu-cliente", testo: "Nuovo cliente", sotto: "Aggiungi una scheda all'anagrafica", icona: "user-plus", tono: "viola", valore: "cliente" },
    puo("vista.giornata") && { id: "nu-assenza", testo: "Ferie, malattia o permesso",
      sotto: puo("assenze.gestisci") ? "Segna un'assenza tua o di un operaio" : "Segna un'assenza", icona: "clock", tono: "arancio", valore: "assenza" },
  ].filter(Boolean);
}

let aperto = false;      // doppio tocco sul pulsante: un solo foglio
export async function apriMenuNuovo(){
  if(aperto) return;
  aperto = true;
  let scelta;
  try{
    // da computer (menu laterale con le voci per esteso) il foglio si apre come tendina sotto «Nuovo»
    const ancora = matchMedia("(min-width: 1200px)").matches ? document.querySelector(".navbar .nav-nuovo") : null;
    scelta = await scegli({ titolo: "Cosa vuoi creare?", gruppi: [{ voci: vociNuovo() }], ancora });
  }finally{ aperto = false; }
  if(scelta === "intervento") return apriModuloIntervento();
  if(scelta === "rapportino") return nuovoRapportinoGuidato();
  if(scelta === "cliente") return apriSchedaCliente({ nuovo: { nome: "" } });
  if(scelta === "assenza") return segnaAssenza();
}

// Ferie, malattia, permesso: il modulo è nella Home («Oggi»). Si apre lì, già pronto, e lo si porta in vista
// dopo che la Home ha finito di disegnarsi (gli elenchi sopra cambiano altezza mentre arrivano i dati).
export async function segnaAssenza(){
  if(vistaCorrente !== "giornata") mostraVista("giornata");
  await apriFormAssenza();
  await attendiGiornata();
  const box = document.getElementById("as-box");
  if(!box) return;
  box.scrollIntoView({ block: "start", behavior: "smooth" });
  const tipo = box.querySelector('#as-form [aria-pressed="true"]');
  if(tipo) tipo.focus({ preventScroll: true });
}
