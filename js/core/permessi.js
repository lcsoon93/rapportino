// Autorizzazioni dell'interfaccia: UNICO punto in cui si decide cosa vede ciascun ruolo.
// E' solo comodita' per l'utente: la protezione vera sono le policy RLS e i trigger su Supabase.
//
// Negli elementi HTML basta scrivere data-permesso="nome": vengono nascosti (anche quelli
// generati dopo) se il ruolo collegato non ha quel permesso.
import { profilo } from "./sessione.js";

const PERMESSI = {
  admin: [
    "vista.giornata", "vista.giorno", "vista.calgiorno", "vista.sett", "vista.mese", "vista.cerca", "vista.altro",
    "vista.utenti", "vista.interventi", "vista.rapporti", "vista.rapportino", "vista.storico", "vista.archivio",
    "rapportino.compila", "rapportino.elimina", "interventi.gestisci", "interventi.elimina", "utenti.gestisci",
    "rapportini.compila", "rapportini.consulta", "rapportini.riapri", "giornate.consulta",
    "backup.esporta", "backup.importa", "report", "pdf", "pdf.opzioni",
    "ai.rapportino", "ai.controllo", "ai.ricerca", "ai.assistente", "ai.predittiva", "ai.modelli",
    "clienti.consulta", "clienti.crea", "clienti.gestisci", "clienti.elimina",
    "assenze.gestisci",                                      // ferie, malattia, permessi di tutti gli operai
  ],
  company: [
    "vista.giornata", "vista.interventi", "vista.rapporti", "vista.rapportino", "vista.altro", "vista.archivio",
    "vista.calgiorno", "vista.sett", "vista.mese",          // Agenda degli interventi (consultazione)
    "vista.storico",                                         // Storico (consultazione)
    "interventi.gestisci", "rapportini.consulta", "giornate.consulta", "pdf.consulta",
    "ai.controllo", "ai.ricerca", "ai.assistente", "ai.predittiva",   // assistente AI (stessi permessi sul server)
    "vista.cerca", "clienti.consulta", "clienti.crea", "clienti.gestisci",   // anagrafica: gestisce, non elimina
    "assenze.gestisci",                                      // ferie, malattia, permessi degli operai
  ],
  worker: [
    "vista.giornata", "vista.rapportino", "vista.rapporti", "vista.altro",
    "vista.calgiorno", "vista.sett", "vista.mese",          // Agenda: solo gli interventi che le policy gli mostrano
    "rapportini.compila",
    "ai.rapportino", "ai.controllo", "ai.ricerca",                    // assistente nel rapportino; ricerca sui propri dati
    "vista.cerca", "clienti.consulta", "clienti.crea",                // anagrafica: consulta e aggiunge dal rapportino
  ],
};

// navigazione in basso per ruolo: [id, etichetta, icona, vista]. Stesse cinque posizioni per tutti;
// "nuovo" (vista null) e' il pulsante tondo al centro che apre il foglio «Nuovo» (modules/menu-nuovo.js).
// L'elenco dei rapportini e' in Cerca; PDF del giorno/mese e report ore in Altro -> Stampe e report.
// Redesign 21/12/2026: sei destinazioni chiare. Rapportini e Clienti aprono la ricerca
// sulla linguetta giusta (vista "cerca:rapportini" / "cerca:clienti", gestita in navigation.js).
const NAV = {
  admin:   [["giornata", "Oggi", "home", "giornata"], ["agenda", "Agenda", "cal", "interventi"], ["rapportini", "Rapportini", "file", "cerca:rapportini"], ["nuovo", "Nuovo", "plus", null], ["clienti", "Clienti", "users", "cerca:clienti"], ["altro", "Gestione", "grid", "altro"]],
  company: [["giornata", "Oggi", "home", "giornata"], ["agenda", "Agenda", "cal", "interventi"], ["rapportini", "Rapportini", "file", "cerca:rapportini"], ["nuovo", "Nuovo", "plus", null], ["clienti", "Clienti", "users", "cerca:clienti"], ["altro", "Gestione", "grid", "altro"]],
  worker:  [["giornata", "Oggi", "home", "giornata"], ["agenda", "Agenda", "cal", "cal"], ["rapportini", "Rapportini", "file", "cerca:rapportini"], ["nuovo", "Nuovo", "plus", null], ["clienti", "Clienti", "users", "cerca:clienti"], ["altro", "Gestione", "grid", "altro"]],
};
const VISTA_INIZIALE = { admin: "giornata", company: "giornata", worker: "giornata" };

export function ruolo(){ return profilo ? profilo.ruolo : null; }
export function puo(permesso){
  const r = ruolo();
  return !!r && PERMESSI[r].includes(permesso);
}
export function vocinav(){ return NAV[ruolo()] || []; }
export function vistaIniziale(){ return VISTA_INIZIALE[ruolo()] || "home"; }

function applica(radice){
  const elementi = radice.querySelectorAll ? radice.querySelectorAll("[data-permesso]") : [];
  const tutti = radice.matches && radice.matches("[data-permesso]") ? [radice, ...elementi] : [...elementi];
  tutti.forEach(el=>{
    const serve = el.getAttribute("data-permesso").split(/\s+/);   // basta uno dei permessi indicati
    el.classList.toggle("vietato", !serve.some(puo));
  });
}
export function applicaPermessi(){
  applica(document.body);
  document.body.dataset.ruolo = ruolo() || "";
}
// anche l'HTML generato in seguito (elenchi, schede) rispetta i permessi
new MutationObserver(mutazioni=>{
  mutazioni.forEach(m=>m.addedNodes.forEach(n=>{ if(n.nodeType === 1) applica(n); }));
}).observe(document.documentElement, { childList: true, subtree: true });
