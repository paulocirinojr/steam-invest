const $ = selector => document.querySelector(selector);
const money = value => new Intl.NumberFormat("uk-UA", { style: "currency", currency: "UAH" }).format(Number(value || 0));
const dateLabel = value => value ? new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const FEE_RATE = 0.15; // Taxa combinada estimada: 5% Steam + 10% CS2.
let toastTimer;
let lastPriceError = null;

function toast(message) {
  const el = $("#toast"); el.textContent = message; el.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
function currentPrice(item) { return Number(item.lowestPrice ?? 0); }
function netUnitPrice(item) { return Math.round((currentPrice(item) * (1 - FEE_RATE) + Number.EPSILON) * 100) / 100; }
function netTotal(item) { return netUnitPrice(item) * Number(item.quantity || 1); }
function costTotal(item) { return Number(item.unitCost || 0) * Number(item.quantity || 1); }
function result(item) { return netTotal(item) - costTotal(item); }
function signedMoney(value) { return `${value >= 0 ? "+" : "−"}${money(Math.abs(value))}`; }
function describePriceError(item, err) {
  return {
    occurredAt: new Date().toISOString(),
    item: item.marketHashName,
    name: err?.name || "Error",
    message: err?.message || String(err),
    code: err?.code || "UNCLASSIFIED",
    status: err?.status ?? null,
    url: err?.url || "https://steamcommunity.com/market/priceoverview/",
    userAgent: navigator.userAgent,
    likelyCors: err?.code === "FETCH_FAILED" || err instanceof TypeError
  };
}
function renderDiagnostics() {
  const panel = $("#price-diagnostics");
  if (!panel) return;
  if (!lastPriceError) { panel.hidden = true; return; }
  panel.hidden = false;
  $("#diagnostic-summary").textContent = `${lastPriceError.item}: ${lastPriceError.message}`;
  $("#diagnostic-code").textContent = `Código: ${lastPriceError.code}${lastPriceError.status ? ` · HTTP ${lastPriceError.status}` : ""}`;
}
async function copyDiagnostics() {
  if (!lastPriceError) return;
  const report = JSON.stringify(lastPriceError, null, 2);
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(report);
    else throw new Error("Clipboard indisponível");
    toast("Detalhes do erro copiados. Pode colar aqui na conversa.");
  } catch {
    const field = document.createElement("textarea");
    field.value = report; field.setAttribute("readonly", "");
    field.style.position = "fixed"; field.style.opacity = "0";
    document.body.appendChild(field); field.select();
    const copied = document.execCommand("copy"); field.remove();
    toast(copied ? "Detalhes copiados. Pode colar aqui na conversa." : "Não foi possível copiar. Faça uma captura desta tela.");
  }
}

async function render() {
  const items = await DB.allItems();
  const prices = await DB.allPrices();
  const market = items.reduce((sum, x) => sum + currentPrice(x) * x.quantity, 0);
  const invested = items.reduce((sum, x) => sum + costTotal(x), 0);
  const net = items.reduce((sum, x) => sum + netTotal(x), 0);
  const profit = net - invested;
  $("#stat-market").textContent = money(market);
  $("#stat-invested").textContent = money(invested);
  $("#stat-profit").textContent = signedMoney(profit);
  $("#stat-profit").className = `stat-value ${profit >= 0 ? "positive" : "negative"}`;
  $("#stat-profit-pct").textContent = `${invested ? (profit / invested * 100).toFixed(2).replace(".", ",") : "0,00"}% sobre o investimento`;
  $("#stat-net").textContent = money(net);
  $("#fee-label").textContent = `${(FEE_RATE * 100).toFixed(0)}%`;
  $("#dashboard-count").textContent = `${items.length} ${items.length === 1 ? "item cadastrado" : "itens cadastrados"}`;
  const top = [...items].sort((a,b) => Math.abs(result(b)) - Math.abs(result(a))).slice(0, 8);
  $("#dashboard-table").innerHTML = top.length ? top.map(x => `<tr>
    <td><div class="item-name">${escapeHTML(x.marketHashName)}</div><div class="item-sub">${escapeHTML(x.notes || "CS2 · Steam Market")}</div></td>
    <td>${x.quantity}</td><td>${x.lowestPrice == null ? "—" : money(x.lowestPrice)}</td><td>${money(costTotal(x))}</td><td>${x.lowestPrice == null ? "—" : money(currentPrice(x) * Number(x.quantity || 1))}</td>
    <td class="${result(x)>=0?"positive":"negative"}">${x.lowestPrice == null ? "Sem cotação" : signedMoney(result(x))}</td></tr>`).join("") : '<tr><td colspan="5" class="empty">Sua carteira ainda está vazia. Adicione uma skin para começar.</td></tr>';
  renderInventory(items);
  renderActivity(prices, items);
}
function renderInventory(items) {
  const query = ($("#inventory-search").value || "").toLowerCase();
  const filtered = items.filter(x => x.marketHashName.toLowerCase().includes(query));
  $("#inventory-count").textContent = `${filtered.length} ${filtered.length === 1 ? "item" : "itens"}`;
  $("#inventory-table").innerHTML = filtered.length ? filtered.map(x => `<tr>
    <td><div class="item-name">${escapeHTML(x.marketHashName)}</div><div class="item-sub">${escapeHTML(x.notes || "Steam Market")}</div></td>
    <td>${x.quantity}</td><td>${x.lowestPrice == null ? '<span class="muted">Não consultado</span>' : money(x.lowestPrice)}</td>
    <td>${money(x.unitCost)}</td><td class="${result(x)>=0?"positive":"negative"}">${x.lowestPrice == null ? "—" : signedMoney(result(x))}</td>
    <td><div class="row-actions"><button class="small-action" data-edit="${x.id}">Editar</button><button class="small-action" data-delete="${x.id}">Excluir</button></div></td>
  </tr>`).join("") : '<tr><td colspan="6" class="empty">Nenhum item encontrado.</td></tr>';
}
function renderActivity(prices, items) {
  const names = new Map(items.map(x => [x.id, x.marketHashName]));
  const recent = prices.sort((a,b) => new Date(b.checkedAt)-new Date(a.checkedAt)).slice(0,100);
  $("#activity-table").innerHTML = recent.length ? recent.map(p => `<tr><td>${dateLabel(p.checkedAt)}</td><td>${escapeHTML(p.marketHashName || names.get(p.itemId) || "Item")}</td><td>${p.rawLowest || (p.lowest == null ? "—" : money(p.lowest))}</td><td>${p.rawMedian || (p.median == null ? "—" : money(p.median))}</td><td>${escapeHTML(p.volume || "—")}</td></tr>`).join("") : '<tr><td colspan="5" class="empty">Ainda não há consultas registradas.</td></tr>';
}
function showView(view) {
  document.querySelectorAll(".view").forEach(el => el.classList.toggle("active", el.id === `view-${view}`));
  document.querySelectorAll(".nav-link").forEach(el => el.classList.toggle("active", el.dataset.view === view));
  $("#page-title").textContent = ({dashboard:"Visão geral",inventory:"Inventário",activity:"Atividade"})[view] || "Visão geral";
}
function openItem(item = null) {
  $("#item-form").reset();
  $("#item-id").value = item?.id || "";
  $("#dialog-title").textContent = item ? "Editar skin" : "Adicionar skin";
  $("#item-name").value = item?.marketHashName || "";
  $("#item-quantity").value = item?.quantity || 1;
  $("#item-cost").value = item?.unitCost ?? "";
  $("#item-date").value = item?.purchaseDate || new Date().toISOString().slice(0,10);
  $("#item-notes").value = item?.notes || "";
  $("#item-dialog").showModal();
}
async function saveForm(event) {
  event.preventDefault();
  const id = $("#item-id").value || uid();
  const previous = await DB.getItem(id);
  const item = {
    id, marketHashName: $("#item-name").value.trim(),
    quantity: Math.max(1, Number($("#item-quantity").value)),
    unitCost: Math.max(0, Number($("#item-cost").value)),
    purchaseDate: $("#item-date").value,
    notes: $("#item-notes").value.trim(),
    lowestPrice: previous?.lowestPrice ?? null,
    medianPrice: previous?.medianPrice ?? null,
    volume: previous?.volume ?? null,
    lastChecked: previous?.lastChecked ?? null,
    source: previous?.source || "manual",
    updatedAt: new Date().toISOString()
  };
  if (!item.marketHashName) return;
  await DB.saveItem(item); $("#item-dialog").close(); await render(); toast("Skin salva na carteira.");
}
async function refreshPrices() {
  const items = await DB.allItems();
  if (!items.length) return toast("Adicione ou importe skins primeiro.");
  const button = $("#refresh-prices"); button.disabled = true; button.textContent = "Consultando…";
  let ok = 0, failed = 0;
  lastPriceError = null;
  renderDiagnostics();
  try {
    for (const item of items) {
      try {
        const quote = await Steam.priceOverview(item.marketHashName);
        item.lowestPrice = quote.lowest;
        item.medianPrice = quote.median;
        item.volume = quote.volume;
        item.lastChecked = quote.checkedAt;
        await DB.saveItem(item);
        await DB.addPrice({ itemId: item.id, marketHashName: item.marketHashName, ...quote });
        ok++;
      } catch (err) {
        failed++;
        lastPriceError = describePriceError(item, err);
        console.error("Falha ao consultar preço:", lastPriceError, err);
        renderDiagnostics();
        if (lastPriceError.likelyCors) break;
      }
      await new Promise(resolve => setTimeout(resolve, 3500));
    }
  } finally {
    button.disabled = false; button.textContent = "↻ Atualizar preços";
    await render();
  }
  if (failed && lastPriceError?.likelyCors) {
    toast("A consulta foi bloqueada pelo navegador ou pela Steam. Abra Histórico para ver os detalhes.");
  } else {
    toast(`${ok} preço(s) atualizado(s)${failed ? ` · ${failed} falha(s)` : ""}.`);
  }
}
async function importInventory(event) {
  event.preventDefault();
  const id = $("#steam-id").value.trim(), status = $("#import-status"), submit = $("#import-submit");
  status.textContent = "Consultando inventário público…"; submit.disabled = true;
  try {
    const imported = await Steam.inventory(id);
    const existing = await DB.allItems();
    const known = new Set(existing.map(x => x.marketHashName));
    let added = 0;
    for (const x of imported) {
      if (known.has(x.marketHashName)) continue;
      await DB.saveItem({
        id: uid(), marketHashName: x.marketHashName, quantity: x.quantity,
        unitCost: 0, purchaseDate: "", notes: "Importado da Steam · custo não informado",
        lowestPrice: null, medianPrice: null, volume: null, lastChecked: null,
        source: "steam-inventory", updatedAt: new Date().toISOString()
      });
      added++;
    }
    status.textContent = `Importação concluída: ${added} novo(s) item(ns). ${imported.length - added} já existiam.`;
    await render(); toast(`Inventário importado: ${added} novo(s) item(ns).`);
  } catch (err) {
    status.textContent = err.message || "Não foi possível importar. Verifique o SteamID e a privacidade.";
  } finally { submit.disabled = false; }
}
document.addEventListener("click", async event => {
  const nav = event.target.closest("[data-view]");
  if (nav) { event.preventDefault(); showView(nav.dataset.view); }
  const goto = event.target.closest("[data-goto]");
  if (goto) showView(goto.dataset.goto);
  if (event.target.closest("#add-item") || event.target.closest("#add-item-top")) openItem();
  if (event.target.closest("#refresh-prices")) refreshPrices();
  if (event.target.closest("#copy-diagnostics")) copyDiagnostics();
  if (event.target.closest("#import-steam")) { $("#import-status").textContent = ""; $("#import-dialog").showModal(); }
  const edit = event.target.closest("[data-edit]");
  if (edit) openItem(await DB.getItem(edit.dataset.edit));
  const del = event.target.closest("[data-delete]");
  if (del && confirm("Excluir esta skin da carteira?")) { await DB.deleteItem(del.dataset.delete); await render(); toast("Item excluído."); }
  if (event.target.closest("[data-close]")) event.target.closest("dialog").close();
});
$("#item-form").addEventListener("submit", saveForm);
$("#import-form").addEventListener("submit", importInventory);
$("#inventory-search").addEventListener("input", async () => renderInventory(await DB.allItems()));
$("#import-submit").addEventListener("click", () => {});
window.addEventListener("hashchange", () => showView(location.hash.slice(1) || "dashboard"));
(async () => {
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(err => console.warn("SW:", err));
  }
  await render();
  showView(location.hash.slice(1) || "dashboard");
})();
