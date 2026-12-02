// Assenze del personale (tabella "assenze", migrazione 20261202090000): letture e scritture con la
// sessione dell'utente. Chi vede e chi scrive lo decidono le policy RLS: ognuno le proprie, chi pianifica
// (amministratore, azienda) quelle di tutti. Serve la connessione (niente coda sul telefono).
import { client } from "../core/sessione.js";
import { emetti } from "../core/eventi.js";

function errore(e){
  const m = String((e && (e.message || e.details)) || "") + " " + String((e && e.code) || "");
  if(/PGRST205|42P01|does not exist|Could not find the table/i.test(m)) return new Error("Le assenze non sono ancora attive sul server.");
  if(/operai attivi/i.test(m)) return new Error("Le assenze si segnano solo per operai attivi.");
  if(/permission|policy|42501|row-level/i.test(m)) return new Error("Operazione non consentita: puoi segnare solo le tue assenze.");
  if(/JWT expired|PGRST301|PGRST303|invalid JWT/i.test(m)) return new Error("Sessione scaduta: accedi di nuovo.");
  if(/Failed to fetch|NetworkError|network|Load failed/i.test(m)) return new Error("Nessuna connessione: le assenze si segnano con la rete.");
  return new Error((e && e.message) || "Errore del server.");
}
const CAMPI = "id, operaio_id, data, tipo, dalle, alle, note";
const ora = t=>t ? String(t).slice(0, 5) : null;

// assenze del periodo (tutti quelli visibili, o solo di un operaio)
export async function elencoAssenze({ dal, al, operaio } = {}){
  let q = client.from("assenze").select(CAMPI);
  if(dal) q = q.gte("data", dal);
  if(al) q = q.lte("data", al);
  if(operaio) q = q.eq("operaio_id", operaio);
  const { data, error } = await q.order("data").limit(2000);
  if(error) throw errore(error);
  return (data || []).map(a=>({ ...a, dalle: ora(a.dalle), alle: ora(a.alle), note: a.note || "" }));
}

// salva le righe preparate (preparaAssenze) per un operaio. I giorni gia' segnati restano come sono
// (una sola assenza per persona e giorno): -> { inserite, gia: [iso] }
export async function segnaAssenze(operaio, righe){
  if(!righe.length) return { inserite: 0, gia: [] };
  const date = righe.map(r=>r.data);
  const esistenti = await elencoAssenze({ dal: date[0], al: date[date.length - 1], operaio });
  const occupati = new Set(esistenti.map(a=>a.data));
  const nuove = righe.filter(r=>!occupati.has(r.data)).map(r=>({ operaio_id: operaio, data: r.data, tipo: r.tipo, dalle: r.dalle, alle: r.alle, note: r.note || "" }));
  if(nuove.length){
    const { error } = await client.from("assenze").insert(nuove);
    if(error) throw errore(error);
  }
  emetti("assenze", { operaio });
  return { inserite: nuove.length, gia: date.filter(d=>occupati.has(d)) };
}

// elimina una o piu' assenze (es. un periodo di ferie): -> quante eliminate
export async function eliminaAssenze(ids){
  if(!ids.length) return 0;
  const { data, error } = await client.from("assenze").delete().in("id", ids).select("id");
  if(error) throw errore(error);
  emetti("assenze", {});
  return (data || []).length;
}
