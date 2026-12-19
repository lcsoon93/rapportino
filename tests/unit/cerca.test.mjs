// Scheda "Cerca": parole, dove si cerca, gruppi per giorno, mesi, filtro per giorno.
import test from "node:test";
import assert from "node:assert/strict";
import { corrisponde, etichettaGiornoRicerca, giornoBreve, giornoLungo, giornoSpostato, meseSpostato, nomeMeseAnno, perGiorno, periodoMese, testoIntervento, testoRapportino } from "../../js/services/cerca-logica.js";

const nomi = { m: "Mario Bianchi", g: "Gianni" };
const nome = id=>nomi[id] || "";

test("tutte le parole, senza maiuscole né accenti, in qualsiasi ordine", ()=>{
  assert.equal(corrisponde("Caffè Roma | Via Po", "roma caffe"), true);
  assert.equal(corrisponde("Caffè Roma", "roma milano"), false);
  assert.equal(corrisponde("qualsiasi", ""), true);
  assert.equal(corrisponde("qualsiasi", "  x  "), true, "parole di una lettera ignorate");
});

test("rapportino: cliente, indirizzo, lavoro, note, materiali, descrizione dell'intervento e operai", ()=>{
  const r = { cliente: "Rossi Spa", indirizzo: "Via Roma 1", attivita: "Sostituzione valvola", note: "chiave in portineria",
    materiali: [{ descrizione: "Cavo 3x1,5", quantita: 4, unita: "mt" }], interventi: { descrizione: "Perdita caldaia" },
    rapportino_operai: [{ operaio_id: "m" }, { operaio_id: "g" }] };
  const t = testoRapportino(r, nome);
  for(const q of ["rossi", "via roma", "valvola", "portineria", "cavo", "caldaia", "mario", "gianni bianchi"]) assert.ok(corrisponde(t, q), q);
  assert.equal(corrisponde(t, "verdi"), false);
  assert.doesNotThrow(()=>testoRapportino({ cliente: "X" }));
});

test("intervento: operai rimossi esclusi", ()=>{
  const i = { cliente: "Bar Centrale", descrizione: "Lavello", intervento_operai: [{ operaio_id: "m", rimosso_il: null }, { operaio_id: "g", rimosso_il: "2026-12-01" }] };
  assert.ok(corrisponde(testoIntervento(i, nome), "bar lavello mario"));
  assert.equal(corrisponde(testoIntervento(i, nome), "gianni"), false);
});

test("giorni: Oggi, Ieri, Domani, altri giorni e anni", ()=>{
  const oggi = "2026-12-17";
  assert.equal(etichettaGiornoRicerca("2026-12-17", oggi), "Oggi · giovedì 17");
  assert.equal(etichettaGiornoRicerca("2026-12-16", oggi), "Ieri · mercoledì 16");
  assert.equal(etichettaGiornoRicerca("2026-12-18", oggi), "Domani · venerdì 18");
  assert.equal(etichettaGiornoRicerca("2026-12-14", oggi), "lunedì 14 dicembre");
  assert.equal(etichettaGiornoRicerca("2025-03-03", oggi), "lunedì 3 marzo 2025");
  assert.equal(etichettaGiornoRicerca("2027-01-01", "2026-12-31"), "Domani · venerdì 1", "a cavallo d'anno");
});

test("gruppi per giorno: il più recente in alto, ordine interno conservato", ()=>{
  const g = perGiorno([{ id: 1, data: "2026-12-16" }, { id: 2, data: "2026-12-17" }, { id: 3, data: "2026-12-16" }], "2026-12-17");
  assert.deepEqual(g.map(x=>[x.etichetta, x.righe.map(r=>r.id)]), [["Oggi · giovedì 17", [2]], ["Ieri · mercoledì 16", [1, 3]]]);
  assert.deepEqual(perGiorno([], "2026-12-17"), []);
});

test("mesi", ()=>{
  assert.equal(nomeMeseAnno("2026-12"), "Dicembre 2026");
  assert.deepEqual(periodoMese("2026-02"), { dal: "2026-02-01", al: "2026-02-28" });
  assert.deepEqual(periodoMese("2028-02"), { dal: "2028-02-01", al: "2028-02-29" });
  assert.equal(meseSpostato("2026-12", 1), "2027-01");
  assert.equal(meseSpostato("2026-01", -1), "2025-12");
});

test("filtro per giorno: etichette in italiano, anno solo se diverso, giorno dopo/prima su mesi, anni e ora legale", ()=>{
  assert.equal(giornoBreve("2026-12-17", "2026-12-19"), "gio 17 dic");
  assert.equal(giornoBreve("2025-03-10", "2026-12-19"), "lun 10 mar 2025");
  assert.equal(giornoBreve("2026-12-13"), "dom 13 dic");
  assert.equal(giornoLungo("2026-12-17"), "giovedì 17 dicembre 2026");
  assert.equal(giornoLungo("2026-08-01"), "sabato 1 agosto 2026");
  assert.equal(giornoSpostato("2026-12-31", 1), "2027-01-01");
  assert.equal(giornoSpostato("2026-03-01", -1), "2026-02-28");
  assert.equal(giornoSpostato("2028-02-28", 1), "2028-02-29");
  assert.equal(giornoSpostato("2026-03-29", 1), "2026-03-30", "passaggio all'ora legale");
  assert.equal(giornoSpostato("2026-10-25", -1), "2026-10-24", "ritorno all'ora solare");
});
