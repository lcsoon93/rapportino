// Test end-to-end delle eliminazioni chiare (Playwright, Chromium) con un finto Supabase in memoria:
// menu ⋯ del rapportino (Scarica PDF, Riapri, Elimina con la voce spenta e il motivo quando non si
// puo'), conferma con il riepilogo (No, tienilo / Sì, elimina), foto tolte dallo Storage, rifiuto del
// server (0 righe = RLS), bozza mai inviata tolta solo dal telefono; scheda dell'intervento con
// Annulla / Ripristina / Elimina spiegati (Elimina spenta se ci sono rapportini), per ruolo.
// Esecuzione: node tests/e2e/eliminazioni.e2e.mjs
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const RADICE = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const TIPI = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const OGGI = "2026-12-17", DOMANI = "2026-12-18";

function avviaServer(){
  const srv = http.createServer((req, res)=>{
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const file = path.join(RADICE, p.endsWith("/") ? p + "index.html" : p);
    if(!file.startsWith(RADICE) || !fs.existsSync(file) || fs.statSync(file).isDirectory()){ res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": TIPI[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(ok=>srv.listen(0, "127.0.0.1", ()=>ok(srv)));
}

const ADMIN = { id: "d0000000-0000-4000-8000-000000000001", username: "luca", nome: "Luca", cognome: "", ruolo: "admin", ruoli: ["admin", "worker"] };
const MARIO = { id: "d0000000-0000-4000-8000-000000000002", username: "mario", nome: "Mario", cognome: "", ruolo: "worker", ruoli: ["worker"] };
const UFFICIO = { id: "d0000000-0000-4000-8000-000000000003", username: "anna", nome: "Anna", cognome: "", ruolo: "company", ruoli: ["company"] };
const OPERAI = [ADMIN, MARIO].map(u=>({ id: u.id, username: u.username, nome: u.nome, attivo: true }));
const b64u = o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = id=>b64u({ alg: "HS256", typ: "JWT" }) + "." + b64u({ sub: id, role: "authenticated", aud: "authenticated", exp: 4102444800 }) + ".x";
const ore = (op, d, a)=>({ operaio_id: op, dalle: d + ":00", alle: a + ":00" });
const rap = (id, autore, stato, cliente, intervento_id, o)=>({ id, intervento_id, autore_id: autore, data: OGGI, cliente, indirizzo: "", cliente_id: null, telefono: "",
  tipologia: "", attivita: "Lavoro", materiali: [], note: "", esito: "Completato", fuori_programma: false, firma: "", firmatario: "", stato,
  completato_il: stato === "completato" ? OGGI + "T10:30:00Z" : null, versione: 1, creato_il: OGGI + "T08:00:00Z", aggiornato_il: OGGI + "T08:00:00Z", rapportino_operai: o });
// finto database condiviso tra gli utenti
const DB = {
  interventi: new Map([
    ["i1", { id: "i1", data: OGGI, ora: "09:00:00", cliente: "Condominio Alfa", indirizzo: "Via Roma 1", cliente_id: null, telefono: "", descrizione: "Caldaia", priorita: "normale", tipologia: "", stato: "completato", creato_il: OGGI }],
    ["i2", { id: "i2", data: OGGI, ora: "14:30:00", cliente: "Studio Neri", indirizzo: "Via Po 33", cliente_id: null, telefono: "", descrizione: "Clima non raffredda", priorita: "alta", tipologia: "", stato: "pianificato", creato_il: OGGI }],
    ["i3", { id: "i3", data: DOMANI, ora: "09:00:00", cliente: "Rossi Spa", indirizzo: "", cliente_id: null, telefono: "", descrizione: "Verifica antincendio", priorita: "normale", tipologia: "", stato: "pianificato", creato_il: OGGI }],
  ]),
  ass: [{ intervento_id: "i1", operaio_id: MARIO.id }, { intervento_id: "i2", operaio_id: ADMIN.id }, { intervento_id: "i2", operaio_id: MARIO.id }, { intervento_id: "i3", operaio_id: MARIO.id }],
  rapportini: new Map([
    ["r1", rap("r1", MARIO.id, "completato", "Condominio Alfa", "i1", [ore(MARIO.id, "08:00", "10:30")])],
    ["r2", rap("r2", ADMIN.id, "bozza", "Bianchi Mario", null, [ore(ADMIN.id, "11:00", "12:30")])],
    ["r3", rap("r3", MARIO.id, "bozza", "Verdi Srl", null, [ore(MARIO.id, "13:00", "15:00")])],
    ["r4", rap("r4", ADMIN.id, "bozza", "Gialli Snc", null, [ore(ADMIN.id, "15:00", "16:00")])],
  ]),
  allegati: [{ id: "a1", rapportino_id: "r2", tipo: "foto", nome: "foto.jpg", percorso: "r2/a1.jpg", larghezza: 800, altezza: 600, impronta: "x", creato_il: OGGI }],
};
const RICHIESTE = [];            // scritture ricevute dal finto server: [metodo, percorso, query]
const GUASTI = { negaEliminazione: 0 };

function supabase(utente){
  const admin = utente.ruolo === "admin", pianifica = admin || utente.ruolo === "company";
  const json = (route, corpo, status = 200)=>route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "content-range" }, body: JSON.stringify(corpo) });
  const oggetto = req=>/vnd\.pgrst\.object/.test(req.headers()["accept"] || "");
  const eq = (url, k)=>{ const v = url.searchParams.get(k); return v && v.startsWith("eq.") ? v.slice(3) : null; };
  const nelPeriodo = (url, d)=>url.searchParams.getAll("data").every(f=>{
    const [op, v] = [f.slice(0, f.indexOf(".")), f.slice(f.indexOf(".") + 1)];
    return op === "eq" ? d === v : op === "gte" ? d >= v : op === "lte" ? d <= v : true;
  });
  const assegnati = id=>DB.ass.filter(a=>a.intervento_id === id).map(a=>a.operaio_id);
  const visibileRap = r=>pianifica || r.autore_id === utente.id;
  const nidificato = i=>({ ...i, intervento_operai: DB.ass.filter(a=>a.intervento_id === i.id).map(a=>({ operaio_id: a.operaio_id, rimosso_il: null })),
    rapportini: [...DB.rapportini.values()].filter(r=>r.intervento_id === i.id && visibileRap(r))
      .map(r=>({ id: r.id, autore_id: r.autore_id, stato: r.stato, data: r.data, completato_il: r.completato_il, rapportino_operai: r.rapportino_operai })) });
  return async route=>{
    const req = route.request(), url = new URL(req.url()), m = req.method(), p = url.pathname;
    if(m === "OPTIONS") return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if(m !== "GET" && m !== "HEAD" && p.startsWith("/rest/v1/") && !p.startsWith("/rest/v1/rpc/") || p.startsWith("/storage/") && m === "DELETE") RICHIESTE.push([m, p, url.search, req.postData() || ""]);
    if(p === "/functions/v1/accesso") return json(route, { sessione: { access_token: jwt(utente.id), refresh_token: "r", expires_in: 3600, expires_at: 4102444800, token_type: "bearer", user: { id: utente.id, aud: "authenticated", role: "authenticated" } } });
    if(p === "/auth/v1/user") return json(route, { id: utente.id, aud: "authenticated", role: "authenticated" });
    if(p.startsWith("/auth/v1/") || p.startsWith("/functions/v1/")) return json(route, {});
    if(p.startsWith("/storage/")) return m === "DELETE" ? json(route, []) : json(route, { error: "x" }, 503);
    if(p === "/rest/v1/profili"){ const prof = { ...utente, attivo: true, deve_cambiare_password: false }; return json(route, oggetto(req) ? prof : [prof]); }
    if(p === "/rest/v1/rpc/operai_attivi" || p === "/rest/v1/rpc/nomi_utenti") return json(route, OPERAI);
    if(p.startsWith("/rest/v1/rpc/")) return json(route, null);
    if(p === "/rest/v1/interventi"){
      const id = eq(url, "id");
      const visibili = [...DB.interventi.values()].filter(i=>pianifica || assegnati(i.id).includes(utente.id));
      if(m === "GET"){
        const elenco = visibili.filter(i=>(!id || i.id === id) && nelPeriodo(url, i.data)).map(nidificato);
        return json(route, oggetto(req) ? (elenco[0] || null) : elenco);
      }
      if(m === "PATCH"){ if(!pianifica) return json(route, []); Object.assign(DB.interventi.get(id), JSON.parse(req.postData())); return json(route, []); }
      if(m === "DELETE"){
        if(!admin) return json(route, []);       // RLS: solo l'amministratore elimina (0 righe)
        if([...DB.rapportini.values()].some(r=>r.intervento_id === id)) return json(route, { code: "23503", message: "update or delete on table \"interventi\" violates foreign key constraint" }, 409);
        const c = DB.interventi.get(id); DB.interventi.delete(id); DB.ass = DB.ass.filter(a=>a.intervento_id !== id);
        return json(route, c ? [{ id }] : []);
      }
    }
    if(p === "/rest/v1/rapportini"){
      if(m === "GET"){
        const f = { id: eq(url, "id"), stato: eq(url, "stato"), autore_id: eq(url, "autore_id"), intervento_id: eq(url, "intervento_id") };
        const elenco = [...DB.rapportini.values()].filter(r=>visibileRap(r) && Object.entries(f).every(([k, v])=>!v || r[k] === v) && nelPeriodo(url, r.data))
          .map(r=>({ ...r, interventi: r.intervento_id ? DB.interventi.get(r.intervento_id) || null : null, allegati: [{ count: DB.allegati.filter(a=>a.rapportino_id === r.id).length }] }));
        return json(route, oggetto(req) ? (elenco[0] || null) : elenco);
      }
      if(m === "DELETE"){
        const id = eq(url, "id"), r = DB.rapportini.get(id);
        // RLS (rapportini_eliminazione): admin qualsiasi; autore le proprie bozze
        const puo = r && (admin || (r.autore_id === utente.id && r.stato === "bozza" && utente.ruolo !== "company"));
        if(!puo || GUASTI.negaEliminazione > 0){ if(GUASTI.negaEliminazione > 0) GUASTI.negaEliminazione--; return json(route, []); }
        DB.rapportini.delete(id); DB.allegati = DB.allegati.filter(a=>a.rapportino_id !== id);
        return json(route, [{ id }]);
      }
    }
    if(p === "/rest/v1/allegati" && m === "GET"){
      const rid = eq(url, "rapportino_id");
      return json(route, DB.allegati.filter(a=>a.rapportino_id === rid));
    }
    if(p.startsWith("/rest/v1/")){
      if(m !== "GET" && m !== "HEAD") return json(route, [], 201);
      return oggetto(req) ? json(route, null, 406) : json(route, []);
    }
    return json(route, {}, 404);
  };
}

const dialoghi = [];
async function apri(browser, base, utente){
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: "Europe/Rome", locale: "it-IT" });
  const gestisci = supabase(utente);
  await ctx.route(/^https?:\/\//, route=>{
    const url = route.request().url();
    if(url.startsWith(base)) return route.continue();
    if(/\.supabase\.co\//.test(url)) return gestisci(route);
    if(/cdnjs\.cloudflare\.com/.test(url)) return route.fulfill({ status: 200, contentType: "text/javascript", body: "window.jspdf = window.jspdf || {};" });
    return route.fulfill({ status: 204, body: "" });
  });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date(OGGI + "T08:00:00Z"));
  const errori = [];
  page.on("pageerror", e=>errori.push(String(e)));
  page.on("dialog", d=>{ dialoghi.push(d.message()); return d.accept(); });
  await page.goto(base + "/index.html");
  await page.fill("#acc-username", utente.username);
  await page.fill("#acc-password", "password-di-prova");
  await page.click("#acc-invia");
  await page.waitForSelector("#vista-giornata:not(.nascosto)", { timeout: 15000 });
  return { ctx, page, errori };
}
const risultati = [];
async function prova(nome, fn){
  try{ await fn(); risultati.push("ok"); console.log("ok   -", nome); }
  catch(e){ risultati.push("FAIL"); console.log("FAIL -", nome, "\n      ", String(e && e.message).split("\n").slice(0, 4).join(" | ")); }
}
const testo = (page, sel)=>page.$eval(sel, el=>el.textContent.replace(/\s+/g, " ").trim());
const esiste = (page, sel)=>page.$(sel).then(Boolean);
const attendiTesto = (page, sel, atteso)=>page.waitForFunction(([s, t])=>{ const el = document.querySelector(s); return el && el.textContent.replace(/\s+/g, " ").includes(t); }, [sel, atteso], { timeout: 8000 });
const eliminazioni = tabella=>RICHIESTE.filter(r=>r[0] === "DELETE" && r[1] === "/rest/v1/" + tabella);
async function apriRap(page, id){
  await page.evaluate(id=>apriRapportino(id), id);
  await page.waitForFunction(()=>!document.querySelector("#vista-rapportino").classList.contains("nascosto") && !/Caricamento/.test(document.querySelector("#rap-msg").textContent), null, { timeout: 8000 });
}
async function apriMenu(page){
  await page.click("#rf-altro");
  await page.waitForSelector(".tendina .tendina-menu", { timeout: 5000 });
}

const srv = await avviaServer();
const base = "http://127.0.0.1:" + srv.address().port;
const browser = await chromium.launch();
try{
  const admin = await apri(browser, base, ADMIN);
  const pa = admin.page;

  await prova("rapportino in bozza: menu ⋯ con Scarica PDF ed Elimina; in basso solo Salva bozza e Completa", async()=>{
    await apriRap(pa, "r2");
    assert.equal(await pa.$eval("#rf-pdf", el=>el.classList.contains("nascosto")), true, "PDF nel menu, non nella barra");
    assert.equal(await pa.$eval("#rf-salva", el=>!el.classList.contains("nascosto")), true);
    await apriMenu(pa);
    assert.match(await testo(pa, "#rf-m-pdf"), /Scarica PDF/);
    assert.match(await testo(pa, "#rf-m-elimina"), /Elimina rapportino/);
    assert.equal(await pa.$eval("#rf-m-elimina", el=>el.classList.contains("spenta")), false);
    await pa.keyboard.press("Escape");
    assert.equal(await esiste(pa, ".tendina"), false, "Esc chiude il menu");
  });

  await prova("conferma con il riepilogo; \"No, tienilo\" non elimina niente", async()=>{
    await apriMenu(pa);
    await pa.click("#rf-m-elimina");
    await pa.waitForSelector(".foglio.conferma", { timeout: 5000 });
    assert.equal(await testo(pa, "#cf-titolo"), "Eliminare questo rapportino?");
    const t = await testo(pa, "#cf-corpo");
    assert.match(t, /Bianchi Mario/);
    assert.match(t, /Luca 11:00–12:30 \(1h 30m\)/, t);
    assert.match(t, /Bozza · 1 foto · non collegato a un intervento/, t);
    assert.match(t, /Non si può recuperare\.\s*Vengono eliminate anche le foto\.\s*Le sue ore escono dal report del mese\./, t);
    assert.equal(await testo(pa, "#cf-no"), "No, tienilo");
    assert.equal(await testo(pa, "#cf-si"), "Sì, elimina");
    assert.equal(await pa.evaluate(()=>document.activeElement.id), "cf-no", "il fuoco è sulla scelta prudente");
    await pa.click("#cf-no");
    assert.equal(await esiste(pa, ".foglio.conferma"), false);
    assert.ok(DB.rapportini.has("r2"));
    assert.equal(eliminazioni("rapportini").length, 0);
  });

  await prova("\"Sì, elimina\": foto tolte dallo Storage, rapportino eliminato, ritorno alla schermata di prima con l'avviso", async()=>{
    await apriMenu(pa);
    await pa.click("#rf-m-elimina");
    await pa.click("#cf-si");
    await attendiTesto(pa, "#avviso-breve", "Rapportino eliminato.");
    assert.equal(DB.rapportini.has("r2"), false);
    const st = RICHIESTE.find(r=>r[0] === "DELETE" && r[1].startsWith("/storage/"));
    assert.ok(st && st[1].includes("allegati-rapportini") && st[3].includes("r2/a1.jpg"), "file della foto eliminato: " + JSON.stringify(st));
    assert.ok(RICHIESTE.indexOf(st) < RICHIESTE.indexOf(eliminazioni("rapportini")[0]), "prima le foto, poi il rapportino");
    assert.match(eliminazioni("rapportini")[0][2], /select=id/, "il server dice quante righe ha eliminato");
    assert.equal(await pa.$eval("#vista-giornata", el=>el.classList.contains("nascosto")), false, "tornato a La mia giornata");
    assert.deepEqual(dialoghi, [], "nessuna finestra del browser: solo la conferma dell'app");
  });

  await prova("il server non elimina (0 righe, RLS): messaggio chiaro e il rapportino resta aperto", async()=>{
    GUASTI.negaEliminazione = 1;
    await apriRap(pa, "r4");
    await apriMenu(pa);
    await pa.click("#rf-m-elimina");
    await pa.click("#cf-si");
    await attendiTesto(pa, "#rap-msg", "Il server non ha eliminato il rapportino");
    assert.ok(DB.rapportini.has("r4"));
    assert.equal(await pa.$eval("#vista-rapportino", el=>el.classList.contains("nascosto")), false);
  });

  await prova("amministratore su un rapportino completato di un operaio: PDF in basso, nel menu Riapri ed Elimina", async()=>{
    await apriRap(pa, "r1");
    assert.equal(await pa.$eval("#rf-pdf", el=>el.classList.contains("nascosto")), false);
    await apriMenu(pa);
    assert.match(await testo(pa, "#rf-m-riapri"), /Riapri per modificare/);
    assert.equal(await pa.$eval("#rf-m-elimina", el=>el.classList.contains("spenta")), false);
    await pa.click(".tendina-sfondo");
    assert.equal(await esiste(pa, ".tendina"), false, "tocco fuori chiude il menu");
  });

  // ------------------------------------------------------------ interventi
  await prova("Agenda → Elenco: schede senza pulsanti; toccando si apre la scheda con Annulla ed Elimina spiegati", async()=>{
    await pa.evaluate(()=>mostraVista("interventi"));
    await pa.waitForSelector('#int-elenco [data-intervento="i2"]', { timeout: 8000 });
    assert.equal(await esiste(pa, "#int-elenco .int-azioni"), false);
    await pa.click('#int-elenco [data-intervento="i2"] .int-apri');
    await pa.waitForSelector("#idt-annulla", { timeout: 8000 });
    assert.match(await testo(pa, "#idt-annulla"), /Annulla intervento.*Resta in agenda barrato; gli operai lo vedono annullato\. Si può ripristinare\./);
    assert.match(await testo(pa, "#idt-elimina"), /Elimina intervento.*Lo toglie per sempre dall'agenda di tutti\./);
  });

  await prova("Annulla intervento: conferma (\"No, lascialo\" non cambia niente), poi annullato e Ripristina", async()=>{
    await pa.click("#idt-annulla");
    await pa.waitForSelector(".foglio.conferma", { timeout: 5000 });
    assert.equal(await testo(pa, "#cf-titolo"), "Annullare l'intervento?");
    assert.match(await testo(pa, "#cf-corpo"), /Studio Neri.*ore 14:30 · Clima non raffredda.*Assegnato a Luca, Mario · nessun rapportino.*Luca, Mario lo vedono annullato\..*Puoi ripristinarlo/);
    await pa.click("#cf-no");
    assert.equal(DB.interventi.get("i2").stato, "pianificato");
    await pa.click("#idt-annulla");
    assert.equal(await testo(pa, "#cf-si"), "Sì, annulla");
    await pa.click("#cf-si");
    await attendiTesto(pa, "#avviso-breve", "Intervento annullato.");
    assert.equal(DB.interventi.get("i2").stato, "annullato");
    await pa.waitForSelector("#idt-ripristina", { timeout: 8000 });
    await pa.click("#idt-ripristina");
    await attendiTesto(pa, "#avviso-breve", "Intervento ripristinato.");
    assert.equal(DB.interventi.get("i2").stato, "pianificato");
    await pa.waitForSelector("#idt-annulla", { timeout: 8000 });
    await pa.click("#idt-chiudi");
  });

  await prova("intervento con un rapportino: Elimina visibile ma spenta, con il motivo; niente richiesta al server", async()=>{
    await pa.check("#int-chiusi");
    await pa.waitForSelector('#int-elenco [data-intervento="i1"]', { timeout: 8000 });
    await pa.click('#int-elenco [data-intervento="i1"] .int-apri');
    await pa.waitForSelector("#idt-elimina", { timeout: 8000 });
    assert.equal(await pa.$eval("#idt-elimina", el=>el.classList.contains("spenta") && el.getAttribute("aria-disabled")), "true");
    assert.match(await testo(pa, "#idt-elimina"), /Ha 1 rapportino \(Mario, 17\/12\): eliminalo prima, oppure usa «Annulla intervento»\./);
    assert.equal(await esiste(pa, "#idt-annulla"), false, "completato: niente Annulla");
    await pa.click("#idt-elimina", { force: true });        // aria-disabled: Playwright non la tocca da solo
    assert.equal(await esiste(pa, ".foglio.conferma"), false);
    assert.equal(eliminazioni("interventi").length, 0);
    await pa.click("#idt-chiudi");
    await pa.uncheck("#int-chiusi");
  });

  await prova("Elimina intervento: conferma con chi lo perde, eliminato, scheda chiusa ed elenco aggiornato", async()=>{
    await pa.waitForSelector('#int-elenco [data-intervento="i3"]', { timeout: 8000 });
    await pa.click('#int-elenco [data-intervento="i3"] .int-apri');
    await pa.waitForSelector("#idt-elimina:not(.spenta)", { timeout: 8000 });
    await pa.click("#idt-elimina");
    await pa.waitForSelector(".foglio.conferma", { timeout: 5000 });
    assert.equal(await testo(pa, "#cf-titolo"), "Eliminare l'intervento?");
    assert.match(await testo(pa, "#cf-corpo"), /Rossi Spa.*Sparisce dall'agenda di Mario\. Non si può recuperare\..*meglio «Annulla intervento»/);
    await pa.click("#cf-si");
    await attendiTesto(pa, "#avviso-breve", "Intervento eliminato.");
    assert.equal(DB.interventi.has("i3"), false);
    assert.match(eliminazioni("interventi")[0][2], /id=eq\.i3.*select=id|select=id.*id=eq\.i3/);
    assert.equal(await pa.$eval("#int-dettaglio", el=>el.classList.contains("nascosto")), true);
    await pa.waitForFunction(()=>!document.querySelector('#int-elenco [data-intervento="i3"]'), null, { timeout: 8000 });
  });

  // ------------------------------------------------------------ operaio
  const mario = await apri(browser, base, MARIO);
  const pm = mario.page;

  await prova("operaio su un suo rapportino completato: Elimina spenta con il motivo, il menu resta aperto", async()=>{
    await apriRap(pm, "r1");
    await apriMenu(pm);
    assert.equal(await pm.$eval("#rf-m-elimina", el=>el.classList.contains("spenta")), true);
    assert.match(await testo(pm, "#rf-m-elimina"), /Già completato: può eliminarlo solo l'amministratore\. Le tue bozze puoi eliminarle tu\./);
    assert.equal(await esiste(pm, "#rf-m-riapri"), false);
    await pm.click("#rf-m-elimina", { force: true });
    assert.equal(await esiste(pm, ".tendina"), true, "voce spenta: il menu resta aperto");
    assert.equal(await esiste(pm, ".foglio.conferma"), false);
    await pm.keyboard.press("Escape");
  });

  await prova("operaio: elimina una sua bozza dal server", async()=>{
    const prima = eliminazioni("rapportini").length;
    await apriRap(pm, "r3");
    await apriMenu(pm);
    await pm.click("#rf-m-elimina");
    await pm.click("#cf-si");
    await attendiTesto(pm, "#avviso-breve", "Rapportino eliminato.");
    assert.equal(DB.rapportini.has("r3"), false);
    assert.equal(eliminazioni("rapportini").length, prima + 1);
  });

  await prova("operaio: bozza mai inviata tolta solo dal telefono (nessuna richiesta al server)", async()=>{
    await pm.evaluate(()=>nuovoRapportinoAutonomo());
    await pm.fill("#rf-cliente", "Prova solo telefono");
    const io = MARIO.id;
    await pm.waitForFunction(async io=>{ const m = await import("/js/services/coda-locale.js"); return (await m.bozzeDi(io)).some(b=>b.rapportino && b.rapportino.cliente === "Prova solo telefono"); }, io, { timeout: 5000 });
    const prima = eliminazioni("rapportini").length;
    await apriMenu(pm);
    assert.equal(await pm.$eval("#rf-m-pdf", el=>el.classList.contains("spenta")), true);
    assert.match(await testo(pm, "#rf-m-pdf"), /Prima salva il rapportino sul server\./);
    await pm.click("#rf-m-elimina");
    assert.match(await testo(pm, "#cf-corpo"), /Non ancora inviato.*Non è mai stato inviato: viene tolto da questo telefono\./);
    await pm.click("#cf-si");
    await attendiTesto(pm, "#avviso-breve", "Rapportino eliminato.");
    assert.equal(eliminazioni("rapportini").length, prima, "niente richiesta al server");
    assert.equal(await pm.evaluate(async io=>{ const m = await import("/js/services/coda-locale.js"); return (await m.bozzeDi(io)).filter(b=>b.rapportino && b.rapportino.cliente === "Prova solo telefono").length; }, io), 0);
  });

  await prova("operaio: nella scheda dell'intervento nessuna \"Altre azioni\"", async()=>{
    await pm.evaluate(()=>apriDettaglioIntervento("i2"));
    await pm.waitForSelector("#idt-rapportino", { timeout: 8000 });
    assert.equal(await esiste(pm, ".idt-altre"), false);
    await pm.click("#idt-chiudi");
  });

  // ------------------------------------------------------------ ufficio
  const ufficio = await apri(browser, base, UFFICIO);
  const pu = ufficio.page;
  await prova("ufficio: Annulla sì, Elimina intervento no; nel rapportino nessuna voce Elimina", async()=>{
    await pu.evaluate(()=>apriDettaglioIntervento("i2"));
    await pu.waitForSelector("#idt-annulla", { timeout: 8000 });
    assert.equal(await esiste(pu, "#idt-elimina"), false);
    await pu.click("#idt-chiudi");
    await apriRap(pu, "r1");
    await apriMenu(pu);
    assert.equal(await esiste(pu, "#rf-m-elimina"), false);
    assert.equal(await esiste(pu, "#rf-m-pdf"), true);
    await pu.keyboard.press("Escape");
  });

  await prova("nessun errore JavaScript", async()=>{
    assert.deepEqual(admin.errori, []);
    assert.deepEqual(mario.errori, []);
    assert.deepEqual(ufficio.errori, []);
  });
}finally{
  await browser.close();
  srv.close();
}
const ok = risultati.filter(r=>r === "ok").length;
console.log("\n" + ok + "/" + risultati.length + " superati");
process.exit(ok === risultati.length ? 0 : 1);
