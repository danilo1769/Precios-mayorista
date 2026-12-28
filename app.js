/* PrecioPlaza — Lógica principal (datos oficiales DANE SIPSA) */
(function () {
  'use strict';

  const CATEGORIES = {
    all: { label: 'Todos', color: '#14593e' },
    favs: { label: 'Favoritos', color: '#f59e0b' },
    frutas: { label: 'Frutas', color: '#d97706' },
    verduras: { label: 'Verduras', color: '#15803d' },
    tuberculos: { label: 'Tubérculos y plátanos', color: '#9a3412' },
    granos: { label: 'Granos y abarrotes', color: '#a16207' },
    proteinas: { label: 'Carnes y pescados', color: '#be123c' },
    lacteos: { label: 'Huevos y lácteos', color: '#0369a1' },
    procesados: { label: 'Otros', color: '#6d28d9' },
    down: { label: 'Bajaron', color: '#15803d' },
    up: { label: 'Subieron', color: '#c2410c' },
  };

  const PERISHABLE_CATS = new Set(['frutas', 'verduras', 'tuberculos']);

  const STORAGE_KEY_LIST = 'precioplaza_lista_v1';
  const STORAGE_KEY_FAVS = 'precioplaza_favs_v1';
  const STORAGE_KEY_PREFS = 'precioplaza_prefs_v1';

  const state = {
    data: null,
    mode: 'weekly', // 'weekly' | 'daily'
    locationId: 0,
    category: 'all',
    search: '',
    sort: 'produce_first',
    unitView: 'both', // 'both' | 'lb' | 'kg'
    margin: 25,
    shrinkage: 5,
    rounding: 100,
    favs: new Set(loadJson(STORAGE_KEY_FAVS, [])),
    list: loadJson(STORAGE_KEY_LIST, []),
    activeModalRow: null,
    chartRange: 0, // 0 = todo el histórico disponible
    isHttpMode: window.location.protocol === 'http:' || window.location.protocol === 'https:',
    backendSyncAvailable: false,
    backendTokenRequired: false,
  };

  // Cargar preferencias guardadas
  const savedPrefs = loadJson(STORAGE_KEY_PREFS, null);
  if (savedPrefs) {
    if (typeof savedPrefs.margin === 'number') state.margin = savedPrefs.margin;
    if (typeof savedPrefs.shrinkage === 'number') state.shrinkage = savedPrefs.shrinkage;
    if (typeof savedPrefs.rounding === 'number') state.rounding = savedPrefs.rounding;
    if (['both', 'lb', 'kg'].includes(savedPrefs.unitView)) state.unitView = savedPrefs.unitView;
  }

  // Referencias DOM
  const $ = (id) => document.getElementById(id);
  const el = {
    livePillText: $('livePillText'),
    syncBtn: $('syncBtn'),
    syncIcon: $('syncIcon'),
    syncBtnLabel: $('syncBtnLabel'),
    openListBtn: $('openListBtn'),
    listCountBadge: $('listCountBadge'),
    tabWeekly: $('tabWeekly'),
    tabDaily: $('tabDaily'),
    weeklyMetaShort: $('weeklyMetaShort'),
    dailyMetaShort: $('dailyMetaShort'),
    locationLabel: $('locationLabel'),
    locationSelect: $('locationSelect'),
    kpiTotal: $('kpiTotal'),
    kpiDate: $('kpiDate'),
    kpiDown: $('kpiDown'),
    kpiUp: $('kpiUp'),
    kpiBestDropCard: $('kpiBestDropCard'),
    kpiBestDropName: $('kpiBestDropName'),
    kpiBestDropPct: $('kpiBestDropPct'),
    oppsSection: $('oppsSection'),
    oppsNote: $('oppsNote'),
    oppsGrid: $('oppsGrid'),
    searchInput: $('searchInput'),
    clearSearchBtn: $('clearSearchBtn'),
    sortSelect: $('sortSelect'),
    categoryChips: $('categoryChips'),
    marginRange: $('marginRange'),
    marginValue: $('marginValue'),
    shrinkageSelect: $('shrinkageSelect'),
    roundingSelect: $('roundingSelect'),
    boardTitle: $('boardTitle'),
    boardSubtitle: $('boardSubtitle'),
    thCost: $('thCost'),
    thChange: $('thChange'),
    thSuggested: $('thSuggested'),
    priceTableBody: $('priceTableBody'),
    cardsMobile: $('cardsMobile'),
    emptyState: $('emptyState'),
    resetFiltersBtn: $('resetFiltersBtn'),
    exportTableCsvBtn: $('exportTableCsvBtn'),
    footerSyncInfo: $('footerSyncInfo'),
    detailModal: $('detailModal'),
    closeModalBtn: $('closeModalBtn'),
    modalCatBadge: $('modalCatBadge'),
    modalTitle: $('modalTitle'),
    modalLocation: $('modalLocation'),
    modalAvg: $('modalAvg'),
    modalUnitSub: $('modalUnitSub'),
    modalRangeBox: $('modalRangeBox'),
    modalRange: $('modalRange'),
    modalRangeNote: $('modalRangeNote'),
    modalChange: $('modalChange'),
    modalChangeSub: $('modalChangeSub'),
    modalSuggested: $('modalSuggested'),
    modalProfitSub: $('modalProfitSub'),
    modalChartTitle: $('modalChartTitle'),
    chartRangePills: $('chartRangePills'),
    modalChartSpan: $('modalChartSpan'),
    modalChartBox: $('modalChartBox'),
    modalCompareTitle: $('modalCompareTitle'),
    modalCompareList: $('modalCompareList'),
    modalEquivGrid: $('modalEquivGrid'),
    calcQty: $('calcQty'),
    calcUnit: $('calcUnit'),
    calcCost: $('calcCost'),
    calcRevenue: $('calcRevenue'),
    calcProfit: $('calcProfit'),
    modalAddListBtn: $('modalAddListBtn'),
    listDrawer: $('listDrawer'),
    closeListBtn: $('closeListBtn'),
    drawerBody: $('drawerBody'),
    drawerFoot: $('drawerFoot'),
    listTotalCost: $('listTotalCost'),
    listTotalRevenue: $('listTotalRevenue'),
    listTotalProfit: $('listTotalProfit'),
    copyWhatsappBtn: $('copyWhatsappBtn'),
    exportListCsvBtn: $('exportListCsvBtn'),
    printListBtn: $('printListBtn'),
    clearListBtn: $('clearListBtn'),
    toast: $('toast'),
  };

  // ====== Utilidades ======
  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  function savePrefs() {
    saveJson(STORAGE_KEY_PREFS, {
      margin: state.margin,
      shrinkage: state.shrinkage,
      rounding: state.rounding,
      unitView: state.unitView,
    });
  }

  const copFmt = new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  });

  function fmtCOP(val) {
    if (val === null || val === undefined || !isFinite(val)) return '—';
    return copFmt.format(Math.round(val));
  }

  function fmtShortDate(iso) {
    if (!iso) return '—';
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    if (!y || !m || !d) return iso;
    return `${d} ${months[m - 1]} ${y}`;
  }

  function fmtDayMonth(iso) {
    if (!iso) return '';
    const [, m, d] = iso.slice(0, 10).split('-').map(Number);
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    return `${d} ${months[m - 1]}`;
  }

  function normText(str) {
    return (str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Determinar unidad real reportada por DANE SIPSA
  function getProductUnit(name) {
    const n = normText(name);
    if (n.startsWith('huevo ')) {
      return { base: 'und', baseLabel: 'unidad', isWeight: false, isEgg: true };
    }
    if (n.startsWith('aceite ') || n.startsWith('vinagre') || n.startsWith('jugo de frutas')) {
      return { base: 'L', baseLabel: 'litro', isWeight: false, isEgg: false };
    }
    return { base: 'kg', baseLabel: 'kilo', isWeight: true, isEgg: false };
  }

  function getUnitOptions(unitInfo) {
    if (unitInfo.isEgg) {
      return [
        { key: 'und', label: 'Unidad', factor: 1 },
        { key: 'cubeta', label: 'Cubeta (30 und)', factor: 30 },
        { key: 'docena', label: 'Docena (12 und)', factor: 12 },
      ];
    }
    if (unitInfo.base === 'L') {
      return [
        { key: 'L', label: 'Litro (1 L)', factor: 1 },
        { key: 'caja12', label: 'Caja (12 L)', factor: 12 },
      ];
    }
    return [
      { key: 'kg', label: 'Kilo (1 kg)', factor: 1 },
      { key: 'lb', label: 'Libra (500 g)', factor: 0.5 },
      { key: 'arroba', label: 'Arroba (12,5 kg)', factor: 12.5 },
      { key: 'canastilla', label: 'Canastilla (25 kg)', factor: 25 },
      { key: 'bulto', label: 'Bulto (50 kg)', factor: 50 },
    ];
  }

  function roundPrice(val) {
    const step = state.rounding || 1;
    if (step <= 1) return Math.round(val);
    return Math.ceil(val / step) * step;
  }

  // Cálculo real de precio sugerido considerando merma en perecederos + margen deseado
  function calcSuggestedPrice(costBase, cat) {
    const shrinkPct = PERISHABLE_CATS.has(cat) ? state.shrinkage / 100 : 0;
    const effectiveCost = shrinkPct < 0.99 ? costBase / (1 - shrinkPct) : costBase;
    const rawSale = effectiveCost * (1 + state.margin / 100);
    return roundPrice(rawSale);
  }

  function pctChange(curr, prev) {
    if (!prev || prev <= 0 || !curr || curr <= 0) return null;
    return ((curr - prev) / prev) * 100;
  }

  let toastTimer = null;
  function showToast(msg, ms = 3200) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, ms);
  }

  function isKnownStaticHost() {
    const h = window.location.hostname || '';
    return (
      h.endsWith('github.io') ||
      h.endsWith('netlify.app') ||
      h.endsWith('pages.dev') ||
      h.endsWith('vercel.app')
    );
  }

  function loadLocalScriptData() {
    return new Promise((resolve) => {
      if (window.SIPSA_DATA) return resolve(window.SIPSA_DATA);
      const s = document.createElement('script');
      s.src = 'data/sipsa_data.js';
      s.onload = () => resolve(window.SIPSA_DATA || null);
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
  }

  // ====== Carga de datos (una sola descarga en web y respaldo offline en file://) ======
  async function loadData() {
    if (state.isHttpMode) {
      try {
        const staticRes = await fetch('data/sipsa_snapshot.json', { cache: 'no-cache' });
        if (staticRes.ok) {
          state.data = await staticRes.json();
          if (!isKnownStaticHost()) {
            await probeSyncBackend();
          }
          onDataReady();
          return;
        }
      } catch (_) {}
    }

    // Solo en file:// (doble clic en index.html) o respaldo local
    const fallback = await loadLocalScriptData();
    if (fallback) {
      state.data = fallback;
      onDataReady();
      return;
    }

    el.livePillText.textContent = 'Error cargando datos';
    showToast('No se encontró data/sipsa_snapshot.json ni data/sipsa_data.js.', 6000);
  }

  async function probeSyncBackend() {
    try {
      const res = await fetch('/api/sync-status', { cache: 'no-store' });
      if (!res.ok) return;
      const st = await res.json();
      if (typeof st.inProgress === 'boolean') {
        state.backendSyncAvailable = true;
        state.backendTokenRequired = Boolean(st.tokenRequired);
      }
    } catch (_) {}
  }

  function configureSyncButton() {
    if (state.backendSyncAvailable && !state.backendTokenRequired) {
      el.syncBtn.hidden = false;
      el.syncBtnLabel.textContent = 'Actualizar DANE';
      return;
    }
    if (state.backendSyncAvailable && state.backendTokenRequired) {
      el.syncBtnLabel.textContent = 'Actualización auto';
      el.syncBtn.title = 'Este servidor actualiza los precios automáticamente cada día hábil después de las 2:35 p. m.';
      return;
    }
    // En hosting estático (GitHub Pages / Netlify / file://) mantener como botón informativo discreto
    el.syncBtnLabel.textContent = 'Corte automático';
    el.syncBtn.title = 'Los datos se actualizan automáticamente desde DANE SIPSA después de las 2:00 p. m.';
  }

  function onDataReady() {
    const w = state.data.weekly;
    const d = state.data.daily;
    el.weeklyMetaShort.textContent = `${w.plazas.length} plazas · ${w.products.length} prod.`;
    el.dailyMetaShort.textContent = `${d.cities.length} ciudades · ${d.products.length} básicos`;
    el.livePillText.textContent = `Diario: ${fmtShortDate(d.latestDate)} · Plazas: ${fmtShortDate(w.latestDate)}`;

    if (state.data.syncedAt) {
      const syncDate = new Date(state.data.syncedAt);
      el.footerSyncInfo.textContent = `Última sincronización: ${syncDate.toLocaleString('es-CO')}.`;
    }

    // Ajustar controles con preferencias cargadas
    el.marginRange.value = String(state.margin);
    el.marginValue.textContent = `${state.margin}%`;
    el.shrinkageSelect.value = String(state.shrinkage);
    el.roundingSelect.value = String(state.rounding);
    document.querySelectorAll('.unit-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.unit === state.unitView);
    });

    populateLocationSelect();
    configureSyncButton();
    updateListBadge();
    renderAll();
  }

  // ====== Transformación de filas activas ======
  function getActiveRows() {
    if (!state.data) return [];
    if (state.mode === 'weekly') {
      const w = state.data.weekly;
      const plaza = w.plazas[state.locationId] || w.plazas[0];
      return w.rows
        .filter((r) => r[0] === plaza.id)
        .map((r) => {
          const prod = w.products[r[1]];
          const unit = getProductUnit(prod.name);
          const avg = r[2];
          const min = r[3];
          const max = r[4];
          const prev = r[5];
          const dateIdx = r[6];
          const hist = r[7];
          const change = pctChange(avg, prev);
          const suggested = calcSuggestedPrice(avg, prod.cat);
          return {
            key: `w:${plaza.id}:${prod.id}`,
            mode: 'weekly',
            locationId: plaza.id,
            locationName: plaza.name,
            productId: prod.id,
            name: prod.name,
            cat: prod.cat,
            unit,
            avg,
            min,
            max,
            prev,
            prevLabel: 'vs. sem. ant.',
            date: w.dates[dateIdx] || w.latestDate,
            change,
            hist,
            dates: w.dates,
            suggested,
            profit: suggested - avg,
          };
        });
    } else {
      const d = state.data.daily;
      const city = d.cities[state.locationId] || d.cities[0];
      return d.rows
        .filter((r) => r[0] === city.id)
        .map((r) => {
          const prod = d.products[r[1]];
          const unit = getProductUnit(prod.name);
          const avg = r[2];
          const prevDay = r[3];
          const prevWeek = r[4];
          const dateIdx = r[5];
          const hist = r[6];
          const change = pctChange(avg, prevDay);
          const changeWeek = pctChange(avg, prevWeek);
          const suggested = calcSuggestedPrice(avg, prod.cat);
          return {
            key: `d:${city.id}:${prod.id}`,
            mode: 'daily',
            locationId: city.id,
            locationName: city.name,
            productId: prod.id,
            name: prod.name,
            cat: prod.cat,
            unit,
            avg,
            min: null,
            max: null,
            prev: prevDay,
            prevWeek,
            changeWeek,
            prevLabel: 'vs. día ant.',
            date: d.dates[dateIdx] || d.latestDate,
            change,
            hist,
            dates: d.dates,
            suggested,
            profit: suggested - avg,
          };
        });
    }
  }

  function populateLocationSelect() {
    const isWeekly = state.mode === 'weekly';
    const items = isWeekly ? state.data.weekly.plazas : state.data.daily.cities;
    el.locationLabel.textContent = isWeekly
      ? 'Plaza / Central de abastos'
      : 'Ciudad de referencia (diario)';

    el.locationSelect.innerHTML = items
      .map(
        (it) =>
          `<option value="${it.id}">${escapeHtml(it.name)} (${it.count})</option>`
      )
      .join('');

    if (state.locationId >= items.length) state.locationId = 0;
    el.locationSelect.value = String(state.locationId);
  }

  // ====== Renderizado global ======
  function renderAll() {
    const allRows = getActiveRows();
    renderKpis(allRows);
    renderOpportunities(allRows);
    renderCategoryChips(allRows);
    renderBoard(allRows);
  }

  function renderKpis(rows) {
    const total = rows.length;
    const downRows = rows.filter((r) => r.change !== null && r.change < -0.5);
    const upRows = rows.filter((r) => r.change !== null && r.change > 0.5);
    const sortedDrops = [...downRows].sort((a, b) => a.change - b.change);
    const best = sortedDrops[0] || null;

    el.kpiTotal.textContent = total.toString();
    el.kpiDate.textContent = `Corte: ${fmtShortDate(
      state.mode === 'weekly' ? state.data.weekly.latestDate : state.data.daily.latestDate
    )}`;
    el.kpiDown.textContent = downRows.length.toString();
    el.kpiUp.textContent = upRows.length.toString();

    if (best) {
      el.kpiBestDropName.textContent = best.name;
      el.kpiBestDropPct.textContent = `${best.change.toFixed(1)}% · ${fmtCOP(best.avg)}/${best.unit.base}`;
      el.kpiBestDropCard.onclick = () => openDetailModal(best);
    } else {
      el.kpiBestDropName.textContent = 'Sin bajas';
      el.kpiBestDropPct.textContent = 'Estable esta jornada';
      el.kpiBestDropCard.onclick = null;
    }
  }

  function renderOpportunities(rows) {
    const drops = rows
      .filter((r) => PERISHABLE_CATS.has(r.cat) && r.change !== null && r.change < -0.5)
      .sort((a, b) => a.change - b.change)
      .slice(0, 4);

    if (drops.length === 0) {
      el.oppsSection.hidden = true;
      return;
    }
    el.oppsSection.hidden = false;
    el.oppsNote.textContent =
      state.mode === 'weekly'
        ? 'Mayor baja frente a la semana anterior'
        : 'Mayor baja frente al día anterior';

    el.oppsGrid.innerHTML = drops
      .map((r) => {
        const displayPrice = r.unit.isWeight ? r.avg / 2 : r.avg;
        const unitLabel = r.unit.isWeight ? 'libra' : r.unit.baseLabel;
        const sugLabel = r.unit.isWeight
          ? `Vende a ${fmtCOP(calcSuggestedPrice(r.avg / 2, r.cat))}/lb`
          : `Vende a ${fmtCOP(r.suggested)}/${r.unit.base}`;
        return `
          <button type="button" class="opp-card" data-key="${escapeHtml(r.key)}">
            <div class="opp-top">
              <span class="opp-name">${escapeHtml(r.name)}</span>
              <span class="delta-badge delta-down">▼ ${Math.abs(r.change).toFixed(1)}%</span>
            </div>
            <div class="opp-price-row">
              <span class="opp-price">${fmtCOP(displayPrice)}</span>
              <span class="opp-unit">/ ${unitLabel}</span>
            </div>
            <div class="opp-foot">${fmtCOP(r.avg)}/${r.unit.base} · ${sugLabel}</div>
          </button>
        `;
      })
      .join('');

    el.oppsGrid.querySelectorAll('.opp-card').forEach((card) => {
      card.addEventListener('click', () => {
        const row = rows.find((x) => x.key === card.dataset.key);
        if (row) openDetailModal(row);
      });
    });
  }

  function renderCategoryChips(rows) {
    const counts = {
      all: rows.length,
      favs: rows.filter((r) => state.favs.has(r.name)).length,
      frutas: rows.filter((r) => r.cat === 'frutas').length,
      verduras: rows.filter((r) => r.cat === 'verduras').length,
      tuberculos: rows.filter((r) => r.cat === 'tuberculos').length,
      granos: rows.filter((r) => r.cat === 'granos').length,
      proteinas: rows.filter((r) => r.cat === 'proteinas').length,
      lacteos: rows.filter((r) => r.cat === 'lacteos').length,
      procesados: rows.filter((r) => r.cat === 'procesados').length,
      down: rows.filter((r) => r.change !== null && r.change < -0.5).length,
      up: rows.filter((r) => r.change !== null && r.change > 0.5).length,
    };

    const order =
      state.mode === 'weekly'
        ? ['all', 'frutas', 'verduras', 'tuberculos', 'granos', 'proteinas', 'lacteos', 'procesados', 'down', 'up', 'favs']
        : ['all', 'frutas', 'verduras', 'tuberculos', 'down', 'up', 'favs'];

    el.categoryChips.innerHTML = order
      .filter((k) => k === 'all' || k === 'favs' || counts[k] > 0)
      .map((k) => {
        const meta = CATEGORIES[k];
        const active = state.category === k ? 'active' : '';
        return `
          <button type="button" class="chip ${active}" data-cat="${k}">
            <span class="chip-dot" style="background:${active ? '#fff' : meta.color}"></span>
            <span>${meta.label}</span>
            <span class="chip-count">${counts[k]}</span>
          </button>
        `;
      })
      .join('');

    el.categoryChips.querySelectorAll('.chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.category = btn.dataset.cat;
        renderCategoryChips(rows);
        renderBoard(rows);
      });
    });
  }

  function filterAndSortRows(rows) {
    const q = normText(state.search.trim());
    let filtered = rows.filter((r) => {
      if (state.category === 'favs' && !state.favs.has(r.name)) return false;
      if (state.category === 'down' && !(r.change !== null && r.change < -0.5)) return false;
      if (state.category === 'up' && !(r.change !== null && r.change > 0.5)) return false;
      if (
        !['all', 'favs', 'down', 'up'].includes(state.category) &&
        r.cat !== state.category
      ) {
        return false;
      }
      if (q && !normText(r.name).includes(q) && !normText(CATEGORIES[r.cat]?.label || '').includes(q)) {
        return false;
      }
      return true;
    });

    const catOrder = { frutas: 0, verduras: 1, tuberculos: 2, granos: 3, lacteos: 4, proteinas: 5, procesados: 6 };
    filtered.sort((a, b) => {
      switch (state.sort) {
        case 'drop':
          return (a.change ?? 999) - (b.change ?? 999);
        case 'rise':
          return (b.change ?? -999) - (a.change ?? -999);
        case 'price_asc':
          return a.avg - b.avg;
        case 'price_desc':
          return b.avg - a.avg;
        case 'name':
          return a.name.localeCompare(b.name, 'es');
        case 'produce_first':
        default: {
          const dCat = (catOrder[a.cat] ?? 9) - (catOrder[b.cat] ?? 9);
          if (dCat !== 0) return dCat;
          return a.name.localeCompare(b.name, 'es');
        }
      }
    });

    return filtered;
  }

  function renderSparklineSvg(hist, change) {
    const pts = (hist || []).map((v, i) => (v !== null ? { v, i } : null)).filter(Boolean);
    if (pts.length < 2) return '<span class="muted-note">—</span>';
    const w = 92;
    const h = 28;
    const pad = 3;
    const vals = pts.map((p) => p.v);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = maxV - minV || 1;
    const coords = pts.map((p, idx) => {
      const x = pad + (idx / (pts.length - 1)) * (w - pad * 2);
      const y = h - pad - ((p.v - minV) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const color =
      change !== null && change < -0.5
        ? '#15803d'
        : change !== null && change > 0.5
        ? '#c2410c'
        : '#64748b';
    const last = coords[coords.length - 1].split(',');
    return `
      <svg class="sparkline" viewBox="0 0 ${w} ${h}" aria-hidden="true">
        <polyline fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(' ')}" />
        <circle cx="${last[0]}" cy="${last[1]}" r="2.6" fill="${color}" />
      </svg>
    `;
  }

  function formatDeltaBadge(change) {
    if (change === null || !isFinite(change)) {
      return '<span class="delta-badge delta-flat">Nuevo</span>';
    }
    if (change < -0.5) {
      return `<span class="delta-badge delta-down">▼ ${Math.abs(change).toFixed(1)}%</span>`;
    }
    if (change > 0.5) {
      return `<span class="delta-badge delta-up">▲ ${change.toFixed(1)}%</span>`;
    }
    return `<span class="delta-badge delta-flat">= ${Math.abs(change).toFixed(1)}%</span>`;
  }

  function renderCostCell(r) {
    if (r.unit.isWeight) {
      const lb = r.avg / 2;
      const rangeHtml =
        r.min && r.max && r.max !== r.min
          ? `<span class="range-bar-mini">Mín ${fmtCOP(r.min)} · Máx ${fmtCOP(r.max)}</span>`
          : '';
      if (state.unitView === 'lb') {
        return `<span class="price-main">${fmtCOP(lb)} / lb</span><span class="price-secondary">${fmtCOP(r.avg)} / kg</span>`;
      }
      if (state.unitView === 'kg') {
        return `<span class="price-main">${fmtCOP(r.avg)} / kg</span>${rangeHtml}`;
      }
      return `<span class="price-main">${fmtCOP(r.avg)} / kg</span><span class="price-secondary">${fmtCOP(lb)} / libra (500 g)</span>${rangeHtml}`;
    }
    if (r.unit.isEgg) {
      return `<span class="price-main">${fmtCOP(r.avg)} / und</span><span class="price-secondary">${fmtCOP(r.avg * 30)} / cubeta x30</span>`;
    }
    return `<span class="price-main">${fmtCOP(r.avg)} / ${r.unit.base}</span>`;
  }

  function renderSuggestedCell(r) {
    if (r.unit.isWeight) {
      const sugLb = calcSuggestedPrice(r.avg / 2, r.cat);
      const profitLb = sugLb - r.avg / 2;
      const sugKg = calcSuggestedPrice(r.avg, r.cat);
      const profitKg = sugKg - r.avg;
      if (state.unitView === 'kg') {
        return `<div class="suggested-pill"><span class="suggested-main">${fmtCOP(sugKg)} / kg</span><span class="suggested-sub">Ganas ${fmtCOP(profitKg)}/kg</span></div>`;
      }
      if (state.unitView === 'lb') {
        return `<div class="suggested-pill"><span class="suggested-main">${fmtCOP(sugLb)} / lb</span><span class="suggested-sub">Ganas ${fmtCOP(profitLb)}/lb</span></div>`;
      }
      return `<div class="suggested-pill"><span class="suggested-main">${fmtCOP(sugLb)} / lb</span><span class="suggested-sub">${fmtCOP(sugKg)}/kg · +${fmtCOP(profitKg)}/kg</span></div>`;
    }
    if (r.unit.isEgg) {
      const sug = calcSuggestedPrice(r.avg, r.cat);
      return `<div class="suggested-pill"><span class="suggested-main">${fmtCOP(sug)} / und</span><span class="suggested-sub">${fmtCOP(sug * 30)} cubeta x30</span></div>`;
    }
    return `<div class="suggested-pill"><span class="suggested-main">${fmtCOP(r.suggested)} / ${r.unit.base}</span><span class="suggested-sub">Ganas ${fmtCOP(r.profit)}/${r.unit.base}</span></div>`;
  }

  function isInList(name) {
    return state.list.some((it) => it.name === name);
  }

  function renderBoard(allRows) {
    const rows = filterAndSortRows(allRows);
    const locObj =
      state.mode === 'weekly'
        ? state.data.weekly.plazas[state.locationId] || state.data.weekly.plazas[0]
        : state.data.daily.cities[state.locationId] || state.data.daily.cities[0];

    el.boardTitle.textContent = locObj.name;
    el.boardSubtitle.textContent = `${rows.length} de ${allRows.length} productos · Margen ${state.margin}% · Merma perecederos ${state.shrinkage}%`;
    el.thChange.textContent = state.mode === 'weekly' ? 'Var. semanal' : 'Var. diaria';
    el.thCost.textContent =
      state.unitView === 'lb' ? 'Costo / libra' : state.unitView === 'kg' ? 'Costo / kilo' : 'Costo plaza';
    el.thSuggested.textContent =
      state.unitView === 'kg' ? 'Venta sugerida / kg' : 'Venta sugerida tienda';

    if (rows.length === 0) {
      el.priceTableBody.innerHTML = '';
      el.cardsMobile.innerHTML = '';
      el.emptyState.hidden = false;
      return;
    }
    el.emptyState.hidden = true;

    // Escritorio: tabla
    el.priceTableBody.innerHTML = rows
      .map((r) => {
        const meta = CATEGORIES[r.cat] || CATEGORIES.procesados;
        const fav = state.favs.has(r.name);
        const inList = isInList(r.name);
        return `
          <tr data-key="${escapeHtml(r.key)}">
            <td>
              <div class="prod-cell">
                <button type="button" class="fav-btn ${fav ? 'active' : ''}" data-fav="${escapeHtml(r.name)}" title="Marcar favorito" aria-label="Favorito">
                  ${fav ? '★' : '☆'}
                </button>
                <div class="prod-info">
                  <span class="prod-name">${escapeHtml(r.name)}</span>
                  <span class="prod-meta">
                    <span class="cat-tag">
                      <span class="chip-dot" style="background:${meta.color}"></span>
                      ${meta.label}
                    </span>
                    <span class="unit-tag">por ${r.unit.base}</span>
                  </span>
                </div>
              </div>
            </td>
            <td class="col-num">${renderCostCell(r)}</td>
            <td class="col-num">
              ${formatDeltaBadge(r.change)}
              <span class="delta-sub">${r.prevLabel}</span>
            </td>
            <td class="col-spark">${renderSparklineSvg(r.hist, r.change)}</td>
            <td class="col-num">${renderSuggestedCell(r)}</td>
            <td class="col-action">
              <button type="button" class="add-btn ${inList ? 'in-list' : ''}" data-add="${escapeHtml(r.key)}">
                ${inList ? '✓ En lista' : '+ Lista'}
              </button>
            </td>
          </tr>
        `;
      })
      .join('');

    // Móvil: tarjetas
    el.cardsMobile.innerHTML = rows
      .map((r) => {
        const meta = CATEGORIES[r.cat] || CATEGORIES.procesados;
        const fav = state.favs.has(r.name);
        const inList = isInList(r.name);
        return `
          <article class="m-card" data-key="${escapeHtml(r.key)}">
            <div class="m-card-top">
              <div class="prod-cell">
                <button type="button" class="fav-btn ${fav ? 'active' : ''}" data-fav="${escapeHtml(r.name)}" aria-label="Favorito">${fav ? '★' : '☆'}</button>
                <div class="prod-info">
                  <span class="prod-name">${escapeHtml(r.name)}</span>
                  <span class="cat-tag"><span class="chip-dot" style="background:${meta.color}"></span>${meta.label} · ${r.unit.base}</span>
                </div>
              </div>
              ${formatDeltaBadge(r.change)}
            </div>
            <div class="m-card-prices">
              <div>
                <span class="price-secondary" style="margin:0 0 2px">Plaza</span>
                ${renderCostCell(r)}
              </div>
              <div class="suggested-col">
                <span class="price-secondary" style="margin:0 0 2px">Venta sugerida</span>
                ${renderSuggestedCell(r)}
              </div>
            </div>
            <div class="m-card-foot">
              ${renderSparklineSvg(r.hist, r.change)}
              <button type="button" class="add-btn ${inList ? 'in-list' : ''}" data-add="${escapeHtml(r.key)}">
                ${inList ? '✓ En lista' : '+ Agregar a lista'}
              </button>
            </div>
          </article>
        `;
      })
      .join('');

    // Delegación de eventos en filas y tarjetas
    const bindContainer = (container) => {
      container.querySelectorAll('[data-fav]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          toggleFav(btn.dataset.fav);
        });
      });
      container.querySelectorAll('[data-add]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const row = rows.find((x) => x.key === btn.dataset.add);
          if (row) addToList(row);
        });
      });
      container.querySelectorAll('[data-key]').forEach((node) => {
        node.addEventListener('click', () => {
          const row = rows.find((x) => x.key === node.dataset.key);
          if (row) openDetailModal(row);
        });
      });
    };

    bindContainer(el.priceTableBody);
    bindContainer(el.cardsMobile);
  }

  function toggleFav(name) {
    if (state.favs.has(name)) state.favs.delete(name);
    else state.favs.add(name);
    saveJson(STORAGE_KEY_FAVS, Array.from(state.favs));
    renderAll();
  }

  // ====== Modal de detalle ======
  function openDetailModal(row) {
    state.activeModalRow = row;
    const meta = CATEGORIES[row.cat] || CATEGORIES.procesados;

    el.modalCatBadge.textContent = meta.label;
    el.modalCatBadge.style.color = meta.color;
    el.modalCatBadge.style.background = `${meta.color}18`;
    el.modalTitle.textContent = row.name;
    el.modalLocation.textContent = `${row.locationName} · Corte ${fmtShortDate(row.date)}`;

    el.modalAvg.textContent = fmtCOP(row.avg);
    el.modalUnitSub.textContent = row.unit.isWeight
      ? `por kg (${fmtCOP(row.avg / 2)} / libra)`
      : `por ${row.unit.baseLabel}`;

    if (row.min && row.max) {
      el.modalRangeBox.hidden = false;
      el.modalRange.textContent = `${fmtCOP(row.min)} – ${fmtCOP(row.max)}`;
      el.modalRangeNote.textContent = 'mínimo y máximo en esta plaza';
    } else {
      el.modalRangeBox.hidden = false;
      el.modalRange.textContent = row.prevWeek ? fmtCOP(row.prevWeek) : '—';
      el.modalRangeNote.textContent =
        row.changeWeek !== null && row.changeWeek !== undefined
          ? `hace ~1 semana (${row.changeWeek >= 0 ? '+' : ''}${row.changeWeek.toFixed(1)}%)`
          : 'referencia semanal';
    }

    el.modalChange.textContent =
      row.change === null ? 'Nuevo' : `${row.change >= 0 ? '+' : ''}${row.change.toFixed(1)}%`;
    el.modalChange.style.color =
      row.change !== null && row.change < -0.5
        ? 'var(--down)'
        : row.change !== null && row.change > 0.5
        ? 'var(--up)'
        : 'var(--text)';
    el.modalChangeSub.textContent = row.prev
      ? `antes ${fmtCOP(row.prev)} (${row.prevLabel})`
      : 'sin dato anterior';

    el.modalSuggested.textContent = fmtCOP(row.suggested);
    el.modalProfitSub.textContent = row.unit.isWeight
      ? `${fmtCOP(calcSuggestedPrice(row.avg / 2, row.cat))}/lb · +${fmtCOP(row.profit)}/${row.unit.base}`
      : `ganancia +${fmtCOP(row.profit)}/${row.unit.base}`;

    // Gráfico histórico
    el.modalChartTitle.textContent =
      row.mode === 'weekly'
        ? 'Evolución semanal real (DANE SIPSA)'
        : 'Evolución diaria real (DANE SIPSA)';
    renderModalChart(row);

    // Comparativa entre plazas o ciudades
    el.modalCompareTitle.textContent =
      row.mode === 'weekly'
        ? 'Comparativa en otras plazas (más barato primero)'
        : 'Comparativa en otras ciudades (más barato primero)';
    renderCompareBars(row);

    // Equivalencias y calculadora
    renderEquivalences(row);
    const unitOpts = getUnitOptions(row.unit);
    el.calcUnit.innerHTML = unitOpts
      .map((u) => `<option value="${u.key}">${u.label}</option>`)
      .join('');
    el.calcQty.value = row.unit.isEgg ? '2' : '10';
    el.calcUnit.value = row.unit.isEgg ? 'cubeta' : row.unit.base;
    updateModalCalculator();

    el.detailModal.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeDetailModal() {
    el.detailModal.hidden = true;
    document.body.style.overflow = '';
    state.activeModalRow = null;
  }

  function renderModalChart(row) {
    const allPts = [];
    for (let i = 0; i < row.hist.length; i++) {
      if (row.hist[i] !== null) {
        allPts.push({ date: row.dates[i], val: row.hist[i] });
      }
    }

    // Selector de rango histórico dentro del modal
    const options =
      row.mode === 'weekly'
        ? [
            { n: 8, label: '8 sem' },
            { n: 16, label: '16 sem' },
            { n: 0, label: '6 meses' },
          ]
        : [
            { n: 20, label: '1 mes' },
            { n: 40, label: '2 meses' },
            { n: 0, label: 'Todo' },
          ];
    if (!options.some((o) => o.n === state.chartRange)) state.chartRange = 0;

    el.chartRangePills.innerHTML = options
      .map(
        (o) =>
          `<button type="button" class="range-pill ${state.chartRange === o.n ? 'active' : ''}" data-range="${o.n}">${o.label}</button>`
      )
      .join('');
    el.chartRangePills.querySelectorAll('[data-range]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.chartRange = Number(btn.dataset.range);
        renderModalChart(row);
      });
    });

    const pts = state.chartRange > 0 ? allPts.slice(-state.chartRange) : allPts;
    if (pts.length < 2) {
      el.modalChartBox.innerHTML =
        '<p class="muted-note" style="margin:0;text-align:center;padding:30px">Aún no hay suficientes puntos históricos para graficar.</p>';
      el.modalChartSpan.textContent = '';
      return;
    }

    el.modalChartSpan.textContent = `${fmtDayMonth(pts[0].date)} — ${fmtDayMonth(pts[pts.length - 1].date)} (${pts.length} registros)`;

    const W = 760;
    const H = 195;
    const padL = 64;
    const padR = 16;
    const padT = 18;
    const padB = 28;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const vals = pts.map((p) => p.val);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const marginV = Math.max((maxV - minV) * 0.14, maxV * 0.04, 100);
    const yMin = Math.max(0, minV - marginV);
    const yMax = maxV + marginV;

    const xOf = (i) => padL + (i / (pts.length - 1)) * innerW;
    const yOf = (v) => padT + (1 - (v - yMin) / (yMax - yMin || 1)) * innerH;

    const linePts = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.val).toFixed(1)}`);
    const areaPts = [
      `${xOf(0).toFixed(1)},${(H - padB).toFixed(1)}`,
      ...linePts,
      `${xOf(pts.length - 1).toFixed(1)},${(H - padB).toFixed(1)}`,
    ].join(' ');

    // Líneas guía horizontales
    const ticks = [yMin, (yMin + yMax) / 2, yMax];
    const gridSvg = ticks
      .map((t) => {
        const y = yOf(t).toFixed(1);
        return `
          <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e5dfd3" stroke-dasharray="4 4"/>
          <text x="${padL - 8}" y="${Number(y) + 4}" text-anchor="end" font-size="11" fill="#76837c" font-weight="600">${fmtCOP(t)}</text>
        `;
      })
      .join('');

    // Etiquetas eje X
    const labelIdx = [0, Math.floor((pts.length - 1) / 2), pts.length - 1];
    const xLabels = labelIdx
      .map((i) => {
        const x = xOf(i).toFixed(1);
        return `<text x="${x}" y="${H - 6}" text-anchor="middle" font-size="11" fill="#76837c" font-weight="600">${fmtDayMonth(pts[i].date)}</text>`;
      })
      .join('');

    const dots = pts
      .map(
        (p, i) =>
          `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(p.val).toFixed(1)}" r="4" fill="#14593e" stroke="#fff" stroke-width="1.5"><title>${fmtShortDate(p.date)}: ${fmtCOP(p.val)}/${row.unit.base}</title></circle>`
      )
      .join('');

    el.modalChartBox.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#14593e" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#14593e" stop-opacity="0.01"/>
          </linearGradient>
        </defs>
        ${gridSvg}
        <polygon points="${areaPts}" fill="url(#areaGrad)" />
        <polyline fill="none" stroke="#14593e" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" points="${linePts.join(' ')}" />
        ${dots}
        ${xLabels}
      </svg>
    `;
  }

  function renderCompareBars(row) {
    let entries = [];
    if (row.mode === 'weekly') {
      const w = state.data.weekly;
      entries = w.rows
        .filter((r) => r[1] === row.productId)
        .map((r) => ({
          id: r[0],
          name: w.plazas[r[0]].name,
          val: r[2],
        }));
    } else {
      const d = state.data.daily;
      entries = d.rows
        .filter((r) => r[1] === row.productId)
        .map((r) => ({
          id: r[0],
          name: d.cities[r[0]].name,
          val: r[2],
        }));
    }

    entries.sort((a, b) => a.val - b.val);
    const current = entries.find((e) => e.id === row.locationId);
    let shown = entries.slice(0, 7);
    if (current && !shown.some((e) => e.id === current.id)) {
      shown = [...shown.slice(0, 6), current];
    }

    const maxVal = Math.max(...shown.map((e) => e.val), 1);
    const cheapestVal = entries[0]?.val;

    el.modalCompareList.innerHTML = shown
      .map((e) => {
        const isCurrent = e.id === row.locationId;
        const isCheapest = e.val === cheapestVal;
        const pct = Math.max(12, Math.round((e.val / maxVal) * 100));
        return `
          <div class="compare-row ${isCurrent ? 'is-current' : ''} ${isCheapest ? 'is-cheapest' : ''}">
            <div class="compare-top">
              <span class="compare-name">${escapeHtml(e.name)}${isCurrent ? ' · (actual)' : isCheapest ? ' · ✓ más barata' : ''}</span>
              <span class="compare-val">${fmtCOP(e.val)}</span>
            </div>
            <div class="compare-track">
              <div class="compare-fill" style="width:${pct}%"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderEquivalences(row) {
    const opts = getUnitOptions(row.unit);
    el.modalEquivGrid.innerHTML = opts
      .map(
        (u) => `
        <div class="equiv-card">
          <span>${u.label}</span>
          <strong>${fmtCOP(row.avg * u.factor)}</strong>
        </div>
      `
      )
      .join('');
  }

  function updateModalCalculator() {
    const row = state.activeModalRow;
    if (!row) return;
    const opts = getUnitOptions(row.unit);
    const unit = opts.find((u) => u.key === el.calcUnit.value) || opts[0];
    const qty = Math.max(0, Number(el.calcQty.value) || 0);
    const totalUnits = qty * unit.factor;
    const cost = totalUnits * row.avg;
    const revenue = totalUnits * row.suggested;
    const profit = revenue - cost;

    el.calcCost.textContent = fmtCOP(cost);
    el.calcRevenue.textContent = fmtCOP(revenue);
    el.calcProfit.textContent = fmtCOP(profit);
  }

  // ====== Lista de compra (Drawer) ======
  function updateListBadge() {
    el.listCountBadge.textContent = String(state.list.length);
  }

  function addToList(row, qty = null, unitKey = null) {
    const opts = getUnitOptions(row.unit);
    const chosenUnit = unitKey || (row.unit.isEgg ? 'cubeta' : row.unit.base);
    const chosenQty = qty || (row.unit.isEgg ? 1 : 5);
    const existing = state.list.find((it) => it.name === row.name);
    if (existing) {
      existing.qty = Number((existing.qty + chosenQty).toFixed(2));
      existing.costPerBase = row.avg;
      existing.suggestedPerBase = row.suggested;
      existing.location = row.locationName;
      showToast(`Actualizado: ${row.name} (${existing.qty} ${existing.unitKey})`);
    } else {
      state.list.push({
        name: row.name,
        cat: row.cat,
        location: row.locationName,
        baseUnit: row.unit.base,
        isWeight: row.unit.isWeight,
        isEgg: row.unit.isEgg,
        qty: chosenQty,
        unitKey: chosenUnit,
        costPerBase: row.avg,
        suggestedPerBase: row.suggested,
      });
      showToast(`Agregado a Mi lista: ${row.name}`);
    }
    saveJson(STORAGE_KEY_LIST, state.list);
    updateListBadge();
    renderBoard(getActiveRows());
    if (!el.listDrawer.hidden) renderDrawer();
  }

  function getItemFactor(it) {
    const opts = getUnitOptions({ base: it.baseUnit, isWeight: it.isWeight, isEgg: it.isEgg });
    return (opts.find((u) => u.key === it.unitKey) || opts[0]).factor;
  }

  function renderDrawer() {
    if (state.list.length === 0) {
      el.drawerBody.innerHTML =
        '<div class="drawer-empty">Tu lista está vacía.<br/><br/>Haz clic en <strong>+ Lista</strong> en cualquier fruta, verdura o producto para armar tu presupuesto de mercado.</div>';
      el.drawerFoot.hidden = true;
      return;
    }
    el.drawerFoot.hidden = false;

    let totalCost = 0;
    let totalRev = 0;

    el.drawerBody.innerHTML = state.list
      .map((it, idx) => {
        const opts = getUnitOptions({ base: it.baseUnit, isWeight: it.isWeight, isEgg: it.isEgg });
        const factor = getItemFactor(it);
        const cost = it.qty * factor * it.costPerBase;
        const rev = it.qty * factor * calcSuggestedPrice(it.costPerBase, it.cat);
        totalCost += cost;
        totalRev += rev;

        return `
          <div class="list-item" data-idx="${idx}">
            <div class="list-item-head">
              <div>
                <div class="list-item-name">${escapeHtml(it.name)}</div>
                <div class="list-item-place">${escapeHtml(it.location)} · ${fmtCOP(it.costPerBase)}/${it.baseUnit}</div>
              </div>
              <button type="button" class="remove-x" data-remove="${idx}" aria-label="Quitar">×</button>
            </div>
            <div class="list-item-controls">
              <input type="number" min="0.5" step="0.5" value="${it.qty}" data-qty="${idx}" aria-label="Cantidad" />
              <select data-unit="${idx}" aria-label="Unidad">
                ${opts.map((u) => `<option value="${u.key}" ${u.key === it.unitKey ? 'selected' : ''}>${u.label}</option>`).join('')}
              </select>
              <span class="list-item-total">${fmtCOP(cost)}</span>
            </div>
          </div>
        `;
      })
      .join('');

    el.listTotalCost.textContent = fmtCOP(totalCost);
    el.listTotalRevenue.textContent = fmtCOP(totalRev);
    el.listTotalProfit.textContent = fmtCOP(totalRev - totalCost);

    el.drawerBody.querySelectorAll('[data-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.list.splice(Number(btn.dataset.remove), 1);
        saveJson(STORAGE_KEY_LIST, state.list);
        updateListBadge();
        renderDrawer();
        renderBoard(getActiveRows());
      });
    });

    el.drawerBody.querySelectorAll('[data-qty]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const i = Number(inp.dataset.qty);
        state.list[i].qty = Math.max(0.5, Number(inp.value) || 0.5);
        saveJson(STORAGE_KEY_LIST, state.list);
        renderDrawer();
      });
    });

    el.drawerBody.querySelectorAll('[data-unit]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const i = Number(sel.dataset.unit);
        state.list[i].unitKey = sel.value;
        saveJson(STORAGE_KEY_LIST, state.list);
        renderDrawer();
      });
    });
  }

  function openDrawer() {
    renderDrawer();
    el.listDrawer.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeDrawer() {
    el.listDrawer.hidden = true;
    document.body.style.overflow = '';
  }

  function copyListForWhatsapp() {
    if (state.list.length === 0) return;
    let total = 0;
    const lines = ['*Lista de compra — PrecioPlaza (DANE SIPSA)*', ''];
    state.list.forEach((it) => {
      const factor = getItemFactor(it);
      const cost = it.qty * factor * it.costPerBase;
      total += cost;
      lines.push(`• ${it.name}: ${it.qty} ${it.unitKey} — ~${fmtCOP(cost)} (${it.location})`);
    });
    lines.push('', `*Inversión estimada:* ${fmtCOP(total)}`);
    const text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast('Lista copiada. ¡Pégala directo en WhatsApp!'),
        () => showToast('No se pudo copiar automáticamente.')
      );
    } else {
      showToast('Copia manual no disponible en este navegador.');
    }
  }

  // ====== Exportar CSV ======
  function downloadCsv(filename, rowsMatrix) {
    const csv = rowsMatrix
      .map((row) =>
        row
          .map((cell) => {
            const s = String(cell ?? '');
            return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(',')
      )
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function exportCurrentBoardCsv() {
    const rows = filterAndSortRows(getActiveRows());
    if (rows.length === 0) return showToast('No hay filas para exportar.');
    const loc = rows[0].locationName.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ ]/g, '').trim();
    const header = ['Producto', 'Categoría', 'Unidad', 'Plaza/Ciudad', 'Fecha', 'Promedio COP', 'Mínimo COP', 'Máximo COP', 'Variación %', 'Venta sugerida COP', 'Margen %', 'Merma %'];
    const body = rows.map((r) => [
      r.name,
      CATEGORIES[r.cat]?.label || r.cat,
      r.unit.base,
      r.locationName,
      r.date,
      r.avg,
      r.min ?? '',
      r.max ?? '',
      r.change === null ? '' : r.change.toFixed(1),
      r.suggested,
      state.margin,
      PERISHABLE_CATS.has(r.cat) ? state.shrinkage : 0,
    ]);
    downloadCsv(`precios_${loc.toLowerCase().replace(/\s+/g, '_')}.csv`, [header, ...body]);
    showToast('Archivo CSV descargado.');
  }

  function exportListCsv() {
    if (state.list.length === 0) return;
    const header = ['Producto', 'Plaza', 'Cantidad', 'Unidad', 'Precio unitario COP', 'Costo estimado COP', 'Venta estimada COP'];
    const body = state.list.map((it) => {
      const f = getItemFactor(it);
      const cost = Math.round(it.qty * f * it.costPerBase);
      const rev = Math.round(it.qty * f * calcSuggestedPrice(it.costPerBase, it.cat));
      return [it.name, it.location, it.qty, it.unitKey, it.costPerBase, cost, rev];
    });
    downloadCsv('mi_lista_plaza.csv', [header, ...body]);
    showToast('Lista exportada en CSV.');
  }

  // ====== Sincronización real en vivo con DANE SIPSA ======
  async function syncWithDane() {
    if (!state.backendSyncAvailable) {
      const msg = state.isHttpMode
        ? 'Esta versión web actualiza los precios automáticamente cada día hábil (2:45 p. m. Colombia) desde el DANE SIPSA.'
        : 'Para actualizar en vivo desde tu equipo, abre Iniciar.bat (o node server.js).';
      showToast(msg, 5500);
      return;
    }
    if (state.backendTokenRequired) {
      showToast('Este servidor público se actualiza automáticamente todos los días hábiles a las 2:35 p. m. hora Colombia.', 5500);
      return;
    }

    el.syncBtn.disabled = true;
    el.syncIcon.classList.add('spinning');
    el.syncBtnLabel.textContent = 'Sincronizando...';
    showToast('Descargando datos oficiales del DANE SIPSA (tarda ~35–60 s)...', 8000);

    try {
      const res = await fetch('/api/refresh', { method: 'POST' });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload.message || 'No se pudo sincronizar');
      }
      const dataRes = await fetch('/api/data', { cache: 'no-store' });
      state.data = await dataRes.json();
      onDataReady();
      showToast(`¡Actualizado! Diario: ${fmtShortDate(state.data.daily.latestDate)} · Plazas: ${fmtShortDate(state.data.weekly.latestDate)}`, 5000);
    } catch (err) {
      showToast(`Error al sincronizar: ${err.message}`, 6000);
    } finally {
      el.syncBtn.disabled = false;
      el.syncIcon.classList.remove('spinning');
      el.syncBtnLabel.textContent = 'Actualizar DANE';
    }
  }

  // ====== Eventos ======
  el.tabWeekly.addEventListener('click', () => {
    if (state.mode === 'weekly') return;
    state.mode = 'weekly';
    state.locationId = 0;
    state.category = 'all';
    el.tabWeekly.classList.add('active');
    el.tabWeekly.setAttribute('aria-selected', 'true');
    el.tabDaily.classList.remove('active');
    el.tabDaily.setAttribute('aria-selected', 'false');
    populateLocationSelect();
    renderAll();
  });

  el.tabDaily.addEventListener('click', () => {
    if (state.mode === 'daily') return;
    state.mode = 'daily';
    state.locationId = 0;
    state.category = 'all';
    el.tabDaily.classList.add('active');
    el.tabDaily.setAttribute('aria-selected', 'true');
    el.tabWeekly.classList.remove('active');
    el.tabWeekly.setAttribute('aria-selected', 'false');
    populateLocationSelect();
    renderAll();
  });

  el.locationSelect.addEventListener('change', () => {
    state.locationId = Number(el.locationSelect.value) || 0;
    renderAll();
  });

  el.searchInput.addEventListener('input', () => {
    state.search = el.searchInput.value;
    el.clearSearchBtn.hidden = !state.search;
    renderBoard(getActiveRows());
  });

  el.clearSearchBtn.addEventListener('click', () => {
    state.search = '';
    el.searchInput.value = '';
    el.clearSearchBtn.hidden = true;
    el.searchInput.focus();
    renderBoard(getActiveRows());
  });

  el.sortSelect.addEventListener('change', () => {
    state.sort = el.sortSelect.value;
    renderBoard(getActiveRows());
  });

  document.querySelectorAll('.unit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.unitView = btn.dataset.unit;
      document.querySelectorAll('.unit-btn').forEach((b) => b.classList.toggle('active', b === btn));
      savePrefs();
      renderBoard(getActiveRows());
    });
  });

  el.marginRange.addEventListener('input', () => {
    state.margin = Number(el.marginRange.value);
    el.marginValue.textContent = `${state.margin}%`;
    savePrefs();
    renderOpportunities(getActiveRows());
    renderBoard(getActiveRows());
    if (state.activeModalRow) openDetailModal(state.activeModalRow);
  });

  el.shrinkageSelect.addEventListener('change', () => {
    state.shrinkage = Number(el.shrinkageSelect.value);
    savePrefs();
    renderOpportunities(getActiveRows());
    renderBoard(getActiveRows());
    if (state.activeModalRow) openDetailModal(state.activeModalRow);
  });

  el.roundingSelect.addEventListener('change', () => {
    state.rounding = Number(el.roundingSelect.value);
    savePrefs();
    renderOpportunities(getActiveRows());
    renderBoard(getActiveRows());
    if (state.activeModalRow) openDetailModal(state.activeModalRow);
  });

  el.resetFiltersBtn.addEventListener('click', () => {
    state.category = 'all';
    state.search = '';
    el.searchInput.value = '';
    el.clearSearchBtn.hidden = true;
    renderAll();
  });

  el.exportTableCsvBtn.addEventListener('click', exportCurrentBoardCsv);
  el.syncBtn.addEventListener('click', syncWithDane);

  // Modal events
  el.closeModalBtn.addEventListener('click', closeDetailModal);
  el.detailModal.addEventListener('click', (e) => {
    if (e.target === el.detailModal) closeDetailModal();
  });
  el.calcQty.addEventListener('input', updateModalCalculator);
  el.calcUnit.addEventListener('change', updateModalCalculator);
  el.modalAddListBtn.addEventListener('click', () => {
    if (!state.activeModalRow) return;
    addToList(state.activeModalRow, Number(el.calcQty.value) || 1, el.calcUnit.value);
  });

  // Drawer events
  el.openListBtn.addEventListener('click', openDrawer);
  el.closeListBtn.addEventListener('click', closeDrawer);
  el.listDrawer.addEventListener('click', (e) => {
    if (e.target === el.listDrawer) closeDrawer();
  });
  el.copyWhatsappBtn.addEventListener('click', copyListForWhatsapp);
  el.exportListCsvBtn.addEventListener('click', exportListCsv);
  el.printListBtn.addEventListener('click', () => window.print());
  el.clearListBtn.addEventListener('click', () => {
    if (state.list.length === 0) return;
    state.list = [];
    saveJson(STORAGE_KEY_LIST, state.list);
    updateListBadge();
    renderDrawer();
    renderBoard(getActiveRows());
    showToast('Lista vaciada.');
  });

  // Tecla Escape cierra modal o drawer
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!el.detailModal.hidden) closeDetailModal();
      if (!el.listDrawer.hidden) closeDrawer();
    }
  });

  // Inicializar
  loadData();
})();
