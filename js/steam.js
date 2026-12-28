/* Integração direta com endpoints públicos não oficiais da Steam.
   Se o navegador bloquear por CORS, não há proxy oculto: a interface informa a falha. */
const Steam = (() => {
  const APP_ID = 730;
  const CURRENCY_UAH = 18;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

  function parsePrice(raw) {
    if (!raw) return null;
    let s = String(raw).replace(/[^\d,.-]/g, "").trim();
    if (!s) return null;
    // A Steam pode devolver separadores conforme a moeda/localidade.
    if (s.includes(",") && s.includes(".")) {
      if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
      else s = s.replace(/,/g, "");
    } else if (s.includes(",")) {
      const tail = s.length - s.lastIndexOf(",") - 1;
      s = tail <= 2 ? s.replace(",", ".") : s.replace(/,/g, "");
    }
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  async function priceOverview(marketHashName) {
    const url = new URL("https://steamcommunity.com/market/priceoverview/");
    url.search = new URLSearchParams({
      appid: String(APP_ID),
      currency: String(CURRENCY_UAH),
      market_hash_name: marketHashName
    });
    const response = await fetch(url.toString(), { method: "GET", mode: "cors", credentials: "omit" });
    if (!response.ok) throw new Error(`Steam respondeu HTTP ${response.status}.`);
    const data = await response.json();
    if (!data.success) throw new Error("A Steam não retornou preço para este item.");
    return {
      lowest: parsePrice(data.lowest_price),
      median: parsePrice(data.median_price),
      volume: data.volume || "—",
      rawLowest: data.lowest_price || "—",
      rawMedian: data.median_price || "—",
      checkedAt: new Date().toISOString()
    };
  }

  async function inventory(steamId) {
    if (!/^\d{17}$/.test(steamId)) throw new Error("Informe um SteamID64 válido, com 17 dígitos.");
    let start = 0, more = true, assets = [], descriptions = [];
    while (more) {
      const url = new URL(`https://steamcommunity.com/inventory/${steamId}/${APP_ID}/2`);
      url.search = new URLSearchParams({ l: "english", count: "5000", start: String(start) });
      const response = await fetch(url.toString(), { mode: "cors", credentials: "omit" });
      if (!response.ok) throw new Error(`Falha ao consultar inventário (HTTP ${response.status}).`);
      const data = await response.json();
      if (data.success !== 1) throw new Error("Inventário indisponível. Confira se o perfil e o inventário são públicos.");
      assets = assets.concat(data.assets || []);
      descriptions = descriptions.concat(data.descriptions || []);
      more = Boolean(data.more_items);
      start = Number(data.last_assetid || 0);
      if (more && !start) break;
      if (more) await wait(300);
    }
    const byKey = new Map(descriptions.map(d => [`${d.classid}_${d.instanceid}`, d]));
    const grouped = new Map();
    for (const asset of assets) {
      const d = byKey.get(`${asset.classid}_${asset.instanceid}`);
      if (!d || !d.market_hash_name || !d.marketable) continue;
      const key = d.market_hash_name;
      grouped.set(key, (grouped.get(key) || 0) + Number(asset.amount || 1));
    }
    return [...grouped.entries()].map(([marketHashName, quantity]) => ({ marketHashName, quantity }));
  }

  return { priceOverview, inventory, CURRENCY_UAH };
})();
