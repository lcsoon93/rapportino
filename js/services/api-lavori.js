// Accesso ai dati di interventi e rapportini (tabelle nuove su Supabase).
// Solo letture/scritture con la sessione dell'utente: cosa si vede e cosa si puo' fare lo decidono
// le policy RLS e i trigger del database (autore, creatore e assegnatore li impone il server).
import { client, profilo } from "../core/sessione.js";
import { su } from "../core/eventi.js";
import { inviaNotificheInCoda } from "./notifiche.js";

function controlla({ data, error, status }){
  if(error){
    let m = traduci(error);
    // risposta 5xx (server momentaneamente non disponibile): errore temporaneo, si riprova
    if(status >= 500 && !/connessione|non sono ancora attivi/i.test(m)) m += " (errore temporaneo del server)";
    const e = new Error(m);
    e.codice = error.code;
    e.stato = status;
    throw e;
  }
  return data;
}
// messaggi del database in forma leggibile
function traduci(error){
  const m = (error && (error.message || error.details)) || "";
  if(/attivit/i.test(m)) return "Per completare descrivi le attività svolte.";
  if(/Storage|Percorso della foto|Tipo di file|incompleto/i.test(m)) return m;
  if(/ore lavorate/i.test(m)) return "Per completare indica le ore lavorate di almeno un operaio.";
  if(/completato/i.test(m)) return "Il rapportino è completato: può riaprirlo solo l'amministratore.";
  if(/assegnato/i.test(m)) return "Non sei assegnato a questo intervento.";
  if(/foreign key|violates foreign/i.test(m)) return "Operazione non possibile: ci sono dati collegati (es. rapportini).";
  if(/non modificabile|duplicate key|23505/i.test(m + error.code)) return "Questo rapportino non è modificabile da te.";
  // frontend pubblicato prima della migrazione: le tabelle nuove non esistono ancora
  if(/PGRST205|42P01|PGRST202|does not exist|Could not find the (table|function)/i.test(m + error.code)) return "Interventi e rapportini non sono ancora attivi sul server.";
  if(/JWT expired|PGRST301|PGRST303|invalid JWT/i.test(m + error.code)) return "Sessione scaduta: accedi di nuovo.";
  if(/permission|policy|42501|row-level/i.test(m + error.code)) return "Operazione non consentita.";
  if(/Failed to fetch|NetworkError|network|Load failed/i.test(m)) return "Nessuna connessione. Riprova quando c'è rete.";
  if(/abort|timed? ?out/i.test(m)) return "Nessuna connessione (tempo scaduto). Riprova quando c'è rete.";
  return m || "Errore del server.";
}

// ---------------------------------------------------------------- operai
let cacheOperai = null, cacheNomi = null;
// operai assegnabili (attivi, ruolo operaio). Carica anche i nomi di tutti gli utenti che compaiono
// nei dati visibili (anche disattivati), cosi' nomeOperaio non mostra mai un identificativo.
export async function operaiAttivi(){
  if(!cacheOperai){
    const [operai, nomi] = await Promise.all([client.rpc("operai_attivi"), cacheNomi ? null : client.rpc("nomi_utenti")]);
    cacheOperai = controlla(operai) || [];
    if(nomi && !nomi.error) cacheNomi = nomi.data || [];   // senza la migrazione 20261112: solo gli operai attivi
  }
  return cacheOperai;
}
export function dimenticaOperai(){ cacheOperai = null; cacheNomi = null; }
// nome leggibile (nome e cognome) di un utente (dopo operaiAttivi())
export function nomeOperaio(id){
  const o = (cacheOperai || []).find(x=>x.id === id) || (cacheNomi || []).find(x=>x.id === id);
  return o ? (o.nome || o.username) : "Utente non disponibile";
}

// ---------------------------------------------------------------- interventi
// assegnazioni con rimosso_il: quelle rimosse restano come storico (vedi agenda.js / avanzamento)
// Anagrafica clienti (migrazione 20261116090000): cliente_id e telefono su interventi e rapportini.
// Se il database non ha ancora le colonne (frontend pubblicato prima della migrazione) le letture
// riprovano senza e le scritture non le inviano: l'app continua a funzionare come prima.
let colonneClienti = true;
// rapportini.fuori_programma (migrazione 20261129090000): senza la colonna si legge come prima
let colonnaFuori = true;
const senzaClienti = campi=>campi.replace(/, cliente_id, telefono/g, "");
const campiConClienti = campi=>{
  const c = colonneClienti ? campi : senzaClienti(campi);
  return colonnaFuori ? c : c.replace(/, fuori_programma/g, "");
};
const colonnaMancante = e=>!!e && /42703|PGRST204|column .*(cliente_id|telefono|fuori_programma)|(cliente_id|telefono|fuori_programma).*column/i.test((e.code || "") + " " + (e.message || ""));
export const anagraficaNeiDocumenti = ()=>colonneClienti;
// esegue la lettura; con colonne mancanti la ripete senza i campi nuovi
async function leggiConRipiego(costruisci){
  let r = await costruisci(campiConClienti);
  if(r.error && colonnaFuori && colonnaMancante(r.error) && /fuori_programma/.test(r.error.message || "")){ colonnaFuori = false; r = await costruisci(campiConClienti); }
  if(r.error && colonneClienti && colonnaMancante(r.error)){ colonneClienti = false; r = await costruisci(campiConClienti); }
  return controlla(r);
}
const CAMPI_INTERVENTO = "id, data, ora, cliente, indirizzo, cliente_id, telefono, descrizione, priorita, tipologia, stato, creato_il, " +
  "intervento_operai(operaio_id, rimosso_il), rapportini(id, autore_id, stato, data, completato_il)";
// nel dettaglio servono anche le ore di ciascun rapportino (visibili secondo RLS)
const CAMPI_DETTAGLIO = CAMPI_INTERVENTO.replace("completato_il)", "completato_il, rapportino_operai(operaio_id, dalle, alle))");
export async function elencoInterventi({ dal, al, soloMiei } = {}){
  return leggiConRipiego(async campi=>{
    let q = client.from("interventi").select(campi(soloMiei
      ? CAMPI_INTERVENTO.replace("intervento_operai(operaio_id, rimosso_il)", "intervento_operai!inner(operaio_id, rimosso_il)")
      : CAMPI_INTERVENTO));
    if(dal) q = q.gte("data", dal);
    if(al) q = q.lte("data", al);
    if(soloMiei && profilo) q = q.eq("intervento_operai.operaio_id", profilo.id).is("intervento_operai.rimosso_il", null);
    return q.order("data").order("ora", { nullsFirst: true });
  });
}
// Interventi di un periodo per Calendario e riepiloghi: una sola richiesta per periodo, riusata per
// 30 secondi (spostarsi tra giorni dello stesso mese non rifa' la richiesta). Ogni scrittura
// (intervento, assegnazione, rapportino) svuota la memoria: la volta dopo si rilegge dal database.
const memoria = new Map();
const DURATA = 30000;
export function invalidaInterventi(){ memoria.clear(); }
// dopo ogni scrittura su interventi e rapportini: dati da rileggere e notifiche in coda da inviare
function dopoScrittura(){ invalidaInterventi(); inviaNotificheInCoda(); }
export function interventiPeriodo(dal, al){
  const chiave = dal + "|" + al;
  const m = memoria.get(chiave);
  if(m && Date.now() - m.quando < DURATA) return m.promessa;
  const promessa = elencoInterventi({ dal, al });
  memoria.set(chiave, { quando: Date.now(), promessa });
  promessa.catch(()=>{ if(memoria.get(chiave)?.promessa === promessa) memoria.delete(chiave); });
  return promessa;
}
// quanti rapportini in un certo stato (solo il conteggio: nessun dato scaricato)
export async function contaRapportini({ stato } = {}){
  let q = client.from("rapportini").select("id", { count: "exact", head: true });
  if(stato) q = q.eq("stato", stato);
  const { count, error } = await q;
  controlla({ data: null, error });
  return count || 0;
}
// cambio utente: niente dati del precedente in memoria
su("uscita", ()=>{ memoria.clear(); cacheOperai = null; cacheNomi = null; });
su("accesso", ()=>{ memoria.clear(); cacheOperai = null; });

export async function leggiIntervento(id){
  return leggiConRipiego(campi=>client.from("interventi").select(campi(CAMPI_DETTAGLIO)).eq("id", id).maybeSingle());
}
// crea o aggiorna e allinea le assegnazioni
export async function salvaIntervento(dati, operai){
  try{ return await scriviIntervento(dati, operai); }finally{ dopoScrittura(); }
}
async function scriviIntervento(dati, operai){
  const campi = { data: dati.data, ora: dati.ora || null, cliente: dati.cliente, indirizzo: dati.indirizzo || "",
    descrizione: dati.descrizione || "", priorita: dati.priorita || "normale", tipologia: dati.tipologia || "" };
  // copia dei dati del cliente nel documento + collegamento alla scheda (se il database li ha)
  if(colonneClienti){ campi.telefono = dati.telefono || ""; campi.cliente_id = dati.cliente_id || null; }
  // idNuovo: id scelto dal telefono per un nuovo intervento (es. ritorno). Se un tentativo precedente
  // l'ha gia' creato ma la risposta si e' persa, si aggiorna quello invece di crearne un secondo.
  let idEsistente = dati.id || null;
  if(!idEsistente && dati.idNuovo){
    const c = controlla(await client.from("interventi").select("id").eq("id", dati.idNuovo).limit(1));
    if(c.length) idEsistente = dati.idNuovo;
  }
  const scrivi = c=>idEsistente ? client.from("interventi").update(c).eq("id", idEsistente).select("id").single()
    : client.from("interventi").insert(dati.idNuovo ? Object.assign({ id: dati.idNuovo }, c) : c).select("id").single();
  let r = await scrivi(campi);
  // inserimento gia' avvenuto (risposta persa tra la verifica e ora): si passa all'aggiornamento
  if(r.error && !idEsistente && dati.idNuovo && r.error.code === "23505"){ idEsistente = dati.idNuovo; r = await scrivi(campi); }
  if(r.error && colonneClienti && colonnaMancante(r.error)){
    colonneClienti = false;
    delete campi.telefono; delete campi.cliente_id;
    r = await scrivi(campi);
  }
  const intervento = controlla(r);
  // solo le assegnazioni attive; togliere = rimozione logica (il database conserva lo storico),
  // riassegnare un operaio rimosso = il database riattiva la sua riga
  const attuali = controlla(await client.from("intervento_operai").select("operaio_id").eq("intervento_id", intervento.id).is("rimosso_il", null)).map(x=>x.operaio_id);
  const daTogliere = attuali.filter(x=>!operai.includes(x));
  const daAggiungere = operai.filter(x=>!attuali.includes(x));
  if(daTogliere.length) controlla(await client.from("intervento_operai").delete().eq("intervento_id", intervento.id).in("operaio_id", daTogliere));
  if(daAggiungere.length) controlla(await client.from("intervento_operai").insert(daAggiungere.map(o=>({ intervento_id: intervento.id, operaio_id: o }))));
  return intervento.id;
}
// l'intervento esiste sul server e con quali operai attivi? null = non verificabile (es. senza rete)
export async function controllaInterventoPrevisto(id){
  try{
    const r = await client.from("interventi").select("id, intervento_operai(operaio_id, rimosso_il)").eq("id", id).limit(1);
    if(r.error) return null;
    if(!r.data.length) return { esiste: false, operai: [] };
    return { esiste: true, operai: (r.data[0].intervento_operai || []).filter(o=>!o.rimosso_il).map(o=>o.operaio_id) };
  }catch(e){ return null; }
}
export async function annullaIntervento(id, annullato){
  try{ controlla(await client.from("interventi").update({ stato: annullato ? "annullato" : "pianificato" }).eq("id", id)); }finally{ dopoScrittura(); }
}
// risultato: quanti interventi ha eliminato il database (0 = non consentito da questo account: RLS)
export async function eliminaIntervento(id){
  try{ return controlla(await client.from("interventi").delete().eq("id", id).select("id")).length; }finally{ dopoScrittura(); }
}

// ---------------------------------------------------------------- rapportini
const CAMPI_RAPPORTINO = "id, intervento_id, autore_id, data, cliente, indirizzo, cliente_id, telefono, tipologia, attivita, materiali, note, esito, fuori_programma, " +
  "firma, firmatario, stato, completato_il, versione, creato_il, aggiornato_il, rapportino_operai(operaio_id, dalle, alle), " +
  "interventi(id, cliente, descrizione, priorita, data, ora, cliente_id, telefono)";
export async function elencoRapportini({ dal, al, stato, autore, intervento } = {}){
  return leggiConRipiego(async campi=>{
    let q = client.from("rapportini").select(campi(CAMPI_RAPPORTINO.replace("firma, ", "")));
    if(dal) q = q.gte("data", dal);
    if(al) q = q.lte("data", al);
    if(stato) q = q.eq("stato", stato);
    if(autore) q = q.eq("autore_id", autore);
    if(intervento) q = q.eq("intervento_id", intervento);
    return q.order("data", { ascending: false }).order("aggiornato_il", { ascending: false });
  });
}
// ---------------------------------------------------------------- ricerca (scheda "Cerca")
// Parola da cercare sul server: la piu' lunga fatta solo di lettere, cifre, ' e - (niente caratteri
// che cambiano il filtro "or" di PostgREST). Tutte le parole si controllano poi sul telefono.
export function parolaPerServer(testo){
  const parole = String(testo || "").split(/[^\p{L}\p{N}'-]+/u).filter(p=>p.length >= 2);
  return parole.sort((a, b)=>b.length - a.length)[0] || "";
}
const filtroTesto = (campi, parola)=>campi.map(c=>c + ".ilike.*" + parola + "*").join(",");
// Rapportini per la ricerca: periodo (dal/al) oppure, con il testo, in tutti i mesi; con ore e numero
// di foto. Massimo "limite" righe (dalla piu' recente). Solo cio' che RLS consente.
export async function cercaRapportini({ dal, al, stato, autore, testo, limite = 300 } = {}){
  const parola = parolaPerServer(testo);
  return leggiConRipiego(async campi=>{
    let q = client.from("rapportini").select(campi(CAMPI_RAPPORTINO.replace("firma, ", "") + ", allegati(count)"));
    if(dal) q = q.gte("data", dal);
    if(al) q = q.lte("data", al);
    if(stato) q = q.eq("stato", stato);
    if(autore) q = q.eq("autore_id", autore);
    if(parola) q = q.or(filtroTesto(["cliente", "indirizzo", "attivita", "note", "tipologia"], parola));
    return q.order("data", { ascending: false }).order("aggiornato_il", { ascending: false }).limit(limite);
  });
}
// Interventi per la ricerca: periodo oppure, con il testo, in tutte le date (dal piu' recente)
export async function cercaInterventi({ dal, al, testo, limite = 300 } = {}){
  const parola = parolaPerServer(testo);
  return leggiConRipiego(async campi=>{
    let q = client.from("interventi").select(campi(CAMPI_INTERVENTO));
    if(dal) q = q.gte("data", dal);
    if(al) q = q.lte("data", al);
    if(parola) q = q.or(filtroTesto(["cliente", "indirizzo", "descrizione", "tipologia"], parola));
    return q.order("data", { ascending: false }).order("ora", { ascending: true, nullsFirst: false }).limit(limite);
  });
}
// Storico: rapportini di un periodo (per data del rapportino) e quelli collegati agli interventi
// indicati, con ore e numero di foto. Solo cio' che RLS consente all'utente.
const CAMPI_STORICO = "id, intervento_id, autore_id, data, cliente, indirizzo, tipologia, attivita, materiali, note, esito, stato, completato_il, " +
  "rapportino_operai(operaio_id, dalle, alle), allegati(count)";
export async function storicoRapportini({ dal, al, interventi = [] }){
  let q = client.from("rapportini").select(CAMPI_STORICO);
  if(dal) q = q.gte("data", dal);
  if(al) q = q.lte("data", al);
  const delPeriodo = controlla(await q.order("data", { ascending: false }));
  const visti = new Set(delPeriodo.map(r=>r.id));
  let collegati = [];
  for(let i = 0; i < interventi.length; i += 100){            // a blocchi: URL non troppo lunghi
    const blocco = interventi.slice(i, i + 100);
    collegati = collegati.concat(controlla(await client.from("rapportini").select(CAMPI_STORICO).in("intervento_id", blocco)));
  }
  return delPeriodo.concat(collegati.filter(r=>!visti.has(r.id)));
}
// PDF della giornata: SOLO i rapportini completati (confermati dal server) di un giorno, con la firma;
// autore facoltativo (un operaio). Ordine: ora dell'intervento, poi completamento.
export async function rapportiniCompletatiDelGiorno(data, autore){
  return leggiConRipiego(async campi=>{
    let q = client.from("rapportini").select(campi(CAMPI_RAPPORTINO)).eq("data", data).eq("stato", "completato");
    if(autore) q = q.eq("autore_id", autore);
    return q.order("completato_il", { ascending: true });
  });
}
// rapportini completati di un periodo (date incluse), con firma: PDF del mese
export async function rapportiniCompletatiPeriodo(dal, al, autore){
  return leggiConRipiego(async campi=>{
    let q = client.from("rapportini").select(campi(CAMPI_RAPPORTINO)).gte("data", dal).lte("data", al).eq("stato", "completato");
    if(autore) q = q.eq("autore_id", autore);
    return q.order("data", { ascending: true }).order("completato_il", { ascending: true });
  });
}
export async function leggiRapportino(id){
  return leggiConRipiego(campi=>client.from("rapportini").select(campi(CAMPI_RAPPORTINO)).eq("id", id).maybeSingle());
}
// salvataggio atomico (testata + ore); risultato { esito: "ok" | "conflitto", rapportino, ore? (solo in conflitto) }
export async function salvaRapportino(rapportino, ore, completa){
  // lo stato dell'intervento lo ricalcola il database: dopo il salvataggio si rilegge
  try{ return controlla(await client.rpc("salva_rapportino", { p_rapportino: rapportino, p_ore: ore, p_completa: !!completa })); }
  finally{ dopoScrittura(); }
}
export async function riapriRapportino(id){
  try{ controlla(await client.from("rapportini").update({ stato: "bozza" }).eq("id", id)); }finally{ dopoScrittura(); }
}
// risultato: quanti rapportini ha eliminato il database (0 = non consentito da questo account: RLS).
// Prima i file delle foto nello Storage: la cancellazione del rapportino porta via i metadati, e la
// policy dello Storage (modifica_rapportino) e' la stessa della cancellazione del rapportino.
export async function eliminaRapportino(id){
  const percorsi = controlla(await client.from("allegati").select("percorso").eq("rapportino_id", id).not("percorso", "is", null)).map(a=>a.percorso);
  if(percorsi.length) await client.storage.from(BUCKET_FOTO).remove(percorsi);
  try{ return controlla(await client.from("rapportini").delete().eq("id", id).select("id")).length; }finally{ dopoScrittura(); }
}

// ---------------------------------------------------------------- allegati (foto)
// Le foto stanno nel bucket PRIVATO "allegati-rapportini" di Supabase Storage; nella tabella
// "allegati" solo i metadati. Righe vecchie con "contenuto" (base64) restano leggibili.
// Nessun URL viene salvato: i file si scaricano con la sessione dell'utente (policy Storage).
export const BUCKET_FOTO = "allegati-rapportini";
export async function elencoAllegati(rapportinoId){
  const r = await client.from("allegati")
    .select("id, tipo, nome, percorso, mime, dimensione, larghezza, altezza, impronta, contenuto")
    .eq("rapportino_id", rapportinoId).order("creato_il");
  // database senza la migrazione della Fase C: si leggono le foto nel formato precedente
  if(r.error && (r.error.code === "42703" || /column .* does not exist/i.test(r.error.message || ""))){
    return controlla(await client.from("allegati").select("id, tipo, nome, contenuto, larghezza, altezza").eq("rapportino_id", rapportinoId).order("creato_il"));
  }
  return controlla(r);
}
function erroreStorage(error){
  const m = ((error && (error.message || error.error)) || "") + " " + ((error && error.statusCode) || "");
  if(/Failed to fetch|NetworkError|network|Load failed|abort/i.test(m)) return "Nessuna connessione.";
  if(/exceeded the maximum|too large|413/i.test(m)) return "Foto troppo grande.";
  if(/mime type|invalid_mime|415/i.test(m)) return "Tipo di file non consentito.";
  if(/not found|404/i.test(m)) return "Foto non trovata.";
  if(/row-level|policy|403|Unauthorized|401|400/i.test(m)) return "Foto non accessibile o non autorizzata.";
  return "Errore dello Storage.";
}
// 1. carica il file; se c'e' gia' (nuovo tentativo dopo una risposta persa) va bene: il percorso
//    contiene l'id dell'allegato, quindi e' lo stesso file. Nessuna sovrascrittura (upsert: false).
export async function caricaFotoStorage(percorso, blob, mime){
  let res;
  try{ res = await client.storage.from(BUCKET_FOTO).upload(percorso, blob, { contentType: mime, upsert: false, cacheControl: "3600" }); }
  catch(e){ throw new Error(erroreStorage(e)); }
  if(res.error){
    if(/already exists|Duplicate|409/i.test((res.error.message || "") + " " + (res.error.statusCode || ""))) return "presente";
    throw new Error(erroreStorage(res.error));
  }
  return "caricata";
}
// 2. registra i metadati (il database verifica che il file esista e abbia la dimensione indicata)
export async function registraAllegato(meta){
  return controlla(await client.rpc("registra_allegato", { p_allegato: meta }));
}
// file di una foto (solo se autorizzati); null se manca
export async function scaricaFoto(percorso){
  let res;
  try{ res = await client.storage.from(BUCKET_FOTO).download(percorso); }
  catch(e){ throw new Error(erroreStorage(e)); }
  if(res.error) throw new Error(erroreStorage(res.error));
  return res.data;
}
export async function rimuoviFotoStorage(percorsi){
  const { error } = await client.storage.from(BUCKET_FOTO).remove(percorsi);
  if(error) throw new Error(erroreStorage(error));
}
// toglie la foto: prima i metadati (cosi' il rapportino non punta mai a un file mancante), poi il file
// (se il file non si riesce a togliere resta orfano nel bucket, senza riferimenti: vedi la documentazione)
export async function eliminaAllegato(a){
  const via = controlla(await client.from("allegati").delete().eq("id", a.id).select("id"));
  if(!via || !via.length) throw new Error("Foto non eliminabile da te.");
  if(a.percorso){ try{ await rimuoviFotoStorage([a.percorso]); }catch(e){} }
}

// minuti tra due orari "HH:MM"
export function minutiTra(dalle, alle){
  if(!dalle || !alle) return 0;
  const [a, b] = [dalle, alle].map(t=>{ const p = t.split(":"); return +p[0] * 60 + +p[1]; });
  return Math.max(0, b - a);
}
