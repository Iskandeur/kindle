# Report des améliorations du harnais d'origine — octobre et novembre 2026

Kindle est né d'un compagnon qui tourne en continu sur un petit VPS. Son harnais a reçu environ 1 500 commits
entre le 01/10 et le 29/11/2026. Ce document trie ce qui sert à quelqu'un d'autre, ce qui a été porté ici,
et ce qui reste dehors (et pourquoi).

Règle de tri : on porte ce qui rend un daemon plus robuste pour n'importe qui (file de jobs, bornes mémoire,
gardes d'envoi, quota partagé, reprise après crash, tests). On écarte ce qui ne vit que chez l'humain
d'origine : ses projets, ses services, ses contacts, ses groupes, son orchestration multi-agents interne.

Les références de commit pointent vers le dépôt d'origine (privé) ; elles servent à retrouver la source
lors d'un prochain report, pas à être ouvertes depuis ici.

## Ce report

| Source (dépôt d'origine) | Apport | Statut | Où |
|---|---|---|---|
| `3a48debcd`, `230b45183` (20-25/10) | `job-bornes.ts` : portée systemd par tour de job (MemoryHigh/Max, swap, CPUWeight, TasksMax), `oom_score_adj = 1000` sur le moteur d'un job, bilan mémoire au boot, filtre Bash des rendus lourds | **Porté**, rendu générique (la route du travail lourd vient de `HEAVY_WORK_ROUTE`) | PR `harness/job-bornes` |
| `a92b04125` (03/11) | `json-patch.ts` : un `set` traverse un tableau par index existant au lieu de l'écraser par `{}` | **Porté** (la garde `__proto__` propre à Kindle est conservée) | PR `harness/json-patch-index` |
| `9e609fd4a` (05/11) | Échantillonneur de pression et garde mémoire | Déjà porté (Kindle #31) | `pression-sampler.ts`, `memoire-gate.ts` |
| `20/10 – 28/10` | health-probe, file de jobs, quota partagé, drainage au rechargement, reprise après panne, env filtré, gardes Docker d'env | Déjà porté (Kindle #21 à #30) | voir `harness/README.md` |

## À porter plus tard (générique, mais coûteux à détacher)

| Source | Apport | Pourquoi pas encore |
|---|---|---|
| `d384c7098` → `aeabeb53e` (20/10-27/11) | `docker-bornes.ts` : refus de `docker run` sans `--memory`/`--memory-swap`/`--cpus` dans un job, plafond par conteneur, veilleur qui borne puis arrête les conteneurs d'un job fini | La garde Bash est générique ; le veilleur lit la table des jobs et une liste de conteneurs de prod codée en dur. À porter en deux temps : la garde seule, puis le veilleur avec une liste de prod en config |
| `80a1f33e4` → `8f6f5bdd6` (20-26/10) | `job-detach.ts` : un job tourne dans sa propre unité systemd utilisateur, survit au redémarrage du daemon, le daemon neuf retrouve sa fin | 900 lignes liées au runner de jobs d'origine ; demande d'abord un runner de jobs dans Kindle |
| `861344608` (21/10) | `test-isole.ts` : la suite de tests pose seule un répertoire d'état jetable, pour ne jamais ouvrir la base vivante | Utile dès que Kindle aura un daemon avec un état persistant ; trivial à adapter alors |
| `764f59dd7` (20/10) | `freeze-diag.ts` : photographier un daemon gelé (piles, PSI, processus) avant que le watchdog le tue | Générique ; dépend du watchdog d'origine. Bon candidat du prochain report |
| `89d8baab4` (20/10) | `tmp-cleaner.ts` : nettoyeur de `/tmp` intégré au daemon | Générique et court ; à porter avec `disk-retention.ts` |
| `417145a28` → `d24f0af00` (25/10-27/11) | `disk-retention.ts` : rétention des gros postes du disque, relevé quotidien par dossier | La moitié des postes sont des dossiers d'origine ; il faut une config de postes |
| `11663bd29` (25/10) | `job-doublon.ts` : refuser un quasi-doublon de job (actif ou fini depuis moins de 6 h) | Dépend du schéma de la table des jobs d'origine |
| `e05a81b49` → `df01e323f` (03/10-29/11) | `kept-prune.ts` : nettoyage sûr des worktrees de jobs gardés (vérifie poussé ou fusionné avant d'effacer) | Générique ; couplé à `worktree.ts`, à porter ensemble |
| `4aa8ee507` (26/10) | `worktree.ts` : la sauvegarde « wip » écarte les gros fichiers AVANT `git add` | Petit correctif sur un module déjà porté ; prochain report |
| `43439c0f5` (16/11) | `scheduler.ts` : un capteur qui pend ne gèle plus le scheduler (délai par capteur) | Le scheduler d'origine a divergé ; le correctif est à réécrire sur celui de Kindle |
| `b35eead92` (31/10) | `conv-turn-guard.ts` : seul un nouveau message humain coupe un tour long | Correctif sur un module porté ; à reprendre avec ses tests |
| `2e212a640`, `0fbf118e5` | `chaine-affamee.ts` : signaler un maillon d'une chaîne de jobs qui n'obtient jamais sa place | Utile avec une file de jobs prioritaire ; dépend du runner |
| `2c10bcfa0` (16/11) | `usage-dedup.ts` : dédoublonner `message.usage` par `message.id` dans les transcriptions Claude Code (sinon les tokens comptent double) | Générique et pur ; prochain report |
| `087a30c20` → `1ceb4de4c` (04/10-29/11) | `quota-burner.ts` : dépenser le quota restant avant le reset sur une liste de tâches utiles | L'idée est générique, la liste de tâches et les seuils sont ceux d'origine ; à refaire en config |
| `b85730f8f` → `3aa58360b` | `liaison-serveur.ts` : refuser qu'un job lie un serveur sur `0.0.0.0` | Générique ; à porter avec la garde Docker |
| `0a3191f4a` (24/10) | `wa-corriger.ts` : corriger un message WhatsApp en l'éditant (moins de 15 min) ou en le citant | Dépend de la passerelle WAHA d'origine ; adaptable à `waha.ts` |
| `2c54c09ca` (16/11) | `db-purge.ts` : purge quotidienne des tables qui ne font que grossir | Liée au schéma d'origine |

## Écarté (propre à l'humain d'origine)

| Famille | Exemples | Pourquoi |
|---|---|---|
| Orchestration interne multi-agents | `ticketmaster*`, `rocher*`, `audit-*`, `fusion*`, `ferao-*`, `raksha*`, `mineurs-kaa`, `conseil`, `pouls`, `attention` | Le circuit de relecture et de fusion d'un compagnon précis (ses agents, ses règles, son board). Kindle a déjà sa version générique (`merge-gate.ts`, `approval-gate.ts`, docs `porte-de-fusion-et-approbations.md`) |
| Board de tickets | `session-board*`, `bloc-demande`, `alvearium-*` | Alvearium est un projet public à part, installé comme plugin ; ses correctifs vont dans son propre dépôt |
| Ses services et projets | capteurs et modules nommés d'après ses projets, ses sites et ses sauvegardes | Aucun sens hors de sa machine |
| Sa machine secondaire | `ouvrier*`, `homelab-*`, `calcul-distant` | Route vers une machine précise de son réseau |
| Ses contacts et groupes | `tiers-contacts`, `groupe-tiers`, `vulga-groupe`, `wa-guard` (règles de groupes nommés) | Données personnelles ; le moteur générique de `wa-guard` est déjà dans Kindle |
| Ses comptes et crédits | `api-credit`, `copilot-billing`, `ressources`, `b2b-*` | Abonnements et comptes d'une personne |
| Rendus HTML de pages privées | `*-html.ts`, `atelier*`, `cockpit` | Pages de son tableau de bord |

## Prochain report

Commencer par la ligne `docker-bornes` (garde seule) et `usage-dedup`, puis `freeze-diag` et `tmp-cleaner`.
Méthode : `git log --since=<date du dernier report> -- harness/` côté origine, comparer à la liste de
`harness/src/lib/` ici, relire chaque diff pour qu'il ne porte ni nom, ni domaine, ni adresse, ni secret.
