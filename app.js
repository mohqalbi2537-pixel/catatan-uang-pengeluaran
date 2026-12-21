const STORE_KEY = 'dompetku_auto_zero_v2';
const BLOCKED_POCKETS = new Set(['makan', 'nongkrong']);

const DEFAULT_POCKETS = [
  { id: 'motor', label: 'Uang Motor', type: 'expense', locked: false, daily: 25000, weekly: 150000, monthly: 500000 },
  { id: 'lainnya', label: 'Pengeluaran Lain', type: 'expense', locked: false, daily: 50000, weekly: 250000, monthly: 900000 },
  { id: 'pemasukan', label: 'Pemasukan', type: 'income', locked: true, daily: 0, weekly: 0, monthly: 0 }
];

function deviceMonthStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function deviceTodayStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

const SEED_STATE = {
  activeMonth: deviceMonthStr(),
  activeDay: deviceTodayStr(),
  pockets: DEFAULT_POCKETS.map((p) => ({ ...p })),
  archivedExpenses: {},
  items: []
};

let state = null;
let activeFilter = 'all';
let confirmAction = null;
let pocketChartInstance = null;

const $ = (id) => document.getElementById(id);
const fmtRp = (n) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(n) || 0);
const fmtNum = (v) => {
  const d = String(v || '').replace(/\D/g, '');
  return d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '';
};
const parseNum = (v) => Number(String(v || '').replace(/\D/g, '')) || 0;
const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

function cleanArchivedExpenses(archived) {
  const out = {};
  for (const [m, arr] of Object.entries(archived || {})) {
    out[m] = (arr || []).filter((t) => !BLOCKED_POCKETS.has(t.pocket));
  }
  return out;
}

function loadState() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (raw && Array.isArray(raw.items) && Array.isArray(raw.pockets)) {
      const pockets = raw.pockets.filter((p) => !BLOCKED_POCKETS.has(p.id));
      const items = raw.items.filter((t) => !BLOCKED_POCKETS.has(t.pocket));
      const cleaned = {
        activeMonth: raw.activeMonth || deviceMonthStr(),
        activeDay: raw.activeDay || deviceTodayStr(),
        pockets: pockets.length ? pockets : DEFAULT_POCKETS.map((p) => ({ ...p })),
        archivedExpenses: cleanArchivedExpenses(raw.archivedExpenses),
        items
      };
      saveState(cleaned);
      return cleaned;
    }
  } catch {}
  const initial = JSON.parse(JSON.stringify(SEED_STATE));
  saveState(initial);
  return initial;
}

function saveState(nextState) {
  localStorage.setItem(STORE_KEY, JSON.stringify(nextState));
}

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 2200);
}

function askConfirm(title, desc, fn) {
  $('confirmTitle').textContent = title;
  $('confirmDesc').textContent = desc;
  confirmAction = fn;
  $('confirmBackdrop').classList.add('open');
}

function closeConfirm() {
  confirmAction = null;
  $('confirmBackdrop').classList.remove('open');
}

function nextMonthStr(ym) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getWeekStart(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  return d.toISOString().slice(0, 10);
}

function usageForPocket(pocketId, month) {
  const today = deviceTodayStr();
  const isCurrentMonth = month === today.slice(0, 7);
  const refDate = isCurrentMonth ? today : `${month}-01`;
  const week = getWeekStart(refDate);

  const monthItems = state.items.filter(
    (t) => t.type === 'expense' && t.pocket === pocketId && (t.month || String(t.date || '').slice(0, 7)) === month
  );

  const monthly = monthItems.reduce((s, t) => s + t.amount, 0);
  const daily = isCurrentMonth
    ? monthItems.filter((t) => t.date === today).reduce((s, t) => s + t.amount, 0)
    : 0;
  const weekly = monthItems.filter((t) => getWeekStart(t.date) === week).reduce((s, t) => s + t.amount, 0);

  return { daily, weekly, monthly };
}

function checkOverspend(pocketId, amount, refDate, excludeId) {
  const p = state.pockets.find((x) => x.id === pocketId);
  if (!p || p.type !== 'expense') return [];
  const safeDate = refDate || deviceTodayStr();
  const month = safeDate.slice(0, 7);
  const week = getWeekStart(safeDate);
  let dSum = 0, wSum = 0, mSum = 0;

  for (const t of state.items) {
    if (t.type !== 'expense' || t.pocket !== pocketId || t.id === excludeId) continue;
    const tm = t.month || String(t.date || '').slice(0, 7);
    if (tm !== month) continue;
    if (t.date === safeDate) dSum += t.amount;
    if (getWeekStart(t.date) === week) wSum += t.amount;
    mSum += t.amount;
  }

  dSum += amount;
  wSum += amount;
  mSum += amount;

  const warn = [];
  if (p.daily > 0 && dSum > p.daily) warn.push(`Harian ${p.label} lewat ${fmtRp(dSum - p.daily)}`);
  if (p.weekly > 0 && wSum > p.weekly) warn.push(`Mingguan ${p.label} lewat ${fmtRp(wSum - p.weekly)}`);
  if (p.monthly > 0 && mSum > p.monthly) warn.push(`Bulanan ${p.label} lewat ${fmtRp(mSum - p.monthly)}`);
  return warn;
}

function renderPocketChart(canvas, items, pockets) {
  const byPocket = {};
  for (const t of items) {
    if (t.type !== 'expense') continue;
    const label = (pockets.find((x) => x.id === t.pocket) || { label: t.pocket }).label;
    byPocket[label] = (byPocket[label] || 0) + t.amount;
  }

  if (!window.Chart) {
    canvas.style.display = 'none';
    const fallback = canvas.parentElement.querySelector('.chart-fallback');
    if (!fallback) {
      const message = document.createElement('div');
      message.className = 'empty chart-fallback';
      message.textContent = 'Grafik tidak dapat dimuat.';
      canvas.parentElement.appendChild(message);
    }
    return;
  }

  if (pocketChartInstance) pocketChartInstance.destroy();
  pocketChartInstance = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: Object.keys(byPocket).length ? Object.keys(byPocket) : ['Kosong'],
      datasets: [{
        data: Object.values(byPocket).length ? Object.values(byPocket) : [1],
        backgroundColor: ['#0f766e', '#be123c', '#d97706', '#2563eb', '#7c3aed', '#64748b'],
        borderWidth: 0
      }]
    },
    options: {
      cutout: '64%',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } } }
    }
  });
}

function applyMonthRolloverZero(targetMonth, silent = false) {
  const prevMonth = state.activeMonth;
  const prevItems = state.items.filter((t) => (t.month || String(t.date || '').slice(0, 7)) === prevMonth);
  const prevExp = prevItems.filter((t) => t.type === 'expense' && !BLOCKED_POCKETS.has(t.pocket));

  if (prevExp.length) {
    state.archivedExpenses[prevMonth] = (state.archivedExpenses[prevMonth] || []).concat(prevExp);
  }

  state.items = state.items.filter((t) => (t.month || String(t.date || '').slice(0, 7)) !== prevMonth);
  state.activeMonth = targetMonth;
  state.activeDay = deviceTodayStr();
  $('monthInput').value = targetMonth;
  saveState(state);
  renderAll();
  if (!silent) toast(`Bulan ${targetMonth}: saldo otomatis 0, pengeluaran diarsipkan`);
}

function syncWithDeviceClock(notifyIfRolledOver = true) {
  const devMonth = deviceMonthStr();
  const devDay = deviceTodayStr();

  if (state.activeMonth !== devMonth) {
    applyMonthRolloverZero(devMonth, !notifyIfRolledOver);
    return true;
  }

  if ($('monthInput').value !== state.activeMonth) {
    $('monthInput').value = state.activeMonth;
  }

  if (state.activeDay !== devDay) {
    state.activeDay = devDay;
    saveState(state);
    renderAll();
    if (notifyIfRolledOver) toast(`Hari berganti (${devDay}): batas harian di-reset ke Rp 0`);
    return true;
  }
  return false;
}

function resetExpensesOnlyInMonth(month) {
  const expOnly = state.items.filter(
    (t) => t.type === 'expense' && !BLOCKED_POCKETS.has(t.pocket) && (t.month || String(t.date || '').slice(0, 7)) === month
  );
  if (expOnly.length) {
    state.archivedExpenses[month] = (state.archivedExpenses[month] || []).concat(expOnly);
  }
  state.items = state.items.filter((t) => !(t.type === 'expense' && (t.month || String(t.date || '').slice(0, 7)) === month));
  saveState(state);
  renderAll();
  toast(`Catatan pengeluaran ${month} diarsipkan & di-reset`);
}

function deletePocket(pocketId) {
  const p = state.pockets.find((x) => x.id === pocketId);
  if (!p || p.locked) return;
  askConfirm(
    `Hapus Pos "${p.label}"`,
    'Pos kustom ini akan dihapus. Transaksi lamanya dialihkan ke Pengeluaran Lain.',
    () => {
      state.items.forEach((t) => { if (t.pocket === pocketId) t.pocket = 'lainnya'; });
      state.pockets = state.pockets.filter((x) => x.id !== pocketId);
      if (activeFilter === pocketId) activeFilter = 'all';
      saveState(state);
      renderAll();
      toast(`Pos "${p.label}" dihapus`);
    }
  );
}

function allArchiveMonths() {
  const months = new Set(Object.keys(state.archivedExpenses || {}));
  for (const t of state.items) {
    if (t.type === 'expense' && !BLOCKED_POCKETS.has(t.pocket)) {
      months.add(t.month || String(t.date || '').slice(0, 7));
    }
  }
  return Array.from(months).filter(Boolean).sort().reverse();
}

function openArchiveSheet() {
  const months = allArchiveMonths();
  const sel = $('archiveMonthSelect');
  if (!months.length) {
    sel.innerHTML = '<option value="">Tidak ada arsip</option>';
    $('archiveSummary').textContent = 'Belum ada catatan pengeluaran tersimpan.';
    $('archiveList').innerHTML = '';
    $('archiveBackdrop').classList.add('open');
    return;
  }
  sel.innerHTML = months.map((m) => `<option value="${m}">${m}</option>`).join('');
  const prevDefault = months.find((m) => m !== state.activeMonth) || months[0];
  sel.value = prevDefault;
  renderArchiveMonth(prevDefault);
  $('archiveBackdrop').classList.add('open');
}

function renderArchiveMonth(month) {
  const archived = ((state.archivedExpenses && state.archivedExpenses[month]) || []).filter((t) => !BLOCKED_POCKETS.has(t.pocket));
  const activeExp = state.items.filter(
    (t) => t.type === 'expense' && !BLOCKED_POCKETS.has(t.pocket) && (t.month || String(t.date || '').slice(0, 7)) === month
  );
  const combined = [...archived, ...activeExp];
  const total = combined.reduce((s, t) => s + t.amount, 0);

  $('archiveSummary').textContent = `Total pengeluaran ${month}: ${fmtRp(total)} (${combined.length} item)`;
  $('archiveList').innerHTML = combined.length
    ? combined.map((t) => {
        const p = state.pockets.find((x) => x.id === t.pocket);
        return `
          <div class="tx-item">
            <div class="tx-top">
              <div>
                <div class="tx-title">${esc(t.note || (p ? p.label : 'Pengeluaran'))}</div>
                <div class="tx-meta">${esc(p ? p.label : t.pocket)} · ${esc(t.date || month)}</div>
              </div>
              <div class="tx-amt text-expense">- ${fmtRp(t.amount)}</div>
            </div>
          </div>
        `;
      }).join('')
    : '<div class="empty">Kosong</div>';
}

function filteredItems() {
  const q = $('searchInput').value.trim().toLowerCase();
  const month = state.activeMonth;
  return state.items
    .filter((t) => {
      if (BLOCKED_POCKETS.has(t.pocket)) return false;
      const tm = t.month || String(t.date || '').slice(0, 7);
      if (tm !== month) return false;
      if (activeFilter === 'expense_all' && t.type !== 'expense') return false;
      if (activeFilter === 'income_all' && t.type !== 'income') return false;
      if (!['all', 'expense_all', 'income_all'].includes(activeFilter) && t.pocket !== activeFilter) return false;
      if (q) {
        const p = state.pockets.find((x) => x.id === t.pocket);
        const hay = `${t.note || ''} ${t.tag || ''} ${t.payment || ''} ${p ? p.label : ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

function renderChips() {
  const expPockets = state.pockets.filter((p) => p.type === 'expense' && !BLOCKED_POCKETS.has(p.id));
  const defs = [
    { id: 'all', label: 'Semua', locked: true },
    ...expPockets.map((p) => ({ id: p.id, label: p.label, locked: Boolean(p.locked) })),
    { id: 'expense_all', label: 'Pengeluaran', locked: true },
    { id: 'income_all', label: 'Pemasukan', locked: true }
  ];
  $('filterChips').innerHTML = defs.map((d) => `
    <span class="chip-wrap ${activeFilter === d.id ? 'active' : ''}">
      <button type="button" class="chip-btn" data-filter="${d.id}">${esc(d.label)}</button>
      ${!d.locked ? `<button type="button" class="chip-del" data-del="${d.id}" title="Hapus pos">×</button>` : ''}
    </span>
  `).join('');

  document.querySelectorAll('#filterChips .chip-btn').forEach((b) => {
    b.onclick = () => { activeFilter = b.dataset.filter; renderAll(); };
  });
  document.querySelectorAll('#filterChips .chip-del').forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); deletePocket(b.dataset.del); };
  });
}

function renderAll() {
  const month = state.activeMonth;
  const devDay = deviceTodayStr();
  renderChips();

  const monthItems = state.items.filter((t) => !BLOCKED_POCKETS.has(t.pocket) && (t.month || String(t.date || '').slice(0, 7)) === month);
  const inc = monthItems.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const exp = monthItems.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const saldo = inc - exp;

  $('activeMonthLabel').textContent = month;
  $('balanceVal').textContent = fmtRp(saldo);
  $('incomeVal').textContent = fmtRp(inc);
  $('expenseVal').textContent = fmtRp(exp);

  const expPockets = state.pockets.filter((p) => p.type === 'expense' && !BLOCKED_POCKETS.has(p.id));
  const overs = [];
  $('budgetCards').innerHTML = expPockets.map((p) => {
    const u = usageForPocket(p.id, month);
    const pct = p.monthly > 0 ? Math.min(100, Math.round((u.monthly / p.monthly) * 100)) : 0;
    const isOver = (p.daily > 0 && u.daily > p.daily) || (p.weekly > 0 && u.weekly > p.weekly) || (p.monthly > 0 && u.monthly > p.monthly);
    const isWarn = !isOver && p.monthly > 0 && u.monthly >= p.monthly * 0.8;
    if (isOver) overs.push(p.label);
    return `
      <div class="budget-row">
        <div class="budget-top">
          <span>${esc(p.label)}</span>
          <span class="status-pill ${isOver ? 'st-over' : isWarn ? 'st-warn' : 'st-ok'}">${isOver ? 'Boros' : isWarn ? 'Mendekati' : 'Aman'} · ${pct}%</span>
        </div>
        <div class="bar ${isOver ? 'over' : isWarn ? 'warn' : ''}"><i style="width:${pct}%"></i></div>
        <div class="budget-sub">
          <span>Hari: ${fmtRp(u.daily)}/${p.daily ? fmtNum(p.daily) : '∞'}</span>
          <span>Mgg: ${fmtRp(u.weekly)}/${p.weekly ? fmtNum(p.weekly) : '∞'}</span>
          <span>Bln: ${fmtRp(u.monthly)}/${p.monthly ? fmtNum(p.monthly) : '∞'}</span>
        </div>
      </div>
    `;
  }).join('');

  const banner = $('overspendBanner');
  if (overs.length) { banner.textContent = `Peringatan Boros: ${overs.join(', ')} melewati batas.`; banner.classList.add('show'); }
  else banner.classList.remove('show');

  const list = filteredItems();
  $('txCount').textContent = `${list.length} item`;
  $('emptyMsg').style.display = list.length ? 'none' : 'block';
  $('txList').innerHTML = list.map((t) => {
    const p = state.pockets.find((x) => x.id === t.pocket);
    const meta = [p ? p.label : t.pocket, t.date, t.payment || '', t.tag ? `#${t.tag}` : ''].filter(Boolean).join(' · ');
    return `
      <div class="tx-item">
        <div class="tx-top">
          <div>
            <div class="tx-title">${esc(t.note || (p ? p.label : 'Transaksi'))}</div>
            <div class="tx-meta">${esc(meta)}</div>
          </div>
          <div class="tx-amt ${t.type === 'income' ? 'text-income' : 'text-expense'}">${t.type === 'income' ? '+' : '-'} ${fmtRp(t.amount)}</div>
        </div>
        <div class="tx-actions">
          <button type="button" class="btn btn-sm" onclick="editTx('${t.id}')">Edit</button>
          <button type="button" class="btn btn-sm btn-danger" onclick="delTx('${t.id}')">Hapus</button>
        </div>
      </div>
    `;
  }).join('');

  renderPocketChart($('pocketChart'), list, state.pockets);
}

function syncTxPocketSelect(selectedId) {
  const type = $('txType').value;
  const list = state.pockets.filter((p) => p.type === type && !BLOCKED_POCKETS.has(p.id));
  $('txPocket').innerHTML = list.map((p) => `<option value="${p.id}">${esc(p.label)}</option>`).join('');
  if (selectedId && list.some((p) => p.id === selectedId)) $('txPocket').value = selectedId;
  updateTxWarning();
}

function updateTxWarning() {
  const warn = $('txWarn');
  if ($('txType').value !== 'expense') { warn.classList.remove('show'); return; }
  const msgs = checkOverspend($('txPocket').value, parseNum($('txAmount').value), $('txDate').value, $('editId').value || null);
  if (msgs.length) { warn.textContent = msgs.join(' · '); warn.classList.add('show'); }
  else warn.classList.remove('show');
}

function openTxSheet(tx) {
  $('editId').value = tx ? tx.id : '';
  $('txType').value = tx ? tx.type : 'expense';
  $('tabExp').className = $('txType').value === 'expense' ? 'on-exp' : '';
  $('tabInc').className = $('txType').value === 'income' ? 'on-inc' : '';
  syncTxPocketSelect(tx ? tx.pocket : null);
  $('txAmount').value = tx ? fmtNum(tx.amount) : '';
  $('txDate').value = tx ? tx.date : deviceTodayStr();
  $('txNote').value = tx ? (tx.note || '') : '';
  $('txPayment').value = tx ? (tx.payment || 'QRIS') : 'QRIS';
  $('txTag').value = tx ? (tx.tag || '') : '';
  updateTxWarning();
  $('txBackdrop').classList.add('open');
}

window.editTx = (id) => { const tx = state.items.find((t) => t.id === id); if (tx) openTxSheet(tx); };
window.delTx = (id) => {
  const tx = state.items.find((t) => t.id === id);
  if (!tx) return;
  askConfirm(
    'Hapus transaksi?',
    `Transaksi "${tx.note || 'Tanpa catatan'}" sebesar ${fmtRp(tx.amount)} akan dihapus.`,
    () => {
      state.items = state.items.filter((t) => t.id !== id);
      saveState(state);
      renderAll();
      toast('Transaksi dihapus');
    }
  );
};

window.addEventListener('DOMContentLoaded', () => {
  state = loadState();
  $('monthInput').value = state.activeMonth;

  syncWithDeviceClock(true);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncWithDeviceClock(true);
  });
  setInterval(() => syncWithDeviceClock(true), 30000);

  ['pocketDaily', 'pocketWeekly', 'pocketMonthly'].forEach((id) => {
    const inp = $(id);
    if (!inp) return;
    const applyFormat = () => {
      inp.value = fmtNum(inp.value);
    };
    inp.addEventListener('input', applyFormat);
    inp.addEventListener('change', applyFormat);
  });

  $('btnOpenTx').onclick = () => openTxSheet(null);
  $('btnCloseTx').onclick = () => $('txBackdrop').classList.remove('open');
  $('btnAddPocket').onclick = () => $('pocketBackdrop').classList.add('open');
  $('btnClosePocket').onclick = () => $('pocketBackdrop').classList.remove('open');
  $('btnCloseBudget').onclick = () => $('budgetBackdrop').classList.remove('open');
  $('btnGoChart').onclick = () => $('chartSection').scrollIntoView({ behavior: 'smooth' });
  $('btnViewArchive').onclick = openArchiveSheet;
  $('btnCloseArchive').onclick = () => $('archiveBackdrop').classList.remove('open');
  $('archiveMonthSelect').onchange = (e) => renderArchiveMonth(e.target.value);

  $('btnCloseConfirm').onclick = closeConfirm;
  $('btnCancelConfirm').onclick = closeConfirm;
  $('btnOkConfirm').onclick = () => { if (confirmAction) confirmAction(); closeConfirm(); };

  [$('txBackdrop'), $('pocketBackdrop'), $('budgetBackdrop'), $('archiveBackdrop'), $('confirmBackdrop')].forEach((b) => {
    b.onclick = (e) => { if (e.target === b) b.classList.remove('open'); };
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    [$('txBackdrop'), $('pocketBackdrop'), $('budgetBackdrop'), $('archiveBackdrop'), $('confirmBackdrop')].forEach((b) => {
      b.classList.remove('open');
    });
  });

  $('tabExp').onclick = () => { $('txType').value = 'expense'; $('tabExp').className = 'on-exp'; $('tabInc').className = ''; syncTxPocketSelect(); };
  $('tabInc').onclick = () => { $('txType').value = 'income'; $('tabInc').className = 'on-inc'; $('tabExp').className = ''; syncTxPocketSelect(); };
  $('txAmount').oninput = (e) => { e.target.value = fmtNum(e.target.value); updateTxWarning(); };
  $('txPocket').onchange = updateTxWarning;
  $('txDate').onchange = updateTxWarning;

  $('txForm').onsubmit = (e) => {
    e.preventDefault();
    const amount = parseNum($('txAmount').value);
    if (amount <= 0) {
      $('txWarn').textContent = 'Masukkan nominal yang lebih besar dari Rp 0.';
      $('txWarn').classList.add('show');
      $('txAmount').focus();
      return;
    }
    const date = $('txDate').value || deviceTodayStr();
    const payload = {
      id: $('editId').value || String(Date.now()),
      type: $('txType').value,
      amount,
      pocket: $('txPocket').value,
      month: date.slice(0, 7),
      date,
      note: $('txNote').value.trim(),
      payment: $('txPayment').value,
      tag: $('txTag').value.trim()
    };
    const i = state.items.findIndex((t) => t.id === payload.id);
    if (i >= 0) state.items[i] = payload; else state.items.push(payload);
    saveState(state);
    $('txBackdrop').classList.remove('open');
    renderAll();
    toast('Tersimpan');
  };

  $('pocketForm').onsubmit = (e) => {
    e.preventDefault();
    const label = $('pocketName').value.trim();
    if (!label) return;
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + Date.now().toString().slice(-3);
    state.pockets.push({
      id, label, type: 'expense', locked: false,
      daily: parseNum($('pocketDaily').value),
      weekly: parseNum($('pocketWeekly').value),
      monthly: parseNum($('pocketMonthly').value)
    });
    saveState(state);
    $('pocketForm').reset();
    $('pocketBackdrop').classList.remove('open');
    renderAll();
    toast(`Pos "${label}" ditambahkan`);
  };

  $('btnOpenBudget').onclick = () => {
    const expPockets = state.pockets.filter((p) => p.type === 'expense' && !BLOCKED_POCKETS.has(p.id));
    $('budgetFields').innerHTML = expPockets.map((p) => `
      <div class="budget-row" style="margin-bottom:8px;">
        <div class="budget-top" style="margin-bottom:6px;">
          <span>${esc(p.label)}</span>
          ${!p.locked ? `<button type="button" class="btn btn-sm btn-danger" data-del-budget="${p.id}">Hapus</button>` : ''}
        </div>
        <div class="grid-3">
          <div class="field"><label>Hari</label><input type="text" inputmode="numeric" data-pid="${p.id}" data-f="daily" value="${fmtNum(p.daily)}" /></div>
          <div class="field"><label>Minggu</label><input type="text" inputmode="numeric" data-pid="${p.id}" data-f="weekly" value="${fmtNum(p.weekly)}" /></div>
          <div class="field"><label>Bulan</label><input type="text" inputmode="numeric" data-pid="${p.id}" data-f="monthly" value="${fmtNum(p.monthly)}" /></div>
        </div>
      </div>
    `).join('');
    $('budgetFields').querySelectorAll('input[data-pid]').forEach((inp) => { inp.oninput = (e) => { e.target.value = fmtNum(e.target.value); }; });
    $('budgetFields').querySelectorAll('[data-del-budget]').forEach((btn) => {
      btn.onclick = () => { $('budgetBackdrop').classList.remove('open'); deletePocket(btn.dataset.delBudget); };
    });
    $('budgetBackdrop').classList.add('open');
  };

  $('budgetForm').onsubmit = (e) => {
    e.preventDefault();
    const map = new Map(state.pockets.map((p) => [p.id, p]));
    $('budgetFields').querySelectorAll('input[data-pid]').forEach((inp) => {
      const p = map.get(inp.dataset.pid);
      if (p) p[inp.dataset.f] = parseNum(inp.value);
    });
    saveState(state);
    $('budgetBackdrop').classList.remove('open');
    renderAll();
    toast('Batas disimpan');
  };

  $('btnClearExpenseMonth').onclick = () => {
    const month = state.activeMonth;
    askConfirm(
      `Reset Pengeluaran ${month}`,
      'Catatan pengeluaran bulan ini akan diarsipkan lalu dikosongkan.',
      () => resetExpensesOnlyInMonth(month)
    );
  };

  $('searchInput').oninput = renderAll;
  $('monthInput').onchange = () => {
    const selected = $('monthInput').value;
    if (!selected) return;
    state.activeMonth = selected;
    saveState(state);
    renderAll();
  };

  // Tombol ekspor: sekarang menghasilkan file Excel
  $('btnCsv').textContent = 'Ekspor Excel';

  $('btnCsv').onclick = async () => {
    try {
      if (!window.ExcelJS) {
        await new Promise((ok, fail) => {
          const sc = document.createElement('script');
          sc.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
          sc.onload = ok;
          sc.onerror = () => { sc.remove(); fail(); };
          document.head.appendChild(sc);
        });
      }
      const month = state.activeMonth;
      const rows = [...filteredItems()].sort((a, b) => a.date.localeCompare(b.date));
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Laporan', {
        pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
      });
      [6, 24, 20, 30, 12, 16, 20, 20].forEach((w, i) => { ws.getColumn(i + 1).width = w; });

      const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
      const thin = { style: 'thin', color: { argb: 'FFBBBBCC' } };
      const addRow = (values, { bold, head } = {}) => {
        const r = ws.addRow(values);
        r.eachCell({ includeEmpty: true }, (c) => {
          c.border = { top: thin, left: thin, bottom: thin, right: thin };
          if (bold || head) c.font = { bold: true, color: { argb: head ? 'FFFFFFFF' : 'FF17122E' } };
          if (head) c.fill = fill('FF4B32D6');
          if (typeof c.value === 'number') c.numFmt = '#,##0';
        });
        return r;
      };
      const title = (text) => { ws.addRow([]); ws.addRow([text]).font = { bold: true, size: 13 }; };
      const total = (list) => list.reduce((s, t) => s + t.amount, 0);
      const inc = total(rows.filter((t) => t.type === 'income'));
      const exp = total(rows.filter((t) => t.type === 'expense'));
      const periode = new Date(`${month}-01T00:00:00`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });

      ws.addRow(['LAPORAN KEUANGAN DOMPETKU']).font = { bold: true, size: 18, color: { argb: 'FF4B32D6' } };
      ws.addRow([`Periode: ${periode}`]);

      title('Ringkasan');
      [['Total Pemasukan', inc], ['Total Pengeluaran', exp], ['Saldo Bersih', inc - exp]].forEach(([label, n]) => {
        const r = addRow(['', label, n], { bold: true });
        r.getCell(1).border = {};
      });

      title('Pengeluaran per Pos');
      addRow(['No', 'Pos', 'Terpakai (Rp)', 'Batas Bulanan (Rp)'], { head: true });
      state.pockets.filter((p) => p.type === 'expense').forEach((p, i) => {
        const used = total(rows.filter((t) => t.type === 'expense' && t.pocket === p.id));
        const r = addRow([i + 1, p.label, used, p.monthly || 0]);
        if (p.monthly && used > p.monthly) r.getCell(3).fill = fill('FFFFD9E0');
      });

      title('Detail Transaksi');
      addRow(['No', 'Tanggal', 'Pos', 'Catatan', 'Metode', 'Label', 'Pemasukan (Rp)', 'Pengeluaran (Rp)'], { head: true });
      rows.forEach((t, i) => {
        const p = state.pockets.find((x) => x.id === t.pocket);
        addRow([i + 1, t.date.split('-').reverse().join('/'), p ? p.label : t.pocket, t.note || '', t.payment || '', t.tag || '',
          t.type === 'income' ? t.amount : '', t.type === 'expense' ? t.amount : '']);
      });
      addRow(['', '', '', '', '', 'TOTAL', inc, exp], { bold: true });

      const data = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `dompetku-${month}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Excel diunduh');
    } catch {
      toast('Gagal membuat Excel, cek internet');
    }
  };

  renderAll();
});