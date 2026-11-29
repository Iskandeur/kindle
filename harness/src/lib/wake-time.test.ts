import { test } from "node:test";
import assert from "node:assert/strict";
import { computeDueAt, nextOccurrence, parseDuration } from "./wake-time.ts";

const NOW = Date.UTC(2026, 10, 29, 12, 0, 0);

test("parseDuration : unités seules et combinées", () => {
  assert.equal(parseDuration("90s"), 90_000);
  assert.equal(parseDuration("30m"), 30 * 60_000);
  assert.equal(parseDuration("2h"), 2 * 3_600_000);
  assert.equal(parseDuration("1d"), 86_400_000);
  assert.equal(parseDuration("1h30m"), 90 * 60_000);
  assert.equal(parseDuration("1h 30m"), 90 * 60_000, "un espace entre les morceaux");
  assert.equal(parseDuration("2 h"), 2 * 3_600_000, "un espace avant l'unité");
});

test("parseDuration : une entrée sans durée lève, avec un exemple dans le message", () => {
  for (const bad of ["", "demain", "2", "h", "2x"]) {
    assert.throws(() => parseDuration(bad), /Durée invalide/, bad);
  }
});

test("computeDueAt : --in part de now, --at est absolu et l'emporte", () => {
  assert.equal(computeDueAt({ in: "2h" }, NOW), NOW + 2 * 3_600_000);
  const at = "2026-12-01T09:00:00+01:00";
  assert.equal(computeDueAt({ at }, NOW), Date.parse(at));
  assert.equal(computeDueAt({ at, in: "2h" }, NOW), Date.parse(at));
});

test("computeDueAt : --at illisible ou aucune échéance lève", () => {
  assert.throws(() => computeDueAt({ at: "mardi" }, NOW), /--at invalide/);
  assert.throws(() => computeDueAt({}, NOW), /fournis --in/);
});

test("nextOccurrence : cas nominal, le créneau suivant", () => {
  const rec = 3_600_000;
  assert.equal(nextOccurrence(NOW, rec, NOW), NOW + rec);
  assert.equal(nextOccurrence(NOW, rec, NOW + 10), NOW + rec);
});

test("nextOccurrence : après une panne, saute au prochain créneau FUTUR, sans rafale", () => {
  const rec = 3_600_000;
  // Daemon arrêté 5 h 20 : les créneaux ratés ne sont pas rejoués un par un.
  const now = NOW + 5 * rec + 20 * 60_000;
  assert.equal(nextOccurrence(NOW, rec, now), NOW + 6 * rec);
});

test("nextOccurrence : un now pile sur un créneau rend le créneau d'après (strictement futur)", () => {
  const rec = 60_000;
  for (const k of [1, 2, 7]) {
    const next = nextOccurrence(NOW, rec, NOW + k * rec);
    assert.equal(next, NOW + (k + 1) * rec);
    assert.ok(next > NOW + k * rec);
  }
});

test("nextOccurrence : le résultat reste aligné sur la grille de la récurrence", () => {
  const rec = 7 * 60_000;
  for (let i = 0; i < 50; i++) {
    const now = NOW + i * 137_000;
    const next = nextOccurrence(NOW, rec, now);
    assert.ok(next > now);
    assert.ok(next - now <= rec);
    assert.equal((next - NOW) % rec, 0);
  }
});
