// Récupère les prix des vols chez Travelpayouts (Aviasales) et écrit data/prix.json.
// La clé est lue dans la variable d'environnement TRAVELPAYOUTS_TOKEN (secret GitHub).
import { mkdir, writeFile } from "node:fs/promises";

const TOKEN = process.env.TRAVELPAYOUTS_TOKEN;
if (!TOKEN) { console.error("TRAVELPAYOUTS_TOKEN manquant"); process.exit(1); }

// Trajets suivis (codes ville IATA). Chaque paire est récupérée dans les deux sens.
const PAIRES = [
  ...["LYS","MRS","NCE","TLS","BOD","NTE","BRU","GVA","LON","LIS","MAD","BCN","ROM","BER","AMS",
      "CMN","TUN","ALG","DKR","ABJ","DLA","YMQ","NYC","DXB","BKK",
      "YAO","TYO","OSA","LBV","FIH","LOS","COO","LFW","BKO","RAK","CAI","ADD","NBO","JNB","CPT","TNR","MRU","RUN","IST","ATH","DOH","DEL","BOM","BJS","SHA","HKG","SEL","SIN","DPS","HAN","SGN","SYD","LAX","MIA","YTO","MEX","CUN","SAO","RIO","BUE","BOG","LIM","PTP","FDF","PUJ"].map(d => ["PAR", d]),
  ["LYS","LIS"],["LYS","BCN"],["LYS","CMN"],["LYS","ALG"],["LYS","TUN"],
  ["MRS","ALG"],["MRS","TUN"],["MRS","CMN"],
  ["BRU","DLA"],["BRU","ABJ"],["BRU","DKR"],["GVA","LIS"],
  // Cameroun depuis d'autres villes
  ["BRU","YAO"],["LYS","DLA"],["LYS","YAO"],["MRS","DLA"],["GVA","DLA"],["IST","DLA"],["IST","YAO"],["ADD","DLA"],["DLA","YAO"],["DLA","ABJ"],["DLA","LOS"],["DLA","LBV"],["DLA","FIH"],["YMQ","DLA"],["YMQ","YAO"],["YTO","DLA"],["NYC","DLA"],
  // Japon depuis d'autres villes
  ["LYS","TYO"],["BRU","TYO"],["GVA","TYO"],["LON","TYO"],["AMS","TYO"],["NYC","TYO"],["BKK","TYO"],["SEL","TYO"],["DXB","TYO"],["YMQ","TYO"],["BRU","OSA"],["SEL","OSA"],["TYO","OSA"],
  // Autres grandes liaisons
  ["BRU","NYC"],["LON","NYC"],["MAD","BOG"],["MAD","LIM"],["LIS","SAO"],["LYS","PTP"],["LYS","RUN"],["MRS","RUN"],
];
const MOIS = 3;

const pause = ms => new Promise(r => setTimeout(r, ms));
const now = new Date();
const mois = Array.from({ length: MOIS }, (_, i) => {
  const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
});

async function prix(origin, destination, month) {
  const u = new URL("https://api.travelpayouts.com/aviasales/v3/prices_for_dates");
  Object.entries({ origin, destination, departure_at: month, one_way: "true", direct: "false",
    sorting: "price", unique: "false", currency: "eur", limit: "1000", page: "1" })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u, { headers: { "X-Access-Token": TOKEN, "Accept-Encoding": "gzip" } });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error(`clé refusée (${r.status})`), { fatal: true });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (j.success === false) throw new Error(j.error || "réponse en échec");
  return j.data || [];
}

const routes = {};
let total = 0, erreurs = 0;
const vides = [];
for (const [a, b] of PAIRES) {
  for (const [o, d] of [[a, b], [b, a]]) {
    const vus = new Set(), lignes = [];
    for (const m of mois) {
      try {
        for (const f of await prix(o, d, m)) {
          const k = `${f.departure_at}|${f.airline}|${f.flight_number}`;
          if (vus.has(k) || !f.departure_at || !f.price) continue;
          vus.add(k);
          // [date, heure, prix, compagnie, escales, durée en minutes]
          lignes.push([f.departure_at.slice(0, 10), f.departure_at.slice(11, 16), Math.round(f.price),
            f.airline || "", f.transfers ?? 0, f.duration_to || f.duration || 0]);
        }
      } catch (e) {
        erreurs++;
        console.warn(`${o}-${d} ${m} : ${e.message}`);
        if (e.fatal) { console.error("Vérifiez le secret TRAVELPAYOUTS_TOKEN."); process.exit(1); }
      }
      await pause(250);
    }
    if (!lignes.length) vides.push(`${o}-${d}`);
    if (lignes.length) {
      lignes.sort((x, y) => x[0].localeCompare(y[0]) || x[2] - y[2]);
      routes[`${o}-${d}`] = lignes;
      total += lignes.length;
    }
  }
}

await mkdir("data", { recursive: true });
await writeFile("data/prix.json", JSON.stringify({ updated: new Date().toISOString(), currency: "eur", routes }));
if (vides.length) console.log(`Sans prix : ${vides.join(" ")}`);
console.log(`${Object.keys(routes).length} trajets, ${total} vols, ${erreurs} erreurs`);
if (!total) { console.error("Aucun prix récupéré."); process.exit(1); }
