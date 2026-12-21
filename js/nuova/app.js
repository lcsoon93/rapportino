// Nuova app Rapportino, scritta da zero.
// Riusa SOLO sessione e dati Supabase esistenti (stesso database, stessi account):
// nessuna schermata, menu o flusso della vecchia app viene ripreso.
import { accedi, accediConPin, caricaProfilo, client, esci } from "../core/sessione.js";
import { caricaFotoStorage, leggiRapportino, nomeOperaio, operaiAttivi, registraAllegato, riapriRapportino, salvaIntervento, salvaRapportino } from "../services/api-lavori.js";
import { improntaFile, preparaFoto } from "../services/immagini.js";
import { assicuraJsPDF } from "../services/pdf/carica.js";
import { aggiornaOrari, orarioDelGiorno, salvaOrarioGiorno } from "../services/orario-giornata.js";
import { elencoAssenze } from "../services/assenze.js";
import { LOGO_B64 } from "../../assets/logo/logo.js";

const app = document.getElementById("app");
let profilo = null;
let vista = "oggi";
let schedaTrova = "rapportini";
let testoTrova = "";
let filtroLavoro = "tutti";
let operaiCache = [];

const esc = s=>String(s ?? "").replace(/[&<>"']/g, c=>({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const oggiISO = ()=>{ const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const piuGiorni = n=>{ const d = new Date(); d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const dataLunga = iso=>new Date(iso + "T12:00:00").toLocaleDateString("it-IT", { weekday:"long", day:"numeric", month:"long" });
const saluto = ()=>{ const h = new Date().getHours(); return h < 13 ? "Buongiorno" : h < 19 ? "Buon pomeriggio" : "Buonasera"; };
const nome = ()=>profilo ? (profilo.nome || profilo.username) : "";

function toast(testo){
  const t = document.createElement("div"); t.className = "toast"; t.textContent = testo;
  document.body.appendChild(t); setTimeout(()=>t.remove(), 3400);
}
function caricamento(){ app.innerHTML = '<div class="caricamento">Un attimo…</div>'; }
function erroreSemplice(e){
  const m = String((e && e.message) || e || "");
  if(/failed to fetch|network|load failed|connessione/i.test(m)) return "Nessuna connessione. Controlla la rete e riprova.";
  if(/jwt|sessione|401/i.test(m)) return "Sessione scaduta: esci e accedi di nuovo.";
  if(/permission|policy|row-level|42501/i.test(m)) return "Operazione non consentita per il tuo account.";
  if(/ore lavorate/i.test(m)) return "Indica le ore lavorate (dalle–alle) per completare.";
  if(/attivit/i.test(m)) return "Descrivi cosa hai fatto per completare.";
  if(/indexeddb|database locale|idb/i.test(m)) return "Archivio del telefono non disponibile: chiudi e riapri l'app.";
  return m && m.length < 140 && !/[{}<>]/.test(m) ? m : "Qualcosa non ha funzionato. Riprova tra un attimo.";
}
function bloccoErrore(e, azione){
  return `<div class="vuoto"><b>Non riesco a caricare.</b><br>${esc(erroreSemplice(e))}<br><br>
    <button class="secondario" data-riprova>Riprova</button></div>`;
}

// ---------------------------------------------------------------- accesso
function schermataAccesso(messaggio = "", modoPin = localStorage.getItem("nuova-modo") === "pin"){
  app.innerHTML = `
  <main class="accesso">
    <img src="${LOGO_B64}" alt="COMP.HAS">
    <h1>Ciao.<br>Entra nel tuo lavoro.</h1>
    <p>Rapportino COMP.HAS · stesso account di sempre: username e ${modoPin ? "PIN" : "password"}.</p>
    <form id="form-accesso">
      <div class="campo"><label for="u">Username</label><input id="u" autocomplete="username" required value="${esc(localStorage.getItem("nuova-username") || "")}"></div>
      <div class="campo"><label for="p">${modoPin ? "PIN (6 cifre)" : "Password"}</label>
      <input id="p" type="password" ${modoPin ? 'inputmode="numeric" pattern="[0-9]*" maxlength="6"' : 'autocomplete="current-password"'} required></div>
      <div class="errore" role="alert">${esc(messaggio)}</div>
      <button class="primario" type="submit">Entra</button>
      ${modoPin ? "" : '<button class="link" type="button" id="mostra-pw">Mostra password</button>'}
      <button class="link" type="button" id="cambia-modo">${modoPin ? "Entra con la password" : "Entra con il PIN"}</button>
      <p class="sotto" style="text-transform:none;text-align:center">${modoPin ? "Il PIN si attiva dall'app attuale, in Menu, dopo il primo accesso con password." : "Password dimenticata? Chiedi all'amministratore di reimpostarla."}</p>
    </form>
  </main>`;
  document.getElementById("cambia-modo").onclick = ()=>{ localStorage.setItem("nuova-modo", modoPin ? "password" : "pin"); schermataAccesso("", !modoPin); };
  const mp = document.getElementById("mostra-pw");
  if(mp) mp.onclick = ()=>{ const i = document.getElementById("p"); i.type = i.type === "password" ? "text" : "password"; mp.textContent = i.type === "password" ? "Mostra password" : "Nascondi password"; };
  document.getElementById("form-accesso").onsubmit = async e=>{
    e.preventDefault();
    const u = document.getElementById("u").value.trim();
    const p = document.getElementById("p").value;
    const btn = e.target.querySelector(".primario"); btn.disabled = true; btn.textContent = "Entro…";
    const r = modoPin ? await accediConPin(u, p) : await accedi(u, p);
    if(!r.ok) return schermataAccesso(r.errore || "Accesso non riuscito.", modoPin);
    localStorage.setItem("nuova-username", u); localStorage.setItem("nuova-modo", modoPin ? "pin" : "password");
    profilo = r.profilo || await caricaProfilo();
    vai("oggi");
  };
}

// ---------------------------------------------------------------- struttura
const VOCI = [
  ["oggi", "Oggi", "⌂"], ["lavoro", "Lavoro", "▦"], ["crea", "Crea", "+"], ["trova", "Trova", "⌕"], ["menu", "Menu", "☰"],
];
function struttura(titolo, sotto, corpo){
  app.innerHTML = `
  <main class="pagina">
    <div class="testa"><img src="${LOGO_B64}" alt="COMP.HAS">
      <button class="avatar" id="avatar" aria-label="Menu">${esc(nome().slice(0, 1).toUpperCase())}</button></div>
    <h1 class="titolo">${esc(titolo)}</h1>
    ${sotto ? `<div class="sotto">${esc(sotto)}</div>` : ""}
    ${corpo}
  </main>
  <nav class="nav" aria-label="Navigazione">
    ${VOCI.map(([id, etichetta, icona])=>`
      <button type="button" data-vista="${id}" class="${id === "crea" ? "crea" : ""}"
        ${vista === id ? 'aria-current="page"' : ""}>
        <span class="nic" aria-hidden="true">${icona}</span>${etichetta}</button>`).join("")}
  </nav>`;
  app.querySelectorAll(".nav button").forEach(b=>b.onclick = ()=>vai(b.dataset.vista));
  document.getElementById("avatar").onclick = ()=>vai("menu");
}
async function vai(v){
  vista = v; caricamento();
  try{
    if(v === "oggi") await vistaOggi();
    else if(v === "lavoro") await vistaLavoro();
    else if(v === "crea") vistaCrea();
    else if(v === "trova") await vistaTrova();
    else vistaMenu();
  }catch(e){
    struttura("Qualcosa non va", "", bloccoErrore(e));
    app.querySelector("[data-riprova]").onclick = ()=>vai(v);
  }
}

// ---------------------------------------------------------------- dati
async function interventi(dal, al){
  const { data, error } = await client.from("interventi")
    .select("id, data, ora, cliente, indirizzo, telefono, descrizione, stato, priorita, tipologia, intervento_operai(operaio_id, rimosso_il)")
    .gte("data", dal).lte("data", al).order("data").order("ora");
  if(error) throw error;
  return data || [];
}
async function rapportini(filtro = {}){
  let q = client.from("rapportini")
    .select("id, data, cliente, indirizzo, telefono, tipologia, attivita, materiali, note, esito, stato, intervento_id, autore_id, firmatario, rapportino_operai(operaio_id, dalle, alle)")
    .order("data", { ascending: false }).limit(60);
  if(filtro.stato) q = q.eq("stato", filtro.stato);
  if(filtro.testo) q = q.or(`cliente.ilike.%${filtro.testo}%,attivita.ilike.%${filtro.testo}%`);
  const { data, error } = await q;
  if(error) throw error;
  return data || [];
}
const assegnati = i=>(i.intervento_operai || []).filter(x=>!x.rimosso_il).map(x=>x.operaio_id);
const statoInt = i=>i.stato === "completato" ? ['ok', "Completato"] : i.stato === "annullato" ? ['att', "Annullato"] :
  i.data < oggiISO() ? ['att', "Da chiudere"] : ['', "Da fare"];
function cartaIntervento(i){
  const [cls, etichetta] = statoInt(i);
  return `<button type="button" class="lavoro" data-intervento="${i.id}">
    <span class="riga"><span class="ora">${esc((i.ora || "").slice(0, 5) || "—")}</span>
    <span><b>${esc(i.cliente || "Senza cliente")}</b>
    <span class="desc">${esc(i.descrizione || i.indirizzo || "")}</span><br>
    <span class="stato ${cls}">${etichetta}</span>${assegnati(i).length ? ` <span class="stato">${esc(assegnati(i).map(nomeOperaio).join(", "))}</span>` : ' <span class="stato att">Non assegnato</span>'}</span></span></button>`;
}
function collegaInterventi(elenco){
  app.querySelectorAll("[data-intervento]").forEach(b=>b.onclick = ()=>{
    const i = elenco.find(x=>x.id === b.dataset.intervento);
    if(i) dettaglioIntervento(i);
  });
}

// ---------------------------------------------------------------- Oggi
async function vistaOggi(){
  operaiCache = await operaiAttivi().catch(()=>[]);
  const [ints, bozze, assenze] = await Promise.all([interventi(oggiISO(), oggiISO()), rapportini({ stato: "bozza" }),
    elencoAssenze({ dal: oggiISO(), al: oggiISO() }).catch(()=>[]), aggiornaOrari().catch(()=>{})]);
  const senzaRapportino = ints.filter(i=>i.stato !== "completato" && i.stato !== "annullato");
  const orario = orarioDelGiorno(oggiISO());
  const controlli = [
    [senzaRapportino.length === 0, senzaRapportino.length ? `${senzaRapportino.length} interventi di oggi senza rapportino completato` : "Interventi di oggi a posto"],
    [bozze.length === 0, bozze.length ? `${bozze.length} bozze da finire` : "Nessuna bozza aperta"],
    [!!(orario && orario.dalle && orario.alle), orario && orario.dalle ? `Orario giornata ${orario.dalle}–${orario.alle}` : "Orario giornata da indicare"],
    [true, assenze.length ? `${assenze.length} assenze registrate oggi` : "Nessuna assenza oggi"],
  ];
  const giornataOk = controlli.slice(0, 3).every(c=>c[0]);
  const completati = ints.filter(i=>i.stato === "completato").length;
  struttura(`${saluto()}, ${nome()}`, dataLunga(oggiISO()), `
    <button type="button" class="azione" id="azione-rapportino">
      <span class="ic">✎</span><span><b>Compila rapportino</b><small>Registra il lavoro fatto, in pochi tocchi</small></span>
    </button>
    <div class="numeri">
      <div><b>${ints.length}</b><span>interventi oggi</span></div>
      <div><b>${completati}</b><span>completati</span></div>
      <div><b>${bozze.length}</b><span>bozze da finire</span></div>
    </div>
    <div class="sezione">Chiudi giornata</div>
    <div class="lavoro" style="cursor:default">
      ${controlli.map(([ok, testo])=>`<p style="margin:7px 0"><span class="stato ${ok ? "ok" : "att"}">${ok ? "✓" : "!"}</span> ${esc(testo)}</p>`).join("")}
      <div style="height:12px"></div>
      ${giornataOk ? '<p><b>Giornata a posto.</b> Puoi chiudere tranquillo.</p>' :
        '<button type="button" class="secondario" id="chiudi-giornata">Completa ciò che manca</button>'}
      ${profilo && (profilo.ruolo === "admin" || profilo.ruolo === "company") ?
        '<button type="button" class="link" id="orario-giornata">Modifica orario giornata</button>' : ""}
    </div>
    ${bozze.length ? `<div class="sezione">Da finire</div>` + bozze.slice(0, 5).map(r=>`
      <button type="button" class="lavoro" data-bozza="${r.id}"><span class="riga">
      <span class="ora">${esc(r.data.slice(8, 10) + "/" + r.data.slice(5, 7))}</span>
      <span><b>${esc(r.cliente || "Senza cliente")}</b><span class="desc">${esc(r.attivita || "Bozza da completare")}</span><br>
      <span class="stato att">Bozza</span></span></span></button>`).join("") : ""}
    <div class="sezione">Il lavoro di oggi</div>
    ${ints.length ? ints.map(cartaIntervento).join("") :
      `<div class="vuoto">Nessun intervento programmato per oggi.<br><br>
       <button class="secondario" id="vuoto-programma">Programma un intervento</button></div>`}
  `);
  document.getElementById("azione-rapportino").onclick = ()=>formRapportino();
  const vp = document.getElementById("vuoto-programma");
  if(vp) vp.onclick = ()=>formIntervento();
  collegaInterventi(ints);
  app.querySelectorAll("[data-bozza]").forEach(b=>b.onclick = ()=>{
    const r = bozze.find(x=>x.id === b.dataset.bozza); if(r) dettaglioRapportino(r);
  });
  const cg = document.getElementById("chiudi-giornata");
  if(cg) cg.onclick = ()=>{ if(bozze.length) dettaglioRapportino(bozze[0]); else if(senzaRapportino.length) dettaglioIntervento(senzaRapportino[0]); };
  const og = document.getElementById("orario-giornata");
  if(og) og.onclick = ()=>formOrarioGiornata(orario);
}

// ---------------------------------------------------------------- Lavoro
async function vistaLavoro(){
  operaiCache = await operaiAttivi().catch(()=>[]);
  const tutti = await interventi(oggiISO(), piuGiorni(14));
  const ints = filtroLavoro === "miei" ? tutti.filter(i=>assegnati(i).includes(profilo.id))
    : filtroLavoro === "liberi" ? tutti.filter(i=>!assegnati(i).length) : tutti;
  const perGiorno = new Map();
  ints.forEach(i=>{ if(!perGiorno.has(i.data)) perGiorno.set(i.data, []); perGiorno.get(i.data).push(i); });
  struttura("Lavoro", "Interventi dei prossimi 14 giorni" + (filtroLavoro === "miei" ? ", assegnati a te" : filtroLavoro === "liberi" ? ", non assegnati" : ", tutti quelli visibili a te"), `
    <div class="linguette" role="group" aria-label="Filtro interventi">
      ${[["tutti", "Tutti"], ["miei", "Assegnati a me"], ["liberi", "Non assegnati"]].map(([id, e])=>`
        <button type="button" data-filtro="${id}" aria-pressed="${filtroLavoro === id}">${e}</button>`).join("")}
    </div>
    <button type="button" class="azione" id="programma">
      <span class="ic">+</span><span><b>Programma intervento</b><small>Cliente, giorno, ora e cosa fare</small></span>
    </button>
    ${ints.length ? [...perGiorno.entries()].map(([giorno, elenco])=>`
      <div class="sezione">${esc(giorno === oggiISO() ? "Oggi" : dataLunga(giorno))}</div>
      ${elenco.map(cartaIntervento).join("")}`).join("") :
      `<div class="vuoto">Niente in programma nei prossimi 14 giorni.</div>`}
  `);
  document.getElementById("programma").onclick = ()=>formIntervento();
  app.querySelectorAll("[data-filtro]").forEach(b=>b.onclick = ()=>{ filtroLavoro = b.dataset.filtro; vistaLavoro(); });
  collegaInterventi(ints);
}

// ---------------------------------------------------------------- Crea
function vistaCrea(){
  struttura("Crea", "Cosa vuoi registrare?", `
    <button type="button" class="scelta" id="c-rapportino"><span class="ic">✎</span>
      <span><b>Rapportino</b><small>Un lavoro fatto: cliente, attività, esito</small></span></button>
    <button type="button" class="scelta" id="c-intervento"><span class="ic">▦</span>
      <span><b>Intervento</b><small>Un lavoro da fare: cliente, giorno e ora</small></span></button>
    <button type="button" class="scelta" id="c-cliente"><span class="ic">◎</span>
      <span><b>Cliente</b><small>Una nuova scheda in anagrafica</small></span></button>
  `);
  document.getElementById("c-rapportino").onclick = ()=>formRapportino();
  document.getElementById("c-intervento").onclick = ()=>formIntervento();
  document.getElementById("c-cliente").onclick = ()=>formCliente();
}

// ---------------------------------------------------------------- Trova
async function vistaTrova(){
  struttura("Trova", "Un solo posto per cercare: rapportini, clienti e interventi", `
    <div class="ricerca"><span aria-hidden="true">⌕</span>
      <input id="q" type="search" placeholder="Nome, cliente, lavoro…" value="${esc(testoTrova)}" autocomplete="off"></div>
    <div class="linguette" role="group" aria-label="Cosa cercare">
      ${[["rapportini", "Rapportini"], ["clienti", "Clienti"], ["interventi", "Interventi"]].map(([id, e])=>`
        <button type="button" data-scheda="${id}" aria-pressed="${schedaTrova === id}">${e}</button>`).join("")}
    </div>
    <div id="ambito" class="sotto" style="text-transform:none;margin-bottom:12px"></div>
    <div id="risultati"><div class="caricamento">Cerco…</div></div>
  `);
  const q = document.getElementById("q");
  let timer;
  q.oninput = ()=>{ testoTrova = q.value.trim(); clearTimeout(timer); timer = setTimeout(cerca, 350); };
  app.querySelectorAll("[data-scheda]").forEach(b=>b.onclick = ()=>{ schedaTrova = b.dataset.scheda; vistaTrova(); });
  await cerca();
  async function cerca(){
    const box = document.getElementById("risultati");
    const ambito = document.getElementById("ambito");
    if(!box) return;
    if(ambito) ambito.innerHTML = (testoTrova
      ? `Cerco “${esc(testoTrova)}” in ${schedaTrova}. <button type="button" class="link" id="azzera" style="width:auto;padding:4px">Azzera ricerca</button>`
      : `Mostro gli ultimi ${schedaTrova} visibili a te.`);
    const az = document.getElementById("azzera");
    if(az) az.onclick = ()=>{ testoTrova = ""; vistaTrova(); };
    try{
      if(schedaTrova === "rapportini"){
        const elenco = await rapportini({ testo: testoTrova || undefined });
        box.innerHTML = elenco.length ? elenco.map(r=>`
          <button type="button" class="lavoro" data-rapportino="${r.id}"><span class="riga"><span class="ora">${esc(r.data.slice(8, 10) + "/" + r.data.slice(5, 7))}</span>
          <span><b>${esc(r.cliente || "Senza cliente")}</b><span class="desc">${esc(r.attivita || "")}</span><br>
          <span class="stato ${r.stato === "completato" ? "ok" : "att"}">${r.stato === "completato" ? "Completato" : "Bozza"}</span></span></span></button>`).join("")
          : `<div class="vuoto">Nessun rapportino trovato.</div>`;
        box.querySelectorAll("[data-rapportino]").forEach(b=>b.onclick = ()=>{
          const r = elenco.find(x=>x.id === b.dataset.rapportino); if(r) dettaglioRapportino(r);
        });
      } else if(schedaTrova === "clienti"){
        let query = client.from("clienti").select("id, nome, indirizzo, telefono").order("nome").limit(60);
        if(testoTrova) query = query.ilike("nome", `%${testoTrova}%`);
        const { data, error } = await query;
        if(error) throw error;
        box.innerHTML = data.length ? data.map(c=>`
          <button type="button" class="lavoro" data-cliente="${c.id}"><b>${esc(c.nome)}</b><br><span class="desc">${esc([c.indirizzo, c.telefono].filter(Boolean).join(" · "))}</span></button>`).join("")
          : `<div class="vuoto">Nessun cliente trovato.</div>`;
        box.querySelectorAll("[data-cliente]").forEach(b=>b.onclick = ()=>{
          const c = data.find(x=>x.id === b.dataset.cliente); if(c) dettaglioCliente(c);
        });
      } else {
        const elenco = await interventi(piuGiorni(-60), piuGiorni(60));
        const filtrati = testoTrova ? elenco.filter(i=>(i.cliente + " " + (i.descrizione || "")).toLowerCase().includes(testoTrova.toLowerCase())) : elenco;
        box.innerHTML = filtrati.length ? filtrati.slice(0, 60).map(cartaIntervento).join("") : `<div class="vuoto">Nessun intervento trovato.</div>`;
        collegaInterventi(filtrati);
      }
    }catch(e){ box.innerHTML = bloccoErrore(e);
      box.querySelector("[data-riprova]").onclick = cerca; }
  }
}

// ---------------------------------------------------------------- Menu
function vistaMenuVecchia(){
  struttura("Menu", `${nome()} · ${profilo ? profilo.ruolo : ""}`, `
    <div class="sezione">Documenti e azienda</div>
    <button type="button" class="voce" data-vai="index.html#altro"><span><b>Stampe, report e strumenti</b>
      <small>PDF, report ore, AI, utenti, notifiche</small></span><span class="freccia">›</span></button>
    <button type="button" class="voce" data-vai="index.html"><span><b>App attuale</b>
      <small>La versione completa di sempre, con tutte le funzioni</small></span><span class="freccia">›</span></button>
    <div class="sezione">Account</div>
    <button type="button" class="voce" id="esci"><span><b>Esci</b><small>Chiudi la sessione su questo telefono</small></span><span class="freccia">›</span></button>
    <p class="sotto" style="margin-top:26px">Nuova app · prova del 21/12/2026<br>Stessi dati e stesso account dell'app attuale.</p>
  `);
  app.querySelectorAll("[data-vai]").forEach(b=>b.onclick = ()=>{ location.href = b.dataset.vai; });
  document.getElementById("esci").onclick = async ()=>{ await esci(); profilo = null; schermataAccesso(); };
}

// ---------------------------------------------------------------- fogli e form
function foglio(titolo, sotto, corpo){
  chiudiFoglio();
  const velo = document.createElement("div");
  velo.className = "velo"; velo.id = "velo";
  velo.innerHTML = `<div class="foglio" role="dialog" aria-modal="true" aria-label="${esc(titolo)}">
    <h2>${esc(titolo)}</h2>${sotto ? `<div class="sotto">${esc(sotto)}</div>` : ""}${corpo}</div>`;
  velo.onclick = e=>{ if(e.target === velo) chiudiFoglio(); };
  document.body.appendChild(velo);
  return velo;
}
function chiudiFoglio(){ document.getElementById("velo")?.remove(); }
document.addEventListener("keydown", e=>{ if(e.key === "Escape") chiudiFoglio(); });

function dettaglioIntervento(i){
  const [cls, etichetta] = statoInt(i);
  const velo = foglio(i.cliente || "Intervento", `${dataLunga(i.data)}${i.ora ? " · " + i.ora.slice(0, 5) : ""}`, `
    ${i.descrizione ? `<p style="margin-bottom:12px">${esc(i.descrizione)}</p>` : ""}
    ${i.indirizzo ? `<p class="sotto" style="margin-bottom:8px">📍 ${esc(i.indirizzo)}</p>` : ""}
    ${i.telefono ? `<p class="sotto" style="margin-bottom:8px">☎ ${esc(i.telefono)}</p>` : ""}
    <span class="stato ${cls}">${etichetta}</span>
    ${assegnati(i).length ? `<p class="sotto" style="margin-top:12px;text-transform:none">Operai: ${esc(assegnati(i).map(nomeOperaio).join(", "))}</p>` : '<p class="sotto" style="margin-top:12px;text-transform:none">Nessun operaio assegnato.</p>'}
    <div style="height:22px"></div>
    <button type="button" class="primario" id="d-rapportino">Compila rapportino per questo lavoro</button>
    <button type="button" class="link" id="d-chiudi">Chiudi</button>`);
  velo.querySelector("#d-chiudi").onclick = chiudiFoglio;
  velo.querySelector("#d-rapportino").onclick = ()=>formRapportino(i);
}

function rigaDettaglio(etichetta, valore){
  return valore ? `<p style="margin:8px 0"><span class="desc">${esc(etichetta)}</span><br><b>${esc(valore)}</b></p>` : "";
}
async function dettaglioRapportino(r0){
  const velo = foglio(r0.cliente || "Rapportino", dataLunga(r0.data), '<div class="caricamento">Carico il dettaglio…</div>');
  let r = r0;
  try{ r = await leggiRapportino(r0.id) || r0; }catch(e){ /* dettaglio parziale */ }
  operaiCache = await operaiAttivi().catch(()=>operaiCache);
  const ore = (r.rapportino_operai || []).map(o=>`${nomeOperaio(o.operaio_id)} ${String(o.dalle || "").slice(0,5)}–${String(o.alle || "").slice(0,5)}`).join(", ");
  velo.querySelector(".foglio").innerHTML = `
    <h2>${esc(r.cliente || "Rapportino")}</h2><div class="sotto">${esc(dataLunga(r.data))}</div>
    <span class="stato ${r.stato === "completato" ? "ok" : "att"}">${r.stato === "completato" ? "Completato" : "Bozza"}</span>
    ${rigaDettaglio("Cosa è stato fatto", r.attivita)}
    ${rigaDettaglio("Luogo", r.indirizzo)}
    ${rigaDettaglio("Ore", ore)}
    ${rigaDettaglio("Materiali", r.materiali)}
    ${rigaDettaglio("Note", r.note)}
    ${rigaDettaglio("Esito", r.esito)}
    ${rigaDettaglio("Firmato da", r.firmatario)}
    <div style="height:18px"></div>
    ${r.stato !== "completato" ? '<button type="button" class="primario" id="dr-modifica">Completa rapportino</button><div style="height:10px"></div>' : ""}
    <button type="button" class="secondario" id="dr-pdf">Scarica PDF</button>
    ${r.stato === "completato" && profilo && (profilo.ruolo === "admin" || profilo.ruolo === "company") ?
      '<button type="button" class="link" id="dr-riapri">Riapri rapportino</button>' : ""}
    <button type="button" class="link" id="dr-chiudi">Chiudi</button>`;
  velo.querySelector("#dr-chiudi").onclick = chiudiFoglio;
  const mod = velo.querySelector("#dr-modifica");
  if(mod) mod.onclick = ()=>formRapportino(null, r);
  velo.querySelector("#dr-pdf").onclick = ()=>pdfRapportino(r);
  const ria = velo.querySelector("#dr-riapri");
  if(ria) ria.onclick = async ()=>{
    ria.disabled = true;
    try{ await riapriRapportino(r.id); chiudiFoglio(); toast("Rapportino riaperto come bozza."); vai(vista); }
    catch(e){ ria.disabled = false; toast("Non riaperto: " + (e.message || e)); }
  };
}
async function pdfRapportino(r){
  try{
    await assicuraJsPDF();
    const doc = new window.jspdf.jsPDF();
    doc.setFontSize(18); doc.text("Rapportino COMP.HAS", 15, 20);
    doc.setFontSize(12);
    const righe = [
      "Cliente: " + (r.cliente || ""), "Data: " + r.data, "Luogo: " + (r.indirizzo || ""),
      "", "Lavoro svolto:", ...(doc.splitTextToSize(r.attivita || "", 180)),
      "", "Materiali: " + (r.materiali || ""), "Note: " + (r.note || ""),
      "Esito: " + (r.esito || ""), "Firmato da: " + (r.firmatario || ""),
    ];
    doc.text(righe, 15, 35);
    if(r.firma && String(r.firma).startsWith("data:image")) doc.addImage(r.firma, "PNG", 15, 230, 70, 28);
    doc.save("rapportino-" + r.data + ".pdf");
    toast("PDF scaricato.");
  }catch(e){ toast("PDF non riuscito: " + (e.message || e)); }
}
function dettaglioCliente(c){
  const velo = foglio(c.nome, "Scheda cliente", `
    ${rigaDettaglio("Indirizzo", c.indirizzo)}
    ${rigaDettaglio("Telefono", c.telefono)}
    <div style="height:18px"></div>
    ${c.telefono ? `<a class="secondario" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="tel:${esc(c.telefono)}">Chiama cliente</a><div style="height:10px"></div>` : ""}
    <button type="button" class="primario" id="dc-intervento">Programma intervento</button>
    <button type="button" class="link" id="dc-chiudi">Chiudi</button>`);
  velo.querySelector("#dc-chiudi").onclick = chiudiFoglio;
  velo.querySelector("#dc-intervento").onclick = ()=>formIntervento(c);
}
function formOrarioGiornata(orario){
  const velo = foglio("Orario giornata", "Vale per tutti gli operai, oggi", `
    <form id="f-orario"><div class="due">
      <div class="campo"><label for="o-dalle">Inizio</label><input id="o-dalle" type="time" value="${esc(orario?.dalle || "08:00")}" required></div>
      <div class="campo"><label for="o-alle">Fine</label><input id="o-alle" type="time" value="${esc(orario?.alle || "17:00")}" required></div>
    </div><div class="errore" role="alert"></div>
    <button class="primario" type="submit">Salva orario</button>
    <button class="link" type="button" id="o-annulla">Annulla</button></form>`);
  velo.querySelector("#o-annulla").onclick = chiudiFoglio;
  velo.querySelector("#f-orario").onsubmit = async e=>{
    e.preventDefault();
    try{
      await salvaOrarioGiorno(oggiISO(), { dalle: velo.querySelector("#o-dalle").value, alle: velo.querySelector("#o-alle").value, escludi: false });
      chiudiFoglio(); toast("Orario giornata salvato."); vai("oggi");
    }catch(err){ velo.querySelector(".errore").textContent = err.message || err; }
  };
}

function formRapportinoSemplice(intervento){
  const velo = foglio("Rapportino", intervento ? `Per ${intervento.cliente}` : "Un lavoro fatto, in pochi tocchi", `
    <form id="f-rapportino">
      <div class="campo"><label for="r-cliente">Cliente</label>
        <input id="r-cliente" required value="${esc(intervento?.cliente || "")}" placeholder="Nome del cliente"></div>
      <div class="campo"><label for="r-attivita">Cosa hai fatto</label>
        <textarea id="r-attivita" required placeholder="Es. sostituita valvola, provato impianto…">${esc(intervento?.descrizione || "")}</textarea></div>
      <div class="due">
        <div class="campo"><label for="r-data">Giorno</label><input id="r-data" type="date" value="${oggiISO()}" required></div>
        <div class="campo"><label for="r-esito">Esito</label>
          <select id="r-esito"><option>Completato</option><option>Da completare</option><option>Da riprogrammare</option></select></div>
      </div>
      <div class="errore" role="alert"></div>
      <button class="primario" type="submit">Salva rapportino</button>
      <button class="link" type="button" id="r-annulla">Annulla</button>
    </form>`);
  velo.querySelector("#r-annulla").onclick = chiudiFoglio;
  velo.querySelector("#f-rapportino").onsubmit = async e=>{
    e.preventDefault();
    const btn = e.target.querySelector(".primario"); btn.disabled = true; btn.textContent = "Salvo…";
    const { error } = await client.from("rapportini").insert({
      autore_id: profilo.id,
      intervento_id: intervento?.id || null,
      data: velo.querySelector("#r-data").value,
      cliente: velo.querySelector("#r-cliente").value.trim(),
      attivita: velo.querySelector("#r-attivita").value.trim(),
      esito: velo.querySelector("#r-esito").value,
      stato: "bozza",
    });
    if(error){ btn.disabled = false; btn.textContent = "Salva rapportino";
      velo.querySelector(".errore").textContent = "Non salvato: " + error.message; return; }
    chiudiFoglio(); toast("Rapportino salvato come bozza: completalo con ore e firma dall'app attuale.");
    vai("oggi");
  };
}

function formInterventoSemplice(){
  const velo = foglio("Intervento", "Un lavoro da programmare", `
    <form id="f-intervento">
      <div class="campo"><label for="i-cliente">Cliente</label><input id="i-cliente" required placeholder="Nome del cliente"></div>
      <div class="campo"><label for="i-desc">Cosa fare</label><textarea id="i-desc" placeholder="Descrizione del lavoro"></textarea></div>
      <div class="due">
        <div class="campo"><label for="i-data">Giorno</label><input id="i-data" type="date" value="${oggiISO()}" required></div>
        <div class="campo"><label for="i-ora">Ora</label><input id="i-ora" type="time"></div>
      </div>
      <div class="campo"><label for="i-indirizzo">Indirizzo</label><input id="i-indirizzo" placeholder="Via, città"></div>
      <div class="errore" role="alert"></div>
      <button class="primario" type="submit">Programma</button>
      <button class="link" type="button" id="i-annulla">Annulla</button>
    </form>`);
  velo.querySelector("#i-annulla").onclick = chiudiFoglio;
  velo.querySelector("#f-intervento").onsubmit = async e=>{
    e.preventDefault();
    const btn = e.target.querySelector(".primario"); btn.disabled = true; btn.textContent = "Salvo…";
    const { error } = await client.from("interventi").insert({
      data: velo.querySelector("#i-data").value,
      ora: velo.querySelector("#i-ora").value || null,
      cliente: velo.querySelector("#i-cliente").value.trim(),
      descrizione: velo.querySelector("#i-desc").value.trim(),
      indirizzo: velo.querySelector("#i-indirizzo").value.trim(),
      stato: "pianificato",
    });
    if(error){ btn.disabled = false; btn.textContent = "Programma";
      velo.querySelector(".errore").textContent = "Non salvato: " + error.message; return; }
    chiudiFoglio(); toast("Intervento programmato."); vai("lavoro");
  };
}

function formCliente(){
  const velo = foglio("Cliente", "Una nuova scheda in anagrafica", `
    <form id="f-cliente">
      <div class="campo"><label for="c-nome">Nome</label><input id="c-nome" required placeholder="Nome o ragione sociale"></div>
      <div class="campo"><label for="c-indirizzo">Indirizzo</label><input id="c-indirizzo" placeholder="Via, città"></div>
      <div class="campo"><label for="c-telefono">Telefono</label><input id="c-telefono" type="tel" inputmode="tel"></div>
      <div class="errore" role="alert"></div>
      <button class="primario" type="submit">Salva cliente</button>
      <button class="link" type="button" id="c-annulla">Annulla</button>
    </form>`);
  velo.querySelector("#c-annulla").onclick = chiudiFoglio;
  velo.querySelector("#f-cliente").onsubmit = async e=>{
    e.preventDefault();
    const btn = e.target.querySelector(".primario"); btn.disabled = true; btn.textContent = "Salvo…";
    const { error } = await client.from("clienti").insert({
      nome: velo.querySelector("#c-nome").value.trim(),
      indirizzo: velo.querySelector("#c-indirizzo").value.trim(),
      telefono: velo.querySelector("#c-telefono").value.trim(),
    });
    if(error){ btn.disabled = false; btn.textContent = "Salva cliente";
      velo.querySelector(".errore").textContent = "Non salvato: " + error.message; return; }
    chiudiFoglio(); toast("Cliente salvato."); schedaTrova = "clienti"; vai("trova");
  };
}

// P0 override sotto
// ---------------------------------------------------------------- avvio
(async ()=>{
  caricamento();
  try{ profilo = await caricaProfilo(); }catch(e){ profilo = null; }
  if(profilo) vai("oggi"); else schermataAccesso();
})();

// ---------------------------------------------------------------- P0: form completi
// (dichiarazioni finali: sostituiscono i form semplici qui sopra)
function formRapportino(intervento, esistente){
  const r = esistente || {};
  const oreMie = (r.rapportino_operai || []).find(o=>o.operaio_id === profilo.id) || {};
  const velo = foglio(esistente ? "Completa rapportino" : "Rapportino",
    intervento ? "Per " + intervento.cliente : "Un lavoro fatto, in pochi tocchi", `
    <form id="f-rapportino">
      <div class="campo"><label for="r-cliente">Cliente *</label>
        <input id="r-cliente" required value="${esc(r.cliente || intervento?.cliente || "")}" placeholder="Nome del cliente"></div>
      <div class="campo"><label for="r-luogo">Luogo</label>
        <input id="r-luogo" value="${esc(r.indirizzo || intervento?.indirizzo || "")}" placeholder="Indirizzo del lavoro"></div>
      <div class="campo"><label for="r-attivita">Cosa hai fatto *</label>
        <textarea id="r-attivita" required placeholder="Es. sostituita valvola, provato impianto…">${esc(r.attivita || intervento?.descrizione || "")}</textarea></div>
      <div class="due">
        <div class="campo"><label for="r-data">Giorno *</label><input id="r-data" type="date" value="${esc(r.data || oggiISO())}" required></div>
        <div class="campo"><label for="r-esito">Esito</label>
          <select id="r-esito" required><option value="" ${r.esito ? "" : "selected"} disabled>Scegli l'esito</option>${["Completato", "Da completare", "Da riprogrammare"].map(x=>`<option ${r.esito === x ? "selected" : ""}>${x}</option>`).join("")}</select></div>
      </div>
      <div class="due">
        <div class="campo"><label for="r-dalle">Dalle</label><input id="r-dalle" type="time" value="${esc(String(oreMie.dalle || "08:00").slice(0,5))}"></div>
        <div class="campo"><label for="r-alle">Alle</label><input id="r-alle" type="time" value="${esc(String(oreMie.alle || "17:00").slice(0,5))}"></div>
      </div>
      <details>
        <summary style="font-weight:900;padding:14px 0">Completo: materiali, note, foto, firma</summary>
        <div class="campo"><label for="r-materiali">Materiali usati</label>
          <textarea id="r-materiali" placeholder="Es. 2 valvole, 3 m tubo…">${esc(r.materiali || "")}</textarea></div>
        <div class="campo"><label for="r-note">Note / lavoro da fare</label>
          <textarea id="r-note" placeholder="Note interne o lavoro rimasto da fare">${esc(r.note || "")}</textarea></div>
        <div class="campo"><label for="r-foto">Foto del lavoro</label>
          <input id="r-foto" type="file" accept="image/*" multiple></div>
        <div class="campo"><label for="r-firmatario">Nome di chi firma</label>
          <input id="r-firmatario" value="${esc(r.firmatario || "")}" placeholder="Nome del cliente"></div>
        <div class="campo"><label>Firma del cliente</label>
          <canvas id="r-firma" width="640" height="220" style="width:100%;height:150px;background:#fff;border:1px solid var(--bordo);border-radius:18px;touch-action:none"></canvas>
          <button class="link" type="button" id="r-firma-pulisci">Cancella firma</button></div>
      </details>
      <p class="sotto" style="text-transform:none;margin:10px 0">Stato: <b>non salvato</b> finché non tocchi Completa o Salva bozza.</p>
      <div class="errore" role="alert"></div>
      <button class="primario" type="submit" data-completa="1">Completa rapportino</button>
      <button class="secondario" type="submit" data-completa="0" style="margin-top:10px">Salva bozza</button>
      <button class="link" type="button" id="r-annulla">Annulla</button>
    </form>`);
  velo.querySelector("#r-annulla").onclick = chiudiFoglio;
  const canvas = velo.querySelector("#r-firma");
  const ctx = canvas.getContext("2d"); ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.strokeStyle = "#1C2534";
  let disegna = false, firmato = !!r.firma;
  if(r.firma){ const img = new Image(); img.onload = ()=>ctx.drawImage(img, 0, 0, canvas.width, canvas.height); img.src = r.firma; }
  const pos = e=>{ const b = canvas.getBoundingClientRect();
    return [(e.clientX - b.left) * canvas.width / b.width, (e.clientY - b.top) * canvas.height / b.height]; };
  canvas.addEventListener("pointerdown", e=>{ disegna = true; firmato = true; const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); });
  canvas.addEventListener("pointermove", e=>{ if(!disegna) return; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); });
  ["pointerup", "pointercancel", "pointerleave"].forEach(ev=>canvas.addEventListener(ev, ()=>disegna = false));
  velo.querySelector("#r-firma-pulisci").onclick = ()=>{ ctx.clearRect(0, 0, canvas.width, canvas.height); firmato = false; };
  velo.querySelector("#f-rapportino").onsubmit = async e=>{
    e.preventDefault();
    const completa = e.submitter?.dataset.completa === "1";
    const btn = e.submitter; btn.disabled = true; const testoBtn = btn.textContent; btn.textContent = "Salvo…";
    const id = r.id || crypto.randomUUID();
    const payload = {
      id, intervento_id: r.intervento_id || intervento?.id || null, versione: r.versione ?? null,
      data: velo.querySelector("#r-data").value,
      cliente: velo.querySelector("#r-cliente").value.trim(),
      indirizzo: velo.querySelector("#r-luogo").value.trim(),
      telefono: r.telefono || intervento?.telefono || "",
      tipologia: r.tipologia || "", attivita: velo.querySelector("#r-attivita").value.trim(),
      materiali: velo.querySelector("#r-materiali").value.trim(),
      note: velo.querySelector("#r-note").value.trim(),
      esito: velo.querySelector("#r-esito").value,
      firma: firmato ? canvas.toDataURL("image/png") : (r.firma || null),
      firmatario: velo.querySelector("#r-firmatario").value.trim(),
    };
    const dalle = velo.querySelector("#r-dalle").value, alle = velo.querySelector("#r-alle").value;
    const ore = (r.rapportino_operai || []).filter(o=>o.operaio_id !== profilo.id)
      .map(o=>({ operaio_id: o.operaio_id, dalle: String(o.dalle || "").slice(0,5), alle: String(o.alle || "").slice(0,5) }));
    if(dalle && alle) ore.push({ operaio_id: profilo.id, dalle, alle });
    try{
      const esito = await salvaRapportino(payload, ore, completa);
      if(esito && esito.esito === "conflitto") throw new Error("Sul server c'è una versione più recente: riapri il rapportino.");
      for(const f of velo.querySelector("#r-foto").files){
        const prep = await preparaFoto(f);
        const fotoId = crypto.randomUUID();
        const percorso = id + "/" + fotoId + ".jpg";
        await caricaFotoStorage(percorso, prep.blob, prep.mime);
        await registraAllegato({ id: fotoId, rapportino_id: id, percorso,
          nome: f.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120), mime: prep.mime,
          dimensione: prep.blob.size, larghezza: prep.w, altezza: prep.h, impronta: await improntaFile(f) });
      }
      chiudiFoglio();
      toast(completa ? "Rapportino completato." : "Bozza salvata: la ritrovi in Oggi, Da finire.");
      vai("oggi");
    }catch(err){
      btn.disabled = false; btn.textContent = testoBtn;
      velo.querySelector(".errore").textContent = "Non salvato. " + erroreSemplice(err);
    }
  };
}
async function formIntervento(cliente){
  operaiCache = await operaiAttivi().catch(()=>operaiCache);
  const velo = foglio("Intervento", "Un lavoro da programmare", `
    <form id="f-intervento">
      <div class="campo"><label for="i-cliente">Cliente *</label>
        <input id="i-cliente" required value="${esc(cliente?.nome || "")}" placeholder="Nome del cliente"></div>
      <div class="campo"><label for="i-desc">Cosa fare</label><textarea id="i-desc" placeholder="Descrizione del lavoro"></textarea></div>
      <div class="due">
        <div class="campo"><label for="i-data">Giorno *</label><input id="i-data" type="date" value="${oggiISO()}" required></div>
        <div class="campo"><label for="i-ora">Ora</label><input id="i-ora" type="time"></div>
      </div>
      <div class="campo"><label for="i-indirizzo">Indirizzo</label>
        <input id="i-indirizzo" value="${esc(cliente?.indirizzo || "")}" placeholder="Via, città"></div>
      <div class="campo"><label>Operai assegnati</label>
        ${operaiCache.length ? operaiCache.map(o=>`
          <label style="display:flex;gap:12px;align-items:center;text-transform:none;letter-spacing:0;font-size:16px;color:var(--testo);padding:10px 0">
            <input type="checkbox" data-operaio="${o.id}" style="width:24px;height:24px" ${o.id === profilo.id ? "checked" : ""}>
            ${esc(o.nome || o.username)}</label>`).join("") : '<p class="sotto" style="text-transform:none">Nessun operaio attivo trovato.</p>'}
      </div>
      <details>
        <summary style="font-weight:900;padding:14px 0">Dettagli avanzati</summary>
        <div class="campo"><label for="i-priorita">Urgenza</label>
          <select id="i-priorita"><option value="normale">Normale</option><option value="alta">Alta</option><option value="bassa">Bassa</option></select></div>
        <div class="campo"><label for="i-tipologia">Tipologia</label><input id="i-tipologia" placeholder="Es. manutenzione, installazione…"></div>
      </details>
      <div class="errore" role="alert"></div>
      <button class="primario" type="submit">Programma</button>
      <button class="link" type="button" id="i-annulla">Annulla</button>
    </form>`);
  velo.querySelector("#i-annulla").onclick = chiudiFoglio;
  velo.querySelector("#f-intervento").onsubmit = async e=>{
    e.preventDefault();
    const btn = e.target.querySelector(".primario"); btn.disabled = true; btn.textContent = "Salvo…";
    const operai = [...velo.querySelectorAll("[data-operaio]:checked")].map(x=>x.dataset.operaio);
    try{
      await salvaIntervento({
        data: velo.querySelector("#i-data").value,
        ora: velo.querySelector("#i-ora").value || null,
        cliente: velo.querySelector("#i-cliente").value.trim(),
        descrizione: velo.querySelector("#i-desc").value.trim(),
        indirizzo: velo.querySelector("#i-indirizzo").value.trim(),
        telefono: cliente?.telefono || "", cliente_id: cliente?.id || null,
        priorita: velo.querySelector("#i-priorita").value,
        tipologia: velo.querySelector("#i-tipologia").value.trim(),
      }, operai);
      chiudiFoglio(); toast("Intervento programmato" + (operai.length ? " e assegnato." : " (nessun operaio assegnato).")); vai("lavoro");
    }catch(err){
      btn.disabled = false; btn.textContent = "Programma";
      velo.querySelector(".errore").textContent = "Non salvato. " + erroreSemplice(err);
    }
  };
}

// ---------------------------------------------------------------- P1: menu per intenzione
function vistaMenu(){
  const admin = profilo && (profilo.ruolo === "admin" || profilo.ruolo === "company");
  struttura("Menu", nome() + " · " + (profilo ? profilo.ruolo : ""), `
    <div class="sezione">Il mio lavoro</div>
    <button type="button" class="voce" data-nuova="trova"><span><b>Trova rapportini, clienti, interventi</b>
      <small>La ricerca unica, senza duplicati</small></span><span class="freccia">›</span></button>
    <button type="button" class="voce" data-nuova="oggi"><span><b>Chiudi giornata</b>
      <small>Controlli di fine giornata in Oggi</small></span><span class="freccia">›</span></button>
    ${admin ? `<div class="sezione">Amministrazione</div>
    <button type="button" class="voce" data-vai="index.html#altro"><span><b>Stampe, report e strumenti</b>
      <small>PDF, report ore, AI, utenti, notifiche (app attuale)</small></span><span class="freccia">›</span></button>` : ""}
    <div class="sezione">Strumenti</div>
    <button type="button" class="voce" data-vai="index.html"><span><b>App attuale</b>
      <small>La versione completa di sempre</small></span><span class="freccia">›</span></button>
    <div class="sezione">Il mio account</div>
    <button type="button" class="voce" id="esci"><span><b>Esci</b><small>Chiudi la sessione su questo telefono</small></span><span class="freccia">›</span></button>
    <p class="sotto" style="margin-top:26px;text-transform:none">Nuova app · P1 del 21/12/2026<br>Stessi dati e stesso account dell'app attuale.</p>
  `);
  app.querySelectorAll("[data-vai]").forEach(b=>b.onclick = ()=>{ location.href = b.dataset.vai; });
  app.querySelectorAll("[data-nuova]").forEach(b=>b.onclick = ()=>vai(b.dataset.nuova));
  document.getElementById("esci").onclick = async ()=>{ await esci(); profilo = null; schermataAccesso(); };
}
