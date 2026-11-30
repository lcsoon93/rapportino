// Bot Telegram dei rapportini (Edge Function "telegram"), senza rete e senza il progetto vero:
// Telegram, Groq (testo e trascrizione), database e sessione dell'utente sono finti.
// Esecuzione: node --experimental-strip-types --test tests/server/telegram.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { gestisci, segretoWebhook, type Dipendenze } from "../../supabase/functions/_shared/telegram-gestore.ts";
import {
  anteprima, applicaModifiche, bozzaVuota, collegaIntervento, cercaCliente, controlla, dataLavoro, dataPredefinita, datiSalvataggio, leggiPulsante, materialeNormale, risolviOre, validaRispostaAI,
} from "../../supabase/functions/_shared/telegram-logica.ts";

const TOKEN = "123456:TOKEN_FINTO_non_reale";
const SEGRETO = "segreto-webhook-di-prova-1234567890";
const UTENTE = "777000111";
const OGGI = "2026-11-28";
const LUCA = "11111111-1111-4111-8111-111111111111", MARIO = "22222222-2222-4222-8222-222222222222";
const ENV: Record<string, string> = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: SEGRETO, TELEGRAM_UTENTE_ID: UTENTE, TELEGRAM_PROFILO: "luca", GROQ_API_KEY: "gsk_finta" };
const CLIENTI = [
  { id: "c1", nome: "Mario Rossi", indirizzo: "Via Roma 1", telefono: "333", archiviato: false },
  { id: "c2", nome: "Mario Rossi", indirizzo: "Via Verdi 9", telefono: "", archiviato: false },
  { id: "c3", nome: "Condominio Aurora", indirizzo: "Via Aurora 5", telefono: "02", archiviato: false },
  { id: "c4", nome: "Bianchi Impianti Srl", indirizzo: "", telefono: "", archiviato: false },
];
const TECNICI = [{ id: LUCA, username: "luca", nome: "Luca Admin", attivo: true }, { id: MARIO, username: "mario", nome: "Mario Bianchi", attivo: true }];

// ---------------------------------------------------------------- database finto (sottoinsieme di PostgREST)
type Riga = Record<string, unknown>;
function tabelle() { return { telegram_aggiornamenti: [] as Riga[], telegram_bozze: [] as Riga[], profili: [{ id: LUCA, username: "Luca", attivo: true, ruolo: "admin" }] as Riga[], clienti: CLIENTI as Riga[] }; }
function dbFinto(t: Record<string, Riga[]>, opz: { erroreScrittura?: boolean; eliminaVieta?: boolean; vietaTabella?: string } = {}) {
  return {
    from(nome: string) {
      const filtri: ((r: Riga) => boolean)[] = [];
      let op = "select", valori: Riga | null = null, singolo = false, limite = 0;
      const q: Record<string, unknown> = {
        select: () => q, limit: (n: number) => { limite = n; return q; }, order: () => q,
        gte: (k: string, v: string) => { filtri.push((r) => String(r[k]) >= v); return q; },
        lte: (k: string, v: string) => { filtri.push((r) => String(r[k]) <= v); return q; },
        not: (k: string) => { filtri.push((r) => r[k] != null); return q; },
        in: (k: string, v: unknown[]) => { filtri.push((r) => v.map(String).includes(String(r[k]))); return q; },
        is: (k: string, v: unknown) => { filtri.push((r) => v === null ? r[k] == null : r[k] === v); return q; },
        insert: (v: Riga) => { op = "insert"; valori = v; return q; },
        update: (v: Riga) => { op = "update"; valori = v; return q; },
        delete: () => { op = "delete"; return q; },
        eq: (k: string, v: unknown) => { filtri.push((r) => String(r[k]) === String(v)); return q; },
        ilike: (k: string, v: string) => {
          const re = new RegExp("^" + v.replace(/\\(.)|%|[.*+?^${}()|[\]\\]/g, (m, e) => e !== undefined ? e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : m === "%" ? ".*" : "\\" + m) + "$", "i");
          filtri.push((r) => re.test(String(r[k]))); return q;
        },
        lt: (k: string, v: string) => { filtri.push((r) => String(r[k]) < v); return q; },
        or: (s: string) => {
          const parti = s.split(",").map((p) => { const [k, o, ...v] = p.split("."); return { k, o, v: v.join(".") }; });
          filtri.push((r) => parti.some((p) => p.o === "eq" ? String(r[p.k]) === p.v : String(r[p.k]) < p.v));
          return q;
        },
        maybeSingle: () => { singolo = true; return q; }, single: () => { singolo = true; return q; },
        then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve().then(() => {
          const righe = t[nome];
          if (!righe) return { data: null, error: { message: "tabella" } };
          const scelte = righe.filter((r) => filtri.every((f) => f(r)));
          if (op === "insert") {
            if (opz.erroreScrittura) return { data: null, error: { code: "XX000", message: "errore" } };
            const lista = (Array.isArray(valori) ? valori : [valori]) as Riga[];
            const uguale = (r: Riga, v: Riga) => nome === "telegram_aggiornamenti" ? r.update_id === v.update_id : nome === "telegram_bozze" ? r.chat_id === v.chat_id
              : nome === "intervento_operai" ? r.intervento_id === v.intervento_id && r.operaio_id === v.operaio_id : v.id != null && r.id === v.id;
            if (lista.some((v) => righe.some((r) => uguale(r, v)))) return { data: null, error: { code: "23505", message: "duplicate key" } };
            if (opz.vietaTabella === nome) return { data: null, error: { code: "42501", message: "new row violates row-level security policy" } };
            const nuove = lista.map((v) => nome.startsWith("telegram_") ? { stato: nome === "telegram_aggiornamenti" ? "in_corso" : "aperta", versione: 1, rapportino_id: crypto.randomUUID(),
              ricevuto_il: new Date().toISOString(), aggiornato_il: new Date().toISOString(), ...v } : { ...v });
            righe.push(...nuove);
            return { data: singolo ? nuove[0] : nuove, error: null };
          }
          if (op === "update") { scelte.forEach((r) => Object.assign(r, valori)); return { data: singolo ? scelte[0] ?? null : scelte, error: null }; }
          if (op === "delete") {
            if (opz.eliminaVieta) return { data: [], error: null };           // RLS: nessuna riga eliminabile
            t[nome] = righe.filter((r) => !scelte.includes(r)); return { data: scelte, error: null };
          }
          const out = limite ? scelte.slice(0, limite) : scelte;
          return { data: singolo ? out[0] ?? null : out, error: null };
        }).then(ok, ko),
      };
      return q;
    },
    rpc: async () => ({ data: null, error: null }),
  };
}

// ---------------------------------------------------------------- Telegram e Groq finti
type Ambiente = ReturnType<typeof ambiente>;
function ambiente(opz: { ai?: (msg: string, bozza: unknown) => unknown; aiErrore?: number; trascrizione?: string; salvaErrore?: boolean; erroreScrittura?: boolean;
  rapportini?: Riga[]; allegati?: Riga[]; eliminaVieta?: boolean; interventi?: Riga[]; ruolo?: string; vietaTabella?: string } = {}) {
  const t = tabelle();
  const inviati: { metodo: string; corpo: Record<string, unknown> }[] = [];
  const salvati: Record<string, unknown>[] = [];
  const log: Record<string, unknown>[] = [];
  const richiesteAI: unknown[] = [];
  let sessioniAperte = 0, sessioniChiuse = 0, webhook = "";
  const nomiAudio: string[] = [], domande: string[] = [];
  const sessDB: Record<string, Riga[]> = { clienti: CLIENTI as Riga[], rapportini: opz.rapportini || [], allegati: opz.allegati || [], interventi: opz.interventi || [], intervento_operai: [] };
  if (opz.ruolo) (t.profili[0] as Riga).ruolo = opz.ruolo;
  let notifiche = 0;
  (t as Record<string, Riga[]>).rapportini = sessDB.rapportini;          // service_role vede la stessa tabella
  const fotoRimosse: string[] = [];
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith("https://api.telegram.org/file/")) return new Response(new Uint8Array([79, 103, 103, 83, 1, 2, 3]), { status: 200 });
    if (u.startsWith("https://api.telegram.org/bot")) {
      const metodo = u.split("/").pop()!;
      const corpo = JSON.parse(String(init!.body));
      inviati.push({ metodo, corpo });
      const result = metodo === "getFile" ? { file_path: "voice/file_1.oga" } : metodo === "getMe" ? { username: "rapportino_bot" }
        : metodo === "getWebhookInfo" ? { url: webhook, pending_update_count: 0 } : { message_id: 1 };
      if (metodo === "setWebhook") webhook = corpo.url;
      return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
    }
    if (u.endsWith("/audio/transcriptions")) {
      const form = init!.body as FormData;
      const file = form.get("file") as File;
      nomiAudio.push(file.name + " " + file.type);
      richiesteAI.push({ audio: true, modello: form.get("model"), lingua: form.get("language") });
      return new Response(JSON.stringify({ text: opz.trascrizione ?? "" }), { status: 200 });
    }
    if (u.endsWith("/chat/completions")) {
      if (opz.aiErrore) return new Response(JSON.stringify({ error: { code: "x" } }), { status: opz.aiErrore });
      const corpo = JSON.parse(String(init!.body));
      if (/rispondi alla domanda/.test(corpo.messages[0].content)) {           // assistente dell'app (domande sui dati)
        domande.push(corpo.messages[1].content);
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ risposta: "Hai lavorato 3 ore da Condominio Aurora.", dati_usati: [], limiti: "" }) } }], usage: { total_tokens: 5 }, model: corpo.model }), { status: 200 });
      }
      const dati = JSON.parse(corpo.messages[1].content.replace(/^<dati>\n|\n<\/dati>$/g, ""));
      richiesteAI.push(dati);
      const r = opz.ai ? opz.ai(dati.messaggio, dati.bozza_attuale) : { modifiche: {} };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(r) } }], usage: { total_tokens: 10 }, model: corpo.model }), { status: 200 });
    }
    throw new Error("richiesta inattesa " + u);
  }) as typeof fetch;
  const d: Dipendenze = {
    env: (k) => ENV[k], admin: dbFinto(t, { erroreScrittura: opz.erroreScrittura }), fetchImpl, oggi: () => OGGI, log: (o) => log.push(o),
    sessione: async (id) => {
      assert.equal(id, LUCA, "sessione dell'utente collegato al bot");
      sessioniAperte++;
      const db = dbFinto(sessDB, { eliminaVieta: opz.eliminaVieta, vietaTabella: opz.vietaTabella });
      return {
        profiloId: id, chiudi: async () => { sessioniChiuse++; }, notifiche: async () => { notifiche++; },
        db: { from: db.from, rpc: async (f: string, a?: Record<string, unknown>) => {
          if (f === "operai_attivi") return { data: TECNICI, error: null };
          if (f === "salva_rapportino") {
            if (opz.salvaErrore) return { data: null, error: { code: "XX000", message: "errore interno" } };
            const id = (a!.p_rapportino as Riga).id;
            const gia = salvati.find((s) => (s.p_rapportino as Riga).id === id);
            if (gia) return { data: { esito: "conflitto", rapportino: { id } }, error: null };
            salvati.push(a!);
            sessDB.rapportini.push({ ...(a!.p_rapportino as Riga), stato: "completato", fuori_programma: false, autore_id: LUCA, rapportino_operai: a!.p_ore });
            return { data: { esito: "ok", rapportino: { id } }, error: null };
          }
          return { data: null, error: { message: "rpc" } };
        } },
      };
    },
  };
  d.rimuoviFoto = async (p) => { fotoRimosse.push(...p); };
  return { t, d, inviati, salvati, log, richiesteAI, sessioni: () => [sessioniAperte, sessioniChiuse], sessDB, fotoRimosse, nomiAudio, domande, notifiche: () => notifiche };
}
let prossimo = 1000;
const req = (corpo: unknown, segreto = SEGRETO) => new Request("https://x.supabase.co/functions/v1/telegram", {
  method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": segreto }, body: JSON.stringify(corpo) });
const daMe = { id: +UTENTE, is_bot: false, first_name: "Luca" };
const chatMia = { id: +UTENTE, type: "private" };
const testo = (t: string, extra: Record<string, unknown> = {}) => ({ update_id: ++prossimo, message: { message_id: prossimo, from: daMe, chat: chatMia, date: 1, text: t, ...extra } });
const vocale = (v: Record<string, unknown>) => ({ update_id: ++prossimo, message: { message_id: prossimo, from: daMe, chat: chatMia, date: 1, voice: { file_id: "F1", duration: 12, mime_type: "audio/ogg", file_size: 20000, ...v } } });
const tocco = (data: string) => ({ update_id: ++prossimo, callback_query: { id: "cb" + prossimo, from: daMe, data, message: { message_id: 5, chat: chatMia } } });
async function manda(a: Ambiente, u: unknown) { const r = await gestisci(req(u), a.d); assert.equal(r.status, 200); return a.inviati.filter((x) => x.metodo === "sendMessage").at(-1); }
const ultimo = (a: Ambiente) => String(a.inviati.filter((x) => x.metodo === "sendMessage").at(-1)?.corpo.text || "");
const pulsanti = (a: Ambiente) => ((a.inviati.filter((x) => x.metodo === "sendMessage").at(-1)?.corpo.reply_markup as { inline_keyboard?: { text: string; callback_data: string }[][] } | undefined)?.inline_keyboard || []).flat();
const bozza = (a: Ambiente) => a.t.telegram_bozze[0] as Riga & { dati: Record<string, unknown>; versione: number };
const LAVORO = { modifiche: { cliente: "Condominio Aurora", data: OGGI, attivita: "Sostituita la valvola della caldaia.", materiali: [{ a: "Raccordo 1/2", q: "2" }],
  ore: [{ tecnico: "", dalle: "08:00", alle: "11:00" }, { tecnico: "Mario", dalle: "08:00", alle: "10:30" }] } };

// ---------------------------------------------------------------- test
test("1. messaggio scritto: bozza con cliente, data, descrizione, ore e materiali; anteprima con pulsanti; nessun salvataggio", async () => {
  const a = ambiente({ ai: () => LAVORO });
  await manda(a, testo("Oggi al condominio Aurora sostituita valvola caldaia dalle 8 alle 11, con Mario fino alle 10:30, 2 raccordi da 1/2"));
  const t = ultimo(a);
  for (const s of ["Condominio Aurora (anagrafica)", "28/11/2026", "Sostituita la valvola", "Luca Admin 08:00–11:00", "Mario Bianchi 08:00–10:30", "totale 5 ore 30 min", "Raccordo 1/2 (2)", "Completato"])
    assert.ok(t.includes(s), "manca nell'anteprima: " + s + "\n" + t);
  assert.deepEqual(pulsanti(a).map((p) => p.callback_data), ["ok:1", "mod:1", "no:1"]);
  assert.equal(bozza(a).dati.cliente_id, "c3");
  assert.equal(a.salvati.length, 0, "nessun rapportino senza conferma");
  assert.deepEqual(a.sessioni(), [1, 1], "sessione chiusa");
  const ai = a.richiesteAI[0] as Record<string, unknown>;
  assert.equal(ai.oggi, OGGI);
  assert.deepEqual(ai.tecnici_dell_app, ["Luca Admin", "Mario Bianchi"]);
});

test("2. vocale: scaricato da Telegram, trascritto con Whisper (italiano), poi stessa estrazione del testo", async () => {
  const a = ambiente({ trascrizione: "Oggi da Bianchi Impianti, pulizia bruciatore", ai: (m) => (assert.equal(m, "Oggi da Bianchi Impianti, pulizia bruciatore"),
    { modifiche: { cliente: "Bianchi Impianti Srl", data: OGGI, attivita: "Pulizia del bruciatore." } }) });
  await manda(a, vocale({}));
  const msgs = a.inviati.filter((x) => x.metodo === "sendMessage").map((x) => String(x.corpo.text));
  assert.match(msgs[0], /Ho capito: «Oggi da Bianchi Impianti, pulizia bruciatore»/);
  assert.match(msgs[1], /Bianchi Impianti Srl \(anagrafica\)/);
  assert.deepEqual(a.richiesteAI[0], { audio: true, modello: "whisper-large-v3-turbo", lingua: "it" });
  assert.ok(a.inviati.some((x) => x.metodo === "getFile"));
  // limiti: troppo lungo, troppo grande, formato non ammesso -> nessuna trascrizione
  for (const [v, re] of [[{ duration: 400 }, /troppo lungo/], [{ file_size: 30 * 1024 * 1024 }, /troppo grande/], [{ mime_type: "video/mp4" }, /non supportato/]] as const) {
    const b = ambiente({ trascrizione: "x" });
    await manda(b, vocale(v));
    assert.match(ultimo(b), re);
    assert.equal(b.richiesteAI.length, 0);
  }
  const vuoto = ambiente({ trascrizione: "  " });
  await manda(vuoto, vocale({}));
  assert.match(ultimo(vuoto), /Non ho capito il vocale/);
});

test("3-4. cliente: riconosciuto, omonimi da scegliere (pulsante o numero), simile da confermare, non in anagrafica", async () => {
  const a = ambiente({ ai: () => ({ modifiche: { cliente: "mario rossi", data: OGGI, attivita: "Riparazione" } }) });
  await manda(a, testo("Oggi da Mario Rossi riparazione"));
  assert.match(ultimo(a), /Quale cliente\?/);
  assert.deepEqual(pulsanti(a).map((p) => p.callback_data), ["cli:0:1", "cli:1:1", "lib:1", "mod:1", "no:1"], "senza «Conferma» finché il cliente non è scelto");
  await manda(a, testo("2"));
  assert.equal(bozza(a).dati.cliente_id, "c2");
  assert.match(ultimo(a), /Mario Rossi \(anagrafica\)/);
  assert.ok(pulsanti(a).some((p) => p.callback_data === "ok:2"));

  const b = ambiente({ ai: () => ({ modifiche: { cliente: "Aurora", data: OGGI, attivita: "x" } }) });
  await manda(b, testo("lavoro all'Aurora"));
  assert.deepEqual(pulsanti(b).map((p) => p.callback_data).slice(0, 2), ["cli:0:1", "lib:1"]);
  await manda(b, tocco("cli:0:1"));
  assert.equal(bozza(b).dati.cliente_id, "c3");

  const c = ambiente({ ai: () => ({ modifiche: { cliente: "Pinco Pallino", data: OGGI, attivita: "x" } }) });
  await manda(c, testo("da Pinco Pallino"));
  assert.match(ultimo(c), /Pinco Pallino \(da confermare\)/);
  await manda(c, tocco("lib:1"));
  assert.match(ultimo(c), /Pinco Pallino \(non in anagrafica\)/);
  assert.equal(bozza(c).dati.cliente_id, null);
  assert.deepEqual(cercaCliente("Bianchi", CLIENTI).esito, "simili");
  assert.deepEqual(cercaCliente("  ", CLIENTI).esito, "vuoto");
});

test("5. dati mancanti: nessuna conferma possibile, elencati nell'anteprima; ore senza orario segnalate", async () => {
  const a = ambiente({ ai: () => ({ modifiche: { attivita: "Pulizia filtri", ore: [{ tecnico: "", durata_minuti: 120 }] } }) });
  await manda(a, testo("pulizia filtri, 2 ore"));
  const t = ultimo(a);
  assert.match(t, /Mancano:<\/b> cliente\./);
  assert.match(t, /Data:<\/b> 28\/11\/2026 <i>\(non detta: oggi\)<\/i>/, "data non detta: oggi, segnalato");
  assert.equal(bozza(a).dati.data_auto, true);
  assert.match(t, /indica anche l'ora di inizio/);
  assert.ok(!pulsanti(a).some((p) => p.callback_data.startsWith("ok:")));
  // conferma forzata (pulsante vecchio o costruito a mano): rifiutata
  await manda(a, tocco("ok:1"));
  assert.match(ultimo(a), /Non posso ancora creare il rapportino/);
  assert.equal(a.salvati.length, 0);
});

test("6. correzioni: ore, materiali, cliente e descrizione; dati non validi dell'AI scartati", async () => {
  let giro = 0;
  const a = ambiente({ ai: (_m, b) => {
    giro++;
    if (giro === 1) return LAVORO;
    assert.ok(b, "la bozza attuale arriva all'AI");
    if (giro === 2) return { modifiche: { ore: [{ tecnico: "", dalle: "09:00", alle: "12:00" }], materiali: [] } };
    if (giro === 3) return { modifiche: { cliente: "Bianchi Impianti Srl", attivita: "Sostituita la valvola e spurgato l'impianto." } };
    return { modifiche: { data: "2027-01-01", ore: [{ tecnico: "", dalle: "25:00", alle: "26:00" }], esito: "boh" } };
  } });
  await manda(a, testo("lavoro"));
  await manda(a, testo("no, ho fatto dalle 9 alle 12 da solo e togli i raccordi"));
  assert.match(ultimo(a), /Luca Admin 09:00–12:00 — totale 3 ore/);
  assert.match(ultimo(a), /Materiali:<\/b> nessuno/);
  assert.equal(bozza(a).versione, 2);
  await manda(a, testo("il cliente è Bianchi impianti, aggiungi che ho spurgato"));
  assert.equal(bozza(a).dati.cliente_id, "c4");
  assert.match(ultimo(a), /spurgato/);
  await manda(a, testo("domani alle 25"));
  const t = ultimo(a);
  assert.match(t, /la data è nel futuro/);
  assert.match(t, /Orario non valido/);
  assert.equal(bozza(a).dati.data, OGGI, "data non valida scartata, resta quella di prima");
  // riprende la bozza con /bozza
  await manda(a, testo("/bozza"));
  assert.match(ultimo(a), /Bianchi Impianti Srl/);
});

test("7. conferma: salva_rapportino con la sessione dell'utente, cliente collegato, completato; conferma ripetuta senza doppioni", async () => {
  const a = ambiente({ ai: () => LAVORO });
  await manda(a, testo("lavoro"));
  const idRapportino = bozza(a).rapportino_id;
  await manda(a, tocco("ok:1"));
  assert.match(ultimo(a), /Rapportino creato/);
  assert.match(ultimo(a), /nella scheda del cliente/);
  assert.equal(a.salvati.length, 1);
  const s = a.salvati[0] as Record<string, Record<string, unknown>>;
  assert.equal(s.p_rapportino.id, idRapportino);
  assert.equal(s.p_rapportino.cliente_id, "c3");
  assert.equal(s.p_rapportino.cliente, "Condominio Aurora");
  assert.equal(s.p_rapportino.indirizzo, "Via Aurora 5", "luogo dalla scheda se non detto");
  assert.equal(s.p_rapportino.esito, "Completato");
  assert.equal(s.p_completa, true);
  assert.deepEqual(s.p_ore, [{ operaio_id: LUCA, dalle: "08:00", alle: "11:00" }, { operaio_id: MARIO, dalle: "08:00", alle: "10:30" }]);
  assert.equal(a.t.telegram_bozze.length, 0, "bozza eliminata dopo il salvataggio");
  // pulsante premuto di nuovo (o aggiornamento ripetuto): niente doppioni
  await manda(a, tocco("ok:1"));
  assert.match(ultimo(a), /bozza non c'è più/);
  assert.equal(a.salvati.length, 1);
  // conferma interrotta dopo il salvataggio: rifatta con lo stesso id -> "conflitto" = gia' salvato
  const b = ambiente({ ai: () => LAVORO });
  await manda(b, testo("lavoro"));
  const riga = bozza(b);
  b.salvati.push(datiSalvataggio(riga.dati as never, String(riga.rapportino_id), []) as never);
  riga.stato = "salvataggio"; riga.aggiornato_il = "2026-11-28T00:00:00Z";       // bloccata da tempo
  await manda(b, tocco("ok:1"));
  assert.match(ultimo(b), /Rapportino creato/);
  assert.equal(b.salvati.length, 1);
});

test("8. annullamento: pulsante, comando e richiesta a parole; nessun rapportino", async () => {
  const a = ambiente({ ai: () => LAVORO });
  await manda(a, testo("lavoro"));
  await manda(a, tocco("no:1"));
  assert.match(ultimo(a), /Bozza annullata/);
  assert.equal(a.t.telegram_bozze.length, 0);
  await manda(a, testo("lavoro"));
  await manda(a, testo("/annulla"));
  assert.equal(a.t.telegram_bozze.length, 0);
  const b = ambiente({ ai: (m) => m === "lascia perdere, cancella" ? { modifiche: {}, annulla: true } : LAVORO });
  await manda(b, testo("lavoro"));
  await manda(b, testo("lascia perdere, cancella"));
  assert.match(ultimo(b), /Bozza annullata/);
  assert.equal(b.salvati.length + a.salvati.length, 0);
  // pulsante di un'anteprima superata: non conferma dati cambiati
  const c = ambiente({ ai: () => LAVORO });
  await manda(c, testo("lavoro"));
  await manda(c, testo("correzione"));
  await manda(c, tocco("ok:1"));
  assert.match(ultimo(c), /non è più attuale/);
  assert.equal(c.salvati.length, 0);
});

test("9. sicurezza: secret del webhook, mittente non autorizzato, gruppi, configurazione incompleta", async () => {
  const a = ambiente({ ai: () => LAVORO });
  assert.equal((await gestisci(req(testo("x"), "sbagliato"), a.d)).status, 401);
  assert.equal((await gestisci(new Request("https://x", { method: "POST", body: "{}" }), a.d)).status, 401);
  const estraneo = { update_id: ++prossimo, message: { message_id: 1, from: { id: 999, first_name: "X" }, chat: { id: 999, type: "private" }, text: "crea rapportino" } };
  assert.equal((await gestisci(req(estraneo), a.d)).status, 200);
  const gruppo = { update_id: ++prossimo, message: { message_id: 1, from: daMe, chat: { id: -5, type: "group" }, text: "lavoro" } };
  await gestisci(req(gruppo), a.d);
  const cbEstraneo = { update_id: ++prossimo, callback_query: { id: "z", from: { id: 999 }, data: "ok:1", message: { message_id: 1, chat: { id: 999, type: "private" } } } };
  await gestisci(req(cbEstraneo), a.d);
  assert.equal(a.inviati.length, 0, "nessuna risposta a chi non e' autorizzato");
  assert.equal(a.richiesteAI.length, 0);
  assert.equal(a.t.telegram_bozze.length, 0);
  assert.ok(a.log.some((l) => l.esito === "mittente_non_autorizzato"));
  const senza = ambiente();
  senza.d.env = (k) => k === "TELEGRAM_BOT_TOKEN" ? "" : ENV[k];
  assert.equal((await gestisci(req(testo("x")), senza.d)).status, 503, "senza token non accetta nulla");
  // secret non impostato: ricavato dal token (lo stesso usato da «Collega il bot»); quello sbagliato resta rifiutato
  const derivato = ambiente({ ai: () => LAVORO });
  derivato.d.env = (k) => k === "TELEGRAM_WEBHOOK_SECRET" ? undefined : ENV[k];
  const s1 = await segretoWebhook(TOKEN, "");
  assert.match(s1, /^[0-9a-f]{64}$/);
  assert.equal(s1, await segretoWebhook(TOKEN, ""), "sempre lo stesso");
  assert.notEqual(s1, await segretoWebhook(TOKEN + "x", ""));
  assert.equal((await gestisci(req(testo("x"), SEGRETO), derivato.d)).status, 401);
  assert.equal((await gestisci(req(testo("lavoro"), s1), derivato.d)).status, 200);
  assert.match(ultimo(derivato), /Bozza di rapportino/);
  assert.equal((await gestisci(new Request("https://x", { method: "GET" }), a.d)).status, 405);
  // nessun token o chiave nei log
  const tutto = JSON.stringify(a.log);
  assert.ok(!tutto.includes(TOKEN) && !tutto.includes("gsk_finta") && !tutto.includes(UTENTE));
});

test("10. aggiornamento duplicato: elaborato una sola volta; rielaborato solo se il primo si e' interrotto", async () => {
  const a = ambiente({ ai: () => LAVORO });
  const u = testo("lavoro");
  await manda(a, u);
  const prima = a.inviati.length;
  await gestisci(req(u), a.d);
  assert.equal(a.inviati.length, prima, "duplicato ignorato");
  assert.equal(a.richiesteAI.length, 1);
  const t = tocco("ok:1");
  await gestisci(req(t), a.d); await gestisci(req(t), a.d);
  assert.equal(a.salvati.length, 1);
  // elaborazione interrotta (rimasta "in_corso" da piu' di 2 minuti): rielaborata
  const b = ambiente({ ai: () => LAVORO });
  const v = testo("lavoro");
  b.t.telegram_aggiornamenti.push({ update_id: v.update_id, stato: "in_corso", aggiornato_il: "2026-11-27T10:00:00Z", ricevuto_il: "2026-11-27T10:00:00Z" });
  await manda(b, v);
  assert.match(ultimo(b), /Bozza di rapportino/);
});

test("11. errore AI: messaggio chiaro, bozza invariata, nessun dettaglio tecnico", async () => {
  const a = ambiente({ ai: () => LAVORO });
  await manda(a, testo("lavoro"));
  const prima = JSON.stringify(bozza(a));
  const errAI = ambiente({ aiErrore: 503 });
  errAI.t.telegram_bozze.push(...a.t.telegram_bozze);
  await manda(errAI, testo("correggi le ore"));
  assert.match(ultimo(errAI), /Servizio AI momentaneamente non disponibile\. La bozza non è cambiata/);
  assert.equal(JSON.stringify(errAI.t.telegram_bozze[0]), prima);
  assert.ok(errAI.log.some((l) => l.esito === "ai_non_disponibile"));
  const limite = ambiente({ aiErrore: 429 });
  await manda(limite, testo("x"));
  assert.match(ultimo(limite), /Troppe richieste/);
  // risposta senza i campi attesi -> nessuna modifica inventata
  const vuota = ambiente({ ai: () => ({ qualcosa: 1 }) });
  await manda(vuota, testo("ciao"));
  assert.match(ultimo(vuota), /Non ho trovato dati di un lavoro/);
  assert.equal(vuota.t.telegram_bozze.length, 0);
});

test("12. errore del database: al salvataggio la bozza resta (niente persa) e si puo' riconfermare; errore sulla bozza segnalato", async () => {
  const a = ambiente({ ai: () => LAVORO, salvaErrore: true });
  await manda(a, testo("lavoro"));
  await manda(a, tocco("ok:1"));
  assert.match(ultimo(a), /Rapportino NON creato: errore del database/);
  assert.equal(bozza(a).stato, "aperta", "bozza conservata e di nuovo confermabile");
  assert.ok(pulsanti(a).some((p) => p.callback_data === "ok:1"));
  const b = ambiente({ ai: () => LAVORO, erroreScrittura: true });
  const r = await gestisci(req(testo("lavoro")), b.d);
  assert.equal(r.status, 500, "aggiornamento non registrato: Telegram lo rimandera'");
});

test("13. dati per l'app: stessi campi e regole della RPC salva_rapportino; logica pura", () => {
  const b = { ...bozzaVuota(), cliente: "Condominio Aurora", cliente_id: "c3", cliente_stato: "confermato" as const, data: OGGI, attivita: " Lavoro ",
    ore: [{ tecnico: "mario", dalle: "", alle: "12:00", durata: 90 }] };
  const c = controlla(b, TECNICI, LUCA);
  assert.equal(c.pronto, true);
  assert.deepEqual(c.righe, [{ operaio_id: MARIO, nome: "Mario Bianchi", dalle: "10:30", alle: "12:00" }]);
  const d = datiSalvataggio(b, "id-1", c.righe);
  assert.deepEqual(Object.keys(d.p_rapportino).sort(), ["attivita", "cliente", "cliente_id", "data", "esito", "firma", "firmatario", "id", "indirizzo", "intervento_id", "materiali", "note", "telefono", "tipologia"]);
  assert.equal(d.p_rapportino.attivita, "Lavoro");
  assert.deepEqual(risolviOre([{ tecnico: "Sconosciuto", dalle: "08:00", alle: "09:00", durata: 0 }], TECNICI, LUCA).bloccanti.length, 1);
  assert.deepEqual(risolviOre([{ tecnico: "", dalle: "10:00", alle: "09:00", durata: 0 }], TECNICI, LUCA).bloccanti.length, 1);
  assert.equal(risolviOre([{ tecnico: "", dalle: "08:00", alle: "09:00", durata: 0 }, { tecnico: "luca", dalle: "10:00", alle: "11:00", durata: 0 }], TECNICI, LUCA).bloccanti.length, 1, "un intervallo per tecnico");
  assert.deepEqual(dataLavoro("2026-02-30", OGGI).problema, "data non valida");
  assert.deepEqual(dataLavoro("2024-01-01", OGGI).problema, "la data è più vecchia di due anni");
  assert.deepEqual(leggiPulsante("cli:2:7"), { azione: "cli", indice: 2, versione: 7 });
  assert.equal(leggiPulsante("ok:abc"), null);
  assert.equal(leggiPulsante("cli:7"), null);
  const v = validaRispostaAI({ modifiche: { cliente: "<b>X</b>", materiali: [{ a: "Tubo", q: 3 }, { a: "" }], esito: "da ultimare", sconosciuto: 1 } }, OGGI);
  assert.deepEqual(v.modifiche, { cliente: "<b>X</b>", materiali: [{ a: "Tubo", q: "3" }], esito: "Da ultimare" });
  const ant = anteprima({ ...bozzaVuota(), cliente: "<b>X</b>", note: "a & b" }, 1, TECNICI, LUCA).testo;
  assert.ok(ant.includes("&lt;b&gt;X&lt;/b&gt;") && ant.includes("a &amp; b"), "testo dell'utente scappato nell'HTML");
});

test("collegamento dall'app: solo l'amministratore; webhook con l'indirizzo della funzione e il secret ricavato", async () => {
  const a = ambiente();
  const env = { ...ENV, SUPABASE_URL: "https://progetto.supabase.co" } as Record<string, string>;
  delete env.TELEGRAM_WEBHOOK_SECRET;
  a.d.env = (k) => env[k];
  const daApp = (corpo: unknown) => new Request("https://x/functions/v1/telegram", { method: "POST", headers: { Authorization: "Bearer jwt", "content-type": "application/json" }, body: JSON.stringify(corpo) });
  a.d.chiamante = async () => ({ profilo: { id: MARIO, ruolo: "worker", attivo: true } });
  assert.equal((await gestisci(daApp({ azione: "collega" }), a.d)).status, 403, "operaio: no");
  a.d.chiamante = async () => null;
  assert.equal((await gestisci(daApp({ azione: "collega" }), a.d)).status, 403, "senza sessione valida: no");
  assert.equal(a.inviati.length, 0);
  a.d.chiamante = async () => ({ profilo: { id: LUCA, ruolo: "admin", attivo: true } });
  let r = await (await gestisci(daApp({ azione: "stato" }), a.d)).json();
  assert.deepEqual([r.bot, r.collegato, r.configurato], ["@rapportino_bot", false, true]);
  r = await (await gestisci(daApp({ azione: "collega" }), a.d)).json();
  assert.equal(r.collegato, true);
  const set = a.inviati.find((x) => x.metodo === "setWebhook")!.corpo;
  assert.equal(set.url, "https://progetto.supabase.co/functions/v1/telegram");
  assert.equal(set.secret_token, await segretoWebhook(TOKEN, ""));
  assert.equal(set.max_connections, 1);
  assert.deepEqual(set.allowed_updates, ["message", "callback_query"]);
  assert.ok(!JSON.stringify(r).includes(TOKEN) && !JSON.stringify(r).includes(String(set.secret_token)), "token e secret mai restituiti all'app");
  // secret mancanti: nessun collegamento, elenco di cosa manca
  const b = ambiente();
  b.d.env = (k) => k === "TELEGRAM_UTENTE_ID" ? undefined : env[k];
  b.d.chiamante = a.d.chiamante;
  r = await (await gestisci(daApp({ azione: "collega" }), b.d)).json();
  assert.deepEqual(r.mancano, ["TELEGRAM_UTENTE_ID"]);
  assert.ok(!b.inviati.some((x) => x.metodo === "setWebhook"));
});

test("profilo del bot: username senza distinzione di maiuscole e senza virgolette (come il login)", async () => {
  for (const valore of ["luca", "LUCA", "\"luca\"", " Luca "]) {
    const a = ambiente({ ai: () => LAVORO });
    a.d.env = (k) => k === "TELEGRAM_PROFILO" ? valore : ENV[k];
    await manda(a, testo("lavoro"));
    assert.match(ultimo(a), /Bozza di rapportino/, "profilo non trovato con " + valore);
  }
  const b = ambiente();
  b.d.env = (k) => k === "TELEGRAM_PROFILO" ? "mario_rossi" : ENV[k];
  await manda(b, testo("lavoro"));
  assert.match(ultimo(b), /non è collegato a un utente attivo/);
});

// ---------------------------------------------------------------- elenco ed eliminazione
const R1 = "aaaaaaaa-0000-4000-8000-000000000001", R2 = "aaaaaaaa-0000-4000-8000-000000000002", R3 = "aaaaaaaa-0000-4000-8000-000000000003";
const RAPPORTINI = () => [
  { id: R1, data: "2026-11-28", cliente: "Condominio Aurora", stato: "completato", esito: "Completato", attivita: "Valvola <sostituita>", autore_id: LUCA,
    rapportino_operai: [{ dalle: "08:00:00", alle: "11:00:00" }] },
  { id: R2, data: "2026-11-27", cliente: "Mario Rossi", stato: "bozza", esito: "Completato", attivita: "Da finire", autore_id: LUCA, rapportino_operai: [] },
  { id: R3, data: "2026-10-02", cliente: "Bianchi Impianti Srl", stato: "completato", esito: "Da ultimare", attivita: "Perdita", autore_id: MARIO, rapportino_operai: [] },
];
test("elenco: /rapportini, oggi/ieri/settimana/mese, cliente, a parole; nessuna AI e nessuna bozza toccata", async () => {
  const a = ambiente({ rapportini: RAPPORTINI() });
  await manda(a, testo("/rapportini"));
  let t = ultimo(a);
  assert.match(t, /Ultimi rapportini/);
  assert.match(t, /1\. <b>28\/11\/2026<\/b> — Condominio Aurora · completato · 3 ore/);
  assert.match(t, /Valvola &lt;sostituita&gt;/, "testo scappato");
  assert.match(t, /Mario Rossi · bozza/);
  assert.match(t, /Bianchi Impianti Srl · da ultimare/);
  assert.deepEqual(pulsanti(a).map((p) => p.callback_data), ["del:" + R1, "del:" + R2, "del:" + R3]);
  await manda(a, testo("/rapportini oggi"));
  assert.match(ultimo(a), /Rapportini di oggi/);
  assert.equal(pulsanti(a).length, 1);
  await manda(a, testo("/rapportini settimana"));
  assert.equal(pulsanti(a).length, 2);
  await manda(a, testo("lista rapportini rossi"));
  assert.match(ultimo(a), /Rapportini di «rossi»/);
  assert.deepEqual(pulsanti(a).map((p) => p.callback_data), ["del:" + R2]);
  await manda(a, testo("/rapportini Pinco"));
  assert.match(ultimo(a), /Nessun rapportino trovato/);
  assert.equal(a.richiesteAI.length, 0);
  assert.equal(a.t.telegram_bozze.length, 0);
});

test("eliminazione: solo dopo conferma esplicita; foto tolte; «No» non elimina; permesso negato dal database", async () => {
  const a = ambiente({ rapportini: RAPPORTINI(), allegati: [{ rapportino_id: R1, percorso: R1 + "/f1.jpg" }, { rapportino_id: R2, percorso: R2 + "/f2.jpg" }] });
  await manda(a, tocco("del:" + R1));
  assert.match(ultimo(a), /Eliminare definitivamente questo rapportino\?/);
  assert.deepEqual(pulsanti(a).map((p) => p.callback_data), ["dok:" + R1, "dno"]);
  assert.equal(a.sessDB.rapportini.length, 3, "il primo tocco non elimina");
  await manda(a, tocco("dno"));
  assert.match(ultimo(a), /non ho eliminato nulla/);
  assert.equal(a.sessDB.rapportini.length, 3);
  await manda(a, tocco("dok:" + R1));
  assert.match(ultimo(a), /Rapportino eliminato: Condominio Aurora — 28\/11\/2026/);
  assert.deepEqual(a.sessDB.rapportini.map((r) => r.id), [R2, R3]);
  assert.deepEqual(a.fotoRimosse, [R1 + "/f1.jpg"], "solo le foto di quel rapportino");
  await manda(a, tocco("dok:" + R1));
  assert.match(ultimo(a), /non trovato/);
  // RLS nega l'eliminazione: niente foto tolte, messaggio chiaro
  const b = ambiente({ rapportini: RAPPORTINI(), allegati: [{ rapportino_id: R3, percorso: R3 + "/f.jpg" }], eliminaVieta: true });
  await manda(b, tocco("dok:" + R3));
  assert.match(ultimo(b), /NON eliminato: il tuo utente non ha il permesso/);
  assert.equal(b.fotoRimosse.length, 0);
  assert.equal(b.sessDB.rapportini.length, 3);
  // pulsanti non validi o di un estraneo: ignorati
  const c = ambiente({ rapportini: RAPPORTINI() });
  await manda(c, tocco("dok:non-un-id"));
  const cbEstraneo = { update_id: ++prossimo, callback_query: { id: "z", from: { id: 999 }, data: "dok:" + R1, message: { message_id: 1, chat: { id: 999, type: "private" } } } };
  await gestisci(req(cbEstraneo), c.d);
  assert.equal(c.sessDB.rapportini.length, 3);
  assert.ok(!c.inviati.some((x) => x.metodo === "sendMessage"));
});

// ---------------------------------------------------------------- interventi programmati e fuori programma
const I1 = "bbbbbbbb-0000-4000-8000-000000000001", I2 = "bbbbbbbb-0000-4000-8000-000000000002", I3 = "bbbbbbbb-0000-4000-8000-000000000003",
  I4 = "bbbbbbbb-0000-4000-8000-000000000004", I5 = "bbbbbbbb-0000-4000-8000-000000000005";
const INTERVENTI = () => [
  { id: I1, data: OGGI, ora: "09:00:00", cliente: "Condominio Aurora", cliente_id: "c3", indirizzo: "Via Aurora 5", telefono: "02", descrizione: "Controllo caldaia",
    tipologia: "Manutenzione", stato: "pianificato", priorita: "normale", intervento_operai: [{ operaio_id: LUCA, rimosso_il: null }], rapportini: [] },
  { id: I2, data: "2026-11-29", ora: null, cliente: "Mario Rossi", cliente_id: "c1", indirizzo: "Via Roma 1", telefono: "", descrizione: "Perdita",
    tipologia: "", stato: "pianificato", priorita: "urgente", intervento_operai: [{ operaio_id: MARIO, rimosso_il: null }], rapportini: [] },
  { id: I3, data: "2026-11-25", ora: null, cliente: "Bianchi Impianti Srl", cliente_id: "c4", stato: "in_corso", intervento_operai: [{ operaio_id: LUCA }],
    rapportini: [{ id: "r-x", autore_id: LUCA, stato: "bozza" }] },
  { id: I4, data: "2026-11-27", cliente: "Fatto Srl", stato: "in_corso", intervento_operai: [{ operaio_id: LUCA }], rapportini: [{ id: "r-y", autore_id: LUCA, stato: "completato" }] },
  { id: I5, data: OGGI, cliente: "Chiuso Srl", stato: "completato", intervento_operai: [{ operaio_id: LUCA }], rapportini: [] },
];
test("interventi: /interventi elenca quelli da fare (no completati), con assegnazione e rapportini gia' presenti", async () => {
  const a = ambiente({ interventi: INTERVENTI() });
  await manda(a, testo("/interventi"));
  const t = ultimo(a);
  assert.match(t, /Interventi programmati da compilare/);
  assert.match(t, /28\/11\/2026 09:00<\/b> — Condominio Aurora/);
  assert.match(t, /Mario Rossi · <b>urgente<\/b> · non assegnato a te/);
  assert.match(t, /Bianchi Impianti Srl · bozza nell'app/);
  assert.match(t, /Fatto Srl · già compilato/);
  assert.ok(!t.includes("Chiuso Srl"), "completati esclusi");
  assert.ok(pulsanti(a).every((p) => p.callback_data.startsWith("int:")));
  await manda(a, testo("/interventi oggi"));
  assert.equal(pulsanti(a).length, 1);
  await manda(a, testo("lista interventi"));
  assert.match(ultimo(a), /da compilare/);
  assert.equal(a.richiesteAI.length, 0);
});

test("compila un intervento: bozza collegata (cliente dell'intervento, non modificabile), salvato con intervento_id, MAI fuori programma o imprevisto", async () => {
  let giro = 0;
  const a = ambiente({ interventi: INTERVENTI(), ai: () => (++giro, { modifiche: { cliente: "Altro Cliente", attivita: "Sostituita la valvola.", ore: [{ tecnico: "", dalle: "09:00", alle: "11:00" }] } }) });
  await manda(a, tocco("int:" + I1));
  let t = ultimo(a);
  assert.match(t, /Rapportino dell'intervento di <b>Condominio Aurora<\/b>/);
  assert.match(t, /Tipo:<\/b> intervento programmato — 28\/11\/2026 09:00 · Controllo caldaia/);
  assert.match(t, /Condominio Aurora \(anagrafica\)/);
  assert.match(t, /Mancano:<\/b> descrizione del lavoro/);
  assert.equal(bozza(a).dati.intervento_id, I1);
  await manda(a, testo("ho sostituito la valvola dalle 9 alle 11"));
  t = ultimo(a);
  assert.match(t, /Condominio Aurora/, "il cliente resta quello dell'intervento");
  assert.ok(!t.includes("Altro Cliente"));
  await manda(a, tocco("ok:2"));
  assert.match(ultimo(a), /Rapportino creato<\/b> \(intervento programmato\)/);
  const s = a.salvati[0] as Record<string, Record<string, unknown>>;
  assert.equal(s.p_rapportino.intervento_id, I1);
  assert.equal(s.p_rapportino.cliente_id, "c3");
  assert.equal(a.sessDB.rapportini[0].fuori_programma, false, "collegato all'intervento: né imprevisto né fuori programma");
});

test("lavoro nuovo (senza intervento): salvato come fuori programma", async () => {
  const a = ambiente({ ai: () => LAVORO });
  await manda(a, testo("lavoro non in agenda"));
  assert.match(ultimo(a), /Tipo:<\/b> lavoro fuori programma/);
  await manda(a, tocco("ok:1"));
  assert.match(ultimo(a), /Rapportino creato<\/b> \(fuori programma\)/);
  const r = a.sessDB.rapportini.find((x) => x.id === (a.salvati[0] as Record<string, Record<string, unknown>>).p_rapportino.id)!;
  assert.equal(r.intervento_id, null);
  assert.equal(r.fuori_programma, true);
});

test("interventi: gia' compilato, bozza nell'app, non assegnato (operaio), bozza del bot in corso -> nessuna nuova bozza", async () => {
  const a = ambiente({ interventi: INTERVENTI() });
  await manda(a, tocco("int:" + I4));
  assert.match(ultimo(a), /già completato il rapportino/);
  await manda(a, tocco("int:" + I3));
  assert.match(ultimo(a), /bozza di rapportino nell'app/);
  await manda(a, tocco("int:" + I5));
  assert.match(ultimo(a), /già completato: non c'è niente da compilare/);
  assert.equal(a.t.telegram_bozze.length, 0);
  // amministratore non assegnato: puo' compilare (come nell'app)
  await manda(a, tocco("int:" + I2));
  assert.equal(bozza(a).dati.intervento_id, I2);
  assert.equal(bozza(a).dati.data, OGGI, "intervento futuro compilato oggi: data di oggi");
  // un'altra scelta con la bozza in corso: rifiutata, la bozza resta
  await manda(a, tocco("int:" + I1));
  assert.match(ultimo(a), /Hai già una bozza in corso/);
  assert.equal(bozza(a).dati.intervento_id, I2);
  // operaio non assegnato: rifiutato
  const b = ambiente({ interventi: INTERVENTI() });
  b.t.profili[0].ruolo = "worker";
  await manda(b, tocco("int:" + I2));
  assert.match(ultimo(b), /Non sei assegnato a questo intervento/);
  assert.equal(b.t.telegram_bozze.length, 0);
});

test("menu dei comandi: registrato con /start (questa chat) e con «Collega il bot»", async () => {
  const a = ambiente();
  await manda(a, testo("/start"));
  const cmd = a.inviati.find((x) => x.metodo === "setMyCommands")!.corpo;
  assert.deepEqual((cmd.commands as { command: string }[]).map((c) => c.command), ["programma", "interventi", "rapportini", "bozza", "annulla", "aiuto"]);
  assert.ok((cmd.commands as { command: string }[]).every((c) => /^[a-z0-9_]{1,32}$/.test(c.command)));
  assert.deepEqual(cmd.scope, { type: "chat", chat_id: +UTENTE });
  assert.deepEqual(a.inviati.find((x) => x.metodo === "setChatMenuButton")!.corpo, { chat_id: +UTENTE, menu_button: { type: "commands" } });
  assert.match(ultimo(a), /pulsante <b>Menu<\/b>/);
  // /aiuto: solo il testo, senza registrare di nuovo
  const b = ambiente();
  await manda(b, testo("/aiuto"));
  assert.ok(!b.inviati.some((x) => x.metodo === "setMyCommands"));
  // dall'app («Collega il bot»): per tutte le chat private
  const c = ambiente();
  const env = { ...ENV, SUPABASE_URL: "https://progetto.supabase.co" } as Record<string, string>;
  c.d.env = (k) => env[k];
  c.d.chiamante = async () => ({ profilo: { id: LUCA, ruolo: "admin", attivo: true } });
  await gestisci(new Request("https://x/functions/v1/telegram", { method: "POST", headers: { Authorization: "Bearer jwt" }, body: JSON.stringify({ azione: "collega" }) }), c.d);
  assert.deepEqual(c.inviati.find((x) => x.metodo === "setMyCommands")!.corpo.scope, { type: "all_private_chats" });
  assert.ok(c.inviati.some((x) => x.metodo === "setChatMenuButton"));
});

test("vocale Telegram (.oga): inviato a Groq come .ogg (formato accettato), stesso contenuto", async () => {
  const a = ambiente({ trascrizione: "prova", ai: () => ({ modifiche: {}, fuori_tema: true }) });
  await manda(a, vocale({}));
  assert.deepEqual(a.nomiAudio, ["vocale.ogg audio/ogg"]);
});

test("domande sui dati: risponde l'assistente dell'app con i dati letti dall'utente; la bozza non cambia", async () => {
  const a = ambiente({ rapportini: RAPPORTINI(), ai: (m) => m.startsWith("quante") ? { modifiche: {}, domanda: { testo: "Quante ore ho fatto questa settimana?", dal: "2026-11-23", al: "2026-11-28" } } : LAVORO });
  await manda(a, testo("lavoro"));
  const prima = JSON.stringify(bozza(a));
  await manda(a, testo("quante ore ho fatto questa settimana?"));
  const t = ultimo(a);
  assert.match(t, /💬 Hai lavorato 3 ore da Condominio Aurora\./);
  assert.match(t, /Dati dal 23\/11\/2026 – 28\/11\/2026/);
  assert.match(t, /La bozza in corso è ancora aperta/);
  assert.equal(JSON.stringify(bozza(a)), prima, "bozza invariata");
  assert.match(a.domande[0], /Condominio Aurora/, "dati del periodo passati all'assistente");
  assert.ok(!a.domande[0].includes("Bianchi Impianti"), "rapportino fuori periodo escluso (2026-10-02)");
  // periodo senza dati: risposta senza chiamare il modello
  const b = ambiente({ ai: () => ({ modifiche: {}, domanda: { testo: "Interventi di gennaio?", dal: "2026-01-01", al: "2026-01-31" } }) });
  await manda(b, testo("interventi di gennaio?"));
  assert.match(ultimo(b), /non ci sono interventi o rapportini/);
  assert.equal(b.domande.length, 0);
  // periodo non valido o futuro: corretto (al massimo oggi, 90 giorni predefiniti)
  const c = ambiente({ rapportini: RAPPORTINI(), ai: () => ({ modifiche: {}, domanda: { testo: "riepilogo", dal: "", al: "2030-01-01" } }) });
  await manda(c, testo("riepilogo"));
  assert.match(ultimo(c), /Dati dal 30\/08\/2026 – 28\/11\/2026/);
});

test("«come funziona?»: spiegazione del bot", async () => {
  const a = ambiente({ ai: () => ({ modifiche: {}, aiuto: true }) });
  await manda(a, testo("cosa sai fare?"));
  assert.match(ultimo(a), /Rapportini da Telegram/);
});

test("materiali: metri nella quantità («4 mt»), sezione dei cavi in mmq, nessun numero inventato", () => {
  assert.deepEqual(materialeNormale("cavo 3x1,5 4 metri", "1"), { a: "cavo 3x1,5 mmq", q: "4 mt" });
  assert.deepEqual(materialeNormale("cavo UTP Cat 6 5 metri", "1"), { a: "cavo UTP Cat 6", q: "5 mt" });
  assert.deepEqual(materialeNormale("4 metri di cavo 3x1,5", ""), { a: "cavo 3x1,5 mmq", q: "4 mt" });
  assert.deepEqual(materialeNormale("cavo 3x1,5 mmq", "4 metri"), { a: "cavo 3x1,5 mmq", q: "4 mt" });
  assert.deepEqual(materialeNormale("cavo 3G2,5", "2,5m"), { a: "cavo 3G2,5", q: "2,5 mt" });
  assert.deepEqual(materialeNormale("staffa a parete per TV 60 pollici", "1"), { a: "staffa a parete per TV 60 pollici", q: "1" });
  assert.deepEqual(materialeNormale("tubo corrugato 20 mm", "3"), { a: "tubo corrugato 20 mm", q: "3" });
  assert.deepEqual(materialeNormale("presa volante", ""), { a: "presa volante", q: "" });
  // quantità diversa da 1 già detta: la descrizione resta com'è
  assert.deepEqual(materialeNormale("rotolo cavo 100 m", "2"), { a: "rotolo cavo 100 m", q: "2" });
  const r = validaRispostaAI({ modifiche: { materiali: [{ a: "cavo 3x1,5 4 metri", q: "1" }] } }, "2026-11-28");
  assert.deepEqual(r.modifiche.materiali, [{ a: "cavo 3x1,5 mmq", q: "4 mt" }]);
});

// ---------------------------------------------------------------- intervento affidato riconosciuto dal cliente
test("intervento affidato: detto il cliente, il bot completa quell'intervento (non un fuori programma)", async () => {
  const a = ambiente({ interventi: INTERVENTI(), ai: () => LAVORO });
  await manda(a, testo("oggi al condominio aurora ho sostituito la valvola"));
  const t = ultimo(a);
  assert.match(t, /Condominio Aurora<\/b> ha un intervento affidato a te: compilo quello/);
  assert.match(t, /Tipo:<\/b> intervento programmato — 28\/11\/2026 09:00 · Controllo caldaia <i>\(affidato a te\)<\/i>/);
  assert.equal(bozza(a).dati.intervento_id, I1);
  assert.equal(bozza(a).dati.attivita, "Sostituita la valvola della caldaia.", "quanto detto resta");
  assert.ok(pulsanti(a).some((p) => p.callback_data === "fp:1"));
  await manda(a, tocco("ok:1"));
  assert.match(ultimo(a), /Rapportino creato<\/b> \(intervento programmato\)/);
  const s = a.salvati[0] as Record<string, Record<string, unknown>>;
  assert.equal(s.p_rapportino.intervento_id, I1);
  assert.equal(a.sessDB.rapportini[0].fuori_programma, false);
});

test("intervento affidato: «Non è questo» -> fuori programma e non viene riproposto; cliente diverso scollega", async () => {
  const a = ambiente({ interventi: INTERVENTI(), ai: (m) => m.includes("bianchi") ? { modifiche: { cliente: "Bianchi Impianti Srl" } } : m.includes("ore") ? { modifiche: { ore: [{ tecnico: "", dalle: "08:00", alle: "10:00" }] } } : LAVORO });
  await manda(a, testo("lavoro al condominio aurora"));
  assert.equal(bozza(a).dati.intervento_id, I1);
  await manda(a, tocco("fp:1"));
  assert.match(ultimo(a), /lavoro <b>fuori programma<\/b>/);
  assert.match(ultimo(a), /Tipo:<\/b> lavoro fuori programma/);
  assert.equal(bozza(a).dati.intervento_id, null);
  await manda(a, testo("le ore dalle 8 alle 10"));
  assert.equal(bozza(a).dati.intervento_id, null, "scartato: non si ricollega");
  await manda(a, tocco("ok:3"));
  const s = a.salvati[0] as Record<string, Record<string, unknown>>;
  assert.equal(s.p_rapportino.intervento_id, null);
  assert.equal(a.sessDB.rapportini[0].fuori_programma, true);

  // collegato in automatico e poi il tecnico dice un altro cliente: collegamento tolto
  const b = ambiente({ interventi: INTERVENTI(), ai: (m) => m.includes("bianchi") ? { modifiche: { cliente: "Bianchi Impianti Srl" } } : LAVORO });
  await manda(b, testo("lavoro al condominio aurora"));
  assert.equal(bozza(b).dati.intervento_id, I1);
  await manda(b, testo("no il cliente è bianchi"));
  assert.equal(bozza(b).dati.intervento_id, null);
  assert.equal(bozza(b).dati.cliente, "Bianchi Impianti Srl");
  assert.equal(bozza(b).dati.indirizzo, "", "l'indirizzo dell'intervento non resta sul cliente nuovo");
  // Bianchi ha un intervento ma con una bozza gia' nell'app: non si collega (niente doppioni)
  assert.match(ultimo(b), /Tipo:<\/b> lavoro fuori programma/);
});

test("intervento affidato: più interventi dello stesso cliente -> scelta obbligatoria; non affidati a me o di omonimi -> niente", async () => {
  const I6 = "bbbbbbbb-0000-4000-8000-000000000006";
  const lista = [...INTERVENTI(), { id: I6, data: "2026-11-20", ora: null, cliente: "Condominio Aurora", cliente_id: "c3", indirizzo: "Via Aurora 5", descrizione: "Pompa di calore",
    tipologia: "Installazione", stato: "in_corso", intervento_operai: [{ operaio_id: LUCA, rimosso_il: null }], rapportini: [] }];
  const a = ambiente({ interventi: lista, ai: () => LAVORO });
  await manda(a, testo("condominio aurora"));
  let t = ultimo(a);
  assert.match(t, /Hai più interventi affidati per questo cliente/);
  assert.match(t, /1\. 28\/11\/2026 09:00 · Controllo caldaia\n2\. 20\/11\/2026 · Pompa di calore/, "il più vicino alla data per primo");
  assert.match(t, /Mancano:<\/b> scelta dell'intervento/);
  assert.ok(!pulsanti(a).some((p) => p.callback_data.startsWith("ok:")), "niente conferma finché non sceglie");
  await manda(a, tocco("agi:1:1"));
  assert.equal(bozza(a).dati.intervento_id, I6);
  assert.equal(bozza(a).dati.tipologia, "Installazione", "LAVORO non dice la tipologia: presa dall'intervento");
  assert.match(ultimo(a), /Pompa di calore/);
  assert.ok(pulsanti(a).some((p) => p.callback_data === "ok:2"));

  // Mario Rossi (via Roma) ha un intervento, ma affidato a Mario: per me resta fuori programma
  const b = ambiente({ interventi: INTERVENTI(), ai: () => ({ modifiche: { ...LAVORO.modifiche, cliente: "Mario Rossi" } }) });
  await manda(b, testo("da mario rossi"));
  await manda(b, tocco("cli:0:1"));
  assert.equal(bozza(b).dati.cliente_id, "c1");
  assert.equal(bozza(b).dati.intervento_id, null);
  assert.match(ultimo(b), /Tipo:<\/b> lavoro fuori programma/);
  // stesso intervento ma affidato a me: l'omonimo di via Verdi (c2) non si collega, quello di via Roma (c1) sì
  const mio = INTERVENTI().map((i) => i.id === I2 ? { ...i, intervento_operai: [{ operaio_id: LUCA, rimosso_il: null }] } : i);
  const c = ambiente({ interventi: mio, ai: () => ({ modifiche: { ...LAVORO.modifiche, cliente: "Mario Rossi" } }) });
  await manda(c, testo("da mario rossi"));
  await manda(c, tocco("cli:1:1"));
  assert.equal(bozza(c).dati.intervento_id, null, "omonimo con altra scheda");
  const d = ambiente({ interventi: mio, ai: () => ({ modifiche: { ...LAVORO.modifiche, cliente: "Mario Rossi" } }) });
  await manda(d, testo("da mario rossi"));
  await manda(d, testo("1"));
  assert.equal(bozza(d).dati.intervento_id, I2);
  assert.equal(bozza(d).dati.data, OGGI, "data detta dal tecnico, non quella (futura) dell'intervento");
});

test("data non detta: oggi; la sostituiscono una data detta o quella (passata) dell'intervento", () => {
  const b = dataPredefinita({ ...bozzaVuota(), cliente: "Rossi", cliente_stato: "confermato" }, OGGI);
  assert.equal(b.data, OGGI); assert.equal(b.data_auto, true);
  assert.deepEqual(dataPredefinita({ ...bozzaVuota(), data: "2026-11-20" }, OGGI).data, "2026-11-20", "data detta: invariata");
  const detta = applicaModifiche(b, { data: "2026-11-27" }).bozza;
  assert.equal(detta.data, "2026-11-27"); assert.equal(detta.data_auto, false);
  const I = { id: "i1", data: "2026-11-25", cliente: "Rossi", stato: "pianificato" };
  const c = collegaIntervento(b, I, OGGI);
  assert.equal(c.data, "2026-11-25", "data messa dal bot: vale quella dell'intervento"); assert.equal(c.data_auto, false);
  assert.equal(collegaIntervento(detta, I, OGGI).data, "2026-11-27", "data detta dal tecnico: resta");
  assert.equal(collegaIntervento(b, { ...I, data: "2026-12-01" }, OGGI).data, OGGI, "intervento futuro: resta oggi");
});

// ---------------------------------------------------------------- intervento da programmare
const PROGRAMMA = { programma: true, modifiche: { cliente: "Condominio Aurora", data: "2026-12-03", ora: "9:00", attivita: "Verificare perdita caldaia", operai: ["Mario"], priorita: "Urgente",
  materiali: [{ a: "tubo", q: "1" }] } };
test("intervento da programmare: dal messaggio, anteprima, conferma -> interventi + assegnazione + notifiche, nessun doppione", async () => {
  const a = ambiente({ ai: (_m, b) => (b ? { modifiche: { ora: "10:30" } } : PROGRAMMA) });
  await manda(a, testo("programma giovedì alle 9 al condominio aurora, perdita caldaia, urgente, assegnalo a Mario"));
  let t = ultimo(a);
  for (const s of ["Nuovo intervento da programmare", "Condominio Aurora (anagrafica)", "Via Aurora 5", "giovedì 03/12/2026", "<b>Ora:</b> 09:00",
    "Verificare perdita caldaia", "<b>Priorità:</b> urgente", "<b>Assegnato a:</b> Mario Bianchi"])
    assert.ok(t.includes(s), "manca: " + s + "\n" + t);
  assert.equal(bozza(a).dati.modo, "intervento");
  assert.deepEqual(bozza(a).dati.materiali, [], "niente materiali in un intervento da programmare");
  assert.deepEqual(pulsanti(a).map((p) => p.callback_data), ["ok:1", "mod:1", "no:1"]);
  assert.equal((a.richiesteAI[0] as Record<string, unknown>).bozza_attuale, null);
  // correzione (la bozza arriva all'AI con modo "intervento")
  await manda(a, testo("anzi alle 10 e mezza"));
  assert.equal((a.richiesteAI[1] as { bozza_attuale: Riga }).bozza_attuale.modo, "intervento");
  assert.match(ultimo(a), /<b>Ora:<\/b> 10:30/);
  const id = bozza(a).rapportino_id;
  await manda(a, tocco("ok:2"));
  assert.match(ultimo(a), /Intervento programmato[\s\S]*giovedì 03\/12\/2026 alle 10:30[\s\S]*Assegnato a: Mario Bianchi/);
  assert.deepEqual(a.sessDB.interventi, [{ id, data: "2026-12-03", ora: "10:30", cliente: "Condominio Aurora", indirizzo: "Via Aurora 5", cliente_id: "c3", telefono: "02",
    descrizione: "Verificare perdita caldaia", priorita: "urgente", tipologia: "" }]);
  assert.deepEqual(a.sessDB.intervento_operai, [{ intervento_id: id, operaio_id: MARIO }]);
  assert.equal(a.notifiche(), 1, "notifiche in coda inviate");
  assert.equal(a.t.telegram_bozze.length, 0);
  assert.equal(a.salvati.length, 0, "nessun rapportino");
  // conferma ripetuta (pulsante vecchio): niente doppioni
  await manda(a, tocco("ok:2"));
  assert.equal(a.sessDB.interventi.length, 1);
});

test("intervento da programmare: /programma, operaio predefinito (io), dati mancanti, solo chi pianifica, data passata rifiutata", async () => {
  const a = ambiente({ ai: () => ({ modifiche: { cliente: "Bianchi Impianti Srl", data: "2026-12-01", attivita: "Sopralluogo" } }) });
  await manda(a, testo("/programma"));
  let t = ultimo(a);
  assert.match(t, /Nuovo intervento: scrivimi/);
  assert.match(t, /Mancano:<\/b> cliente, giorno, cosa c'è da fare/);
  assert.match(t, /Assegnato a:<\/b> Luca Admin <i>\(predefinito: tu\)<\/i>/);
  assert.ok(!pulsanti(a).some((p) => p.callback_data.startsWith("ok:")));
  await manda(a, testo("da bianchi martedì, sopralluogo"));
  t = ultimo(a);
  assert.match(t, /martedì 01\/12\/2026/);
  assert.match(t, /Ora:<\/b> <i>non indicata<\/i>/);
  assert.ok(!/non detta: oggi/.test(t), "la data di un intervento non si inventa");
  await manda(a, tocco("ok:2"));
  assert.deepEqual(a.sessDB.intervento_operai.map((o) => o.operaio_id), [LUCA]);
  assert.equal(a.sessDB.interventi[0].ora, null);
  // /programma con il lavoro nello stesso messaggio
  const b = ambiente({ ai: () => ({ modifiche: { cliente: "Mario Rossi", data: "2026-12-02", attivita: "Caldaia", operai: ["Zorro"] } }) });
  await manda(b, testo("/programma Rossi mercoledì caldaia, a Zorro"));
  assert.match(ultimo(b), /Quale cliente/);
  assert.match(ultimo(b), /Operaio «Zorro» non trovato/);
  // operaio (non pianifica): rifiutato senza bozza
  const c = ambiente({ ruolo: "worker", ai: () => PROGRAMMA });
  await manda(c, testo("programma giovedì da aurora"));
  assert.match(ultimo(c), /solo l'amministratore o l'azienda/);
  assert.equal(c.t.telegram_bozze.length, 0);
  await manda(c, testo("/programma"));
  assert.match(ultimo(c), /solo l'amministratore o l'azienda/);
  // con una bozza di rapportino in corso non si mescolano
  const d = ambiente({ ai: (m) => (m === "lavoro" ? LAVORO : PROGRAMMA) });
  await manda(d, testo("lavoro"));
  await manda(d, testo("programma giovedì"));
  assert.match(ultimo(d), /Hai già una bozza di rapportino in corso/);
  assert.equal(bozza(d).dati.modo, "rapportino");
  // date: futura ammessa per l'intervento, passata da oltre una settimana no
  assert.equal(validaRispostaAI({ programma: true, modifiche: { data: "2026-12-20" } }, OGGI).modifiche.data, "2026-12-20");
  assert.match(validaRispostaAI({ modifiche: { data: "2026-11-01" } }, OGGI, "intervento").problemi.join(), /passata/);
  assert.match(validaRispostaAI({ modifiche: { data: "2026-12-20" } }, OGGI).problemi.join(), /futuro/, "rapportino: futuro no");
});

test("intervento da programmare: creazione rifiutata dal database -> bozza conservata, nessuna assegnazione", async () => {
  const a = ambiente({ vietaTabella: "interventi", ai: () => PROGRAMMA });
  await manda(a, testo("programma"));
  await manda(a, tocco("ok:1"));
  assert.match(ultimo(a), /Intervento NON creato: il tuo utente non ha il permesso/);
  assert.equal(bozza(a).dati.modo, "intervento");
  assert.equal(bozza(a).stato, "aperta");
  assert.equal(a.sessDB.intervento_operai.length, 0);
  assert.equal(a.notifiche(), 0);
});
