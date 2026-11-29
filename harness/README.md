# harness/ — le corps optionnel

> Commence sans ça. `harness/` n'est utile que le jour où tu veux que ton compagnon tourne
> **en continu** (un daemon qui l'éveille sur évènement — message reçu, heure programmée — au
> lieu d'attendre que tu ouvres une session Claude Code). Tant que tu vis en sessions manuelles,
> ignore ce dossier : rien ici n'est requis pour que `identite/`, `memoire/`, `competences/` et
> `protocoles/` fonctionnent.
>
> *English:* this folder is optional. To text your companion from your phone, start with
> [`docs/give-your-agent-whatsapp.md`](docs/give-your-agent-whatsapp.md) and
> [`docs/gateways-waha-telegram.en.md`](docs/gateways-waha-telegram.en.md). Most other pages here are
> in French.

## Ce que c'est — et ce que ce n'est pas

Deux choses prêtes à lancer : les **gateways de messagerie** (`bin/waha-gateway.ts` pour WhatsApp,
`bin/telegram-gateway.ts` pour Telegram), qui relaient tes messages vers un tour du moteur et
renvoient sa réponse, avec les garde-fous de production déjà branchés
([`docs/gateways-waha-telegram.md`](docs/gateways-waha-telegram.md)). C'est le plus court chemin vers
un compagnon joignable depuis ton téléphone.

Le reste n'est **pas** un daemon complet. Orchestrer des jobs de fond, une base d'état, des réveils
programmés dépend de *ta* stack (quel hébergeur, quels outils) ; le reconstruire en générique aurait
produit une usine à gaz. Ce qu'il y a ici à la place : des **modules autonomes et testés**, chacun portant un pattern
précis qui a fait ses preuves sur le corps de l'agent dont ce starter s'inspire — plus la
doc qui explique le *pourquoi* et comment le brancher dans ton propre runtime. Prends ce qui te
sert, ignore le reste, adapte librement.

## Les modules

| Module | Rôle | Doc |
|---|---|---|
| `bin/waha-gateway.ts`, `bin/telegram-gateway.ts`, `src/lib/waha.ts`, `src/telegram.ts`, `src/lib/gateway-core.ts`, `src/lib/waha-protocol.ts` | **Gateways prêtes à lancer** : WhatsApp (webhook WAHA, HMAC, liste fermée par défaut, dédup par stanza, coupe-circuit, relecture du fil sur 5xx, anti-rejeu, rafales fusionnées) et Telegram (long polling, id de l'humain scellé, offset persisté, médias, HTML avec repli brut, 🛑). Modèle relais, tout moteur. | [`docs/gateways-waha-telegram.md`](docs/gateways-waha-telegram.md) |
| `bin/portrait.ts` | Rituel mensuel : génère une image à partir du journal du mois, l'archive. | [`docs/portrait-du-mois.md`](docs/portrait-du-mois.md) |
| `bin/restart.ts`, `src/lib/restart-guard.ts` | Redémarrage du daemon sans perte ni doublon de messages. | (voir en-tête des fichiers) |
| `src/lib/coalesce.ts` | Fusionne une rafale de messages rapprochés en un seul réveil. | [`docs/coalescing.md`](docs/coalescing.md) |
| `src/lib/pingpong.ts` | Continuité bornée dans un groupe multi-agents, avec plafond anti-boucle. | [`docs/pingpong-groupes.md`](docs/pingpong-groupes.md) |
| `src/lib/mention-wake.ts` | Réveil sur @-mention structurée, pas seulement sur le nom tapé en dur. | [`docs/pingpong-groupes.md`](docs/pingpong-groupes.md) |
| `bin/schedule-wake.ts`, `src/scheduler.ts` | L'agent se programme lui-même des réveils futurs, avec budget de sobriété. | [`docs/self-scheduling.md`](docs/self-scheduling.md) |
| `src/lib/sensors.ts`, `prudence.ts`, `wake-meter.ts`, `wake-doublons.ts`, `wake-staleness.ts`, `dead-event-alert.ts`, `cold-peer-alert.ts`, `periodic-runner.ts`, `veilleurs.ts` | Capteurs zéro token : un portier en pur Node décide si un réveil récurrent mérite une session (branché dans `scheduler.ts`, préfixe `@sensor:nom`) ; compteur et plafond de prudence des réveils, doublons du jour, ponctuels périmés, alertes de lane morte, boucles périodiques, veilleurs qui posent une attente et la lèvent seuls. | [`docs/capteurs-zero-token.md`](docs/capteurs-zero-token.md) |
| `src/lib/worktree.ts` | Travail long isolé dans un git worktree dédié, jamais sur la working-copy vivante. | [`docs/jobs-worktree-isoles.md`](docs/jobs-worktree-isoles.md) |
| `bin/kindle.ts`, `src/lib/engine.ts`, `engine-config.ts`, `engine-claude.ts`, `engine-openai.ts`, `engine-opencode.ts` | Moteur d'inférence agnostique : `claude` (défaut, inchangé) ou toute API compatible OpenAI en trois lignes de `.env` ; tours avec outils via OpenCode, modèles nommés par rôle (`MODELE_RAPIDE`, `MODELE_FORT`), budget et quota en mode « illimité » explicite quand le fournisseur n'en donne pas ; `kindle doctor` pour le test de fumée. | [`docs/brancher-ton-api.md`](docs/brancher-ton-api.md) |
| `src/lib/router.ts` | Choix modèle/effort par message — mode auto ou épinglé par commande humaine. | [`docs/routeur-pre-vol.md`](docs/routeur-pre-vol.md) |
| `bin/wa-guard.ts`, `src/wa-guard.ts`, `config/wa-guard-groups-ok` | Garde-fou d'envoi : cadence anti-spam, groupes verrouillés par défaut, tags/mentions brutes bloquées avant envoi. | [`docs/wa-guard-et-impersonation.md`](docs/wa-guard-et-impersonation.md) |
| `src/lib/voice-clone.ts` | Réponse en note vocale avec une voix clonée (ElevenLabs v3) : format PTT sans conversion, balises de ton vérifiées, anti-boucle. | [`docs/voix-clonee-elevenlabs.md`](docs/voix-clonee-elevenlabs.md) |
| `src/lib/nice.ts` | Lancer les jobs de fond en priorité CPU basse (`nice -n` avant l'`exec`) pour que la conversation garde toujours le processeur. | (voir en-tête du fichier) |
| `src/lib/quiet-hours.ts` | Heures calmes : concurrence des jobs de fond ramenée à 1 pendant les heures d'éveil de l'humain (quota partagé), plage lue en heure locale par zone IANA, heure d'été comprise, jamais un offset figé. | (voir en-tête du fichier) |
| `src/lib/claude-quota.ts`, `quota-policy.ts`, `job-landed.ts`, `final-question.ts`, `job-stall.ts`, `job-eta.ts`, `job-wait.ts`, `load-gate.ts`, `conv-turn-guard.ts`, `reload-drain.ts`, `outage-recovery.ts`, `child-env.ts`, `docker-env-guard.ts`, `engine-timeline.ts`, `succession.ts` | Jobs de fond et quota partagé : rythme du quota 5 h/hebdo et politique (différer, modèle plus léger, effort plafonné) ; un job « done » vérifié atterri, un job qui finit sur une question signalé ; tour de conversation long coupé et repris en job ; rechargement par drainage ; reprise après panne d'auth ; env des sous-processus en liste blanche. | [`docs/jobs-de-fond-et-quotas.md`](docs/jobs-de-fond-et-quotas.md) |
| `src/lib/waha-stale-replay.ts` | Anti-rejeu webhook : ne pas répondre à un vieux message rejoué (reconnexion/resync) comme s'il était neuf. | [`docs/waha-stale-replay.md`](docs/waha-stale-replay.md) |
| `src/lib/engine-failover.ts` | Bascule automatique entre deux moteurs LLM sur quota, auth morte ou solde prépayé vide (jamais sur un aléa réseau), retour au préféré à l'heure annoncée, anti ping-pong ; un épinglage humain ne cède que devant une panne qui ne se lèvera pas seule. | [`docs/bascule-de-moteur.md`](docs/bascule-de-moteur.md) |
| `src/lib/send-probe.ts` | Anti-doublon d'envoi : sur un 5xx du gateway, relire le fil avant de déclarer l'échec (le message est parfois déjà livré) ; un 4xx lève sans sonder. | [`docs/sonder-avant-echec-envoi.md`](docs/sonder-avant-echec-envoi.md) |
| `src/lib/instants.ts` | Lire un horodatage qui peut être epoch-ms OU ISO sous le même nom de champ (`*_at`) ; lève sur l'illisible au lieu de rendre un `NaN` qui fait tomber un contrôle du côté rassurant. | (voir en-tête du fichier) |
| `src/lib/pression-sampler.ts`, `memoire-gate.ts` | Lire un gel après coup et l'éviter : toutes les 60 s, PSI (cpu/mémoire/io), mémoire disponible, charge et 5 plus gros processus dans un fichier JSONL tournant (borné), avec un battement optionnel du daemon ; et une garde qui cesse de réclamer des jobs quand MemAvailable reste sous un seuil (reprise avec hystérésis, une alerte par épisode). Sœur de `load-gate.ts`. | (voir en-tête des fichiers) |
| `src/lib/job-bornes.ts` | Un job ne gèle plus l'hôte avec ses processus natifs : portée `systemd-run --user --scope` par tour (MemoryHigh/Max, swap, CPUWeight, TasksMax, réglables par l'env), `oom_score_adj = 1000` sur le moteur du job pour que l'OOM choisisse le job et jamais le daemon, bilan du budget mémoire au boot, et un filtre Bash qui refuse rendus vidéo/3D et ffmpeg en parallèle (route configurable par `HEAVY_WORK_ROUTE`). | (voir en-tête du fichier) |
| `src/lib/health-probe.ts` | Sonder la RÉPONSE du daemon (`GET /health` en loopback) et pas seulement l'existence du processus (`systemctl is-active`) : un daemon vivant mais gelé est indiscernable d'un daemon sain pour qui ne mesure que l'existence. Tout non-2xx, timeout ou refus = « ko » ; la durée de la surdité décide, jamais une sonde isolée. | (voir en-tête du fichier) |
| — (pattern) | Garde-fou anti-fuite repos publics : scan preflight + hook de merge qui lit le vrai diff public, fail-closed. | [`docs/public-anti-leak.md`](docs/public-anti-leak.md) |
| `src/lib/approval-gate.ts`, `approval-dedup.ts`, `json-patch.ts`, `merge-gate.ts`, `file-lock.ts`, `guard-journal.ts`, `mask-secrets.ts`, `wip-merge-check.ts`, `github-visibility.ts`, `public-publish.ts`, `leak-scan.ts`, `source-hygiene.ts` | Porte de fusion et approbation humaine : un acte sensible ne part qu'avec un 👍 lié à l'acte exact (< 24 h, usage unique) ; patch déclaratif d'un JSON protégé ; verrou de fusion (tête relue, tests, chemins sensibles) ; scan anti-fuite qui ne recopie jamais la valeur ; détection d'une mise en ligne ou d'un dépôt rendu public. | [`docs/porte-de-fusion-et-approbations.md`](docs/porte-de-fusion-et-approbations.md) |
| — (pattern) | Localisation temps réel OwnTracks : ingestion → stockage borné → poller → diffusion uniquement si expéditeur vérifié. | [`docs/owntracks-localisation.md`](docs/owntracks-localisation.md) |
| — | Piège vérifié : les mentions WhatsApp via un wrapper MCP `send-text` partent en texte brut. | [`docs/mentions-whatsapp-piege.md`](docs/mentions-whatsapp-piege.md) |
| `src/lib/service-ctl.ts` | Ton agent gère lui-même ses propres services systemd (`<préfixe>-*`) via un wrapper `sudo` appelé depuis Node — contourne le mur d'un `sudo` absent de l'allowlist de permissions Claude Code, sans jamais l'éditer. | [`docs/service-ctl-sudo-sans-sandbox.md`](docs/service-ctl-sudo-sans-sandbox.md) |
| `src/lib/groq-extract.ts` | Extraction de faits durables (personnes) depuis un message, via Groq (gratuit, rapide) — ne bloque jamais, n'écrit jamais seul dans ta mémoire (suggestion, pas écriture aveugle). | (voir en-tête du fichier) |
| `src/lib/artificial-analysis.ts` | Client Artificial Analysis : benchmarks indépendants et gratuits des modèles LLM (indice qualité, prix, débit) — ratio qualité/prix pour repérer un modèle « frontier » ou « bon marché et capable », pattern de veille seed-puis-ack. | [`docs/artificial-analysis.md`](docs/artificial-analysis.md) |
| `src/lib/google-oauth.ts` | Client OAuth2 "Desktop app" zéro-dépendance pour parler DIRECTEMENT aux API Google (Tasks, Calendar, Drive, Gmail…) avec ton propre quota, sans passer par un routeur tiers à quota partagé. Flux loopback (RFC 8252), `fetchFn` injectable. | [`docs/google-oauth-desktop-client.md`](docs/google-oauth-desktop-client.md) |
| `bin/usage-topics.ts`, `src/lib/usage-topics.ts` | Répartition de l'usage par SUJET (pas par canal) à partir des résumés de `session_log` — règles ordonnées, `--json` pour brancher un dashboard. | [`docs/usage-topics.md`](docs/usage-topics.md) |
| — (pattern, outils Claude Code) | Coordonner plusieurs lanes concurrentes (`ListAgents`/`SendMessage`) : repérer une lane déjà en cours sur un scope avant d'agir, plutôt que dupliquer le travail. | [`docs/lanes-listagents-sendmessage.md`](docs/lanes-listagents-sendmessage.md) |
| `src/lib/voice-audit.ts` | Détecteurs mécaniques de tics de LLM en français (tiret cadratin, gras à outrance, négation parallèle…) dans tes propres messages — zéro dépendance, zéro appel LLM, fenêtre temporelle figée pour des mesures comparables. | [`docs/voice-audit-tics-llm.md`](docs/voice-audit-tics-llm.md) |
| `src/lib/turn-cancel.ts` | Interrompre un raisonnement déjà lancé par une réaction emoji sur n'importe quel message du fil — module PUR, à appeler dans le chemin synchrone du webhook (dans le handler, il s'exécute après le tour qu'il devait tuer). | [`docs/stop-par-reaction.md`](docs/stop-par-reaction.md) |
| `src/lib/ask-block.ts`, `request-queue.ts`, `presence-mode.ts`, `friction-detect.ts`, `promise-watchdog.ts`, `charters.ts`, `agent-engine.ts`, `agent-brief.ts`, `triage-audit.ts`, `autonomous-denials.ts`, `text-arg.ts`, `phase-chain.ts`, `deferred-report.ts` | La ruche et le board : bloc « ce que j'attends de toi / options / sans réponse » d'un ticket pour l'humain, file de demandes (nuit, absent, anti-rafale, « ok N »), friction réparée le jour même, promesse sans réveil armé, chartes d'agents spécialisés derrière une seule voix ; squelette du rêve nocturne et rapport du matin déposé la nuit. | [`docs/ruche-board-et-reve.md`](docs/ruche-board-et-reve.md) |

Complément séparé, pas un module de plus dans ce dossier : [`dashboard/`](../dashboard/README.md)
est une app Node à part (Docker, frontend statique) qui lit la base SQLite et le dépôt git d'un
daemon construit à partir de ces modules — utile seulement une fois ce daemon en marche.

## Conventions

Zéro dépendance runtime (modules natifs Node ≥22 : `node:sqlite`, `node:fs`, `node:child_process`,
`fetch`…). TypeScript exécuté nativement par Node (pas de *parameter properties*, pas d'enums —
la syntaxe stricte que Node accepte en mode *strip-only*). Tests via `node --test` :

```bash
cd harness && npm test
```

## Origine

Ces patterns viennent du corps d'un compagnon qui tourne en continu sur un VPS depuis
juillet 2026. Rien ici n'est prescriptif — c'est un point de départ à faire tien, comme le reste
de ce starter.
