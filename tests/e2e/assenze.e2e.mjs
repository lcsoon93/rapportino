// Test end-to-end di ferie, malattia e permessi (Playwright, Chromium) con un finto Supabase in memoria:
// riquadro in "La mia giornata" per l'operaio (solo le sue, senza scelta dell'operaio) e per l'amministratore
// (scelta dell'operaio, elenco di tutti), periodo con fine settimana saltato, giorni gia' segnati non
// toccati, permesso con orario, eliminazione di un periodo, report ore del mese (assenze per operaio e
// monte ore dovuto senza le assenze), PDF report ore e PDF dei rapportini del mese con le assenze.
// Esecuzione: node tests/e2e/assenze.e2e.mjs  (con JSPDF=<jspdf.umd.min.js 2.5.1> prova anche i PDF)
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const JSPDF = process.env.JSPDF && fs.existsSync(process.env.JSPDF) ? process.env.JSPDF : null;
const RADICE = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const TIPI = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json" };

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

const ADMIN = { id: "c0000000-0000-4000-8000-000000000001", username: "luca", nome: "Luca", cognome: "", ruolo: "admin", ruoli: ["admin", "worker"] };
const MARIO = { id: "c0000000-0000-4000-8000-000000000002", username: "mario", nome: "Mario", cognome: "", ruolo: "worker", ruoli: ["worker"] };
const OPERAI = [ADMIN, MARIO].map(u=>({ id: u.id, username: u.username, nome: u.nome, attivo: true }));
const b64u = o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = id=>b64u({ alg: "HS256", typ: "JWT" }) + "." + b64u({ sub: id, role: "authenticated", aud: "authenticated", exp: 4102444800 }) + ".x";
// stato condiviso tra i due utenti (come il database vero)
const DB = { assenze: [], rapportini: [] };
// un rapportino completato di Mario a dicembre (giornata 8-17)
DB.rapportini.push({ id: "r1", data: "2026-12-01", cliente: "Rossi Spa", indirizzo: "", stato: "completato", autore_id: MARIO.id, intervento_id: null,
  attivita: "Manutenzione", materiali: [], note: "", esito: "Completato", firmatario: "", completato_il: "2026-12-01T16:00:00Z", aggiornato_il: "2026-12-01T16:00:00Z",
  versione: 1, rapportino_operai: [{ operaio_id: MARIO.id, dalle: "08:00:00", alle: "17:00:00" }] });

function supabase(utente){
  const json = (route, corpo, status = 200)=>route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "content-range" }, body: JSON.stringify(corpo) });
  const oggetto = req=>/vnd\.pgrst\.object/.test(req.headers()["accept"] || "");
  const eq = (url, k)=>{ const v = url.searchParams.get(k); return v && v.startsWith("eq.") ? v.slice(3) : null; };
  const nelPeriodo = (url, d)=>url.searchParams.getAll("data").every(f=>{
    const [op, v] = [f.slice(0, f.indexOf(".")), f.slice(f.indexOf(".") + 1)];
    return op === "eq" ? d === v : op === "gte" ? d >= v : op === "lte" ? d <= v : true;
  });
  const gestisce = utente.ruolo === "admin";
  return async route=>{
    const req = route.request(), url = new URL(req.url()), m = req.method(), p = url.pathname;
    if(m === "OPTIONS") return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    const corpo = ()=>JSON.parse(req.postData() || "null");
    if(p === "/functions/v1/accesso") return json(route, { sessione: { access_token: jwt(utente.id), refresh_token: "r", expires_in: 3600, expires_at: 4102444800, token_type: "bearer", user: { id: utente.id, aud: "authenticated", role: "authenticated" } } });
    if(p === "/auth/v1/user") return json(route, { id: utente.id, aud: "authenticated", role: "authenticated" });
    if(p.startsWith("/auth/v1/") || p.startsWith("/functions/v1/")) return json(route, {});
    if(p.startsWith("/storage/")) return json(route, { error: "x" }, 503);
    if(p === "/rest/v1/profili"){ const prof = { ...utente, attivo: true, deve_cambiare_password: false }; return json(route, oggetto(req) ? prof : [prof]); }
    if(p === "/rest/v1/rpc/operai_attivi" || p === "/rest/v1/rpc/nomi_utenti") return json(route, OPERAI);
    if(p.startsWith("/rest/v1/rpc/")) return json(route, null);
    if(p === "/rest/v1/assenze"){
      // RLS simulata: l'operaio vede e scrive solo le sue
      const visibili = DB.assenze.filter(a=>gestisce || a.operaio_id === utente.id);
      if(m === "GET"){
        const op = eq(url, "operaio_id");
        return json(route, visibili.filter(a=>(!op || a.operaio_id === op) && nelPeriodo(url, a.data)).sort((a, b)=>a.data.localeCompare(b.data)));
      }
      if(m === "POST"){
        const righe = [].concat(corpo());
        if(righe.some(r=>!gestisce && r.operaio_id !== utente.id)) return json(route, { code: "42501", message: "new row violates row-level security policy" }, 403);
        if(righe.some(r=>DB.assenze.some(a=>a.operaio_id === r.operaio_id && a.data === r.data))) return json(route, { code: "23505", message: "duplicate key" }, 409);
        righe.forEach(r=>DB.assenze.push({ id: crypto.randomUUID(), ...r, dalle: r.dalle ? r.dalle + ":00" : null, alle: r.alle ? r.alle + ":00" : null }));
        return json(route, [], 201);
      }
      if(m === "DELETE"){
        const ids = (url.searchParams.get("id") || "").replace(/^in\.\(|\)$/g, "").split(",").map(s=>s.replace(/"/g, ""));
        const via = visibili.filter(a=>ids.includes(a.id));
        DB.assenze = DB.assenze.filter(a=>!via.includes(a));
        return json(route, via.map(a=>({ id: a.id })));
      }
    }
    if(p === "/rest/v1/rapportini" && m === "GET"){
      const f = { stato: eq(url, "stato"), autore_id: eq(url, "autore_id") };
      return json(route, DB.rapportini.filter(r=>Object.entries(f).every(([k, v])=>!v || r[k] === v) && nelPeriodo(url, r.data)));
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
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    acceptDownloads: true, timezoneId: "Europe/Rome", locale: "it-IT" });
  const gestisci = supabase(utente);
  await ctx.route(/^https?:\/\//, route=>{
    const url = route.request().url();
    if(url.startsWith(base)) return route.continue();
    if(/\.supabase\.co\//.test(url)) return gestisci(route);
    if(JSPDF && /cdnjs\.cloudflare\.com\/ajax\/libs\/jspdf\/2\.5\.1\//.test(url)) return route.fulfill({ status: 200, contentType: "text/javascript", body: fs.readFileSync(JSPDF) });
    if(/cdnjs\.cloudflare\.com/.test(url)) return route.fulfill({ status: 200, contentType: "text/javascript", body: "window.jspdf = window.jspdf || {};" });
    return route.fulfill({ status: 204, body: "" });
  });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date("2026-12-02T09:00:00Z"));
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
const visibile = (page, sel)=>page.$eval(sel, el=>!!el.offsetParent);
const attendiTesto = (page, sel, atteso)=>page.waitForFunction(([s, t])=>{ const el = document.querySelector(s); return el && el.textContent.replace(/\s+/g, " ").includes(t); }, [sel, atteso], { timeout: 8000 });

const srv = await avviaServer();
const base = "http://127.0.0.1:" + srv.address().port;
const browser = await chromium.launch();
try{
  const mario = await apri(browser, base, MARIO);
  const pm = mario.page;

  await prova("operaio: riquadro con le sue assenze, senza scelta dell'operaio", async()=>{
    await attendiTesto(pm, "#as-elenco", "Nessuna assenza");
    assert.equal(await testo(pm, "#as-titolo"), "Le mie ferie, malattia e permessi");
    await pm.click("#as-apri");
    assert.equal(await visibile(pm, "#as-operaio"), false, "l'operaio non sceglie la persona");
    assert.equal(await pm.$eval("#as-dal", el=>el.value), "2026-12-02", "oggi (data locale)");
  });

  await prova("operaio: ferie giovedì-lunedì = 3 giorni (sabato e domenica saltati), elenco raggruppato", async()=>{
    await pm.fill("#as-dal", "2026-12-03"); await pm.dispatchEvent("#as-dal", "change");
    await pm.fill("#as-al", "2026-12-07"); await pm.dispatchEvent("#as-al", "change");
    await pm.fill("#as-note", "ponte");
    await pm.click("#as-salva");
    await attendiTesto(pm, "#as-msg", "Salvato");
    assert.match(await testo(pm, "#as-msg"), /Ferie: 3 giorni/);
    assert.deepEqual(DB.assenze.map(a=>[a.operaio_id, a.data, a.tipo, a.note]).sort(), [
      [MARIO.id, "2026-12-03", "ferie", "ponte"], [MARIO.id, "2026-12-04", "ferie", "ponte"], [MARIO.id, "2026-12-07", "ferie", "ponte"]]);
    await attendiTesto(pm, "#as-elenco", "gio 03/12 – lun 07/12 (3 g.)");
    assert.equal(await visibile(pm, "#as-form"), false, "modulo chiuso dopo il salvataggio");
  });

  await prova("operaio: permesso con orario; orario mancante o al contrario rifiutati senza salvare", async()=>{
    await pm.click("#as-apri");
    await pm.click("#as-t-permesso");
    assert.equal(await visibile(pm, "#as-al"), false);
    assert.equal(await testo(pm, "#as-dal-lab"), "Giorno");
    await pm.fill("#as-dal", "2026-12-09");
    const prima = DB.assenze.length;
    await pm.click("#as-salva");
    await attendiTesto(pm, "#as-msg", "orario del permesso");
    await pm.fill("#as-dalle", "17:00"); await pm.fill("#as-alle", "14:00");
    await pm.click("#as-salva");
    await attendiTesto(pm, "#as-msg", "dopo l'inizio");
    assert.equal(DB.assenze.length, prima);
    await pm.fill("#as-dalle", "14:00"); await pm.fill("#as-alle", "17:00");
    await pm.click("#as-salva");
    await attendiTesto(pm, "#as-msg", "Salvato");
    assert.ok(DB.assenze.some(a=>a.tipo === "permesso" && a.data === "2026-12-09" && a.dalle === "14:00:00"));
    await attendiTesto(pm, "#as-elenco", "mer 09/12 · 14:00–17:00");
  });

  await prova("operaio: giorni già segnati non cambiano (avviso), gli altri si aggiungono", async()=>{
    await pm.click("#as-apri");
    await pm.click("#as-t-malattia");
    await pm.fill("#as-dal", "2026-12-07"); await pm.dispatchEvent("#as-dal", "change");
    await pm.fill("#as-al", "2026-12-08"); await pm.dispatchEvent("#as-al", "change");
    await pm.click("#as-salva");
    await attendiTesto(pm, "#as-msg", "già segnato");
    assert.equal(DB.assenze.find(a=>a.data === "2026-12-07").tipo, "ferie", "il 7 resta ferie");
    assert.equal(DB.assenze.find(a=>a.data === "2026-12-08").tipo, "malattia");
  });

  const admin = await apri(browser, base, ADMIN);
  const pa = admin.page;

  await prova("amministratore: vede le assenze di tutti con il nome e le segna per un operaio", async()=>{
    await attendiTesto(pa, "#as-elenco", "Mario");
    assert.equal(await testo(pa, "#as-titolo"), "Ferie, malattia e permessi");
    await pa.click("#as-apri");
    assert.equal(await visibile(pa, "#as-operaio"), true);
    assert.equal(await pa.$eval("#as-operaio", el=>el.value), ADMIN.id, "predefinito: sé stesso");
    await pa.selectOption("#as-operaio", MARIO.id);
    await pa.click("#as-t-malattia");
    await pa.fill("#as-dal", "2026-12-10"); await pa.dispatchEvent("#as-dal", "change");
    await pa.fill("#as-al", "2026-12-10"); await pa.dispatchEvent("#as-al", "change");
    await pa.click("#as-salva");
    await attendiTesto(pa, "#as-msg", "per Mario");
    assert.ok(DB.assenze.some(a=>a.operaio_id === MARIO.id && a.data === "2026-12-10" && a.tipo === "malattia"));
    if(process.env.SCREENSHOT){
      await pa.click("#as-apri"); await pa.click("#as-t-permesso");
      await (await pa.$("#as-box")).screenshot({ path: path.join(process.env.SCREENSHOT, "assenze-admin.png") });
      await pa.click("#as-form .btn-secondario");
    }
  });

  await prova("report ore del mese: assenze per operaio e monte ore dovuto senza le assenze", async()=>{
    await pa.evaluate(()=>{ document.getElementById("mesedata").value = "2026-12"; mostraVista("reportmese"); });
    await attendiTesto(pa, "#mesericap", "assenze");
    await pa.check("#confronta-200");
    await attendiTesto(pa, "#mesericap", "dovute");
    const t = await testo(pa, "#mesericap");
    // dicembre 2026: 23 giorni lavorativi x 9 ore = 207 ore; Mario: ferie 3 g., malattia 2 g., permesso 3 ore
    assert.match(t, /Mario \(1 g\.\)\s*9 ore/);
    assert.match(t, /assenze\s*ferie 3 g\. · malattia 2 g\. · permesso 3 ore/);
    assert.match(t, /dovute 159 ore, tolte le assenze\)\s*-150 ore/, t);   // 207 - 5 x 9 - 3 = 159; 9 - 159 = -150
  });

  if(JSPDF){
    const pdfDi = async (page, sel)=>{
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.click(sel)]);
      return fs.readFileSync(await dl.path()).toString("latin1");
    };
    await prova("PDF report ore: sezione ferie, malattia e permessi con i giorni", async()=>{
      const pdf = await pdfDi(pa, "#btn-pdf-mese");
      for(const t of ["REPORT MENSILE", "Ferie, malattia e permessi", "Mario", "ferie 3 g. \xb7 malattia 2 g. \xb7 permesso 3 ore", "03/12, 04/12, 07/12"])
        assert.ok(pdf.includes(t), "manca nel PDF: " + t);
    });
    await prova("PDF dei rapportini del mese (Mario): riepilogo e tabella delle assenze", async()=>{
      await pa.evaluate(()=>mostraVista("rapporti"));
      await pa.click("#sb-seg-mese");
      await pa.fill("#rm-mese", "2026-12");
      await pa.selectOption("#rm-operaio", MARIO.id);
      await pa.click("#rm-prepara");
      await pa.waitForSelector("#rm-condividi:not(.nascosto)", { timeout: 20000 });
      assert.match(await testo(pa, "#rm-assenze"), /Mario: ferie 3 g\. · malattia 2 g\. · permesso 3 ore/);
      const pdf = await pdfDi(pa, "#rm-condividi");
      for(const t of ["RAPPORTINI DEL MESE", "FERIE, MALATTIA E PERMESSI", "Mario", "ferie 3 g.", "03/12, 04/12"]) assert.ok(pdf.includes(t), "manca nel PDF: " + t);
    });
  } else console.log("(PDF non provati: serve JSPDF=<jspdf.umd.min.js 2.5.1>)");

  await prova("eliminazione di un periodo (con conferma) e dei soli dati visibili all'operaio", async()=>{
    await pm.evaluate(()=>mostraVista("giornata"));
    await attendiTesto(pm, "#as-elenco", "gio 03/12 – lun 07/12");
    const i = await pm.$$eval("#as-elenco .as-riga", r=>r.findIndex(x=>x.textContent.includes("03/12")));
    await pm.click(`#as-elenco .as-riga:nth-child(${i + 1}) button`);
    await attendiTesto(pm, "#as-msg", "Eliminato");
    assert.match(dialoghi.at(-1), /Eliminare ferie dal 03\/12\/2026 al 07\/12\/2026 \(3 giorni\)/);
    assert.equal(DB.assenze.filter(a=>a.tipo === "ferie").length, 0);
    assert.equal(DB.assenze.length, 3, "permesso e malattie restano");
  });

  await prova("nessun errore JavaScript", async()=>{
    assert.deepEqual(mario.errori, []);
    assert.deepEqual(admin.errori, []);
  });
}finally{
  await browser.close();
  srv.close();
}
const ok = risultati.filter(r=>r === "ok").length;
console.log("\n" + ok + "/" + risultati.length + " superati");
process.exit(ok === risultati.length ? 0 : 1);
