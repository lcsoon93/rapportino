// Navigazione tra le viste. I moduli registrano la propria funzione di disegno con registraVista.
// Le viste e le voci di menu disponibili dipendono dal ruolo (core/permessi.js).
import { emetti } from "./eventi.js";
import { puo, vistaIniziale, vocinav } from "./permessi.js";

// giornata = schermata iniziale di tutti («Oggi»); Agenda = interventi (elenco) + calgiorno / sett / mese;
// rapporti = Stampe e report (PDF del giorno e del mese, report ore), da Altro; rapportino = modulo;
// cerca = rapportini, clienti, interventi; altro = stampe, account, strumenti; utenti = gestione utenti (admin);
// archivio = giornate della vecchia app (consultazione); giorno = foglio della vecchia app (solo per i
// suoi PDF); home e lavoro = schermate precedenti, non piu' raggiungibili (nessun permesso).
// "reportmese" = la vista mese aperta da Stampe e report come "Report ore del mese".
export const VISTE = ["home","giornata","giorno","calgiorno","sett","mese","cerca","altro","lavoro","interventi","rapportino","rapporti","utenti","storico","archivio"];
export const VOCE_NAV = {home:"giornata", giornata:"giornata", giorno:"altro", calgiorno:"agenda", sett:"agenda", mese:"agenda", cerca:"rapportini", altro:"altro",
  lavoro:"giornata", interventi:"agenda", storico:"altro", rapportino:"", rapporti:"altro", utenti:"altro", archivio:"altro"};
let modoMese = "agenda";             // "agenda" = solo calendario; "report" = report ore del mese
export let vistaCorrente = "home";
export let ultimaVistaCal = "mese";
export const disegnatori = {};          // vista -> funzione che la ridisegna quando viene mostrata
export function registraVista(nome, disegna){ disegnatori[nome] = disegna; }
export function vistaDaHash(){
  const nome = location.hash.replace(/^#/, "");
  return VISTE.includes(nome) || nome === "cal" || nome === "reportmese" ? nome : null;
}
export function mostraVista(v, daCronologia = false){
  if(typeof v === "string" && v.startsWith("cerca:")){
    // Rapportini / Clienti dalla navigazione: stessa vista Ricerca, linguetta giusta
    const scheda = v.slice(6);
    VOCE_NAV.cerca = scheda === "clienti" ? "clienti" : "rapportini";
    if(window.apriCerca) return window.apriCerca(scheda);
    v = "cerca";
  }
  if(v === "cal") v = ultimaVistaCal;   // voce "Agenda" dell'operaio: ultima tra giorno, settimana e mese
  if(v === "reportmese"){ v = "mese"; modoMese = "report"; } else if(v === "mese") modoMese = "agenda";
  if(!VISTE.includes(v) || !puo("vista." + v)) v = vistaIniziale();
  const report = v === "mese" && modoMese === "report";
  emetti("vista-cambiata", v);
  vistaCorrente = v;
  const calendario = (v === "calgiorno" || v === "sett" || v === "mese") && !report;
  if(calendario) ultimaVistaCal = v;
  VOCE_NAV.mese = report ? "altro" : "agenda";
  document.body.classList.toggle("mese-report", report);
  document.body.classList.toggle("mese-agenda", v === "mese" && !report);
  VISTE.forEach(k=>{
    document.getElementById("vista-" + k).classList.toggle("nascosto", k !== v);
    const barra = document.getElementById("barra-" + k);
    if(barra) barra.classList.toggle("nascosto", k !== v || (k === "mese" && !report));
  });
  const barra = document.getElementById("barra-" + v);
  document.body.classList.toggle("con-barra", !!barra && !barra.classList.contains("vietato") && !barra.classList.contains("nascosto"));
  document.getElementById("cal-testa").classList.toggle("nascosto", !calendario && v !== "interventi");
  document.getElementById("seg-elenco").setAttribute("aria-pressed", v === "interventi");
  document.getElementById("seg-giorno").setAttribute("aria-pressed", v === "calgiorno");
  document.getElementById("seg-sett").setAttribute("aria-pressed", v === "sett");
  document.getElementById("seg-mese").setAttribute("aria-pressed", v === "mese");
  document.querySelectorAll(".navbar .nav-btn").forEach(b=>{
    if(VOCE_NAV[v] === b.dataset.voce) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  // hash nell'indirizzo: Indietro torna alla vista precedente e il refresh riapre la stessa vista
  const nomeHash = report ? "reportmese" : v;
  if(location.hash !== "#" + nomeHash){
    if(daCronologia) history.replaceState(null, "", "#" + nomeHash);
    else history.pushState(null, "", "#" + nomeHash);
  }
  window.scrollTo(0, 0);
  if(disegnatori[v]) disegnatori[v]();
  const titolo = document.querySelector("#vista-" + v + " h1");
  if(titolo){ titolo.setAttribute("tabindex", "-1"); titolo.focus({ preventScroll: true }); }
}
window.addEventListener("hashchange", ()=>{
  mostraVista(vistaDaHash() || vistaIniziale(), true);
});
// ridisegna la vista aperta (es. dopo aver annullato o eliminato un intervento dal foglio di dettaglio)
export function ridisegnaVista(){ if(disegnatori[vistaCorrente]) disegnatori[vistaCorrente](); }
// voci della barra in basso in base al ruolo; «Nuovo» (senza vista) e' il pulsante tondo al centro
export function costruisciNav(){
  document.querySelector(".navbar .nav-in").innerHTML = vocinav().map(([id, etichetta, icona, vista])=>vista
    ? '<button type="button" class="nav-btn" data-voce="' + id + '" onclick="mostraVista(\'' + vista + '\')">' +
      '<span class="nav-pill"><svg class="i" aria-hidden="true"><use href="#i-' + icona + '"/></svg></span>' + etichetta + '</button>'
    : '<button type="button" class="nav-btn nav-nuovo" data-voce="' + id + '" aria-haspopup="dialog" onclick="apriMenuNuovo()">' +
      '<span class="nav-tondo"><svg class="i" aria-hidden="true"><use href="#i-' + icona + '"/></svg></span>' + etichetta + '</button>'
  ).join("");
}
