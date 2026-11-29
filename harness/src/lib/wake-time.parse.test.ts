// Régression : parseDuration ignorait ce qui n'était pas « entier + unité » et rendait une durée fausse
// sans rien dire. Un réveil programmé `--in 1.5h` partait 5 h plus tard.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDuration } from "./wake-time.ts";

test("parseDuration : un nombre décimal, signé ou orphelin lève au lieu d'être mal lu", () => {
  for (const bad of ["1.5h", "0,5h", "-2h", "+2h", "2h30", "30 2m", "2h et 3m"]) {
    assert.throws(() => parseDuration(bad), /Durée invalide/, bad);
  }
});

test("parseDuration : une unité inconnue lève, même si elle commence par s, m, h ou d", () => {
  // Avant : « 2 semaines » valait 2 s, « 1 mois » 1 min, « 500ms » 500 min.
  for (const bad of ["2 semaines", "1 mois", "500ms", "2hamburgers", "3 dodos", "2 ans"]) {
    assert.throws(() => parseDuration(bad), /Durée invalide/, bad);
  }
});

test("parseDuration : une durée nulle ou démesurée lève (pas de réveil immédiat par erreur)", () => {
  for (const bad of ["0h", "0m 0s", "99999999999999999999d"]) {
    assert.throws(() => parseDuration(bad), /Durée invalide/, bad);
  }
});

test("parseDuration : les formes valides restent acceptées, unité en toutes lettres comprise", () => {
  assert.equal(parseDuration("1h30m"), 90 * 60_000);
  assert.equal(parseDuration(" 1h 30m "), 90 * 60_000);
  assert.equal(parseDuration("30min"), 30 * 60_000);
  assert.equal(parseDuration("2 heures"), 2 * 3_600_000);
  assert.equal(parseDuration("90 secondes"), 90_000);
  assert.equal(parseDuration("2H"), 2 * 3_600_000);
  assert.equal(parseDuration("1d"), 86_400_000);
  assert.equal(parseDuration("3 jours"), 3 * 86_400_000);
  assert.equal(parseDuration("1 hour 5 minutes"), 65 * 60_000);
});
