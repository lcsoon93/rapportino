// «Oggi» (vista "giornata"): schermata iniziale per tutti i ruoli.
// In alto le 4 cose di ogni giorno (solo quelle del ruolo) e una riga di numeri; poi interventi di oggi, imprevisti (rapportini autonomi) di oggi, bozze di ogni giorno (server + telefono),
// ritorni da programmare, invii in attesa e riepilogo di fine giornata. Calcoli in giornata-dati.js.
import { mostraToast } from "../services/toast.js";
import { profilo } from "../core/sessione.js";
import { puo } from "../core/permessi.js";
import { registraVista, vistaCorrente } from "../core/navigation.js";
import { su } from "../core/eventi.js";
import { controllaInterventoPrevisto, elencoInterventi, elencoRapportini, interventiPeriodo, invalidaInterventi, operaiAttivi } from "../services/api-lavori.js";
import { elencoCoda, messaggioConnessione } from "../services/sinc-rapportini.js";
import { elencoFollowup, idInterventoPrevisto, leggiFollowup, rimuoviFollowup, segnaProgrammato } from "../services/followup.js";
import { apriModuloIntervento } from "./gestione-interventi.js";
import { disegnaDaInviare } from "./lavoro.js";
import { disegnaOrarioGiornata } from "./dashboard.js";
import { disegnaAssenze } from "./assenze.js";
import { apriRapportino, rapportinoPerIntervento, testoDescrizioneRitorno } from "./modulo-rapportino.js";
import { nuovoRapportinoGuidato } from "./nuovo-rapportino.js";
import { calcolaGiornata, orarioScheda } from "./giornata-dati.js";
import { isoDi, oggiIso } from "../utils/dates.js";
import { esc, formattaData, minutiAOre } from "./giornata-utils.js";

const $ = id=>document.getElementById(id);
const sposta = (iso, giorni)=>{ const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + giorni); return isoDi(d); };
const mostra = (id, si)=>$(id).classList.toggle("nascosto", !si);

function bottone(testo, azione, primario, icona){
  return `<button type="button" class="btn ${primario ? "btn-primario" : "btn-secondario"}" onclick="${azione}">` +
    (icona ? `<svg class="i"><use href="#i-${icona}"/></svg>` : "") + testo + `</button>`;
}
// riquadro a sinistra: html già pronto (orario) oppure un'icona di tipo (imprevisto, bozza, ritorno)
function card({ ora, oraHtml, oraIcona, titolo, sotto, badge, azioni, classe }){
  return `<div class="card intervento mg-intervento ${classe || ""}">
    <div class="int-top">
      ${oraHtml || `<div class="int-ora${ora ? "" : " vuota"}">${ora || `<svg class="i i-sm"><use href="#i-${oraIcona || "file"}"/></svg>`}</div>`}
      <div class="int-corpo">
        <div class="int-cliente">${esc(titolo || "Senza cliente")}</div>
        ${sotto ? `<div class="int-desc">${sotto}</div>` : ""}
        <div class="int-badge">${badge}</div>
      </div>
    </div>
    ${azioni ? `<div class="int-azioni">${azioni}</div>` : ""}
  </div>`;
}
const badge = (testo, classe)=>`<span class="badge ${classe}">${esc(testo)}</span>`;

function cardIntervento({ intervento: i, stato: st }){
  let azione = "";
  const rap = st.rapportino;
  if(st.codice === "completato" && rap) azione = bottone("Vedi rapportino", `apriRapportino('${rap.id}')`, false, "file");
  else if(st.codice === "da_completare") azione = bottone("Riprendi rapportino", `compilaRapportinoIntervento('${i.id}')`, true, "pen");
  else if(st.codice !== "completato" && puo("rapportini.compila")) azione = bottone("Compila rapportino", `compilaRapportinoIntervento('${i.id}')`, true, "pen");
  const dettaglio = `<button type="button" class="btn btn-secondario btn-dettagli" onclick="apriDettaglioIntervento('${i.id}')"><svg class="i"><use href="#i-info"/></svg>Dettagli</button>`;
  // orario programmato, effettivo (dal rapportino) o nessuno: distinti dallo stato del rapportino
  const o = orarioScheda(i, st, profilo && profilo.id);
  const oraHtml = o.tipo === "programmato" ? `<div class="int-ora" title="Orario programmato">${o.ora}</div>`
    : o.tipo === "effettivo" ? `<div class="int-ora effettivo" title="Inizio effettivo dal rapportino (nessun orario programmato)">${o.ora}<small>effettivo</small></div>`
    : `<div class="int-ora vuota" title="Nessun orario programmato">—<small>senza ora</small></div>`;
  const sotto = [i.indirizzo ? "📍 " + esc(i.indirizzo) : "",
    i.descrizione ? esc(i.descrizione) : "",
    i.tipologia ? esc(i.tipologia) : "",
    o.tipo !== "programmato" ? "Orario non programmato" : "",
    o.lavoro ? "Lavoro effettivo " + o.lavoro : ""].filter(Boolean).join(" · ");
  return card({ oraHtml, titolo: i.cliente, sotto,
    badge: badge(i.stato === "annullato" ? "Annullato" : st.codice === "completato" ? "Completato" : st.codice === "in_corso" || st.codice === "da_completare" ? "In corso" : "Pianificato", st.classe) +
      badge(rap ? "Rapportino presente" : "Rapportino mancante", rap ? "ok" : "att") +
      (i.priorita === "urgente" ? badge("Urgente", "err") : ""),
    azioni: azione + dettaglio });
}
function cardImprevisto({ rapportino: r, stato: st }){
  const fuori = !!r.fuoriProgramma;
  return card({ oraIcona: fuori ? "file" : "alert", titolo: r.cliente, classe: fuori ? "mg-fuori" : "mg-imprevisto",
    sotto: r.daInviare ? "Modifiche sul telefono, non ancora inviate" : "",
    badge: (fuori ? badge("Fuori programma", "neutro") : badge("Imprevisto", "att")) + badge(st.label, st.classe),
    azioni: st.codice === "completato" ? bottone("Vedi rapportino", `apriRapportino('${r.id}')`, false, "file")
      : bottone("Riprendi", `apriRapportino('${r.id}')`, true, "pen") });
}
function cardBozza(r){
  const tipo = r.intervento_id ? "Intervento" : r.fuoriProgramma ? "Fuori programma" : "Imprevisto";
  const dove = !r.sulServer ? badge("Solo sul telefono", "att") : r.daInviare ? badge("Modifiche da inviare", "att") : badge("Bozza sul server", "neutro");
  return card({ oraIcona: "pen", titolo: r.cliente, classe: "mg-bozza",
    sotto: (r.data ? formattaData(r.data) : "Data non indicata") + " · " + tipo,
    badge: (r.conflitto ? badge("Conflitto", "err") : r.completaInAttesa ? badge("Completamento da inviare", "att") : badge("Bozza", "att")) + dove,
    azioni: bottone("Riprendi", `apriRapportino('${r.id}')`, true, "pen") });
}
function cardFollowup(f){
  const gestisce = puo("interventi.gestisci");
  return card({ oraIcona: "clock", titolo: f.cliente, classe: "mg-bozza",
    sotto: esc(f.desc || "Lavoro da ultimare") + (f.data ? " · ritorno proposto: " + esc(formattaData(f.data)) : " · data di ritorno da decidere"),
    badge: (f.daCompletare ? badge("Intervento creato: operai da assegnare", "err") : badge("Da programmare", "att")) + (f.data_rapportino ? badge("Rapportino del " + formattaData(f.data_rapportino), "neutro") : ""),
    azioni: (gestisce ? bottone("Programma", `programmaFollowup('${esc(f.id)}')`, true, "cal") : `<span class="nota" style="padding:0">Da comunicare a chi programma gli interventi</span>`) +
      (f.rapportino_id ? bottone("Rapportino", `apriRapportino('${esc(f.rapportino_id)}')`, false, "file") : "") +
      `<button type="button" class="btn btn-secondario" onclick="eliminaFollowup('${esc(f.id)}')"><svg class="i"><use href="#i-trash"/></svg>Elimina</button>` });
}

// Ritorni con un tentativo di creazione già fatto: se l'intervento è sul server (risposta persa)
// e ha gli operai previsti, il ritorno è programmato; se mancano operai resta, da completare.
async function riconciliaRitorni(lista){
  const out = [];
  for(const f of lista){
    const c = f.intervento_previsto ? await controllaInterventoPrevisto(f.intervento_previsto) : null;
    if(c && c.esiste && (f.operai || []).every(o=>c.operai.includes(o))){ segnaProgrammato(f.id, f.intervento_previsto); continue; }
    out.push(Object.assign({}, f, { daCompletare: !!(c && c.esiste) }));
  }
  return out;
}

let inDisegno = null;
function disegnaGiornata(){
  if(!inDisegno) inDisegno = disegna().finally(()=>{ inDisegno = null; });
  return inDisegno;
}
// per chi deve portare in vista qualcosa più in basso (es. il modulo assenze): aspetta la fine del disegno
export function attendiGiornata(){ return (inDisegno || Promise.resolve()).catch(()=>{}); }

// riquadri in alto: quelli permessi al ruolo, nell'ordine dell'HTML, al massimo 4
//   amministratore: nuovo intervento, nuovo rapportino, cerca rapportino, cerca cliente
//   ufficio:        nuovo intervento, cerca rapportino, cerca cliente, ferie / permesso
//   operaio:        nuovo rapportino, i miei rapportini, cerca cliente, ferie / permesso
function disegnaAzioni(){
  let n = 0;
  document.querySelectorAll("#mg-azioni .mg-az").forEach(b=>{
    const si = !b.classList.contains("vietato") && n < 4;
    b.classList.toggle("nascosto", !si);
    if(si) n++;
  });
  const tutti = puo("rapportini.consulta");          // chi vede solo i propri: «I miei rapportini»
  $("mg-cerca-rap-tit").textContent = tutti ? "Cerca rapportino" : "I miei rapportini";
  $("mg-cerca-rap-sotto").textContent = tutti ? "Cliente, data, operaio" : "Cerca e riprendi le bozze";
}
const plurale = (n, uno, tanti)=>n === 1 ? uno : tanti;
async function disegna(){
  if(!profilo) return;
  const io = profilo.id;
  const oggi = oggiIso();
  const gestisce = puo("interventi.gestisci");
  const ora = new Date().getHours();
  $("mg-saluto").textContent = (ora < 13 ? "Buongiorno" : ora < 18 ? "Buon pomeriggio" : "Buonasera") + (profilo.nome ? ", " + profilo.nome.split(" ")[0] : "");
  $("mg-data-oggi").textContent = formattaData(oggi);
  disegnaAzioni();
  await operaiAttivi().catch(()=>{});

  let errore = "";
  const [interventi, rapOggi, rapBozze, coda] = await Promise.all([
    elencoInterventi({ dal: oggi, al: oggi, soloMiei: !gestisce }).catch(e=>{ errore = e.message; return []; }),
    elencoRapportini({ dal: oggi, al: oggi, autore: io }).catch(()=>[]),
    elencoRapportini({ stato: "bozza", autore: io }).catch(()=>[]),
    elencoCoda().catch(()=>({ voci: [], conteggi: { attesa: 0, conflitti: 0, falliti: 0 }, connessione: { stato: "offline" } })),
  ]);
  const server = [...new Map([...rapOggi, ...rapBozze].map(r=>[r.id, r])).values()];
  const g = calcolaGiornata({ oggi, io, interventi, rapportiniServer: server, coda: coda.voci });
  const c = g.conteggi;

  $("mg-tot").textContent = c.totale;
  $("mg-tot-lab").textContent = plurale(c.totale, "intervento", "interventi");
  $("mg-completati").textContent = c.completati;
  $("mg-completati-lab").textContent = plurale(c.completati, "completato", "completati");
  $("mg-ore").textContent = minutiAOre(c.minuti);
  const daSvolgere = g.schede.filter(s=>s.stato.codice !== "completato").length;
  if($("mg-dasvolgere")) $("mg-dasvolgere").textContent = daSvolgere;
  if($("mg-bozze-n")) $("mg-bozze-n").textContent = g.bozze.length;
  const urgenti = interventi.filter(i=>i.priorita === "urgente" && i.stato !== "completato" && i.stato !== "annullato").length;
  if($("mg-urgenti")){ $("mg-urgenti").textContent = urgenti; $("mg-urgenti-chip").classList.toggle("nascosto", !urgenti); }
  // ruolo in chiaro sotto il saluto: interfaccia adattata a admin / ufficio / operaio
  const ruoli = { admin: "Amministratore · situazione generale aziendale", company: "Ufficio / Azienda · agenda, assegnazioni e controllo", worker: "Operaio · i tuoi interventi e rapportini" };
  $("mg-data-oggi").textContent = formattaData(oggi) + (profilo.ruolo ? " · " + (ruoli[profilo.ruolo] || profilo.ruolo) : "");

  // interventi programmati di oggi: prima quelli da riprendere
  const ordine = { da_completare: 0, in_corso: 1, da_iniziare: 2, completato: 3 };
  g.schede.sort((a, b)=>(ordine[a.stato.codice] ?? 5) - (ordine[b.stato.codice] ?? 5));
  $("mg-conta-oggi").textContent = g.schede.length ? g.schede.length + (g.schede.length === 1 ? " intervento" : " interventi") : "";
  $("mg-lista-oggi").innerHTML = errore && !g.schede.length
    ? `<div class="vuoto"><p>${esc(errore)}</p><p>Imprevisti e bozze salvati sul telefono restano disponibili qui sotto.</p></div>`
    : g.schede.length ? g.schede.map(cardIntervento).join("")
    : `<div class="vuoto"><div class="v-icona"><svg class="i"><use href="#i-cal"/></svg></div><h3>Nessun intervento programmato per oggi</h3>
        <p>${gestisce ? (puo("rapportini.compila") ? "Usa «Nuovo intervento» per programmarne uno, o «Nuovo rapportino» per un lavoro non programmato." : "Usa «Nuovo intervento» per programmarne uno.")
          : "Per un lavoro non programmato usa «Nuovo rapportino»."}</p></div>`;

  mostra("mg-sez-imprevisti-head", g.imprevisti.length);
  $("mg-conta-imprevisti").textContent = g.imprevisti.length || "";
  $("mg-lista-imprevisti").innerHTML = g.imprevisti.map(cardImprevisto).join("");

  mostra("mg-sez-fuori-head", g.fuoriProgramma.length);
  $("mg-conta-fuori").textContent = g.fuoriProgramma.length || "";
  $("mg-lista-fuori").innerHTML = g.fuoriProgramma.map(cardImprevisto).join("");

  mostra("mg-sez-bozze-head", g.bozze.length);
  $("mg-conta-bozze").textContent = g.bozze.length ? g.bozze.length + plurale(g.bozze.length, " bozza", " bozze") : "";
  $("mg-lista-bozze").innerHTML = g.bozze.map(cardBozza).join("");

  const ritorni = await riconciliaRitorni(elencoFollowup());
  mostra("mg-sez-followup-head", ritorni.length);
  $("mg-conta-followup").textContent = ritorni.length || "";
  $("mg-lista-followup").innerHTML = ritorni.map(cardFollowup).join("");

  if(gestisce){
    try{
      const prossimi = (await interventiPeriodo(sposta(oggi, 1), sposta(oggi, 7))).filter(i=>i.stato !== "annullato");
      mostra("mg-sez-prossimi-head", prossimi.length);
      $("mg-lista-prossimi").innerHTML = prossimi.slice(0, 5).map(i=>`<div class="card intervento mg-prossimo" style="cursor:pointer" onclick="apriDettaglioIntervento('${i.id}')">
        <div class="int-top"><div class="int-ora${i.ora ? "" : " vuota"}">${i.ora ? i.ora.slice(0, 5) : '<svg class="i i-sm"><use href="#i-cal"/></svg>'}</div>
        <div class="int-corpo"><div class="int-cliente">${esc(i.cliente || "Senza cliente")}</div>
        <div class="int-desc">${esc(formattaData(i.data))}${i.descrizione ? " · " + esc(i.descrizione) : ""}</div></div></div></div>`).join("");
    }catch(e){ /* non essenziale */ }
  }

  // da inviare: coda completa del telefono (riprova, conflitti, elimina, sincronizza ora)
  disegnaDaInviare().catch(()=>{});
  if(puo("report")) disegnaOrarioGiornata();
  disegnaAssenze();

  // fine giornata: dalle 16, se c'è stato lavoro
  const fine = c.totale > 0 && ora >= 16;
  mostra("mg-fine-giornata", fine);
  if(fine){
    const daFare = [...g.schede.filter(s=>s.stato.codice !== "completato").map(s=>({ nome: s.intervento.cliente, azione: `compilaRapportinoIntervento('${s.intervento.id}')` })),
      ...g.imprevisti.filter(x=>x.stato.codice !== "completato").map(x=>({ nome: x.rapportino.cliente + " (imprevisto)", azione: `apriRapportino('${x.rapportino.id}')` })),
      ...g.fuoriProgramma.filter(x=>x.stato.codice !== "completato").map(x=>({ nome: x.rapportino.cliente + " (fuori programma)", azione: `apriRapportino('${x.rapportino.id}')` }))];
    $("mg-fine-contenuto").innerHTML = `
      <div class="stat-griglia" style="margin-bottom:12px">
        <div class="stat ok"><span class="stat-val">${c.completati}</span><span class="stat-lab">Completati</span></div>
        <div class="stat ${daFare.length ? "att" : "ok"}"><span class="stat-val">${daFare.length}</span><span class="stat-lab">Da completare</span></div>
        <div class="stat att"><span class="stat-val">${c.daUltimare}</span><span class="stat-lab">Da ultimare</span></div>
        <div class="stat pervinca"><span class="stat-val">${minutiAOre(c.minuti)}</span><span class="stat-lab">Ore lavorate</span></div>
      </div>
      ${daFare.length ? `<p class="elenco-nota" style="margin:0 0 8px">Ancora da completare:</p>` + daFare.map(x=>`<div class="mg-fine-item">
          <span>${esc(x.nome || "Senza cliente")}</span>${bottone("Riprendi", x.azione, true)}</div>`).join("")
        : `<p class="elenco-nota" style="margin:0 0 8px;color:var(--ok-testo)">Tutto il lavoro di oggi è completato.</p>`}
      ${ritorni.length ? `<p class="elenco-nota" style="margin:8px 0">${ritorni.length === 1 ? "1 ritorno" : ritorni.length + " ritorni"} da programmare (vedi sotto).</p>` : ""}
      ${coda.conteggi.attesa ? `<p class="elenco-nota" style="margin:8px 0">${coda.conteggi.attesa} rapportini ancora da inviare dal telefono.</p>` : ""}
      <div class="mg-fine-azioni">
        ${bottone("PDF giornata", "apriPDFGiornata()", false, "file")}
        ${bottone("Rapportini", "apriCerca('rapportini')", false, "search")}
      </div>`;
  }
}

// ---------------------------------------------------------------- azioni
window.registraImprevisto = ()=>nuovoRapportinoGuidato();      // vecchio nome: ora chiede "per quale lavoro?"
window.compilaRapportinoIntervento = id=>rapportinoPerIntervento(id);
window.apriRapportinoGiornata = id=>apriRapportino(id);

// Programmare un ritorno: il modulo intervento si apre precompilato; il follow-up diventa
// "programmato" solo quando il server conferma il salvataggio (evento "intervento-salvato").
window.programmaFollowup = async id=>{
  const f = leggiFollowup(id);
  if(!f) return disegnaGiornata();
  if(f.stato === "programmato"){ mostraToast("Questo ritorno è già stato programmato."); return disegnaGiornata(); }
  await apriModuloIntervento(null,
    { cliente: f.cliente, indirizzo: f.indirizzo || "", telefono: f.telefono || "", cliente_id: f.cliente_id || null, tipologia: f.tipologia || "" },
    { data: f.data || sposta(oggiIso(), 1), ora: f.ora || "", descrizione: testoDescrizioneRitorno(f), operai: f.operai, origine: "followup:" + f.id, idNuovo: idInterventoPrevisto(f.id) });
};
window.eliminaFollowup = id=>{
  if(!confirm("Eliminare questo ritorno da programmare? Il rapportino di origine non cambia.")) return;
  rimuoviFollowup(id);
  disegnaGiornata();
};
su("intervento-salvato", ({ id, origine } = {})=>{
  if(origine && origine.startsWith("followup:")) segnaProgrammato(origine.slice(9), id);
});

registraVista("giornata", disegnaGiornata);
const ridisegna = ()=>{ if(vistaCorrente === "giornata") disegnaGiornata(); };
su("rapportino-sincronizzato", ()=>{ invalidaInterventi(); ridisegna(); });
su("coda-aggiornata", ridisegna);
su("coda-sincronizzata", ridisegna);
