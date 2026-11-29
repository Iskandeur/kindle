// Vérifie que `npm test` du dashboard tourne bien sous le garde hors réseau (test-support/no-network.mjs).
// Lancé seul (`node --test fichier`), sans le garde, ce test est sauté.
import { test } from "node:test";
import assert from "node:assert/strict";

const opts = { skip: globalThis.__noNetworkGuard !== true && "garde hors réseau non chargé (lance la suite par npm test)" };

test("garde hors réseau : fetch vers un hôte externe échoue tout de suite", opts, async () => {
  await assert.rejects(fetch("https://example.invalid/x"), /\[no-network\]/);
});
