// Nuova app Rapportino, scritta da zero.
// Riusa SOLO sessione e dati Supabase esistenti (stesso database, stessi account):
// nessuna schermata, menu o flusso della vecchia app viene ripreso.
import { accedi, accediConPin, caricaProfilo, client, esci } from "../core/sessione.js";
import { LOGO_B64 } from "../../assets/logo/logo.js";

const app = document.getElementById("app");
let profilo = null;
let vista = "oggi";
let schedaTrova = "rapportini";
let testoTrova = "";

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

// ---------------------------------------------------------------- accesso
function schermataAccesso(messaggio = "", modoPin = false){
  app.innerHTML = `
  <main class="accesso">
    <img src="${LOGO_B64}" alt="COMP.HAS">
    <h1>Ciao.<br>Entra nel tuo lavoro.</h1>
    <p>Stesso account di sempre: username e ${modoPin ? "PIN" : "password"}.</p>
    <form id="form-accesso">
      <div class="campo"><label for="u">Username</label><input id="u" autocomplete="username" required></div>
      <div class="campo"><label for="p">${modoPin ? "PIN (6 cifre)" : "Password"}</label>
      <input id="p" type="password" ${modoPin ? 'inputmode="numeric" pattern="[0-9]*" maxlength="6"' : 'autocomplete="current-password"'} required></div>
      <div class="errore" role="alert">${esc(messaggio)}</div>
      <button class="primario" type="submit">Entra</button>
      <button class="link" type="button" id="cambia-modo">${modoPin ? "Entra con la password" : "Entra con il PIN"}</button>
    </form>
  </main>`;
  document.getElementById("cambia-modo").onclick = ()=>schermataAccesso("", !modoPin);
  document.getElementById("form-accesso").onsubmit = async e=>{
    e.preventDefault();
    const u = document.getElementById("u").value.trim();
    const p = document.getElementById("p").value;
    const btn = e.target.querySelector(".primario"); btn.disabled = true; btn.textContent = "Entro…";
    const r = modoPin ? await accediConPin(u, p) : await accedi(u, p);
    if(!r.ok) return schermataAccesso(r.errore || "Accesso non riuscito.", modoPin);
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
    struttura("Qualcosa non va", "", `<div class="vuoto">Non riesco a leggere i dati.<br>${esc(e.message || e)}<br><br>
      <button class="secondario" onclick="location.reload()">Riprova</button></div>`);
  }
}

// ---------------------------------------------------------------- dati
async function interventi(dal, al){
  const { data, error } = await client.from("interventi")
    .select("id, data, ora, cliente, indirizzo, telefono, descrizione, stato, priorita")
    .gte("data", dal).lte("data", al).order("data").order("ora");
  if(error) throw error;
  return data || [];
}
async function rapportini(filtro = {}){
  let q = client.from("rapportini")
    .select("id, data, cliente, attivita, esito, stato, intervento_id")
    .order("data", { ascending: false }).limit(60);
  if(filtro.stato) q = q.eq("stato", filtro.stato);
  if(filtro.testo) q = q.or(`cliente.ilike.%${filtro.testo}%,attivita.ilike.%${filtro.testo}%`);
  const { data, error } = await q;
  if(error) throw error;
  return data || [];
}
const statoInt = i=>i.stato === "completato" ? ['ok', "Completato"] : i.stato === "annullato" ? ['att', "Annullato"] : ['', "Da fare"];
function cartaIntervento(i){
  const [cls, etichetta] = statoInt(i);
  return `<button type="button" class="lavoro" data-intervento="${i.id}">
    <span class="riga"><span class="ora">${esc((i.ora || "").slice(0, 5) || "—")}</span>
    <span><b>${esc(i.cliente || "Senza cliente")}</b>
    <span class="desc">${esc(i.descrizione || i.indirizzo || "")}</span><br>
    <span class="stato ${cls}">${etichetta}</span></span></span></button>`;
}
function collegaInterventi(elenco){
  app.querySelectorAll("[data-intervento]").forEach(b=>b.onclick = ()=>{
    const i = elenco.find(x=>x.id === b.dataset.intervento);
    if(i) dettaglioIntervento(i);
  });
}

// ---------------------------------------------------------------- Oggi
async function vistaOggi(){
  const [ints, bozze] = await Promise.all([interventi(oggiISO(), oggiISO()), rapportini({ stato: "bozza" })]);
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
  app.querySelectorAll("[data-bozza]").forEach(b=>b.onclick = ()=>toast("Le bozze si completano per ora dall'app attuale: Menu → App attuale."));
}

// ---------------------------------------------------------------- Lavoro
async function vistaLavoro(){
  const ints = await interventi(oggiISO(), piuGiorni(14));
  const perGiorno = new Map();
  ints.forEach(i=>{ if(!perGiorno.has(i.data)) perGiorno.set(i.data, []); perGiorno.get(i.data).push(i); });
  struttura("Lavoro", "I prossimi 14 giorni, giorno per giorno", `
    <button type="button" class="azione" id="programma">
      <span class="ic">+</span><span><b>Programma intervento</b><small>Cliente, giorno, ora e cosa fare</small></span>
    </button>
    ${ints.length ? [...perGiorno.entries()].map(([giorno, elenco])=>`
      <div class="sezione">${esc(giorno === oggiISO() ? "Oggi" : dataLunga(giorno))}</div>
      ${elenco.map(cartaIntervento).join("")}`).join("") :
      `<div class="vuoto">Niente in programma nei prossimi 14 giorni.</div>`}
  `);
  document.getElementById("programma").onclick = ()=>formIntervento();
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
  struttura("Trova", "Cerca tra rapportini, clienti e interventi", `
    <div class="ricerca"><span aria-hidden="true">⌕</span>
      <input id="q" type="search" placeholder="Nome, cliente, lavoro…" value="${esc(testoTrova)}" autocomplete="off"></div>
    <div class="linguette" role="group" aria-label="Cosa cercare">
      ${[["rapportini", "Rapportini"], ["clienti", "Clienti"], ["interventi", "Interventi"]].map(([id, e])=>`
        <button type="button" data-scheda="${id}" aria-pressed="${schedaTrova === id}">${e}</button>`).join("")}
    </div>
    <div id="risultati"><div class="caricamento">Cerco…</div></div>
  `);
  const q = document.getElementById("q");
  let timer;
  q.oninput = ()=>{ testoTrova = q.value.trim(); clearTimeout(timer); timer = setTimeout(cerca, 350); };
  app.querySelectorAll("[data-scheda]").forEach(b=>b.onclick = ()=>{ schedaTrova = b.dataset.scheda; vistaTrova(); });
  await cerca();
  async function cerca(){
    const box = document.getElementById("risultati");
    if(!box) return;
    try{
      if(schedaTrova === "rapportini"){
        const elenco = await rapportini({ testo: testoTrova || undefined });
        box.innerHTML = elenco.length ? elenco.map(r=>`
          <div class="lavoro"><span class="riga"><span class="ora">${esc(r.data.slice(8, 10) + "/" + r.data.slice(5, 7))}</span>
          <span><b>${esc(r.cliente || "Senza cliente")}</b><span class="desc">${esc(r.attivita || "")}</span><br>
          <span class="stato ${r.stato === "completato" ? "ok" : "att"}">${r.stato === "completato" ? "Completato" : "Bozza"}</span></span></span></div>`).join("")
          : `<div class="vuoto">Nessun rapportino trovato.</div>`;
      } else if(schedaTrova === "clienti"){
        let query = client.from("clienti").select("id, nome, indirizzo, telefono").order("nome").limit(60);
        if(testoTrova) query = query.ilike("nome", `%${testoTrova}%`);
        const { data, error } = await query;
        if(error) throw error;
        box.innerHTML = data.length ? data.map(c=>`
          <div class="lavoro"><b>${esc(c.nome)}</b><span class="desc">${esc([c.indirizzo, c.telefono].filter(Boolean).join(" · "))}</span></div>`).join("")
          : `<div class="vuoto">Nessun cliente trovato.</div>`;
      } else {
        const elenco = await interventi(piuGiorni(-60), piuGiorni(60));
        const filtrati = testoTrova ? elenco.filter(i=>(i.cliente + " " + (i.descrizione || "")).toLowerCase().includes(testoTrova.toLowerCase())) : elenco;
        box.innerHTML = filtrati.length ? filtrati.slice(0, 60).map(cartaIntervento).join("") : `<div class="vuoto">Nessun intervento trovato.</div>`;
        collegaInterventi(filtrati);
      }
    }catch(e){ box.innerHTML = `<div class="vuoto">Ricerca non riuscita: ${esc(e.message || e)}</div>`; }
  }
}

// ---------------------------------------------------------------- Menu
function vistaMenu(){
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
    <div style="height:22px"></div>
    <button type="button" class="primario" id="d-rapportino">Compila rapportino per questo lavoro</button>
    <button type="button" class="link" id="d-chiudi">Chiudi</button>`);
  velo.querySelector("#d-chiudi").onclick = chiudiFoglio;
  velo.querySelector("#d-rapportino").onclick = ()=>formRapportino(i);
}

function formRapportino(intervento){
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

function formIntervento(){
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

// ---------------------------------------------------------------- avvio
(async ()=>{
  caricamento();
  try{ profilo = await caricaProfilo(); }catch(e){ profilo = null; }
  if(profilo) vai("oggi"); else schermataAccesso();
})();
