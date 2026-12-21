// Home (La mia giornata): riquadro "Ferie, malattia e permessi".
// Ognuno segna le proprie assenze; amministratore e azienda (permesso "assenze.gestisci") anche quelle
// degli operai. Elenco: dal mese scorso ai prossimi tre mesi, periodi consecutivi raggruppati.
import { profilo } from "../core/sessione.js";
import { puo } from "../core/permessi.js";
import { nomeOperaio, operaiAttivi } from "../services/api-lavori.js";
import { eliminaAssenze, elencoAssenze, segnaAssenze } from "../services/assenze.js";
import { etichettaAssenza, preparaAssenze, raggruppaAssenze, TIPI_ASSENZA } from "../services/assenze-logica.js";
import { dataIt, oggiIso } from "../utils/dates.js";
import { esc } from "../utils/formatters.js";

const $ = id=>document.getElementById(id);
let tipo = "ferie", gruppi = [], giro = 0;
const sposta = (iso, n)=>{ const [a, m, g] = iso.split("-").map(Number); const d = new Date(a, m - 1, g + n);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const GIORNI = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
const giornoBreve = iso=>{ const [a, m, g] = iso.split("-").map(Number); return GIORNI[new Date(a, m - 1, g).getDay()] + " " + dataIt(iso).slice(0, 5); };

function messaggio(t, tipoMsg){ const el = $("as-msg"); if(!el) return; el.textContent = t || ""; el.className = "msg-info" + (tipoMsg ? " " + tipoMsg : ""); }

export async function disegnaAssenze(){
  if(!$("as-box") || !profilo) return;
  const n = ++giro, tutti = puo("assenze.gestisci");
  const oggi = oggiIso();
  $("as-titolo").textContent = tutti ? "Ferie, malattia e permessi" : "Le mie ferie, malattia e permessi";
  try{
    await operaiAttivi().catch(()=>[]);
    const lista = await elencoAssenze({ dal: sposta(oggi, -31), al: sposta(oggi, 92), operaio: tutti ? null : profilo.id });
    if(n !== giro) return;
    gruppi = raggruppaAssenze(lista);
    // calendario disponibilità: prossimi 14 giorni, chi è assente (admin/ufficio) o le proprie assenze
    const cal = $("as-calendario");
    if(cal){
      const perGiorno = new Map();
      lista.forEach(a=>{ if(!perGiorno.has(a.data)) perGiorno.set(a.data, []); perGiorno.get(a.data).push(a); });
      cal.innerHTML = '<p class="elenco-nota" style="margin:8px 2px 6px"><b>Disponibilità prossimi 14 giorni</b> · Ferie, Malattia, Permesso/Altra assenza</p>' +
        '<div class="as-cal">' + Array.from({ length: 14 }, (_, k)=>{
          const iso = sposta(oggi, k), assenti = perGiorno.get(iso) || [];
          const nomi = tutti ? assenti.map(a=>nomeOperaio(a.operaio_id) + " (" + TIPI_ASSENZA[a.tipo] + ")").join(", ") : assenti.map(a=>TIPI_ASSENZA[a.tipo]).join(", ");
          return '<div class="as-giorno' + (assenti.length ? " occupato" : "") + '" title="' + esc(nomi || "Tutti disponibili") + '">' +
            '<b>' + esc(giornoBreve(iso)) + '</b><small>' + esc(assenti.length ? (tutti ? assenti.length + " assenti" : nomi) : "Disponibile") + '</small></div>';
        }).join("") + '</div>';
    }
    $("as-elenco").innerHTML = gruppi.length ? gruppi.map((g, i)=>{
      const quando = g.dal === g.al ? giornoBreve(g.dal) : giornoBreve(g.dal) + " – " + giornoBreve(g.al) + " (" + g.giorni + " g.)";
      const passato = g.al < oggi;
      return '<div class="as-riga' + (passato ? " passata" : "") + '"><span class="as-tipo as-' + g.tipo + '">' + esc(TIPI_ASSENZA[g.tipo]) + '</span>' +
        '<span class="as-testi"><span class="as-quando">' + esc(quando) + (g.tipo === "permesso" ? " · " + esc(etichettaAssenza(g).replace(/^Permesso /, "")) : "") + '</span>' +
        (tutti ? '<span class="as-chi">' + esc(nomeOperaio(g.operaio_id)) + '</span>' : '') +
        (g.note ? '<span class="as-note">' + esc(g.note) + '</span>' : '') + '</span>' +
        '<button type="button" class="mini pericolo" onclick="eliminaAssenzaUI(' + i + ')" aria-label="Elimina"><svg class="i i-sm"><use href="#i-trash"/></svg></button></div>';
    }).join("") : '<p class="elenco-nota" style="margin:4px 2px">Nessuna assenza segnata dal mese scorso ai prossimi tre mesi.</p>';
  }catch(e){
    if(n !== giro) return;
    $("as-elenco").innerHTML = '<p class="elenco-nota" style="margin:4px 2px">' + esc(e.message) + '</p>';
  }
}

export async function apriFormAssenza(){
  const oggi = oggiIso();
  $("as-form").classList.remove("nascosto");
  $("as-apri").classList.add("nascosto");
  if(!$("as-dal").value) $("as-dal").value = oggi;
  if(!$("as-al").value) $("as-al").value = $("as-dal").value;
  if(puo("assenze.gestisci")){
    const operai = await operaiAttivi().catch(()=>[]);
    const sel = $("as-operaio"), prima = sel.value;
    sel.innerHTML = '<option value="">Scegli…</option>' + operai.map(o=>'<option value="' + esc(o.id) + '">' + esc(o.nome || o.username) + '</option>').join("");
    sel.value = prima || (operai.some(o=>o.id === profilo.id) ? profilo.id : "");
  }
  tipoAssenza(tipo);
  messaggio("");
}
export function chiudiFormAssenza(){
  $("as-form").classList.add("nascosto");
  $("as-apri").classList.remove("nascosto");
  messaggio("");
}
export function tipoAssenza(t){
  tipo = TIPI_ASSENZA[t] ? t : "ferie";
  Object.keys(TIPI_ASSENZA).forEach(k=>$("as-t-" + k).setAttribute("aria-pressed", k === tipo));
  const permesso = tipo === "permesso";
  $("as-al-box").classList.toggle("nascosto", permesso);
  $("as-orario").classList.toggle("nascosto", !permesso);
  $("as-dal-lab").textContent = permesso ? "Giorno" : "Dal";
}
// se l'ultimo giorno resta prima del primo, si allinea
export function dataAssenza(){ if($("as-al").value < $("as-dal").value) $("as-al").value = $("as-dal").value; }

export async function salvaAssenzaUI(btn){
  const operaio = puo("assenze.gestisci") ? $("as-operaio").value : profilo.id;
  if(!operaio){ messaggio("Scegli l'operaio.", "err"); return; }
  const p = preparaAssenze({ tipo, dal: $("as-dal").value, al: $("as-al").value, dalle: $("as-dalle").value, alle: $("as-alle").value, note: $("as-note").value });
  if(p.errore){ messaggio(p.errore, "err"); return; }
  btn.disabled = true; btn.classList.add("in-corso");
  try{
    const r = await segnaAssenze(operaio, p.righe);
    const chi = operaio === profilo.id ? "" : " per " + nomeOperaio(operaio);
    const gia = r.gia.length ? " " + r.gia.length + (r.gia.length === 1 ? " giorno era già segnato" : " giorni erano già segnati") + " e non è cambiato (eliminalo e risegnalo per correggerlo)." : "";
    messaggio(r.inserite ? "Salvato ✓ " + TIPI_ASSENZA[tipo] + chi + ": " + r.inserite + (r.inserite === 1 ? " giorno." : " giorni.") + gia : "Niente da salvare:" + gia, r.gia.length ? "att" : "");
    if(r.inserite){ $("as-note").value = ""; $("as-form").classList.add("nascosto"); $("as-apri").classList.remove("nascosto"); }
    await disegnaAssenze();
  }catch(e){
    messaggio("Non salvato: " + e.message, "err");
  }finally{ btn.disabled = false; btn.classList.remove("in-corso"); }
}

export async function eliminaAssenzaUI(i){
  const g = gruppi[i];
  if(!g) return;
  const quando = g.dal === g.al ? dataIt(g.dal) : "dal " + dataIt(g.dal) + " al " + dataIt(g.al) + " (" + g.giorni + " giorni)";
  const chi = g.operaio_id === (profilo && profilo.id) ? "" : " di " + nomeOperaio(g.operaio_id);
  if(!confirm("Eliminare " + TIPI_ASSENZA[g.tipo].toLowerCase() + chi + " " + quando + "?")) return;
  try{
    const n = await eliminaAssenze(g.ids);
    messaggio(n ? "Eliminato ✓" : "Niente eliminato: non hai il permesso di modificare questa assenza.", n ? "" : "err");
  }catch(e){ messaggio("Non eliminato: " + e.message, "err"); }
  await disegnaAssenze();
}
