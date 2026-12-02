// Assenze (ferie, malattia, permesso): preparazione delle righe, ore, riepilogo per operaio, raggruppamento.
import { test } from "node:test";
import assert from "node:assert/strict";
import { GIORNATA_MINUTI, MAX_GIORNI_PERIODO, etichettaAssenza, giorniPeriodo, lavorativo, minutiAssenza, preparaAssenze,
  raggruppaAssenze, riepilogoAssenze, testoRiepilogoAssenze } from "../../js/services/assenze-logica.js";

const oreTesto = m=>Math.floor(m / 60) + "h" + (m % 60 ? String(m % 60).padStart(2, "0") : "");

test("ferie e malattia: un periodo diventa i soli giorni lunedì-venerdì; un giorno solo vale anche di sabato", ()=>{
  // venerdì 4 - martedì 8 dicembre 2026: sabato e domenica esclusi
  const p = preparaAssenze({ tipo: "ferie", dal: "2026-12-04", al: "2026-12-08", note: "  natale  " });
  assert.equal(p.errore, "");
  assert.deepEqual(p.righe.map(r=>r.data), ["2026-12-04", "2026-12-07", "2026-12-08"]);
  assert.deepEqual(p.righe[0], { data: "2026-12-04", tipo: "ferie", dalle: null, alle: null, note: "natale" });
  assert.deepEqual(preparaAssenze({ tipo: "malattia", dal: "2026-12-05", al: "" }).righe.map(r=>r.data), ["2026-12-05"], "sabato scelto da solo");
  assert.match(preparaAssenze({ tipo: "ferie", dal: "2026-12-05", al: "2026-12-06" }).errore, /giorni lavorativi/);
  assert.match(preparaAssenze({ tipo: "ferie", dal: "2026-12-08", al: "2026-12-04" }).errore, /prima del primo/);
  assert.match(preparaAssenze({ tipo: "ferie", dal: "2026-12-01", al: "2027-03-01" }).errore, /troppo lungo/);
  assert.equal(preparaAssenze({ tipo: "ferie", dal: "2026-12-01", al: "2027-01-31" }).errore, "", MAX_GIORNI_PERIODO + " giorni ammessi");
  assert.match(preparaAssenze({ tipo: "vacanza", dal: "2026-12-01" }).errore, /ferie, malattia o permesso/);
  assert.match(preparaAssenze({ tipo: "ferie", dal: "2026-02-30" }).errore, /primo giorno/);
});

test("permesso: un giorno con orario valido", ()=>{
  const p = preparaAssenze({ tipo: "permesso", dal: "2026-12-09", al: "2026-12-20", dalle: "14:00", alle: "17:30" });
  assert.deepEqual(p.righe, [{ data: "2026-12-09", tipo: "permesso", dalle: "14:00", alle: "17:30", note: "" }], "il campo «al» non conta");
  assert.match(preparaAssenze({ tipo: "permesso", dal: "2026-12-09", dalle: "", alle: "" }).errore, /orario del permesso/);
  assert.match(preparaAssenze({ tipo: "permesso", dal: "2026-12-09", dalle: "17:00", alle: "14:00" }).errore, /dopo l'inizio/);
  assert.match(preparaAssenze({ tipo: "permesso", dal: "" }).errore, /giorno del permesso/);
});

test("ore di assenza, etichette, giorni del periodo", ()=>{
  assert.equal(minutiAssenza({ tipo: "ferie" }), GIORNATA_MINUTI);
  assert.equal(minutiAssenza({ tipo: "malattia" }), 540);
  assert.equal(minutiAssenza({ tipo: "permesso", dalle: "14:00", alle: "17:30" }), 210);
  assert.equal(minutiAssenza({ tipo: "permesso", dalle: "06:00", alle: "20:00" }), 540, "al massimo una giornata");
  assert.equal(etichettaAssenza({ tipo: "permesso", dalle: "14:00:00", alle: "17:00:00" }), "Permesso 14:00–17:00");
  assert.equal(etichettaAssenza({ tipo: "malattia" }), "Malattia");
  assert.deepEqual(giorniPeriodo("2026-12-30", "2027-01-02"), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.equal(lavorativo("2026-12-05"), false);
  assert.equal(lavorativo("2026-12-07"), true);
});

test("riepilogo per operaio: giorni di ferie e malattia, ore di permesso, minuti da togliere dal monte ore (solo feriali)", ()=>{
  const nomi = { m: "Mario", a: "Anna" };
  const r = riepilogoAssenze([
    { operaio_id: "m", data: "2026-12-07", tipo: "ferie" }, { operaio_id: "m", data: "2026-12-04", tipo: "ferie" },
    { operaio_id: "m", data: "2026-12-05", tipo: "malattia" },          // sabato: conta tra i giorni, non nel monte ore
    { operaio_id: "m", data: "2026-12-09", tipo: "permesso", dalle: "14:00", alle: "17:00" },
    { operaio_id: "a", data: "2026-12-10", tipo: "malattia" },
  ], id=>nomi[id]);
  assert.deepEqual(r.Mario, { ferie: 2, malattia: 1, permessi: 1, permessoMinuti: 180, minuti: 2 * 540 + 180, giorni: ["2026-12-04", "2026-12-05", "2026-12-07", "2026-12-09"] });
  assert.equal(r.Anna.minuti, 540);
  assert.equal(testoRiepilogoAssenze(r.Mario, oreTesto), "ferie 2 g. · malattia 1 g. · permesso 3h");
  assert.equal(testoRiepilogoAssenze(undefined, oreTesto), "");
});

test("raggruppamento: giorni consecutivi (anche a cavallo del fine settimana) diventano un periodo; permessi separati", ()=>{
  const g = raggruppaAssenze([
    { id: 1, operaio_id: "m", data: "2026-12-04", tipo: "ferie", note: "" }, { id: 2, operaio_id: "m", data: "2026-12-07", tipo: "ferie", note: "" },
    { id: 3, operaio_id: "m", data: "2026-12-08", tipo: "ferie", note: "" }, { id: 4, operaio_id: "m", data: "2026-12-10", tipo: "ferie", note: "" },
    { id: 5, operaio_id: "a", data: "2026-12-07", tipo: "ferie", note: "" },
    { id: 6, operaio_id: "m", data: "2026-12-11", tipo: "malattia", note: "" },
    { id: 7, operaio_id: "m", data: "2026-12-14", tipo: "permesso", dalle: "08:00", alle: "10:00", note: "" },
    { id: 8, operaio_id: "m", data: "2026-12-15", tipo: "permesso", dalle: "08:00", alle: "10:00", note: "" },
  ]);
  assert.deepEqual(g.map(x=>[x.operaio_id, x.tipo, x.dal, x.al, x.giorni, x.ids]), [
    ["m", "ferie", "2026-12-04", "2026-12-08", 3, [1, 2, 3]],
    ["a", "ferie", "2026-12-07", "2026-12-07", 1, [5]],
    ["m", "ferie", "2026-12-10", "2026-12-10", 1, [4]],          // mercoledì 9 lavorato: periodo nuovo
    ["m", "malattia", "2026-12-11", "2026-12-11", 1, [6]],
    ["m", "permesso", "2026-12-14", "2026-12-14", 1, [7]],
    ["m", "permesso", "2026-12-15", "2026-12-15", 1, [8]],
  ]);
});
