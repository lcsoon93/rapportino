// Scheda "Cerca": logica pura (niente DOM né rete), provata in tests/unit/cerca.test.mjs.
// - corrisponde(testo, ricerca): tutte le parole cercate presenti (senza maiuscole e accenti);
// - testoRapportino / testoIntervento: dove si cerca (cliente, indirizzo, lavoro, materiali, operai…);
// - perGiorno(elenco, oggi): righe raggruppate per giorno, il più recente in alto, con "Oggi"/"Ieri";
// - giornoBreve / giornoLungo / giornoSpostato: il filtro per giorno.
import { norma } from "./ricerca-logica.js";

export const paroleRicerca = testo=>norma(testo).split(" ").filter(p=>p.length >= 2);
export function corrisponde(testo, ricerca){
  const parole = paroleRicerca(ricerca);
  if(!parole.length) return true;
  const t = norma(testo);
  return parole.every(p=>t.includes(p));
}

const materialiTesto = m=>(Array.isArray(m) ? m : []).map(x=>x && (x.descrizione || x.a || x.nome || "")).join(" ");
// nome(id): nome leggibile dell'operaio
export function testoRapportino(r, nome = ()=>""){
  const i = r.interventi || {};
  return [r.cliente, r.indirizzo, r.telefono, r.tipologia, r.attivita, r.note, r.esito, r.firmatario,
    materialiTesto(r.materiali), i.descrizione, (r.rapportino_operai || []).map(o=>nome(o.operaio_id)).join(" ")].join(" | ");
}
export function testoIntervento(i, nome = ()=>""){
  return [i.cliente, i.indirizzo, i.telefono, i.tipologia, i.descrizione,
    (i.intervento_operai || []).filter(a=>!a.rimosso_il).map(a=>nome(a.operaio_id)).join(" ")].join(" | ");
}

const GIORNI = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const giorno = iso=>new Date(iso + "T12:00:00");
// date locali, mai convertite in UTC (in un fuso molto avanti mezzogiorno è ancora "ieri" in UTC)
function spostato(iso, n){
  const d = giorno(iso); d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
// "Oggi · giovedì 17", "Ieri · mercoledì 16", "Domani · venerdì 18", "lunedì 14 dicembre", "lunedì 14 dicembre 2025"
export function etichettaGiornoRicerca(iso, oggi){
  if(!iso) return "Senza data";
  const d = giorno(iso), nome = GIORNI[d.getDay()] + " " + d.getDate();
  if(iso === oggi) return "Oggi · " + nome;
  if(iso === spostato(oggi, -1)) return "Ieri · " + nome;
  if(iso === spostato(oggi, 1)) return "Domani · " + nome;
  return nome + " " + MESI[d.getMonth()] + (iso.slice(0, 4) !== String(oggi).slice(0, 4) ? " " + iso.slice(0, 4) : "");
}
// [{ data, etichetta, righe }] nell'ordine dei giorni (più recente prima); dentro il giorno l'ordine resta quello ricevuto
export function perGiorno(elenco, oggi){
  const gruppi = new Map();
  (elenco || []).forEach(x=>{ const k = x.data || ""; if(!gruppi.has(k)) gruppi.set(k, []); gruppi.get(k).push(x); });
  return [...gruppi.entries()].sort((a, b)=>b[0].localeCompare(a[0]))
    .map(([data, righe])=>({ data, etichetta: etichettaGiornoRicerca(data, oggi), righe }));
}
// filtro per giorno: "gio 17 dic" (con l'anno se non è quello di oggi), "giovedì 17 dicembre 2026", giorno dopo/prima
export function giornoBreve(iso, oggi){
  const d = giorno(iso);
  return GIORNI[d.getDay()].slice(0, 3) + " " + d.getDate() + " " + MESI[d.getMonth()].slice(0, 3) +
    (oggi && iso.slice(0, 4) !== String(oggi).slice(0, 4) ? " " + iso.slice(0, 4) : "");
}
export function giornoLungo(iso){
  const d = giorno(iso);
  return GIORNI[d.getDay()] + " " + d.getDate() + " " + MESI[d.getMonth()] + " " + d.getFullYear();
}
export const giornoSpostato = (iso, n)=>spostato(iso, n);
// "AAAA-MM" -> "Dicembre 2026"
export function nomeMeseAnno(am){
  const [a, m] = String(am || "").split("-").map(Number);
  return m ? MESI[m - 1].charAt(0).toUpperCase() + MESI[m - 1].slice(1) + " " + a : "";
}
export function periodoMese(am){
  const [a, m] = am.split("-").map(Number);
  return { dal: am + "-01", al: am + "-" + String(new Date(a, m, 0).getDate()).padStart(2, "0") };
}
export function meseSpostato(am, n){
  const [a, m] = am.split("-").map(Number);
  const d = new Date(a, m - 1 + n, 1);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}
