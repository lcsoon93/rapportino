// Stampe e report (vista "rapporti": PDF del giorno e del mese, report ore; l'elenco dei rapportini e' in
// Cerca) e archivio della vecchia app: giornate del foglio giornaliero (consultazione e PDF, admin/company).
import { leggiDB, leggiMappa } from "../core/storage.js";
import { registraVista, vistaCorrente } from "../core/navigation.js";
import { su } from "../core/eventi.js";
import { caricaGiornata } from "./rapportini.js";
import { schedaCompilata, statoScheda } from "../services/stato-schede.js";
import { inviaPDF } from "../services/condivisione.js";
import { sincronizza } from "../services/sync.js";
import { dataLunga, giorniMese, oggiIso } from "../utils/dates.js";
import { esc } from "../utils/formatters.js";
import { icona } from "../utils/dom.js";
import { inizializzaPDFGiornata } from "./stampa-giornata.js";
import { inizializzaPDFMese } from "./stampa-mese.js";

const $ = id=>document.getElementById(id);
const BADGE = {
  firmata: '<span class="badge ok">' + icona("check") + 'Firmato</span>',
  compilata: '<span class="badge att">' + icona("clock") + 'Da firmare</span>',
  dafare: '<span class="badge neutro">' + icona("file") + 'Da compilare</span>',
};

// ---------------------------------------------------------------- archivio della vecchia app
// giornate del foglio giornaliero (consultazione e PDF), per mese; i lavori sono gia' tra i rapportini
export function disegnaArchivio(){
  if(!$("arc-mese").value) $("arc-mese").value = oggiIso().slice(0, 7);
  $("info-giorni").textContent = Object.keys(leggiDB()).length;
  disegnaGiornate();
}
export function spostaMeseArchivio(delta){
  const [a, m] = ($("arc-mese").value || oggiIso().slice(0, 7)).split("-").map(Number);
  const d = new Date(a, m - 1 + delta, 1);
  $("arc-mese").value = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  disegnaGiornate();
}
function disegnaGiornate(){
  const db = leggiDB(), ass = leggiMappa("assegnazioni");
  const giorni = giorniMese($("arc-mese").value || oggiIso().slice(0, 7)).filter(g=>db[g]).reverse();
  $("rap-elenco").innerHTML = giorni.length ? giorni.map(g=>{
    const clienti = db[g].clienti || [];
    const conPdf = clienti.some(schedaCompilata);
    return '<article class="card giorno-rap">' +
      '<div class="gr-top"><span class="rg-data">' + g.slice(8) + '/' + g.slice(5, 7) + '</span>' +
      '<b style="flex:1;min-width:0">' + esc(dataLunga(g)) + '</b>' +
      (conPdf ? '<button type="button" class="btn btn-secondario" style="min-height:40px;padding:6px 12px" onclick="pdfRapporto(this,\'' + g + '\')">' + icona("file") + '<span>PDF</span></button>' : '') +
      '</div>' +
      '<div class="int-meta">' + (db[g].tecnici ? '<span>' + icona("users", "i-sm") + esc(db[g].tecnici) + '</span>' : '') +
        '<span>' + (ass[g] && ass[g].length ? ass[g].length + (ass[g].length === 1 ? " operaio assegnato" : " operai assegnati") : "nessuna assegnazione") + '</span></div>' +
      '<div class="gr-clienti">' + (clienti.length ? clienti.map(c=>
        '<div class="gr-cliente"><b>' + esc(c.nome || "(senza nome)") + '</b>' + BADGE[statoScheda(c)] + '</div>').join("") : '<span class="nota" style="padding:0">Nessuna scheda</span>') + '</div>' +
    '</article>';
  }).join("") : '<div class="card nota">Nessuna giornata in questo mese.</div>';
}
// il PDF si genera dalla giornata caricata nel modulo (nascosto): stessa impaginazione di sempre
export function pdfRapporto(btn, giorno){
  document.getElementById("data").value = giorno;
  caricaGiornata(giorno);
  inviaPDF(btn);
}

registraVista("rapporti", ()=>{ inizializzaPDFGiornata(); inizializzaPDFMese(); });
registraVista("archivio", ()=>{ disegnaArchivio(); sincronizza(true); });
su("sincronizzato", ()=>{ if(vistaCorrente === "archivio") disegnaArchivio(); });
