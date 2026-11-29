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

test("parseDuration : les formes valides restent acceptées, unité en toutes lettres comprise", () => {
  assert.equal(parseDuration("1h30m"), 90 * 60_000);
  assert.equal(parseDuration(" 1h 30m "), 90 * 60_000);
  assert.equal(parseDuration("30min"), 30 * 60_000);
  assert.equal(parseDuration("2 heures"), 2 * 3_600_000);
  assert.equal(parseDuration("90 secondes"), 90_000);
  assert.equal(parseDuration("2H"), 2 * 3_600_000);
  assert.equal(parseDuration("1d"), 86_400_000);
});
