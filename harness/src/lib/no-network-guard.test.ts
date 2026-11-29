// Vérifie que `npm test` tourne bien sous le garde hors réseau (test-support/no-network.mjs).
// Lancé seul (`node --test fichier`), sans le garde, ce test est sauté.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const actif = (globalThis as { __noNetworkGuard?: boolean }).__noNetworkGuard === true;
const opts = { skip: !actif && "garde hors réseau non chargé (lance la suite par npm test)" };

test("garde hors réseau : fetch vers un hôte externe échoue tout de suite", opts, async () => {
  await assert.rejects(fetch("https://example.invalid/x"), /\[no-network\]/);
});

test("garde hors réseau : http.request vers un hôte externe échoue aussi", opts, () => {
  assert.throws(() => request({ host: "203.0.113.7", port: 80, path: "/" }).end(), /\[no-network\]/);
});

test("garde hors réseau : un NOM qui commence par « 127. » n'est pas la boucle locale", opts, async () => {
  await assert.rejects(fetch("http://127.exemple.invalid/"), /\[no-network\]/);
});

test("garde hors réseau : les copies du harnais et du dashboard sont identiques", () => {
  const ici = fileURLToPath(new URL("../../test-support/no-network.mjs", import.meta.url));
  const la = fileURLToPath(new URL("../../../dashboard/test-support/no-network.mjs", import.meta.url));
  if (!existsSync(la)) return; // harnais copié seul, sans le dashboard
  assert.equal(readFileSync(la, "utf8"), readFileSync(ici, "utf8"));
});

test("garde hors réseau : la boucle locale reste joignable", opts, async () => {
  const srv = createServer((_q, r) => r.end("ok"));
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = srv.address() as AddressInfo;
    const r = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(await r.text(), "ok");
  } finally {
    srv.close();
  }
});
