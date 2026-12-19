// "Nuovo rapportino": una sola domanda, "per quale lavoro?".
// Si propongono gli interventi di oggi ancora da rendicontare (prima i miei; per chi gestisce anche
// quelli degli altri) oppure un lavoro non programmato. Se non c'è nessun intervento da proporre si
// apre subito il rapportino non programmato. Così non nasce un rapportino "staccato" quando il
// lavoro era già in agenda, e una bozza già iniziata si riprende (rapportinoPerIntervento).
// Solo interfaccia: cosa si può leggere e scrivere lo decidono le policy del database.
import { profilo } from "../core/sessione.js";
import { puo } from "../core/permessi.js";
import { scegli } from "../core/fogli.js";
import { elencoInterventi, nomeOperaio, operaiAttivi } from "../services/api-lavori.js";
import { elencoCoda } from "../services/sinc-rapportini.js";
import { avanzamento } from "../services/avanzamento.js";
import { calcolaGiornata } from "./giornata-dati.js";
import { nuovoRapportinoAutonomo, rapportinoPerIntervento } from "./modulo-rapportino.js";
import { oggiIso } from "../utils/dates.js";

const norma = s=>String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
// stesso cliente: per scheda d'anagrafica se c'è, altrimenti per nome
function stessoCliente(i, c){
  if(!c || !c.cliente) return true;
  if(c.cliente_id && i.cliente_id) return c.cliente_id === i.cliente_id;
  return norma(i.cliente) === norma(c.cliente);
}

// Interventi di oggi da proporre: { miei, altri } (annullati e già completati da me esclusi).
// Senza rete: null.
export async function interventiDaRendicontare(cliente){
  const io = profilo.id, oggi = oggiIso();
  const gestisce = puo("interventi.gestisci");
  if(typeof navigator !== "undefined" && navigator.onLine === false) return null;
  let interventi;
  try{ interventi = await elencoInterventi({ dal: oggi, al: oggi, soloMiei: !gestisce }); }
  catch(e){ return null; }
  // copie sul telefono (bozze non ancora inviate): contano come "già iniziato"
  const coda = await elencoCoda().then(c=>c.voci || []).catch(()=>[]);
  const g = calcolaGiornata({ oggi, io, interventi, rapportiniServer: [], coda });
  const miei = [], altri = [];
  for(const s of g.schede){
    if(s.stato.codice === "completato" || !stessoCliente(s.intervento, cliente)) continue;
    const assegnato = avanzamento(s.intervento).attivi.includes(io) || !!s.stato.rapportino;
    if(assegnato) miei.push(s);
    else if(gestisce) altri.push(s);
  }
  if(altri.length) await operaiAttivi().catch(()=>{});      // nomi di chi è assegnato
  // prima le bozze da riprendere, poi per orario (senza orario in fondo)
  const ordine = s=>(s.stato.codice === "da_completare" ? "0" : "1") + (s.intervento.ora ? String(s.intervento.ora).slice(0, 5) : "99");
  const ordina = l=>l.sort((x, y)=>ordine(x).localeCompare(ordine(y)));
  return { miei: ordina(miei), altri: ordina(altri) };
}

function voceIntervento({ intervento: i, stato: st }, mio){
  const ora = i.ora ? String(i.ora).slice(0, 5) : "";
  const assegnati = mio ? [] : avanzamento(i).attivi.map(nomeOperaio).filter(n=>n && n !== "Utente non disponibile");
  const sotto = [
    st.codice === "da_completare" ? "Bozza da riprendere" : "",
    assegnati.length ? "Di " + assegnati.join(", ") : "",
    i.descrizione || "",
    ora ? "" : "senza orario",
  ].filter(Boolean).join(" · ");
  return { id: "nr-int-" + i.id, testo: i.cliente || "Senza cliente", sotto, ora, icona: st.codice === "da_completare" ? "pen" : "cal",
    valore: { intervento: i.id } };
}

let inCorso = false;
// cliente (facoltativo, dalla scheda cliente): { cliente_id, cliente, indirizzo, telefono }
export async function nuovoRapportinoGuidato(cliente){
  if(!profilo || inCorso) return;
  inCorso = true;
  try{
    const c = cliente && cliente.cliente ? cliente : null;
    const proposte = await interventiDaRendicontare(c);
    if(proposte && !proposte.miei.length && !proposte.altri.length) return await nuovoRapportinoAutonomo(c || undefined);
    const scelta = await scegli({
      titolo: "Nuovo rapportino: per quale lavoro?",
      nota: proposte ? "" : "Senza rete non vedo gli interventi di oggi. Se il lavoro è in agenda, aprilo dalla Giornata quando torna la rete: così il rapportino resta collegato all'intervento.",
      gruppi: [
        { titolo: c ? "Interventi di oggi per " + c.cliente : "I tuoi interventi di oggi", voci: proposte ? proposte.miei.map(s=>voceIntervento(s, true)) : [] },
        { titolo: c ? "Interventi di oggi di altri operai" : "Altri interventi di oggi", voci: proposte ? proposte.altri.map(s=>voceIntervento(s, false)) : [] },
        { titolo: proposte ? "Oppure" : "", voci: [{ id: "nr-non-programmato", testo: "Lavoro non programmato", icona: "alert", tono: "arancio",
          sotto: c ? "Per " + c.cliente + ": imprevisto o chiamata del momento" : "Imprevisto o chiamata del momento", valore: { autonomo: true } }] },
      ],
    });
    if(!scelta) return;
    if(scelta.intervento) return await rapportinoPerIntervento(scelta.intervento);
    return await nuovoRapportinoAutonomo(c || undefined);
  }finally{ inCorso = false; }
}
