// Test end-to-end di "Nuovo rapportino" guidato (Playwright, Chromium) con un finto Supabase in memoria:
// una sola domanda "per quale lavoro?" con gli interventi di oggi ancora da fare (prima i propri, poi
// per l'amministratore quelli degli altri operai) oppure "Lavoro non programmato"; bozza ripresa invece
// di un doppione; nessuna domanda se non c'è niente da proporre; senza rete solo il non programmato;
// dalla scheda cliente solo gli interventi di quel cliente. Nomi chiari: Nuovo intervento / Nuovo
// rapportino, «Dettagli» e «Chiudi» scritti; l'ufficio non vede «Nuovo rapportino».
// Esecuzione: node tests/e2e/nuovo-rapportino.e2e.mjs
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
const int = (id, data, ora, cliente, descrizione, stato)=>({ id, data, ora, cliente, indirizzo: "", cliente_id: null, telefono: "", descrizione, priorita: "normale", tipologia: "", stato, creato_il: OGGI });
const DB = {
  interventi: new Map([
    ["i1", int("i1", OGGI, "08:30:00", "Condominio Alfa", "Caldaia", "completato")],          // già completato da Mario
    ["i2", int("i2", OGGI, "14:30:00", "Studio Neri", "Clima non raffredda", "pianificato")],  // Mario e Luca
    ["i3", int("i3", OGGI, null, "Rossi Spa", "Verifica antincendio", "in_corso")],            // Mario ha già una bozza
    ["i4", int("i4", OGGI, "10:00:00", "Bar Centrale", "Perdita lavello", "pianificato")],     // solo Mario
    ["i5", int("i5", OGGI, "11:00:00", "Ferri Snc", "Sopralluogo", "annullato")],
    ["i6", int("i6", DOMANI, "09:00:00", "Verdi Srl", "Manutenzione", "pianificato")],
  ]),
  ass: [["i1", MARIO], ["i2", MARIO], ["i2", ADMIN], ["i3", MARIO], ["i4", MARIO], ["i5", MARIO], ["i6", MARIO]].map(([i, u])=>({ intervento_id: i, operaio_id: u.id })),
  rapportini: new Map([
    ["r1", rap("r1", MARIO.id, "completato", "Condominio Alfa", "i1", [ore(MARIO.id, "08:30", "10:00")])],
    ["r3", rap("r3", MARIO.id, "bozza", "Rossi Spa", "i3", [ore(MARIO.id, "11:00", "12:00")])],
  ]),
  allegati: [],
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

const foglio = ".foglio.scelta";
const voci = page=>page.$$eval(".foglio.scelta .sl-gruppo", gg=>gg.map(g=>[
  (g.querySelector(".sl-gruppo-tit") || {}).textContent || "",
  [...g.querySelectorAll(".sl-voce")].map(v=>[...v.querySelectorAll(".sl-ora, b, small")].map(e=>e.textContent.trim()).join(" "))]));
async function nuovo(page){
  await page.click("#mg-nuovo-rapportino");
  await page.waitForSelector(foglio + ", #vista-rapportino:not(.nascosto)", { timeout: 8000 });
}
const rapAperto = page=>page.waitForFunction(()=>!document.querySelector("#vista-rapportino").classList.contains("nascosto") && !/Caricamento/.test(document.querySelector("#rap-msg").textContent), null, { timeout: 8000 });
const idAperto = page=>page.evaluate(()=>import("./js/modules/modulo-rapportino.js").then(m=>{ const s = m.statoRapportinoAperto(); return s && s.id; }));
async function allaGiornata(page){
  await page.evaluate(()=>{ window.confirm = ()=>true; mostraVista("giornata"); });
  await page.waitForSelector("#vista-giornata:not(.nascosto)");
  await page.waitForTimeout(300);
}
const scritture = ()=>RICHIESTE.filter(r=>r[1] === "/rest/v1/rapportini" && r[0] !== "DELETE");

const srv = await avviaServer();
const base = "http://127.0.0.1:" + srv.address().port;
const browser = await chromium.launch();
try{
  const mario = await apri(browser, base, MARIO);
  const pm = mario.page;

  await prova("operaio: un solo pulsante «Nuovo rapportino» in evidenza (niente «Registra imprevisto», niente «Nuovo intervento»)", async()=>{
    assert.equal(await testo(pm, "#mg-nuovo-rapportino"), "Nuovo rapportino");
    assert.ok(await pm.$eval("#mg-nuovo-rapportino", el=>el.classList.contains("btn-primario") && !!el.offsetParent));
    assert.equal(await pm.$eval("#mg-programma", el=>!!el.offsetParent), false);
    assert.equal(await pm.$("#mg-imprevisto"), null);
    assert.doesNotMatch(await testo(pm, "#vista-giornata"), /Registra imprevisto|Programma intervento/);
  });

  await prova("«Nuovo rapportino» chiede per quale lavoro: i propri interventi di oggi da fare, poi «Lavoro non programmato»", async()=>{
    await nuovo(pm);
    assert.equal(await testo(pm, "#sl-titolo"), "Nuovo rapportino: per quale lavoro?");
    const g = await voci(pm);
    assert.equal(g.length, 2, JSON.stringify(g));
    assert.equal(g[0][0], "I tuoi interventi di oggi");
    // prima la bozza da riprendere, poi per orario
    assert.deepEqual(g[0][1], ["Rossi Spa Bozza da riprendere · Verifica antincendio · senza orario", "10:00 Bar Centrale Perdita lavello", "14:30 Studio Neri Clima non raffredda"]);
    assert.doesNotMatch(JSON.stringify(g), /Condominio Alfa|Ferri|Verdi/, "esclusi: già completato, annullato, domani");
    assert.equal(g[1][0], "Oppure");
    assert.deepEqual(g[1][1], ["Lavoro non programmato Imprevisto o chiamata del momento"]);
    assert.equal(await pm.evaluate(()=>document.activeElement.id), "nr-int-i3", "fuoco sulla prima scelta");
    assert.equal(await pm.$eval("#vista-rapportino", el=>el.classList.contains("nascosto")), true, "ancora nessun rapportino aperto");
  });

  await prova("Esc, × e tocco fuori chiudono senza creare niente", async()=>{
    await pm.keyboard.press("Escape");
    assert.equal(await esiste(pm, foglio), false);
    await nuovo(pm); await pm.click("#sl-chiudi");
    assert.equal(await esiste(pm, foglio), false);
    await nuovo(pm); await pm.mouse.click(195, 40);
    assert.equal(await esiste(pm, foglio), false);
    assert.equal(await pm.$eval("#vista-giornata", el=>el.classList.contains("nascosto")), false);
    assert.equal(scritture().length, 0);
  });

  await prova("doppio tocco: un solo foglio", async()=>{
    await pm.evaluate(()=>{ nuovoRapportinoGuidato(); nuovoRapportinoGuidato(); });
    await pm.waitForSelector(foglio);
    await pm.waitForTimeout(300);
    assert.equal((await pm.$$(foglio)).length, 1);
    await pm.keyboard.press("Escape");
  });

  await prova("scelto un intervento: rapportino nuovo collegato, con i dati del cliente", async()=>{
    await nuovo(pm);
    await pm.click("#nr-int-i2");
    await rapAperto(pm);
    assert.equal(await esiste(pm, foglio), false);
    assert.equal(await pm.inputValue("#rf-cliente"), "Studio Neri");
    assert.equal(await pm.$eval("#rap-intervento", el=>el.classList.contains("nascosto")), false, "riquadro dell'intervento collegato");
    assert.match(await testo(pm, "#rap-intervento"), /Studio Neri|Clima non raffredda/);
    assert.notEqual(await idAperto(pm), "r3");
    assert.equal(scritture().length, 0, "niente sul server finché non si salva");
    await allaGiornata(pm);
  });

  await prova("scelto l'intervento con la bozza: riprende la bozza (niente doppioni)", async()=>{
    await nuovo(pm);
    await pm.click("#nr-int-i3");
    await rapAperto(pm);
    assert.equal(await idAperto(pm), "r3");
    assert.equal(await pm.inputValue("#rf-cliente"), "Rossi Spa");
    await allaGiornata(pm);
  });

  await prova("«Lavoro non programmato»: rapportino vuoto, non collegato, cursore sul cliente", async()=>{
    await nuovo(pm);
    await pm.click("#nr-non-programmato");
    await rapAperto(pm);
    assert.equal(await pm.inputValue("#rf-cliente"), "");
    assert.equal(await pm.$eval("#rap-intervento", el=>el.classList.contains("nascosto")), true);
    assert.equal(await pm.evaluate(()=>document.activeElement.id), "rf-cliente");
    await allaGiornata(pm);
  });

  await prova("dalla scheda cliente: solo gli interventi di quel cliente; altrimenti rapportino con il cliente già scritto", async()=>{
    await pm.evaluate(()=>{ nuovoRapportinoGuidato({ cliente: "studio neri", cliente_id: null, indirizzo: "Via Po 33", telefono: "" }); });
    await pm.waitForSelector(foglio);
    const g = await voci(pm);
    assert.equal(g[0][0], "Interventi di oggi per studio neri");
    assert.deepEqual(g[0][1], ["14:30 Studio Neri Clima non raffredda"]);
    assert.match(g[1][1][0], /Per studio neri: imprevisto o chiamata del momento/);
    await pm.click("#nr-non-programmato");
    await rapAperto(pm);
    assert.equal(await pm.inputValue("#rf-cliente"), "studio neri");
    await allaGiornata(pm);
    await pm.evaluate(()=>{ nuovoRapportinoGuidato({ cliente: "Cliente Senza Lavori", cliente_id: null, indirizzo: "", telefono: "" }); });
    await rapAperto(pm);
    assert.equal(await esiste(pm, foglio), false, "nessuna domanda inutile");
    assert.equal(await pm.inputValue("#rf-cliente"), "Cliente Senza Lavori");
    await allaGiornata(pm);
  });

  await prova("senza rete: avviso e solo «Lavoro non programmato»", async()=>{
    await pm.context().setOffline(true);
    try{
      await nuovo(pm);
      assert.match(await testo(pm, "#sl-nota"), /Senza rete non vedo gli interventi di oggi/);
      const g = await voci(pm);
      assert.deepEqual(g.map(x=>x[1].length), [1], JSON.stringify(g));
      await pm.click("#nr-non-programmato");
      await rapAperto(pm);
      assert.equal(await pm.inputValue("#rf-cliente"), "");
    }finally{ await pm.context().setOffline(false); }
    await allaGiornata(pm);
  });

  await prova("nessun intervento da fare oggi: si apre subito il rapportino; la Giornata spiega cosa usare", async()=>{
    // restano solo l'intervento già completato (i1) e quelli annullati: niente da proporre
    const prima = ["i2", "i3", "i4"].map(id=>[id, DB.interventi.get(id).stato]);
    prima.forEach(([id])=>DB.interventi.get(id).stato = "annullato");
    try{
      await allaGiornata(pm);
      await attendiTesto(pm, "#mg-lista-oggi", "Condominio Alfa");
      await nuovo(pm);
      await rapAperto(pm);
      assert.equal(await esiste(pm, foglio), false);
      assert.equal(await pm.inputValue("#rf-cliente"), "");
      // giornata vuota: il testo indica il pulsante giusto
      DB.interventi.get("i1").stato = "annullato";
      await allaGiornata(pm);
      await attendiTesto(pm, "#mg-lista-oggi", "Nessun intervento programmato per oggi");
      assert.match(await testo(pm, "#mg-lista-oggi"), /Per un lavoro non programmato usa «Nuovo rapportino»\./);
    }finally{
      prima.forEach(([id, st])=>DB.interventi.get(id).stato = st);
      DB.interventi.get("i1").stato = "completato";
      await allaGiornata(pm);
    }
  });

  await prova("nomi chiari: «Dettagli» scritto sulle schede degli interventi", async()=>{
    await allaGiornata(pm);
    await attendiTesto(pm, "#mg-lista-oggi", "Studio Neri");
    const d = await pm.$$eval("#mg-lista-oggi .btn-dettagli", bb=>bb.map(b=>b.textContent.trim()));
    assert.ok(d.length >= 1 && d.every(t=>t === "Dettagli"), JSON.stringify(d));
  });
  await prova("nessun errore JavaScript (operaio)", async()=>assert.deepEqual(mario.errori, []));
  await mario.ctx.close();

  const admin = await apri(browser, base, ADMIN);
  const pa = admin.page;
  await prova("amministratore: «Nuovo intervento» e «Nuovo rapportino»; nel foglio i suoi e quelli degli altri operai", async()=>{
    assert.equal(await testo(pa, "#mg-programma"), "Nuovo intervento");
    assert.ok(await pa.$eval("#mg-nuovo-rapportino", el=>el.classList.contains("btn-secondario") && !!el.offsetParent));
    await nuovo(pa);
    const g = await voci(pa);
    assert.deepEqual(g.map(x=>x[0]), ["I tuoi interventi di oggi", "Altri interventi di oggi", "Oppure"], JSON.stringify(g));
    assert.deepEqual(g[0][1], ["14:30 Studio Neri Clima non raffredda"]);
    assert.deepEqual(g[1][1], ["10:00 Bar Centrale Di Mario · Perdita lavello", "Rossi Spa Di Mario · Verifica antincendio · senza orario"]);
    await pa.click("#nr-int-i4");
    await rapAperto(pa);
    assert.equal(await pa.inputValue("#rf-cliente"), "Bar Centrale");
    await allaGiornata(pa);
  });

  await prova("modulo intervento: il pulsante per uscire dice «Chiudi» (non «Annulla»)", async()=>{
    await pa.click("#mg-programma");
    await pa.waitForSelector("#vista-interventi:not(.nascosto) #int-form:not(.nascosto), #int-form:not(.nascosto)", { timeout: 8000 });
    const t = await pa.$$eval("#int-form button", bb=>bb.map(b=>b.textContent.trim()));
    assert.ok(t.includes("Chiudi"), JSON.stringify(t));
    assert.ok(!t.includes("Annulla"), JSON.stringify(t));
  });
  await prova("nessun errore JavaScript (admin)", async()=>assert.deepEqual(admin.errori, []));
  await admin.ctx.close();

  const ufficio = await apri(browser, base, UFFICIO);
  await prova("ufficio: «Nuovo intervento» sì, «Nuovo rapportino» no (non compila rapportini)", async()=>{
    const pu = ufficio.page;
    assert.ok(await pu.$eval("#mg-programma", el=>!!el.offsetParent));
    assert.equal(await pu.$eval("#mg-nuovo-rapportino", el=>!!el.offsetParent), false);
  });
  await prova("nessun errore JavaScript (ufficio)", async()=>assert.deepEqual(ufficio.errori, []));
  await ufficio.ctx.close();
}finally{
  await browser.close();
  srv.close();
}
const falliti = risultati.filter(r=>r !== "ok").length;
console.log(`\n${risultati.length - falliti}/${risultati.length} superati`);
process.exit(falliti ? 1 : 0);
