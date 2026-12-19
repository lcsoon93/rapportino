// Test end-to-end della scheda "Cerca" (Playwright, Chromium) con un finto Supabase in memoria:
// tre linguette (Rapportini, Clienti, Interventi) e un solo campo. Rapportini del mese o di un giorno,
// ricerca in tutti i mesi (filtro "or" sul server + tutte le parole sul telefono), filtri operaio e
// bozze, ⋯ con Apri / PDF / Elimina (spenta con il motivo), Stampa del mese; clienti con azioni
// rapide e "Nuovo cliente «…»"; interventi del mese e ricerca; ruoli; senza rete.
// Esecuzione: node tests/e2e/cerca.e2e.mjs
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const RADICE = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const TIPI = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const OGGI = "2026-12-17";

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

const ADMIN = { id: "e0000000-0000-4000-8000-000000000001", username: "luca", nome: "Luca", cognome: "", ruolo: "admin", ruoli: ["admin", "worker"] };
const MARIO = { id: "e0000000-0000-4000-8000-000000000002", username: "mario", nome: "Mario", cognome: "", ruolo: "worker", ruoli: ["worker"] };
const UFFICIO = { id: "e0000000-0000-4000-8000-000000000003", username: "anna", nome: "Anna", cognome: "", ruolo: "company", ruoli: ["company"] };
const GIANNI = { id: "e0000000-0000-4000-8000-000000000004", username: "gianni", nome: "Gianni", cognome: "", ruolo: "worker", ruoli: ["worker"] };
const OPERAI = [ADMIN, MARIO, GIANNI].map(u=>({ id: u.id, username: u.username, nome: u.nome, attivo: true }));
const b64u = o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = id=>b64u({ alg: "HS256", typ: "JWT" }) + "." + b64u({ sub: id, role: "authenticated", aud: "authenticated", exp: 4102444800 }) + ".x";
const ore = (op, d, a)=>({ operaio_id: op, dalle: d + ":00", alle: a + ":00" });
const rap = (id, data, autore, stato, cliente, intervento_id, attivita, o, foto = 0)=>({ id, intervento_id, autore_id: autore, data, cliente, indirizzo: "Via " + cliente.split(" ")[0] + " 1", cliente_id: null, telefono: "",
  tipologia: "", attivita, materiali: [], note: "", esito: "Completato", fuori_programma: false, firma: "", firmatario: "", stato,
  completato_il: stato === "completato" ? data + "T10:30:00Z" : null, versione: 1, creato_il: data + "T08:00:00Z", aggiornato_il: data + "T08:00:00Z", rapportino_operai: o, _foto: foto });
const int = (id, data, ora, cliente, descrizione, stato, operai)=>({ id, data, ora, cliente, indirizzo: "Via " + cliente.split(" ")[0] + " 1", cliente_id: null, telefono: "", descrizione,
  priorita: "normale", tipologia: "", stato, creato_il: data, _operai: operai });
const DB = {
  interventi: new Map([
    ["i1", int("i1", OGGI, "09:00:00", "Condominio Le Rose", "Manutenzione caldaia", "completato", [MARIO.id])],
    ["i2", int("i2", "2026-12-20", "14:30:00", "Studio Neri", "Clima non raffredda", "pianificato", [ADMIN.id])],
    ["i3", int("i3", "2025-03-10", "10:00:00", "Rossi Spa", "Verifica antincendio", "completato", [MARIO.id])],
    ["i4", int("i4", "2026-12-05", "08:00:00", "Bar Centrale", "Perdita lavello", "in_corso", [MARIO.id])],
    ["i5", int("i5", "2026-12-05", null, "Ferri Snc", "Sopralluogo", "pianificato", [GIANNI.id])],
  ]),
  rapportini: new Map([
    ["r1", rap("r1", OGGI, MARIO.id, "completato", "Condominio Le Rose", "i1", "Controllo caldaia centralizzata", [ore(MARIO.id, "08:00", "10:30")], 2)],
    ["r2", rap("r2", OGGI, ADMIN.id, "bozza", "Bianchi Mario", null, "Sostituzione rubinetto", [ore(ADMIN.id, "11:00", "12:30")])],
    ["r3", rap("r3", "2026-12-16", GIANNI.id, "completato", "Ferramenta Verdi Srl", null, "Posa split", [ore(GIANNI.id, "08:00", "12:00"), ore(GIANNI.id, "13:00", "16:00")], 1)],
    ["r4", rap("r4", "2026-11-20", MARIO.id, "completato", "Rossi Spa", null, "Riparazione caldaia", [ore(MARIO.id, "14:00", "16:00")])],
    ["r5", rap("r5", "2025-03-10", MARIO.id, "completato", "Rossi Spa", "i3", "Sostituzione valvola antincendio", [ore(MARIO.id, "10:00", "12:00")])],
    ["r6", rap("r6", "2026-12-10", MARIO.id, "bozza", "Bar Centrale", "i4", "Lavello: tubo da cambiare", [ore(MARIO.id, "08:00", "09:00")])],
  ]),
  clienti: ["Bianchi Mario|Corso Francia 80, Torino|333 1234567", "Condominio Le Rose|Via Roma 12, Torino|011 123456", "Rossi Spa|Strada del Drosso 140, Torino|", "Studio Neri|Via Po 33, Torino|011 776655"]
    .map((s, k)=>{ const [nome, indirizzo, telefono] = s.split("|"); return { id: "c" + k + "000000-0000-4000-8000-000000000000", nome, indirizzo, telefono, email: "", partita_iva: "", note: "", archiviato: false,
      versione: 1, creato_da: ADMIN.id, creato_il: "2026-11-01T08:00:00Z", aggiornato_il: "2026-11-01T08:00:00Z", tipologia: "azienda", referente: "", codice_fiscale: "", codice_sdi: "", pec: "", stato: "attivo", sedi: [], aggiornato_da: ADMIN.id }; }),
};
const RICHIESTE = [];            // [metodo, percorso, query]

function supabase(utente){
  const admin = utente.ruolo === "admin", pianifica = admin || utente.ruolo === "company";
  const json = (route, corpo, status = 200)=>route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "content-range" }, body: JSON.stringify(corpo) });
  const oggetto = req=>/vnd\.pgrst\.object/.test(req.headers()["accept"] || "");
  const eq = (url, k)=>{ const v = url.searchParams.get(k); return v && v.startsWith("eq.") ? v.slice(3) : null; };
  const nelPeriodo = (url, d)=>url.searchParams.getAll("data").every(f=>{
    const [op, v] = [f.slice(0, f.indexOf(".")), f.slice(f.indexOf(".") + 1)];
    return op === "eq" ? d === v : op === "gte" ? d >= v : op === "lte" ? d <= v : true;
  });
  // or=(cliente.ilike.*x*,indirizzo.ilike.*x*,...)
  const testoOk = (url, riga)=>{
    const o = url.searchParams.get("or");
    if(!o) return true;
    return o.replace(/^\(|\)$/g, "").split(",").some(c=>{
      const [col, op, ...resto] = c.split("."); const val = resto.join(".").replace(/\*/g, "").toLowerCase();
      return op === "ilike" && String(riga[col] || "").toLowerCase().includes(val);
    });
  };
  const visibileRap = r=>pianifica || r.autore_id === utente.id;
  const visibileInt = i=>pianifica || i._operai.includes(utente.id);
  const pulito = ({ _foto, _operai, ...x })=>x;
  return async route=>{
    const req = route.request(), url = new URL(req.url()), m = req.method(), p = url.pathname;
    if(m === "OPTIONS") return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if(p.startsWith("/rest/v1/") || p.startsWith("/storage/")) RICHIESTE.push([m, p, url.search]);
    if(p === "/functions/v1/accesso") return json(route, { sessione: { access_token: jwt(utente.id), refresh_token: "r", expires_in: 3600, expires_at: 4102444800, token_type: "bearer", user: { id: utente.id, aud: "authenticated", role: "authenticated" } } });
    if(p === "/auth/v1/user") return json(route, { id: utente.id, aud: "authenticated", role: "authenticated" });
    if(p.startsWith("/auth/v1/") || p.startsWith("/functions/v1/")) return json(route, {});
    if(p.startsWith("/storage/")) return m === "DELETE" ? json(route, []) : json(route, { error: "x" }, 503);
    if(p === "/rest/v1/profili"){ const prof = { ...utente, attivo: true, deve_cambiare_password: false }; return json(route, oggetto(req) ? prof : [prof]); }
    if(p === "/rest/v1/rpc/operai_attivi" || p === "/rest/v1/rpc/nomi_utenti") return json(route, OPERAI);
    if(p.startsWith("/rest/v1/rpc/")) return json(route, null);
    if(p === "/rest/v1/clienti" && m === "GET") return json(route, DB.clienti);
    if(p === "/rest/v1/interventi" && m === "GET"){
      const id = eq(url, "id");
      const elenco = [...DB.interventi.values()].filter(i=>visibileInt(i) && (!id || i.id === id) && nelPeriodo(url, i.data) && testoOk(url, i))
        .sort((a, b)=>b.data.localeCompare(a.data))
        .map(i=>({ ...pulito(i), intervento_operai: i._operai.map(o=>({ operaio_id: o, rimosso_il: null })),
          rapportini: [...DB.rapportini.values()].filter(r=>r.intervento_id === i.id && visibileRap(r)).map(r=>({ id: r.id, autore_id: r.autore_id, stato: r.stato, data: r.data, completato_il: r.completato_il, rapportino_operai: r.rapportino_operai })) }));
      return json(route, oggetto(req) ? (elenco[0] || null) : elenco);
    }
    if(p === "/rest/v1/rapportini"){
      if(m === "GET"){
        const f = { id: eq(url, "id"), stato: eq(url, "stato"), autore_id: eq(url, "autore_id"), intervento_id: eq(url, "intervento_id") };
        const elenco = [...DB.rapportini.values()].filter(r=>visibileRap(r) && Object.entries(f).every(([k, v])=>!v || r[k] === v) && nelPeriodo(url, r.data) && testoOk(url, r))
          .sort((a, b)=>b.data.localeCompare(a.data))
          .map(r=>({ ...pulito(r), interventi: r.intervento_id ? pulito(DB.interventi.get(r.intervento_id)) : null, allegati: [{ count: r._foto }] }));
        return json(route, oggetto(req) ? (elenco[0] || null) : elenco);
      }
      if(m === "DELETE"){
        const id = eq(url, "id"), r = DB.rapportini.get(id);
        const puo = r && (admin || (r.autore_id === utente.id && r.stato === "bozza" && utente.ruolo !== "company"));
        if(!puo) return json(route, []);
        DB.rapportini.delete(id);
        return json(route, [{ id }]);
      }
    }
    if(p === "/rest/v1/allegati" && m === "GET") return json(route, []);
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
const gruppi = (page, box)=>page.$$eval(box + " .cr-giorno", gg=>gg.map(g=>[g.querySelector(".gruppo-tit").textContent.trim(),
  [...g.querySelectorAll(".cr-testi b")].map(b=>b.textContent.trim())]));
async function attendiNota(page, sel, re){
  try{ await page.waitForFunction(([s, r])=>new RegExp(r).test(document.querySelector(s).textContent), [sel, re.source], { timeout: 8000 }); }
  catch(e){ throw new Error(sel + " = «" + await page.$eval(sel, el=>el.textContent) + "», atteso " + re); }
}
async function scrivi(page, testo){
  await page.fill("#cerca-input", testo);
  await page.waitForTimeout(450);                       // ricerca dopo una breve pausa
  await page.waitForFunction(()=>!/Caricamento/.test(document.querySelector("#cr-nota").textContent + document.querySelector("#ci-nota").textContent));
}
const ricerche = tab=>RICHIESTE.filter(r=>r[0] === "GET" && r[1] === "/rest/v1/" + tab);

const srv = await avviaServer();
const base = "http://127.0.0.1:" + srv.address().port;
const browser = await chromium.launch();
try{
  const admin = await apri(browser, base, ADMIN);
  const pa = admin.page;

  await prova("menu in basso: «Cerca» al posto di «Clienti»; tre linguette, Rapportini per prima", async()=>{
    const voci = await pa.$$eval(".navbar .nav-btn", bb=>bb.map(b=>b.textContent.trim()));
    assert.ok(voci.includes("Cerca") && !voci.includes("Clienti"), JSON.stringify(voci));
    await pa.click('.navbar .nav-btn[data-voce="cerca"]');
    await pa.waitForSelector("#vista-cerca:not(.nascosto)");
    assert.deepEqual(await pa.$$eval("#cerca-schede [role=tab]", bb=>bb.map(b=>[b.textContent, b.getAttribute("aria-selected")])),
      [["Rapportini", "true"], ["Clienti", "false"], ["Interventi", "false"]]);
    assert.equal(await pa.$eval('.navbar .nav-btn[data-voce="cerca"]', b=>b.getAttribute("aria-current")), "page");
  });

  await prova("senza scrivere: i rapportini del mese, i più recenti in alto, per giorno, con operai e orari", async()=>{
    await attendiNota(pa, "#cr-nota", /4 rapportini · Dicembre 2026/);
    assert.equal(await pa.inputValue("#cr-mese"), "2026-12");
    assert.equal(await testo(pa, "#cr-mese-testo"), "Dicembre 2026", "mese scritto in italiano");
    assert.deepEqual(await gruppi(pa, "#cr-elenco"), [
      ["Oggi · giovedì 17", ["Condominio Le Rose", "Bianchi Mario"]],
      ["Ieri · mercoledì 16", ["Ferramenta Verdi Srl"]],
      ["giovedì 10 dicembre", ["Bar Centrale"]]]);
    const r3 = await testo(pa, '#cr-elenco .cr-riga:has-text("Ferramenta Verdi")');
    assert.match(r3, /Gianni 08:00–12:00 \/ 13:00–16:00 · Posa split/);
    assert.match(r3, /Completato.*1 foto.*Non programmato/);
    assert.match(await testo(pa, '#cr-elenco .cr-riga:has-text("Condominio")'), /Mario 08:00–10:30.*2 foto/);
    assert.equal(await pa.isVisible("#cr-stampa"), true, "Stampa il mese");
  });

  await prova("‹ mese precedente: solo novembre", async()=>{
    await pa.click('#cr-mese-box [aria-label="Mese precedente"]');
    await attendiNota(pa, "#cr-nota", /1 rapportino · Novembre 2026/);
    assert.deepEqual(await gruppi(pa, "#cr-elenco"), [["venerdì 20 novembre", ["Rossi Spa"]]]);
    assert.equal(await testo(pa, "#cr-mese-testo"), "Novembre 2026");
    await pa.click('#cr-mese-box [aria-label="Mese successivo"]');
    await attendiNota(pa, "#cr-nota", /Dicembre 2026/);
  });

  await prova("scrivendo si cerca in tutti i mesi (anche anni passati), tutte le parole, senza accenti né maiuscole", async()=>{
    await scrivi(pa, "VALVOLA");
    await attendiNota(pa, "#cr-nota", /1 rapportino in tutti i mesi/);
    { const g = await gruppi(pa, "#cr-elenco"); assert.deepEqual(g, [["lunedì 10 marzo 2025", ["Rossi Spa"]]], JSON.stringify(g)); }
    assert.equal(await pa.isVisible("#cr-mese-box"), false, "il mese non conta mentre si cerca");
    const ultima = ricerche("rapportini").at(-1)[2];
    assert.match(decodeURIComponent(ultima), /or=\(cliente\.ilike\.\*VALVOLA\*/, ultima);
    assert.doesNotMatch(ultima, /data=gte/, "nessun limite di date");
    await scrivi(pa, "rossi caldaia");
    await attendiNota(pa, "#cr-nota", /1 rapportino in tutti i mesi/);
    { const g = await gruppi(pa, "#cr-elenco"); assert.deepEqual(g, [["venerdì 20 novembre", ["Rossi Spa"]]], "anche «rossi», non solo «caldaia» " + JSON.stringify(g)); }
    await scrivi(pa, "gianni split");                        // nome dell'operaio: controllato sul telefono
    await attendiNota(pa, "#cr-nota", /1 rapportino/);
    assert.match(decodeURIComponent(ricerche("rapportini").at(-1)[2]), /ilike\.\*split\*/);
    await scrivi(pa, "mario");                                // solo un nome: suoi lavori e cliente "Bianchi Mario"
    await attendiNota(pa, "#cr-nota", /5 rapportini in tutti i mesi/);
    assert.doesNotMatch(ricerche("rapportini").at(-1)[2], /or=/, "nessun filtro di testo sul server");
    assert.equal(await pa.isVisible("#cr-stampa"), false, "stampa del mese solo senza testo");
    await scrivi(pa, "nessunacorrispondenza");
    await attendiNota(pa, "#cr-nota", /0 rapportini/);
    assert.match(await testo(pa, "#cr-elenco"), /Nessun rapportino/);
    await scrivi(pa, "");
    await attendiNota(pa, "#cr-nota", /4 rapportini · Dicembre 2026/);
  });

  await prova("filtri rapidi: operaio e solo bozze", async()=>{
    await pa.waitForFunction(()=>document.querySelectorAll("#cr-operaio option").length === 4);
    await pa.selectOption("#cr-operaio", MARIO.id);
    await attendiNota(pa, "#cr-nota", /2 rapportini · Dicembre/);
    assert.deepEqual((await gruppi(pa, "#cr-elenco")).flatMap(g=>g[1]), ["Condominio Le Rose", "Bar Centrale"]);
    await pa.click("#cr-bozze");
    await attendiNota(pa, "#cr-nota", /1 rapportino · Dicembre/);
    assert.equal(await pa.getAttribute("#cr-bozze", "aria-pressed"), "true");
    assert.deepEqual((await gruppi(pa, "#cr-elenco")).flatMap(g=>g[1]), ["Bar Centrale"]);
    await pa.selectOption("#cr-operaio", "");
    await attendiNota(pa, "#cr-nota", /2 rapportini · Dicembre/);
    await pa.click("#cr-bozze");
    await attendiNota(pa, "#cr-nota", /4 rapportini · Dicembre/);
  });

  await prova("filtro per giorno: solo quel giorno, ‹ › tra i giorni, × torna al mese; il server legge solo quel giorno", async()=>{
    assert.equal(await testo(pa, "#cr-giorno-testo"), "Giorno");
    assert.equal(await pa.isVisible("#cr-giorno-togli"), false);
    await pa.fill("#cr-giorno", "2026-12-16"); await pa.dispatchEvent("#cr-giorno", "change");
    await attendiNota(pa, "#cr-nota", /1 rapportino · mercoledì 16 dicembre 2026/);
    assert.deepEqual(await gruppi(pa, "#cr-elenco"), [["Ieri · mercoledì 16", ["Ferramenta Verdi Srl"]]]);
    assert.equal(await testo(pa, "#cr-giorno-testo"), "mer 16 dic");
    assert.equal(await pa.isVisible("#cr-mese-box"), false, "il mese lascia il posto al giorno");
    assert.ok(await pa.$eval("#cr-giorno-box", el=>el.classList.contains("attivo")));
    const q = decodeURIComponent(ricerche("rapportini").at(-1)[2]);
    assert.match(q, /data=gte\.2026-12-16/, q); assert.match(q, /data=lte\.2026-12-16/, q);
    assert.equal(await testo(pa, "#cr-stampa-testo"), "Stampa il giorno (PDF)");
    await pa.click("#cr-giorno-dopo");
    await attendiNota(pa, "#cr-nota", /2 rapportini · giovedì 17 dicembre 2026/);
    await pa.click("#cr-giorno-dopo");
    await attendiNota(pa, "#cr-nota", /0 rapportini · venerdì 18 dicembre 2026/);
    assert.match(await testo(pa, "#cr-elenco"), /Cambia giorno/);
    assert.equal(await pa.isVisible("#cr-stampa"), false);
    // insieme a operaio e solo bozze
    await pa.click("#cr-giorno-prima");
    await attendiNota(pa, "#cr-nota", /2 rapportini · giovedì 17/);
    await pa.selectOption("#cr-operaio", MARIO.id);
    await attendiNota(pa, "#cr-nota", /1 rapportino · giovedì 17/);
    assert.deepEqual((await gruppi(pa, "#cr-elenco")).flatMap(g=>g[1]), ["Condominio Le Rose"]);
    await pa.selectOption("#cr-operaio", "");
    await pa.click("#cr-bozze");
    await attendiNota(pa, "#cr-nota", /1 rapportino · giovedì 17/);
    assert.deepEqual((await gruppi(pa, "#cr-elenco")).flatMap(g=>g[1]), ["Bianchi Mario"]);
    await pa.click("#cr-bozze");
    await attendiNota(pa, "#cr-nota", /2 rapportini · giovedì 17/);
    // un giorno di un altro mese porta lì anche il mese
    await pa.fill("#cr-giorno", "2026-11-20"); await pa.dispatchEvent("#cr-giorno", "change");
    await attendiNota(pa, "#cr-nota", /1 rapportino · venerdì 20 novembre 2026/);
    assert.equal(await pa.inputValue("#cr-mese"), "2026-11");
    // scrivendo, il giorno non conta (si cerca in tutti i mesi); cancellando il testo torna
    await scrivi(pa, "valvola");
    await attendiNota(pa, "#cr-nota", /1 rapportino in tutti i mesi/);
    assert.equal(await pa.isVisible("#cr-giorno-box"), false);
    await scrivi(pa, "");
    await attendiNota(pa, "#cr-nota", /venerdì 20 novembre 2026/);
    // ×: tutto il mese del giorno scelto
    await pa.click("#cr-giorno-togli");
    await attendiNota(pa, "#cr-nota", /1 rapportino · Novembre 2026/);
    assert.equal(await testo(pa, "#cr-giorno-testo"), "Giorno");
    assert.equal(await pa.isVisible("#cr-mese-box"), true);
    await pa.click('#cr-mese-box [aria-label="Mese successivo"]');
    await attendiNota(pa, "#cr-nota", /4 rapportini · Dicembre 2026/);
  });

  await prova("⋯ sulla riga: Apri, Scarica PDF, Elimina; eliminazione con conferma e riepilogo", async()=>{
    await pa.click('#cr-elenco .cr-riga:has-text("Ferramenta Verdi") .cr-tre');
    await pa.waitForSelector(".tendina-menu");
    assert.deepEqual(await pa.$$eval(".tendina-voce b", bb=>bb.map(b=>b.textContent)), ["Apri", "Scarica PDF", "Elimina rapportino"]);
    await pa.click("#cr-m-elimina");
    await pa.waitForSelector(".foglio.conferma");
    const t = await testo(pa, "#cf-corpo");
    assert.match(t, /Ferramenta Verdi Srl/);
    assert.match(t, /Gianni 08:00–12:00, Gianni 13:00–16:00 \(7 ore\)/, t);
    assert.match(t, /Completato · 1 foto · non collegato a un intervento/, t);
    await pa.click("#cf-si");
    await attendiTesto(pa, "#avviso-breve", "Rapportino eliminato.");
    await attendiNota(pa, "#cr-nota", /3 rapportini · Dicembre/);
    assert.equal(DB.rapportini.has("r3"), false);
    assert.equal(await pa.$eval("#vista-cerca", el=>el.classList.contains("nascosto")), false, "resta in Cerca");
  });

  await prova("tocco sulla riga: apre il rapportino; Indietro torna a Cerca", async()=>{
    await pa.click('#cr-elenco .cr-riga:has-text("Bianchi Mario") .cr-apri');
    await pa.waitForFunction(()=>!document.querySelector("#vista-rapportino").classList.contains("nascosto") && !/Caricamento/.test(document.querySelector("#rap-msg").textContent));
    assert.equal(await pa.inputValue("#rf-cliente"), "Bianchi Mario");
    await pa.click("#vista-rapportino .indietro");
    await pa.waitForSelector("#vista-cerca:not(.nascosto)");
    await attendiNota(pa, "#cr-nota", /3 rapportini · Dicembre/);
  });

  await prova("«Stampa il mese (PDF)»: porta alla stampa del mese con mese e operaio scelti", async()=>{
    await pa.selectOption("#cr-operaio", MARIO.id);
    await attendiNota(pa, "#cr-nota", /2 rapportini · Dicembre/);
    await pa.click("#cr-stampa");
    await pa.waitForSelector("#vista-rapporti:not(.nascosto)");
    assert.equal(await pa.isVisible("#sb-mese"), true);
    assert.equal(await pa.inputValue("#rm-mese"), "2026-12");
    assert.equal(await pa.inputValue("#rm-operaio"), MARIO.id);
    await pa.waitForFunction(()=>document.querySelector("#rm-msg").textContent.trim() || document.querySelector("#rm-esito").textContent.trim(), null, { timeout: 8000 });
    await pa.evaluate(()=>apriCerca());
    await pa.selectOption("#cr-operaio", "");
  });

  await prova("«Stampa il giorno (PDF)»: porta alla stampa del giorno con giorno e operaio scelti", async()=>{
    await pa.fill("#cr-giorno", OGGI); await pa.dispatchEvent("#cr-giorno", "change");
    await pa.selectOption("#cr-operaio", MARIO.id);
    await attendiNota(pa, "#cr-nota", /1 rapportino · giovedì 17 dicembre 2026/);
    await pa.click("#cr-stampa");
    await pa.waitForSelector("#vista-rapporti:not(.nascosto)");
    assert.equal(await pa.isVisible("#sb-giorno"), true);
    assert.equal(await pa.inputValue("#rg-data"), OGGI);
    assert.equal(await pa.inputValue("#rg-operaio"), MARIO.id);
    await pa.waitForFunction(()=>document.querySelector("#rg-msg").textContent.trim() || document.querySelector("#rg-esito").textContent.trim(), null, { timeout: 8000 });
    await pa.evaluate(()=>apriCerca());
    await pa.selectOption("#cr-operaio", "");
    await pa.click("#cr-giorno-togli");
    await attendiNota(pa, "#cr-nota", /· Dicembre 2026/);
  });

  await prova("Clienti: un solo campo, azioni rapide sulla riga, «Nuovo cliente «…»» se non c'è", async()=>{
    await pa.click("#cerca-tab-clienti");
    await pa.waitForSelector("#anag-elenco .cli-riga");
    assert.equal(await pa.isVisible("#cerca-p-rapportini"), false);
    assert.equal(await pa.getAttribute("#cerca-input", "placeholder"), "Nome, indirizzo, telefono…");
    await pa.fill("#cerca-input", "ros");
    await pa.waitForFunction(()=>document.querySelectorAll("#anag-elenco .cli-riga").length === 2);
    const rose = '#anag-elenco .cli-voce:has-text("Condominio Le Rose")';
    assert.deepEqual(await pa.$$eval(rose + " .chip-az", bb=>bb.map(b=>b.textContent.trim())), ["Chiama", "Intervento", "Rapportino", "Storico"]);
    assert.equal(await pa.getAttribute(rose + " a.chip-az", "href"), "tel:011123456");
    assert.deepEqual(await pa.$$eval('#anag-elenco .cli-voce:has-text("Rossi Spa") .chip-az', bb=>bb.map(b=>b.textContent.trim())), ["Intervento", "Rapportino", "Storico"], "senza telefono niente «Chiama»");
    assert.equal(await esiste(pa, "#anag-nuovo-nome"), true);
    await pa.fill("#cerca-input", "Rossi Spa");
    await pa.waitForFunction(()=>document.querySelectorAll("#anag-elenco .cli-riga").length === 1);
    assert.equal(await esiste(pa, "#anag-nuovo-nome"), false, "nome già presente: niente proposta");
    await pa.fill("#cerca-input", "Zeta Impianti");
    await pa.waitForSelector("#anag-nuovo-nome");
    assert.equal(await testo(pa, "#anag-nuovo-nome"), "Nuovo cliente «Zeta Impianti»");
    await pa.click("#anag-nuovo-nome");
    await pa.waitForSelector("#cli-foglio:not(.nascosto) #cli-nome");
    assert.equal(await pa.inputValue("#cli-nome"), "Zeta Impianti");
    await pa.evaluate(()=>chiudiSchedaCliente());
  });

  await prova("Clienti → «Intervento»: modulo del nuovo intervento già compilato", async()=>{
    await pa.fill("#cerca-input", "studio");
    await pa.waitForFunction(()=>document.querySelectorAll("#anag-elenco .cli-riga").length === 1);
    await pa.click('#anag-elenco .chip-az[data-rapida="intervento"]');
    await pa.waitForSelector("#int-form:not(.nascosto)");
    assert.equal(await pa.inputValue("#int-cliente"), "Studio Neri");
    await pa.evaluate(()=>{ chiudiModuloIntervento(); apriCerca(); });
    await pa.waitForSelector("#vista-cerca:not(.nascosto)");
    assert.equal(await pa.getAttribute("#cerca-tab-clienti", "aria-selected"), "true", "linguetta ricordata");
  });

  await prova("Interventi: del mese in ordine di agenda; scrivendo in tutte le date; tocco = scheda dell'intervento", async()=>{
    await pa.fill("#cerca-input", "");
    await pa.click("#cerca-tab-interventi");
    await attendiNota(pa, "#ci-nota", /4 interventi · Dicembre 2026/);
    assert.deepEqual(await gruppi(pa, "#ci-elenco"), [
      ["sabato 5 dicembre", ["Bar Centrale", "Ferri Snc"]],
      ["Oggi · giovedì 17", ["Condominio Le Rose"]],
      ["domenica 20 dicembre", ["Studio Neri"]]]);
    assert.match(await testo(pa, '#ci-elenco .cr-riga:has-text("Bar Centrale")'), /08:00\s*Bar Centrale\s*Perdita lavello · Mario\s*In corso/);
    await scrivi(pa, "antincendio");
    await attendiNota(pa, "#ci-nota", /1 intervento in tutte le date/);
    assert.deepEqual(await gruppi(pa, "#ci-elenco"), [["lunedì 10 marzo 2025", ["Rossi Spa"]]]);
    await pa.click("#ci-elenco .cr-apri");
    await pa.waitForSelector("#int-dettaglio:not(.nascosto)");
    await attendiTesto(pa, "#int-dettaglio", "Rossi Spa");
    await pa.evaluate(()=>chiudiDettaglioIntervento());
  });

  await prova("Interventi: filtro per giorno in ordine di agenda, comune con i Rapportini", async()=>{
    await scrivi(pa, "");
    await pa.click("#cerca-tab-interventi");
    await attendiNota(pa, "#ci-nota", /4 interventi · Dicembre 2026/);
    await pa.fill("#ci-giorno", "2026-12-05"); await pa.dispatchEvent("#ci-giorno", "change");
    await attendiNota(pa, "#ci-nota", /2 interventi · sabato 5 dicembre 2026/);
    assert.deepEqual(await gruppi(pa, "#ci-elenco"), [["sabato 5 dicembre", ["Bar Centrale", "Ferri Snc"]]]);
    const q = decodeURIComponent(ricerche("interventi").at(-1)[2]);
    assert.match(q, /data=gte\.2026-12-05/, q); assert.match(q, /data=lte\.2026-12-05/, q);
    await pa.click("#cerca-tab-rapportini");
    await attendiNota(pa, "#cr-nota", /0 rapportini · sabato 5 dicembre 2026/);
    assert.equal(await testo(pa, "#cr-giorno-testo"), "sab 5 dic");
    await pa.click("#cr-giorno-togli");
    await attendiNota(pa, "#cr-nota", /· Dicembre 2026/);
    await pa.click("#cerca-tab-interventi");
    await attendiNota(pa, "#ci-nota", /4 interventi · Dicembre 2026/);
    assert.equal(await testo(pa, "#ci-giorno-testo"), "Giorno");
  });

  await prova("linguette con le frecce della tastiera", async()=>{
    await pa.focus("#cerca-tab-interventi");
    await pa.keyboard.press("ArrowRight");
    assert.equal(await pa.getAttribute("#cerca-tab-rapportini", "aria-selected"), "true");
    assert.equal(await pa.evaluate(()=>document.activeElement.id), "cerca-tab-rapportini");
    await pa.keyboard.press("ArrowLeft");
    assert.equal(await pa.getAttribute("#cerca-tab-interventi", "aria-selected"), "true");
    await pa.click("#cerca-tab-rapportini");
  });

  await prova("senza rete: messaggio chiaro", async()=>{
    await pa.context().setOffline(true);
    try{
      await scrivi(pa, "rossi");
      await attendiNota(pa, "#cr-nota", /Senza rete la ricerca non è disponibile/);
    }finally{ await pa.context().setOffline(false); }
    await scrivi(pa, "");
  });
  await prova("nessun errore JavaScript (admin)", async()=>assert.deepEqual(admin.errori, []));
  await admin.ctx.close();

  const mario = await apri(browser, base, MARIO);
  const pm = mario.page;
  await prova("operaio: «Cerca» nel menu; solo i suoi rapportini, senza filtro operaio; Elimina solo sulle sue bozze", async()=>{
    await pm.click('.navbar .nav-btn[data-voce="cerca"]');
    await pm.click("#cerca-tab-rapportini");
    await attendiNota(pm, "#cr-nota", /2 rapportini · Dicembre 2026/);
    assert.equal(await pm.isVisible("#cr-operaio"), false);
    assert.match(await testo(pm, '#cr-elenco .cr-riga:has-text("Condominio")'), /Condominio Le Rose\s*08:00–10:30 ·/, "orari senza il proprio nome");
    await pm.click('#cr-elenco .cr-riga:has-text("Condominio") .cr-tre');
    await pm.waitForSelector("#cr-m-elimina.spenta");
    assert.match(await testo(pm, "#cr-m-elimina"), /Già completato: può eliminarlo solo l'amministratore/);
    await pm.click("#cr-m-elimina", { force: true });
    assert.equal(await esiste(pm, ".foglio.conferma"), false, "voce spenta: nessuna conferma");
    await pm.keyboard.press("Escape");
    await pm.click('#cr-elenco .cr-riga:has-text("Bar Centrale") .cr-tre');
    assert.equal(await pm.$eval("#cr-m-elimina", el=>el.classList.contains("spenta")), false);
    await pm.keyboard.press("Escape");
  });
  await prova("nessun errore JavaScript (operaio)", async()=>assert.deepEqual(mario.errori, []));
  await mario.ctx.close();

  const ufficio = await apri(browser, base, UFFICIO);
  const pu = ufficio.page;
  await prova("ufficio: vede tutti i rapportini, nel ⋯ niente Elimina", async()=>{
    await pu.click('.navbar .nav-btn[data-voce="cerca"]');
    await pu.click("#cerca-tab-rapportini");
    await attendiNota(pu, "#cr-nota", /3 rapportini · Dicembre 2026/);
    await pu.click("#cr-elenco .cr-tre");
    await pu.waitForSelector(".tendina-menu");
    assert.deepEqual(await pu.$$eval(".tendina-voce b", bb=>bb.map(b=>b.textContent)), ["Apri", "Scarica PDF"]);
    await pu.keyboard.press("Escape");
    await pu.click("#cerca-tab-clienti");
    await pu.waitForSelector("#anag-elenco .chip-az");
    assert.equal(await esiste(pu, '#anag-elenco .chip-az[data-rapida="rapportino"]'), false, "l'ufficio non compila rapportini");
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
