'use strict';

const HISTORY_GROUPS_PER_PAGE = 10;
const state = {
  products: [],
  receipts: [],
  consumptions: [],
  history: [],
  month: currentMonth(),
  view: 'dashboard',
  busy: false,
  editing: null,
  historyGroup: 'day',
  historyProductFilter: '',
  historyPage: 0,
  thresholds: {}
};

function loadThresholds() {
  try { return JSON.parse(localStorage.getItem('chem_thresholds') || '{}'); } catch(_) { return {}; }
}
function saveThresholds(t) {
  try { localStorage.setItem('chem_thresholds', JSON.stringify(t)); } catch(_) {}
}
state.thresholds = loadThresholds();

const byId = (id) => document.getElementById(id);

const PRODUCT_FALLBACK = [
  { id: 'hydrosulfite', name: 'Hydrosulfite', unit: 'Kg', active: true },
  { id: 'soude-caustique', name: 'Soude caustique', unit: 'Kg', active: true },
  { id: 'eau-oxygenee', name: 'Eau oxygénée', unit: 'Kg', active: true },
  { id: 'acide-acetique', name: 'Acide acétique', unit: 'Kg', active: true },
  { id: 'alpaflame-sco', name: 'ALPAFLAME SCO', unit: 'Kg', active: true },
  { id: 'alpaguard-fx6', name: 'ALPAGUARD FX6', unit: 'Kg', active: true },
  { id: 'alpret-vam', name: 'ALPRET VAM', unit: 'Kg', active: true },
  { id: 'alpadet-lf', name: 'ALPADET LF', unit: 'Kg', active: true },
  { id: 'alpagal-ipn', name: 'ALPAGAL IPN', unit: 'Kg', active: true },
  { id: 'sel-adoucisseur', name: 'SEL ADOUCISSEUR', unit: 'Kg', active: true },
  { id: 'alpawet-fn', name: 'ALPAWET FN', unit: 'Kg', active: true },
  { id: 'carbonate-de-soude', name: 'CARBONATE DE SOUDE', unit: 'Kg', active: true },
  { id: 'sel-marine', name: 'SEL MARINE', unit: 'Kg', active: true },
  { id: 'alpasperse-nbo', name: 'ALPASPERSÉ NBO', unit: 'Kg', active: true }
];

function currentMonth() {
  return localDate().slice(0, 7);
}

function localDate() {
  const d = new Date();
  const tz = d.getTimezoneOffset();
  return new Date(d.getTime() - tz * 60000).toISOString().slice(0, 10);
}

function monthStart(month) {
  return `${month}-01`;
}

function nextMonthStart(month) {
  const [y, m] = month.split('-').map(Number);
  return `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`;
}

function monthTitle(month) {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1));
}

function num(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Object.is(value, -0) || Math.abs(value) < 0.0001) return 0;
    return Math.round(value * 1000) / 1000;
  }
  let s = String(value).trim().replace(/\s+/g, '').replace(',', '.');
  const n = Number(s);
  if (!Number.isFinite(n) || Object.is(n, -0) || Math.abs(n) < 0.0001) return 0;
  return Math.round(n * 1000) / 1000;
}

function fmt(value) {
  const n = num(value);
  return new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3
  }).format(n);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function cleanSlug(s) {
  return String(s || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function matchesProduct(recordProductId, targetProduct) {
  if (!recordProductId || !targetProduct) return false;
  const rec = String(recordProductId).trim().toLowerCase();
  const targetId = String(targetProduct.id || '').trim().toLowerCase();
  const targetName = String(targetProduct.name || '').trim().toLowerCase();
  if (rec === targetId || rec === targetName) return true;
  const recSlug = cleanSlug(rec);
  return recSlug === cleanSlug(targetId) || recSlug === cleanSlug(targetName);
}

function setBusy(busy) {
  state.busy = busy;
  document.body.classList.toggle('loading', busy);
}

function showMessage(message, kind = 'success') {
  const el = byId('appMessage');
  if (!el) return;
  el.textContent = message;
  el.className = `app-message ${kind}`;
  el.classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => el.classList.add('hidden'), 6500);
}

function setFormError(id, message = '') {
  const el = byId(id);
  if (el) el.textContent = message;
}

async function api(action, payload = {}) {
  const response = await fetch('/api/inventory', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ action, payload })
  });
  let result;
  try {
    result = await response.json();
  } catch (_) {
    throw new Error(`Réponse serveur illisible (HTTP ${response.status}).`);
  }
  if (!response.ok || !result.ok) {
    throw new Error(result.error || `Erreur serveur (HTTP ${response.status}).`);
  }
  return result.data;
}

async function login(pin) {
  const data = await api('login', { pin });
  if (!data.authenticated) throw new Error('Code d’accès refusé.');
  byId('loginScreen').classList.add('hidden');
  byId('appShell').classList.remove('hidden');
  await loadData();
}

async function loadData(silent = false) {
  setBusy(true);
  try {
    const data = await api('bootstrap');
    state.products = Array.isArray(data.products) && data.products.length ? data.products : PRODUCT_FALLBACK;
    state.receipts = (data.receipts || []).map(r => ({ ...r, id: String(r.id), quantity: num(r.quantity) }));
    state.consumptions = (data.consumptions || []).map(r => ({ ...r, id: String(r.id), quantity: num(r.quantity) }));
    const hist = await api('history');
    state.history = Array.isArray(hist.movements) ? hist.movements.map(m => ({ ...m, quantity: num(m.quantity) })) : [];
    renderAll();
  } catch (error) {
    if (/session|authentification|401/i.test(error.message)) {
      byId('appShell').classList.add('hidden');
      byId('loginScreen').classList.remove('hidden');
    }
    if (!silent) showMessage(error.message, 'error');
    throw error;
  } finally {
    setBusy(false);
  }
}

function productName(id) {
  const p = state.products.find(prod => matchesProduct(id, prod));
  return p ? p.name : id;
}

function movementsFor(productOrId) {
  const product = typeof productOrId === 'object' && productOrId !== null
    ? productOrId
    : state.products.find(p => p.id === productOrId) || { id: productOrId, name: productOrId };
  const rows = [];
  state.receipts.filter(r => matchesProduct(r.product_id, product)).forEach(r => rows.push({ ...r, type: 'entry', quantity: num(r.quantity) }));
  state.consumptions.filter(r => matchesProduct(r.product_id, product)).forEach(r => rows.push({ ...r, type: 'exit', quantity: num(r.quantity) }));
  return rows;
}

function calculateProduct(product, month) {
  const start = monthStart(month);
  const end = nextMonthStart(month);
  const movements = movementsFor(product);
  const during = movements.filter(m => m.date >= start && m.date < end);
  const upToEnd = movements.filter(m => m.date < end);
  const entries = num(during.filter(m => m.type === 'entry').reduce((s, m) => s + num(m.quantity), 0));
  const exits = num(during.filter(m => m.type === 'exit').reduce((s, m) => s + num(m.quantity), 0));
  const closing = num(upToEnd.reduce((s, m) => s + (m.type === 'entry' ? num(m.quantity) : -num(m.quantity)), 0));
  return { entries, exits, closing };
}

function allCurrentRows() {
  return state.products.filter(p => p.active !== false).map(p => ({
    product: p,
    ...calculateProduct(p, state.month)
  }));
}

function computeCurrentStock() {
  const map = {};
  state.products.forEach(p => map[p.id] = 0);
  const allMoves = [
    ...state.receipts.map(r => ({ ...r, type: 'entry' })),
    ...state.consumptions.map(r => ({ ...r, type: 'exit' }))
  ];
  allMoves.forEach(m => {
    const prod = state.products.find(p => matchesProduct(m.product_id, p));
    const pid = prod ? prod.id : m.product_id;
    if (map[pid] === undefined) map[pid] = 0;
    map[pid] += (m.type === 'entry' ? num(m.quantity) : -num(m.quantity));
  });
  Object.keys(map).forEach(k => {
    map[k] = num(map[k]);
  });
  return map;
}

function stockStatusText(q) {
  const val = num(q);
  if (val > 0) return { text: 'Disponible', cls: 'stock-ok' };
  if (val === 0) return { text: 'Épuisé', cls: 'stock-empty' };
  return { text: 'Déficit', cls: 'stock-deficit' };
}

function renderDashboard() {
  const rows = allCurrentRows();
  byId('monthLabel').textContent = monthTitle(state.month);
  const mlTable = byId('monthLabelTable');
  if (mlTable) mlTable.textContent = monthTitle(state.month);

  byId('statProducts').textContent = rows.length;
  byId('statEntries').textContent = rows.filter(r => r.entries > 0).length;
  byId('statUsed').textContent = rows.filter(r => r.exits > 0).length;
  byId('statBalance').textContent = `${rows.filter(r => r.closing > 0).length} / ${rows.length}`;

  const emptyCount = rows.filter(r => r.closing === 0).length;
  const deficitCount = rows.filter(r => r.closing < 0).length;
  const okCount = rows.filter(r => r.closing > 0).length;
  const msg = [];
  if (emptyCount > 0) msg.push(`${emptyCount} produit(s) épuisé(s)`);
  if (deficitCount > 0) msg.push(`${deficitCount} produit(s) en déficit`);
  if (okCount === rows.length && rows.length > 0) msg.push('Tous les produits sont disponibles');
  byId('statProducts').title = msg.join(', ') || '';

  renderThresholdAlerts(rows);

  byId('stockTableBody').innerHTML = rows.map(r => {
    const statusClass = r.closing === 0 ? 'stock-empty' : (r.closing < 0 ? 'stock-deficit' : 'stock-ok');
    const statusText = r.closing === 0 ? 'Épuisé' : (r.closing < 0 ? 'Déficit' : 'Disponible');
    return `<tr>
      <td class="product-name">${escapeHtml(r.product.name)}</td>
      <td>${escapeHtml(r.product.unit || 'Kg')}</td>
      <td class="quantity">${fmt(r.entries)}</td>
      <td class="quantity">${fmt(r.exits)}</td>
      <td class="quantity"><strong>${fmt(r.closing)}</strong></td>
      <td><span class="balance-pill ${statusClass}">${statusText}</span></td>
    </tr>`;
  }).join('') || '<tr><td colspan="6" class="empty-state">Aucun produit actif.</td></tr>';

  const recent = [
    ...state.receipts.map(r => ({ ...r, type: 'entry' })),
    ...state.consumptions.map(r => ({ ...r, type: 'exit' }))
  ].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created_at || '').localeCompare(a.created_at || '')).slice(0, 8);

  byId('recentTableBody').innerHTML = recent.map(m =>
    `<tr>
      <td>${escapeHtml(m.date)}</td>
      <td><span class="movement-tag ${m.type}">${m.type === 'entry' ? 'Entrée' : 'Sortie'}</span></td>
      <td>${escapeHtml(productName(m.product_id))}</td>
      <td class="quantity">${fmt(m.quantity)} kg</td>
      <td>${escapeHtml(m.reference || m.reason || m.supplier || m.department || '—')}</td>
      <td class="actions"><button class="btn-edit" data-id="${escapeHtml(m.id)}" data-type="${escapeHtml(m.type)}">Modifier</button></td>
    </tr>`
  ).join('') || '<tr><td colspan="6" class="empty-state">Aucun mouvement enregistré pour le moment.</td></tr>';
}

function updateConsumptionStockHint() {
  const sel = byId('consumptionProduct');
  if (!sel) return;
  const opt = sel.options[sel.selectedIndex];
  const stock = opt ? num(opt.dataset.stock) : 0;
  const hintEl = byId('consumptionStockHint');
  const qtyInput = byId('consumptionQuantity');
  if (hintEl) {
    hintEl.innerHTML = stock > 0
      ? `Stock actuel disponible : <strong class="stock-ok">${fmt(stock)} Kg</strong>`
      : `<strong class="stock-empty">⚠️ Stock actuel épuisé (0 Kg)</strong>`;
  }
  if (qtyInput) {
    if (stock > 0) {
      qtyInput.max = stock;
    } else {
      qtyInput.removeAttribute('max');
    }
  }
}

function renderProductSelectors() {
  const active = state.products.filter(p => p.active !== false);
  const currentStock = computeCurrentStock();

  const consumptionSelect = byId('consumptionProduct');
  if (consumptionSelect) {
    const prevSelected = consumptionSelect.value;
    consumptionSelect.innerHTML = active.map(p => {
      const stock = currentStock[p.id] || 0;
      const isExhausted = stock <= 0;
      const label = `${p.name} (Dispo : ${fmt(stock)} ${p.unit || 'Kg'})${isExhausted ? ' — Épuisé' : ''}`;
      return `<option value="${escapeHtml(p.id)}" data-stock="${stock}"${p.id === prevSelected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    }).join('');
    updateConsumptionStockHint();
  }

  const receiptContainer = byId('receiptProducts');
  if (receiptContainer) {
    receiptContainer.innerHTML = active.map(p =>
      `<div class="quantity-item">
        <label for="receipt-${escapeHtml(p.id)}">${escapeHtml(p.name)} (${escapeHtml(p.unit || 'Kg')})</label>
        <input id="receipt-${escapeHtml(p.id)}" data-product-id="${escapeHtml(p.id)}" type="number" min="0" step="0.001" value="0">
        <small>Quantité livrée</small>
      </div>`
    ).join('');
  }
}

function renderReceiptState() {
  const inputDate = byId('receiptDate');
  if (!inputDate) return;
  if (!inputDate.value) inputDate.value = localDate();
  const d = inputDate.value;
  const receivedOnDate = new Set(state.receipts.filter(r => r.date === d).map(r => {
    const prod = state.products.find(p => matchesProduct(r.product_id, p));
    return prod ? prod.id : r.product_id;
  }));

  document.querySelectorAll('#receiptProducts .quantity-item').forEach(item => {
    const input = item.querySelector('input[data-product-id]');
    if (!input) return;
    const already = receivedOnDate.has(input.dataset.productId);
    item.classList.toggle('already-received', already);
    const small = item.querySelector('small');
    if (small) {
      small.textContent = already ? '⚠️ Déjà réceptionné à cette date' : 'Quantité livrée';
    }
  });
}

function renderReport() {
  const rows = allCurrentRows();
  byId('reportMonth').textContent = monthTitle(state.month);
  byId('reportGenerated').textContent = localDate();
  byId('reportTableBody').innerHTML = rows.map(r =>
    `<tr>
      <td>${escapeHtml(r.product.name)}</td>
      <td>${escapeHtml(r.product.unit || 'Kg')}</td>
      <td>${fmt(r.entries)}</td>
      <td>${fmt(r.exits)}</td>
      <td><strong>${fmt(r.closing)}</strong></td>
    </tr>`
  ).join('');
}

function groupByPeriod(movements, group) {
  const groups = {};
  movements.forEach(m => {
    const d = m.date || (m.created_at || '').slice(0, 10);
    let key = '';
    if (group === 'day') key = d;
    else if (group === 'month') key = d.slice(0, 7);
    else if (group === 'year') key = d.slice(0, 4);
    if (!groups[key]) groups[key] = [];
    groups[key].push(m);
  });
  return Object.entries(groups).sort((a, b) => b[0].localeCompare(a[0]));
}

function renderHistory() {
  const group = state.historyGroup;
  const filter = state.historyProductFilter;
  const movements = filter
    ? state.history.filter(m => matchesProduct(m.product_id, { id: filter, name: filter }))
    : state.history;
  const grouped = groupByPeriod(movements, group);
  const currentStock = computeCurrentStock();

  const filterSel = byId('historyProductFilter');
  if (filterSel) {
    const curVal = filter;
    filterSel.innerHTML = `<option value="">— Tous les produits —</option>` +
      state.products.filter(p => p.active !== false).map(p =>
        `<option value="${escapeHtml(p.id)}"${p.id === curVal ? ' selected' : ''}>${escapeHtml(p.name)}</option>`
      ).join('');
  }

  let html = '';
  let totalIn = 0;
  let totalOut = 0;

  if (!filter) {
    html += `<div class="history-summary"><h3>État actuel du stock</h3><div class="stock-grid">`;
    state.products.filter(p => p.active !== false).forEach(p => {
      const q = currentStock[p.id] || 0;
      const st = stockStatusText(q);
      html += `<div class="stat-card">
        <div>${escapeHtml(p.name)}</div>
        <div class="quantity"><strong>${fmt(q)} ${escapeHtml(p.unit || 'Kg')}</strong></div>
        <span class="balance-pill ${st.cls}">${st.text}</span>
      </div>`;
    });
    html += `</div></div>`;
  }

  grouped.forEach(([, items]) => items.forEach(m => {
    if (m.type === 'entry') totalIn += num(m.quantity);
    else totalOut += num(m.quantity);
  }));

  html += `<div class="history-summary totals">
    <div class="stat-card"><span>Total entrées</span><strong>${fmt(totalIn)} kg</strong></div>
    <div class="stat-card"><span>Total sorties</span><strong>${fmt(totalOut)} kg</strong></div>
    <div class="stat-card accent-card"><span>Solde net</span><strong>${fmt(totalIn - totalOut)} kg</strong></div>
  </div>`;

  const totalPages = Math.max(1, Math.ceil(grouped.length / HISTORY_GROUPS_PER_PAGE));
  if (state.historyPage >= totalPages) state.historyPage = 0;
  const pageGroups = grouped.slice(state.historyPage * HISTORY_GROUPS_PER_PAGE, (state.historyPage + 1) * HISTORY_GROUPS_PER_PAGE);

  if (grouped.length === 0) {
    html += `<div class="empty-state">Aucun mouvement enregistré${filter ? ' pour ce produit' : ''}.${filter ? ` <button class="btn btn-secondary btn-small" id="clearHistoryFilter" style="margin-left:8px">Tout afficher</button>` : ''}</div>`;
  } else {
    pageGroups.forEach(([period, items]) => {
      let periodIn = 0;
      let periodOut = 0;
      items.forEach(m => {
        if (m.type === 'entry') periodIn += num(m.quantity);
        else periodOut += num(m.quantity);
      });
      html += `<div class="history-group">
        <h4>${escapeHtml(period)} — Entrées : ${fmt(periodIn)} kg, Sorties : ${fmt(periodOut)} kg, Solde : ${fmt(periodIn - periodOut)} kg</h4>
        <table class="history-table">
          <thead><tr><th>Date et heure</th><th>Type</th><th>Produit</th><th>Quantité (kg)</th><th>Détails</th><th>Actions</th></tr></thead>
          <tbody>`;
      items.forEach(m => {
        const created = m.created_at
          ? new Date(m.created_at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
          : (m.date || '');
        const details = m.type === 'entry'
          ? [m.supplier ? `Fournisseur : ${escapeHtml(m.supplier)}` : '', m.reference ? `Réf : ${escapeHtml(m.reference)}` : '', m.note ? `Note : ${escapeHtml(m.note)}` : ''].filter(Boolean).join(' — ') || '—'
          : [m.department ? `Atelier : ${escapeHtml(m.department)}` : '', m.reason ? `Motif : ${escapeHtml(m.reason)}` : '', m.reference ? `Réf : ${escapeHtml(m.reference)}` : '', m.note ? `Note : ${escapeHtml(m.note)}` : ''].filter(Boolean).join(' — ') || '—';
        html += `<tr>
          <td>${escapeHtml(created)}</td>
          <td><span class="movement-tag ${m.type}">${m.type === 'entry' ? 'Entrée' : 'Sortie'}</span></td>
          <td>${escapeHtml(productName(m.product_id))}</td>
          <td class="quantity">${fmt(m.quantity)} kg</td>
          <td>${details}</td>
          <td><button type="button" class="btn-edit" data-id="${escapeHtml(m.id)}" data-type="${m.type}">Modifier</button></td>
        </tr>`;
      });
      html += `</tbody></table></div>`;
    });
  }

  byId('historyContent').innerHTML = html;

  const clearBtn = byId('clearHistoryFilter');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      state.historyProductFilter = '';
      state.historyPage = 0;
      if (filterSel) filterSel.value = '';
      renderHistory();
    });
  }

  renderHistoryPagination(totalPages, grouped.length);
}

function renderHistoryPagination(totalPages, totalGroups) {
  const el = byId('historyPagination');
  if (!el) return;
  if (totalPages <= 1) {
    el.innerHTML = '';
    return;
  }
  const page = state.historyPage;
  let html = `<span class="pagination-info">Page ${page + 1} / ${totalPages} (${totalGroups} période(s))</span><div class="pagination-btns">`;
  html += `<button class="btn btn-secondary btn-small" id="histPrev"${page === 0 ? ' disabled' : ''}>&#8592; Précédent</button>`;
  html += `<button class="btn btn-secondary btn-small" id="histNext"${page >= totalPages - 1 ? ' disabled' : ''}>Suivant &#8594;</button>`;
  html += `</div>`;
  el.innerHTML = html;

  const prevBtn = byId('histPrev');
  const nextBtn = byId('histNext');
  if (prevBtn) prevBtn.addEventListener('click', () => { if (state.historyPage > 0) { state.historyPage--; renderHistory(); } });
  if (nextBtn) nextBtn.addEventListener('click', () => { if (state.historyPage < totalPages - 1) { state.historyPage++; renderHistory(); } });
}

function renderThresholdAlerts(rows) {
  const el = byId('thresholdAlerts');
  if (!el) return;
  const alerts = rows.filter(r => {
    const t = num(state.thresholds[r.product.id]);
    return t > 0 && r.closing <= t;
  });
  if (alerts.length === 0) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  el.classList.remove('hidden');
  el.innerHTML = `<strong>⚠️ Alerte stock bas :</strong> ` +
    alerts.map(a => `<span class="threshold-pill">${escapeHtml(a.product.name)} : <strong>${fmt(a.closing)}</strong> kg (seuil : ${fmt(state.thresholds[a.product.id])} kg)</span>`).join(' ');
}

function renderProducts() {
  const el = byId('productsTableBody');
  if (!el) return;
  const thresholds = state.thresholds;
  el.innerHTML = state.products.map(p => {
    const threshold = num(thresholds[p.id] || 0);
    const active = p.active !== false;
    return `<tr>
      <td class="product-name">${escapeHtml(p.name)}</td>
      <td>${escapeHtml(p.unit || 'Kg')}</td>
      <td><span class="threshold-inline"><input type="number" class="threshold-input" data-product-id="${escapeHtml(p.id)}" value="${threshold}" min="0" step="0.001"><button class="btn btn-secondary btn-small save-threshold-btn" data-product-id="${escapeHtml(p.id)}" title="Sauvegarder le seuil">✓ Sauv.</button></span></td>
      <td><span class="balance-pill ${active ? 'stock-ok' : 'stock-empty'}">${active ? 'Actif' : 'Désactivé'}</span></td>
      <td><button class="btn btn-secondary btn-small toggle-product-btn" data-product-id="${escapeHtml(p.id)}" data-active="${active}">${active ? 'Désactiver' : 'Activer'}</button></td>
    </tr>`;
  }).join('') || `<tr><td colspan="5" class="empty-state">Aucun produit.</td></tr>`;
}

function exportDetailedCsv() {
  const movements = state.history;
  if (!movements.length) {
    showMessage('Aucun mouvement à exporter.', 'error');
    return;
  }
  const headers = ['Date', 'Type', 'Produit', 'Quantité (kg)', 'Fournisseur / Atelier', 'Motif / Référence', 'Observation', 'Enregistré le'];
  const rows = movements.map(m => [
    m.date,
    m.type === 'entry' ? 'Entrée' : 'Sortie',
    productName(m.product_id),
    num(m.quantity),
    m.type === 'entry' ? (m.supplier || '') : (m.department || ''),
    m.type === 'entry' ? (m.reference || '') : (m.reason || m.reference || ''),
    m.note || '',
    m.created_at || ''
  ]);
  const csv = '\uFEFF' + [headers, ...rows].map(row => row.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(';')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mouvements-complets-${localDate()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function renderAll() {
  byId('monthPicker').value = state.month;
  renderProductSelectors();
  renderDashboard();
  renderReceiptState();
  renderReport();
  renderHistory();
  renderProducts();
}

function navigate(view) {
  state.view = view;
  document.querySelectorAll('.view-section').forEach(el => el.classList.toggle('hidden', el.id !== `view-${view}`));
  document.querySelectorAll('.nav-link').forEach(el => el.classList.toggle('active', el.dataset.view === view));
  const titles = {
    dashboard: 'Vue d’ensemble',
    receipts: 'Réception de stock',
    consumption: 'Consommation',
    reports: 'Rapports',
    history: 'Historique et mouvements',
    products: 'Gestion des produits'
  };
  byId('pageTitle').textContent = titles[view] || 'Stock sensible';
  if (view === 'receipts') renderReceiptState();
  if (view === 'consumption') renderProductSelectors();
  if (view === 'reports') renderReport();
  if (view === 'products') renderProducts();
  if (view === 'history') renderHistory();
}

function openEditRecord(record) {
  state.editing = record;
  state._modalOpenedAt = Date.now();
  const modal = byId('editModal');
  const isEntry = record.type === 'entry';
  byId('editRecordType').value = isEntry ? 'receipt' : 'consumption';
  byId('editRecordId').value = record.id;
  byId('editDate').value = record.date || '';
  byId('editQuantity').value = num(record.quantity);
  byId('editProduct').value = productName(record.product_id);
  byId('editProduct').disabled = true;

  byId('editExtraValue').value = '';
  byId('editReferenceValue').value = '';
  byId('editDepartmentValue').value = '';
  byId('editReasonValue').value = '';
  byId('editNoteValue').value = '';
  setFormError('editError');

  if (isEntry) {
    byId('editTypeLabel').textContent = 'Modifier réception';
    byId('editExtraLabel').textContent = 'Fournisseur';
    byId('editExtraValue').value = record.supplier || '';
    byId('editReferenceValue').value = record.reference || '';
    byId('editNoteValue').value = record.note || '';
    byId('editReferenceGroup').classList.remove('hidden');
    byId('editExtraGroup').classList.remove('hidden');
    byId('editNoteGroup').classList.remove('hidden');
    byId('editReasonGroup').classList.add('hidden');
    byId('editDepartmentGroup').classList.add('hidden');
  } else {
    byId('editTypeLabel').textContent = 'Modifier consommation';
    byId('editReferenceValue').value = record.reference || '';
    byId('editReferenceGroup').classList.remove('hidden');
    byId('editDepartmentValue').value = record.department || '';
    byId('editReasonValue').value = record.reason || '';
    byId('editNoteValue').value = record.note || '';
    byId('editExtraGroup').classList.add('hidden');
    byId('editNoteGroup').classList.remove('hidden');
    byId('editReasonGroup').classList.remove('hidden');
    byId('editDepartmentGroup').classList.remove('hidden');
  }
  modal.classList.remove('hidden');
}

function closeEditRecord() {
  state.editing = null;
  byId('editModal').classList.add('hidden');
  byId('editError').textContent = '';
}

async function saveEditRecord() {
  if (!state.editing) return;
  const type = byId('editRecordType').value;
  const id = byId('editRecordId').value;
  const date = byId('editDate').value;
  const quantity = num(byId('editQuantity').value);
  const extra = byId('editExtraValue').value.trim();

  if (!date || quantity <= 0) {
    byId('editError').textContent = 'Vérifiez la date et la quantité.';
    return;
  }

  const payload = { type, record_id: id, date, quantity };
  if (type === 'receipt') {
    payload.supplier = extra;
    payload.reference = byId('editReferenceValue').value.trim();
    payload.note = byId('editNoteValue').value.trim();
  } else {
    payload.reason = byId('editReasonValue').value.trim();
    payload.department = byId('editDepartmentValue').value.trim();
    payload.reference = byId('editReferenceValue').value.trim();
    payload.note = byId('editNoteValue').value.trim();
  }

  try {
    setBusy(true);
    const result = await api('update_record', payload);
    if (!result || result.updated !== true) throw new Error('Le serveur n’a pas confirmé la modification.');
    closeEditRecord();
    await loadData();
    showMessage('Enregistrement modifié avec succès.', 'success');
  } catch (err) {
    byId('editError').textContent = err.message;
  } finally {
    setBusy(false);
  }
}

async function deleteEditRecord() {
  if (!state.editing) return;
  const type = byId('editRecordType').value;
  const id = byId('editRecordId').value;
  if (!confirm('Êtes-vous sûr de vouloir supprimer définitivement cet enregistrement ?')) return;

  try {
    setBusy(true);
    const result = await api('delete_record', { type, record_id: id });
    if (!result || result.deleted !== true) throw new Error('Le serveur n’a pas confirmé la suppression.');
    closeEditRecord();
    await loadData();
    showMessage('Enregistrement supprimé avec succès.', 'success');
  } catch (err) {
    byId('editError').textContent = err.message;
  } finally {
    setBusy(false);
  }
}

// Event Listeners
byId('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  byId('loginError').textContent = '';
  const pin = byId('accessPin').value;
  try {
    setBusy(true);
    await login(pin);
    byId('accessPin').value = '';
  } catch (err) {
    byId('loginError').textContent = err.message;
  } finally {
    setBusy(false);
  }
});

document.querySelectorAll('.nav-link').forEach(btn => btn.addEventListener('click', () => navigate(btn.dataset.view)));
document.querySelectorAll('[data-go]').forEach(btn => btn.addEventListener('click', () => navigate(btn.dataset.go)));

byId('monthPicker').addEventListener('change', e => {
  if (e.target.value) {
    state.month = e.target.value;
    renderAll();
  }
});

byId('refreshBtn').addEventListener('click', () => loadData().catch(() => {}));

byId('logoutBtn').addEventListener('click', async () => {
  if (!confirm('Voulez-vous vraiment vous déconnecter ?')) return;
  try { await api('logout'); } catch (_) {}
  byId('appShell').classList.add('hidden');
  byId('loginScreen').classList.remove('hidden');
});

byId('receiptForm').addEventListener('submit', async e => {
  e.preventDefault();
  setFormError('receiptError');
  const date = byId('receiptDate').value;
  if (!date) {
    setFormError('receiptError', 'Veuillez indiquer la date de réception.');
    return;
  }
  const items = [...document.querySelectorAll('#receiptProducts input')]
    .map(input => ({ product_id: input.dataset.productId, quantity: num(input.value) }))
    .filter(x => x.quantity > 0);

  if (!items.length) {
    setFormError('receiptError', 'Saisissez au moins une quantité positive.');
    return;
  }
  try {
    setBusy(true);
    await api('save_receipt_batch', {
      date,
      items,
      supplier: byId('receiptSupplier').value.trim(),
      reference: byId('receiptReference').value.trim(),
      note: byId('receiptNote').value.trim()
    });
    await loadData();
    navigate('dashboard');
    showMessage('Réception enregistrée avec succès.');
    byId('receiptForm').reset();
    byId('receiptDate').value = localDate();
  } catch (err) {
    setFormError('receiptError', err.message);
  } finally {
    setBusy(false);
  }
});

const consumptionProductSelect = byId('consumptionProduct');
if (consumptionProductSelect) {
  consumptionProductSelect.addEventListener('change', updateConsumptionStockHint);
}

byId('consumptionForm').addEventListener('submit', async e => {
  e.preventDefault();
  setFormError('consumptionError');
  const date = byId('consumptionDate').value;
  const productId = byId('consumptionProduct').value;
  const quantity = num(byId('consumptionQuantity').value);

  if (!date || !productId || quantity <= 0) {
    setFormError('consumptionError', 'Vérifiez la date, le produit et la quantité (doit être > 0).');
    return;
  }

  const currentStock = computeCurrentStock();
  const availableStock = currentStock[productId] || 0;
  if (quantity > availableStock) {
    setFormError('consumptionError', `Stock insuffisant : vous demandez ${fmt(quantity)} Kg mais le stock disponible n'est que de ${fmt(availableStock)} Kg.`);
    return;
  }

  const payload = {
    date,
    product_id: productId,
    quantity,
    department: byId('consumptionDepartment').value.trim(),
    reason: byId('consumptionReason').value.trim(),
    reference: byId('consumptionReference').value.trim(),
    note: byId('consumptionNote').value.trim()
  };

  try {
    setBusy(true);
    await api('save_consumption', payload);
    byId('consumptionForm').reset();
    byId('consumptionDate').value = localDate();
    await loadData();
    navigate('dashboard');
    showMessage('Sortie enregistrée avec succès. Le stock a été recalculé.');
  } catch (err) {
    setFormError('consumptionError', err.message);
  } finally {
    setBusy(false);
  }
});

byId('printBtn').addEventListener('click', () => {
  renderReport();
  window.print();
});

byId('csvBtn').addEventListener('click', () => {
  const rows = allCurrentRows();
  const data = [
    ['Produit', 'Unité', 'Entrée', 'Sortie', 'Stock final'],
    ...rows.map(r => [r.product.name, r.product.unit || 'Kg', r.entries, r.exits, r.closing])
  ];
  const csv = '\uFEFF' + data.map(row => row.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(';')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rapport-stock-sensible-${state.month}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

byId('editForm').addEventListener('submit', async e => {
  e.preventDefault();
  await saveEditRecord();
});
byId('editCancelBtn').addEventListener('click', closeEditRecord);
byId('editCloseBtn').addEventListener('click', closeEditRecord);
byId('editDeleteBtn').addEventListener('click', deleteEditRecord);
byId('editModalBackdrop').addEventListener('click', e => {
  e.preventDefault();
  closeEditRecord();
});
document.querySelector('#editModal .modal-card')?.addEventListener('click', e => e.stopPropagation());

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !byId('editModal').classList.contains('hidden')) {
    closeEditRecord();
  }
});

document.addEventListener('click', async e => {
  if (!(e.target instanceof Element)) return;

  const btn = e.target.closest('.btn-edit');
  if (btn) {
    const type = btn.dataset.type;
    if (type !== 'entry' && type !== 'exit') {
      showMessage('Type de mouvement invalide.', 'error');
      return;
    }
    const source = type === 'entry' ? state.receipts : state.consumptions;
    const record = source.find(r => String(r.id) === String(btn.dataset.id));
    if (!record) {
      showMessage('Mouvement introuvable. Actualisez les données puis réessayez.', 'error');
      return;
    }
    openEditRecord({ ...record, type });
    return;
  }

  const saveThresholdBtn = e.target.closest('.save-threshold-btn');
  if (saveThresholdBtn) {
    const pid = saveThresholdBtn.dataset.productId;
    const input = document.querySelector(`.threshold-input[data-product-id="${pid}"]`);
    if (input) {
      const val = num(input.value);
      state.thresholds[pid] = val;
      saveThresholds(state.thresholds);
      showMessage(`Seuil d'alerte enregistré pour ce produit (${val} kg).`);
      renderThresholdAlerts(allCurrentRows());
    }
    return;
  }

  const toggleProductBtn = e.target.closest('.toggle-product-btn');
  if (toggleProductBtn) {
    const pid = toggleProductBtn.dataset.productId;
    const isCurrentlyActive = toggleProductBtn.dataset.active === 'true';
    const newStatus = !isCurrentlyActive;
    if (!confirm(`Voulez-vous vraiment ${newStatus ? 'activer' : 'désactiver'} ce produit ?`)) return;
    try {
      setBusy(true);
      await api('update_product', { id: pid, active: newStatus });
      await loadData();
      showMessage(`Produit ${newStatus ? 'activé' : 'désactivé'} avec succès.`);
    } catch (err) {
      showMessage(err.message, 'error');
    } finally {
      setBusy(false);
    }
    return;
  }
});

document.querySelectorAll('[data-history-group]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.historyGroup = btn.dataset.historyGroup;
    document.querySelectorAll('[data-history-group]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderHistory();
  });
});

const histFilterSel = byId('historyProductFilter');
if (histFilterSel) {
  histFilterSel.addEventListener('change', e => {
    state.historyProductFilter = e.target.value;
    state.historyPage = 0;
    renderHistory();
  });
}

const detailedCsvBtn = byId('exportDetailedCsvBtn');
if (detailedCsvBtn) {
  detailedCsvBtn.addEventListener('click', exportDetailedCsv);
}

const addProductForm = byId('addProductForm');
if (addProductForm) {
  addProductForm.addEventListener('submit', async e => {
    e.preventDefault();
    setFormError('addProductError', '');
    const name = byId('newProductName').value.trim();
    const unit = byId('newProductUnit').value.trim() || 'Kg';
    const threshold = num(byId('newProductThreshold').value);
    if (!name) {
      setFormError('addProductError', 'Veuillez saisir le nom du produit.');
      return;
    }
    try {
      setBusy(true);
      const res = await api('add_product', { name, unit });
      if (threshold > 0 && res && res.id) {
        state.thresholds[res.id] = threshold;
        saveThresholds(state.thresholds);
      }
      addProductForm.reset();
      byId('newProductUnit').value = 'Kg';
      byId('newProductThreshold').value = '0';
      await loadData();
      showMessage('Produit ajouté avec succès.');
    } catch (err) {
      setFormError('addProductError', err.message);
    } finally {
      setBusy(false);
    }
  });
}

const receiptDateInput = byId('receiptDate');
if (receiptDateInput) {
  receiptDateInput.addEventListener('change', renderReceiptState);
}

// Initial defaults
byId('monthPicker').value = state.month;
byId('receiptDate').value = localDate();
byId('consumptionDate').value = localDate();
