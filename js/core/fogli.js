// Menu e conferme comuni, uguali in tutta l'app:
//  - menuAzioni(ancora, voci): menu "⋯" accanto al pulsante. Una voce non disponibile resta visibile,
//    spenta e con il motivo (niente pulsanti che spariscono o "non fanno niente").
//  - conferma({...}): domanda dal basso con il riepilogo di cosa cambia; risponde true / false.
//    I pulsanti dicono l'azione ("Sì, elimina" / "No, tienilo"): mai un "Annulla" ambiguo.
//  - scegli({...}): foglio dal basso con righe da toccare (es. "Nuovo rapportino: per quale lavoro?").
//  - avvisoBreve(testo): messaggio in basso che sparisce da solo (es. "Rapportino eliminato").
// Solo interfaccia: chi puo' fare cosa lo decidono le policy del database.
import { esc } from "../utils/formatters.js";
import { icona } from "../utils/dom.js";

// ---------------------------------------------------------------- menu "⋯"
// voci: [{ testo, sotto?, icona, tono?: "rosso" | "arancio" | "blu", spenta?: bool, motivo?, azione?, id? }]
let menuAperto = null;
export function chiudiMenu(){
  if(!menuAperto) return;
  const { el, ancora } = menuAperto;
  menuAperto = null;
  el.remove();
  document.removeEventListener("keydown", tastiMenu, true);
  if(ancora && document.contains(ancora)){ ancora.setAttribute("aria-expanded", "false"); ancora.focus({ preventScroll: true }); }
}
function tastiMenu(e){
  if(!menuAperto) return;
  if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); chiudiMenu(); return; }
  if(e.key === "ArrowDown" || e.key === "ArrowUp"){
    const voci = [...menuAperto.el.querySelectorAll(".tendina-voce")];
    const i = voci.indexOf(document.activeElement);
    const j = e.key === "ArrowDown" ? (i + 1) % voci.length : (i - 1 + voci.length) % voci.length;
    e.preventDefault(); voci[j].focus();
  }
}
export function menuAzioni(ancora, voci, etichetta){
  chiudiMenu();
  const el = document.createElement("div");
  el.className = "tendina";
  el.innerHTML = '<div class="tendina-sfondo"></div><div class="tendina-menu" role="menu" aria-label="' + esc(etichetta || "Altre azioni") + '">' +
    voci.map((v, k)=>'<button type="button" role="menuitem" class="tendina-voce' + (v.tono ? " " + v.tono : "") + (v.spenta ? " spenta" : "") + '"' +
      (v.id ? ' id="' + esc(v.id) + '"' : '') + (v.spenta ? ' aria-disabled="true"' : '') + ' data-k="' + k + '">' +
      '<span class="tv-ic">' + icona(v.icona || "chev-r") + '</span>' +
      '<span class="tv-testi"><b>' + esc(v.testo) + '</b>' + (v.spenta && v.motivo ? '<small>' + esc(v.motivo) + '</small>' : v.sotto ? '<small>' + esc(v.sotto) + '</small>' : '') + '</span></button>').join("") +
    '</div>';
  document.body.appendChild(el);
  menuAperto = { el, ancora };
  if(ancora){ ancora.setAttribute("aria-haspopup", "menu"); ancora.setAttribute("aria-expanded", "true"); }
  const menu = el.querySelector(".tendina-menu");
  // posizione: sotto il pulsante, allineato a destra; sopra se in basso non c'e' spazio
  const r = ancora ? ancora.getBoundingClientRect() : { top: 60, bottom: 60, right: innerWidth - 12 };
  menu.style.right = Math.max(12, innerWidth - r.right) + "px";
  const h = menu.offsetHeight;
  menu.style.top = (r.bottom + 6 + h > innerHeight - 12 && r.top - 6 - h > 12 ? r.top - 6 - h : Math.min(r.bottom + 6, Math.max(12, innerHeight - h - 12))) + "px";
  el.querySelector(".tendina-sfondo").onclick = chiudiMenu;
  menu.onclick = e=>{
    const b = e.target.closest(".tendina-voce");
    if(!b) return;
    const v = voci[+b.dataset.k];
    if(v.spenta) return;                    // spenta: resta aperta, si legge il motivo
    chiudiMenu();
    if(v.azione) v.azione();
  };
  document.addEventListener("keydown", tastiMenu, true);
  const prima = menu.querySelector(".tendina-voce:not(.spenta)") || menu.querySelector(".tendina-voce");
  if(prima) prima.focus({ preventScroll: true });
  return el;
}

// ---------------------------------------------------------------- conferma
// opz: { titolo, icona?, tono?: "rosso" | "arancio", riepilogo?: { titolo, righe: [] }, avviso?: string | string[],
//        si: "Sì, elimina", no: "No, tienilo" }
let confermaAperta = null;
export function conferma(opz){
  if(confermaAperta) confermaAperta(false);
  const tono = opz.tono || "rosso";
  const avvisi = [].concat(opz.avviso || []).filter(Boolean);
  const el = document.createElement("div");
  el.className = "foglio conferma";
  el.setAttribute("role", "alertdialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-labelledby", "cf-titolo");
  el.setAttribute("aria-describedby", "cf-corpo");
  el.innerHTML = '<div class="foglio-sfondo"></div><div class="foglio-pannello">' +
    '<div class="cf-testa"><span class="cf-ic ' + tono + '">' + icona(opz.icona || "trash") + '</span><h2 id="cf-titolo">' + esc(opz.titolo) + '</h2></div>' +
    '<div id="cf-corpo">' +
      (opz.riepilogo ? '<div class="cf-riepilogo"><b>' + esc(opz.riepilogo.titolo || "") + '</b>' +
        (opz.riepilogo.righe || []).filter(Boolean).map(r=>'<span>' + esc(r) + '</span>').join("") + '</div>' : '') +
      (avvisi.length ? '<div class="cf-avviso ' + tono + '">' + icona("alert") + '<div>' + avvisi.map(a=>'<p>' + esc(a) + '</p>').join("") + '</div></div>' : '') +
    '</div>' +
    '<div class="cf-pulsanti"><button type="button" class="btn btn-secondario" id="cf-no">' + esc(opz.no || "No") + '</button>' +
    '<button type="button" class="btn btn-' + (tono === "arancio" ? "attenzione" : "pericolo") + '" id="cf-si">' + (tono === "rosso" ? icona("trash") : "") + '<span>' + esc(opz.si || "Sì") + '</span></button></div>' +
    '</div>';
  const focusPrima = document.activeElement;
  document.body.appendChild(el);
  document.body.classList.add("foglio-aperto");
  return new Promise(ok=>{
    const fine = esito=>{
      if(confermaAperta !== fine) return;
      confermaAperta = null;
      document.removeEventListener("keydown", tasti, true);
      el.remove();
      if(!document.querySelector(".foglio:not(.nascosto)")) document.body.classList.remove("foglio-aperto");
      if(focusPrima && document.contains(focusPrima)) focusPrima.focus({ preventScroll: true });
      ok(esito);
    };
    const tasti = e=>{ if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); fine(false); } };
    confermaAperta = fine;
    document.addEventListener("keydown", tasti, true);
    el.querySelector(".foglio-sfondo").onclick = ()=>fine(false);
    el.querySelector("#cf-no").onclick = ()=>fine(false);
    el.querySelector("#cf-si").onclick = ()=>fine(true);
    el.querySelector("#cf-no").focus({ preventScroll: true });   // la scelta prudente ha il fuoco
  });
}

// ---------------------------------------------------------------- scelta da un elenco
// Foglio dal basso con righe da toccare: un tocco = una scelta. Risponde con il "valore" della voce
// scelta, oppure null (×, Esc, tocco fuori dal foglio).
// opz: { titolo, nota?, gruppi: [{ titolo?, voci: [{ id?, testo, sotto?, ora?, icona?, tono?: "arancio" | "viola", valore }] }],
//        ancora?: elemento }  con "ancora" (da computer) il foglio si apre come tendina sotto quel pulsante
let sceltaAperta = null;
export function scegli(opz){
  if(sceltaAperta) sceltaAperta(null);
  const voci = [];
  const riga = v=>{
    const k = voci.push(v) - 1;
    return '<button type="button" class="sl-voce' + (v.tono ? " " + v.tono : "") + '"' + (v.id ? ' id="' + esc(v.id) + '"' : '') + ' data-k="' + k + '">' +
      (v.ora ? '<span class="sl-ora">' + esc(v.ora) + '</span>' : '<span class="sl-ic">' + icona(v.icona || "file") + '</span>') +
      '<span class="sl-testi"><b>' + esc(v.testo) + '</b>' + (v.sotto ? '<small>' + esc(v.sotto) + '</small>' : '') + '</span>' +
      '<span class="sl-freccia">' + icona("chev-r") + '</span></button>';
  };
  const el = document.createElement("div");
  el.className = "foglio scelta";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-labelledby", "sl-titolo");
  el.innerHTML = '<div class="foglio-sfondo"></div><div class="foglio-pannello">' +
    '<div class="foglio-testa"><h2 id="sl-titolo">' + esc(opz.titolo) + '</h2>' +
    '<button type="button" class="foglio-chiudi" id="sl-chiudi" aria-label="Chiudi">×</button></div>' +
    (opz.nota ? '<p class="sl-nota" id="sl-nota">' + icona("info") + '<span>' + esc(opz.nota) + '</span></p>' : '') +
    (opz.gruppi || []).filter(g=>g.voci && g.voci.length).map(g=>'<div class="sl-gruppo">' +
      (g.titolo ? '<div class="sl-gruppo-tit">' + esc(g.titolo) + '</div>' : '') +
      '<div class="sl-righe">' + g.voci.map(riga).join("") + '</div></div>').join("") +
    '</div>';
  const focusPrima = document.activeElement;
  document.body.appendChild(el);
  document.body.classList.add("foglio-aperto");
  if(opz.ancora && document.contains(opz.ancora)){
    const r = opz.ancora.getBoundingClientRect(), p = el.querySelector(".foglio-pannello");
    el.classList.add("ancorato");
    p.style.left = Math.round(Math.max(12, Math.min(r.left, innerWidth - p.offsetWidth - 12))) + "px";
    p.style.top = Math.round(Math.min(r.bottom + 8, Math.max(12, innerHeight - p.offsetHeight - 12))) + "px";
  }
  return new Promise(ok=>{
    const fine = valore=>{
      if(sceltaAperta !== fine) return;
      sceltaAperta = null;
      document.removeEventListener("keydown", tasti, true);
      el.remove();
      if(!document.querySelector(".foglio:not(.nascosto)")) document.body.classList.remove("foglio-aperto");
      if(valore == null && focusPrima && document.contains(focusPrima)) focusPrima.focus({ preventScroll: true });
      ok(valore);
    };
    const tasti = e=>{ if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); fine(null); } };
    sceltaAperta = fine;
    document.addEventListener("keydown", tasti, true);
    el.querySelector(".foglio-sfondo").onclick = ()=>fine(null);
    el.querySelector("#sl-chiudi").onclick = ()=>fine(null);
    el.querySelector(".foglio-pannello").addEventListener("click", e=>{
      const b = e.target.closest(".sl-voce");
      if(b) fine(voci[+b.dataset.k].valore);
    });
    const prima = el.querySelector(".sl-voce");
    (prima || el.querySelector("#sl-chiudi")).focus({ preventScroll: true });
  });
}

// ---------------------------------------------------------------- avviso breve
let timerAvviso = null;
export function avvisoBreve(testo, tipo){
  let el = document.getElementById("avviso-breve");
  if(!el){
    el = document.createElement("div");
    el.id = "avviso-breve";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  el.className = "avviso-breve" + (tipo ? " " + tipo : "");
  el.innerHTML = icona(tipo === "err" ? "alert" : "check") + '<span>' + esc(testo) + '</span>';
  clearTimeout(timerAvviso);
  timerAvviso = setTimeout(()=>{ el.className = "avviso-breve nascosto"; }, 4000);
}
