/**
 * job-bornes — un job de fond ne doit pas pouvoir geler l'hôte avec ses PROCESSUS natifs.
 *
 * Le cas vécu : un petit VPS (2 vCPU, 8 Go) a gelé sous plusieurs rendus vidéo lancés EN PARALLÈLE par un
 * même job (deux ffmpeg, un rendu Remotion, Manim). Sans gestionnaire systemd utilisateur, ces processus
 * tournaient comme ENFANTS du daemon, dans le cgroup de son service : le `MemoryHigh` du service étranglait
 * le cgroup entier, daemon compris, et le noyau poussait le surplus dans un swap sans borne. Gel par la
 * pression, sans qu'aucun OOM ne tranche. Les conteneurs Docker sont une autre porte (ils vivent dans le
 * cgroup de dockerd) ; ce module ne couvre que les processus natifs.
 *
 * Trois bornes, une par chemin :
 *  1. **Portée de job** (systemd utilisateur disponible, `loginctl enable-linger`) : chaque tour naît dans sa
 *     portée `systemd-run --user --scope` avec `MemoryHigh`, `MemoryMax`, `MemorySwapMax`, `CPUWeight` et
 *     `TasksMax` (`scopeProperties`). Au-delà de MemoryMax, l'OOM du noyau frappe DANS la portée : le
 *     processus fautif du job meurt, le daemon (autre cgroup) ne voit rien. Une tranche (`.slice`) peut borner
 *     en plus tous les jobs ensemble.
 *  2. **Garde OOM** (les deux modes) : le moteur d'un job démarre avec `oom_score_adj = 1000` (`withJobGuard`),
 *     hérité par tout ce qu'il lance. Sans portée, quand le cgroup du service déborde, l'OOM choisit un
 *     processus de job, jamais le daemon. Monter son propre score ne demande aucun droit.
 *  3. **Règle du travail lourd** : un rendu (Remotion, Blender, Manim, HyperFrames) ou des ffmpeg en
 *     parallèle sont refusés dans une session de job (`rendusLourdsDansBash`, à brancher dans un hook
 *     PreToolUse Bash), avec la route vers une machine plus grosse (`routeTravailLourd`).
 *
 * Valeurs par défaut (réglables par l'env du daemon, `JOB_MEMORY_HIGH`…) : 1,2 Go haut, 1,5 Go dur, 512 Mo
 * de swap, poids CPU 20 (défaut systemd 100), 1024 tâches par job. Zéro dépendance.
 */
import { readFileSync } from "node:fs";
import { totalmem } from "node:os";
import { splitPipelines } from "./docker-env-guard.ts";

export interface JobBornes {
  memoryHighMo: number;
  memoryMaxMo: number;
  memorySwapMaxMo: number;
  cpuWeight: number;
  tasksMax: number;
  oomScoreAdj: number;
}

/** Plafonds d'une valeur d'env : une faute de frappe (`15360` pour `1536M`) ne doit pas lever la borne d'un job. */
export const MEMOIRE_JOB_PLAFOND_MO = 4096;
export const SWAP_JOB_PLAFOND_MO = 2048;

export const JOB_BORNES_DEFAUT: JobBornes = {
  memoryHighMo: 1200,
  memoryMaxMo: 1536,
  memorySwapMaxMo: 512,
  cpuWeight: 20,
  tasksMax: 1024,
  oomScoreAdj: 1000,
};

/** `1200M`, `1.5G`, `1610612736` (un nombre nu est TOUJOURS en octets, comme systemd) → Mo. null si illisible. PUR. */
export function tailleMo(v: string | undefined): number | null {
  if (v === undefined) return null;
  const m = /^(\d+(?:\.\d+)?)\s*([KMGT]?)i?B?$/i.exec(v.trim());
  if (!m) return null;
  const n = Number(m[1]);
  const u = m[2].toUpperCase();
  const mo = u === "T" ? n * 1024 * 1024 : u === "G" ? n * 1024 : u === "M" ? n : u === "K" ? n / 1024 : n / (1 << 20);
  return Number.isFinite(mo) && Math.round(mo) > 0 ? Math.round(mo) : null;
}

function entier(v: string | undefined, min: number, max: number): number | null {
  if (v === undefined || !/^\s*-?\d+\s*$/.test(v)) return null;
  const n = Number.parseInt(v, 10);
  return n >= min && n <= max ? n : null;
}

/**
 * Les bornes lues dans l'env du daemon ; une valeur illisible ou incohérente garde le défaut et le dit (`avis`). PUR.
 * Invariant tenu : memoryHigh < memoryMax (un haut au-dessus du dur ne servirait à rien : l'OOM tomberait sans freinage).
 */
export function lireJobBornes(env: NodeJS.ProcessEnv): { bornes: JobBornes; avis: string[] } {
  const b: JobBornes = { ...JOB_BORNES_DEFAUT };
  const avis: string[] = [];
  const taille = (cle: string, champ: "memoryHighMo" | "memoryMaxMo" | "memorySwapMaxMo", min: number, max = Infinity): void => {
    const raw = env[cle];
    if (raw === undefined || raw.trim() === "") return;
    const mo = raw.trim() === "0" && champ === "memorySwapMaxMo" ? 0 : tailleMo(raw);
    if (mo === null || mo < min || mo > max) avis.push(`${cle}=${raw} illisible ou hors de [${min}, ${max}] Mo : défaut ${b[champ]} Mo`);
    else b[champ] = mo;
  };
  taille("JOB_MEMORY_HIGH", "memoryHighMo", 128, MEMOIRE_JOB_PLAFOND_MO);
  taille("JOB_MEMORY_MAX", "memoryMaxMo", 256, MEMOIRE_JOB_PLAFOND_MO);
  taille("JOB_MEMORY_SWAP_MAX", "memorySwapMaxMo", 0, SWAP_JOB_PLAFOND_MO);
  const num = (cle: string, champ: "cpuWeight" | "tasksMax" | "oomScoreAdj", min: number, max: number): void => {
    const raw = env[cle];
    if (raw === undefined || raw.trim() === "") return;
    const n = entier(raw, min, max);
    if (n === null) avis.push(`${cle}=${raw} hors de [${min}, ${max}] : défaut ${b[champ]}`);
    else b[champ] = n;
  };
  num("JOB_CPU_WEIGHT", "cpuWeight", 1, 10000);
  num("JOB_TASKS_MAX", "tasksMax", 64, 65536);
  // Un score NÉGATIF exigerait CAP_SYS_RESOURCE et ferait échouer l'écriture : on ne propose que de monter.
  num("JOB_OOM_SCORE_ADJ", "oomScoreAdj", 0, 1000);
  if (b.memoryHighMo >= b.memoryMaxMo) {
    avis.push(`JOB_MEMORY_HIGH (${b.memoryHighMo} Mo) ≥ JOB_MEMORY_MAX (${b.memoryMaxMo} Mo) : haut ramené à 80 % du dur`);
    b.memoryHighMo = Math.floor(b.memoryMaxMo * 0.8);
  }
  return { bornes: b, avis };
}

let memo: JobBornes | null = null;

/** Les bornes du daemon (son env), lues une fois. */
export function jobBornes(): JobBornes {
  if (!memo) {
    const { bornes, avis } = lireJobBornes(process.env);
    for (const a of avis) console.error(`[job-bornes] ${a}`);
    memo = bornes;
  }
  return memo;
}

/** Les propriétés de la portée d'un job, en drapeaux `systemd-run -p`. PUR. */
export function scopeProperties(b: JobBornes): string[] {
  return [
    `MemoryHigh=${b.memoryHighMo}M`,
    `MemoryMax=${b.memoryMaxMo}M`,
    `MemorySwapMax=${b.memorySwapMaxMo}M`,
    `CPUWeight=${b.cpuWeight}`,
    `TasksMax=${b.tasksMax}`,
  ].flatMap((p) => ["-p", p]);
}

/**
 * Enveloppe le moteur d'un job : monte son `oom_score_adj`, puis `exec` (le pid ne change pas, l'annulation qui
 * tue `child.pid` touche bien le moteur). L'écriture échouée (pas de /proc, valeur refusée) ne bloque pas le
 * lancement. PUR.
 */
export function withJobGuard(cmd: { cmd: string; args: string[] }, oomScoreAdj: number | undefined): { cmd: string; args: string[] } {
  if (oomScoreAdj === undefined || !Number.isInteger(oomScoreAdj) || oomScoreAdj <= 0 || oomScoreAdj > 1000) return cmd;
  return {
    cmd: "sh",
    args: ["-c", `echo ${oomScoreAdj} >/proc/self/oom_score_adj 2>/dev/null; exec "$@"`, "job-guard", cmd.cmd, ...cmd.args],
  };
}

/** Mo → octets, pour comparer à ce que le cgroup affiche (`memory.max`). PUR. */
export const moEnOctets = (mo: number): number => mo * 1024 * 1024;

/**
 * Le budget mémoire tient-il dans la RAM ? Rend les avertissements (vide = ça tient). PUR.
 * `jobs` = concurrence × plafond d'un job, borné par la tranche ; `daemonMaxMo` = MemoryMax du service du daemon.
 */
export function budgetMemoire(p: { ramMo: number; daemonMaxMo: number | null; sliceMaxMo: number | null; bornes: JobBornes; concurrence: number; reserveMo: number; jobsDansDaemon?: boolean }): string[] {
  const out: string[] = [];
  const jobsMo = p.bornes.memoryMaxMo * Math.max(1, p.concurrence);
  // Sans portée, les jobs vivent DANS le cgroup du daemon : son plafond les compte déjà.
  const jobsEffectif = p.jobsDansDaemon ? 0 : p.sliceMaxMo === null ? jobsMo : Math.min(jobsMo, p.sliceMaxMo);
  if (p.sliceMaxMo !== null && p.bornes.memoryMaxMo > p.sliceMaxMo) {
    out.push(`un job (${p.bornes.memoryMaxMo} Mo) dépasse la tranche entière (${p.sliceMaxMo} Mo)`);
  }
  const total = jobsEffectif + (p.daemonMaxMo ?? 0) + p.reserveMo;
  if (total > p.ramMo) {
    out.push(`jobs ${jobsEffectif} Mo + daemon ${p.daemonMaxMo ?? "?"} Mo + réserve ${p.reserveMo} Mo = ${total} Mo > RAM ${p.ramMo} Mo`);
  }
  return out;
}

/** `MemoryMax=` d'un fichier d'unité en Mo, null s'il manque. PUR. */
export function unitMemoryMaxMo(text: string | null): number | null {
  const m = text ? /^\s*MemoryMax\s*=\s*(\S+)\s*$/m.exec(text) : null;
  return m && m[1] !== "infinity" ? tailleMo(m[1]) : null;
}

/** La ligne du boot : les bornes d'un job, et le budget s'il ne tient pas. I/O (RAM, cgroup du daemon), ne lève jamais. */
export function bilanBornesAuBoot(p: { bornes: JobBornes; concurrence: number; slicePath: string | null; reserveMo?: number }): string {
  const b = p.bornes;
  let daemonMaxMo: number | null = null;
  let sliceText: string | null = null;
  try {
    if (p.slicePath) sliceText = readFileSync(p.slicePath, "utf8");
  } catch {
    /* tranche illisible : budget sans elle */
  }
  try {
    const cg = readFileSync("/proc/self/cgroup", "utf8").split("\n").find((l) => l.startsWith("0::"))?.slice(3).trim();
    const raw = cg ? readFileSync(`/sys/fs/cgroup${cg}/memory.max`, "utf8").trim() : "max";
    daemonMaxMo = raw === "max" ? null : Math.round(Number(raw) / (1 << 20));
  } catch {
    /* hors cgroup v2 : budget calculé sans le daemon */
  }
  const avis = budgetMemoire({
    ramMo: Math.round(totalmem() / (1 << 20)),
    daemonMaxMo,
    sliceMaxMo: unitMemoryMaxMo(sliceText),
    bornes: b,
    concurrence: p.concurrence,
    jobsDansDaemon: p.slicePath === null,
    // Les autres services de l'hôte (passerelle, base, noyau) : 1 Go par défaut, à mesurer chez toi.
    reserveMo: p.reserveMo ?? 1024,
  });
  const ligne = `bornes d'un job${p.slicePath === null ? " (sans portée : oom_score_adj seul)" : ""} :${b.memoryHighMo}M/${b.memoryMaxMo}M, swap ${b.memorySwapMaxMo}M, CPUWeight ${b.cpuWeight}, TasksMax ${b.tasksMax}, oom_score_adj ${b.oomScoreAdj}`;
  return avis.length ? `${ligne} — ⚠️ budget : ${avis.join(" ; ")}` : ligne;
}

// ── Le travail lourd ─────────────────────────────────────────────────────────────────────────────────────────────────

// Le lanceur d'un paquet, drapeaux compris (`npx -y`, `npm exec --yes --`) : sans eux, `npx -y remotion render` passait.
const LANCEUR = String.raw`(?:npx(?:\s+-\S+)*\s+|npm\s+exec(?:\s+-\S+)*\s+|pnpm\s+(?:exec\s+|dlx\s+)?|yarn\s+|bunx\s+)?`;
/** Les moteurs de RENDU : un rendu vidéo ou 3D sature quelques vCPU pour des minutes, quelle que soit sa taille. */
const RENDUS: { re: RegExp; nom: string }[] = [
  { re: new RegExp(String.raw`^${LANCEUR}(?:@remotion\/cli|remotion)(?:@\S+)?\s+(?:render|still|benchmark)\b`), nom: "Remotion" },
  { re: new RegExp(String.raw`^${LANCEUR}hyperframes(?:@\S+)?\s+(?:render|batch|benchmark)\b`), nom: "HyperFrames" },
  { re: /^blender\b/, nom: "Blender" },
  { re: /^(?:python3?\s+-m\s+)?manim(?:gl)?\s+(?:render\s+)?\S/, nom: "Manim" },
];

// Le mot de commande d'un étage, après sudo/nice/timeout/VAR=….
const PREFIXES = /^[({\s]*(?:(?:sudo|nice(?:\s+-n\s*-?\d+)?|ionice(?:\s+-c\s*\d)?(?:\s+-n\s*\d)?|command|exec|time|nohup|timeout\s+\S+|[A-Za-z_]\w*=\S*)\s+)*/;

// Drapeau à valeur du lanceur (`npx -p @remotion/cli remotion render`, `npm exec --package=x -- …`) : retiré avant le test.
const PAQUET_DRAPEAU = /\s(?:-p|--package)(?:=|\s+)\S+/g;
// `sh -c "…"` / `bash -lc '…'` : la commande réelle est dans la citation.
const SHELL_C = /^(?:ba|z|da)?sh\s+(?:-\w+\s+)*-\w*c\w*\s+(['"])([\s\S]*)\1(?:\s+\S+)*\s*$/;

function motDeCommande(etage: string): string {
  const mot = etage.replace(PREFIXES, "").replace(/^\S*\/(?=\S)/, "");
  // Seulement chez un lanceur de paquet : `manim -p` (preview) reste un drapeau de manim.
  return /^(?:npx|npm\s+exec|pnpm|yarn|bunx)\b/.test(mot) ? mot.replace(PAQUET_DRAPEAU, "") : mot;
}

/**
 * Cette commande Bash lance-t-elle un travail lourd ? La raison, ou null. PUR.
 * Refusé : un moteur de rendu (Remotion, HyperFrames, Blender, Manim) ; plusieurs ffmpeg mis en arrière-plan dans
 * la même commande, ou un ffmpeg fan-outé (`xargs -P`, `parallel`). Un ffmpeg SEUL passe (extraire une image,
 * convertir un vocal) : il naît sous les bornes du job. Ne voit que la ligne : un script qui lance ses rendus
 * échappe, d'où la consigne du brief et la portée.
 */
export function rendusLourdsDansBash(commande: string): string | null {
  if (!commande || !/remotion|hyperframes|blender|manim|ffmpeg/i.test(commande)) return null;
  let ffmpeg = 0;
  for (const pipeline of splitPipelines(commande)) {
    for (const etage of pipeline) {
      const mot = motDeCommande(etage);
      const interieur = SHELL_C.exec(mot)?.[2];
      if (interieur) {
        const refus = rendusLourdsDansBash(interieur);
        if (refus) return refus;
      }
      for (const r of RENDUS) if (r.re.test(mot)) return `rendu ${r.nom} dans un job`;
      if (/^(?:xargs\b[^|]*\s-P\s*(?:[2-9]|\d{2,}|0)\b|parallel\b)[^|]*\bffmpeg\b/.test(mot)) return "ffmpeg lancé en parallèle (`xargs -P` / `parallel`)";
      if (/^ffmpeg\b/.test(mot)) ffmpeg++;
    }
  }
  // En séquence (`;`, `&&`), deux ffmpeg ne se chevauchent pas : seul un `&` de mise en arrière-plan les met en parallèle.
  return ffmpeg >= 2 && arrierePlan(commande) ? `${ffmpeg} ffmpeg lancés en parallèle (\`&\`)` : null;
}

/** Un `&` de mise en arrière-plan hors guillemets (ni `&&`, ni `2>&1`, ni `&>`). PUR. */
function arrierePlan(commande: string): boolean {
  let q: string | null = null;
  for (let i = 0; i < commande.length; i++) {
    const c = commande[i];
    if (q) {
      if (c === q) q = null;
      continue;
    }
    if (c === "'" || c === '"') q = c;
    else if (c === "&") {
      if (commande[i + 1] === "&") {
        i++;
        continue;
      }
      if (commande[i - 1] !== ">" && commande[i + 1] !== ">") return true;
    }
  }
  return false;
}

/** Où va le travail lourd chez toi (une machine plus grosse, une CI) : `HEAVY_WORK_ROUTE` dans l'env du daemon. */
export function routeTravailLourd(env: NodeJS.ProcessEnv = process.env): string {
  const r = env.HEAVY_WORK_ROUTE?.trim();
  return r || "Le travail lourd part sur une machine plus grosse ou en CI, avec le code du rendu poussé sur une branche.";
}

/** Le message de refus complet. */
export function refusRenduLourd(why: string, env: NodeJS.ProcessEnv = process.env): string {
  return `${why}. Un rendu vidéo ou 3D, ou plusieurs ffmpeg à la fois, saturent un petit hôte (swap plein, charge qui ` +
    `s'envole, daemon gelé). ${routeTravailLourd(env)} Un ffmpeg seul passe (extraire une image, convertir un audio), ` +
    "sous les bornes du job (`lib/job-bornes.ts`).";
}

/** Le paragraphe de la consigne standard des jobs. PUR (hors lecture de l'env). */
export function consigneTravailLourd(b: JobBornes = JOB_BORNES_DEFAUT, env: NodeJS.ProcessEnv = process.env): string {
  return `TRAVAIL LOURD : chaque job est borné à ${b.memoryMaxMo} Mo (${b.memorySwapMaxMo} Mo de swap) ; au-delà, le noyau ` +
    "tue le processus fautif du job, jamais le daemon. Un rendu vidéo ou 3D (Remotion, HyperFrames, Blender, Manim), " +
    `plusieurs ffmpeg à la fois, un banc de données ou une grosse suite ne tournent pas ici : ${routeTravailLourd(env)} ` +
    "Le hook Bash refuse un rendu ou des ffmpeg en parallèle dans un job.";
}
