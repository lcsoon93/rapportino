// Assenze del personale (ferie, malattia, permesso): solo calcoli, nessun DOM e nessuna rete
// (usati dalla Home, dal report ore del mese, dal PDF del mese e dai test).
// Tabella "assenze" (migrazione 20261202090000): una riga per persona e giorno.
// - ferie e malattia: giornata intera = 9 ore (stesso orario ordinario del monte ore);
// - permesso: solo l'orario indicato (dalle-alle), al massimo 9 ore.
// Nel report del mese le ore di assenza dei giorni lavorativi si tolgono dal monte ore dovuto.
export const TIPI_ASSENZA = { ferie: "Ferie", malattia: "Malattia", permesso: "Permesso" };
export const GIORNATA_MINUTI = 9 * 60;
export const MAX_GIORNI_PERIODO = 62;

const ORA = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const minuti = hhmm=>{ const m = String(hhmm || "").slice(0, 5).match(ORA); return m ? +m[1] * 60 + +m[2] : NaN; };
const p2 = n=>String(n).padStart(2, "0");
// date locali, nessuna conversione UTC
const daIso = iso=>{ const [a, m, g] = iso.split("-").map(Number); return new Date(a, m - 1, g); };
const isoDa = d=>d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
export const lavorativo = iso=>{ const w = daIso(iso).getDay(); return w !== 0 && w !== 6; };
const dataValida = iso=>DATA.test(String(iso || "")) && isoDa(daIso(iso)) === iso;

// giorni dal-al compresi (al massimo MAX_GIORNI_PERIODO + 1, poi si ferma)
export function giorniPeriodo(dal, al){
  const out = [];
  for(let d = daIso(dal); out.length <= MAX_GIORNI_PERIODO; d.setDate(d.getDate() + 1)){
    const iso = isoDa(d);
    if(iso > al) break;
    out.push(iso);
  }
  return out;
}

// Controlla i dati del modulo e prepara le righe da salvare (una per giorno).
// Ferie e malattia: dal-al, solo i giorni lavorativi (lunedi'-venerdi'); un solo giorno scelto vale anche
// se e' sabato o domenica. Permesso: un giorno con dalle-alle.
// -> { righe: [{ data, tipo, dalle, alle, note }], errore: "" }
export function preparaAssenze({ tipo, dal, al, dalle, alle, note }){
  const no = errore=>({ righe: [], errore });
  if(!TIPI_ASSENZA[tipo]) return no("Scegli ferie, malattia o permesso.");
  if(!dataValida(dal)) return no(tipo === "permesso" ? "Indica il giorno del permesso." : "Indica il primo giorno.");
  const n = String(note || "").replace(/\s+/g, " ").trim().slice(0, 300);
  if(tipo === "permesso"){
    const d = minuti(dalle), a = minuti(alle);
    if(isNaN(d) || isNaN(a)) return no("Indica l'orario del permesso (dalle – alle).");
    if(a <= d) return no("L'orario di fine del permesso deve essere dopo l'inizio.");
    return { righe: [{ data: dal, tipo, dalle: String(dalle).slice(0, 5), alle: String(alle).slice(0, 5), note: n }], errore: "" };
  }
  const fine = al || dal;
  if(!dataValida(fine)) return no("Indica l'ultimo giorno.");
  if(fine < dal) return no("L'ultimo giorno è prima del primo.");
  const giorni = giorniPeriodo(dal, fine);
  if(giorni.length > MAX_GIORNI_PERIODO) return no("Periodo troppo lungo: al massimo " + MAX_GIORNI_PERIODO + " giorni per volta.");
  const scelti = giorni.length === 1 ? giorni : giorni.filter(lavorativo);
  if(!scelti.length) return no("Nel periodo non ci sono giorni lavorativi (lunedì–venerdì).");
  return { righe: scelti.map(data=>({ data, tipo, dalle: null, alle: null, note: n })), errore: "" };
}

// ore di assenza di una riga: giornata intera (9 ore) o l'orario del permesso (al massimo 9 ore)
export function minutiAssenza(a){
  if(!a) return 0;
  if(a.tipo !== "permesso") return GIORNATA_MINUTI;
  const d = minuti(a.dalle), f = minuti(a.alle);
  return isNaN(d) || isNaN(f) || f <= d ? 0 : Math.min(f - d, GIORNATA_MINUTI);
}
export function etichettaAssenza(a){
  const t = TIPI_ASSENZA[a.tipo] || a.tipo;
  return a.tipo === "permesso" ? t + " " + String(a.dalle || "").slice(0, 5) + "–" + String(a.alle || "").slice(0, 5) : t;
}

// Riepilogo per operaio (chiave: nome): giorni di ferie e malattia, ore di permesso e minuti da togliere
// dal monte ore (solo giorni lavorativi: sabato e domenica non sono nel monte ore).
// -> { nome: { ferie, malattia, permessi, permessoMinuti, minuti, giorni: [iso] } }
export function riepilogoAssenze(assenze, nome = id=>id){
  const out = {};
  (assenze || []).forEach(a=>{
    const n = nome(a.operaio_id);
    const r = out[n] = out[n] || { ferie: 0, malattia: 0, permessi: 0, permessoMinuti: 0, minuti: 0, giorni: [] };
    if(a.tipo === "ferie") r.ferie++;
    else if(a.tipo === "malattia") r.malattia++;
    else { r.permessi++; r.permessoMinuti += minutiAssenza(a); }
    if(lavorativo(a.data)) r.minuti += minutiAssenza(a);
    r.giorni.push(a.data);
  });
  Object.values(out).forEach(r=>r.giorni.sort());
  return out;
}
// "ferie 3 g. · malattia 1 g. · permessi 2h30" (vuoto se nessuna assenza)
export function testoRiepilogoAssenze(r, oreTesto){
  if(!r) return "";
  return [r.ferie ? "ferie " + r.ferie + " g." : "", r.malattia ? "malattia " + r.malattia + " g." : "",
    r.permessi ? "permess" + (r.permessi === 1 ? "o " : "i ") + oreTesto(r.permessoMinuti) : ""].filter(Boolean).join(" · ");
}

// Elenco compatto: giorni consecutivi (o separati solo dal fine settimana) della stessa persona, dello
// stesso tipo e con le stesse note diventano un periodo. I permessi restano uno per riga.
// -> [{ operaio_id, tipo, dal, al, giorni, ids, dalle, alle, note }]
export function raggruppaAssenze(assenze){
  const ord = [...(assenze || [])].sort((a, b)=>String(a.operaio_id).localeCompare(String(b.operaio_id)) || a.data.localeCompare(b.data));
  const gruppi = [];
  ord.forEach(a=>{
    const g = gruppi[gruppi.length - 1];
    const vicino = g && g.operaio_id === a.operaio_id && g.tipo === a.tipo && a.tipo !== "permesso" && (g.note || "") === (a.note || "") &&
      giorniPeriodo(g.al, a.data).slice(1, -1).every(x=>!lavorativo(x)) && a.data > g.al;
    if(vicino){ g.al = a.data; g.giorni++; g.ids.push(a.id); }
    else gruppi.push({ operaio_id: a.operaio_id, tipo: a.tipo, dal: a.data, al: a.data, giorni: 1, ids: [a.id], dalle: a.dalle || null, alle: a.alle || null, note: a.note || "" });
  });
  return gruppi.sort((a, b)=>a.dal.localeCompare(b.dal) || String(a.operaio_id).localeCompare(String(b.operaio_id)));
}
