import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  JOB_BORNES_DEFAUT,
  budgetMemoire,
  consigneTravailLourd,
  lireJobBornes,
  refusRenduLourd,
  rendusLourdsDansBash,
  routeTravailLourd,
  scopeProperties,
  tailleMo,
  unitMemoryMaxMo,
  withJobGuard,
} from "./job-bornes.ts";
import { withNiceness } from "./nice.ts";

test("tailleMo : unités systemd et docker, octets bruts, illisible → null", () => {
  assert.equal(tailleMo("1200M"), 1200);
  assert.equal(tailleMo("1.5G"), 1536);
  assert.equal(tailleMo("1610612736"), 1536);
  assert.equal(tailleMo("512"), null, "un nombre nu est en octets (systemd), jamais en Mo");
  assert.equal(tailleMo("536870912"), 512);
  assert.equal(tailleMo("beaucoup"), null);
  assert.equal(tailleMo(undefined), null);
});

test("lireJobBornes : défauts, surcharge par l'env, valeur illisible gardée au défaut et signalée", () => {
  assert.deepEqual(lireJobBornes({}).bornes, JOB_BORNES_DEFAUT);
  const r = lireJobBornes({ JOB_MEMORY_MAX: "2G", JOB_MEMORY_HIGH: "1600M", JOB_CPU_WEIGHT: "10", JOB_TASKS_MAX: "abc", JOB_MEMORY_SWAP_MAX: "0" });
  assert.equal(r.bornes.memoryMaxMo, 2048);
  assert.equal(r.bornes.memoryHighMo, 1600);
  assert.equal(r.bornes.cpuWeight, 10);
  assert.equal(r.bornes.memorySwapMaxMo, 0, "0 = aucun swap, permis");
  assert.equal(r.bornes.tasksMax, JOB_BORNES_DEFAUT.tasksMax);
  assert.equal(r.avis.length, 1);
  assert.equal(lireJobBornes({ JOB_OOM_SCORE_ADJ: "-500" }).bornes.oomScoreAdj, 1000, "score négatif refusé");
});

test("lireJobBornes : un haut au-dessus du dur est ramené à 80 % du dur ; au-dessus du plafond, défaut gardé", () => {
  const r = lireJobBornes({ JOB_MEMORY_HIGH: "3G", JOB_MEMORY_MAX: "1G" });
  assert.equal(r.bornes.memoryMaxMo, 1024);
  assert.equal(r.bornes.memoryHighMo, 819);
  assert.ok(r.avis.some((a) => /80 %/.test(a)));
  const p = lireJobBornes({ JOB_MEMORY_MAX: "64G", JOB_MEMORY_SWAP_MAX: "8G" });
  assert.equal(p.bornes.memoryMaxMo, JOB_BORNES_DEFAUT.memoryMaxMo);
  assert.equal(p.avis.length, 2);
});

test("scopeProperties : les cinq bornes en drapeaux -p", () => {
  assert.deepEqual(scopeProperties(JOB_BORNES_DEFAUT), [
    "-p", "MemoryHigh=1200M", "-p", "MemoryMax=1536M", "-p", "MemorySwapMax=512M", "-p", "CPUWeight=20", "-p", "TasksMax=1024",
  ]);
});

test("budgetMemoire et unitMemoryMaxMo : 8 Go, daemon à 4 Go, tranche de 2,5 Go, deux jobs", () => {
  const slice = unitMemoryMaxMo("[Slice]\nMemoryHigh=2G\nMemoryMax=2560M\n");
  assert.equal(slice, 2560);
  assert.equal(unitMemoryMaxMo("[Slice]\nMemoryMax=infinity\n"), null);
  const base = { ramMo: 7894, daemonMaxMo: 4096, sliceMaxMo: slice, bornes: JOB_BORNES_DEFAUT, concurrence: 2, reserveMo: 1024 };
  assert.deepEqual(budgetMemoire(base), []);
  assert.deepEqual(budgetMemoire({ ...base, jobsDansDaemon: true, sliceMaxMo: null }), [], "sans portée, le plafond du daemon compte déjà les jobs");
  assert.match(budgetMemoire({ ...base, sliceMaxMo: null }).join(), /> RAM/);
  assert.match(budgetMemoire({ ...base, bornes: { ...JOB_BORNES_DEFAUT, memoryMaxMo: 3000 } }).join(), /dépasse la tranche/);
});

test("withJobGuard (réel) : le moteur enveloppé tourne avec oom_score_adj 1000, même pid", { skip: !existsSync("/proc/self/oom_score_adj") }, () => {
  const cmd = withJobGuard(withNiceness("sh", ["-c", 'echo "$$ $(cat /proc/self/oom_score_adj)"'], 10), 1000);
  assert.equal(cmd.cmd, "sh");
  const r = spawnSync(cmd.cmd, cmd.args, { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const [pid, oom] = r.stdout.trim().split(" ");
  assert.equal(oom, "1000");
  assert.equal(Number(pid), r.pid, "enveloppe et nice s'effacent par exec : l'annulation vise le bon pid");
  assert.deepEqual(withJobGuard({ cmd: "claude", args: ["-p"] }, undefined), { cmd: "claude", args: ["-p"] });
  assert.deepEqual(withJobGuard({ cmd: "claude", args: ["-p"] }, 0), { cmd: "claude", args: ["-p"] });
});

test("rendusLourdsDansBash : rendus refusés, y compris derrière sh -c, -p/--package et @version", () => {
  for (const c of [
    `sh -c "remotion render src/index.ts"`,
    `bash -lc 'npx remotion render x'`,
    `npx -p @remotion/cli remotion render x`,
    `npm exec --package=@remotion/cli -- remotion render x`,
    `npx -y hyperframes@0.4 render`,
    "cd clip && npx @remotion/cli render Clip out.mp4",
    "nice -n 19 remotion render Clip out.mp4",
    "blender -b scene.blend -o //frame -a",
    "/usr/bin/blender -b x.blend",
    "python3 -m manim render scene.py Scene",
    `manim -p scene.py`,
    "ls *.mp4 | xargs -P 4 -I{} ffmpeg -i {} {}.webm",
    "ffmpeg -i a.mp4 a.webm & ffmpeg -i b.mp4 b.webm & wait",
  ]) assert.ok(rendusLourdsDansBash(c), c);
});

test("rendusLourdsDansBash : ffmpeg seul ou en séquence permis, citation et installation ignorées", () => {
  for (const c of [
    "ffmpeg -i clip.mp4 -vf fps=1 frames/%03d.png",
    "ffmpeg -i a.mp4 a.mp3 && ffmpeg -i b.mp4 b.mp3",
    "ffmpeg -i a.mp4 a.mp3 2>&1 | tail -5",
    'git commit -m "remotion render plus refusé dans un job"',
    "grep -rn blender docs/",
    "npm install remotion",
    `sh -c "echo remotion"`,
    `npx -p typescript tsc`,
    "ls",
  ]) assert.equal(rendusLourdsDansBash(c), null, c);
});

test("route du travail lourd : défaut neutre, surchargée par HEAVY_WORK_ROUTE", () => {
  assert.match(routeTravailLourd({}), /machine plus grosse/);
  const env = { HEAVY_WORK_ROUTE: "Lance-le sur la machine de rendu (job [render])." };
  assert.match(refusRenduLourd("rendu Remotion", env), /machine de rendu/);
  const consigne = consigneTravailLourd(JOB_BORNES_DEFAUT, env);
  assert.match(consigne, /1536 Mo/);
  assert.match(consigne, /machine de rendu/);
  assert.match(consigne, /jamais le daemon/);
});
