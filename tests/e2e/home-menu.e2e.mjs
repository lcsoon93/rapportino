// Test end-to-end del Passo D (Playwright, Chromium, finto Supabase in memoria): Home «Oggi» con le 4 cose
// di ogni giorno per ruolo (al massimo 4 riquadri), riepilogo in una riga, «Da finire» per le bozze;
// menu in basso uguale per tutti (Oggi · Agenda · + Nuovo · Cerca · Altro) con il foglio «Cosa vuoi
// creare?» che mostra solo le voci del ruolo; «Stampe e report» in cima ad Altro.
// Esecuzione: node tests/e2e/home-menu.e2e.mjs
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
const jwt = id=>b64u({ alg: "HS256", typ: "JWT" }) + "." + b64u({ sub: id, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 }) + ".firma-finta";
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
    if(p === "/functions/v1/accesso") return json(route, { sessione: { access_token: jwt(utente.id), refresh_token: "r", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user: { id: utente.id, aud: "authenticated", role: "authenticated" } } });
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
  catch(e){ risultati.push("FAIL"); console.log("::error::FAIL -", nome, "::", String(e && e.message).split("\n").slice(0, 4).join(" | ")); }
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

// una bozza di ieri lasciata a metà (le bozze degli interventi di oggi restano nella loro scheda)
DB.rapportini.set("r9", { ...rap("r9", MARIO.id, "bozza", "Bianchi Mario", null, [ore(MARIO.id, "15:00", "16:00")]), data: "2026-12-16" });

const foglio = ".foglio.scelta";
const vociFoglio = page=>page.$$eval(".foglio.scelta .sl-voce b", bb=>bb.map(b=>b.textContent.trim()));
const riquadri = page=>page.$$eval("#mg-azioni .mg-az", bb=>bb.filter(b=>b.offsetParent).map(b=>b.querySelector(".mg-az-tit").textContent.trim()));
const vociNav = page=>page.$$eval(".navbar .nav-btn", bb=>bb.map(b=>b.textContent.trim()));
const corrente = page=>page.$$eval(".navbar .nav-btn[aria-current=page]", bb=>bb.map(b=>b.dataset.voce));
async function apriNuovo(page){
  await page.click('.navbar .nav-btn[data-voce="nuovo"]');
  await page.waitForSelector(foglio, { timeout: 5000 });
}
async function vaiA(page, vista){
  await page.evaluate(v=>mostraVista(v), vista);
  await page.waitForSelector("#vista-" + vista + ":not(.nascosto)");
}

const srv = await avviaServer();
const base = "http://127.0.0.1:" + srv.address().port;
const browser = await chromium.launch();
try{
  const mario = await apri(browser, base, MARIO);
  const pm = mario.page;

  await prova("menu in basso: Oggi · Agenda · Nuovo · Cerca · Altro; «Nuovo» è il pulsante tondo al centro; «Oggi» attivo", async()=>{
    assert.deepEqual(await vociNav(pm), ["Oggi", "Agenda", "Rapportini", "Nuovo", "Clienti", "Gestione"]);
    assert.ok(await esiste(pm, '.navbar .nav-btn.nav-nuovo[data-voce="nuovo"] .nav-tondo'));
    assert.equal(await pm.$eval(".navbar .nav-nuovo", b=>b.getAttribute("aria-haspopup")), "dialog");
    assert.deepEqual(await corrente(pm), ["giornata"]);
    // il tondo sporge sopra la barra ma resta dentro lo schermo
    const [tondo, barra] = await pm.$$eval(".nav-tondo, .navbar", ee=>ee.map(e=>e.getBoundingClientRect().top)).then(v=>v[0] < v[1] ? v : [v[1], v[0]]);
    assert.ok(tondo < barra && tondo > 0, JSON.stringify({ tondo, barra }));
  });

  await prova("operaio: 4 riquadri «Nuovo rapportino · I miei rapportini · Cerca cliente · Ferie / permesso»", async()=>{
    assert.deepEqual(await riquadri(pm), ["Compila rapportino", "I miei rapportini", "Cerca cliente", "Ferie / permesso"]);
    assert.equal(await pm.$eval("#mg-programma", el=>!!el.offsetParent), false);
    assert.equal(await testo(pm, "#mg-cerca-rap-sotto"), "Cerca e riprendi le bozze");
    // una azione per riga sul telefono (UI nuova)
    const tops = await pm.$$eval("#mg-azioni .mg-az", bb=>bb.filter(b=>b.offsetParent).map(b=>Math.round(b.getBoundingClientRect().top)));
    assert.equal(new Set(tops).size, tops.length, JSON.stringify(tops));
  });

  await prova("riepilogo in una riga (singolare/plurale) e «Da finire» con la bozza e «Riprendi»", async()=>{
    await attendiTesto(pm, "#mg-conta-bozze", "1 bozza");
    const chip = await pm.$$eval("#mg-riepilogo .mg-chip", cc=>cc.filter(c=>c.offsetParent).map(c=>c.textContent.replace(/\s+/g, " ").trim()));
    assert.ok(/^(1 intervento|\d+ interventi)$/.test(chip[0]), JSON.stringify(chip));
    assert.ok(/^(1 completato|\d+ completati)$/.test(chip[1]), JSON.stringify(chip));
    assert.ok(/ oggi$/.test(chip.at(-1)), JSON.stringify(chip));
    assert.equal(await pm.$("#mg-riepilogo .stat-griglia"), null);
    assert.equal(await testo(pm, "#mg-sez-bozze-head h2"), "Da finire");
    assert.match(await testo(pm, "#mg-lista-bozze"), /Bianchi Mario.*Riprendi/);
    assert.doesNotMatch(await testo(pm, "#vista-giornata"), /Bozze da completare/);
  });

  await prova("«+ Nuovo» per l'operaio: rapportino, cliente, assenza (niente intervento); × e Esc chiudono", async()=>{
    await apriNuovo(pm);
    assert.equal(await testo(pm, "#sl-titolo"), "Nuovo");
    assert.deepEqual(await vociFoglio(pm), ["Nuovo rapportino", "Nuovo cliente", "Ferie, malattia o permesso"]);
    await pm.click("#sl-chiudi");
    await pm.waitForSelector(foglio, { state: "detached" });
    await apriNuovo(pm);
    await pm.keyboard.press("Escape");
    await pm.waitForSelector(foglio, { state: "detached" });
  });

  await prova("doppio tocco su «+ Nuovo»: un solo foglio", async()=>{
    await pm.evaluate(()=>{ apriMenuNuovo(); apriMenuNuovo(); });
    await pm.waitForSelector(foglio);
    assert.equal(await pm.$$eval(foglio, f=>f.length), 1);
    await pm.keyboard.press("Escape");
    await pm.waitForSelector(foglio, { state: "detached" });
  });

  await prova("da Cerca: «+ Nuovo» → Ferie, malattia o permesso apre il modulo in Oggi, in vista e pronto", async()=>{
    await vaiA(pm, "cerca");
    await apriNuovo(pm);
    await pm.click("#nu-assenza");
    await pm.waitForSelector("#vista-giornata:not(.nascosto) #as-form:not(.nascosto)");
    await pm.waitForFunction(()=>{ const r = document.getElementById("as-box").getBoundingClientRect(); return r.top >= -2 && r.top < innerHeight / 2; }, null, { timeout: 5000 });
    assert.equal(await pm.evaluate(()=>document.activeElement && document.activeElement.id), "as-t-ferie");
    assert.equal(await pm.inputValue("#as-dal"), OGGI);
    await pm.click("#as-form .btn-secondario");          // Chiudi
  });

  await prova("riquadri: «I miei rapportini» e «Cerca cliente» aprono Cerca sulla linguetta giusta; «Ferie / permesso» il modulo", async()=>{
    await vaiA(pm, "giornata");
    await pm.click("#mg-cerca-rapportini");
    await pm.waitForSelector("#vista-cerca:not(.nascosto)");
    assert.equal(await pm.$eval("#cerca-tab-rapportini", b=>b.getAttribute("aria-selected")), "true");
    assert.deepEqual(await corrente(pm), ["rapportini"]);
    await vaiA(pm, "giornata");
    await pm.click("#mg-cerca-clienti");
    await pm.waitForSelector("#vista-cerca:not(.nascosto)");
    assert.equal(await pm.$eval("#cerca-tab-clienti", b=>b.getAttribute("aria-selected")), "true");
    await vaiA(pm, "giornata");
    await pm.click("#mg-assenza");
    await pm.waitForSelector("#as-form:not(.nascosto)");
    await pm.waitForFunction(()=>{ const r = document.getElementById("as-box").getBoundingClientRect(); return r.top >= -2 && r.top < innerHeight / 2; }, null, { timeout: 5000 });
    await pm.click("#as-form .btn-secondario");
  });

  await prova("«+ Nuovo» → Nuovo rapportino chiede «per quale lavoro?» (come il riquadro)", async()=>{
    await apriNuovo(pm);
    await pm.click("#nu-rapportino");
    await pm.waitForFunction(()=>/Nuovo rapportino/.test((document.querySelector("#sl-titolo") || {}).textContent || ""), null, { timeout: 8000 });
    assert.ok(await esiste(pm, "#nr-non-programmato"));
    await pm.click("#sl-chiudi");
    await pm.waitForSelector(foglio, { state: "detached" });
  });

  await prova("«+ Nuovo» → Nuovo cliente apre la scheda nuova (nome vuoto) da qualsiasi schermata", async()=>{
    await vaiA(pm, "altro");
    await apriNuovo(pm);
    await pm.click("#nu-cliente");
    await pm.waitForSelector("#cli-foglio:not(.nascosto) #cli-nome");
    assert.equal(await pm.inputValue("#cli-nome"), "");
    await pm.evaluate(()=>chiudiSchedaCliente());
  });

  await prova("Altro: «Stampe e report» in cima; apre la vista con ritorno ad Altro; Account più in basso", async()=>{
    await vaiA(pm, "altro");
    const gruppi = await pm.$$eval("#vista-altro .gruppo", gg=>gg.filter(g=>g.offsetParent).map(g=>g.querySelector(".gruppo-tit").textContent.trim()));
    assert.equal(gruppi[0], "Report e documenti", JSON.stringify(gruppi));
    assert.ok(gruppi.indexOf("Impostazioni") > 0, JSON.stringify(gruppi));
    await pm.click("#altro-stampe");
    await pm.waitForSelector("#vista-rapporti:not(.nascosto)");
    assert.equal(await testo(pm, "#vista-rapporti h1"), "Stampe e report");
    assert.deepEqual(await corrente(pm), ["altro"]);
    // l'operaio non ha il filtro operaio
    assert.equal(await pm.$eval("#rg-operaio", el=>!!el.offsetParent), false);
  });

  await prova("rapportino aperto: nessuna voce del menu evidenziata (si torna con Oggi o Cerca)", async()=>{
    await pm.evaluate(()=>apriRapportino("r3"));
    await pm.waitForSelector("#vista-rapportino:not(.nascosto)");
    assert.deepEqual(await corrente(pm), []);
    await vaiA(pm, "giornata");
  });

  await prova("nessun errore JavaScript (operaio)", async()=>assert.deepEqual(mario.errori, []));
  await mario.ctx.close();

  const admin = await apri(browser, base, ADMIN);
  const pa = admin.page;
  await prova("amministratore: riquadri «Nuovo intervento · Nuovo rapportino · Cerca rapportino · Cerca cliente» (Ferie nel «+ Nuovo»)", async()=>{
    assert.deepEqual(await riquadri(pa), ["Programma intervento", "Compila rapportino", "Cerca rapportino", "Cerca cliente"]);
    assert.equal(await pa.$eval("#mg-assenza", el=>!!el.offsetParent), false);
    assert.equal(await testo(pa, "#mg-cerca-rap-sotto"), "Cliente, data, operaio");
    assert.deepEqual(await vociNav(pa), ["Oggi", "Agenda", "Rapportini", "Nuovo", "Clienti", "Gestione"]);
  });
  await prova("amministratore: «+ Nuovo» con tutte e quattro le voci; Nuovo intervento apre il modulo", async()=>{
    await apriNuovo(pa);
    assert.deepEqual(await vociFoglio(pa), ["Nuovo intervento", "Nuovo rapportino", "Nuovo cliente", "Ferie, malattia o permesso"]);
    assert.match(await testo(pa, "#nu-assenza small"), /tua o di un operaio/);
    await pa.click("#nu-intervento");
    await pa.waitForSelector("#int-form:not(.nascosto)", { timeout: 8000 });
  });
  await prova("nessun errore JavaScript (amministratore)", async()=>assert.deepEqual(admin.errori, []));
  await admin.ctx.close();

  const ufficio = await apri(browser, base, UFFICIO);
  const pu = ufficio.page;
  await prova("ufficio: riquadri «Nuovo intervento · Cerca rapportino · Cerca cliente · Ferie / permesso»", async()=>{
    assert.deepEqual(await riquadri(pu), ["Programma intervento", "Cerca rapportino", "Cerca cliente", "Ferie / permesso"]);
    assert.equal(await pu.$eval("#mg-nuovo-rapportino", el=>!!el.offsetParent), false);
  });
  await prova("ufficio: «+ Nuovo» senza «Nuovo rapportino»", async()=>{
    assert.deepEqual(await vociNav(pu), ["Oggi", "Agenda", "Rapportini", "Nuovo", "Clienti", "Gestione"]);
    await apriNuovo(pu);
    assert.deepEqual(await vociFoglio(pu), ["Nuovo intervento", "Nuovo cliente", "Ferie, malattia o permesso"]);
    await pu.keyboard.press("Escape");
  });
  await prova("nessun errore JavaScript (ufficio)", async()=>assert.deepEqual(ufficio.errori, []));
  await ufficio.ctx.close();

  // computer: menu laterale, il tondo non sporge e le 4 cose stanno su una riga
  const pc = await (async()=>{
    const a = await apri(browser, base, ADMIN);
    await a.page.setViewportSize({ width: 1280, height: 800 });
    return a;
  })();
  await prova("computer: menu laterale con «Nuovo» allineato alle altre voci; riquadri su una riga", async()=>{
    const p = pc.page;
    const r = await p.$$eval(".navbar .nav-btn", bb=>bb.map(b=>{ const x = b.getBoundingClientRect(); return [Math.round(x.left), Math.round(x.top)]; }));
    assert.ok(r.every(([l])=>l === r[0][0]), JSON.stringify(r));
    const t = await p.$eval(".nav-tondo", e=>{ const a = e.getBoundingClientRect(), b = e.closest(".nav-btn").getBoundingClientRect(); return a.top >= b.top - 1 && a.bottom <= b.bottom + 1; });
    assert.ok(t);
    const tops = await p.$$eval("#mg-azioni .mg-az", bb=>bb.filter(b=>b.offsetParent).map(b=>Math.round(b.getBoundingClientRect().top)));
    assert.equal(new Set(tops).size, tops.length, JSON.stringify(tops)); // azioni a righe anche da computer
  });
  await prova("routing: hash della vista, Indietro e refresh sulla stessa vista", async()=>{
    const p = pc.page;
    await p.click('.navbar .nav-btn[data-voce="rapportini"]');
    await p.waitForSelector("#vista-cerca:not(.nascosto)");
    assert.equal(new URL(p.url()).hash, "#cerca");
    await p.goBack();
    await p.waitForSelector("#vista-giornata:not(.nascosto)");
    await p.evaluate(()=>mostraVista("altro"));
    await p.waitForSelector("#vista-altro:not(.nascosto)");
    await p.reload();
    await p.waitForSelector("#vista-altro:not(.nascosto)", { timeout: 15000 });
  });
  await prova("UX: toast non bloccante e skip link presenti", async()=>{
    const p = pc.page;
    await p.evaluate(()=>mostraToast("Prova toast"));
    await p.waitForSelector(".toast.visibile");
    assert.equal(await p.$eval(".toast", el=>el.textContent), "Prova toast");
    assert.equal(await p.$eval(".skip-link", el=>el.getAttribute("href")), "#contenuto");
  });
  await prova("nessun errore JavaScript (computer)", async()=>assert.deepEqual(pc.errori, []));
  await pc.ctx.close();
}finally{
  await browser.close();
  srv.close();
}
const falliti = risultati.filter(r=>r !== "ok").length;
console.log("\n" + (risultati.length - falliti) + "/" + risultati.length + " superati");
process.exit(falliti ? 1 : 0);
