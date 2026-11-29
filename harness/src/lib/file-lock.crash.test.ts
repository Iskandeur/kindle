// Reprise après crash, avec un vrai process : un détenteur tué par SIGKILL (aucun `finally`, aucun
// nettoyage) laisse son fichier de verrou derrière lui. Le suivant ne doit ni attendre 40 min, ni voler
// le verrou d'un vivant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { GRACE_PID_MORT_MS, VerrouTropLong, lireVerrou, pidVivantReel, prendreVerrou } from "./file-lock.ts";

const MODULE = new URL("./file-lock.ts", import.meta.url).href;

/** Lance un process qui prend le verrou puis attend ; rend le process une fois le verrou pris. */
async function detenteur(chemin: string) {
  const code = `import { prendreVerrou } from ${JSON.stringify(MODULE)};
await prendreVerrou(process.argv[1], { attenteMaxMs: 5000, sondageMs: 20 });
process.stdout.write("pris\\n");
setInterval(() => {}, 1000);`;
  const enfant = spawn(process.execPath, [...process.execArgv, "--input-type=module", "-e", code, chemin], { stdio: ["ignore", "pipe", "pipe"] });
  let sortie = "";
  let erreur = "";
  enfant.stderr.on("data", (d: Buffer) => { erreur += d.toString(); });
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`le détenteur n'a pas pris le verrou : ${erreur}`)), 15_000);
    enfant.stdout.on("data", (d: Buffer) => {
      sortie += d.toString();
      if (sortie.includes("pris")) {
        clearTimeout(t);
        resolve();
      }
    });
    enfant.on("exit", () => {
      clearTimeout(t);
      reject(new Error(`le détenteur est sorti avant de prendre le verrou : ${erreur}`));
    });
  });
  return enfant;
}

async function tuer(enfant: ReturnType<typeof spawn>): Promise<void> {
  const fin = once(enfant, "exit");
  enfant.kill("SIGKILL");
  await fin;
}

test("crash : le verrou d'un process tué par SIGKILL reste sur disque, à son pid", async () => {
  const chemin = join(mkdtempSync(join(tmpdir(), "flock-crash-")), "jobs.lock");
  const enfant = await detenteur(chemin);
  const pid = enfant.pid!;
  await tuer(enfant);
  assert.ok(existsSync(chemin), "aucun nettoyage n'a pu tourner");
  assert.equal(lireVerrou(readFileSync(chemin, "utf8"))?.pid, pid);
  assert.equal(pidVivantReel(pid), false);
});

test("crash : dans la grâce, le verrou d'un mort n'est pas encore volé (on attend)", async () => {
  const chemin = join(mkdtempSync(join(tmpdir(), "flock-crash-")), "jobs.lock");
  await tuer(await detenteur(chemin));
  await assert.rejects(prendreVerrou(chemin, { attenteMaxMs: 50, sondageMs: 10 }), VerrouTropLong);
  assert.ok(existsSync(chemin));
});

test("crash : passée la grâce, le suivant reprend le verrou d'un mort sans attendre la péremption", async () => {
  const chemin = join(mkdtempSync(join(tmpdir(), "flock-crash-")), "jobs.lock");
  await tuer(await detenteur(chemin));
  const decale = (): number => Date.now() + GRACE_PID_MORT_MS + 1_000;
  const rendre = await prendreVerrou(chemin, { maintenant: decale, attenteMaxMs: 1_000, sondageMs: 10 });
  assert.equal(lireVerrou(readFileSync(chemin, "utf8"))?.pid, process.pid, "le verrou est maintenant à nous");
  rendre();
  assert.equal(existsSync(chemin), false);
});

test("vivant : passée la même grâce, le verrou d'un détenteur VIVANT n'est pas volé", async () => {
  const chemin = join(mkdtempSync(join(tmpdir(), "flock-crash-")), "jobs.lock");
  const enfant = await detenteur(chemin);
  try {
    const decale = (): number => Date.now() + GRACE_PID_MORT_MS + 1_000;
    await assert.rejects(prendreVerrou(chemin, { maintenant: decale, attenteMaxMs: 50, sondageMs: 10 }), VerrouTropLong);
    assert.equal(lireVerrou(readFileSync(chemin, "utf8"))?.pid, enfant.pid);
  } finally {
    await tuer(enfant);
  }
});
