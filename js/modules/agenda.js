// Agenda degli interventi: pezzi condivisi da Home, Lavoro e Calendario.
//  - righe compatte di un intervento (cliente, ora, luogo, operai, stato restituito dal database)
//  - dettaglio di un intervento (foglio dal basso) con accesso al rapportino e alla gestione
//  - vista "Giorno" del Calendario e interventi delle viste Settimana e Mese
// Nessuna logica nuova sui dati: si leggono le tabelle interventi/rapportini con la sessione
// dell'utente (le policy RLS decidono cosa arriva) e si riusano le funzioni gia' esistenti
// (rapportinoPerIntervento, apriRapportino, apriModuloIntervento).
import { mostraVista, registraVista, ridisegnaVista, vistaCorrente } from "../core/navigation.js";
import { avvisoBreve, conferma } from "../core/fogli.js";
import { puo } from "../core/permessi.js";
import { profilo } from "../core/sessione.js";
import { emetti, su } from "../core/eventi.js";
import { annullaIntervento, elencoRapportini, eliminaIntervento, interventiPeriodo, invalidaInterventi, leggiIntervento, minutiTra, nomeOperaio, operaiAttivi } from "../services/api-lavori.js";
import { dataIt, dataLunga, giorniMese, giorniSettimana, isoDi, oggiIso } from "../utils/dates.js";
import { esc, oreTesto } from "../utils/formatters.js";
import { avanzamento } from "../services/avanzamento.js";
import { icona } from "../utils/dom.js";
import { PRIORITA, STATO_INTERVENTO, STATO_RAPPORTINO, apriModuloIntervento, oraBreve } from "./gestione-interventi.js";
import { rapportinoPerIntervento } from "./modulo-rapportino.js";
import { apriGiorno } from "./rapportini.js";
import { voceRapportino } from "./lavoro.js";
import { leggiDB } from "../core/storage.js";
import { caricaImportate, giornataVisibile } from "../services/importati.js";
import { schedaCompilata, statoScheda } from "../services/stato-schede.js";

const $ = id=>document.getElementById(id);
const CALENDARIO = ["calgiorno", "sett", "mese"];
const CON_DATI = ["home", "lavoro", ...CALENDARIO];

// ---------------------------------------------------------------- pezzi comuni
export function giornoBreve(iso){
  const t = new Date(iso + "T12:00:00").toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
export const attivo = i=>i.stato !== "annullato";
// avanzamento per operaio: stessa regola del database (services/avanzamento.js)
export { avanzamento };
export const vedeTutti = ()=>puo("rapportini.consulta");
export const assegnatoAMe = i=>!!profilo && avanzamento(i).attivi.includes(profilo.id);
// stato del MIO rapportino su un intervento (per l'operaio)
export function mioStato(i){
  if(!profilo) return null;
  const miei = avanzamento(i).suoi(profilo.id);
  return miei.some(r=>r.stato === "completato") ? "completato" : miei.length ? "bozza" : "da_compilare";
}
const MIO = {
  completato: '<span class="badge ok">' + icona("check") + 'Tuo rapportino: completato</span>',
  bozza: '<span class="badge att">' + icona("pen") + 'Tuo rapportino: bozza</span>',
  da_compilare: '<span class="badge neutro">' + icona("pen") + 'Tuo rapportino: da compilare</span>',
};
// "2 di 3 completati": per gli interventi in corso (dove serve sapere chi manca)
export function badgeAvanzamento(i){
  const a = avanzamento(i);
  if(!vedeTutti() || i.stato !== "in_corso" || !a.attivi.length) return "";
  return '<span class="badge pervinca">' + icona("users") + a.completati.length + ' di ' + a.attivi.length + ' completati</span>';
}
// priorita' mostrata solo quando conta (alta/urgente): niente colori superflui
const prioritaRilevante = i=>i.priorita === "urgente" || i.priorita === "alta" ? PRIORITA[i.priorita] : "";
export function badgeIntervento(i){
  return STATO_INTERVENTO[i.stato] + prioritaRilevante(i) + badgeAvanzamento(i) +
    (assegnatoAMe(i) && puo("interventi.gestisci") ? '<span class="badge pervinca">' + icona("user") + 'Assegnato a te</span>' : "") +
    (assegnatoAMe(i) && !vedeTutti() && attivo(i) ? MIO[mioStato(i)] : "");
}
export function messaggioErrore(e){ return (e && e.message) || "Errore del server."; }
function stato(el, testo, tipo){ el.textContent = testo || ""; el.className = "msg-info" + (tipo ? " " + tipo : "") + (testo ? "" : " nascosto"); }

// riga compatta (Calendario, Home admin): tocco = dettaglio
export function rigaIntervento(i, conData){
  const av = avanzamento(i);
  const operai = av.attivi.map(nomeOperaio);
  const meta = [];
  if(conData) meta.push(giornoBreve(i.data));
  if(i.indirizzo) meta.push(i.indirizzo);
  meta.push(operai.length ? operai.join(", ") : "nessun operaio");
  if(vedeTutti() && i.stato === "in_corso" && av.mancanti.length) meta.push("manca: " + av.mancanti.map(nomeOperaio).join(", "));
  return '<button type="button" class="cli-riga ag-riga' + (attivo(i) ? "" : " annullato") + (assegnatoAMe(i) ? " mio" : "") +
    '" data-intervento="' + i.id + '" onclick="apriDettaglioIntervento(\'' + i.id + '\')">' +
    '<span class="ag-ora">' + (i.ora ? esc(oraBreve(i.ora)) : icona("clock")) + '</span>' +
    '<span class="cli-testi">' +
      '<span class="cli-nome" style="display:block">' + esc(i.cliente) + '</span>' +
      '<span class="cli-ind" style="display:block">' + esc(meta.join(" · ")) + '</span>' +
      '<span class="int-badge" style="margin-top:6px">' + badgeIntervento(i) + '</span>' +
    '</span>' + icona("chev-r", "chev") + '</button>';
}
export function elencoRighe(lista, conData){
  return '<div class="card cli-elenco">' + lista.map(i=>rigaIntervento(i, conData)).join("") + '</div>';
}
const ordina = (a, b)=>a.data.localeCompare(b.data) || String(a.ora || "").localeCompare(String(b.ora || ""));

// ---------------------------------------------------------------- dettaglio
let focusPrima = null;
let richiestaDettaglio = 0;
export async function apriDettaglioIntervento(id){
  const n = ++richiestaDettaglio;
  focusPrima = document.activeElement;
  $("idt-titolo").textContent = "Intervento";
  $("idt-corpo").innerHTML = '<div class="msg-info">Caricamento…</div>';
  $("idt-azioni").innerHTML = "";
  $("int-dettaglio").classList.remove("nascosto");
  document.body.classList.add("foglio-aperto");
  $("idt-chiudi").focus();
  let i;
  try{
    await operaiAttivi().catch(()=>[]);
    i = await leggiIntervento(id);           // sempre dal database: stato e assegnazioni aggiornati
  }catch(e){
    if(n === richiestaDettaglio) $("idt-corpo").innerHTML = '<div class="msg-info err">' + esc(messaggioErrore(e)) + '</div>';
    return;
  }
  if(n !== richiestaDettaglio) return;
  if(!i){ $("idt-corpo").innerHTML = '<div class="msg-info err">Intervento non trovato o non autorizzato.</div>'; return; }
  disegnaDettaglio(i);
}
// minuti registrati da un operaio nelle ore dei rapportini visibili di questo intervento
function minutiOperaio(i, id){
  return (i.rapportini || []).reduce((t, r)=>t + (r.rapportino_operai || []).filter(o=>o.operaio_id === id)
    .reduce((u, o)=>u + minutiTra(String(o.dalle || "").slice(0, 5), String(o.alle || "").slice(0, 5)), 0), 0);
}
const quando = ts=>ts ? new Date(ts).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
// sezione "Operai": stato di ciascuno. Chi pianifica vede tutti; l'operaio vede il proprio stato
// e solo i nomi dei colleghi (i loro rapportini non gli arrivano: RLS).
function sezioneOperai(i){
  const av = avanzamento(i);
  const tutti = vedeTutti();
  const riga = (id, rimosso)=>{
    const io = profilo && id === profilo.id;
    const nome = esc(nomeOperaio(id)) + (io ? " (tu)" : "");
    if(!tutti && !io){
      return '<div class="op-stato" data-operaio="' + id + '"><span class="cli-nome">' + nome + '</span><span class="op-sub">Assegnato</span></div>';
    }
    const miei = av.suoi(id);
    const fatto = miei.find(r=>r.stato === "completato");
    const lavoro = fatto ? "Completato" : miei.length ? "In corso" : "Da iniziare";
    const badge = fatto ? STATO_RAPPORTINO.completato : miei.length ? STATO_RAPPORTINO.bozza : '<span class="badge neutro">Da compilare</span>';
    const min = minutiOperaio(i, id);
    const sub = [lavoro, min ? oreTesto(min) : "", fatto && fatto.completato_il ? "completato il " + quando(fatto.completato_il) : "",
      rimosso ? "rimosso dall'intervento, rapportino conservato" : ""].filter(Boolean).join(" · ");
    return '<div class="op-stato" data-operaio="' + id + '" data-lavoro="' + (fatto ? "completato" : miei.length ? "in_corso" : "da_iniziare") + '">' +
      '<span class="cli-testi"><span class="cli-nome" style="display:block">' + nome + '</span><span class="op-sub">' + esc(sub) + '</span></span>' + badge + '</div>';
  };
  let html = '<div class="gruppo-tit" style="margin:16px 0 6px">Operai' +
    (tutti && av.attivi.length ? ' · ' + av.completati.length + ' di ' + av.attivi.length + ' completati' : '') + '</div>';
  html += av.attivi.length || av.rimossi.length
    ? '<div class="card op-elenco" id="idt-operai">' + av.attivi.map(id=>riga(id, false)).join("") + (tutti ? av.rimossi.map(id=>riga(id, true)).join("") : "") + '</div>'
    : '';
  if(!av.attivi.length) html += '<div class="nota" style="padding:6px 2px">Nessun operaio assegnato: l\'intervento non può risultare completato.</div>';
  else if(tutti && av.mancanti.length && attivo(i)) html += '<div class="nota" id="idt-mancano" style="padding:6px 2px">Mancano: ' + esc(av.mancanti.map(nomeOperaio).join(", ")) + '</div>';
  return html;
}
let dettaglio = null;          // intervento mostrato nel foglio (per Annulla / Ripristina / Elimina)
function disegnaDettaglio(i){
  dettaglio = i;
  const operai = avanzamento(i).attivi;
  const rapp = i.rapportini || [];
  const mio = profilo ? rapp.filter(r=>r.autore_id === profilo.id).sort((a, b)=>a.stato === "bozza" ? -1 : b.stato === "bozza" ? 1 : 0)[0] : null;
  $("idt-titolo").textContent = i.cliente;
  const righe = [];
  righe.push('<div class="idt-riga">' + icona("cal") + '<span>' + esc(dataLunga(i.data)) + (i.ora ? ' · ore ' + esc(oraBreve(i.ora)) : '') + '</span></div>');
  if(i.indirizzo) righe.push('<div class="idt-riga">' + icona("pin") + '<span>' + esc(i.indirizzo) + '</span></div>');
  if(i.telefono) righe.push('<div class="idt-riga">' + icona("phone") + '<a href="tel:' + esc(String(i.telefono).replace(/[^\d+]/g, "")) + '">' + esc(i.telefono) + '</a></div>');
  if(i.tipologia) righe.push('<div class="idt-riga">' + icona("sliders") + '<span>' + esc(i.tipologia) + '</span></div>');
  let html = '<div class="int-badge" style="margin:0 0 12px">' + STATO_INTERVENTO[i.stato] + (PRIORITA[i.priorita] || "") + '</div>' +
    righe.join("") +
    (i.descrizione ? '<div class="idt-desc">' + esc(i.descrizione) + '</div>' : '') +
    sezioneOperai(i);
  if(rapp.length){
    html += '<div class="gruppo-tit" style="margin:16px 0 6px">Rapportini</div><div class="card cli-elenco">' + rapp.map(r=>
      '<button type="button" class="cli-riga" onclick="chiudiDettaglioIntervento(); apriRapportino(\'' + r.id + '\')">' +
      '<span class="cli-testi"><span class="cli-nome" style="display:block">' + esc(nomeOperaio(r.autore_id)) + (profilo && r.autore_id === profilo.id ? " (tu)" : "") + '</span>' +
      '<span class="cli-ind" style="display:block">' + esc(dataIt(r.data)) + '</span></span>' +
      STATO_RAPPORTINO[r.stato] + icona("chev-r", "chev") + '</button>').join("") + '</div>';
  }
  $("idt-corpo").innerHTML = html;
  // azioni: solo quelle che il ruolo puo' fare (il database le ricontrolla comunque)
  const azioni = [];
  const puoCompilare = puo("rapportini.compila") && attivo(i) && (operai.includes(profilo && profilo.id) || puo("rapportini.riapri"));
  if(puoCompilare || (mio && puo("rapportini.compila"))){
    const testo = !mio ? "Compila rapportino" : mio.stato === "bozza" ? "Riprendi bozza" : "Apri il mio rapportino";
    azioni.push('<button type="button" class="btn ' + (mio && mio.stato === "completato" ? "btn-secondario" : "btn-primario") + ' btn-blocco" id="idt-rapportino" onclick="rapportinoDaDettaglio(\'' + i.id + '\')">' +
      icona(mio && mio.stato === "completato" ? "check" : "pen") + testo + '</button>');
  }
  if(!attivo(i)) azioni.push('<div class="nota" style="padding:4px 2px">Intervento annullato.</div>');
  if(puo("interventi.gestisci")){
    azioni.push('<button type="button" class="btn btn-secondario btn-blocco" id="idt-modifica" onclick="modificaDaDettaglio(\'' + i.id + '\')">' + icona("pen") + 'Modifica o riassegna</button>');
  }
  const altre = altreAzioni(i);
  if(altre) azioni.push(altre);
  $("idt-azioni").innerHTML = azioni.join("");
}
// "Altre azioni" scritte per esteso e spiegate; visibili solo a chi puo' usarle (il database ricontrolla).
// Elimina con rapportini: resta visibile, spenta, con il motivo (il database lo impedisce comunque).
function voceAzione(id, tono, ic, testo, sotto, onclick, spenta){
  return '<button type="button" class="tendina-voce ' + tono + (spenta ? ' spenta" aria-disabled="true"' : '"') + ' id="' + id + '"' + (spenta ? '' : ' onclick="' + onclick + '"') + '>' +
    '<span class="tv-ic">' + icona(ic) + '</span><span class="tv-testi"><b>' + testo + '</b><small>' + esc(sotto) + '</small></span></button>';
}
function altreAzioni(i){
  const voci = [];
  if(puo("interventi.gestisci") && i.stato === "annullato"){
    voci.push(voceAzione("idt-ripristina", "blu", "refresh", "Ripristina intervento", "Torna in programma e gli operai assegnati lo rivedono.", "annullaDaDettaglio(false)"));
  } else if(puo("interventi.gestisci") && i.stato !== "completato"){
    voci.push(voceAzione("idt-annulla", "arancio", "minus", "Annulla intervento", "Resta in agenda barrato; gli operai lo vedono annullato. Si può ripristinare.", "annullaDaDettaglio(true)"));
  }
  if(puo("interventi.elimina")){
    const rapp = i.rapportini || [];
    const motivo = rapp.length
      ? "Ha " + (rapp.length === 1 ? "1 rapportino" : rapp.length + " rapportini") +
        (rapp.length <= 2 ? " (" + rapp.map(r=>nomeOperaio(r.autore_id) + ", " + dataIt(r.data).slice(0, 5)).join("; ") + ")" : "") +
        ": eliminalo prima, oppure usa «Annulla intervento»."
      : "Lo toglie per sempre dall'agenda di tutti.";
    voci.push(voceAzione("idt-elimina", "rosso", "trash", "Elimina intervento", motivo, "eliminaDaDettaglio()", rapp.length > 0));
  }
  return voci.length ? '<div class="idt-altre"><div class="gruppo-tit" style="margin:6px 0 2px">Altre azioni</div>' + voci.join("") + '</div>' : "";
}
function riepilogoIntervento(i){
  const operai = avanzamento(i).attivi.map(nomeOperaio);
  const rapp = (i.rapportini || []).length;
  return { titolo: i.cliente, righe: [
    [dataLunga(i.data) + (i.ora ? " ore " + oraBreve(i.ora) : ""), i.descrizione ? String(i.descrizione).slice(0, 120) : ""].filter(Boolean).join(" · "),
    (operai.length ? "Assegnato a " + operai.join(", ") : "Nessun operaio assegnato") + " · " + (rapp ? (rapp === 1 ? "1 rapportino" : rapp + " rapportini") : "nessun rapportino"),
  ] };
}
function erroreDettaglio(testo){
  const box = $("idt-corpo");
  const m = box.querySelector(".idt-errore") || box.insertAdjacentElement("afterbegin", Object.assign(document.createElement("div"), { className: "msg-info err idt-errore" }));
  m.setAttribute("role", "alert");
  m.textContent = testo;
}
export async function annullaDaDettaglio(annullato){
  const i = dettaglio;
  if(!i) return;
  if(annullato){
    const operai = avanzamento(i).attivi.map(nomeOperaio);
    const ok = await conferma({ titolo: "Annullare l'intervento?", icona: "minus", tono: "arancio", riepilogo: riepilogoIntervento(i),
      avviso: ["Resta in agenda barrato" + (operai.length ? " e " + operai.join(", ") + " lo vedono annullato." : "."), "Puoi ripristinarlo quando vuoi."],
      si: "Sì, annulla", no: "No, lascialo" });
    if(!ok) return;
  }
  try{ await annullaIntervento(i.id, annullato); }
  catch(e){ erroreDettaglio((annullato ? "Intervento non annullato: " : "Intervento non ripristinato: ") + e.message); return; }
  avvisoBreve(annullato ? "Intervento annullato." : "Intervento ripristinato.");
  ridisegnaVista();
  apriDettaglioIntervento(i.id);
}
export async function eliminaDaDettaglio(){
  const i = dettaglio;
  if(!i || (i.rapportini || []).length) return;
  const operai = avanzamento(i).attivi.map(nomeOperaio);
  const ok = await conferma({ titolo: "Eliminare l'intervento?", riepilogo: riepilogoIntervento(i),
    avviso: [(operai.length ? "Sparisce dall'agenda di " + operai.join(", ") + ". " : "") + "Non si può recuperare.",
      i.stato !== "annullato" ? "Se il lavoro è solo saltato, meglio «Annulla intervento»." : ""],
    si: "Sì, elimina", no: "No, tienilo" });
  if(!ok) return;
  let n;
  try{ n = await eliminaIntervento(i.id); }
  catch(e){ erroreDettaglio("Intervento non eliminato: " + e.message); return; }
  if(!n){ erroreDettaglio("Intervento non eliminato: questo account non può eliminarlo (o è già stato eliminato)."); return; }
  chiudiDettaglioIntervento();
  ridisegnaVista();
  avvisoBreve("Intervento eliminato.");
}
export function chiudiDettaglioIntervento(){
  richiestaDettaglio++;
  dettaglio = null;
  $("int-dettaglio").classList.add("nascosto");
  document.body.classList.remove("foglio-aperto");
  if(focusPrima && document.contains(focusPrima)) focusPrima.focus({ preventScroll: true });
  focusPrima = null;
}
export function rapportinoDaDettaglio(id){
  chiudiDettaglioIntervento();
  return rapportinoPerIntervento(id);
}
export async function modificaDaDettaglio(id){
  chiudiDettaglioIntervento();
  mostraVista("interventi");
  await apriModuloIntervento(id);
}
document.addEventListener("keydown", e=>{
  if(e.key === "Escape" && !$("int-dettaglio").classList.contains("nascosto")) chiudiDettaglioIntervento();
});

// ---------------------------------------------------------------- Calendario: Giorno
function meseDi(iso){ const m = iso.slice(0, 7), g = giorniMese(m); return [g[0], g[g.length - 1]]; }
// Lavori di un giorno: interventi programmati divisi per stato + rapportini senza intervento
// ("lavori non programmati", quelli che RLS mostra all'utente). Usato da Calendario -> Giorno e dalla Home.
export async function lavoriDelGiorno(iso){
  await caricaImportate();
  const [dal, al] = meseDi(iso);
  await operaiAttivi().catch(()=>[]);
  const [lista, autonomi] = await Promise.all([
    interventiPeriodo(dal, al).then(l=>l.filter(i=>i.data === iso).sort(ordina)),
    elencoRapportini({ dal: iso, al: iso }).catch(()=>null),
  ]);
  return {
    daEseguire: lista.filter(i=>i.stato === "pianificato" || i.stato === "in_corso"),
    eseguiti: lista.filter(i=>i.stato === "completato"),
    annullati: lista.filter(i=>i.stato === "annullato"),
    nonProgrammati: autonomi ? autonomi.filter(r=>!r.intervento_id) : [],
    rapportini: autonomi || [],                // tutti i rapportini del giorno (per le ore di lavoro)
    rapportiniNonLetti: autonomi === null,
    foglio: foglioDelGiorno(iso),
  };
}
// lavori registrati nel foglio giornaliero della vecchia app per quel giorno (archivio sul telefono,
// sincronizzato con la tabella "rapporti"): restano visibili accanto a interventi e rapportini
function foglioDelGiorno(iso){
  const g = giornataVisibile(iso);              // senza le schede gia' importate come rapportini
  const schede = ((g && g.clienti) || []).filter(c=>c && String(c.nome || "").trim() && c.nome !== "(senza nome)");
  return { schede, operai: (g && g.operai) || [], tecnici: (g && g.tecnici) || "" };
}
const BADGE_FOGLIO = {
  firmata: '<span class="badge ok">' + icona("check") + 'Firmato</span>',
  compilata: '<span class="badge att">' + icona("pen") + 'Da firmare</span>',
  dafare: '<span class="badge neutro">Da compilare</span>',
};
function rigaFoglio(c, iso){
  const fasce = (c.fasce && c.fasce.length ? c.fasce : [{ d: c.dalle, a: c.alle }]).filter(f=>f && (f.d || f.a));
  const orario = fasce.map(f=>f.d && f.a ? f.d + "–" + f.a : f.d ? "dalle " + f.d : "fino alle " + f.a).join(" / ");
  const dentro = '<span class="cli-testi"><span class="cli-nome" style="display:block">' + esc(c.nome) + '</span>' +
    '<span class="cli-ind" style="display:block;white-space:normal">' + esc([c.indirizzo, orario].filter(Boolean).join(" · ")) + '</span>' +
    '<span class="int-badge" style="margin-top:4px">' + BADGE_FOGLIO[statoScheda(c)] + (c.stato === "Da ultimare" ? '<span class="badge neutro">Da ultimare</span>' : '') + '</span></span>';
  return puo("vista.giorno")
    ? '<button type="button" class="cli-riga" onclick="apriGiorno(\'' + iso + '\')">' + dentro + icona("chev-r", "chev") + '</button>'
    : '<div class="cli-riga">' + dentro + '</div>';
}
export function htmlLavoriGiorno(g, iso){
  const sezione = (titolo, n, html)=>'<div class="ag-sez"><div class="gruppo-tit">' + esc(titolo) + ' <span class="ag-sez-n">' + n + '</span></div>' + html + '</div>';
  let html = "";
  if(g.daEseguire.length) html += sezione("Da eseguire", g.daEseguire.length, elencoRighe(g.daEseguire, false));
  if(g.eseguiti.length) html += sezione("Eseguiti", g.eseguiti.length, elencoRighe(g.eseguiti, false));
  if(g.nonProgrammati.length) html += sezione("Lavori non programmati", g.nonProgrammati.length,
    '<div class="card cli-elenco">' + g.nonProgrammati.map(r=>voceRapportino(r, puo("rapportini.consulta") ? nomeOperaio : null)).join("") + '</div>');
  if(g.foglio.schede.length) html += sezione("Foglio giornaliero", g.foglio.schede.length,
    '<div class="card cli-elenco">' + g.foglio.schede.map(c=>rigaFoglio(c, iso)).join("") + '</div>');
  if(g.annullati.length) html += sezione("Annullati", g.annullati.length, elencoRighe(g.annullati, false));
  if(g.rapportiniNonLetti) html += '<div class="card nota">Lavori non programmati non disponibili (rete).</div>';
  return html || '<div class="card nota">Nessun intervento o lavoro il ' + esc(dataIt(iso)) + '.</div>';
}
export const contaLavori = g=>g.daEseguire.length + g.eseguiti.length + g.nonProgrammati.length + g.foglio.schede.length;
// eseguiti: interventi completati, lavori non programmati completati, schede compilate del foglio giornaliero
export const contaEseguiti = g=>g.eseguiti.length + g.nonProgrammati.filter(r=>r.stato === "completato").length + g.foglio.schede.filter(schedaCompilata).length;

export async function disegnaGiornoCal(){
  if(!$("cg-data").value) $("cg-data").value = oggiIso();
  const iso = $("cg-data").value;
  $("cg-titolo").textContent = dataLunga(iso);
  $("cg-oggi").classList.toggle("nascosto", iso === oggiIso());
  stato($("cg-stato"), "Caricamento…");
  let g;
  try{ g = await lavoriDelGiorno(iso); }
  catch(e){
    if($("cg-data").value !== iso) return;
    stato($("cg-stato"), messaggioErrore(e), "err"); $("cg-elenco").innerHTML = ""; return;
  }
  if($("cg-data").value !== iso) return;          // nel frattempo si e' cambiato giorno
  stato($("cg-stato"), "");
  const totale = contaLavori(g);
  $("cg-conteggio").textContent = totale ? totale + (totale === 1 ? " lavoro" : " lavori") : "";
  $("cg-elenco").innerHTML = htmlLavoriGiorno(g, iso);
}
export function apriGiornoCal(iso){
  $("cg-data").value = iso || oggiIso();
  emetti("giorno-scelto", $("cg-data").value);     // la Home segue il giorno scelto nel Calendario
  if(vistaCorrente === "calgiorno") disegnaGiornoCal(); else mostraVista("calgiorno");
}
export function spostaGiornoCal(delta){
  const d = new Date(($("cg-data").value || oggiIso()) + "T12:00:00");
  d.setDate(d.getDate() + delta);
  apriGiornoCal(isoDi(d));
}
export function apriFoglioGiornoCal(){ apriGiorno($("cg-data").value || oggiIso()); }

// ---------------------------------------------------------------- Calendario: Settimana
export async function disegnaInterventiSettimana(isoGiorno){
  const giorni = giorniSettimana(isoGiorno);
  const cont = $("sett-interventi");
  stato($("sett-int-stato"), "Caricamento…");
  let lista;
  try{
    await operaiAttivi().catch(()=>[]);
    lista = await interventiPeriodo(giorni[0], giorni[6]);
  }catch(e){
    if(!giorni.includes($("settdata").value)) return;
    stato($("sett-int-stato"), messaggioErrore(e), "err"); cont.innerHTML = ""; return;
  }
  if(!giorni.includes($("settdata").value)) return;
  stato($("sett-int-stato"), "");
  const oggi = oggiIso();
  cont.innerHTML = giorni.map(g=>{
    const delGiorno = lista.filter(i=>i.data === g).sort(ordina);
    const n = delGiorno.filter(attivo).length;
    return '<div class="ag-giorno' + (g === oggi ? " oggi" : "") + '">' +
      '<button type="button" class="ag-giorno-testa" onclick="apriGiornoCal(\'' + g + '\')">' +
        '<span>' + esc(giornoBreve(g)) + (g === oggi ? ' · oggi' : '') + '</span>' +
        '<span class="ag-conta">' + (n ? n + (n === 1 ? " intervento" : " interventi") : "—") + '</span></button>' +
      (delGiorno.length ? elencoRighe(delGiorno, false) : '') +
    '</div>';
  }).join("");
}

// ---------------------------------------------------------------- Calendario: Mese
// interventi (non annullati) per giorno del mese: per la griglia e il giorno piu' carico
export async function conteggiMese(mese){
  const g = giorniMese(mese);
  const lista = await interventiPeriodo(g[0], g[g.length - 1]);
  const conta = {};
  lista.filter(attivo).forEach(i=>{ conta[i.data] = (conta[i.data] || 0) + 1; });
  return { conta, totale: lista.filter(attivo).length };
}
export function riepilogoMese(c){
  const giorni = Object.keys(c.conta);
  if(!c.totale) return "Nessun intervento in programma nel mese.";
  const max = giorni.reduce((a, g)=>c.conta[g] > (c.conta[a] || 0) ? g : a, giorni[0]);
  return c.totale + (c.totale === 1 ? " intervento" : " interventi") + " nel mese · giorno più carico: " +
    giornoBreve(max) + " (" + c.conta[max] + ")";
}

// apertura di Home, Lavoro o Calendario da un'altra schermata: dati rinfrescati dal database.
// Spostandosi dentro il Calendario (giorno/settimana/mese, frecce) si riusa quanto gia' letto.
su("vista-cambiata", v=>{
  const gruppo = x=>CALENDARIO.includes(x) ? "cal" : x;
  if(CON_DATI.includes(v) && gruppo(v) !== gruppo(vistaCorrente)) invalidaInterventi();
});
registraVista("calgiorno", disegnaGiornoCal);
