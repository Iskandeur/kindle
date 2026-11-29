/**
 * Le HOOK `bin/wa-guard.ts` et son état sur disque : hold, rafale, fan-out, état corrompu, modes
 * utilitaires. Complète wa-guard.hook.test.ts (allowlist de groupes, mentions) ; la logique pure de
 * `decide` est couverte par wa-guard.test.ts. Chaque test a son COMPAGNON_HOME jetable ; les variables
 * qui pourraient pointer vers un état réel (WA_GUARD_*) sont retirées de l'env de l'enfant.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOOK = join(import.meta.dirname, "..", "bin", "wa-guard.ts");
const OWNER = "10000000000@c.us";
const SEND = "mcp__whatsapp_own__send-text";

function envPour(home: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, COMPAGNON_HOME: home, WA_GUARD_OWNER: OWNER };
  for (const k of ["WA_GUARD_STATE_PATH", "WA_GUARD_GROUPS_PATH", "WA_GUARD_HOLD_FILE"]) delete env[k];
  return env;
}

function nouveauHome(): string {
  const home = mkdtempSync(join(tmpdir(), "compagnon-hook-etat-"));
  mkdirSync(join(home, "data"), { recursive: true });
  return home;
}

function lancer(home: string, entree: string, args: string[] = []): { code: number; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, [...process.execArgv, HOOK, ...args], { input: entree, encoding: "utf8", env: envPour(home) });
  return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

const envoi = (chatId: string, tool = SEND): string => JSON.stringify({ tool_name: tool, tool_input: { chatId, text: "salut" } });

function decision(stdout: string): { refuse: boolean; raison: string } {
  if (stdout.trim() === "") return { refuse: false, raison: "" };
  const o = JSON.parse(stdout).hookSpecificOutput;
  return { refuse: o?.permissionDecision === "deny", raison: o?.permissionDecisionReason ?? "" };
}

const etat = (home: string): Array<{ ts: number; chat: string }> => JSON.parse(readFileSync(join(home, "data", "wa-guard-state.json"), "utf8"));

test("hook : un outil qui n'envoie rien passe en silence, sans rien journaliser", () => {
  const home = nouveauHome();
  const r = lancer(home, JSON.stringify({ tool_name: "Bash", tool_input: { command: "ls" } }));
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "");
});

test("hook : une entrée illisible ne bloque pas (code 0, stdout vide)", () => {
  const r = lancer(nouveauHome(), "pas du json");
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "");
});

test("hook : hold actif → tout envoi est refusé, même au principal, et rien n'est journalisé", () => {
  const home = nouveauHome();
  writeFileSync(join(home, "data", "wa-guard-hold"), "");
  const r = lancer(home, envoi(OWNER));
  assert.equal(decision(r.stdout).refuse, true, r.stdout);
  assert.match(decision(r.stdout).raison, /garde-fou WhatsApp/);
  const s = lancer(home, "", ["--status"]);
  assert.match(s.stdout, /hold +: ACTIF/);
  assert.match(s.stdout, /1 h +: 0\//);
});

/** Amorce l'état sur disque (le hook impose 4 s entre deux envois : on n'enchaîne pas les process). */
function amorcer(home: string, entrees: Array<{ ilYa: number; chat: string }>): void {
  const now = Date.now();
  writeFileSync(join(home, "data", "wa-guard-state.json"), JSON.stringify(entrees.map((e) => ({ ts: now - e.ilYa, chat: e.chat, tool: SEND }))));
}

test("hook : un envoi moins de 4 s après le précédent (lu sur disque) est refusé (cadence)", () => {
  const home = nouveauHome();
  amorcer(home, [{ ilYa: 500, chat: OWNER }]);
  const r = lancer(home, envoi(OWNER));
  assert.equal(decision(r.stdout).refuse, true, r.stdout);
  assert.match(decision(r.stdout).raison, /cadence/);
  assert.equal(etat(home).length, 1, "un envoi refusé n'est pas journalisé");
});

test("hook : la rafale est coupée au plafond de 10 messages en 5 min", () => {
  const home = nouveauHome();
  amorcer(home, Array.from({ length: 10 }, (_, i) => ({ ilYa: 10_000 + i * 20_000, chat: OWNER })));
  const r = lancer(home, envoi(OWNER));
  assert.equal(decision(r.stdout).refuse, true, r.stdout);
  assert.match(decision(r.stdout).raison, /5 min/);
  assert.equal(etat(home).length, 10);
});

test("hook : le 4ᵉ destinataire distinct de l'heure est refusé (fan-out)", () => {
  const home = nouveauHome();
  amorcer(home, [1, 2, 3].map((n) => ({ ilYa: n * 60_000, chat: `3300000000${n}@c.us` })));
  const r = lancer(home, envoi("33000000004@c.us"));
  assert.equal(decision(r.stdout).refuse, true, r.stdout);
  assert.match(decision(r.stdout).raison, /destinataires distincts/);
});

test("hook : au plafond de fan-out, le principal et un destinataire déjà vu passent", () => {
  const graine = [1, 2, 3].map((n) => ({ ilYa: n * 60_000, chat: `3300000000${n}@c.us` }));
  const a = nouveauHome();
  amorcer(a, graine);
  assert.equal(decision(lancer(a, envoi(OWNER)).stdout).refuse, false, "le principal est exempté");
  const b = nouveauHome();
  amorcer(b, graine);
  assert.equal(decision(lancer(b, envoi("33000000002@c.us")).stdout).refuse, false, "déjà vu dans l'heure");
});

test("hook : les entrées de plus de 24 h sont purgées à l'écriture", () => {
  const home = nouveauHome();
  const vieux = Date.now() - 25 * 3_600_000;
  writeFileSync(join(home, "data", "wa-guard-state.json"), JSON.stringify([{ ts: vieux, chat: "33000000009@c.us" }]));
  lancer(home, envoi(OWNER));
  const e = etat(home);
  assert.equal(e.length, 1);
  assert.equal(e[0].chat, OWNER);
});

test("hook : un état corrompu ne fait pas planter le hook ; il est réécrit propre", () => {
  // Comportement actuel, documenté : un état illisible repart de zéro (les compteurs sont perdus).
  const home = nouveauHome();
  writeFileSync(join(home, "data", "wa-guard-state.json"), "{ tronqué");
  const r = lancer(home, envoi(OWNER));
  assert.equal(r.code, 0);
  assert.equal(decision(r.stdout).refuse, false);
  assert.equal(etat(home).length, 1);
  // Des entrées mal formées sont ignorées sans casser les bonnes.
  writeFileSync(join(home, "data", "wa-guard-state.json"), JSON.stringify([null, { chat: "x" }, { ts: Date.now() - 60_000, chat: OWNER }]));
  lancer(home, envoi(OWNER));
  assert.equal(etat(home).length, 2);
});

test("hook : --status compte, --reset vide l'historique", () => {
  const home = nouveauHome();
  amorcer(home, [{ ilYa: 60_000, chat: OWNER }, { ilYa: 30_000, chat: "33000000001@c.us" }]);
  const s = lancer(home, "", ["--status"]);
  assert.equal(s.code, 0);
  assert.match(s.stdout, /hold +: non/);
  assert.match(s.stdout, /1 h +: 2\/40/);
  assert.match(s.stdout, /destinataires \(hors le principal\) : 1\/3 sur 1 h/);
  assert.match(s.stdout, /groupes +: bloqués \(allowlist INTROUVABLE/);
  const z = lancer(home, "", ["--reset"]);
  assert.equal(z.code, 0);
  assert.deepEqual(etat(home), []);
});
