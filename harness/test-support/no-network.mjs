// Garde « hors réseau » de la suite de tests, chargé par `npm test` (`node --test --import …`).
//
// `npm test` ne doit dépendre d'aucun service externe : pas d'API, pas de WAHA, pas de Telegram. Les
// tests parlent à de faux serveurs sur 127.0.0.1 (fake-openai-server.ts, fake-mcp-server.ts) ou à un
// `fetch` injecté. Ce garde le rend vérifiable : toute connexion TCP sortante (net, http, https) et tout
// `fetch` vers une autre adresse que la boucle locale échouent tout de suite, avec un message qui dit
// quoi faire, au lieu de passer sur une machine connectée et de casser (ou de pendre) hors ligne.
// Limite connue : une résolution DNS seule (`dns.lookup`, `dns.resolve`) et l'UDP (`dgram`) ne sont pas
// interceptés ; aucun test n'en fait.
//
// Le node --test transmet ses options (`--import`) à chaque process de fichier de test. Un test qui
// lance lui-même `node` doit lui passer `process.execArgv` pour que le garde l'y suive.
// Ce fichier existe en deux copies identiques (harness/ et dashboard/, deux paquets indépendants).
import net from "node:net";

const LOCAL = new Set(["localhost", "::1", "0.0.0.0", "::"]);
const IPV4_BOUCLE = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const estLocal = (h) => h === undefined || h === null || h === "" || LOCAL.has(h) || IPV4_BOUCLE.test(String(h));
const refus = (cible) =>
  `[no-network] un test a tenté de joindre « ${cible} ». La suite tourne hors réseau : sers un faux serveur sur 127.0.0.1 ou injecte un fetch.`;

const connecter = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  let o = args[0];
  if (Array.isArray(o)) o = o[0];
  const objet = typeof o === "object" && o !== null;
  // Une socket unix (`path`) reste locale ; un port seul (`connect(8080)`) vise localhost.
  if (!(objet && o.path)) {
    const hote = objet ? o.host : typeof args[1] === "string" ? args[1] : undefined;
    if (!estLocal(hote)) throw new Error(refus(hote));
  }
  return connecter.apply(this, args);
};

const fetchReel = globalThis.fetch;
globalThis.fetch = async function (input, init) {
  const brut = typeof input === "string" || input instanceof URL ? String(input) : input?.url;
  const url = new URL(brut);
  const hote = url.hostname.replace(/^\[|\]$/g, "");
  if (!estLocal(hote)) throw new TypeError(refus(url.host));
  return fetchReel(input, init);
};

globalThis.__noNetworkGuard = true;
