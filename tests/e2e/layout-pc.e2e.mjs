// Test end-to-end del layout da computer (Playwright, Chromium, finto Supabase in memoria): da 1200 px col mouse
// l'app non e' piu' "il telefono ingrandito": menu laterale con marchio e «+ Nuovo» come pulsante, comandi
// compatti, Oggi su due colonne, Agenda con barra e settimana a sette colonne, Cerca a righe di tabella,
// dettaglio intervento in un pannello a destra, «Cosa vuoi creare?» come tendina sotto «Nuovo».
// Sul telefono resta tutto com'era (menu in basso, riquadri grandi).
// Esecuzione: node tests/e2e/layout-pc.e2e.mjs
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
const PC = { viewport: { width: 1440, height: 900 } };
const TELEFONO = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
async function apri(browser, base, utente, schermo = PC){
  const ctx = await browser.newContext({ serviceWorkers: "block", ...schermo, timezoneId: "Europe/Rome", locale: "it-IT" });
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
const rett = (page, sel)=>page.$eval(sel, el=>{ const r = el.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; });
async function vaiA(page, vista){
  await page.evaluate(v=>mostraVista(v), vista);
  await page.waitForSelector("#vista-" + vista + ":not(.nascosto)");
}

const srv = await avviaServer();
const base = "http://127.0.0.1:" + srv.address().port;
const browser = await chromium.launch();
try{
  const pc = await apri(browser, base, ADMIN);
  const p = pc.page;

  await prova("menu laterale: marchio e utente in alto, «+ Nuovo» pulsante pieno sopra le voci", async()=>{
    const nav = await rett(p, ".navbar"), top = await rett(p, ".app-top");
    assert.ok(nav.w >= 240, "menu largo " + nav.w);
    assert.ok(top.l === 0 && top.r <= nav.r && top.t === 0, JSON.stringify(top));
    const nuovo = await rett(p, '.navbar .nav-btn[data-voce="nuovo"]'), oggi = await rett(p, '.navbar .nav-btn[data-voce="giornata"]');
    assert.ok(nuovo.b <= oggi.t, "Nuovo sopra Oggi");
    assert.ok(nuovo.t >= top.b, "Nuovo sotto il marchio");
    const sfondo = await p.$eval('.navbar .nav-btn[data-voce="nuovo"]', b=>getComputedStyle(b).backgroundColor);
    assert.equal(sfondo, "rgb(8, 127, 120)");
    assert.equal(await p.$eval(".app-top .icon-btn", b=>getComputedStyle(b).display), "none");
    // il contenuto non finisce sotto il menu
    assert.ok((await rett(p, "#mg-saluto")).l > nav.r);
  });

  await prova("comandi compatti col mouse: campi e pulsanti alti al massimo 42 px", async()=>{
    const h = await p.$eval("#og-dalle", el=>el.getBoundingClientRect().height);
    assert.ok(h <= 42, "campo " + h);
    const b = await p.$$eval("#mg-lista-oggi .int-azioni .btn", bb=>bb.map(x=>x.getBoundingClientRect().height));
    assert.ok(b.length && b.every(x=>x <= 42), JSON.stringify(b));
  });

  await prova("Oggi: lavoro di oggi a sinistra e colonna laterale a destra; pulsanti delle schede non a tutta larghezza", async()=>{
    const sx = await rett(p, ".mg-principale"), dx = await rett(p, ".mg-lato");
    assert.ok(dx.l > sx.r, "colonna laterale a destra");
    assert.ok(Math.abs(dx.t - sx.t) <= 2, "stessa altezza di partenza");
    assert.ok(dx.w >= 320 && dx.w <= 380, "larghezza colonna " + dx.w);
    const compila = await p.$eval("#mg-lista-oggi .int-azioni .btn", b=>b.getBoundingClientRect().width);
    assert.ok(compila < sx.w / 2, "pulsante " + compila);
    // i numeri del giorno accanto al saluto, le 4 cose basse su una riga
    const numeri = await rett(p, "#mg-riepilogo"), saluto = await rett(p, "#vista-giornata .saluto");
    assert.ok(numeri.l > saluto.l + 300 && numeri.b <= saluto.b + 2, JSON.stringify([numeri, saluto]));
    const tiles = await p.$$eval("#mg-azioni .mg-az", bb=>bb.filter(b=>b.offsetParent).map(b=>b.getBoundingClientRect().height));
    assert.ok(tiles.every(h=>h < 90), JSON.stringify(tiles));
  });

  await prova("«+ Nuovo»: «Cosa vuoi creare?» si apre come tendina sotto il pulsante", async()=>{
    await p.click('.navbar .nav-btn[data-voce="nuovo"]');
    await p.waitForSelector(".foglio.scelta.ancorato", { timeout: 5000 });
    const b = await rett(p, '.navbar .nav-btn[data-voce="nuovo"]'), t = await rett(p, ".foglio.scelta .foglio-pannello");
    assert.ok(t.t >= b.b && t.t <= b.b + 16, JSON.stringify([b, t]));
    assert.ok(Math.abs(t.l - b.l) <= 2);
    assert.equal(await p.$$eval(".foglio.scelta .sl-voce", v=>v.length), 4);
    await p.keyboard.press("Escape");
    await p.waitForSelector(".foglio.scelta", { state: "detached" });
  });

  await prova("Agenda › Elenco: periodo, filtro e «Nuovo intervento» sulla stessa riga; viste accanto al titolo", async()=>{
    await vaiA(p, "interventi");
    const per = await rett(p, "#vista-interventi > .periodo"), nuovo = await rett(p, "#int-nuovo");
    assert.ok(Math.abs((per.t + per.b) / 2 - (nuovo.t + nuovo.b) / 2) <= 4, JSON.stringify([per, nuovo]));
    assert.ok(nuovo.w < 300, "pulsante " + nuovo.w);
    const tit = await rett(p, "#cal-testa h1"), seg = await rett(p, "#cal-testa .seg");
    assert.ok(seg.l > tit.r && seg.t < tit.b, JSON.stringify([tit, seg]));
  });

  await prova("Agenda › Settimana: sette colonne affiancate, oggi evidenziato", async()=>{
    await vaiA(p, "sett");
    await p.waitForFunction(()=>document.querySelectorAll("#sett-interventi .ag-giorno").length === 7);
    const col = await p.$$eval("#sett-interventi .ag-giorno", gg=>gg.map(g=>{ const r = g.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.left)]; }));
    assert.equal(new Set(col.map(c=>c[0])).size, 1, JSON.stringify(col));
    assert.ok(col.every((c, k)=>!k || c[1] > col[k - 1][1]));
    assert.ok(await p.$("#sett-interventi .ag-giorno.oggi .ag-riga"), "interventi di oggi nella colonna di oggi");
  });

  await prova("Cerca: schede e campo sulla stessa riga; un rapportino = una riga bassa", async()=>{
    await p.evaluate(()=>{ try{ localStorage.removeItem("cerca:scheda"); }catch(e){} apriCerca("rapportini"); });
    await p.waitForSelector("#cr-elenco .cr-riga", { timeout: 8000 });
    const seg = await rett(p, "#cerca-schede"), campo = await rett(p, "#cerca-input");
    assert.ok(campo.l > seg.r && Math.abs(campo.t - seg.t) < 12, JSON.stringify([seg, campo]));
    const righe = await p.$$eval("#cr-elenco .cr-riga", rr=>rr.map(r=>r.getBoundingClientRect().height));
    assert.ok(righe.every(h=>h <= 60), JSON.stringify(righe));
    const [nome, det] = await p.$$eval("#cr-elenco .cr-riga:first-child .cr-testi > b, #cr-elenco .cr-riga:first-child .cr-testi > small", ee=>ee.map(e=>{ const r = e.getBoundingClientRect(); return [r.left, r.top]; }));
    assert.ok(det[0] > nome[0] + 100 && Math.abs(det[1] - nome[1]) < 8, "dettagli accanto al nome");
  });

  await prova("dettaglio intervento: pannello a destra a tutta altezza", async()=>{
    await vaiA(p, "calgiorno");
    await p.waitForSelector("#cg-elenco .ag-riga", { timeout: 8000 });
    await p.click("#cg-elenco .ag-riga");
    await p.waitForFunction(()=>!/Caricamento/.test(document.querySelector("#idt-corpo").textContent), null, { timeout: 8000 });
    // a fine animazione di entrata
    await p.waitForFunction(()=>!document.querySelector("#int-dettaglio .foglio-pannello").getAnimations().length, null, { timeout: 3000 });
    const r = await rett(p, "#int-dettaglio .foglio-pannello");
    assert.equal(r.r, 1440);
    assert.ok(r.t === 0 && r.h === 900 && r.w <= 520, JSON.stringify(r));
    await p.keyboard.press("Escape");
    await p.evaluate(()=>chiudiDettaglioIntervento());
  });

  await prova("rapportino: azioni in basso a destra, allineate al contenuto", async()=>{
    await p.evaluate(()=>apriRapportino("r1"));
    await p.waitForFunction(()=>!document.querySelector("#vista-rapportino").classList.contains("nascosto") && !/Caricamento/.test(document.querySelector("#rap-msg").textContent), null, { timeout: 8000 });
    const pdf = await rett(p, "#rf-pdf"), form = await rett(p, "#rap-form");
    assert.ok(pdf.w < 200, "pulsante " + pdf.w);
    assert.ok(Math.abs(Math.max(pdf.r, (await p.$$eval("#barra-rapportino .dentro > :not(.nascosto)", bb=>Math.max(...bb.map(b=>b.getBoundingClientRect().right))))) - form.r) <= 2, "allineato a destra del modulo");
  });
  await prova("nessun errore JavaScript (computer)", async()=>assert.deepEqual(pc.errori, []));
  await pc.ctx.close();

  // telefono: invariato
  const tel = await apri(browser, base, ADMIN, TELEFONO);
  await prova("telefono: menu in basso, riquadri grandi due per riga, «Nuovo» come foglio", async()=>{
    const t = tel.page;
    const nav = await rett(t, ".navbar");
    assert.ok(nav.b === 844 && nav.w === 390, JSON.stringify(nav));
    const tiles = await t.$$eval("#mg-azioni .mg-az", bb=>bb.filter(b=>b.offsetParent).map(b=>{ const r = b.getBoundingClientRect(); return [Math.round(r.top), r.height]; }));
    assert.equal(new Set(tiles.map(x=>x[0])).size, 2);
    assert.ok(tiles.every(x=>x[1] >= 120));
    await t.click('.navbar .nav-btn[data-voce="nuovo"]');
    await t.waitForSelector(".foglio.scelta", { timeout: 5000 });
    assert.equal(await t.$(".foglio.scelta.ancorato"), null);
    await t.click("#sl-chiudi");
  });
  await prova("nessun errore JavaScript (telefono)", async()=>assert.deepEqual(tel.errori, []));
  await tel.ctx.close();
}finally{
  await browser.close();
  srv.close();
}
const ok = risultati.filter(r=>r === "ok").length;
console.log("\n" + ok + "/" + risultati.length + " superati");
process.exit(ok === risultati.length ? 0 : 1);
