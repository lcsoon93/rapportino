// "Cerca": una sola ricerca, tre linguette (Rapportini, Clienti, Interventi), un solo campo di testo.
// - Rapportini: senza testo quelli del mese (‹ mese ›) o di un giorno (‹ gio 17 dic › ×), i più recenti
//   in alto e raggruppati per giorno; scrivendo si cerca in tutti i mesi. Filtri rapidi: operaio (chi
//   consulta tutti), solo bozze.
//   Su ogni riga il ⋯: Apri, Scarica PDF, Elimina (spenta con il motivo quando non si può).
// - Clienti: l'anagrafica di sempre (clienti.js) con le azioni rapide sulla riga.
// - Interventi: senza testo quelli del mese (o del giorno) in ordine di agenda; scrivendo in tutte le date.
// Mese e giorno sono comuni alle due linguette; scegliere un giorno porta anche il mese su quel giorno.
// Solo letture con le API esistenti: cosa arriva lo decidono le policy RLS.
import { mostraVista, registraVista, vistaCorrente } from "../core/navigation.js";
import { puo } from "../core/permessi.js";
import { su } from "../core/eventi.js";
import { menuAzioni } from "../core/fogli.js";
import { cercaInterventi, cercaRapportini, nomeOperaio, operaiAttivi } from "../services/api-lavori.js";
import { corrisponde, giornoBreve, giornoLungo, giornoSpostato, meseSpostato, nomeMeseAnno, paroleRicerca, perGiorno, periodoMese, testoIntervento, testoRapportino } from "../services/cerca-logica.js";
import { disegnaVistaClienti, eseguiRicerca } from "./clienti.js";
import { apriRapportino, eliminaRapportinoDaElenco, motivoNonEliminabileDi, pdfRapportinoDaElenco } from "./modulo-rapportino.js";
import { apriDettaglioIntervento } from "./agenda.js";
import { STATO_INTERVENTO, STATO_RAPPORTINO, oraBreve } from "./gestione-interventi.js";
import { azzeraPDFMese, preparaPDFMese, stampaPeriodo } from "./stampa-mese.js";
import { azzeraPDFGiornata, preparaPDFGiornata } from "./stampa-giornata.js";
import { oggiIso } from "../utils/dates.js";
import { esc } from "../utils/formatters.js";
import { icona } from "../utils/dom.js";

const $ = id=>document.getElementById(id);
const SCHEDE = ["rapportini", "clienti", "interventi"];
const SEGNAPOSTO = {
  rapportini: "Cliente, indirizzo, lavoro, note…",
  clienti: "Nome, indirizzo, telefono…",
  interventi: "Cliente, indirizzo, descrizione…",
};
const LIMITE = 300;
const CHIAVE = "cerca:scheda";
function schedaSalvata(){ try{ const s = localStorage.getItem(CHIAVE); return SCHEDE.includes(s) ? s : "rapportini"; }catch(e){ return "rapportini"; } }
let scheda = schedaSalvata();
const filtri = { mese: "", giorno: "", operaio: "", soloBozze: false, ordine: "recenti" };      // giorno "" = tutto il mese
let timer = null, richiesta = 0;
let righe = new Map();                 // id -> rapportino mostrato (per il menu ⋯)

const testoCercato = ()=>($("cerca-input").value || "").trim();
const staCercando = ()=>paroleRicerca(testoCercato()).length > 0;

// ---------------------------------------------------------------- linguette e campo
export function cercaScheda(s){
  scheda = SCHEDE.includes(s) ? s : "rapportini";
  try{ localStorage.setItem(CHIAVE, scheda); }catch(e){ /* solo comodità */ }
  SCHEDE.forEach(k=>{
    const t = $("cerca-tab-" + k);
    t.setAttribute("aria-selected", String(k === scheda));
    t.tabIndex = k === scheda ? 0 : -1;
    $("cerca-p-" + k).classList.toggle("nascosto", k !== scheda);
  });
  $("cerca-input").placeholder = SEGNAPOSTO[scheda];
  document.querySelectorAll(".navbar .nav-btn").forEach(b=>{
    if(b.dataset.voce === scheda) b.setAttribute("aria-current", "page");
    else if(["rapportini", "clienti"].includes(b.dataset.voce)) b.removeAttribute("aria-current");
  });
  const titoli = { rapportini: ["Rapportini", "Elenco, consultazione e gestione dei rapportini"],
    clienti: ["Clienti", "Anagrafica e storico clienti"],
    interventi: ["Interventi", "Cerca tra gli interventi programmati e passati"] };
  const h = document.querySelector("#vista-cerca h1"), sub = document.querySelector("#vista-cerca .vh-sub");
  if(h) h.textContent = titoli[scheda][0];
  if(sub) sub.textContent = titoli[scheda][1] + " · ricerca in " + scheda;
  disegnaCerca();
}
// apre Cerca su una linguetta (es. "clienti" da Altro → Anagrafica)
export function apriCerca(s){
  if(s) scheda = SCHEDE.includes(s) ? s : scheda;
  mostraVista("cerca");
}
// frecce sinistra/destra tra le linguette (tablist)
$("cerca-schede").addEventListener("keydown", e=>{
  if(e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  const i = SCHEDE.indexOf(scheda), j = (i + (e.key === "ArrowRight" ? 1 : SCHEDE.length - 1)) % SCHEDE.length;
  e.preventDefault();
  cercaScheda(SCHEDE[j]);
  $("cerca-tab-" + SCHEDE[j]).focus();
});
export function cercaDigitato(){
  clearTimeout(timer);
  if(scheda === "clienti") return eseguiRicerca();
  timer = setTimeout(disegnaCerca, 300);
}
export function disegnaCerca(){
  clearTimeout(timer);
  if(!filtri.mese) filtri.mese = oggiIso().slice(0, 7);
  if(scheda === "clienti") return disegnaVistaClienti();
  if(scheda === "interventi") return disegnaInterventi();
  return disegnaRapportini();
}
export function spostaMeseCerca(n){
  filtri.giorno = "";
  filtri.mese = meseSpostato(filtri.mese || oggiIso().slice(0, 7), n);
  disegnaCerca();
}
export function scegliMeseCerca(input){
  if(input.value){ filtri.mese = input.value; filtri.giorno = ""; }
  disegnaCerca();
}
// giorno: "AAAA-MM-GG" (il mese lo segue); vuoto = tutto il mese
function impostaGiorno(iso){
  filtri.giorno = /^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? iso : "";
  if(filtri.giorno) filtri.mese = filtri.giorno.slice(0, 7);
  disegnaCerca();
}
export function scegliGiornoCerca(input){ if(input.value) impostaGiorno(input.value); }
export function spostaGiornoCerca(n){ if(filtri.giorno) impostaGiorno(giornoSpostato(filtri.giorno, n)); }
export function togliGiornoCerca(){ impostaGiorno(""); }
export function scegliOperaioCerca(sel){ filtri.operaio = sel.value; disegnaCerca(); }
export function interruttoreBozze(){ filtri.soloBozze = !filtri.soloBozze; disegnaCerca(); }
export function ordineCerca(sel){ filtri.ordine = sel.value; disegnaCerca(); }
export function ordinaRapportini(elenco){
  const copia = [...elenco];
  if(filtri.ordine === "vecchi") copia.sort((a,b)=>String(a.data).localeCompare(String(b.data)));
  else if(filtri.ordine === "cliente") copia.sort((a,b)=>String(a.cliente || "").localeCompare(String(b.cliente || ""), "it"));
  else copia.sort((a,b)=>String(b.data).localeCompare(String(a.data)));
  return copia;
}

function nota(id, testo){ $(id).textContent = testo || ""; }
// testo da mandare al server: senza i nomi degli operai (non sono nelle colonne di testo del server,
// si controllano sul telefono). Solo nomi di operai -> nessun filtro di testo sul server (i più recenti).
function testoPerServer(testo, operai){
  const nomi = new Set((operai || []).flatMap(o=>paroleRicerca((o.nome || "") + " " + (o.username || ""))));
  return String(testo).split(/\s+/).filter(p=>p && !paroleRicerca(p).every(x=>nomi.has(x))).join(" ");
}
const senzaRete = ()=>typeof navigator !== "undefined" && navigator.onLine === false;
function erroreLettura(e){
  return senzaRete()
    ? "Senza rete la ricerca non è disponibile. I rapportini salvati sul telefono sono in «Oggi»."
    : "Ricerca non riuscita: " + e.message;
}
async function riempiOperai(){
  const sel = $("cr-operaio");
  if(sel.options.length > 1) return;
  const operai = await operaiAttivi().catch(()=>[]);
  if(sel.options.length > 1) return;
  operai.forEach(o=>sel.insertAdjacentHTML("beforeend", '<option value="' + esc(o.id) + '">' + esc(o.nome || o.username) + '</option>'));
  sel.value = filtri.operaio;
}
// pre = "cr" (rapportini) o "ci" (interventi). Scrivendo spariscono mese e giorno (si cerca in tutte le date);
// con un giorno scelto il mese lascia il posto a ‹ giorno › ×.
function aggiornaChip(pre){
  const cerca = staCercando(), g = filtri.giorno;
  $(pre + "-mese-box").classList.toggle("nascosto", cerca || !!g);
  $(pre + "-mese").value = filtri.mese;
  $(pre + "-mese-testo").textContent = nomeMeseAnno(filtri.mese);   // in italiano, qualunque sia la lingua del telefono
  const box = $(pre + "-giorno-box");
  box.classList.toggle("nascosto", cerca);
  box.classList.toggle("attivo", !!g);
  $(pre + "-giorno").value = g;
  $(pre + "-giorno-testo").textContent = g ? giornoBreve(g, oggiIso()) : "Giorno";
  ["-giorno-prima", "-giorno-dopo", "-giorno-togli"].forEach(k=>$(pre + k).classList.toggle("nascosto", !g));
  return cerca;
}
// periodo letto senza testo: il giorno scelto oppure il mese
const periodoScelto = ()=>filtri.giorno ? { dal: filtri.giorno, al: filtri.giorno } : periodoMese(filtri.mese);
const nomePeriodo = ()=>filtri.giorno ? giornoLungo(filtri.giorno) : nomeMeseAnno(filtri.mese);
// tocco sul mese: il calendario del telefono, dove c'è
export function apriSceltaMese(input){ try{ input.showPicker(); }catch(e){ /* basta il campo */ } }

// ---------------------------------------------------------------- rapportini
function orari(r, conNomi){
  const per = new Map();
  (r.rapportino_operai || []).filter(o=>o.dalle).forEach(o=>{
    if(!per.has(o.operaio_id)) per.set(o.operaio_id, []);
    per.get(o.operaio_id).push(oraBreve(o.dalle) + (o.alle ? "–" + oraBreve(o.alle) : ""));
  });
  return [...per.entries()].map(([id, iv])=>(conNomi ? nomeOperaio(id) + " " : "") + iv.join(" / ")).join(", ");
}
const breve = (t, n)=>{ t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
function rigaRapportino(r){
  const foto = (r.allegati && r.allegati[0] && r.allegati[0].count) || 0;
  const sotto = [orari(r, puo("rapportini.consulta")) || "senza orari", breve(r.attivita, 60)].filter(Boolean).join(" · ");
  return '<div class="cr-riga">' +
    '<button type="button" class="cr-apri" data-apri="' + esc(r.id) + '">' +
      '<span class="cr-testi"><b>' + esc(r.cliente || "Senza cliente") + '</b><small>' + esc(sotto) + '</small>' +
      '<span class="int-badge">' + (STATO_RAPPORTINO[r.stato] || "") + (foto ? '<span class="badge neutro">' + (foto === 1 ? "1 foto" : foto + " foto") + '</span>' : "") +
        (r.intervento_id ? "" : '<span class="badge neutro">Non programmato</span>') + '</span></span></button>' +
    '<button type="button" class="btn-tre cr-tre" data-menu="' + esc(r.id) + '" aria-label="Altre azioni: ' + esc(r.cliente || "rapportino") + '">⋯</button>' +
  '</div>';
}
function elencoPerGiorno(elenco, riga, crescente){
  const gruppi = perGiorno(elenco, oggiIso());
  if(crescente) gruppi.reverse();
  return gruppi.map(g=>'<div class="cr-giorno"><div class="gruppo-tit">' + esc(g.etichetta) + '</div>' +
    '<div class="card cr-elenco">' + g.righe.map(riga).join("") + '</div></div>').join("");
}
async function disegnaRapportini(){
  const n = ++richiesta;
  const cerca = aggiornaChip("cr");
  const consulta = puo("rapportini.consulta");
  $("cr-bozze").setAttribute("aria-pressed", String(filtri.soloBozze));
  if(consulta) riempiOperai();
  nota("cr-nota", "Caricamento…");
  try{
    if(senzaRete()) throw new Error("nessuna connessione");
    const operai = await operaiAttivi().catch(()=>[]);
    const testo = testoCercato();
    const p = cerca ? { dal: null, al: null } : periodoScelto();
    const autore = consulta ? (filtri.operaio || null) : null;
    const letti = await cercaRapportini({ dal: p.dal, al: p.al, stato: filtri.soloBozze ? "bozza" : null, autore, testo: cerca ? testoPerServer(testo, operai) : "", limite: LIMITE });
    if(n !== richiesta) return;
    // stessi filtri anche sul telefono: tutte le parole, periodo, stato e operaio
    const elenco = letti.filter(r=>(!cerca || corrisponde(testoRapportino(r, nomeOperaio), testo)) &&
      (cerca || (r.data >= p.dal && r.data <= p.al)) && (!filtri.soloBozze || r.stato === "bozza") && (!autore || r.autore_id === autore));
    righe = new Map(elenco.map(r=>[r.id, r]));
    const quanti = elenco.length === 1 ? "1 rapportino" : elenco.length + " rapportini";
    nota("cr-nota", cerca ? quanti + " in tutti i mesi" + (letti.length >= LIMITE ? " (i più recenti: scrivi qualcosa di più preciso)" : "")
      : quanti + " · " + nomePeriodo());
    $("cr-elenco").innerHTML = elenco.length ? elencoPerGiorno(ordinaRapportini(elenco), rigaRapportino, filtri.ordine === "vecchi")
      : '<div class="card vuoto"><div class="v-icona">' + icona("search", "i-lg") + '</div><h3>Nessun rapportino</h3><p>' +
        (cerca ? "Prova con un'altra parola (cliente, via, lavoro)." : filtri.giorno ? "Cambia giorno, togli i filtri o torna a tutto il mese (×)." : "Cambia mese o togli i filtri.") + '</p></div>';
    $("cr-stampa").classList.toggle("nascosto", cerca || !elenco.some(r=>r.stato === "completato"));
    $("cr-stampa-testo").textContent = filtri.giorno ? "Stampa il giorno (PDF)" : "Stampa il mese (PDF)";
  }catch(e){
    if(n !== richiesta) return;
    righe = new Map();
    $("cr-elenco").innerHTML = "";
    $("cr-stampa").classList.add("nascosto");
    nota("cr-nota", erroreLettura(e));
  }
}
$("cr-elenco").addEventListener("click", e=>{
  const apri = e.target.closest("[data-apri]");
  if(apri) return apriRapportino(apri.dataset.apri);
  const b = e.target.closest("[data-menu]");
  if(!b) return;
  const r = righe.get(b.dataset.menu);
  if(!r) return;
  const voci = [
    { id: "cr-m-apri", testo: "Apri", icona: "file", tono: "blu", azione: ()=>apriRapportino(r.id) },
    { id: "cr-m-pdf", testo: "Scarica PDF", icona: "download", tono: "blu", azione: ()=>pdfRapportinoDaElenco(r.id) },
  ];
  if(puo("rapportini.compila") || puo("rapportino.elimina")){
    const motivo = motivoNonEliminabileDi(r);
    voci.push({ id: "cr-m-elimina", testo: "Elimina rapportino", icona: "trash", tono: "rosso", spenta: !!motivo, motivo,
      azione: async()=>{ if(await eliminaRapportinoDaElenco(r)) disegnaRapportini(); } });
  }
  menuAzioni(b, voci, "Azioni: " + (r.cliente || "rapportino"));
});
// "Stampa il mese" / "Stampa il giorno": PDF dei rapportini completati del mese o del giorno (e
// dell'operaio) scelti qui, in Stampe e report
export async function stampaMeseDaCerca(){
  const mese = filtri.mese, giorno = filtri.giorno, operaio = puo("rapportini.consulta") ? filtri.operaio : "";
  mostraVista("rapporti");
  await operaiAttivi().catch(()=>{});
  await Promise.resolve();                         // l'elenco degli operai della stampa è già pronto
  if(giorno){
    $("rg-data").value = giorno;
    $("rg-operaio").value = [...$("rg-operaio").options].some(o=>o.value === operaio) ? operaio : "";
    stampaPeriodo("giorno");
    azzeraPDFGiornata();
    $("stampa-box").scrollIntoView({ block: "start" });
    return preparaPDFGiornata($("rg-prepara"));
  }
  $("rm-mese").value = mese;
  if([...$("rm-operaio").options].some(o=>o.value === operaio)) $("rm-operaio").value = operaio;
  stampaPeriodo("mese");
  azzeraPDFMese();
  $("stampa-box").scrollIntoView({ block: "start" });
  return preparaPDFMese($("rm-prepara"));
}

// ---------------------------------------------------------------- interventi
function rigaIntervento(i){
  const operai = (i.intervento_operai || []).filter(a=>!a.rimosso_il).map(a=>nomeOperaio(a.operaio_id)).filter(x=>x && x !== "Utente non disponibile");
  const sotto = [breve(i.descrizione, 60), operai.join(", ")].filter(Boolean).join(" · ");
  return '<div class="cr-riga"><button type="button" class="cr-apri" data-intervento="' + esc(i.id) + '">' +
    '<span class="int-ora' + (i.ora ? "" : " vuota") + '">' + (i.ora ? esc(oraBreve(i.ora)) : "—") + '</span>' +
    '<span class="cr-testi"><b>' + esc(i.cliente || "Senza cliente") + '</b>' + (sotto ? '<small>' + esc(sotto) + '</small>' : '') +
    '<span class="int-badge">' + (STATO_INTERVENTO[i.stato] || "") + (i.priorita === "urgente" ? '<span class="badge err">Urgente</span>' : '') + '</span></span>' +
    icona("chev-r", "chev") + '</button></div>';
}
async function disegnaInterventi(){
  const n = ++richiesta;
  const cerca = aggiornaChip("ci");
  nota("ci-nota", "Caricamento…");
  try{
    if(senzaRete()) throw new Error("nessuna connessione");
    const operai = await operaiAttivi().catch(()=>[]);
    const testo = testoCercato();
    const p = cerca ? { dal: null, al: null } : periodoScelto();
    const letti = await cercaInterventi({ dal: p.dal, al: p.al, testo: cerca ? testoPerServer(testo, operai) : "", limite: LIMITE });
    if(n !== richiesta) return;
    const elenco = letti.filter(i=>(!cerca || corrisponde(testoIntervento(i, nomeOperaio), testo)) && (cerca || (i.data >= p.dal && i.data <= p.al)));
    // senza testo: ordine di agenda (giorni e orari crescenti); cercando: i più recenti in alto
    if(!cerca) elenco.sort((a, b)=>a.data.localeCompare(b.data) || String(a.ora || "99").localeCompare(String(b.ora || "99")));
    const quanti = elenco.length === 1 ? "1 intervento" : elenco.length + " interventi";
    nota("ci-nota", cerca ? quanti + " in tutte le date" + (letti.length >= LIMITE ? " (i più recenti: scrivi qualcosa di più preciso)" : "")
      : quanti + " · " + nomePeriodo());
    $("ci-elenco").innerHTML = elenco.length ? elencoPerGiorno(elenco, rigaIntervento, !cerca)
      : '<div class="card vuoto"><div class="v-icona">' + icona("cal", "i-lg") + '</div><h3>Nessun intervento</h3><p>' +
        (cerca ? "Prova con un'altra parola (cliente, via, descrizione)." : filtri.giorno ? "Cambia giorno o torna a tutto il mese (×)." : "Cambia mese.") + '</p></div>';
  }catch(e){
    if(n !== richiesta) return;
    $("ci-elenco").innerHTML = "";
    nota("ci-nota", erroreLettura(e));
  }
}
$("ci-elenco").addEventListener("click", e=>{
  const b = e.target.closest("[data-intervento]");
  if(b) apriDettaglioIntervento(b.dataset.intervento);
});

// ---------------------------------------------------------------- vista
registraVista("cerca", ()=>{
  cercaScheda(scheda);
  // da computer si puo' scrivere subito; sul telefono la tastiera non deve aprirsi da sola
  if(window.matchMedia("(min-width: 1200px) and (pointer: fine)").matches)
    setTimeout(()=>$("cerca-input").focus({ preventScroll: true }), 0);
});
su("uscita", ()=>{
  filtri.mese = ""; filtri.giorno = ""; filtri.operaio = ""; filtri.soloBozze = false; righe = new Map();
  const s = $("cr-operaio"); while(s.options.length > 1) s.remove(1);
  $("cerca-input").value = "";
});
su("coda-sincronizzata", ()=>{ if(vistaCorrente === "cerca" && scheda === "rapportini") disegnaRapportini(); });
