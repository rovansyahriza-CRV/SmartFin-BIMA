// =====================================================================
// SmartFin BIMA — frontend
// Semua data lewat fungsi public.fin_* di Supabase. Hak akses (PIC/Author)
// dicek ulang di server setiap panggilan; pengecekan di sini cuma untuk tampilan.
// Hanya publishable key yang boleh ada di file ini.
// =====================================================================
const SUPABASE_URL = 'https://nhmpwjriextmbotmvvbu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_XNqLw7iz873TtrLn9ag8dQ_AkL2rImz';
const SESSION_KEY = 'smartfin_session';
// Drive bridge yang sama dengan SMMS / Fusion4 (Apps Script). Dokumen keuangan masuk kategori "finance";
// bridge menyimpan kategori "finance" di SMMS-BIMA-Files/finance/yyyy-MM, file tidak dibagikan publik.
const DRIVE_BRIDGE_URL = 'https://script.google.com/macros/s/AKfycbwfq5bqNWx0fO9LuEyQasUzkLP91gA8G-rqRKpPOIJ9r7WNN0G_klH8jXxXhY96ArlC/exec';
const DRIVE_BRIDGE_TOKEN = 'bima-2026-x8f2k9';
const DRIVE_CATEGORY = 'finance';
const MAX_UPLOAD_MB = 10;

let session = null;          // {token, id, name, pic[], author[], expiresAt}
const cache = {};            // data terakhir per halaman

// ---------- util ----------
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => Number(v || 0);
const rp = (v) => 'Rp ' + num(v).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const rpShort = (v) => {
  const n = num(v), a = Math.abs(n);
  if (a >= 1e9) return 'Rp ' + (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' M';
  if (a >= 1e6) return 'Rp ' + (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' jt';
  return rp(n);
};
const tgl = (v) => v ? new Date(v).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
const parseNum = (s) => Number(String(s || '').replace(/\./g, '').replace(',', '.')) || 0;
const today = () => new Date().toISOString().slice(0, 10);

function toast(msg, isErr) {
  const el = document.createElement('div');
  el.className = 't' + (isErr ? ' err' : '');
  el.textContent = msg;
  $('toast').appendChild(el);
  setTimeout(() => el.remove(), isErr ? 7000 : 4000);
}

async function rpc(fn, params = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error((data && (data.message || data.hint)) || `Gagal memanggil ${fn}`);
    err.code = data && data.code;
    if (err.code === '28000') { logout(true); }
    throw err;
  }
  return data;
}
const api = (fn, params = {}) => rpc(fn, { p_token: session.token, ...params });

const hasPic = (list) => list === '*' || list.split(',').some((p) => session.pic.includes(p));
const isSuper = () => session.pic.includes('fin-super');
const hasAuthor = (code, projectCode) => {
  const c = code.toLowerCase();
  return isSuper() || session.author.includes(c) || (projectCode && session.author.includes(`${c}-${String(projectCode).toLowerCase()}`));
};
const hasAnyAuthor = (code) => { const c = code.toLowerCase(); return isSuper() || session.author.some((a) => a === c || a.startsWith(c + '-')); };

function statusBadge(s) {
  const ok = ['COCOK', 'MATCHED', 'APPROVED', 'POSTED', 'PAID', 'AKTIF', 'LUNAS'];
  const warn = ['SELISIH_HARGA', 'SELISIH_QTY', 'MELEBIHI_PO', 'HOLD', 'PERLU_DILENGKAPI', 'PERLU_DICEK', 'VOID', 'PARTIAL_PAID'];
  const cls = ok.includes(s) ? 'ok' : warn.includes(s) ? 'warn' : '';
  return `<span class="badge ${cls}">${esc(String(s || '-').replace(/_/g, ' '))}</span>`;
}
const emptyRow = (cols, text) => `<tr><td colspan="${cols}" class="empty">${esc(text)}</td></tr>`;

// ---------- login ----------
let accounts = [];
let activeIdx = -1;
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

async function loadAccounts() {
  $('loginSearch').value = ''; $('loginUser').value = ''; $('loginSearch').classList.remove('picked');
  try {
    accounts = (await rpc('fin_login_accounts')) || [];
    $('loginSearch').placeholder = accounts.length ? 'Ketik untuk mencari nama…' : 'Belum ada akun SmartFin';
    if (!accounts.length) $('loginMsg').textContent = 'Belum ada akun dengan akses SmartFin (PIC FIN / FIN-ALL / ALL).';
  } catch (e) {
    $('loginSearch').placeholder = 'Gagal memuat akun';
    $('loginMsg').textContent = 'Tidak bisa terhubung ke server: ' + e.message;
  }
}
function renderAccountList() {
  const q = $('loginSearch').value.trim().toLowerCase();
  const list = accounts.filter((a) => !q || String(a.nama).toLowerCase().includes(q)).slice(0, 8);
  activeIdx = list.length ? 0 : -1;
  $('loginList').innerHTML = list.length
    ? list.map((a, i) => `<li role="option" id="opt-${esc(a.id)}" data-id="${esc(a.id)}" data-nama="${esc(a.nama)}" aria-selected="${i === 0}"><span class="av">${esc(initials(a.nama))}</span>${esc(a.nama)}</li>`).join('')
    : '<li class="none">Nama tidak ditemukan</li>';
  $('loginList').hidden = false;
  $('loginSearch').setAttribute('aria-expanded', 'true');
}
function closeAccountList() { $('loginList').hidden = true; $('loginSearch').setAttribute('aria-expanded', 'false'); }
function pickAccount(li) {
  if (!li || !li.dataset.id) return;
  $('loginUser').value = li.dataset.id;
  $('loginSearch').value = li.dataset.nama;
  $('loginSearch').classList.add('picked');
  closeAccountList();
  $('loginPass').focus();
}
$('loginSearch').addEventListener('input', () => { $('loginUser').value = ''; $('loginSearch').classList.remove('picked'); renderAccountList(); });
$('loginSearch').addEventListener('focus', renderAccountList);
$('loginSearch').addEventListener('keydown', (ev) => {
  const items = [...$('loginList').querySelectorAll('li[data-id]')];
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault();
    if (!items.length) return;
    activeIdx = (activeIdx + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items.forEach((li, i) => li.setAttribute('aria-selected', String(i === activeIdx)));
    items[activeIdx].scrollIntoView({ block: 'nearest' });
  } else if (ev.key === 'Enter' && !$('loginList').hidden) {
    ev.preventDefault(); pickAccount(items[activeIdx]);
  } else if (ev.key === 'Escape') closeAccountList();
});
$('loginList').addEventListener('mousedown', (ev) => { ev.preventDefault(); pickAccount(ev.target.closest('li')); });
$('loginSearch').addEventListener('blur', () => setTimeout(closeAccountList, 120));
$('togglePass').addEventListener('click', () => {
  const show = $('loginPass').type === 'password';
  $('loginPass').type = show ? 'text' : 'password';
  $('togglePass').textContent = show ? 'Sembunyikan' : 'Lihat';
  $('togglePass').setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
});

$('loginForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('loginMsg').textContent = '';
  if (!$('loginUser').value) { $('loginMsg').textContent = 'Pilih nama dari daftar dulu.'; $('loginSearch').focus(); return; }
  $('loginBtn').disabled = true;
  try {
    const r = await rpc('fin_login', { p_id: Number($('loginUser').value), p_password: $('loginPass').value });
    if (!r || r.error) throw new Error((r && r.error) || 'Login gagal');
    session = r;
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(r));
    $('loginPass').value = '';
    startApp();
  } catch (e) {
    $('loginMsg').textContent = e.message;
  } finally {
    $('loginBtn').disabled = false;
  }
});

function logout(expired) {
  if (session && !expired) rpc('fin_logout', { p_token: session.token }).catch(() => {});
  session = null;
  sessionStorage.removeItem(SESSION_KEY);
  $('appView').hidden = true;
  $('loginView').hidden = false;
  if (expired) $('loginMsg').textContent = 'Sesi berakhir. Silakan login kembali.';
  loadAccounts();
}
$('logoutBtn').addEventListener('click', () => logout(false));

// ---------- navigasi ----------
const ICON = {
  dashboard: 'M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25A2.25 2.25 0 0 1 13.5 18v-2.25Z',
  ap: 'M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z',
  bayar: 'M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 0 0 2.25-2.25V6.75A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25v10.5A2.25 2.25 0 0 0 4.5 19.5Z',
  bank: 'M12 21v-8.25M15.75 21v-8.25M8.25 21v-8.25M3 9l9-6 9 6m-1.5 12V10.332A48.36 48.36 0 0 0 12 9.75c-2.551 0-5.056.2-7.5.582V21M3 21h18M12 6.75h.008v.008H12V6.75Z',
  kas: 'M2.25 18.75a60.07 60.07 0 0 1 15.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 0 1 3 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 0 0-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 0 1-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 0 0 3 15h-.75M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm3 0h.008v.008H18V10.5Zm-12 0h.008v.008H6V10.5Z',
  jurnal: 'M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25',
  budget: 'M10.5 6a7.5 7.5 0 1 0 7.5 7.5h-7.5V6ZM13.5 10.5H21A7.5 7.5 0 0 0 13.5 3v7.5Z',
  aset: 'm21 7.5-9-5.25L3 7.5m18 0-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9',
  laporan: 'M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25M9 16.5v.75m3-3v3M15 12v5.25m-4.5-15H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z',
  ar: 'M9 14.25l6-6m4.5-3.493V21.75l-3.75-1.5-3.75 1.5-3.75-1.5-3.75 1.5V4.757c0-1.108.806-2.057 1.907-2.185a48.507 48.507 0 0 1 11.186 0c1.1.128 1.907 1.077 1.907 2.185ZM9.75 9h.008v.008H9.75V9Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm4.125 4.5h.008v.008h-.008V13.5Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z',
  payroll: 'M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z',
  pajak: 'M15.75 15.75V18m-7.5-6.75h.008v.008H8.25v-.008Zm0 2.25h.008v.008H8.25V13.5Zm0 2.25h.008v.008H8.25v-.008Zm0 2.25h.008v.008H8.25V18Zm2.498-6.75h.007v.008h-.007v-.008Zm0 2.25h.007v.008h-.007V13.5Zm0 2.25h.007v.008h-.007v-.008Zm0 2.25h.007v.008h-.007V18Zm2.504-6.75h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V13.5Zm0 2.25h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V18Zm2.498-6.75h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V13.5ZM8.25 6h7.5v2.25h-7.5V6ZM12 2.25c-1.892 0-3.758.11-5.593.322C5.307 2.7 4.5 3.65 4.5 4.757V19.5a2.25 2.25 0 0 0 2.25 2.25h10.5a2.25 2.25 0 0 0 2.25-2.25V4.757c0-1.108-.806-2.057-1.907-2.185A48.507 48.507 0 0 0 12 2.25Z',
  dana: 'M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5',
  truck: 'M8.25 18.75a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 0 1-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 0 0-3.213-9.193 2.056 2.056 0 0 0-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 0 0-10.026 0 1.106 1.106 0 0 0-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12',
  scale: 'M12 3v17.25m0 0c-1.472 0-2.882.265-4.185.75M12 20.25c1.472 0 2.882.265 4.185.75M18.75 4.97A48.416 48.416 0 0 0 12 4.5c-2.291 0-4.545.16-6.75.47m13.5 0c1.01.143 2.01.317 3 .52m-3-.52 2.62 10.726c.122.499-.106 1.028-.589 1.202a5.988 5.988 0 0 1-2.031.352 5.988 5.988 0 0 1-2.031-.352c-.483-.174-.711-.703-.59-1.202L18.75 4.971Zm-16.5.52c.99-.203 1.99-.377 3-.52m0 0 2.62 10.726c.122.499-.106 1.028-.589 1.202a5.989 5.989 0 0 1-2.031.352 5.989 5.989 0 0 1-2.031-.352c-.483-.174-.711-.703-.59-1.202L5.25 4.971Z',
  trend: 'M2.25 18 9 11.25l4.306 4.306a11.95 11.95 0 0 1 5.814-5.518l2.74-1.22m0 0-5.94-2.281m5.94 2.28-2.28 5.941',
  panduan: 'M9 6.75V15m6-6v8.25m.503 3.498 4.875-2.437c.381-.19.622-.58.622-1.006V4.82c0-.836-.88-1.38-1.628-1.006l-3.869 1.934c-.317.159-.69.159-1.006 0L9.503 3.252a1.125 1.125 0 0 0-1.006 0L3.622 5.689C3.24 5.88 3 6.27 3 6.695V19.18c0 .836.88 1.38 1.628 1.006l3.869-1.934c.317-.159.69-.159 1.006 0l4.994 2.497c.317.158.69.158 1.006 0Z',
  training: 'M4.26 10.147a60.438 60.438 0 0 0-.491 6.347A48.62 48.62 0 0 1 12 20.904a48.62 48.62 0 0 1 8.232-4.41 60.46 60.46 0 0 0-.491-6.347m-15.482 0a50.636 50.636 0 0 0-2.658-.813A59.906 59.906 0 0 1 12 3.493a59.903 59.903 0 0 1 10.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.717 50.717 0 0 1 12 13.489a50.702 50.702 0 0 1 7.74-3.342M6.75 15a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm0 0v-3.675A55.378 55.378 0 0 1 12 8.443m-7.007 11.55A5.981 5.981 0 0 0 6.75 15.75v-1.5',
  warn: 'M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z',
};
const svgIcon = (k) => `<svg fill="none" viewBox="0 0 24 24" stroke-width="1.6" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="${ICON[k]}"/></svg>`;
const NAV = [
  { group: 'Ringkasan', items: [
    { page: 'dashboard', label: 'Dashboard', pic: 'fin,fin-ap,fin-jv,fin-bva,fin-ast' }] },
  { group: 'Kas, Hutang & Piutang', items: [
    { page: 'ap', label: 'Hutang Vendor (AP)', pic: 'fin-ap' },
    { page: 'bayar', label: 'Pembayaran', pic: 'fin-ap' },
    { page: 'bank', label: 'Bank', pic: 'fin-ap,fin-jv' },
    { page: 'kas', label: 'Kas & Kasbon', pic: 'fin-ap,fin-pc' },
    { page: 'ar', label: 'Piutang Klien (AR)', pic: 'fin-ar,fin-jv' },
    { page: 'dana', label: 'Pendanaan', pic: 'fin-ap,fin-jv' },
    { page: 'payroll', label: 'Payroll', pic: 'fin-pr,fin-ap' }] },
  { group: 'Pembukuan & Kontrol', items: [
    { page: 'jurnal', label: 'Jurnal', pic: 'fin-jv' },
    { page: 'budget', label: 'Budget vs Actual', pic: 'fin-bva' },
    { page: 'aset', label: 'Aset Tetap', pic: 'fin-ast' },
    { page: 'laporan', label: 'Laporan', pic: 'fin-rpt' },
    { page: 'pajak', label: 'Pajak', pic: 'fin-tax' }] },
  { group: 'Bantuan', items: [
    { page: 'panduan', label: 'Alur & Panduan', pic: '*' },
    { page: 'training', label: 'Training & Sertifikat', pic: '*' }] },
];
const navItems = () => NAV.flatMap((g) => g.items.map((i) => ({ ...i, group: g.group })));
const canSee = (page) => { const i = navItems().find((x) => x.page === page); return !!i && hasPic(i.pic); };

function buildNav() {
  $('nav').innerHTML = NAV.map((g) => {
    const items = g.items.filter((i) => hasPic(i.pic));
    if (!items.length) return '';
    return `<div class="nav-group"><div class="nav-label">${esc(g.group)}</div>` +
      items.map((i) => `<a href="#${i.page}" data-page="${i.page}">${svgIcon(i.page)}<span>${esc(i.label)}</span><span class="nav-badge" data-badge="${i.page}" hidden></span></a>`).join('') + '</div>';
  }).join('');
}
function setNavBadge(page, n, alert) {
  const b = document.querySelector(`[data-badge="${page}"]`);
  if (!b) return;
  b.hidden = !(num(n) > 0);
  b.textContent = num(n) > 99 ? '99+' : String(num(n));
  b.classList.toggle('alert', !!alert);
}

function startApp() {
  $('loginView').hidden = true;
  $('appView').hidden = false;
  const trnOnly = session.pic.length === 1 && session.pic[0] === 'trn';
  const role = isSuper() ? 'Admin' : trnOnly ? 'Peserta training' : (session.pic.filter((p) => p !== 'fin').map((p) => p.toUpperCase())[0] || 'FIN');
  $('userName').textContent = session.name;
  $('userRole').textContent = '· ' + role;
  $('userAvatar').textContent = initials(session.name);
  $('pmName').textContent = session.name;
  $('pmCodes').innerHTML = [...session.pic.map((p) => p.toUpperCase()), ...session.author.map((a) => a.toUpperCase())]
    .map((c) => `<span class="tag-code">${esc(c)}</span>`).join('') || '<span class="muted small">Tanpa kode akses</span>';
  buildNav();
  $('newInvoiceBtn').hidden = !hasPic('fin-ap');
  go(location.hash.slice(1) || (trnOnly ? 'training' : 'dashboard'));
}

function go(page) {
  if (!canSee(page)) {
    const first = document.querySelector('#nav a');
    page = first ? first.dataset.page : 'dashboard';
  }
  document.querySelectorAll('.page').forEach((s) => { s.hidden = s.id !== 'page-' + page; });
  document.querySelectorAll('#nav a').forEach((a) => {
    const on = a.dataset.page === page;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  closeSide();
  window.scrollTo(0, 0);
  loaders[page]();
}
window.addEventListener('hashchange', () => session && go(location.hash.slice(1)));
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-refresh]');
  if (b) loaders[b.dataset.refresh]();
});

// sidebar mobile
const closeSide = () => { $('side').classList.remove('open'); $('sideBackdrop').classList.remove('open'); };
$('menuBtn').addEventListener('click', () => { $('side').classList.add('open'); $('sideBackdrop').classList.add('open'); });
$('sideBackdrop').addEventListener('click', closeSide);

// menu profil
const setProfile = (open) => { $('profileMenu').hidden = !open; $('profile').classList.toggle('open', open); $('profileBtn').setAttribute('aria-expanded', String(open)); };
$('profileBtn').addEventListener('click', (ev) => { ev.stopPropagation(); setProfile($('profileMenu').hidden); });
document.addEventListener('click', (ev) => { if (!ev.target.closest('#profile')) setProfile(false); });

// command palette (Ctrl/⌘ + K) — lompat antar menu yang boleh diakses
let cmdSel = 0;
function cmdRender() {
  const q = $('cmdInput').value.trim().toLowerCase();
  const list = navItems().filter((i) => hasPic(i.pic) && (!q || (i.label + ' ' + i.group + ' ' + i.page).toLowerCase().includes(q)));
  cmdSel = Math.min(cmdSel, Math.max(list.length - 1, 0));
  $('cmdList').innerHTML = list.length ? list.map((i, n) => `<button type="button" class="cmd-item${n === cmdSel ? ' sel' : ''}" data-go="${i.page}">${svgIcon(i.page)}${esc(i.label)}<small>${esc(i.group)}</small></button>`).join('')
    : '<div class="muted small" style="padding:14px">Menu tidak ditemukan.</div>';
}
function cmdOpen() { if (!session) return; $('cmdInput').value = ''; cmdSel = 0; cmdRender(); $('cmdDialog').showModal(); $('cmdInput').focus(); }
function cmdGo(page) { $('cmdDialog').close(); if (location.hash.slice(1) === page) go(page); else location.hash = page; }
$('cmdBtn').addEventListener('click', cmdOpen);
$('cmdInput').addEventListener('input', () => { cmdSel = 0; cmdRender(); });
$('cmdInput').addEventListener('keydown', (ev) => {
  const items = [...document.querySelectorAll('#cmdList .cmd-item')];
  if (ev.key === 'ArrowDown') { ev.preventDefault(); cmdSel = (cmdSel + 1) % Math.max(items.length, 1); cmdRender(); }
  else if (ev.key === 'ArrowUp') { ev.preventDefault(); cmdSel = (cmdSel - 1 + items.length) % Math.max(items.length, 1); cmdRender(); }
  else if (ev.key === 'Enter' && items[cmdSel]) { ev.preventDefault(); cmdGo(items[cmdSel].dataset.go); }
});
$('cmdList').addEventListener('click', (ev) => { const b = ev.target.closest('[data-go]'); if (b) cmdGo(b.dataset.go); });
$('cmdDialog').addEventListener('click', (ev) => { if (ev.target === $('cmdDialog')) $('cmdDialog').close(); });
document.addEventListener('keydown', (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); cmdOpen(); }
});

// ---------- dashboard ----------
let bvaUnit = 'jt';
const money = (v) => bvaUnit === 'jt' ? rpShort(v) : rp(v);
async function loadDashboard() {
  try {
    const d = await api('fin_dashboard');
    cache.dashboard = d;
    const k = d.kpi;
    $('dashTime').textContent = 'Data live · diperbarui ' + new Date(d.generatedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    const kpi = (icon, label, val, sub, pill) => `<div class="kpi2"><div class="k-top"><div class="k-label">${esc(label)}</div><span class="k-ic">${svgIcon(icon)}</span></div>
      <div class="k-val">${esc(val)}</div><div class="k-sub">${pill || esc(sub)}</div></div>`;
    const pill = (cls, t) => `<span class="pill ${cls}">${esc(t)}</span>`;
    $('kpis').innerHTML =
      kpi('truck', 'Hutang belum ditagih vendor', rpShort(k.hutangBelumDitagih), 'Barang sudah diterima, invoice belum masuk') +
      kpi('scale', 'Hutang usaha (invoice approved)', rpShort(k.hutangUsaha), '',
        num(k.jatuhTempo7Hari) > 0 ? pill('warn', `Jatuh tempo ≤ 7 hari: ${rpShort(k.jatuhTempo7Hari)}`) : pill('ok', 'Tidak ada jatuh tempo ≤ 7 hari')) +
      kpi('bayar', 'Pembayaran siap dibayar', rpShort(k.siapDibayar || 0), '',
        (k.menungguApproval || 0) > 0 ? pill('warn', `${k.menungguApproval} menunggu approval APY`) : pill('ok', 'Tidak ada antrean approval')) +
      kpi('trend', 'Realisasi biaya proyek', rpShort(k.realisasiTotal), 'Material diserahkan ke end user');

    const act = (cls, icon, label, val, linkText, page) => {
      const can = canSee(page);
      const tag = can ? `a href="#${page}"` : 'div';
      return `<${tag} class="act ${cls}"><div><div class="a-label">${esc(label)}</div><div class="a-main"><span class="a-val">${esc(val)}</span>${can ? `<span class="a-link">${esc(linkText)} →</span>` : ''}</div></div><span class="a-ic">${svgIcon(icon)}</span></${can ? 'a' : 'div'}>`;
    };
    const noBudget = num(k.budgetTotal) === 0;
    $('dashActions').innerHTML =
      act(noBudget ? 'amber' : 'calm', 'budget', 'Komitmen PO vs Budget', rpShort(k.komitmenTotal), noBudget ? 'RAB belum diinput' : `dari budget ${rpShort(k.budgetTotal)}`, 'budget') +
      act(k.errorJurnal > 0 ? 'rose' : 'calm', 'jurnal', 'Jurnal draft', `${k.jurnalDraft} jurnal`, k.errorJurnal > 0 ? `${k.errorJurnal} error jurnal otomatis` : 'Review & posting (PJ)', 'jurnal') +
      act(k.asetPerluDilengkapi > 0 ? 'rose' : 'calm', 'aset', 'Aset perlu dilengkapi', `${k.asetPerluDilengkapi} aset`, k.asetPerluDilengkapi > 0 ? 'Isi kategori & umur' : 'Semua lengkap', 'aset');
    setNavBadge('jurnal', k.jurnalDraft, k.errorJurnal > 0);
    setNavBadge('aset', k.asetPerluDilengkapi, true);

    renderDashBva();

    const dj = d.draftJournals || [];
    const srcCls = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9_]/g, '');
    $('dashDraft').innerHTML = '<tr><th>Tanggal</th><th>Sumber</th><th>Keterangan</th><th class="num">Nilai</th></tr>' +
      (dj.length ? dj.map((j) => `<tr class="jrow" data-dj="${esc(j.journal_id)}" tabindex="0"><td style="white-space:nowrap">${tgl(j.journal_date)}</td><td><span class="src-badge ${srcCls(j.source_system)}">${esc(j.source_system)}</span></td><td>${esc(j.description)}<div class="j-ref">JV-DRAFT #${esc(j.journal_id)}</div></td><td class="num"><b>${rp(j.amount)}</b></td></tr>`).join('') : emptyRow(4, 'Tidak ada jurnal draft'));

    const up = d.upcomingPayments || [];
    $('dashPay').innerHTML = '<tr><th>Jatuh tempo</th><th>Vendor / PO</th><th class="num">Nilai</th><th>Status</th></tr>' +
      (up.length ? up.map((p) => `<tr><td>${dueCell(p)}</td><td>${esc(p.vendor_name)}<div class="j-ref">${esc(p.po_number)}</div></td><td class="num">${rp(p.amount)}</td><td>${payBadge(p.status)}</td></tr>`).join('') : emptyRow(4, 'Tidak ada pembayaran terjadwal'));

    const m = d.matchSummary || {};
    $('dashMatch').innerHTML = Object.keys(m).length
      ? Object.entries(m).map(([s, n]) => `<span class="row-gap" style="gap:6px">${statusBadge(s)} <b>${esc(n)}</b></span>`).join('')
      : '<span class="muted">Belum ada PO</span>';
  } catch (e) { toast(e.message, true); }
}

function renderDashBva() {
  const d = cache.dashboard;
  if (!d) return;
  const rows = d.budgetVsActual || [];
  const canBudget = canSee('budget');
  $('dashBva').innerHTML = '<tr><th>Proyek</th><th class="num">Budget</th><th class="num">Komitmen</th><th class="num">Realisasi</th><th>Terpakai</th></tr>' +
    (rows.length ? rows.map((b) => {
      const budget = num(b.budget_amount), actual = num(b.actual_amount);
      const pct = budget > 0 ? Math.round(actual / budget * 100) : null;
      const used = pct === null
        ? (canBudget ? '<a href="#budget" class="btn-rab">+ Input RAB</a>' : '<span class="muted small">RAB belum ada</span>')
        : `<div class="row-gap" style="flex-wrap:nowrap"><div class="bar${pct > 85 ? ' over' : ''}" style="flex:1"><div style="width:${Math.min(pct, 100)}%"></div></div><b class="small">${pct}%</b></div>`;
      return `<tr><td><div class="proj-cell"><span class="code-chip">${esc(b.code)}</span><span>${esc(b.name)}</span></div></td><td class="num">${budget ? money(budget) : '<span class="muted">—</span>'}</td><td class="num">${money(b.committed_amount)}</td><td class="num">${money(actual)}</td><td style="min-width:130px">${used}</td></tr>`;
    }).join('') : emptyRow(5, 'Belum ada data'));
  const t = rows.reduce((a, b) => ({ bud: a.bud + num(b.budget_amount), com: a.com + num(b.committed_amount), act: a.act + num(b.actual_amount) }), { bud: 0, com: 0, act: 0 });
  $('dashBvaFoot').textContent = rows.length ? `${rows.length} proyek · Budget ${money(t.bud)} · Komitmen ${money(t.com)} · Realisasi ${money(t.act)}` : '';
}
$('bvaSeg').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-unit]');
  if (!b) return;
  bvaUnit = b.dataset.unit;
  document.querySelectorAll('#bvaSeg button').forEach((x) => x.classList.toggle('on', x === b));
  renderDashBva();
});
const openDraft = (id) => canSee('laporan') ? openJournalDetail(id) : (location.hash = 'jurnal');
$('dashDraft').addEventListener('click', (ev) => { const r = ev.target.closest('[data-dj]'); if (r) openDraft(Number(r.dataset.dj)); });
$('dashDraft').addEventListener('keydown', (ev) => { const r = ev.target.closest('[data-dj]'); if (r && ev.key === 'Enter') openDraft(Number(r.dataset.dj)); });

function bvaRow(b) {
  const budget = num(b.budget_amount), actual = num(b.actual_amount);
  const pct = budget > 0 ? Math.round(actual / budget * 100) : null;
  const bar = pct === null ? '<span class="muted small">RAB belum ada</span>'
    : `<div class="row-gap"><div class="bar${pct > 85 ? ' over' : ''}" style="flex:1"><div style="width:${Math.min(pct, 100)}%"></div></div><b class="small">${pct}%</b></div>`;
  return `<tr><td><b>${esc(b.code)}</b> ${esc(b.name)}</td><td class="num">${rpShort(budget)}</td><td class="num">${rpShort(b.committed_amount)}</td><td class="num">${rpShort(actual)}</td><td>${bar}</td></tr>`;
}

// ---------- jurnal ----------
async function loadJurnal() {
  try {
    const rows = await api('fin_journals', { p_status: $('jvStatus').value, p_limit: 200 });
    $('jvList').innerHTML = rows.length ? rows.map((j) => {
      const canPost = j.status === 'DRAFT' && hasAuthor('PJ', j.project_code);
      const lines = (j.lines || []).map((l) => `<tr><td>${esc(l.account)} ${esc(l.accountName)}</td><td>${esc(l.memo)}</td><td class="num">${num(l.debit) ? rp(l.debit) : ''}</td><td class="num">${num(l.credit) ? rp(l.credit) : ''}</td></tr>`).join('');
      return `<div class="jv">
        <div class="jv-head">
          <div><div class="jv-title">${esc(j.description)}</div>
          <div class="jv-meta">${tgl(j.journal_date)} · <span class="badge src">${esc(j.source_system)}</span> ${j.project_code ? '· Proyek ' + esc(j.project_code) : ''} ${j.journal_no ? '· ' + esc(j.journal_no) : ''} ${j.posted_by ? '· diposting ' + esc(j.posted_by) : ''}</div></div>
          <div class="row-gap">${statusBadge(j.status)}${canPost ? `<button type="button" class="btn primary small" data-post="${esc(j.journal_id)}">Posting</button>` : ''}</div>
        </div>
        <div class="scroll"><table><tr><th>Akun</th><th>Memo</th><th class="num">Debit</th><th class="num">Kredit</th></tr>${lines}</table></div>
      </div>`;
    }).join('') : '<div class="card empty">Tidak ada jurnal untuk filter ini.</div>';
  } catch (e) { toast(e.message, true); }
}
$('jvStatus').addEventListener('change', loadJurnal);
$('jvList').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-post]');
  if (!b) return;
  if (!confirm('Posting jurnal ini? Jurnal yang sudah POSTED tidak bisa diubah, koreksi lewat jurnal penyesuaian.')) return;
  b.disabled = true;
  try {
    const r = await api('fin_post_journal', { p_journal_id: Number(b.dataset.post) });
    toast(`Jurnal ${r.journal_no} berhasil diposting`);
    loadJurnal();
  } catch (e) { toast(e.message, true); b.disabled = false; }
});

// ---------- AP ----------
async function loadAP() {
  try {
    const d = await api('fin_ap_overview');
    cache.ap = d;
    $('invTable').innerHTML = '<tr><th>No. Invoice</th><th>Vendor / PO</th><th>Tanggal</th><th>Jatuh tempo</th><th class="num">Total</th><th>Status</th><th></th></tr>' +
      (d.invoices.length ? d.invoices.map((i) => {
        const canApprove = i.status === 'MATCHED' && hasAnyAuthor('AI');
        const open = ['RECEIVED', 'MATCHED', 'HOLD'].includes(i.status);
        const extra = (i.status === 'HOLD' ? `<button type="button" class="btn ghost small" data-recheck-inv="${esc(i.invoice_id)}" title="Cek ulang 3-way match dan dokumen">Cek ulang</button>` : '') +
          (open ? `<button type="button" class="btn ghost small" data-cancel-inv="${esc(i.invoice_id)}" data-title="${esc(i.invoice_no + ' · ' + i.vendor_name + ' · ' + rp(i.total_amount))}">Batalkan</button>` : '');
        const info = i.status === 'CANCELLED' ? `<div class="small muted">dibatalkan ${esc(i.cancelled_by || '')}: ${esc(i.cancel_reason || '')}</div>`
          : (i.hold_reason ? `<div class="small muted">${esc(i.hold_reason)}</div>` : '') + (i.approved_by ? `<div class="small muted">oleh ${esc(i.approved_by)}</div>` : '');
        return `<tr><td><b>${esc(i.invoice_no)}</b></td><td>${esc(i.vendor_name)}<br><span class="muted">${esc(i.po_number)}</span></td><td>${tgl(i.invoice_date)}</td><td>${tgl(i.due_date)}</td><td class="num">${rp(i.total_amount)}</td>
          <td>${statusBadge(i.status)}${info}</td>
          <td><div class="row-gap"><button type="button" class="btn ghost small" data-docs-inv="${esc(i.invoice_id)}" data-title="${esc(i.invoice_no + ' · ' + i.vendor_name + ' · ' + i.po_number)}">Dokumen${i.docs_missing ? ' !' : ' ✓'}</button>
          ${canApprove ? `<button type="button" class="btn primary small" data-approve-inv="${esc(i.invoice_id)}">Approve</button>` : ''}${extra}</div></td></tr>`;
      }).join('') : emptyRow(7, 'Belum ada invoice'));

    $('poTable').innerHTML = '<tr><th>PO</th><th>Vendor</th><th>Proyek</th><th>Item</th><th class="num">Qty PO</th><th class="num">Diterima</th><th class="num">Ditagih</th><th class="num">Harga</th><th>Status</th></tr>' +
      (d.poLines.length ? d.poLines.map((l) => `<tr><td>${esc(l.po_number)}</td><td>${esc(l.vendor_name)}</td><td>${esc(l.project_code || '-')}</td><td>${esc(l.item_description)}</td>
        <td class="num">${esc(num(l.po_qty))}</td><td class="num">${esc(num(l.qty_received))}</td><td class="num">${esc(num(l.qty_invoiced))}</td><td class="num">${rp(l.po_unit_price)}</td><td>${statusBadge(l.match_status)}</td></tr>`).join('') : emptyRow(9, 'Belum ada PO'));
  } catch (e) { toast(e.message, true); }
}
$('invTable').addEventListener('click', async (ev) => {
  const dd = ev.target.closest('[data-docs-inv]');
  if (dd) { openDocs('INVOICE', Number(dd.dataset.docsInv), dd.dataset.title); return; }
  const rc = ev.target.closest('[data-recheck-inv]');
  if (rc) {
    rc.disabled = true;
    try {
      const r = await api('fin_recheck_invoice', { p_invoice_id: Number(rc.dataset.recheckInv) });
      toast(r.status === 'MATCHED' ? 'Sekarang MATCHED, siap di-approve' : 'Masih HOLD: ' + (r.hold_reason || '-'), r.status !== 'MATCHED');
      loadAP();
    } catch (e) { toast(e.message, true); rc.disabled = false; }
    return;
  }
  const cb = ev.target.closest('[data-cancel-inv]');
  if (cb) {
    openCash('Batalkan Invoice', cb.dataset.title, `
      <label for="cReason">Alasan pembatalan</label><input id="cReason" placeholder="mis. Harga salah, vendor kirim invoice revisi" required>
      <p class="small muted">Invoice batal tidak dihitung di 3-way match. Barang di PO ini bisa diinvoice ulang, juga dengan nomor yang sama. Dokumen yang sudah diunggah tetap tersimpan sebagai arsip.</p>`,
      'Batalkan invoice', async () => {
        await api('fin_cancel_invoice', { p_invoice_id: Number(cb.dataset.cancelInv), p_reason: fv('cReason') });
        toast('Invoice dibatalkan');
      });
    return;
  }
  const b = ev.target.closest('[data-approve-inv]');
  if (!b) return;
  if (!confirm('Approve invoice ini? Hutang usaha akan diakui dan jurnalnya dibuat otomatis.')) return;
  b.disabled = true;
  try {
    await api('fin_approve_invoice', { p_invoice_id: Number(b.dataset.approveInv) });
    toast('Invoice di-approve');
    loadAP();
  } catch (e) { toast(e.message, true); b.disabled = false; }
});

// form invoice
function openInvoice() {
  const lines = (cache.ap && cache.ap.poLines) || [];
  const pos = {};
  const terms = (cache.ap && cache.ap.poTerms) || [];
  lines.forEach((l) => {
    const t = terms.find((x) => x.po_id === l.po_id);
    const chargeLeft = t ? num(t.mobilisasi_cost) + num(t.other_service_cost) - num(t.charges_invoiced) : 0;
    if (num(l.qty_received) > num(l.qty_invoiced) || chargeLeft > 0) pos[l.po_id] = `${l.po_number} — ${l.vendor_name}`;
  });
  if (!Object.keys(pos).length) { toast('Tidak ada PO dengan barang diterima yang belum ditagih.', true); return; }
  $('iPo').innerHTML = Object.entries(pos).map(([id, label]) => `<option value="${esc(id)}">${esc(label)}</option>`).join('');
  $('invForm').reset();
  $('iDate').value = today();
  $('invMsg').textContent = '';
  renderInvoiceLines();
  $('invDialog').showModal();
}
function renderInvoiceLines() {
  const poId = Number($('iPo').value);
  const t = (cache.ap.poTerms || []).find((x) => x.po_id === poId);
  const capMob = t ? num(t.mobilisasi_cost) : 0, capOth = t ? num(t.other_service_cost) : 0;
  $('iChargeBox').hidden = !(capMob + capOth > 0);
  $('iMob').value = '0'; $('iOth').value = '0';
  renderInvoiceDocInputs(poId);
  $('iTermInfo').textContent = t ? `Termin: ${t.term_text || '-'} · Penawaran vendor: mobilisasi ${rp(capMob)}, jasa lain ${rp(capOth)} · sudah ditagih ${rp(t.charges_invoiced)}` : '';
  const lines = cache.ap.poLines.filter((l) => l.po_id === poId);
  $('iLines').innerHTML = '<tr><th>Item</th><th class="num">Diterima</th><th class="num">Sudah ditagih</th><th>Qty invoice</th><th>Harga satuan</th></tr>' +
    lines.map((l) => {
      const open = Math.max(num(l.qty_received) - num(l.qty_invoiced), 0);
      return `<tr data-line="${esc(l.po_detail_id)}"><td>${esc(l.item_description)}<div class="small muted">Harga PO ${rp(l.po_unit_price)}</div></td><td class="num">${esc(num(l.qty_received))}</td><td class="num">${esc(num(l.qty_invoiced))}</td>
        <td><input class="iq" inputmode="decimal" value="${esc(open)}" aria-label="Qty invoice"></td><td><input class="ip" inputmode="numeric" value="${esc(num(l.po_unit_price))}" aria-label="Harga satuan"></td></tr>`;
    }).join('');
  calcInvoice();
}
function invoiceLines() {
  return [...$('iLines').querySelectorAll('tr[data-line]')].map((tr) => ({
    po_detail_id: Number(tr.dataset.line),
    qty: parseNum(tr.querySelector('.iq').value),
    unit_price: parseNum(tr.querySelector('.ip').value)
  })).filter((l) => l.qty > 0);
}
function renderInvoiceDocInputs(poId) {
  const line = cache.ap.poLines.find((l) => l.po_id === poId);
  const isSo = line && String(line.doc_type || '').toUpperCase() === 'SO';
  const types = (cache.ap.docTypes || []).filter((d) => d.gate === 'INVOICE' && d.source === 'UPLOAD');
  $('iDocs').innerHTML = types.map((d) => {
    const req = d.rule === 'ALWAYS' || (d.rule === 'IF_SO' && isSo) || d.rule === 'IF_PPN';
    if (d.rule === 'IF_SO' && !isSo) return '';
    const tag = d.rule === 'IF_PPN' ? '<span class="badge">Wajib jika PPN</span>' : req ? '<span class="badge warn">Wajib</span>' : '<span class="badge">Opsional</span>';
    return `<div class="doc-up" data-inv-doc="${esc(d.doc_type)}"><div><div class="row-gap small"><b>${esc(d.doc_name)}</b>${tag}</div>
      <input type="file" accept=".pdf,image/*" aria-label="File ${esc(d.doc_name)}"></div>
      <input type="text" class="ref" placeholder="No. dokumen (opsional)" aria-label="Nomor ${esc(d.doc_name)}"><span></span></div>`;
  }).join('');
}
function chargeLines() {
  const out = [];
  if (parseNum($('iMob').value) > 0) out.push({ charge_type: 'MOBILISASI', amount: parseNum($('iMob').value), description: 'Biaya mobilisasi' });
  if (parseNum($('iOth').value) > 0) out.push({ charge_type: 'OTHER_SERVICE', amount: parseNum($('iOth').value), description: 'Biaya jasa lain' });
  return out;
}
function invoiceSubtotal() {
  return invoiceLines().reduce((s, l) => s + l.qty * l.unit_price, 0) + chargeLines().reduce((s, c) => s + c.amount, 0);
}
function calcInvoice() {
  const sub = invoiceSubtotal();
  const ppn = $('iPpn').checked ? Math.round(sub * 0.11) : 0;
  $('iTotal').textContent = rp(sub + ppn - parseNum($('iPph').value));
}
$('newInvoiceBtn').addEventListener('click', openInvoice);
$('iPo').addEventListener('change', renderInvoiceLines);
$('invForm').addEventListener('input', calcInvoice);
$('invCancel').addEventListener('click', () => $('invDialog').close());
$('invForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const lines = invoiceLines().concat(chargeLines());
  if (!lines.length) { $('invMsg').textContent = 'Isi minimal 1 qty invoice atau biaya tambahan.'; return; }
  const sub = invoiceSubtotal();
  try {
    const r = await api('fin_create_invoice', {
      p_po_id: Number($('iPo').value), p_invoice_no: $('iNo').value.trim(), p_invoice_date: $('iDate').value,
      p_due_date: $('iDue').value || null, p_ppn_amount: $('iPpn').checked ? Math.round(sub * 0.11) : 0,
      p_pph23_amount: parseNum($('iPph').value), p_faktur_pajak_no: $('iFaktur').value.trim() || null, p_notes: null, p_lines: lines
    });
    // upload lampiran yang dipilih
    const pending = [...$('iDocs').querySelectorAll('[data-inv-doc]')].filter((row) => row.querySelector('input[type=file]').files[0]);
    let last = r, failed = [];
    for (const row of pending) {
      $('invMsg').textContent = `Mengunggah ${row.dataset.invDoc.replace('INV_', '').toLowerCase()}…`;
      try { last = await attachDocument('INVOICE', r.invoice_id, row.dataset.invDoc, row.querySelector('input[type=file]').files[0], row.querySelector('.ref').value); }
      catch (e) { failed.push(e.message); }
    }
    $('invDialog').close();
    const status = last.invoice_status || r.status;
    if (failed.length) toast('Invoice tersimpan, tapi ada upload gagal: ' + failed.join('; '), true);
    else toast(status === 'MATCHED' ? 'Invoice tersimpan, dokumen lengkap & cocok (siap di-approve)' : 'Invoice tersimpan dengan status HOLD. ' + (last.missing ? 'Kurang: ' + last.missing : (r.hold_reason || '')), status !== 'MATCHED');
    loadAP();
  } catch (e) { $('invMsg').textContent = e.message; }
});



// ---------- upload dokumen ----------
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}
async function uploadToDrive(file, prefix) {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) throw new Error(`File ${file.name} melebihi ${MAX_UPLOAD_MB} MB`);
  const base64Data = await fileToBase64(file);
  const safeName = `${prefix}_${Date.now()}_${file.name}`.replace(/[^A-Za-z0-9._-]+/g, '_');
  const send = async (category) => {
    const res = await fetch(DRIVE_BRIDGE_URL, { method: 'POST', body: JSON.stringify({
      token: DRIVE_BRIDGE_TOKEN, action: 'upload', category, fileName: safeName, mimeType: file.type || 'application/octet-stream', base64Data }) });
    return res.json();
  };
  let data = await send(DRIVE_CATEGORY);
  if (!data || data.error) throw new Error('Upload gagal: ' + ((data && data.error) || 'tidak ada respons'));
  return { url: data.viewUrl || data.directUrl, fileId: data.fileId, fileName: file.name };
}
async function attachDocument(gate, refId, docType, file, refNo, bond) {
  const up = await uploadToDrive(file, docType);
  return api('fin_add_document', { p_gate: gate, p_ref_id: refId, p_doc_type: docType, p_file_url: up.url, p_file_id: up.fileId,
    p_file_name: up.fileName, p_ref_no: refNo || null, p_bond_issuer: bond ? bond.issuer : null,
    p_bond_amount: bond ? bond.amount : null, p_bond_expiry: bond ? bond.expiry : null, p_notes: null });
}

// ---------- dialog checklist dokumen ----------
let docCtx = null;
async function openDocs(gate, refId, title) {
  docCtx = { gate, refId, title };
  $('docTitle').textContent = { ADVANCE: 'Dokumen Uang Muka (Gate A)', INVOICE: 'Dokumen Invoice (Gate B)', NOTA: 'Dokumen Nota', DIRECT: 'Dokumen Pengeluaran Langsung' }[gate];
  $('docInfo').textContent = title;
  $('docMsg').textContent = '';
  $('docList').innerHTML = '<p class="muted">Memuat…</p>';
  if (!$('docDialog').open) $('docDialog').showModal();
  try {
    const d = await api('fin_doc_checklist', { p_gate: gate, p_ref_id: refId });
    $('docList').innerHTML = d.items.map((it) => {
      const ic = it.ok ? '<span class="doc-ic ok">✓</span>' : it.required ? '<span class="doc-ic no">!</span>' : '<span class="doc-ic opt">–</span>';
      const chips = (it.items || []).map((x) => {
        const label = esc(x.label) + (x.bond_expiry ? ` · s/d ${tgl(x.bond_expiry)}` : '') + (x.bond_amount ? ` · ${rp(x.bond_amount)}` : '');
        const link = x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${label}</a>` : label;
        const del = x.doc_id && !d.locked ? `<button type="button" data-del-doc="${esc(x.doc_id)}" aria-label="Hapus dokumen">hapus</button>` : '';
        return `<span class="doc-chip">${link}${del}</span>`;
      }).join('');
      const tag = it.required ? '<span class="badge warn">Wajib</span>' : '<span class="badge">Opsional</span>';
      const up = it.source === 'UPLOAD' ? `<div class="doc-up" data-up="${esc(it.doc_type)}">
          <input type="file" accept=".pdf,image/*" aria-label="Pilih file ${esc(it.doc_name)}">
          <input type="text" class="ref" placeholder="${it.doc_type === 'ADV_BOND' ? 'No. jaminan' : 'No. dokumen (opsional)'}" aria-label="Nomor dokumen">
          <button type="button" class="btn primary small" data-upload="${esc(it.doc_type)}">Upload</button></div>
          ${it.doc_type === 'ADV_BOND' ? `<div class="doc-bond" data-bond="1">
            <input type="text" class="b-issuer" placeholder="Penerbit (bank/asuransi)" aria-label="Penerbit jaminan">
            <input type="text" class="b-amount" inputmode="numeric" placeholder="Nilai jaminan (Rp)" aria-label="Nilai jaminan">
            <input type="date" class="b-expiry" aria-label="Berlaku sampai"></div>` : ''}` : '<div class="small muted">Otomatis dari SMMS</div>';
      return `<div class="doc-row">${ic}<div><div class="row-gap"><span class="doc-name">${esc(it.doc_name)}</span>${tag}</div>
        <div class="doc-items">${chips || (it.source === 'SMMS' ? `<span class="small ${it.required ? 'overdue' : 'muted'}">${esc(it.note || 'Belum ada di SMMS')}</span>` : '')}</div>${up}</div></div>`;
    }).join('') + `<p class="small ${d.missing ? 'overdue' : 'muted'}">${d.missing ? 'Belum lengkap: ' + esc(d.missing) : 'Semua dokumen wajib sudah lengkap ✓'}</p>`;
  } catch (e) { $('docList').innerHTML = ''; $('docMsg').textContent = e.message; }
}
$('docClose').addEventListener('click', () => { $('docDialog').close(); if (docCtx) (loaders[location.hash.slice(1)] || loadAP)(); });
$('docList').addEventListener('click', async (ev) => {
  const ub = ev.target.closest('[data-upload]');
  if (ub) {
    const row = ub.closest('.doc-up');
    const file = row.querySelector('input[type=file]').files[0];
    if (!file) { $('docMsg').textContent = 'Pilih file dulu.'; return; }
    let bond = null;
    if (ub.dataset.upload === 'ADV_BOND') {
      const b = row.parentElement.querySelector('[data-bond]');
      bond = { issuer: b.querySelector('.b-issuer').value.trim() || null, amount: parseNum(b.querySelector('.b-amount').value) || null, expiry: b.querySelector('.b-expiry').value || null };
    }
    ub.disabled = true; ub.textContent = 'Mengunggah…'; $('docMsg').textContent = '';
    try {
      const r = await attachDocument(docCtx.gate, docCtx.refId, ub.dataset.upload, file, row.querySelector('.ref').value, bond);
      toast(r.missing ? 'Dokumen tersimpan. Masih kurang: ' + r.missing : 'Dokumen tersimpan. Semua dokumen wajib lengkap ✓');
      openDocs(docCtx.gate, docCtx.refId, docCtx.title);
    } catch (e) { $('docMsg').textContent = e.message; ub.disabled = false; ub.textContent = 'Upload'; }
    return;
  }
  const db = ev.target.closest('[data-del-doc]');
  if (db) {
    if (!confirm('Hapus dokumen ini dari daftar? (File di Drive tidak ikut terhapus)')) return;
    try { await api('fin_remove_document', { p_doc_id: Number(db.dataset.delDoc) }); openDocs(docCtx.gate, docCtx.refId, docCtx.title); }
    catch (e) { $('docMsg').textContent = e.message; }
  }
});

// ---------- pembayaran ----------
const PAY_LABEL = { PLANNED: 'Rencana', DUE: 'Rencana', APPROVED: 'Disetujui', PAID: 'Lunas', CANCELLED: 'Batal' };
function payBadge(s) {
  const cls = s === 'PAID' ? 'ok' : s === 'APPROVED' ? 'info' : s === 'CANCELLED' ? '' : 'warn';
  return `<span class="badge ${cls}">${esc(PAY_LABEL[s] || s)}</span>`;
}
function dueCell(p) {
  if (p.waiting_client) return '<span class="badge">Menunggu klien</span>';
  if (!p.due_date) return '-';
  const overdue = p.status !== 'PAID' && new Date(p.due_date) < new Date(today());
  return `<span class="${overdue ? 'overdue' : ''}">${tgl(p.due_date)}${overdue ? ' · lewat' : ''}</span>`;
}
let payingSchedule = null;
async function loadBayar() {
  try {
    const d = await api('fin_payments');
    cache.bayar = d;
    const s = d.schedules.filter((x) => x.status !== 'CANCELLED');
    const open = s.filter((x) => x.status !== 'PAID');
    const sum = (arr) => arr.reduce((t, x) => t + num(x.amount), 0);
    const week = open.filter((x) => x.due_date && new Date(x.due_date) <= new Date(Date.now() + 7 * 864e5));
    const kpi = (label, val, sub, alert) => `<div class="kpi${alert ? ' alert' : ''}"><div class="k-label">${esc(label)}</div><div class="k-val">${esc(val)}</div><div class="k-sub">${esc(sub)}</div></div>`;
    $('payKpis').innerHTML =
      kpi('Menunggu approval APY', rpShort(sum(open.filter((x) => x.status !== 'APPROVED'))), `${open.filter((x) => x.status !== 'APPROVED').length} jadwal`) +
      kpi('Siap dibayar', rpShort(sum(open.filter((x) => x.status === 'APPROVED' && !x.docs_missing))), `${open.filter((x) => x.status === 'APPROVED' && !x.docs_missing).length} jadwal · ${open.filter((x) => x.docs_missing).length} HOLD dokumen`, open.some((x) => x.docs_missing)) +
      kpi('Jatuh tempo ≤ 7 hari', rpShort(sum(week)), `${week.length} jadwal`, week.length > 0) +
      kpi('Sudah dibayar', rpShort(s.filter((x) => x.status === 'PAID').reduce((t, x) => t + num(x.paid_amount || x.amount), 0)), 'Total tercatat');

    const f = $('payFilter').value;
    const rows = d.schedules.filter((x) => f === 'ALL' || (f === 'PAID' ? x.status === 'PAID' : !['PAID', 'CANCELLED'].includes(x.status)));
    $('payTable').innerHTML = '<tr><th>Jatuh tempo</th><th>Vendor / PO</th><th>Keterangan</th><th>Termin</th><th class="num">Nilai</th><th>Status</th><th></th></tr>' +
      (rows.length ? rows.map((p) => {
        let action = '';
        const docTitle = esc(p.vendor_name + ' · ' + p.po_number + ' · ' + (p.invoice_no ? 'Inv ' + p.invoice_no : p.description));
        const docMark = p.docs_missing ? ' !' : ' ✓';
        const docBtn = p.schedule_type === 'ADVANCE'
          ? `<button type="button" class="btn ghost small" data-docs-adv="${esc(p.schedule_id)}" data-title="${docTitle}">Dokumen${docMark}</button>`
          : p.invoice_id ? `<button type="button" class="btn ghost small" data-docs-inv="${esc(p.invoice_id)}" data-title="${docTitle}">Dokumen${p.status === 'PAID' ? '' : docMark}</button>` : '';
        const holdMsg = `<span class="small overdue">Lengkapi dokumen dulu</span>`;
        if (['PLANNED', 'DUE'].includes(p.status) && hasAuthor('APY', p.project_code)) {
          action = p.docs_missing ? holdMsg : `<button type="button" class="btn primary small" data-approve-pay="${esc(p.schedule_id)}">Setujui</button>`;
        }
        if (p.status === 'APPROVED') action = p.docs_missing ? holdMsg : `<button type="button" class="btn primary small" data-pay="${esc(p.schedule_id)}">Tandai Lunas</button>`;
        if (p.status === 'PAID') action = voucherBtn('payment_schedule', p.schedule_id);
        action = `<div class="row-gap">${docBtn}${action}</div>`;
        const who = p.status === 'PAID' ? `<div class="small muted">${tgl(p.paid_at)} · ${esc(p.bank_label || '')} ${p.payment_ref ? '· ' + esc(p.payment_ref) : ''}</div>`
          : p.approved_by ? `<div class="small muted">disetujui ${esc(p.approved_by)}</div>` : '';
        return `<tr><td>${dueCell(p)}</td><td>${esc(p.vendor_name)}<div class="small muted">${esc(p.po_number)}${p.invoice_no ? ' · Inv ' + esc(p.invoice_no) : ''}${p.project_code ? ' · Proyek ' + esc(p.project_code) : ''}</div></td>
          <td>${esc(p.description)}${p.schedule_type === 'ADVANCE' ? ' <span class="badge info">Uang muka</span>' : ''}</td><td>${esc(p.term_type || '-')}</td>
          <td class="num">${rp(p.status === 'PAID' ? (p.paid_amount || p.amount) : p.amount)}</td><td>${payBadge(p.status)}${p.docs_missing ? ' <span class="badge warn" title="Dokumen belum lengkap: ' + esc(p.docs_missing) + '">HOLD</span>' : ''}${who}</td><td>${action}</td></tr>`;
      }).join('') : emptyRow(7, 'Tidak ada jadwal untuk filter ini'));

  } catch (e) { toast(e.message, true); }
}
$('payFilter').addEventListener('change', loadBayar);
$('payTable').addEventListener('click', async (ev) => {
  const dd = ev.target.closest('[data-docs-adv]');
  if (dd) { openDocs('ADVANCE', Number(dd.dataset.docsAdv), dd.dataset.title); return; }
  const di = ev.target.closest('[data-docs-inv]');
  if (di) { openDocs('INVOICE', Number(di.dataset.docsInv), di.dataset.title); return; }
  const a = ev.target.closest('[data-approve-pay]');
  if (a) {
    if (!confirm('Setujui pembayaran ini?')) return;
    a.disabled = true;
    try { await api('fin_approve_payment', { p_schedule_id: Number(a.dataset.approvePay) }); toast('Pembayaran disetujui'); loadBayar(); }
    catch (e) { toast(e.message, true); a.disabled = false; }
    return;
  }
  const p = ev.target.closest('[data-pay]');
  if (!p) return;
  const s = cache.bayar.schedules.find((x) => String(x.schedule_id) === p.dataset.pay);
  const banks = cache.bayar.banks.filter((b) => b.is_active);
  if (!banks.length) { toast('Tambahkan rekening bank dulu di bagian Rekening Bank.', true); return; }
  payingSchedule = s.schedule_id;
  $('payInfo').textContent = `${s.vendor_name} · ${s.po_number} · ${s.description} · ${rp(s.amount)}`;
  $('pBank').innerHTML = banks.map((b) => `<option value="${esc(b.bank_id)}">${esc(b.account_label)} (${esc(b.bank_name)})</option>`).join('');
  $('pDate').value = today();
  $('pAmount').value = num(s.amount).toLocaleString('id-ID');
  $('pRef').value = '';
  $('payMsg').textContent = '';
  $('payDialog').showModal();
});
$('payCancel').addEventListener('click', () => $('payDialog').close());
$('payForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    const r = await api('fin_mark_paid', { p_schedule_id: payingSchedule, p_bank_id: Number($('pBank').value), p_paid_date: $('pDate').value,
      p_paid_amount: parseNum($('pAmount').value), p_payment_ref: $('pRef').value || null });
    $('payDialog').close();
    toast(`Pembayaran ${rp(r.paid_amount)} tercatat lunas, jurnal bank dibuat`);
    loadBayar();
  } catch (e) { $('payMsg').textContent = e.message; }
});
$('bankForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    const r = await api('fin_save_bank', { p_bank_id: null, p_bank_name: $('bkName').value, p_account_label: $('bkLabel').value,
      p_account_last4: $('bkLast4').value || null, p_is_active: true });
    toast(`Rekening tersimpan (akun ${r.coa_code})`);
    $('bankForm').reset();
    loadBank();
  } catch (e) { toast(e.message, true); }
});

// ---------- budget ----------
async function loadBudget() {
  try {
    const d = await api('fin_budget');
    cache.budget = d;
    const projName = Object.fromEntries(d.projects.map((p) => [p.project_id, `${p.code} ${p.name}`]));
    const projCode = Object.fromEntries(d.projects.map((p) => [p.project_id, p.code]));
    $('bProject').innerHTML = d.projects.map((p) => `<option value="${esc(p.project_id)}">${esc(p.code)} — ${esc(p.name)}</option>`).join('');
    $('bvaTable').innerHTML = '<tr><th>Proyek</th><th class="num">Budget</th><th class="num">Komitmen</th><th class="num">Realisasi</th><th>Terpakai</th></tr>' +
      d.summary.map((b) => bvaRow(b)).join('');
    $('budgetTable').innerHTML = '<tr><th>Proyek</th><th>Kategori</th><th>Rev</th><th class="num">Nilai</th><th>Approval</th></tr>' +
      (d.budgets.length ? d.budgets.map((b) => {
        const canApprove = !b.approved_at && hasAuthor('AB', projCode[b.project_id]);
        return `<tr><td>${esc(projName[b.project_id] || '-')}</td><td>${esc(b.cost_category)}</td><td>${esc(b.revision)}</td><td class="num">${rp(b.amount)}</td>
          <td>${b.approved_at ? `<span class="badge ok">Approved</span><div class="small muted">${esc(b.approved_by)}</div>` : canApprove ? `<button type="button" class="btn primary small" data-approve-bud="${esc(b.budget_id)}">Approve</button>` : '<span class="badge">Menunggu</span>'}</td></tr>`;
      }).join('') : emptyRow(5, 'RAB belum diinput'));
  } catch (e) { toast(e.message, true); }
}
$('budgetForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    await api('fin_save_budget', { p_project_id: $('bProject').value, p_cost_category: $('bCat').value, p_amount: parseNum($('bAmount').value), p_revision: $('bRev').value, p_notes: $('bNotes').value || null });
    toast('RAB tersimpan');
    $('bAmount').value = ''; $('bNotes').value = '';
    loadBudget();
  } catch (e) { toast(e.message, true); }
});
$('budgetTable').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-approve-bud]');
  if (!b) return;
  b.disabled = true;
  try { await api('fin_approve_budget', { p_budget_id: Number(b.dataset.approveBud) }); toast('RAB di-approve'); loadBudget(); }
  catch (e) { toast(e.message, true); b.disabled = false; }
});

// ---------- aset ----------
async function loadAset() {
  try {
    const [d, dp] = await Promise.all([api('fin_assets'), api('fin_asset_disposals').catch(() => ({ disposals: [], banks: [] }))]);
    cache.aset = d; cache.disp = dp;
    $('capInfo').textContent = `Batas kapitalisasi: ${rp(d.capitalizationThreshold)} per unit. Kartu aset dibuat otomatis dari penerimaan SMMS.`;
    $('aCat').innerHTML = '<option value="">Pilih kategori…</option>' + d.categories.map((c) => `<option value="${esc(c.category_code)}">${esc(c.category_name)}</option>`).join('');
    $('assetTable').innerHTML = '<tr><th>Kode</th><th>Item</th><th>Lokasi / Proyek</th><th class="num">Perolehan</th><th>Kategori</th><th class="num">Nilai buku</th><th>Status</th><th></th></tr>' +
      (d.assets.length ? d.assets.map((a) => `<tr><td><b>${esc(a.asset_code)}</b></td><td>${esc(a.item_description)}<div class="small muted">${esc(a.vendor_name || '')} · ${esc(a.po_number || '')}</div></td>
        <td>${esc(a.location || '-')}<div class="small muted">Proyek ${esc(a.project_code || '-')}</div></td><td class="num">${rp(a.acquisition_cost)}<div class="small muted">${tgl(a.acquisition_date)}</div></td>
        <td>${a.category_code ? esc(a.category_code) + '<div class="small muted">' + esc(a.useful_life_months) + ' bln</div>' : '<span class="muted">-</span>'}</td>
        <td class="num">${rp(a.book_value)}<div class="small muted">akum. ${rp(a.accumulated_depreciation)}</div></td><td>${statusBadge(a.status)}</td>
        <td style="width:1%"><div class="row-gap asset-acts">${['DIJUAL', 'DIHAPUS'].includes(a.status) ? '' : `<button type="button" class="btn ghost small" data-edit-asset="${esc(a.asset_id)}">${a.status === 'PERLU_DILENGKAPI' ? 'Lengkapi' : 'Edit'}</button>${dp.disposals.some((x) => x.asset_id === a.asset_id && x.status === 'PLANNED') ? '<span class="badge warn">Lepas: menunggu PJ</span>' : `<button type="button" class="btn ghost small" data-dispose-asset="${esc(a.asset_id)}">Lepas</button>`}`}</div></td></tr>`).join('') : emptyRow(8, 'Belum ada aset tetap'));
    renderDisposals();
  } catch (e) { toast(e.message, true); }
}
let editingAsset = null;
$('assetTable').addEventListener('click', (ev) => {
  const ds = ev.target.closest('[data-dispose-asset]');
  if (ds) { disposeForm(cache.aset.assets.find((x) => String(x.asset_id) === ds.dataset.disposeAsset)); return; }
  const b = ev.target.closest('[data-edit-asset]');
  if (!b) return;
  const a = cache.aset.assets.find((x) => String(x.asset_id) === b.dataset.editAsset);
  editingAsset = a.asset_id;
  $('aTitle').textContent = `${a.asset_code} — ${a.status === 'PERLU_DILENGKAPI' ? 'Lengkapi' : 'Edit'} aset`;
  $('aInfo').textContent = `${a.item_description} · ${rp(a.acquisition_cost)} · diterima ${tgl(a.acquisition_date)}`;
  $('aCat').value = a.category_code || '';
  $('aLife').value = a.useful_life_months || '';
  $('aResidual').value = num(a.residual_value) || '';
  $('aMethod').value = a.method || '';
  $('aCond').value = a.condition || '';
  $('aLoc').value = a.location || '';
  $('assetMsg').textContent = '';
  $('assetDialog').showModal();
});
$('aCat').addEventListener('change', () => {
  const c = cache.aset.categories.find((x) => x.category_code === $('aCat').value);
  if (c && !$('aLife').value) $('aLife').value = c.useful_life_months;
});
$('assetCancel').addEventListener('click', () => $('assetDialog').close());
$('assetForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    await api('fin_update_asset', {
      p_asset_id: editingAsset, p_category: $('aCat').value || null, p_useful_life_months: Number($('aLife').value) || null,
      p_residual_value: $('aResidual').value === '' ? null : parseNum($('aResidual').value), p_method: $('aMethod').value || null,
      p_location: $('aLoc').value || null, p_condition: $('aCond').value || null, p_notes: null
    });
    $('assetDialog').close();
    toast('Aset tersimpan');
    loadAset();
  } catch (e) { $('assetMsg').textContent = e.message; }
});
$('runDepBtn').addEventListener('click', async () => {
  const p = $('depPeriod').value;
  if (!p) { toast('Pilih periode bulan dulu.', true); return; }
  if (!confirm(`Jalankan penyusutan periode ${p}? Jurnal DRAFT akan dibuat (aman dijalankan ulang).`)) return;
  try {
    const r = await api('fin_run_depreciation', { p_period: p + '-01' });
    toast(`Penyusutan ${p}: ${r.assetsDepreciated} aset disusutkan`);
    loadAset();
  } catch (e) { toast(e.message, true); }
});

// ---------- kas & kasbon ----------
const CASH_STATUS = { PLANNED: ['Menunggu APY', 'warn'], APPROVED: ['Disetujui', 'info'], PAID: ['Dibayar', 'ok'], CLOSED: ['Selesai', 'ok'],
  REJECTED: ['Ditolak', ''], CANCELLED: ['Batal', ''], SUBMITTED: ['Menunggu APC', 'warn'] };
const cashBadge = (s, label) => { const [t, c] = CASH_STATUS[s] || [s, '']; return `<span class="badge ${c}">${esc(label || t)}</span>`; };
const KIND_LABEL = { TOPUP: 'Isi kas site', DIRECT: 'Pengeluaran langsung', KASBON: 'Kasbon' };
const canHO = () => hasPic('fin-ap');

async function loadKas() {
  try {
    const d = await api('fin_cash_overview');
    cache.kas = d;
    $('newDirectBtn').hidden = !d.isHO;
    $('newFundBtn').hidden = !d.isHO;
    const sum = (arr, f) => arr.reduce((t, x) => t + num(f(x)), 0);
    const pendingNotes = d.expenses.filter((e) => e.status === 'SUBMITTED');
    const pendingReq = d.requests.filter((r) => r.status === 'PLANNED');
    const kasbonOpen = d.requests.filter((r) => r.kind === 'KASBON' && r.status === 'PAID');
    const kpi = (label, val, sub, alert) => `<div class="kpi${alert ? ' alert' : ''}"><div class="k-label">${esc(label)}</div><div class="k-val">${esc(val)}</div><div class="k-sub">${esc(sub)}</div></div>`;
    $('kasKpis').innerHTML =
      kpi('Saldo kas site', rpShort(sum(d.funds, (f) => f.balance)), `${d.funds.filter((f) => f.is_active).length} kas aktif`) +
      kpi('Nota menunggu APC', rpShort(sum(pendingNotes, (e) => e.amount)), `${pendingNotes.length} nota`, pendingNotes.length > 0) +
      kpi('Pengajuan menunggu APY', rpShort(sum(pendingReq, (r) => r.amount)), `${pendingReq.length} pengajuan`, pendingReq.length > 0) +
      kpi('Kasbon belum selesai', rpShort(sum(kasbonOpen, (r) => num(r.paid_amount) - num(r.settled))), `${kasbonOpen.length} kasbon`);

    // kas site
    $('fundTable').innerHTML = '<tr><th>Kas</th><th>Pemegang</th><th>Saldo / plafon</th><th class="num">Batas per nota</th><th>Menunggu</th><th></th></tr>' +
      (d.funds.length ? d.funds.map((f) => {
        const pct = Math.max(0, Math.min(100, num(f.balance) / num(f.ceiling) * 100));
        const own = f.custodian_id === d.me || d.isHO;
        const topup = Math.max(0, num(f.ceiling) - num(f.balance) - num(f.pending_topup));
        const acts = [
          own && f.is_active ? `<button type="button" class="btn primary small" data-nota-fund="${esc(f.fund_id)}">+ Nota</button>` : '',
          own && f.is_active && topup > 0 ? `<button type="button" class="btn ghost small" data-topup="${esc(f.fund_id)}">Isi kas</button>` : '',
          d.isHO ? `<button type="button" class="btn ghost small" data-edit-fund="${esc(f.fund_id)}">Ubah</button>` : ''].join('');
        return `<tr><td><b>${esc(f.fund_name)}</b><div class="small muted">${f.project_code ? 'Proyek ' + esc(f.project_code) + ' · ' : ''}${esc(f.coa_code)}${f.is_active ? '' : ' · nonaktif'}</div></td>
          <td>${esc(f.custodian_name)}</td>
          <td><div class="fund-bal${pct < 25 ? ' low' : ''}"><span>${rp(f.balance)} <span class="small muted">/ ${rpShort(f.ceiling)}</span></span><div class="bar"><div style="width:${pct.toFixed(0)}%"></div></div></div></td>
          <td class="num">${rp(f.max_per_note)}</td>
          <td class="small">${num(f.pending_notes) ? 'Nota ' + rp(f.pending_notes) + '<br>' : ''}${num(f.pending_topup) ? 'Isi kas ' + rp(f.pending_topup) : ''}${!num(f.pending_notes) && !num(f.pending_topup) ? '<span class="muted">-</span>' : ''}</td>
          <td><div class="row-gap">${acts}</div></td></tr>`;
      }).join('') : emptyRow(6, d.isHO ? 'Belum ada kas site. Klik "+ Kas site" untuk membuat.' : 'Belum ada kas site atas nama Anda.'));

    // nota
    const nf = $('notaFilter').value;
    const notes = d.expenses.filter((e) => nf === 'ALL' || e.status === 'SUBMITTED');
    $('notaTable').innerHTML = '<tr><th>Tanggal</th><th>Sumber</th><th>Keterangan</th><th>Kategori</th><th class="num">Nilai</th><th>Status</th><th></th></tr>' +
      (notes.length ? notes.map((e) => {
        const src = e.source === 'PETTY_CASH' ? esc(e.fund_name) : 'Kasbon ' + esc(e.kasbon_employee);
        const docBtn = `<button type="button" class="btn ghost small" data-docs-nota="${esc(e.expense_id)}" data-title="${esc(e.description + ' · ' + rp(e.amount))}">Dokumen${e.docs_missing ? ' !' : ' ✓'}</button>`;
        let act = '';
        if (e.status === 'SUBMITTED' && hasAuthor('APC', e.project_code)) {
          act = e.docs_missing ? '<span class="small overdue">Lengkapi dokumen dulu</span>'
            : `<button type="button" class="btn primary small" data-approve-nota="${esc(e.expense_id)}">Setujui</button><button type="button" class="btn ghost small" data-reject-nota="${esc(e.expense_id)}">Tolak</button>`;
        }
        const who = e.status === 'REJECTED' ? `<div class="small overdue">${esc(e.reject_reason || '')}</div>` : e.approved_by ? `<div class="small muted">${esc(e.approved_by)}</div>` : `<div class="small muted">oleh ${esc(e.submitted_by || '')}</div>`;
        return `<tr><td>${tgl(e.expense_date)}</td><td>${src}${e.project_code ? `<div class="small muted">Proyek ${esc(e.project_code)}</div>` : ''}</td>
          <td>${esc(e.description)}</td><td class="small">${esc(e.account_code)} ${esc(e.account_name || '')}</td>
          <td class="num">${rp(e.amount)}${num(e.ppn_amount) ? `<div class="small muted">PPN ${rp(e.ppn_amount)}</div>` : ''}</td>
          <td>${cashBadge(e.status)}${who}</td><td><div class="row-gap">${docBtn}${act}</div></td></tr>`;
      }).join('') : emptyRow(7, nf === 'OPEN' ? 'Tidak ada nota yang menunggu approval' : 'Belum ada nota'));

    // pengajuan
    const rf = $('reqFilter').value;
    const reqs = d.requests.filter((r) => rf === 'ALL' || ['PLANNED', 'APPROVED', 'PAID'].includes(r.status) && !(r.kind !== 'KASBON' && r.status === 'PAID'));
    $('reqTable').innerHTML = '<tr><th>Jenis</th><th>Untuk</th><th>Keterangan</th><th class="num">Nilai</th><th>Status</th><th></th></tr>' +
      (reqs.length ? reqs.map((r) => {
        const target = r.kind === 'TOPUP' ? esc(r.fund_name) : r.kind === 'KASBON' ? esc(r.employee_name) : esc(r.payee) + `<div class="small muted">${esc(r.account_code)} ${esc(r.account_name || '')}</div>`;
        const acts = [];
        if (r.kind === 'DIRECT') acts.push(`<button type="button" class="btn ghost small" data-docs-direct="${esc(r.request_id)}" data-title="${esc(r.payee + ' · ' + r.description)}">Dokumen${r.status === 'PLANNED' ? (r.docs_missing ? ' !' : ' ✓') : ''}</button>`);
        if (r.status === 'PLANNED' && hasAuthor('APY', r.project_code)) {
          if (r.docs_missing) acts.push('<span class="small overdue">Lengkapi dokumen dulu</span>');
          else acts.push(`<button type="button" class="btn primary small" data-approve-req="${esc(r.request_id)}">Setujui</button>`);
          acts.push(`<button type="button" class="btn ghost small" data-reject-req="${esc(r.request_id)}">Tolak</button>`);
        }
        if (r.status === 'APPROVED' && d.isHO) acts.push(`<button type="button" class="btn primary small" data-pay-req="${esc(r.request_id)}">Tandai Dibayar</button>`);
        if (['PAID', 'CLOSED'].includes(r.status)) acts.push(voucherBtn('cash_request', r.request_id));
        if (r.kind === 'KASBON' && r.status === 'PAID') {
          if (d.isHO || r.employee_id === d.me) acts.push(`<button type="button" class="btn primary small" data-nota-kasbon="${esc(r.request_id)}">+ Nota</button>`);
          if (d.isHO) acts.push(`<button type="button" class="btn ghost small" data-close-kasbon="${esc(r.request_id)}">Tutup kasbon</button>`);
        }
        let info = '';
        if (r.kind === 'KASBON' && ['PAID', 'CLOSED'].includes(r.status)) info = `<div class="small muted">Nota disetujui ${rp(r.settled)}${num(r.pending_notes) ? ' · menunggu ' + rp(r.pending_notes) : ''}</div>`;
        if (r.status === 'REJECTED') info = `<div class="small overdue">${esc(r.reject_reason || '')}</div>`;
        else if (r.paid_at) info += `<div class="small muted">${tgl(r.paid_at)} · ${esc(r.bank_label || '')}${r.payment_ref ? ' · ' + esc(r.payment_ref) : ''}</div>`;
        else if (r.approved_by) info += `<div class="small muted">disetujui ${esc(r.approved_by)}</div>`;
        const label = r.kind === 'KASBON' && r.status === 'PAID' ? 'Berjalan' : null;
        return `<tr><td><span class="kind">${KIND_LABEL[r.kind]}</span>${r.project_code ? `<div class="small muted">Proyek ${esc(r.project_code)}</div>` : ''}</td>
          <td>${target}</td><td>${esc(r.description)}<div class="small muted">diajukan ${esc(r.requested_by || '')}</div></td>
          <td class="num">${rp(r.amount)}${num(r.pph23_amount) ? `<div class="small muted">dibayar ${rp(num(r.amount) - num(r.pph23_amount))}</div>` : ''}</td>
          <td>${cashBadge(r.status, label)}${info}</td><td><div class="row-gap">${acts.join('')}</div></td></tr>`;
      }).join('') : emptyRow(6, 'Tidak ada pengajuan'));
  } catch (e) { toast(e.message, true); }
}
['notaFilter', 'reqFilter'].forEach((id) => $(id).addEventListener('change', loadKas));

// --- form dialog generik ---
let cashSubmit = null;
const opt = (v, t, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(t)}</option>`;
const projectOptions = (sel, blank = '— tanpa proyek / overhead —') => opt('', blank) + cache.kas.projects.map((p) => opt(p.project_id, `${p.code} · ${p.name}`, p.project_id === sel)).join('');
const accountOptions = (sel) => cache.kas.accounts.map((a) => opt(a.code, `${a.code} · ${a.name}`, a.code === sel)).join('');
const bankOptions = () => cache.kas.banks.map((b) => opt(b.bank_id, `${b.label} (${b.bank_name})`)).join('');
const fileRows = (gate) => {
  const types = cache.kas.docTypes.filter((t) => t.gate === gate);
  return `<div class="cash-files"><div class="small"><b>Lampiran</b> · foto/PDF maks ${MAX_UPLOAD_MB} MB</div>${types.map((t) => `<div class="f-row" data-cash-doc="${esc(t.doc_type)}" data-rule="${esc(t.rule)}">
    <span class="small">${esc(t.doc_name)} ${t.rule === 'ALWAYS' ? '<span class="badge warn">Wajib</span>' : t.rule === 'IF_PPN' ? '<span class="badge">Jika PPN</span>' : '<span class="badge">Opsional</span>'}</span>
    <input type="file" accept=".pdf,image/*" capture="environment" aria-label="${esc(t.doc_name)}"></div>`).join('')}</div>`;
};
function openCash(title, info, html, submitLabel, onSubmit) {
  $('cashTitle').textContent = title;
  $('cashInfo').textContent = info || '';
  $('cashFields').innerHTML = html;
  $('cashMsg').textContent = '';
  $('cashSubmit').textContent = submitLabel || '';
  $('cashSubmit').hidden = !submitLabel;
  $('cashCancel').textContent = submitLabel ? 'Batal' : 'Tutup';
  $('cashSubmit').disabled = false;
  cashSubmit = onSubmit;
  $('cashDialog').showModal();
}
$('cashCancel').addEventListener('click', () => $('cashDialog').close());
$('cashForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (!cashSubmit) return;
  $('cashSubmit').disabled = true; $('cashMsg').textContent = '';
  try { await cashSubmit(); $('cashDialog').close(); (loaders[location.hash.slice(1)] || loadKas)(); }
  catch (e) { $('cashMsg').textContent = e.message; $('cashSubmit').disabled = false; }
});
const fv = (id) => $(id).value.trim();
async function uploadCashFiles(gate, refId) {
  const failed = []; let last = null;
  for (const row of document.querySelectorAll('#cashFields [data-cash-doc]')) {
    const file = row.querySelector('input[type=file]').files[0];
    if (!file) continue;
    try { last = await attachDocument(gate, refId, row.dataset.cashDoc, file, ''); } catch (e) { failed.push(e.message); }
  }
  if (failed.length) toast('Tersimpan, tapi ada upload gagal: ' + failed.join('; '), true);
  return last;
}

function notaForm(source, refId, title, info, projectId) {
  openCash(title, info, `
    <div class="row2"><div><label for="cDate">Tanggal nota</label><input type="date" id="cDate" value="${today()}" max="${today()}" required></div>
      <div><label for="cAcc">Kategori biaya</label><select id="cAcc" required>${accountOptions('5-1400')}</select></div></div>
    <label for="cDesc">Keterangan</label><input id="cDesc" placeholder="mis. BBM genset, ATK, konsumsi rapat" required>
    <div class="row2"><div><label for="cAmt">Total nota (Rp)</label><input id="cAmt" inputmode="numeric" required></div>
      <div><label for="cPpn">PPN di nota (Rp, kalau ada)</label><input id="cPpn" inputmode="numeric" value="0"></div></div>
    <label for="cProj">Dibebankan ke proyek</label><select id="cProj">${projectOptions(projectId)}</select>
    ${fileRows('NOTA')}`, 'Kirim nota', async () => {
    const amt = parseNum(fv('cAmt')), ppn = parseNum(fv('cPpn'));
    const needDocs = [...document.querySelectorAll('#cashFields [data-cash-doc]')].filter((r) => (r.dataset.rule === 'ALWAYS' || (r.dataset.rule === 'IF_PPN' && ppn > 0)) && !r.querySelector('input').files[0]);
    if (needDocs.length) throw new Error('Lampirkan dulu: ' + needDocs.map((r) => r.querySelector('span').textContent.replace(/(Wajib|Jika PPN)/, '').trim()).join(', '));
    const r = await api('fin_create_expense', { p_source: source, p_ref_id: refId, p_expense_date: fv('cDate'), p_project_id: fv('cProj') || null,
      p_account_code: fv('cAcc'), p_description: fv('cDesc'), p_amount: amt, p_ppn_amount: ppn });
    const last = await uploadCashFiles('NOTA', r.expense_id);
    const missing = last ? last.missing : r.docs_missing;
    toast(missing ? 'Nota tersimpan. Masih kurang: ' + missing : 'Nota terkirim, menunggu approval APC', !!missing);
  });
}

$('newKasbonBtn').addEventListener('click', () => {
  const d = cache.kas; if (!d) return;
  const isCustodian = d.funds.some((f) => f.custodian_id === d.me);
  const emps = d.isHO || isCustodian ? d.employees : d.employees.filter((e) => e.id === d.me);
  openCash('Ajukan Kasbon', 'Uang muka karyawan, dipertanggungjawabkan dengan nota. Disetujui APY lalu dibayar finance HO.', `
    <label for="cEmp">Karyawan penerima</label><select id="cEmp" required>${emps.map((e) => opt(e.id, e.name, e.id === d.me)).join('')}</select>
    <div class="row2"><div><label for="cAmt">Nilai kasbon (Rp)</label><input id="cAmt" inputmode="numeric" required></div>
      <div><label for="cDue">Target pertanggungjawaban</label><input type="date" id="cDue"></div></div>
    <label for="cProj">Proyek</label><select id="cProj">${projectOptions(null)}</select>
    <label for="cDesc">Keperluan</label><input id="cDesc" placeholder="mis. Perjalanan dinas ke site 014" required>`, 'Ajukan', async () => {
    await api('fin_request_cash', { p_kind: 'KASBON', p_fund_id: null, p_employee_id: Number(fv('cEmp')), p_project_id: fv('cProj') || null, p_payee: null,
      p_account_code: null, p_amount: parseNum(fv('cAmt')), p_ppn_amount: 0, p_pph23_amount: 0, p_due_date: fv('cDue') || null, p_description: fv('cDesc') });
    toast('Kasbon diajukan, menunggu approval APY');
  });
});

$('newDirectBtn').addEventListener('click', () => {
  openCash('Pengeluaran Langsung', 'Tagihan tanpa PO yang dibayar dari bank HO (listrik, sewa, BPJS, notaris, reimburse). Disetujui APY setelah dokumen lengkap.', `
    <div class="row2"><div><label for="cPayee">Penerima</label><input id="cPayee" required></div>
      <div><label for="cAcc">Akun beban</label><select id="cAcc" required>${accountOptions('5-1200')}</select></div></div>
    <label for="cDesc">Keterangan</label><input id="cDesc" required>
    <div class="row2"><div><label for="cAmt">Total tagihan termasuk PPN (Rp)</label><input id="cAmt" inputmode="numeric" required></div>
      <div><label for="cPpn">PPN (Rp)</label><input id="cPpn" inputmode="numeric" value="0"></div></div>
    <div class="row2"><div><label for="cPph">PPh 23 dipotong (Rp)</label><input id="cPph" inputmode="numeric" value="0"></div>
      <div><label for="cDue">Jatuh tempo</label><input type="date" id="cDue"></div></div>
    <label for="cProj">Dibebankan ke proyek</label><select id="cProj">${projectOptions(null)}</select>
    ${fileRows('DIRECT')}`, 'Simpan', async () => {
    const r = await api('fin_request_cash', { p_kind: 'DIRECT', p_fund_id: null, p_employee_id: null, p_project_id: fv('cProj') || null, p_payee: fv('cPayee'),
      p_account_code: fv('cAcc'), p_amount: parseNum(fv('cAmt')), p_ppn_amount: parseNum(fv('cPpn')), p_pph23_amount: parseNum(fv('cPph')),
      p_due_date: fv('cDue') || null, p_description: fv('cDesc') });
    const last = await uploadCashFiles('DIRECT', r.request_id);
    const missing = last ? last.missing : r.docs_missing;
    toast(missing ? 'Tersimpan dengan status HOLD. Kurang: ' + missing : 'Tersimpan, menunggu approval APY', !!missing);
  });
});

function fundForm(f) {
  const d = cache.kas;
  openCash(f ? 'Ubah Kas Site' : 'Kas Site Baru', f ? `Akun ${f.coa_code}` : 'Sub-akun kas (1-11xx) dibuat otomatis.', `
    <label for="cName">Nama kas</label><input id="cName" value="${esc(f ? f.fund_name : '')}" placeholder="mis. Kas Site 014 Handil" required>
    <div class="row2"><div><label for="cProj">Proyek / site</label><select id="cProj">${projectOptions(f && f.project_id, '— kantor / HO —')}</select></div>
      <div><label for="cCust">Pemegang kas</label><select id="cCust" required>${d.employees.map((e) => opt(e.id, e.name, f && e.id === f.custodian_id)).join('')}</select></div></div>
    <div class="row2"><div><label for="cCeil">Plafon kas (Rp)</label><input id="cCeil" inputmode="numeric" value="${f ? num(f.ceiling).toLocaleString('id-ID') : ''}" required></div>
      <div><label for="cMax">Batas per nota (Rp)</label><input id="cMax" inputmode="numeric" value="${f ? num(f.max_per_note).toLocaleString('id-ID') : ''}" required></div></div>
    ${f ? `<label class="row-gap"><input type="checkbox" id="cActive"${f.is_active ? ' checked' : ''}> Kas aktif</label>` : ''}
    <p class="small muted">Pemegang kas butuh PIC <b>FIN-PC</b> di akunnya. Nota di atas batas per nota ditolak dan harus lewat PO di SMMS.</p>`, 'Simpan', async () => {
    await api('fin_save_fund', { p_fund_id: f ? f.fund_id : null, p_fund_name: fv('cName'), p_project_id: fv('cProj') || null, p_custodian_id: Number(fv('cCust')),
      p_ceiling: parseNum(fv('cCeil')), p_max_per_note: parseNum(fv('cMax')), p_is_active: f ? $('cActive').checked : true });
    toast('Kas site tersimpan');
  });
}
$('newFundBtn').addEventListener('click', () => fundForm(null));

function rejectForm(kind, id, label) {
  openCash('Tolak ' + label, '', `<label for="cReason">Alasan penolakan</label><input id="cReason" required>`, 'Tolak', async () => {
    if (kind === 'nota') await api('fin_decide_expense', { p_expense_id: id, p_approve: false, p_reason: fv('cReason') });
    else await api('fin_decide_cash', { p_request_id: id, p_approve: false, p_reason: fv('cReason') });
    toast(label + ' ditolak');
  });
}

$('page-kas').addEventListener('click', async (ev) => {
  const d = cache.kas; if (!d) return;
  const t = (attr) => ev.target.closest(`[${attr}]`);
  const fundOf = (id) => d.funds.find((f) => String(f.fund_id) === String(id));
  const reqOf = (id) => d.requests.find((r) => String(r.request_id) === String(id));
  let b;
  if ((b = t('data-nota-fund'))) {
    const f = fundOf(b.dataset.notaFund);
    const avail = num(f.balance) - num(f.pending_notes);
    notaForm('PETTY_CASH', f.fund_id, 'Nota Kas Site', `${f.fund_name} · tersedia ${rp(avail)} · batas per nota ${rp(f.max_per_note)}`, f.project_id);
  } else if ((b = t('data-nota-kasbon'))) {
    const r = reqOf(b.dataset.notaKasbon);
    notaForm('KASBON', r.request_id, 'Nota Kasbon', `${r.employee_name} · kasbon ${rp(r.paid_amount)} · sudah dipertanggungjawabkan ${rp(num(r.settled) + num(r.pending_notes))}`, r.project_id);
  } else if ((b = t('data-topup'))) {
    const f = fundOf(b.dataset.topup);
    const max = Math.max(0, num(f.ceiling) - num(f.balance) - num(f.pending_topup));
    openCash('Ajukan Isi Kas', `${f.fund_name} · saldo ${rp(f.balance)} · plafon ${rp(f.ceiling)}`, `
      <label for="cAmt">Nilai isi kas (Rp)</label><input id="cAmt" inputmode="numeric" value="${max.toLocaleString('id-ID')}" required>
      <p class="small muted">Disarankan mengisi sampai plafon (${rp(max)}). Ditransfer dari bank HO setelah disetujui APY.</p>
      <label for="cDesc">Keterangan</label><input id="cDesc" value="Isi ulang kas ${esc(f.fund_name)}" required>`, 'Ajukan', async () => {
      await api('fin_request_cash', { p_kind: 'TOPUP', p_fund_id: f.fund_id, p_employee_id: null, p_project_id: null, p_payee: null, p_account_code: null,
        p_amount: parseNum(fv('cAmt')), p_ppn_amount: 0, p_pph23_amount: 0, p_due_date: null, p_description: fv('cDesc') });
      toast('Pengajuan isi kas terkirim, menunggu approval APY');
    });
  } else if ((b = t('data-edit-fund'))) fundForm(fundOf(b.dataset.editFund));
  else if ((b = t('data-docs-nota'))) openDocs('NOTA', Number(b.dataset.docsNota), b.dataset.title);
  else if ((b = t('data-docs-direct'))) openDocs('DIRECT', Number(b.dataset.docsDirect), b.dataset.title);
  else if ((b = t('data-approve-nota'))) {
    b.disabled = true;
    try { await api('fin_decide_expense', { p_expense_id: Number(b.dataset.approveNota), p_approve: true, p_reason: null }); toast('Nota disetujui'); loadKas(); }
    catch (e) { toast(e.message, true); b.disabled = false; }
  } else if ((b = t('data-reject-nota'))) rejectForm('nota', Number(b.dataset.rejectNota), 'nota');
  else if ((b = t('data-approve-req'))) {
    const r = reqOf(b.dataset.approveReq);
    if (!confirm(`Setujui ${KIND_LABEL[r.kind].toLowerCase()} ${rp(r.amount)}?`)) return;
    b.disabled = true;
    try { await api('fin_decide_cash', { p_request_id: r.request_id, p_approve: true, p_reason: null }); toast('Pengajuan disetujui'); loadKas(); }
    catch (e) { toast(e.message, true); b.disabled = false; }
  } else if ((b = t('data-reject-req'))) rejectForm('req', Number(b.dataset.rejectReq), 'pengajuan');
  else if ((b = t('data-pay-req'))) {
    const r = reqOf(b.dataset.payReq);
    if (!d.banks.length) { toast('Tambahkan rekening bank dulu di menu Bank.', true); return; }
    const pay = r.kind === 'DIRECT' ? num(r.amount) - num(r.pph23_amount) : num(r.amount);
    openCash('Tandai Dibayar', `${KIND_LABEL[r.kind]} · ${r.kind === 'TOPUP' ? r.fund_name : r.kind === 'KASBON' ? r.employee_name : r.payee} · ${rp(pay)}`, `
      <label for="cBank">Dibayar dari rekening</label><select id="cBank" required>${bankOptions()}</select>
      <div class="row2"><div><label for="cDate">Tanggal bayar</label><input type="date" id="cDate" value="${today()}" required></div>
        <div><label for="cRef">No. bukti transfer</label><input id="cRef"></div></div>`, 'Simpan', async () => {
      await api('fin_pay_cash', { p_request_id: r.request_id, p_bank_id: Number(fv('cBank')), p_paid_date: fv('cDate'), p_payment_ref: fv('cRef') });
      toast('Pembayaran tercatat');
    });
  } else if ((b = t('data-close-kasbon'))) {
    const r = reqOf(b.dataset.closeKasbon);
    if (num(r.pending_notes)) { toast('Masih ada nota kasbon yang menunggu approval APC.', true); return; }
    const diff = num(r.paid_amount) - num(r.settled);
    const line = diff > 0 ? `Sisa <b>${rp(diff)}</b> dikembalikan karyawan ke rekening perusahaan.` : diff < 0 ? `Kekurangan <b>${rp(-diff)}</b> dibayarkan ke karyawan.` : 'Nota sama dengan kasbon, tidak ada selisih.';
    openCash('Tutup Kasbon', `${r.employee_name} · ${r.description}`, `
      <div class="diff-box">Kasbon ${rp(r.paid_amount)}<br>Nota disetujui ${rp(r.settled)}<br>${line}</div>
      ${diff !== 0 ? `<label for="cBank">${diff > 0 ? 'Diterima di rekening' : 'Dibayar dari rekening'}</label><select id="cBank" required>${bankOptions()}</select>` : ''}
      <div class="row2"><div><label for="cDate">Tanggal</label><input type="date" id="cDate" value="${today()}" required></div>
        <div><label for="cRef">No. bukti</label><input id="cRef"></div></div>`, 'Tutup kasbon', async () => {
      await api('fin_close_kasbon', { p_request_id: r.request_id, p_bank_id: diff !== 0 ? Number(fv('cBank')) : null, p_close_date: fv('cDate'), p_ref: fv('cRef') });
      toast('Kasbon ditutup');
    });
  }
});


// ---------- saldo awal, mutasi & rekonsiliasi bank ----------
const BTX_LABEL = { OPENING: 'Saldo awal', ADMIN_FEE: 'Biaya admin bank', INTEREST: 'Bunga / jasa giro', INTEREST_TAX: 'Pajak bunga',
  TRANSFER: 'Transfer antar rekening', OTHER_IN: 'Uang masuk lain', OTHER_OUT: 'Uang keluar lain' };
const BTX_IN = ['OPENING', 'INTEREST', 'OTHER_IN'];
async function loadBank() {
  try { renderBank(await api('fin_bank_overview')); } catch (e) { toast(e.message, true); }
}
function renderBank(b) {
  cache.bank = b;
  if (!b) return;
  const act = b.banks.filter((x) => x.is_active);
  const pend = b.txns.filter((t) => t.status === 'PLANNED');
  const noOpen = act.filter((x) => !x.opening || x.opening.status !== 'APPROVED');
  const kpi = (label, val, sub, alert) => `<div class="kpi${alert ? ' alert' : ''}"><div class="k-label">${esc(label)}</div><div class="k-val">${esc(val)}</div><div class="k-sub">${esc(sub)}</div></div>`;
  $('bankKpis').innerHTML =
    kpi('Total saldo bank', rpShort(act.reduce((t, x) => t + num(x.balance), 0)), `${act.length} rekening aktif`) +
    kpi('Mutasi menunggu PJ', String(pend.length), pend.length ? rpShort(pend.reduce((t, x) => t + num(x.amount), 0)) : 'tidak ada', pend.length > 0) +
    kpi('Belum ada saldo awal', String(noOpen.length), noOpen.length ? noOpen.map((x) => x.label).join(', ') : 'semua rekening lengkap', noOpen.length > 0);
  $('bankTable').innerHTML = '<tr><th>Rekening</th><th>Akun COA</th><th class="num">Saldo (dari jurnal)</th><th>Saldo awal</th><th>Rekonsiliasi terakhir</th></tr>' +
    (b.banks.length ? b.banks.map((x) => {
      const o = x.opening, r = x.last_recon;
      const op = !o ? '<span class="small overdue">Belum diisi</span>' : `${tgl(o.date)} · ${rpShort(o.amount)}${o.status === 'PLANNED' ? ' <span class="badge warn">Menunggu PJ</span>' : ''}`;
      const rc = !r ? '<span class="small muted">-</span>' : `${tgl(r.period_end)} ${r.status === 'APPROVED' ? '<span class="badge ok">OK</span>' : '<span class="badge warn">Menunggu PJ</span>'}${num(r.difference) ? `<div class="small overdue">selisih ${rp(r.difference)}</div>` : ''}`;
      return `<tr><td><b>${esc(x.label)}</b><div class="small muted">${esc(x.bank_name)}${x.last4 ? ' · ****' + esc(x.last4) : ''}${x.is_active ? '' : ' · nonaktif'}</div></td>
        <td>${esc(x.coa_code)}</td><td class="num">${rp(x.balance)}</td><td class="small">${op}</td><td class="small">${rc}</td></tr>`;
    }).join('') : emptyRow(5, 'Belum ada rekening. Tambahkan lewat form di samping.'));
  const f = $('btxFilter').value;
  const rows = b.txns.filter((t) => f === 'ALL' || t.status === 'PLANNED');
  const canPJ = hasAuthor('PJ');
  $('btxTable').innerHTML = '<tr><th>Tanggal</th><th>Jenis</th><th>Rekening</th><th>Keterangan</th><th class="num">Nilai</th><th>Status</th><th></th></tr>' +
    (rows.length ? rows.map((t) => {
      const sign = t.kind === 'TRANSFER' ? '' : BTX_IN.includes(t.kind) ? '+' : '−';
      const acts = t.status === 'PLANNED' && canPJ
        ? `<button type="button" class="btn primary small" data-approve-btx="${esc(t.txn_id)}">Setujui</button><button type="button" class="btn ghost small" data-reject-btx="${esc(t.txn_id)}">Tolak</button>`
        : t.status === 'APPROVED' && ['ADMIN_FEE', 'INTEREST_TAX', 'TRANSFER', 'OTHER_OUT'].includes(t.kind) ? voucherBtn('bank_txn', t.txn_id) : '';
      const st = t.status === 'PLANNED' ? '<span class="badge warn">Menunggu PJ</span>' : t.status === 'APPROVED' ? '<span class="badge ok">Disetujui</span>' : '<span class="badge">Ditolak</span>';
      const who = t.status === 'REJECTED' ? `<div class="small overdue">${esc(t.reject_reason || '')}</div>` : t.approved_by ? `<div class="small muted">${esc(t.approved_by)}</div>` : `<div class="small muted">oleh ${esc(t.requested_by || '')}</div>`;
      return `<tr><td>${tgl(t.txn_date)}</td><td>${esc(BTX_LABEL[t.kind])}${t.account_code ? `<div class="small muted">${esc(t.account_code)} ${esc(t.account_name || '')}</div>` : ''}</td>
        <td>${esc(t.bank_label)}${t.to_bank_label ? ' → ' + esc(t.to_bank_label) : ''}</td>
        <td>${esc(t.description)}${t.ref_no ? `<div class="small muted">${esc(t.ref_no)}</div>` : ''}</td>
        <td class="num">${sign} ${rp(t.amount)}</td><td>${st}${who}</td><td><div class="row-gap">${acts}</div></td></tr>`;
    }).join('') : emptyRow(7, f === 'OPEN' ? 'Tidak ada mutasi yang menunggu persetujuan' : 'Belum ada mutasi'));
  $('reconTable').innerHTML = '<tr><th>Per tanggal</th><th>Rekening</th><th class="num">Rekening koran</th><th class="num">SmartFin</th><th class="num">Selisih</th><th>Status</th><th></th></tr>' +
    (b.recons.length ? b.recons.map((r) => {
      const diff = num(r.statement_balance) - num(r.system_now);
      const acts = r.status === 'DRAFT' ? [
        hasPic('fin-ap') ? `<button type="button" class="btn ghost small" data-edit-recon="${esc(r.recon_id)}">Ubah</button>` : '',
        canPJ ? `<button type="button" class="btn primary small" data-approve-recon="${esc(r.recon_id)}">Setujui</button>` : ''].join('') : '';
      return `<tr><td>${tgl(r.period_end)}</td><td>${esc(r.bank_label)}</td><td class="num">${rp(r.statement_balance)}</td>
        <td class="num">${rp(r.status === 'APPROVED' ? r.system_balance : r.system_now)}</td>
        <td class="num ${Math.abs(r.status === 'APPROVED' ? num(r.difference) : diff) > 0 ? 'overdue' : ''}">${rp(r.status === 'APPROVED' ? r.difference : diff)}${r.notes ? `<div class="small muted">${esc(r.notes)}</div>` : ''}</td>
        <td>${r.status === 'APPROVED' ? `<span class="badge ok">Disetujui</span><div class="small muted">${esc(r.approved_by || '')}</div>` : '<span class="badge warn">Menunggu PJ</span>'}</td>
        <td><div class="row-gap">${acts}</div></td></tr>`;
    }).join('') : emptyRow(7, 'Belum ada rekonsiliasi'));
  const ho = hasPic('fin-ap');
  ['newOpeningBtn', 'newBankTxnBtn', 'newReconBtn'].forEach((id) => { $(id).hidden = !ho; });
  $('bankForm').hidden = !ho;
}
$('btxFilter').addEventListener('change', () => renderBank(cache.bank));
const activeBanks = () => (cache.bank ? cache.bank.banks.filter((b) => b.is_active) : []);
const bankOpts = (list, sel) => list.map((b) => opt(b.bank_id, `${b.label} (${b.bank_name})`, String(b.bank_id) === String(sel))).join('');
$('newOpeningBtn').addEventListener('click', () => {
  const list = activeBanks().filter((b) => !b.opening);
  if (!list.length) { toast(activeBanks().length ? 'Semua rekening sudah punya saldo awal.' : 'Tambahkan rekening bank dulu.', true); return; }
  openCash('Saldo Awal Rekening', 'Isi sesuai saldo rekening koran pada tanggal cut-off (mulai pakai SmartFin). Satu kali per rekening.', `
    <label for="cBank">Rekening</label><select id="cBank" required>${bankOpts(list)}</select>
    <div class="row2"><div><label for="cDate">Tanggal cut-off</label><input type="date" id="cDate" max="${today()}" required></div>
      <div><label for="cAmt">Saldo per tanggal cut-off (Rp)</label><input id="cAmt" inputmode="numeric" required></div></div>
    <label for="cRef">No. / periode rekening koran</label><input id="cRef" placeholder="mis. RK Okt 2026">
    <p class="small muted">Mutasi sebelum tanggal cut-off tidak bisa diinput. Jurnal: Bank / Ekuitas Saldo Awal (3-9000).</p>`, 'Ajukan ke PJ', async () => {
    await api('fin_save_bank_txn', { p_kind: 'OPENING', p_bank_id: Number(fv('cBank')), p_to_bank_id: null, p_txn_date: fv('cDate'),
      p_amount: parseNum(fv('cAmt')), p_account_code: null, p_project_id: null, p_description: 'Saldo awal per ' + fv('cDate'), p_ref_no: fv('cRef') });
    toast('Saldo awal diajukan, menunggu persetujuan PJ');
  });
});
$('newBankTxnBtn').addEventListener('click', () => {
  const list = activeBanks();
  if (!list.length) { toast('Tambahkan rekening bank dulu.', true); return; }
  const accs = cache.bank.accounts.map((a) => opt(a.code, `${a.code} · ${a.name}`)).join('');
  const projs = opt('', '— tanpa proyek —') + cache.bank.projects.map((p) => opt(p.project_id, `${p.code} · ${p.name}`)).join('');
  openCash('Mutasi Bank', 'Transaksi bank yang tidak lewat modul lain.', `
    <div class="row2"><div><label for="cKind">Jenis</label><select id="cKind">${['ADMIN_FEE', 'INTEREST', 'INTEREST_TAX', 'TRANSFER', 'OTHER_IN', 'OTHER_OUT'].map((k) => opt(k, BTX_LABEL[k])).join('')}</select></div>
      <div><label for="cBank">Rekening</label><select id="cBank" required>${bankOpts(list)}</select></div></div>
    <div id="cToWrap" hidden><label for="cTo">Ke rekening</label><select id="cTo">${bankOpts(list)}</select></div>
    <div id="cAccWrap" hidden><div class="row2"><div><label for="cAcc">Akun lawan</label><select id="cAcc">${accs}</select></div>
      <div><label for="cProj">Proyek</label><select id="cProj">${projs}</select></div></div></div>
    <div class="row2"><div><label for="cDate">Tanggal</label><input type="date" id="cDate" value="${today()}" max="${today()}" required></div>
      <div><label for="cAmt">Nilai (Rp)</label><input id="cAmt" inputmode="numeric" required></div></div>
    <div class="row2"><div><label for="cDesc">Keterangan</label><input id="cDesc" required></div>
      <div><label for="cRef">No. referensi</label><input id="cRef"></div></div>`, 'Ajukan ke PJ', async () => {
    const k = fv('cKind');
    await api('fin_save_bank_txn', { p_kind: k, p_bank_id: Number(fv('cBank')), p_to_bank_id: k === 'TRANSFER' ? Number(fv('cTo')) : null,
      p_txn_date: fv('cDate'), p_amount: parseNum(fv('cAmt')), p_account_code: ['OTHER_IN', 'OTHER_OUT'].includes(k) ? fv('cAcc') : null,
      p_project_id: ['OTHER_IN', 'OTHER_OUT'].includes(k) ? (fv('cProj') || null) : null, p_description: fv('cDesc'), p_ref_no: fv('cRef') });
    toast('Mutasi diajukan, menunggu persetujuan PJ');
  });
  const sync = () => {
    const k = $('cKind').value;
    $('cToWrap').hidden = k !== 'TRANSFER';
    $('cAccWrap').hidden = !['OTHER_IN', 'OTHER_OUT'].includes(k);
    if (!$('cDesc').dataset.touched) $('cDesc').value = BTX_LABEL[k];
  };
  $('cKind').addEventListener('change', sync);
  $('cDesc').addEventListener('input', () => { $('cDesc').dataset.touched = '1'; });
  sync();
});
function reconForm(r) {
  const list = cache.bank.banks;
  if (!list.length) { toast('Tambahkan rekening bank dulu.', true); return; }
  openCash(r ? 'Ubah Rekonsiliasi' : 'Rekonsiliasi Bank', 'Saldo SmartFin dihitung dari jurnal sampai tanggal yang dipilih.', `
    <div class="row2"><div><label for="cBank">Rekening</label><select id="cBank" required ${r ? 'disabled' : ''}>${bankOpts(list, r && r.bank_id)}</select></div>
      <div><label for="cDate">Per tanggal</label><input type="date" id="cDate" value="${r ? r.period_end : today()}" max="${today()}" required ${r ? 'disabled' : ''}></div></div>
    <label for="cAmt">Saldo akhir rekening koran (Rp)</label><input id="cAmt" inputmode="numeric" value="${r ? num(r.statement_balance).toLocaleString('id-ID') : ''}" required>
    <label for="cNotes">Penjelasan selisih (wajib kalau masih ada selisih)</label><input id="cNotes" value="${esc(r ? r.notes || '' : '')}">`, 'Simpan', async () => {
    const res = await api('fin_save_recon', { p_bank_id: Number(fv('cBank')), p_period_end: fv('cDate'), p_statement_balance: parseNum(fv('cAmt')), p_notes: fv('cNotes') });
    toast(num(res.difference) === 0 ? 'Rekonsiliasi cocok, menunggu persetujuan PJ' : `Tersimpan. Selisih ${rp(res.difference)}`, num(res.difference) !== 0);
  });
}
$('newReconBtn').addEventListener('click', () => reconForm(null));
$('page-bank').addEventListener('click', async (ev) => {
  const b = cache.bank; if (!b) return;
  const t = (attr) => ev.target.closest(`[${attr}]`);
  let el;
  if ((el = t('data-approve-btx'))) {
    const x = b.txns.find((y) => String(y.txn_id) === el.dataset.approveBtx);
    if (!confirm(`Setujui ${BTX_LABEL[x.kind].toLowerCase()} ${rp(x.amount)} (${x.bank_label})? Jurnal langsung terposting.`)) return;
    el.disabled = true;
    try { await api('fin_decide_bank_txn', { p_txn_id: x.txn_id, p_approve: true, p_reason: null }); toast('Mutasi disetujui dan terposting'); loadBank(); }
    catch (e) { toast(e.message, true); el.disabled = false; }
  } else if ((el = t('data-reject-btx'))) {
    const id = Number(el.dataset.rejectBtx);
    openCash('Tolak Mutasi', '', '<label for="cReason">Alasan penolakan</label><input id="cReason" required>', 'Tolak', async () => {
      await api('fin_decide_bank_txn', { p_txn_id: id, p_approve: false, p_reason: fv('cReason') }); toast('Mutasi ditolak');
    });
  } else if ((el = t('data-edit-recon'))) reconForm(b.recons.find((r) => String(r.recon_id) === el.dataset.editRecon));
  else if ((el = t('data-approve-recon'))) {
    el.disabled = true;
    try { const r = await api('fin_approve_recon', { p_recon_id: Number(el.dataset.approveRecon) }); toast(num(r.difference) === 0 ? 'Rekonsiliasi disetujui' : `Rekonsiliasi disetujui dengan selisih ${rp(r.difference)}`); loadBank(); }
    catch (e) { toast(e.message, true); el.disabled = false; }
  }
});


// ---------- pelepasan aset ----------
function renderDisposals() {
  const d = cache.disp; if (!d) return;
  $('dispTable').innerHTML = '<tr><th>Aset</th><th>Jenis · tanggal</th><th class="num">Nilai buku</th><th class="num">Harga jual</th><th class="num">Laba / (rugi)</th><th>Status</th><th></th></tr>' +
    (d.disposals.length ? d.disposals.map((x) => {
      const pj = hasAuthor('PJ', x.project_code);
      const st = x.status === 'APPROVED' ? `<span class="badge ok">Disetujui</span><div class="small muted">${esc(x.approved_by || '')}</div>`
        : x.status === 'PLANNED' ? `<span class="badge warn">Menunggu PJ</span><div class="small muted">oleh ${esc(x.requested_by || '')}</div>`
        : `<span class="badge">Ditolak</span><div class="small overdue">${esc(x.reject_reason || '')}</div>`;
      const gap = x.dep_gap ? `<div class="small overdue">Penyusutan ${esc(x.dep_gap.slice(5, 7) + '/' + x.dep_gap.slice(0, 4))} belum dijalankan</div>` : '';
      return `<tr><td><b>${esc(x.asset_code)}</b><div class="small muted">${esc(x.item || '')} · proyek ${esc(x.project_code || '-')}</div></td>
        <td>${x.kind === 'SALE' ? 'Dijual' : 'Dihapus'} · ${tgl(x.disposal_date)}<div class="small muted">${esc(x.kind === 'SALE' ? (x.buyer ? 'ke ' + x.buyer + ' · ' : '') + (x.bank_label || '') : x.reason)}</div></td>
        <td class="num">${rp(x.book_value)}<div class="small muted">perolehan ${rp(x.cost)}</div></td>
        <td class="num">${x.kind === 'SALE' ? rp(x.proceeds) + (num(x.ppn_amount) ? `<div class="small muted">+ PPN ${rp(x.ppn_amount)}</div>` : '') : '-'}</td>
        <td class="num ${num(x.gain_loss) < 0 ? 'overdue' : 'rpt-ok'}">${num(x.gain_loss) < 0 ? '(' + rp(-num(x.gain_loss)) + ')' : rp(x.gain_loss)}</td>
        <td>${st}${gap}</td>
        <td><div class="row-gap" style="flex-wrap:nowrap">${x.status === 'PLANNED' && pj ? `<button type="button" class="btn primary small" data-disp-approve="${x.disposal_id}">Setujui</button><button type="button" class="btn ghost small" data-disp-reject="${x.disposal_id}">Tolak</button>` : ''}</div></td></tr>`;
    }).join('') : emptyRow(7, 'Belum ada pelepasan aset'));
}
function disposeForm(a) {
  const banks = cache.disp.banks;
  openCash(`Lepas Aset · ${a.asset_code}`, `${a.item_description} · perolehan ${rp(a.acquisition_cost)} · nilai buku saat ini ${rp(a.book_value)}. Pastikan penyusutan sudah dijalankan sampai bulan sebelum tanggal pelepasan.`, `<div id="dsWrap">
    <div class="row2"><div><label for="dsKind">Jenis</label><select id="dsKind"><option value="SALE">Dijual</option><option value="WRITE_OFF">Dihapus (rusak / hilang)</option></select></div>
      <div><label for="dsDate">Tanggal pelepasan</label><input type="date" id="dsDate" value="${today()}" max="${today()}" min="${a.acquisition_date}" required></div></div>
    <div id="dsSale">
      <div class="row2"><div><label for="dsPrice">Harga jual tanpa PPN (Rp)</label><input id="dsPrice" inputmode="numeric"></div>
        <div><label for="dsPpn">PPN dipungut (Rp, kalau ada)</label><input id="dsPpn" inputmode="numeric" value="0"></div></div>
      <div class="row2"><div><label for="dsBank">Uang masuk ke rekening</label><select id="dsBank">${banks.map((b) => opt(b.bank_id, b.label)).join('') || '<option value="">Belum ada rekening aktif</option>'}</select></div>
        <div><label for="dsBuyer">Pembeli</label><input id="dsBuyer"></div></div>
    </div>
    <label for="dsReason">Alasan / keterangan</label><input id="dsReason" placeholder="mis. tidak terpakai lagi, rusak berat, hilang di site" required>
    <div class="diff-box" id="dsCalc"></div></div>`, 'Ajukan ke PJ', async () => {
    const sale = $('dsKind').value === 'SALE';
    await api('fin_save_asset_disposal', { p_asset_id: a.asset_id, p_kind: $('dsKind').value, p_disposal_date: $('dsDate').value,
      p_proceeds: sale ? parseNum($('dsPrice').value) : 0, p_ppn_amount: sale ? parseNum($('dsPpn').value) : 0,
      p_bank_id: sale ? Number($('dsBank').value) || null : null, p_buyer: sale ? fv('dsBuyer') || null : null, p_reason: fv('dsReason') });
    toast('Pelepasan aset diajukan, menunggu persetujuan PJ');
  });
  const calc = () => {
    const sale = $('dsKind').value === 'SALE';
    $('dsSale').hidden = !sale;
    const price = sale ? parseNum($('dsPrice').value) : 0, gl = price - num(a.book_value);
    $('dsCalc').innerHTML = `Nilai buku: <b>${rp(a.book_value)}</b> (perolehan ${rp(a.acquisition_cost)} − akumulasi ${rp(a.accumulated_depreciation)})`
      + (sale ? `<br>Harga jual: ${rp(price)}` : '')
      + `<br>${gl >= 0 ? 'Laba' : 'Rugi'} pelepasan: <b class="${gl < 0 ? 'overdue' : 'rpt-ok'}">${rp(Math.abs(gl))}</b>`
      + '<br><span class="small muted">Nilai final dihitung ulang saat PJ menyetujui.</span>';
  };
  $('dsWrap').addEventListener('input', calc); $('dsWrap').addEventListener('change', calc); calc();
}
$('dispTable').addEventListener('click', async (ev) => {
  const ap = ev.target.closest('[data-disp-approve]'), rj = ev.target.closest('[data-disp-reject]');
  if (ap) {
    const x = cache.disp.disposals.find((y) => String(y.disposal_id) === ap.dataset.dispApprove);
    if (!confirm(`Setujui pelepasan ${x.asset_code} (${x.kind === 'SALE' ? 'dijual ' + rp(x.proceeds) : 'dihapus'})? Aset berhenti disusutkan dan jurnal langsung terposting.`)) return;
    ap.disabled = true;
    try { await api('fin_decide_asset_disposal', { p_disposal_id: x.disposal_id, p_approve: true, p_reason: null }); toast(`${x.asset_code} dilepas, jurnal terposting`); loadAset(); }
    catch (e) { toast(e.message, true); ap.disabled = false; }
  } else if (rj) {
    const id = Number(rj.dataset.dispReject);
    openCash('Tolak Pelepasan Aset', '', '<label for="cReason">Alasan penolakan</label><input id="cReason" required>', 'Tolak', async () => {
      await api('fin_decide_asset_disposal', { p_disposal_id: id, p_approve: false, p_reason: fv('cReason') }); toast('Pelepasan ditolak');
    });
  }
});

// ---------- piutang klien (AR) ----------
const AR_ST = { DRAFT: ['warn', 'Menunggu PJ'], APPROVED: ['', 'Belum dibayar'], PARTIAL: ['amber', 'Dibayar sebagian'], PAID: ['ok', 'Lunas'], REJECTED: ['', 'Ditolak'] };
const PPN_LABEL = { NONE: 'Tanpa PPN', WAPU: 'PPN dipungut klien (WAPU)', COLLECT: 'PPN dipungut BIMA' };
const PPH_LABEL = { NONE: 'Tanpa PPh', PPH23: 'PPh 23', PPH4_2: 'PPh 4(2) final konstruksi' };
const arLeft = (i) => num(i.receivable_amount) - num(i.settled);
async function loadAR() {
  try { renderAR(await api('fin_ar_overview')); } catch (e) { toast(e.message, true); }
}
function renderAR(d) {
  cache.ar = d;
  if (!d) return;
  const k = d.kpi;
  const kpi = (label, val, sub, alert) => `<div class="kpi${alert ? ' alert' : ''}"><div class="k-label">${esc(label)}</div><div class="k-val">${esc(val)}</div><div class="k-sub">${esc(sub)}</div></div>`;
  $('arKpis').innerHTML =
    kpi('Piutang belum diterima', rpShort(k.piutang), 'Invoice disetujui, belum lunas') +
    kpi('Lewat jatuh tempo', rpShort(k.jatuhTempo), num(k.jatuhTempo) > 0 ? 'Perlu ditagih ulang ke klien' : 'Tidak ada yang lewat', num(k.jatuhTempo) > 0) +
    kpi('Retensi tertahan', rpShort(k.retensi), 'Bisa dicairkan lewat invoice retensi') +
    kpi('SMS belum ditagih', rpShort(k.smsBelumDitagih), `${d.billableSms.length} SMS approved`, d.billableSms.length > 0) +
    kpi('Menunggu PJ', String(k.menunggu), 'Invoice draft + penerimaan', k.menunggu > 0);
  const f = $('arFilter').value;
  const rows = d.invoices.filter((i) => f === 'ALL' || !['PAID', 'REJECTED'].includes(i.status));
  $('arTable').innerHTML = '<tr><th>No. invoice</th><th>Proyek / klien</th><th>Tanggal · jatuh tempo</th><th class="num">Ditagih</th><th class="num">Sisa</th><th>Status</th><th></th></tr>' +
    (rows.length ? rows.map((i) => {
      const [cls, label] = AR_ST[i.status] || ['', i.status];
      const pj = hasAuthor('PJ', i.project_code);
      const late = ['APPROVED', 'PARTIAL'].includes(i.status) && i.due_date < today();
      const acts = [];
      if (i.status === 'DRAFT') {
        if (hasPic('fin-ar')) acts.push(`<button type="button" class="btn ghost small" data-ar-edit="${i.invoice_id}">Ubah</button>`);
        if (pj) acts.push(`<button type="button" class="btn primary small" data-ar-approve="${i.invoice_id}">Setujui</button><button type="button" class="btn ghost small" data-ar-reject="${i.invoice_id}">Tolak</button>`);
      }
      if (['APPROVED', 'PARTIAL'].includes(i.status) && hasPic('fin-ar') && arLeft(i) - num(i.pending) > 0)
        acts.push(`<button type="button" class="btn primary small" data-ar-receive="${i.invoice_id}">Terima uang</button>`);
      const pend = i.receipts.filter((r) => r.status === 'PLANNED');
      const pendTxt = pend.length ? `<div class="small" style="color:var(--amber)">${pend.length} penerimaan menunggu PJ (${rp(i.pending)})</div>` : '';
      return `<tr><td><a href="#ar" data-ar-view="${i.invoice_id}">${esc(i.invoice_no)}</a><div class="small muted">${i.kind === 'RETENTION' ? 'Pencairan retensi' : 'Progress'}${i.faktur_no ? ' · FP ' + esc(i.faktur_no) : ''}</div></td>
        <td><span class="code-chip">${esc(i.project_code)}</span> ${esc(i.client_name || '')}<div class="small muted">${esc(i.description)}</div></td>
        <td>${tgl(i.invoice_date)}<div class="small ${late ? 'overdue' : 'muted'}">${tgl(i.due_date)}${late ? ' · lewat' : ''}</div></td>
        <td class="num">${rp(i.receivable_amount)}</td>
        <td class="num">${['DRAFT', 'REJECTED'].includes(i.status) ? '<span class="muted">—</span>' : rp(arLeft(i))}</td>
        <td><span class="badge ${cls}">${esc(label)}</span>${i.status === 'REJECTED' ? `<div class="small overdue">${esc(i.reject_reason || '')}</div>` : ''}${pendTxt}</td>
        <td><div class="row-gap" style="flex-wrap:nowrap">${acts.join('')}</div></td></tr>`
        + pend.map((r) => `<tr><td></td><td colspan="2" class="small">↳ Penerimaan ${tgl(r.receipt_date)} ke ${esc(r.bank_label)}${r.ref_no ? ' · ' + esc(r.ref_no) : ''} <span class="muted">oleh ${esc(r.requested_by || '')}</span></td>
            <td class="num small">${rp(num(r.cash_amount) + num(r.pph_amount))}${num(r.pph_amount) ? `<div class="muted">PPh ${rp(r.pph_amount)}</div>` : ''}</td><td></td><td><span class="badge warn">Menunggu PJ</span></td>
            <td><div class="row-gap" style="flex-wrap:nowrap">${pj ? `<button type="button" class="btn primary small" data-rc-approve="${r.receipt_id}">Setujui</button><button type="button" class="btn ghost small" data-rc-reject="${r.receipt_id}">Tolak</button>` : ''}</div></td></tr>`).join('');
    }).join('') : emptyRow(7, f === 'OPEN' ? 'Tidak ada invoice yang belum lunas' : 'Belum ada invoice klien'));
  $('arSmsTable').innerHTML = '<tr><th>No. SMS</th><th>Proyek</th><th>Tanggal</th><th class="num">Nilai</th><th></th></tr>' +
    (d.billableSms.length ? d.billableSms.map((s) => `<tr><td><span class="code-chip">${esc(s.number)}</span></td><td>${esc(s.project_code)}</td><td>${tgl(s.document_date)}</td><td class="num">${rp(s.amount)}</td>
      <td>${hasPic('fin-ar') ? `<button type="button" class="btn ghost small" data-ar-sms="${esc(s.sms_id)}">Buat invoice</button>` : ''}</td></tr>`).join('')
      : emptyRow(5, 'Tidak ada SMS approved yang belum ditagih'));
  $('newArBtn').hidden = $('newRetBtn').hidden = !hasPic('fin-ar');
}
$('arFilter').addEventListener('change', () => renderAR(cache.ar));

// Form invoice: kind PROGRESS / RETENTION; inv = invoice draft yang diubah; preSms = SMS yang langsung dicentang
function arForm(kind, inv, preSms) {
  const d = cache.ar;
  const projects = kind === 'RETENTION' ? d.projects.filter((p) => num(p.retention_open) > 0 || (inv && inv.project_id === p.project_id)) : d.projects;
  if (!projects.length) { toast('Belum ada retensi tertahan yang bisa dicairkan.', true); return; }
  const smsOf = (pid) => d.billableSms.filter((s) => s.project_id === pid).concat(inv ? inv.lines.filter((l) => l.sms_id).map((l) => ({ sms_id: l.sms_id, number: l.sms_number, amount: l.amount, project_id: inv.project_id })) : []);
  const preProj = inv ? inv.project_id : preSms ? d.billableSms.find((s) => s.sms_id === preSms).project_id : projects[0].project_id;
  const manual = inv ? inv.lines.filter((l) => !l.sms_id) : [];
  const due = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const manRow = (l = {}) => `<div class="doc-up ar-man" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr) auto">
      <input class="am-desc" placeholder="${kind === 'RETENTION' ? 'mis. Retensi termin 1' : 'mis. Mobilisasi, pekerjaan tambah'}" value="${esc(l.description || '')}">
      <input class="am-amt" inputmode="numeric" placeholder="Nilai (Rp)" value="${l.amount ? num(l.amount).toLocaleString('id-ID') : ''}">
      <button type="button" class="btn ghost small am-del" aria-label="Hapus baris">✕</button></div>`;
  openCash(inv ? `Ubah ${inv.invoice_no}` : kind === 'RETENTION' ? 'Invoice Pencairan Retensi' : 'Invoice Klien Baru',
    kind === 'RETENTION' ? 'Mencairkan retensi yang ditahan klien dari invoice progress proyek yang sama.' : 'Centang SMS yang sudah approved klien dan/atau tambah baris manual. Disetujui PJ proyek; jurnal langsung terposting.', `<div id="aWrap">
    <div class="row2"><div><label for="aProj">Proyek</label><select id="aProj" required ${inv ? '' : ''}>${projects.map((p) => opt(p.project_id, `${p.code} · ${p.name}${kind === 'RETENTION' ? ' (sisa retensi ' + rpShort(p.retention_open) + ')' : ''}`, p.project_id === preProj)).join('')}</select></div>
      <div><label for="aNo">No. invoice (kosongkan = otomatis)</label><input id="aNo" value="${esc(inv ? inv.invoice_no : '')}" placeholder="INV/BIMA/yyyy/mm/nnn"></div></div>
    <div class="small muted" id="aClient" style="margin-top:6px"></div>
    <div class="row2"><div><label for="aDate">Tanggal invoice</label><input type="date" id="aDate" value="${inv ? inv.invoice_date : today()}" required></div>
      <div><label for="aDue">Jatuh tempo</label><input type="date" id="aDue" value="${inv ? inv.due_date : due}" required></div></div>
    <label for="aDesc">Keterangan</label><input id="aDesc" value="${esc(inv ? inv.description : '')}" placeholder="${kind === 'RETENTION' ? 'mis. Pencairan retensi 5% termin 1–3' : 'mis. Tagihan termin 1 pekerjaan maintenance'}" required>
    ${kind === 'PROGRESS' ? '<div class="doc-box"><div class="doc-box-head"><b>SMS approved</b><span class="small muted">nilai diambil dari SMMS</span></div><div id="aSms"></div></div>' : ''}
    <div class="doc-box"><div class="doc-box-head"><b>${kind === 'RETENTION' ? 'Nilai pencairan' : 'Baris manual'}</b><button type="button" class="btn ghost small" id="aAddMan">+ Baris</button></div><div id="aMan">${(manual.length ? manual : kind === 'RETENTION' ? [{}] : []).map(manRow).join('')}</div></div>
    <div class="row2">
      ${kind === 'PROGRESS' ? `<div><label for="aRet">Retensi ditahan klien (%)</label><input id="aRet" inputmode="decimal" value="${inv ? num(inv.retention_pct) : 0}"></div>` : '<div></div>'}
      <div><label for="aFaktur">No. faktur pajak (bisa diisi nanti)</label><input id="aFaktur" value="${esc(inv && inv.faktur_no || '')}"></div></div>
    <div class="row2">
      <div><label for="aPpn">PPN</label><select id="aPpn">${Object.entries(PPN_LABEL).map(([v, t]) => opt(v, t, (inv ? inv.ppn_mode : 'WAPU') === v)).join('')}</select></div>
      <div><label for="aPpnRate">Tarif PPN (%)</label><input id="aPpnRate" inputmode="decimal" value="${inv && num(inv.ppn_rate) ? num(inv.ppn_rate) : 11}"></div></div>
    <div class="row2">
      <div><label for="aPph">PPh dipotong klien</label><select id="aPph">${Object.entries(PPH_LABEL).map(([v, t]) => opt(v, t, (inv ? inv.pph_mode : 'NONE') === v)).join('')}</select></div>
      <div><label for="aPphRate">Tarif PPh (%)</label><input id="aPphRate" inputmode="decimal" value="${inv && num(inv.pph_rate) ? num(inv.pph_rate) : 2}"></div></div>
    <div class="diff-box" id="aCalc"></div></div>`, inv ? 'Simpan perubahan' : 'Simpan draft', async () => {
    const lines = [...document.querySelectorAll('#aSms input:checked')].map((c) => ({ sms_id: c.value }))
      .concat([...document.querySelectorAll('#aMan .ar-man')].map((r) => ({ description: r.querySelector('.am-desc').value.trim(), amount: parseNum(r.querySelector('.am-amt').value) }))
        .filter((l) => l.description || l.amount));
    if (!lines.length) throw new Error('Isi minimal satu baris tagihan');
    const r = await api('fin_save_ar_invoice', {
      p_invoice_id: inv ? inv.invoice_id : null, p_kind: kind, p_project_id: $('aProj').value, p_invoice_no: fv('aNo') || null,
      p_invoice_date: $('aDate').value, p_due_date: $('aDue').value, p_description: fv('aDesc'),
      p_retention_pct: kind === 'PROGRESS' ? Number(fv('aRet').replace(',', '.')) || 0 : 0,
      p_ppn_mode: $('aPpn').value, p_ppn_rate: Number(fv('aPpnRate').replace(',', '.')) || 0,
      p_pph_mode: $('aPph').value, p_pph_rate: Number(fv('aPphRate').replace(',', '.')) || 0,
      p_faktur_no: fv('aFaktur') || null, p_lines: lines });
    toast(`${r.invoice_no} tersimpan sebagai draft, menunggu PJ`);
  });
  const renderSms = () => {
    const pid = $('aProj').value, p = d.projects.find((x) => x.project_id === pid);
    $('aClient').textContent = p && p.client ? 'Klien: ' + p.client : 'Klien belum diisi di data proyek';
    if (kind !== 'PROGRESS') return;
    const list = smsOf(pid);
    const picked = inv ? inv.lines.filter((l) => l.sms_id).map((l) => l.sms_id) : preSms ? [preSms] : [];
    $('aSms').innerHTML = list.length ? list.map((s) => `<label class="rpt-check" style="justify-content:space-between;border-top:1px solid var(--line-soft)">
        <span><input type="checkbox" value="${esc(s.sms_id)}" data-amt="${num(s.amount)}" ${picked.includes(s.sms_id) ? 'checked' : ''}> ${esc(s.number)}</span><b class="num">${rp(s.amount)}</b></label>`).join('')
      : '<p class="small muted">Tidak ada SMS approved yang belum ditagih untuk proyek ini.</p>';
    calc();
  };
  const calc = () => {
    const dpp = [...document.querySelectorAll('#aSms input:checked')].reduce((t, c) => t + num(c.dataset.amt), 0)
      + [...document.querySelectorAll('#aMan .am-amt')].reduce((t, x) => t + parseNum(x.value), 0);
    const retPct = kind === 'PROGRESS' ? Number(fv('aRet').replace(',', '.')) || 0 : 0;
    const ret = Math.round(dpp * retPct / 100), base = dpp - ret;
    const ppnM = $('aPpn').value, pphM = $('aPph').value;
    const ppn = ppnM === 'NONE' ? 0 : Math.floor(base * (Number(fv('aPpnRate').replace(',', '.')) || 0) / 100);
    const pph = pphM === 'NONE' ? 0 : Math.floor(base * (Number(fv('aPphRate').replace(',', '.')) || 0) / 100);
    const recv = base + (ppnM === 'COLLECT' ? ppn : 0);
    $('aPpnRate').disabled = ppnM === 'NONE'; $('aPphRate').disabled = pphM === 'NONE';
    $('aCalc').innerHTML = `${kind === 'RETENTION' ? 'Nilai pencairan' : 'DPP (nilai pekerjaan)'}: <b>${rp(dpp)}</b>`
      + (ret ? `<br>Retensi ditahan ${retPct}%: − ${rp(ret)} <span class="muted">(masuk Piutang Retensi)</span>` : '')
      + (ppnM !== 'NONE' ? `<br>PPN: ${ppnM === 'COLLECT' ? '+ ' : ''}${rp(ppn)} <span class="muted">${ppnM === 'WAPU' ? '(dipungut & disetor klien, tidak ditagih)' : ''}</span>` : '')
      + `<br>Total piutang ditagih: <b>${rp(recv)}</b>`
      + (pph ? `<br>PPh dipotong klien: − ${rp(pph)}` : '')
      + `<br>Perkiraan uang masuk: <b>${rp(recv - pph)}</b>`;
  };
  $('aProj').addEventListener('change', renderSms);
  $('aWrap').addEventListener('input', calc);
  $('aWrap').addEventListener('change', calc);
  $('aAddMan').addEventListener('click', () => { $('aMan').insertAdjacentHTML('beforeend', manRow()); });
  $('aMan').addEventListener('click', (ev) => { const b = ev.target.closest('.am-del'); if (b) { b.closest('.ar-man').remove(); calc(); } });
  $('aWrap').addEventListener('focusout', (ev) => { if (ev.target.classList.contains('am-amt') && parseNum(ev.target.value)) ev.target.value = parseNum(ev.target.value).toLocaleString('id-ID'); });
  renderSms(); calc();
}

function arReceiveForm(i) {
  const banks = cache.ar.banks;
  if (!banks.length) { toast('Belum ada rekening bank aktif. Tambahkan di menu Bank.', true); return; }
  const left = arLeft(i) - num(i.pending);
  const pphLeft = Math.max(0, num(i.pph_amount) - i.receipts.filter((r) => r.status !== 'REJECTED').reduce((t, r) => t + num(r.pph_amount), 0));
  openCash(`Terima Uang · ${i.invoice_no}`, `${i.client_name || ''} · sisa piutang ${rp(left)}. Disetujui PJ, lalu jurnal bank terposting.`, `<div id="rWrap">
    <div class="row2"><div><label for="rBank">Masuk ke rekening</label><select id="rBank">${banks.map((b) => opt(b.bank_id, b.label)).join('')}</select></div>
      <div><label for="rDate">Tanggal uang masuk</label><input type="date" id="rDate" value="${today()}" max="${today()}" min="${i.invoice_date}" required></div></div>
    <div class="row2"><div><label for="rCash">Uang diterima di rekening (Rp)</label><input id="rCash" inputmode="numeric" value="${(left - pphLeft).toLocaleString('id-ID')}" required></div>
      <div><label for="rPph">PPh dipotong klien (Rp)</label><input id="rPph" inputmode="numeric" value="${pphLeft.toLocaleString('id-ID')}" ${i.pph_mode === 'NONE' ? 'disabled' : ''}></div></div>
    <label for="rRef">No. referensi transfer / bukti potong</label><input id="rRef" placeholder="mis. TRF-PHM-0012 / BP 23 no. ...">
    <label for="rNotes">Catatan</label><input id="rNotes">
    <div class="diff-box" id="rCalc"></div></div>`, 'Kirim ke PJ', async () => {
    await api('fin_save_ar_receipt', { p_invoice_id: i.invoice_id, p_bank_id: Number($('rBank').value), p_receipt_date: $('rDate').value,
      p_cash_amount: parseNum($('rCash').value), p_pph_amount: i.pph_mode === 'NONE' ? 0 : parseNum($('rPph').value), p_ref_no: fv('rRef') || null, p_notes: fv('rNotes') || null });
    toast('Penerimaan tersimpan, menunggu persetujuan PJ');
  });
  const calc = () => {
    const t = parseNum($('rCash').value) + (i.pph_mode === 'NONE' ? 0 : parseNum($('rPph').value));
    $('rCalc').innerHTML = `Mengurangi piutang: <b>${rp(t)}</b> dari sisa ${rp(left)}<br>Sisa setelah ini: <b class="${t > left ? 'overdue' : ''}">${rp(left - t)}</b>`;
  };
  $('rWrap').addEventListener('input', calc); calc();
}

function arView(i) {
  const lines = i.lines.map((l) => `<tr><td>${l.sms_number ? `<span class="code-chip">${esc(l.sms_number)}</span> ` : ''}${esc(l.description)}</td><td class="num">${rp(l.amount)}</td></tr>`).join('');
  const base = num(i.dpp) - num(i.retention_amount);
  const rc = i.receipts.length ? i.receipts.map((r) => `<tr><td>${tgl(r.receipt_date)} · ${esc(r.bank_label)}${r.ref_no ? `<div class="small muted">${esc(r.ref_no)}</div>` : ''}</td>
      <td class="num">${rp(r.cash_amount)}${num(r.pph_amount) ? `<div class="small muted">+ PPh ${rp(r.pph_amount)}</div>` : ''}</td>
      <td>${r.status === 'APPROVED' ? `<span class="badge ok">Disetujui</span><div class="small muted">${esc(r.approved_by || '')}</div>` : r.status === 'PLANNED' ? '<span class="badge warn">Menunggu PJ</span>' : `<span class="badge">Ditolak</span><div class="small overdue">${esc(r.reject_reason || '')}</div>`}</td></tr>`).join('')
    : '<tr><td colspan="3" class="empty">Belum ada penerimaan</td></tr>';
  openCash(i.invoice_no, `${i.project_code} · ${i.client_name || ''} · ${tgl(i.invoice_date)} s/d ${tgl(i.due_date)} · ${(AR_ST[i.status] || [, i.status])[1]}`, `
    <p>${esc(i.description)}</p>
    <div class="scroll"><table class="rpt"><tr><th>Uraian</th><th class="num">Nilai</th></tr>${lines}
      <tr class="sub"><td>${i.kind === 'RETENTION' ? 'Nilai pencairan retensi' : 'DPP'}</td><td class="num">${rp(i.dpp)}</td></tr>
      ${num(i.retention_amount) ? `<tr><td class="ind">Retensi ditahan ${num(i.retention_pct)}%</td><td class="num">(${rp(i.retention_amount)})</td></tr>` : ''}
      ${i.ppn_mode !== 'NONE' ? `<tr><td class="ind">PPN ${num(i.ppn_rate)}% · ${esc(PPN_LABEL[i.ppn_mode])}</td><td class="num">${i.ppn_mode === 'COLLECT' ? '' : '('}${rp(i.ppn_amount)}${i.ppn_mode === 'COLLECT' ? '' : ')'}</td></tr>` : ''}
      <tr class="total"><td>Total piutang</td><td class="num">${rp(i.receivable_amount)}</td></tr>
      ${num(i.pph_amount) ? `<tr><td class="ind">${esc(PPH_LABEL[i.pph_mode])} ${num(i.pph_rate)}% (dipotong klien)</td><td class="num">(${rp(i.pph_amount)})</td></tr>` : ''}
      <tr><td>Perkiraan uang masuk</td><td class="num">${rp(i.expected_cash)}</td></tr></table></div>
    ${i.ppn_mode === 'WAPU' ? '<p class="small muted">PPN dipungut dan disetor langsung oleh klien (WAPU), jadi tidak ikut ditagih dan tidak dijurnal. Dasar PPN = ' + rp(base) + '.</p>' : ''}
    <div class="row2"><div><label for="vFaktur">No. faktur pajak</label><input id="vFaktur" value="${esc(i.faktur_no || '')}" ${hasPic('fin-ar') && i.status !== 'REJECTED' ? '' : 'disabled'}></div><div></div></div>
    <h3 style="margin-top:16px">Penerimaan</h3>
    <div class="scroll"><table class="rpt"><tr><th>Tanggal · rekening</th><th class="num">Diterima</th><th>Status</th></tr>${rc}</table></div>
    <p class="small muted">Dibuat ${esc(i.created_by || '')}${i.approved_by ? ` · ${i.status === 'REJECTED' ? 'ditolak' : 'disetujui'} ${esc(i.approved_by)}` : ''}</p>`,
  hasPic('fin-ar') && i.status !== 'REJECTED' ? 'Simpan no. faktur' : null, async () => {
    await api('fin_set_ar_faktur', { p_invoice_id: i.invoice_id, p_faktur_no: fv('vFaktur') || null }); toast('No. faktur tersimpan');
  });
}

$('newArBtn').addEventListener('click', () => cache.ar && arForm('PROGRESS'));
$('newRetBtn').addEventListener('click', () => cache.ar && arForm('RETENTION'));
$('page-ar').addEventListener('click', async (ev) => {
  const d = cache.ar; if (!d) return;
  const t = (attr) => ev.target.closest(`[${attr}]`);
  const inv = (id) => d.invoices.find((x) => String(x.invoice_id) === String(id));
  let el;
  if ((el = t('data-ar-view'))) { ev.preventDefault(); arView(inv(el.dataset.arView)); }
  else if ((el = t('data-ar-edit'))) { const i = inv(el.dataset.arEdit); arForm(i.kind, i); }
  else if ((el = t('data-ar-sms'))) arForm('PROGRESS', null, el.dataset.arSms);
  else if ((el = t('data-ar-receive'))) arReceiveForm(inv(el.dataset.arReceive));
  else if ((el = t('data-ar-approve'))) {
    const i = inv(el.dataset.arApprove);
    if (!confirm(`Setujui ${i.invoice_no} senilai ${rp(i.receivable_amount)} ke ${i.client_name || i.project_code}? Jurnal pendapatan & piutang langsung terposting.`)) return;
    el.disabled = true;
    try { await api('fin_decide_ar_invoice', { p_invoice_id: i.invoice_id, p_approve: true, p_reason: null }); toast(`${i.invoice_no} disetujui dan terposting`); loadAR(); }
    catch (e) { toast(e.message, true); el.disabled = false; }
  } else if ((el = t('data-ar-reject'))) {
    const id = Number(el.dataset.arReject);
    openCash('Tolak Invoice Klien', 'SMS di invoice ini akan dilepas dan bisa ditagih ulang.', '<label for="cReason">Alasan penolakan</label><input id="cReason" required>', 'Tolak', async () => {
      await api('fin_decide_ar_invoice', { p_invoice_id: id, p_approve: false, p_reason: fv('cReason') }); toast('Invoice ditolak');
    });
  } else if ((el = t('data-rc-approve'))) {
    el.disabled = true;
    try { await api('fin_decide_ar_receipt', { p_receipt_id: Number(el.dataset.rcApprove), p_approve: true, p_reason: null }); toast('Penerimaan disetujui dan terposting'); loadAR(); }
    catch (e) { toast(e.message, true); el.disabled = false; }
  } else if ((el = t('data-rc-reject'))) {
    const id = Number(el.dataset.rcReject);
    openCash('Tolak Penerimaan', '', '<label for="cReason">Alasan penolakan</label><input id="cReason" required>', 'Tolak', async () => {
      await api('fin_decide_ar_receipt', { p_receipt_id: id, p_approve: false, p_reason: fv('cReason') }); toast('Penerimaan ditolak');
    });
  }
});

// ---------- payroll (Fusion4) ----------
const PR_KIND = { THP: 'Gaji bersih (THP)', BPJS: 'Setoran BPJS', PPH21: 'Setoran PPh 21' };
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
let prSel = null;
async function loadPayroll() {
  try {
    const [y, m] = prSel ? prSel.split('-').map(Number) : [null, null];
    renderPayroll(await api('fin_payroll_overview', { p_year: y, p_month: m }));
  } catch (e) { toast(e.message, true); }
}
function renderPayroll(d) {
  cache.payroll = d;
  if (!d || !d.year) {
    $('prPeriod').innerHTML = ''; $('prKpis').innerHTML = '';
    $('prJournalCard').innerHTML = '<p class="muted">Belum ada payroll yang diproses di Fusion4.</p>';
    return;
  }
  prSel = `${d.year}-${d.month}`;
  const jst = { POSTED: ['ok', 'Terposting'], DRAFT: ['warn', 'Draft, menunggu PJ'], VOID: ['', 'Void'] };
  $('prPeriod').innerHTML = d.periods.map((p) => opt(`${p.year}-${p.month}`, `${BULAN[p.month - 1]} ${p.year} · ${p.employees} karyawan${p.journal_status ? ' · ' + (jst[p.journal_status] || ['', p.journal_status])[1] : ''}`, `${p.year}-${p.month}` === prSel)).join('');
  const t = d.totals;
  const kpi = (label, val, sub, alert) => `<div class="kpi${alert ? ' alert' : ''}"><div class="k-label">${esc(label)}</div><div class="k-val">${esc(val)}</div><div class="k-sub">${esc(sub)}</div></div>`;
  $('prKpis').innerHTML =
    kpi('Gaji bruto', rpShort(t.bruto), `${t.employees} karyawan`) +
    kpi('BPJS perusahaan', rpShort(t.bpjs_perusahaan), 'Beban perusahaan, di luar bruto') +
    kpi('PPh 21', rpShort(t.pph21), 'Dipotong dari gaji') +
    kpi('Gaji bersih (THP)', rpShort(t.thp), t.processed_at ? 'Diproses ' + tgl(t.processed_at) : '') +
    kpi('Total biaya perusahaan', rpShort(num(t.bruto) + num(t.bpjs_perusahaan) + num(t.kompensasi)), num(t.kompensasi) ? `termasuk kompensasi PKWT ${rpShort(t.kompensasi)}` : 'bruto + BPJS perusahaan');
  const j = d.journal, canPr = hasPic('fin-pr');
  const [jc, jl] = j ? jst[j.status] || ['', j.status] : ['', 'Belum dibuat'];
  const btn = canPr ? `<button type="button" class="btn ${j ? 'ghost' : 'primary'}" id="prJournalBtn">${j ? 'Perbarui jurnal' : 'Buat jurnal'}</button>` : '';
  $('prJournalCard').innerHTML = `<div class="card-head"><div><h2>Jurnal ${BULAN[d.month - 1]} ${d.year}</h2>
      <p>${j ? `${esc(j.journal_no || 'JV draft #' + j.journal_id)} · dibuat/diperbarui ${esc(j.journaled_by || '')} ${j.journaled_at ? tgl(j.journaled_at) : ''}` : 'Cek alokasi proyek di bawah, lalu buat jurnal. PJ memposting di menu Jurnal.'}</p></div>
      <div class="row-gap"><span class="badge ${jc}">${esc(jl)}</span>${btn}</div></div>
    ${j && j.adjust_draft ? '<div class="rpt-note">Ada jurnal penyesuaian (DRAFT) karena payroll atau alokasi berubah setelah jurnal diposting. Minta PJ memposting penyesuaiannya di menu Jurnal.</div>' : ''}
    ${num(t.other_deduction) ? `<div class="rpt-note">Ada potongan gaji di luar BPJS & PPh 21 (${rp(t.other_deduction)}). Jurnal belum bisa dibuat untuk periode ini.</div>` : ''}
    <p class="small muted">Payroll diproses ulang di Fusion4 atau alokasi diubah? Tekan "Perbarui jurnal": jurnal DRAFT diganti, jurnal yang sudah POSTED dibuatkan penyesuaian sebesar selisihnya.</p>`;
  $('prProjTable').innerHTML = '<tr><th>Proyek</th><th>Jenis</th><th class="num">Karyawan</th><th class="num">Biaya</th></tr>' +
    (d.byProject.length ? d.byProject.map((p) => `<tr><td><span class="code-chip">${esc(p.code || '-')}</span> ${esc(p.name || 'Tanpa proyek')}</td><td>${p.type === 'CLIENT' ? '<span class="badge info">Klien · 5-1300</span>' : '<span class="badge">Internal · 6-1000</span>'}</td><td class="num">${esc(p.employees)}</td><td class="num">${rp(p.cost)}</td></tr>`).join('') : emptyRow(4, 'Tidak ada data'));
  const td = d.lines.reduce((a, l) => a + num(l.debit), 0), tc = d.lines.reduce((a, l) => a + num(l.credit), 0);
  $('prLines').innerHTML = '<tr><th>Akun</th><th>Proyek</th><th class="num">Debit</th><th class="num">Kredit</th></tr>' +
    d.lines.map((l) => `<tr><td>${esc(l.account)} · ${esc(l.account_name || '')}</td><td>${esc(l.project_code || '-')}</td><td class="num">${num(l.debit) ? rp(l.debit) : ''}</td><td class="num">${num(l.credit) ? rp(l.credit) : ''}</td></tr>`).join('') +
    `<tr class="total"><td colspan="2"><b>Total</b></td><td class="num"><b>${rp(td)}</b></td><td class="num"><b>${rp(tc)}</b></td></tr>`;
  const posted = j && j.status === 'POSTED';
  $('prOwed').innerHTML = '<tr><th>Kewajiban</th><th class="num">Hutang</th><th class="num">Sudah dibayar</th><th class="num">Menunggu APY</th><th class="num">Sisa</th><th></th></tr>' +
    Object.keys(PR_KIND).map((k) => {
      const o = d.owed[k] || {}, left = num(o.owed) - num(o.paid) - num(o.pending);
      return `<tr><td>${esc(PR_KIND[k])}</td><td class="num">${rp(o.owed)}</td><td class="num">${rp(o.paid)}</td><td class="num">${num(o.pending) ? rp(o.pending) : '-'}</td>
        <td class="num ${left > 0 ? '' : 'muted'}">${rp(left)}</td>
        <td>${canPr && posted && left > 0.004 ? `<button type="button" class="btn primary small" data-pr-pay="${k}">Bayar</button>` : ''}</td></tr>`;
    }).join('');
  const apy = hasAuthor('APY');
  $('prPayTable').innerHTML = d.payments.length ? '<tr><th>Tanggal</th><th>Jenis</th><th>Rekening</th><th class="num">Nilai</th><th>Status</th><th></th></tr>' +
    d.payments.map((p) => `<tr><td>${tgl(p.pay_date)}</td><td>${esc(PR_KIND[p.kind])}${p.ref_no ? `<div class="small muted">${esc(p.ref_no)}</div>` : ''}</td><td>${esc(p.bank_label)}</td><td class="num">${rp(p.amount)}</td>
      <td>${p.status === 'APPROVED' ? `<span class="badge ok">Disetujui</span><div class="small muted">${esc(p.approved_by || '')}</div>` : p.status === 'PLANNED' ? `<span class="badge warn">Menunggu APY</span><div class="small muted">oleh ${esc(p.requested_by || '')}</div>` : `<span class="badge">Ditolak</span><div class="small overdue">${esc(p.reject_reason || '')}</div>`}</td>
      <td><div class="row-gap" style="flex-wrap:nowrap">${p.status === 'PLANNED' && apy ? `<button type="button" class="btn primary small" data-prp-approve="${p.payment_id}">Setujui</button><button type="button" class="btn ghost small" data-prp-reject="${p.payment_id}">Tolak</button>` : p.status === 'APPROVED' ? voucherBtn('payroll_payment', p.payment_id) : ''}</div></td></tr>`).join('') : '';
  $('prEmpCard').hidden = !d.detail;
  renderPrEmp();
}
function renderPrEmp() {
  const d = cache.payroll; if (!d || !d.detail) return;
  const q = $('prSearch').value.trim().toLowerCase();
  const rows = d.employees.filter((e) => !q || `${e.nama} ${e.divisi} ${e.departemen}`.toLowerCase().includes(q));
  $('prEmpTable').innerHTML = '<tr><th>Karyawan</th><th>Divisi / departemen</th><th class="num">Bruto</th><th class="num">BPJS perusahaan</th><th>Alokasi proyek</th><th></th></tr>' +
    (rows.length ? rows.map((e) => `<tr><td><b>${esc(e.nama)}</b><div class="small muted">${esc(e.kontrak || '')}</div></td><td>${esc(e.divisi)}<div class="small muted">${esc(e.departemen || '')}</div></td>
      <td class="num">${rp(e.bruto)}</td><td class="num">${rp(e.bpjs_perusahaan)}</td>
      <td>${e.alloc.length ? e.alloc.map((a) => `<span class="code-chip">${esc(a.code)}</span> ${num(a.pct)}%`).join(' · ') : `<span class="code-chip">${esc(e.default_project || '—')}</span> <span class="small muted">100% default</span>`}</td>
      <td>${hasPic('fin-pr') ? `<button type="button" class="btn ghost small" data-pr-alloc="${e.karyawan_id}">Atur</button>` : ''}</td></tr>`).join('') : emptyRow(6, 'Tidak ada karyawan'));
}
$('prSearch').addEventListener('input', renderPrEmp);
$('prPeriod').addEventListener('change', () => { prSel = $('prPeriod').value; loadPayroll(); });

function prAllocForm(e) {
  const d = cache.payroll;
  const projOpts = (sel) => d.projects.map((p) => opt(p.project_id, `${p.code} · ${p.name}${p.type === 'CLIENT' ? ' (klien)' : ''}`, p.project_id === sel)).join('');
  const row = (a = {}) => `<div class="doc-up pr-al" style="grid-template-columns:minmax(0,2fr) 110px auto"><select class="pa-proj">${projOpts(a.project_id)}</select>
    <input class="pa-pct" inputmode="decimal" placeholder="%" value="${a.pct ? num(a.pct) : ''}"><button type="button" class="btn ghost small pa-del" aria-label="Hapus">✕</button></div>`;
  openCash(`Alokasi · ${e.nama}`, `${e.divisi} · bruto ${rp(e.bruto)}. Default: 100% ke proyek ${e.default_project || '-'}. Total harus 100%.`, `<div id="paWrap">
    <div id="paRows">${(e.alloc.length ? e.alloc : [{}]).map(row).join('')}</div>
    <div class="row-gap" style="margin-top:8px"><button type="button" class="btn ghost small" id="paAdd">+ Proyek</button><button type="button" class="btn ghost small" id="paReset">Kembali ke default divisi</button></div>
    <div class="diff-box" id="paSum"></div></div>`, 'Simpan alokasi', async () => {
    const allocs = [...document.querySelectorAll('#paRows .pr-al')].map((r) => ({ project_id: r.querySelector('.pa-proj').value, pct: Number(r.querySelector('.pa-pct').value.replace(',', '.')) || 0 }));
    await api('fin_save_payroll_alloc', { p_year: d.year, p_month: d.month, p_karyawan_id: e.karyawan_id, p_allocs: allocs });
    toast(`Alokasi ${e.nama} tersimpan. Tekan "${d.journal ? 'Perbarui' : 'Buat'} jurnal" supaya jurnalnya ikut berubah.`);
  });
  const sum = () => {
    const s = [...document.querySelectorAll('#paRows .pa-pct')].reduce((a, x) => a + (Number(x.value.replace(',', '.')) || 0), 0);
    $('paSum').innerHTML = `Total alokasi: <b class="${Math.abs(s - 100) > 0.001 ? 'overdue' : 'rpt-ok'}">${s.toLocaleString('id-ID')}%</b>`;
  };
  $('paWrap').addEventListener('input', sum);
  $('paAdd').addEventListener('click', () => { $('paRows').insertAdjacentHTML('beforeend', row()); sum(); });
  $('paRows').addEventListener('click', (ev) => { const b = ev.target.closest('.pa-del'); if (b) { b.closest('.pr-al').remove(); sum(); } });
  $('paReset').addEventListener('click', async () => {
    try { await api('fin_save_payroll_alloc', { p_year: d.year, p_month: d.month, p_karyawan_id: e.karyawan_id, p_allocs: [] }); $('cashDialog').close(); toast('Alokasi kembali ke default divisi'); loadPayroll(); }
    catch (err) { $('cashMsg').textContent = err.message; }
  });
  sum();
}

function prPayForm(kind) {
  const d = cache.payroll, o = d.owed[kind];
  if (!d.banks.length) { toast('Belum ada rekening bank aktif. Tambahkan di menu Bank.', true); return; }
  const left = Math.round((num(o.owed) - num(o.paid) - num(o.pending)) * 100) / 100;
  openCash(`${PR_KIND[kind]} · ${BULAN[d.month - 1]} ${d.year}`, `Sisa ${rp(left)}. Disetujui APY, lalu jurnal bank terposting.`, `
    <div class="row2"><div><label for="ppBank">Dari rekening</label><select id="ppBank">${d.banks.map((b) => opt(b.bank_id, b.label)).join('')}</select></div>
      <div><label for="ppDate">Tanggal bayar</label><input type="date" id="ppDate" value="${today()}" max="${today()}" required></div></div>
    <label for="ppAmt">Nilai (Rp)</label><input id="ppAmt" inputmode="decimal" value="${left.toLocaleString('id-ID')}" required>
    <label for="ppRef">No. referensi (transfer / NTPN / kode billing)</label><input id="ppRef">`, 'Kirim ke APY', async () => {
    await api('fin_save_payroll_payment', { p_year: d.year, p_month: d.month, p_kind: kind, p_bank_id: Number($('ppBank').value), p_pay_date: $('ppDate').value, p_amount: parseNum($('ppAmt').value), p_ref_no: fv('ppRef') || null });
    toast('Pembayaran tersimpan, menunggu persetujuan APY');
  });
}

$('page-payroll').addEventListener('click', async (ev) => {
  const d = cache.payroll; if (!d) return;
  const t = (attr) => ev.target.closest(`[${attr}]`);
  let el;
  if (ev.target.closest('#prJournalBtn')) {
    const b = $('prJournalBtn'); b.disabled = true;
    try {
      const r = await api('fin_payroll_journal', { p_year: d.year, p_month: d.month });
      toast(r.status === 'POSTED' ? (r.adjust_draft ? 'Jurnal sudah POSTED; jurnal penyesuaian dibuat, minta PJ memposting.' : 'Jurnal sudah POSTED dan tidak ada perubahan.') : 'Jurnal payroll (DRAFT) siap diposting PJ di menu Jurnal');
      loadPayroll();
    } catch (e) { toast(e.message, true); b.disabled = false; }
  } else if ((el = t('data-pr-alloc'))) prAllocForm(d.employees.find((e) => String(e.karyawan_id) === el.dataset.prAlloc));
  else if ((el = t('data-pr-pay'))) prPayForm(el.dataset.prPay);
  else if ((el = t('data-prp-approve'))) {
    const p = d.payments.find((x) => String(x.payment_id) === el.dataset.prpApprove);
    if (!confirm(`Setujui ${PR_KIND[p.kind].toLowerCase()} ${rp(p.amount)} dari ${p.bank_label}? Jurnal langsung terposting.`)) return;
    el.disabled = true;
    try { await api('fin_decide_payroll_payment', { p_payment_id: p.payment_id, p_approve: true, p_reason: null }); toast('Pembayaran disetujui dan terposting'); loadPayroll(); }
    catch (e) { toast(e.message, true); el.disabled = false; }
  } else if ((el = t('data-prp-reject'))) {
    const id = Number(el.dataset.prpReject);
    openCash('Tolak Pembayaran', '', '<label for="cReason">Alasan penolakan</label><input id="cReason" required>', 'Tolak', async () => {
      await api('fin_decide_payroll_payment', { p_payment_id: id, p_approve: false, p_reason: fv('cReason') }); toast('Pembayaran ditolak');
    });
  }
});

// ---------- rekap pajak ----------
const TAX_SRC = { AR_INVOICE: 'Invoice klien', ASSET_DISPOSAL: 'Jual aset', VENDOR_INVOICE: 'Invoice vendor', CASH_EXPENSE: 'Nota kas', CASH_DIRECT: 'Pengeluaran langsung' };
async function loadPajak() {
  if (!$('taxPeriod').value) { const d = new Date(); d.setMonth(d.getMonth() - 1); $('taxPeriod').value = d.toISOString().slice(0, 7); }
  const [y, m] = $('taxPeriod').value.split('-').map(Number);
  try { renderPajak(await api('fin_tax_report', { p_year: y, p_month: m })); } catch (e) { toast(e.message, true); }
}
function renderPajak(d) {
  cache.pajak = d;
  const sum = (arr, k) => arr.reduce((t, x) => t + num(x[k]), 0);
  const out = d.ppn.filter((x) => x.direction === 'OUT'), inn = d.ppn.filter((x) => x.direction === 'IN'), wapu = d.ppn.filter((x) => x.direction === 'WAPU');
  const ppnOut = sum(out, 'ppn'), ppnIn = sum(inn, 'ppn'), diff = ppnOut - ppnIn;
  const noFaktur = d.ppn.filter((x) => !x.faktur_date || !x.faktur_no).length;
  const pph23 = sum(d.pph23_withheld, 'pph'), p21 = d.pph21;
  const kpi = (label, val, sub, alert) => `<div class="kpi${alert ? ' alert' : ''}"><div class="k-label">${esc(label)}</div><div class="k-val">${esc(val)}</div><div class="k-sub">${esc(sub)}</div></div>`;
  $('taxKpis').innerHTML =
    kpi('PPN Keluaran', rpShort(ppnOut), `${out.length} faktur`) +
    kpi('PPN Masukan', rpShort(ppnIn), `${inn.length} faktur`) +
    kpi(diff >= 0 ? 'PPN kurang bayar' : 'PPN lebih bayar', rpShort(Math.abs(diff)), diff >= 0 ? 'Keluaran − Masukan, perlu disetor' : 'Bisa dikompensasi ke masa berikutnya', diff > 0) +
    kpi('PPh 21', rpShort(p21.amount), p21.payroll_exists ? `${rpShort(p21.paid)} sudah disetor` : 'Belum ada payroll', p21.payroll_exists && num(p21.amount) - num(p21.paid) > 0.004) +
    kpi('PPh 23 dipotong BIMA', rpShort(pph23), `${d.pph23_withheld.length} transaksi`);
  $('taxNote').innerHTML = noFaktur ? `<div class="rpt-note">${noFaktur} dokumen PPN belum lengkap nomor / tanggal fakturnya. Masanya sementara dihitung dari tanggal transaksi; klik <b>Isi faktur</b> untuk melengkapi.</div>` : '';
  const ppnTable = (rows, showProj) => '<tr><th>Tanggal faktur</th><th>No. faktur</th><th>Dokumen</th><th>Lawan transaksi</th><th class="num">DPP</th><th class="num">PPN</th><th></th></tr>' +
    (rows.length ? rows.map((x) => `<tr><td>${x.faktur_date ? tgl(x.faktur_date) : `<span class="overdue small">belum diisi</span><div class="small muted">trx ${tgl(x.trx_date)}</div>`}</td>
      <td>${x.faktur_no ? `<span class="code-chip">${esc(x.faktur_no)}</span>` : '<span class="overdue small">belum diisi</span>'}</td>
      <td>${esc(x.doc_no)}<div class="small muted">${esc(TAX_SRC[x.source] || x.source)}${showProj && x.project_code ? ' · ' + esc(x.project_code) : ''}</div></td>
      <td>${esc(x.counterparty || '-')}${x.npwp ? `<div class="small muted">NPWP ${esc(x.npwp)}</div>` : ''}</td>
      <td class="num">${rp(x.dpp)}</td><td class="num"><b>${rp(x.ppn)}</b></td>
      <td><button type="button" class="btn ghost small" data-tax-faktur="${esc(x.source)}:${esc(x.ref_id)}">${x.faktur_no && x.faktur_date ? 'Ubah' : 'Isi faktur'}</button></td></tr>`).join('')
      + `<tr class="total"><td colspan="4"><b>Total</b></td><td class="num"><b>${rp(sum(rows, 'dpp'))}</b></td><td class="num"><b>${rp(sum(rows, 'ppn'))}</b></td><td></td></tr>`
      : emptyRow(7, 'Tidak ada faktur di masa ini'));
  $('taxOut').innerHTML = ppnTable(out, true);
  $('taxIn').innerHTML = ppnTable(inn, true);
  $('taxWapu').innerHTML = ppnTable(wapu, true);
  $('taxPph21').innerHTML = p21.payroll_exists
    ? `<div class="diff-box" style="margin:0">Payroll ${p21.employees} karyawan · bruto ${rp(p21.bruto)}<br>PPh 21 masa ini: <b>${rp(p21.amount)}</b>
        <br>Sudah disetor (disetujui APY): <b>${rp(p21.paid)}</b>${num(p21.pending) ? ` · menunggu APY ${rp(p21.pending)}` : ''}
        <br>Sisa belum disetor: <b class="${num(p21.amount) - num(p21.paid) > 0.004 ? 'overdue' : 'rpt-ok'}">${rp(num(p21.amount) - num(p21.paid))}</b>
        <br><span class="small muted">Jurnal payroll: ${esc(p21.journal_status || 'belum dibuat')}. Setoran dicatat di menu Payroll → Bayar (PPh 21).</span></div>`
    : '<p class="muted">Belum ada payroll Fusion4 untuk masa ini.</p>';
  const bal = d.balances || {};
  $('taxBal').innerHTML = '<tr><th>Akun</th><th class="num">Saldo</th><th>Artinya</th></tr>' +
    [['2-1500', 'PPN Keluaran yang belum dikompensasi / disetor'], ['1-1400', 'PPN Masukan yang belum dikreditkan'], ['2-1400', 'PPh 21 belum disetor'], ['2-1410', 'PPh 23 dipotong belum disetor'], ['1-1450', 'PPh 23 dibayar dimuka (kredit pajak)']]
      .filter(([c]) => bal[c]).map(([c, t]) => { const b = num(bal[c].balance), v = c.startsWith('2-') ? -b : b; return `<tr><td>${esc(c)} · ${esc(bal[c].name)}</td><td class="num">${rp(v)}</td><td class="small muted">${esc(t)}</td></tr>`; }).join('');
  $('taxPph23').innerHTML = '<tr><th>Tanggal</th><th>Dokumen</th><th>Vendor</th><th class="num">DPP</th><th class="num">PPh 23</th></tr>' +
    (d.pph23_withheld.length ? d.pph23_withheld.map((x) => `<tr><td>${tgl(x.trx_date)}</td><td>${esc(x.doc_no)}<div class="small muted">${esc(TAX_SRC[x.source] || x.source)}</div></td><td>${esc(x.counterparty || '-')}${x.npwp ? `<div class="small muted">NPWP ${esc(x.npwp)}</div>` : ''}</td><td class="num">${rp(x.dpp)}</td><td class="num"><b>${rp(x.pph)}</b></td></tr>`).join('')
      + `<tr class="total"><td colspan="3"><b>Total</b></td><td class="num"><b>${rp(sum(d.pph23_withheld, 'dpp'))}</b></td><td class="num"><b>${rp(pph23)}</b></td></tr>` : emptyRow(5, 'Tidak ada PPh 23 dipotong di masa ini'));
  $('taxClient').innerHTML = '<tr><th>Tanggal terima</th><th>Invoice</th><th>Klien</th><th>Jenis</th><th class="num">Dasar</th><th class="num">PPh</th></tr>' +
    (d.pph_by_client.length ? d.pph_by_client.map((x) => `<tr><td>${tgl(x.receipt_date)}</td><td>${esc(x.invoice_no)}<div class="small muted">${esc(x.ref_no || '')}</div></td><td>${esc(x.client || '-')} <span class="code-chip">${esc(x.project_code || '')}</span></td>
      <td>${x.pph_mode === 'PPH4_2' ? 'PPh 4(2) final' : 'PPh 23'} ${num(x.pph_rate)}%</td><td class="num">${rp(x.base)}</td><td class="num"><b>${rp(x.pph)}</b></td></tr>`).join('')
      : emptyRow(6, 'Tidak ada PPh dipotong klien di masa ini'));
  $('taxBankCard').hidden = !d.bank_interest_tax.length;
  $('taxBank').innerHTML = '<tr><th>Tanggal</th><th>Rekening</th><th>Referensi</th><th class="num">PPh final</th></tr>' +
    d.bank_interest_tax.map((x) => `<tr><td>${tgl(x.txn_date)}</td><td>${esc(x.bank)}</td><td>${esc(x.ref_no || '-')}</td><td class="num">${rp(x.amount)}</td></tr>`).join('');
}
$('taxPeriod').addEventListener('change', loadPajak);
$('page-pajak').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-tax-faktur]'); if (!b) return;
  const [src, id] = b.dataset.taxFaktur.split(':');
  const x = cache.pajak.ppn.find((r) => r.source === src && String(r.ref_id) === id);
  openCash(`Faktur Pajak · ${x.doc_no}`, `${TAX_SRC[src]} · ${x.counterparty || ''} · PPN ${rp(x.ppn)}. Masa PPN mengikuti tanggal faktur.`, `
    <div class="row2"><div><label for="fkNo">No. faktur pajak</label><input id="fkNo" value="${esc(x.faktur_no || '')}" placeholder="mis. 010.000-26.12345678"></div>
      <div><label for="fkDate">Tanggal faktur</label><input type="date" id="fkDate" value="${esc(x.faktur_date || '')}"></div></div>`, 'Simpan faktur', async () => {
    await api('fin_set_faktur', { p_source: src, p_ref_id: Number(id), p_faktur_no: fv('fkNo') || null, p_faktur_date: $('fkDate').value || null });
    toast('Faktur tersimpan');
  });
});
$('taxExport').addEventListener('click', async () => {
  const d = cache.pajak; if (!d) { toast('Tampilkan rekap dulu.', true); return; }
  try {
    const XLSX = await loadXlsx();
    const wb = XLSX.utils.book_new();
    const masa = `${String(d.month).padStart(2, '0')}/${d.year}`;
    const add = (name, header, rows) => {
      const ws = XLSX.utils.aoa_to_sheet([[`SmartFin · ${name} · Masa ${masa}`], [], header, ...rows]);
      ws['!cols'] = header.map((h) => ({ wch: Math.max(12, h.length + 4) }));
      const range = XLSX.utils.decode_range(ws['!ref']);
      for (let R = range.s.r; R <= range.e.r; ++R) for (let C = range.s.c; C <= range.e.c; ++C) {
        const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })]; if (cell && cell.t === 'n') cell.z = '#,##0';
      }
      XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
    };
    const ppnRows = (dir) => d.ppn.filter((x) => x.direction === dir).map((x) => [x.faktur_date || '', x.faktur_no || '', x.doc_no, TAX_SRC[x.source] || x.source, x.counterparty || '', x.npwp || '', x.project_code || '', num(x.dpp), num(x.ppn), x.trx_date]);
    const ppnHead = ['Tanggal faktur', 'No. faktur', 'Dokumen', 'Sumber', 'Lawan transaksi', 'NPWP', 'Proyek', 'DPP', 'PPN', 'Tanggal transaksi'];
    const sum = (dir) => d.ppn.filter((x) => x.direction === dir).reduce((t, x) => t + num(x.ppn), 0);
    add('Ringkasan', ['Pos', 'Nilai'], [['PPN Keluaran', sum('OUT')], ['PPN Masukan', sum('IN')], ['PPN kurang (lebih) bayar', sum('OUT') - sum('IN')], ['PPN dipungut klien (WAPU)', sum('WAPU')],
      ['PPh 21', num(d.pph21.amount)], ['PPh 21 sudah disetor', num(d.pph21.paid)], ['PPh 23 dipotong BIMA', d.pph23_withheld.reduce((t, x) => t + num(x.pph), 0)],
      ['PPh 23 dipotong klien', d.pph_by_client.filter((x) => x.pph_mode !== 'PPH4_2').reduce((t, x) => t + num(x.pph), 0)],
      ['PPh 4(2) dipotong klien', d.pph_by_client.filter((x) => x.pph_mode === 'PPH4_2').reduce((t, x) => t + num(x.pph), 0)]]);
    add('PPN Keluaran', ppnHead, ppnRows('OUT'));
    add('PPN Masukan', ppnHead, ppnRows('IN'));
    add('PPN WAPU', ppnHead, ppnRows('WAPU'));
    add('PPh 23 dipotong BIMA', ['Tanggal', 'Dokumen', 'Sumber', 'Vendor', 'NPWP', 'DPP', 'PPh 23'], d.pph23_withheld.map((x) => [x.trx_date, x.doc_no, TAX_SRC[x.source] || x.source, x.counterparty || '', x.npwp || '', num(x.dpp), num(x.pph)]));
    add('PPh dipotong klien', ['Tanggal terima', 'Invoice', 'Klien', 'Proyek', 'Jenis', 'Tarif %', 'Dasar', 'PPh', 'Referensi'], d.pph_by_client.map((x) => [x.receipt_date, x.invoice_no, x.client || '', x.project_code || '', x.pph_mode === 'PPH4_2' ? 'PPh 4(2) final' : 'PPh 23', num(x.pph_rate), num(x.base), num(x.pph), x.ref_no || '']));
    XLSX.writeFile(wb, `SmartFin_Rekap_Pajak_${d.year}-${String(d.month).padStart(2, '0')}.xlsx`);
  } catch (e) { toast(e.message, true); }
});

// ---------- pendanaan ----------
const LOAN_KIND = { MODAL_KERJA: 'Modal kerja', LEASING: 'Leasing', OTHER: 'Lainnya' };
const LOAN_METHOD = { ANNUITY: 'Anuitas', FLAT: 'Flat', INTEREST_ONLY: 'Bunga saja, pokok di akhir', MANUAL: 'Manual (sesuai tagihan)' };
const LOAN_TXN = { OPENING: 'Sisa pokok awal', DRAWDOWN: 'Pencairan', INSTALLMENT: 'Angsuran', FEE: 'Biaya' };
const nextDue = (l) => l.schedule.find((s) => !s.paid && !s.planned);
async function loadDana() {
  try { renderDana(await api('fin_loans')); } catch (e) { toast(e.message, true); }
}
function renderDana(d) {
  cache.dana = d; if (!d) return;
  const k = d.kpi;
  const kpi = (label, val, sub, alert) => `<div class="kpi${alert ? ' alert' : ''}"><div class="k-label">${esc(label)}</div><div class="k-val">${esc(val)}</div><div class="k-sub">${esc(sub)}</div></div>`;
  $('danaKpis').innerHTML =
    kpi('Total sisa pokok', rpShort(k.outstanding), `${d.loans.filter((l) => l.status === 'ACTIVE').length} pinjaman aktif`) +
    kpi('Bank', rpShort(k.bank), 'Modal kerja / kredit bank') +
    kpi('Non-bank', rpShort(k.nonbank), 'Pinjaman pihak lain') +
    kpi('Leasing', rpShort(k.leasing), 'Pembiayaan alat / kendaraan') +
    kpi('Jatuh tempo ≤ 30 hari', rpShort(k.due30), 'Pokok + bunga sesuai jadwal', num(k.due30) > 0) +
    kpi('Bunga dibayar tahun ini', rpShort(k.interestYtd), num(k.pending) ? `${k.pending} menunggu persetujuan` : 'Beban 6-1600', num(k.pending) > 0);
  const f = $('danaFilter').value;
  const rows = d.loans.filter((l) => f === 'ALL' || ['DRAFT', 'ACTIVE'].includes(l.status));
  const st = { DRAFT: ['warn', 'Menunggu PJ'], ACTIVE: ['ok', 'Aktif'], CLOSED: ['', 'Lunas'], REJECTED: ['', 'Ditolak'] };
  const ap = hasPic('fin-ap');
  $('danaTable').innerHTML = '<tr><th>Pemberi pinjaman</th><th>Jenis · proyek</th><th class="num">Plafon / pokok</th><th class="num">Sisa pokok</th><th>Bunga · angsuran berikut</th><th>Status</th><th></th></tr>' +
    (rows.length ? rows.map((l) => {
      const [c, t] = st[l.status] || ['', l.status];
      const pj = hasAuthor('PJ', l.project_code), apy = hasAuthor('APY', l.project_code);
      const nd = nextDue(l);
      const acts = [`<button type="button" class="btn ghost small" data-loan-view="${l.loan_id}">Detail</button>`];
      if (l.status === 'DRAFT') {
        if (ap) acts.push(`<button type="button" class="btn ghost small" data-loan-edit="${l.loan_id}">Ubah</button>`);
        if (pj) acts.push(`<button type="button" class="btn primary small" data-loan-approve="${l.loan_id}">Setujui</button><button type="button" class="btn ghost small" data-loan-reject="${l.loan_id}">Tolak</button>`);
      }
      if (['ACTIVE', 'CLOSED'].includes(l.status) && ap) {
        if (!l.is_existing && num(l.principal) - num(l.outstanding_planned) > 0.004) acts.push(`<button type="button" class="btn ghost small" data-loan-draw="${l.loan_id}">Cairkan</button>`);
        if (l.status === 'ACTIVE') acts.push(`<button type="button" class="btn primary small" data-loan-pay="${l.loan_id}">Bayar angsuran</button>`);
        acts.push(`<button type="button" class="btn ghost small" data-loan-fee="${l.loan_id}">Biaya</button>`);
      }
      const pend = l.txns.filter((x) => x.status === 'PLANNED');
      return `<tr><td><b>${esc(l.lender_name)}</b><div class="small muted">${esc(l.loan_no)} · ${l.lender_type === 'BANK' ? 'Bank' : 'Non-bank'}${l.is_existing ? ' · berjalan' : ''}</div></td>
        <td>${esc(LOAN_KIND[l.kind])}<div class="small muted"><span class="code-chip">${esc(l.project_code)}</span> ${esc(l.project_name)}</div></td>
        <td class="num">${rp(l.principal)}<div class="small muted">${l.is_existing ? 'sisa per ' + tgl(l.start_date) : 'akad ' + tgl(l.start_date)}</div></td>
        <td class="num"><b>${['DRAFT', 'REJECTED'].includes(l.status) ? '-' : rp(l.outstanding)}</b><div class="small muted">${esc(l.account)}</div></td>
        <td>${num(l.interest_rate)}% / th · ${esc(LOAN_METHOD[l.method])}<div class="small ${nd && nd.due_date < today() ? 'overdue' : 'muted'}">${nd ? `Ke-${nd.seq} ${tgl(nd.due_date)} · ${rp(num(nd.principal) + num(nd.interest))}` : l.method === 'MANUAL' ? 'tanpa jadwal' : 'jadwal selesai'}</div></td>
        <td><span class="badge ${c}">${esc(t)}</span>${l.status === 'REJECTED' ? `<div class="small overdue">${esc(l.reject_reason || '')}</div>` : ''}</td>
        <td><div class="row-gap">${acts.join('')}</div></td></tr>`
        + pend.map((x) => {
          const can = x.kind === 'DRAWDOWN' ? pj : apy;
          const amt = x.kind === 'DRAWDOWN' ? rp(x.principal_amount) : rp(num(x.principal_amount) + num(x.interest_amount) + num(x.fee_amount));
          return `<tr><td></td><td colspan="2" class="small">↳ ${esc(LOAN_TXN[x.kind])}${x.schedule_seq ? ' ke-' + x.schedule_seq : ''} ${tgl(x.txn_date)} · ${esc(x.bank_label || x.counter_account || '')}${x.ref_no ? ' · ' + esc(x.ref_no) : ''} <span class="muted">oleh ${esc(x.requested_by || '')}</span></td>
            <td class="num small">${amt}${num(x.interest_amount) ? `<div class="muted">bunga ${rp(x.interest_amount)}</div>` : ''}</td><td></td>
            <td><span class="badge warn">Menunggu ${x.kind === 'DRAWDOWN' ? 'PJ' : 'APY'}</span></td>
            <td><div class="row-gap">${can ? `<button type="button" class="btn primary small" data-ltx-approve="${x.txn_id}">Setujui</button><button type="button" class="btn ghost small" data-ltx-reject="${x.txn_id}">Tolak</button>` : ''}</div></td></tr>`;
        }).join('');
    }).join('') : emptyRow(7, 'Belum ada pinjaman. Klik + Pinjaman untuk mendaftarkan pinjaman yang sudah berjalan atau yang baru.'));
  $('newLoanBtn').hidden = !ap;
}
$('danaFilter').addEventListener('change', () => renderDana(cache.dana));

function loanForm(l) {
  const d = cache.dana;
  openCash(l ? `Ubah Pinjaman · ${l.loan_no}` : 'Pinjaman Baru', 'Daftarkan pinjaman yang sudah berjalan (isi sisa pokok per tanggal cut-off) atau pinjaman baru (isi plafon). Disetujui PJ proyek.', `<div id="lnWrap">
    <div class="row2"><div><label for="lnLender">Pemberi pinjaman</label><input id="lnLender" value="${esc(l ? l.lender_name : '')}" placeholder="mis. Bank Mandiri / PT ABC Finance" required></div>
      <div><label for="lnNo">No. perjanjian</label><input id="lnNo" value="${esc(l ? l.loan_no : '')}" required></div></div>
    <div class="row2"><div><label for="lnType">Jenis pemberi</label><select id="lnType">${opt('BANK', 'Bank', !l || l.lender_type === 'BANK')}${opt('NON_BANK', 'Non-bank (multifinance, perusahaan, perorangan)', l && l.lender_type === 'NON_BANK')}</select></div>
      <div><label for="lnKind">Jenis pinjaman</label><select id="lnKind">${Object.entries(LOAN_KIND).map(([v, t]) => opt(v, t, (l ? l.kind : 'MODAL_KERJA') === v)).join('')}</select></div></div>
    <div class="row2"><div><label for="lnProj">Kode proyek (beban bunga)</label><select id="lnProj">${d.projects.map((p) => opt(p.project_id, `${p.code} · ${p.name}`, l && l.project_id === p.project_id)).join('')}</select></div>
      <div><label for="lnBank">Rekening terkait</label><select id="lnBank"><option value="">—</option>${d.banks.map((b) => opt(b.bank_id, b.label, l && l.bank_id === b.bank_id)).join('')}</select></div></div>
    <label class="rpt-check" style="margin-top:12px"><input type="checkbox" id="lnExist" ${l && l.is_existing ? 'checked' : ''}> Pinjaman sudah berjalan sebelum SmartFin dipakai</label>
    <div class="row2"><div><label for="lnPrin" id="lnPrinLbl">Plafon / pokok (Rp)</label><input id="lnPrin" inputmode="numeric" value="${l ? num(l.principal).toLocaleString('id-ID') : ''}" required></div>
      <div><label for="lnStart" id="lnStartLbl">Tanggal akad</label><input type="date" id="lnStart" value="${l ? l.start_date : today()}" required></div></div>
    <div class="row2"><div><label for="lnRate">Bunga (% per tahun)</label><input id="lnRate" inputmode="decimal" value="${l ? num(l.interest_rate) : ''}"></div>
      <div><label for="lnMethod">Metode angsuran</label><select id="lnMethod">${Object.entries(LOAN_METHOD).map(([v, t]) => opt(v, t, (l ? l.method : 'ANNUITY') === v)).join('')}</select></div></div>
    <div class="row2" id="lnSched"><div><label for="lnTenor" id="lnTenorLbl">Tenor (bulan)</label><input id="lnTenor" inputmode="numeric" value="${l && l.tenor_months ? l.tenor_months : ''}"></div>
      <div><label for="lnFirst">Tanggal angsuran pertama / berikutnya</label><input type="date" id="lnFirst" value="${l && l.first_due_date ? l.first_due_date : ''}"></div></div>
    <label class="rpt-check" style="margin-top:12px"><input type="checkbox" id="lnPph" ${l && l.pph23_interest ? 'checked' : ''}> Potong PPh 23 atas bunga (umumnya untuk pemberi pinjaman non-bank)</label>
    <div class="row2"><div><label for="lnColl">Jaminan</label><input id="lnColl" value="${esc(l && l.collateral || '')}" placeholder="mis. alat berat / tagihan PHM"></div>
      <div><label for="lnNotes">Catatan</label><input id="lnNotes" value="${esc(l && l.notes || '')}"></div></div>
    <div class="diff-box" id="lnCalc"></div></div>`, l ? 'Simpan perubahan' : 'Simpan draft', async () => {
    const manual = $('lnMethod').value === 'MANUAL';
    await api('fin_save_loan', { p_loan_id: l ? l.loan_id : null, p_loan_no: fv('lnNo'), p_lender_name: fv('lnLender'), p_lender_type: $('lnType').value,
      p_kind: $('lnKind').value, p_project_id: $('lnProj').value, p_bank_id: Number($('lnBank').value) || null, p_principal: parseNum($('lnPrin').value),
      p_is_existing: $('lnExist').checked, p_start_date: $('lnStart').value, p_interest_rate: Number(fv('lnRate').replace(',', '.')) || 0,
      p_method: $('lnMethod').value, p_tenor_months: manual ? null : Number(fv('lnTenor')) || null, p_first_due_date: manual ? null : $('lnFirst').value || null,
      p_pph23_interest: $('lnPph').checked, p_collateral: fv('lnColl') || null, p_notes: fv('lnNotes') || null });
    toast('Pinjaman tersimpan sebagai draft, menunggu persetujuan PJ');
  });
  const calc = () => {
    const ex = $('lnExist').checked, manual = $('lnMethod').value === 'MANUAL';
    $('lnPrinLbl').textContent = ex ? 'Sisa pokok per tanggal cut-off (Rp)' : 'Plafon / pokok (Rp)';
    $('lnStartLbl').textContent = ex ? 'Tanggal cut-off' : 'Tanggal akad';
    $('lnTenorLbl').textContent = ex ? 'Sisa tenor (bulan)' : 'Tenor (bulan)';
    $('lnSched').hidden = manual;
    const P = parseNum($('lnPrin').value), r = (Number(fv('lnRate').replace(',', '.')) || 0) / 1200, n = Number(fv('lnTenor')) || 0, m = $('lnMethod').value;
    let first = 0;
    if (!manual && P && n) first = m === 'ANNUITY' ? (r ? P * r / (1 - Math.pow(1 + r, -n)) : P / n) : m === 'FLAT' ? P / n + P * r : P * r;
    const acc = $('lnKind').value === 'LEASING' ? '2-1700 Hutang Leasing' : $('lnType').value === 'BANK' ? '2-1600 Hutang Bank' : '2-1610 Hutang Pinjaman Non-Bank';
    $('lnCalc').innerHTML = `Dicatat di akun <b>${acc}</b>; bunga ke 6-1600 proyek terpilih.`
      + (manual ? '<br>Metode manual: angsuran diisi sesuai tagihan / rekening koran tiap bulan.' : first ? `<br>Perkiraan angsuran ${m === 'INTEREST_ONLY' ? 'bunga per bulan' : 'pertama'}: <b>${rp(Math.round(first))}</b>` : '')
      + (ex ? '<br>Saat disetujui PJ, sisa pokok dijurnal: Dr 3-9000 Ekuitas Saldo Awal / Cr hutang pinjaman.' : '<br>Setelah disetujui, catat pencairan dana lewat tombol Cairkan.');
  };
  $('lnWrap').addEventListener('input', calc); $('lnWrap').addEventListener('change', calc);
  $('lnWrap').addEventListener('focusout', (ev) => { if (ev.target.id === 'lnPrin' && parseNum(ev.target.value)) ev.target.value = parseNum(ev.target.value).toLocaleString('id-ID'); });
  calc();
}

function loanTxnForm(l, kind) {
  const d = cache.dana;
  if (!d.banks.length && kind !== 'DRAWDOWN') { toast('Belum ada rekening bank aktif. Tambahkan di menu Bank.', true); return; }
  const nd = nextDue(l), out = num(l.outstanding_planned);
  const bankSel = (id) => `<select id="${id}">${kind === 'DRAWDOWN' ? '<option value="">— Bukan ke rekening (pakai akun lawan) —</option>' : ''}${d.banks.map((b) => opt(b.bank_id, b.label, b.bank_id === l.bank_id)).join('')}</select>`;
  let body = `<div id="ltWrap"><div class="row2"><div><label for="ltDate">Tanggal</label><input type="date" id="ltDate" value="${today()}" max="${today()}" min="${l.start_date}" required></div>
    <div><label for="ltBank">${kind === 'DRAWDOWN' ? 'Dana masuk ke rekening' : 'Dibayar dari rekening'}</label>${bankSel('ltBank')}</div></div>`;
  if (kind === 'DRAWDOWN') body += `<div id="ltCounterRow"><label for="ltCounter">Akun lawan (kalau dana tidak masuk rekening, mis. leasing langsung dibayar ke vendor)</label>
      <select id="ltCounter"><option value="">—</option>${d.accounts.map((a) => opt(a.code, `${a.code} · ${a.name}`, a.code === '2-1100')).join('')}</select></div>
    <div class="row2"><div><label for="ltPri">Nilai pencairan (Rp)</label><input id="ltPri" inputmode="numeric" value="${Math.max(0, num(l.principal) - out).toLocaleString('id-ID')}" required></div>
      <div><label for="ltFee">Provisi / admin dipotong (Rp)</label><input id="ltFee" inputmode="numeric" value="0"></div></div>`;
  else if (kind === 'INSTALLMENT') body += `<div class="row2"><div><label for="ltSeq">Angsuran ke- (sesuai jadwal)</label><select id="ltSeq"><option value="">Di luar jadwal</option>${l.schedule.filter((s) => !s.paid && !s.planned).map((s) => opt(s.seq, `Ke-${s.seq} · ${tgl(s.due_date)} · ${rp(num(s.principal) + num(s.interest))}`, nd && s.seq === nd.seq)).join('')}</select></div><div></div></div>
    <div class="row2"><div><label for="ltPri">Pokok (Rp)</label><input id="ltPri" inputmode="decimal"></div><div><label for="ltInt">Bunga (Rp)</label><input id="ltInt" inputmode="decimal"></div></div>
    <div class="row2"><div><label for="ltPph">PPh 23 atas bunga (Rp)</label><input id="ltPph" inputmode="decimal" ${l.pph23_interest ? '' : 'value="0"'}></div><div><label for="ltFee">Denda / biaya (Rp)</label><input id="ltFee" inputmode="decimal" value="0"></div></div>`;
  else body += `<label for="ltFee">Biaya (Rp)</label><input id="ltFee" inputmode="numeric" required>`;
  body += `<div class="row2"><div><label for="ltRef">No. referensi</label><input id="ltRef"></div><div><label for="ltNotes">Catatan</label><input id="ltNotes" placeholder="${kind === 'FEE' ? 'mis. provisi perpanjangan, notaris' : ''}"></div></div><div class="diff-box" id="ltCalc"></div></div>`;
  const title = { DRAWDOWN: 'Pencairan', INSTALLMENT: 'Bayar Angsuran', FEE: 'Biaya Pinjaman' }[kind];
  openCash(`${title} · ${l.lender_name} ${l.loan_no}`, `Sisa pokok ${rp(out)}. ${kind === 'DRAWDOWN' ? 'Disetujui PJ' : 'Disetujui APY'}, lalu jurnal langsung terposting ke proyek ${l.project_code}.`, body, 'Kirim untuk persetujuan', async () => {
    const g = (id) => ($(id) ? parseNum($(id).value) : 0);
    await api('fin_save_loan_txn', { p_loan_id: l.loan_id, p_kind: kind, p_txn_date: $('ltDate').value, p_principal: g('ltPri'), p_interest: g('ltInt'),
      p_pph23: g('ltPph'), p_fee: g('ltFee'), p_bank_id: Number($('ltBank').value) || null, p_counter_account: $('ltCounter') ? $('ltCounter').value || null : null,
      p_schedule_seq: $('ltSeq') ? Number($('ltSeq').value) || null : null, p_ref_no: fv('ltRef') || null, p_notes: fv('ltNotes') || null });
    toast('Transaksi pinjaman tersimpan, menunggu persetujuan');
  });
  const fillSeq = () => {
    const s = l.schedule.find((x) => String(x.seq) === $('ltSeq').value);
    if (s) { $('ltPri').value = num(s.principal).toLocaleString('id-ID'); $('ltInt').value = num(s.interest).toLocaleString('id-ID'); }
    if (l.pph23_interest && $('ltPph')) $('ltPph').value = Math.round(parseNum($('ltInt').value) * 0.15).toLocaleString('id-ID');
  };
  const calc = () => {
    const g = (id) => ($(id) ? parseNum($(id).value) : 0);
    if ($('ltCounterRow')) $('ltCounterRow').hidden = !!$('ltBank').value;
    const pri = g('ltPri'), it = g('ltInt'), pph = g('ltPph'), fee = g('ltFee');
    $('ltCalc').innerHTML = kind === 'DRAWDOWN' ? `Hutang bertambah <b>${rp(pri)}</b> · dana diterima ${rp(pri - fee)}${fee ? ` · provisi ${rp(fee)} ke 6-1610` : ''}`
      : kind === 'INSTALLMENT' ? `Keluar dari rekening <b>${rp(pri + it + fee - pph)}</b> (pokok ${rp(pri)} + bunga ${rp(it)}${fee ? ' + biaya ' + rp(fee) : ''}${pph ? ' − PPh 23 ' + rp(pph) + ' disetor terpisah' : ''})<br>Sisa pokok setelah ini: <b class="${pri > out ? 'overdue' : ''}">${rp(out - pri)}</b>`
      : `Beban 6-1610 <b>${rp(fee)}</b>`;
  };
  if ($('ltSeq')) { $('ltSeq').addEventListener('change', () => { fillSeq(); calc(); }); fillSeq(); }
  if ($('ltInt') && l.pph23_interest) $('ltInt').addEventListener('input', () => { $('ltPph').value = Math.round(parseNum($('ltInt').value) * 0.15).toLocaleString('id-ID'); });
  $('ltWrap').addEventListener('input', calc); $('ltWrap').addEventListener('change', calc); calc();
}

function loanView(l) {
  const sched = l.schedule.length ? `<div class="scroll" style="max-height:280px;overflow-y:auto"><table class="rpt"><tr><th>Ke</th><th>Jatuh tempo</th><th class="num">Pokok</th><th class="num">Bunga</th><th class="num">Total</th><th>Status</th></tr>
      ${l.schedule.map((s) => `<tr><td>${s.seq}</td><td>${tgl(s.due_date)}</td><td class="num">${rp(s.principal)}</td><td class="num">${rp(s.interest)}</td><td class="num">${rp(num(s.principal) + num(s.interest))}</td>
        <td>${s.paid ? '<span class="badge ok">Dibayar</span>' : s.planned ? '<span class="badge warn">Menunggu APY</span>' : s.due_date < today() ? '<span class="badge warn">Lewat</span>' : ''}</td></tr>`).join('')}</table></div>`
    : '<p class="muted small">Metode manual, tanpa jadwal.</p>';
  const tx = l.txns.length ? `<div class="scroll"><table class="rpt"><tr><th>Tanggal</th><th>Jenis</th><th class="num">Pokok</th><th class="num">Bunga</th><th class="num">Biaya / PPh</th><th>Status</th></tr>
      ${l.txns.map((x) => `<tr><td>${tgl(x.txn_date)}</td><td>${esc(LOAN_TXN[x.kind])}${x.schedule_seq ? ' ke-' + x.schedule_seq : ''}<div class="small muted">${esc(x.bank_label || x.counter_account || '')}${x.ref_no ? ' · ' + esc(x.ref_no) : ''}</div></td>
        <td class="num">${num(x.principal_amount) ? rp(x.principal_amount) : '-'}</td><td class="num">${num(x.interest_amount) ? rp(x.interest_amount) : '-'}</td>
        <td class="num">${num(x.fee_amount) ? rp(x.fee_amount) : ''}${num(x.pph23_amount) ? `<div class="small muted">PPh ${rp(x.pph23_amount)}</div>` : ''}</td>
        <td>${x.status === 'APPROVED' ? '<span class="badge ok">Disetujui</span>' + (['INSTALLMENT', 'FEE'].includes(x.kind) ? '<div style="margin-top:4px">' + voucherBtn('loan_txn', x.txn_id) + '</div>' : '') : x.status === 'PLANNED' ? '<span class="badge warn">Menunggu</span>' : `<span class="badge">Ditolak</span><div class="small overdue">${esc(x.reject_reason || '')}</div>`}</td></tr>`).join('')}</table></div>`
    : '<p class="muted small">Belum ada transaksi.</p>';
  openCash(`${l.lender_name} · ${l.loan_no}`, `${LOAN_KIND[l.kind]} · proyek ${l.project_code} · ${num(l.interest_rate)}% per tahun · ${LOAN_METHOD[l.method]} · akun ${l.account}`, `
    <div class="diff-box">Plafon / pokok awal: <b>${rp(l.principal)}</b> · Sisa pokok: <b>${rp(l.outstanding)}</b>${l.collateral ? '<br>Jaminan: ' + esc(l.collateral) : ''}${l.notes ? '<br>' + esc(l.notes) : ''}</div>
    <h3 style="margin-top:14px">Jadwal angsuran</h3>${sched}<h3 style="margin-top:14px">Transaksi</h3>${tx}`, null, null);
}

$('newLoanBtn').addEventListener('click', () => cache.dana && loanForm(null));
$('page-dana').addEventListener('click', async (ev) => {
  const d = cache.dana; if (!d) return;
  const t = (attr) => ev.target.closest(`[${attr}]`);
  const loan = (id) => d.loans.find((x) => String(x.loan_id) === String(id));
  let el;
  if ((el = t('data-loan-view'))) loanView(loan(el.dataset.loanView));
  else if ((el = t('data-loan-edit'))) loanForm(loan(el.dataset.loanEdit));
  else if ((el = t('data-loan-draw'))) loanTxnForm(loan(el.dataset.loanDraw), 'DRAWDOWN');
  else if ((el = t('data-loan-pay'))) loanTxnForm(loan(el.dataset.loanPay), 'INSTALLMENT');
  else if ((el = t('data-loan-fee'))) loanTxnForm(loan(el.dataset.loanFee), 'FEE');
  else if ((el = t('data-loan-approve'))) {
    const l = loan(el.dataset.loanApprove);
    if (!confirm(`Setujui pinjaman ${l.lender_name} ${l.loan_no} (${rp(l.principal)})?${l.is_existing ? ' Sisa pokok awal langsung dijurnal.' : ''}`)) return;
    el.disabled = true;
    try { await api('fin_decide_loan', { p_loan_id: l.loan_id, p_approve: true, p_reason: null }); toast('Pinjaman disetujui'); loadDana(); }
    catch (e) { toast(e.message, true); el.disabled = false; }
  } else if ((el = t('data-loan-reject'))) {
    const id = Number(el.dataset.loanReject);
    openCash('Tolak Pinjaman', '', '<label for="cReason">Alasan penolakan</label><input id="cReason" required>', 'Tolak', async () => {
      await api('fin_decide_loan', { p_loan_id: id, p_approve: false, p_reason: fv('cReason') }); toast('Pinjaman ditolak');
    });
  } else if ((el = t('data-ltx-approve'))) {
    el.disabled = true;
    try { await api('fin_decide_loan_txn', { p_txn_id: Number(el.dataset.ltxApprove), p_approve: true, p_reason: null }); toast('Transaksi disetujui, jurnal terposting'); loadDana(); }
    catch (e) { toast(e.message, true); el.disabled = false; }
  } else if ((el = t('data-ltx-reject'))) {
    const id = Number(el.dataset.ltxReject);
    openCash('Tolak Transaksi Pinjaman', '', '<label for="cReason">Alasan penolakan</label><input id="cReason" required>', 'Tolak', async () => {
      await api('fin_decide_loan_txn', { p_txn_id: id, p_approve: false, p_reason: fv('cReason') }); toast('Transaksi ditolak');
    });
  }
});

// ---------- laporan keuangan ----------
const RPT_TITLE = { TB: 'Neraca Saldo', GL: 'Buku Besar', PL: 'Laba Rugi', BS: 'Neraca', CF: 'Arus Kas' };
let rptKind = 'TB', rptExportRows = null, rptMeta = null;
const rpN = (v) => { const n = num(v); return n < 0 ? `(${rp(-n)})` : rp(n); };
const dk = (v) => { const n = num(v); return n === 0 ? rp(0) : `${rp(Math.abs(n))} ${n > 0 ? 'D' : 'K'}`; };
function rptInitDates() {
  if ($('rptFrom').value) return;
  const t = today();
  $('rptFrom').value = t.slice(0, 8) + '01';
  $('rptTo').value = t;
}
async function loadLaporan() { rptInitDates(); runReport(); }
function setRptTab(k) {
  rptKind = k;
  document.querySelectorAll('[data-rpt]').forEach((b) => b.classList.toggle('active', b.dataset.rpt === k));
  $('rptAccWrap').hidden = k !== 'GL';
  $('rptFrom').disabled = k === 'BS';
}
document.querySelectorAll('[data-rpt]').forEach((b) => b.addEventListener('click', () => { setRptTab(b.dataset.rpt); runReport(); }));
$('rptRun').addEventListener('click', () => runReport());
async function runReport(account) {
  if (account) $('rptAccount').value = account;
  if (rptKind === 'GL' && !$('rptAccount').value) {
    if (rptMeta && rptMeta.accounts.length) {
      $('rptBody').innerHTML = '<p class="muted">Pilih akun, lalu klik Tampilkan. Atau klik akun di Neraca Saldo / Laba Rugi.</p>';
      rptExportRows = null; return;
    }
  }
  $('rptBody').innerHTML = '<p class="muted">Menghitung…</p>';
  try {
    const r = await api('fin_report', { p_report: rptKind, p_from: $('rptFrom').value || null, p_to: $('rptTo').value || null,
      p_project_id: $('rptProject').value || null, p_account: rptKind === 'GL' ? ($('rptAccount').value || null) : null,
      p_include_draft: $('rptDraft').checked, p_journal_id: null });
    if (r.meta && !rptMeta) {
      rptMeta = r.meta;
      $('rptProject').innerHTML = '<option value="">Semua proyek</option>' + r.meta.projects.map((p) => `<option value="${esc(p.project_id)}">${esc(p.code)} · ${esc(p.name)}</option>`).join('');
      $('rptAccount').innerHTML = '<option value="">— pilih akun —</option>' + r.meta.accounts.map((a) => `<option value="${esc(a.code)}">${esc(a.code)} · ${esc(a.name)}</option>`).join('');
      if (account) $('rptAccount').value = account;
    }
    renderReport(r);
  } catch (e) { $('rptBody').innerHTML = `<p class="error-text">${esc(e.message)}</p>`; rptExportRows = null; }
}
function rptHeader(r) {
  const period = r.report === 'BS' ? `Per ${tgl(r.to)}` : `${tgl(r.from)} s/d ${tgl(r.to)}`;
  const proj = r.project ? ` · Proyek ${esc(r.project.code)}` : ' · Semua proyek';
  const note = r.includeDraft && num(r.draftCount) > 0 ? `<div class="rpt-note">Termasuk ${r.draftCount} jurnal DRAFT yang belum diposting PJ. Matikan "Termasuk jurnal DRAFT" untuk angka final.</div>` : '';
  return `<div class="rpt-head"><h2>${RPT_TITLE[r.report]}</h2><span class="small muted">${period}${proj}</span></div>${note}`;
}
function renderReport(r) {
  const d = r.data; let html = rptHeader(r); const X = [[RPT_TITLE[r.report]], [r.report === 'BS' ? `Per ${r.to}` : `${r.from} s/d ${r.to}`, r.project ? 'Proyek ' + r.project.code : 'Semua proyek'], []];
  if (r.report === 'TB') {
    const t = d.reduce((a, x) => ({ o: a.o + num(x.opening), d: a.d + num(x.debit), c: a.c + num(x.credit), z: a.z + num(x.closing) }), { o: 0, d: 0, c: 0, z: 0 });
    html += '<div class="scroll"><table class="rpt"><tr><th>Akun</th><th>Nama akun</th><th class="num">Saldo awal</th><th class="num">Debit</th><th class="num">Kredit</th><th class="num">Saldo akhir</th></tr>' +
      (d.length ? d.map((x) => `<tr class="link" data-gl="${esc(x.account_code)}"><td>${esc(x.account_code)}</td><td>${esc(x.account_name)}</td><td class="num">${dk(x.opening)}</td><td class="num">${rp(x.debit)}</td><td class="num">${rp(x.credit)}</td><td class="num">${dk(x.closing)}</td></tr>`).join('') : emptyRow(6, 'Belum ada jurnal'))
      + `<tr class="total"><td colspan="2">Total</td><td class="num">${dk(t.o)}</td><td class="num">${rp(t.d)}</td><td class="num">${rp(t.c)}</td><td class="num">${dk(t.z)}</td></tr></table></div>`
      + `<p class="small ${Math.round(t.d - t.c) === 0 ? 'rpt-ok' : 'rpt-bad'}">${Math.round(t.d - t.c) === 0 ? 'Seimbang: total debit = total kredit.' : 'Tidak seimbang: selisih ' + rp(t.d - t.c)}</p>`;
    X.push(['Akun', 'Nama akun', 'Saldo awal (D+/K-)', 'Debit', 'Kredit', 'Saldo akhir (D+/K-)']);
    d.forEach((x) => X.push([x.account_code, x.account_name, num(x.opening), num(x.debit), num(x.credit), num(x.closing)]));
    X.push(['Total', '', t.o, t.d, t.c, t.z]);
  } else if (r.report === 'GL') {
    let bal = num(d.opening);
    html += `<p><b>${esc(d.account ? d.account.code + ' · ' + d.account.name : '')}</b></p><div class="scroll"><table class="rpt"><tr><th>Tanggal</th><th>No. jurnal</th><th>Keterangan</th><th>Proyek</th><th class="num">Debit</th><th class="num">Kredit</th><th class="num">Saldo</th></tr>`
      + `<tr class="sub"><td colspan="6">Saldo awal</td><td class="num">${dk(bal)}</td></tr>`;
    X.push(['Akun', d.account ? d.account.code + ' ' + d.account.name : '']); X.push(['Tanggal', 'No. jurnal', 'Keterangan', 'Proyek', 'Debit', 'Kredit', 'Saldo (D+/K-)']); X.push(['', '', 'Saldo awal', '', '', '', bal]);
    d.lines.forEach((x) => {
      bal += num(x.debit) - num(x.credit);
      html += `<tr class="link" data-jrn="${esc(x.journal_id)}"><td>${tgl(x.journal_date)}</td><td>${esc(x.journal_no || 'DRAFT #' + x.journal_id)}${x.status === 'DRAFT' ? ' <span class="badge warn">Draft</span>' : ''}</td><td>${esc(x.description)}${x.memo ? `<div class="small muted">${esc(x.memo)}</div>` : ''}</td><td>${esc(x.project_code || '-')}</td><td class="num">${num(x.debit) ? rp(x.debit) : ''}</td><td class="num">${num(x.credit) ? rp(x.credit) : ''}</td><td class="num">${dk(bal)}</td></tr>`;
      X.push([x.journal_date, x.journal_no || 'DRAFT #' + x.journal_id, x.description, x.project_code || '', num(x.debit), num(x.credit), bal]);
    });
    html += (d.lines.length ? '' : emptyRow(7, 'Tidak ada mutasi di periode ini')) + `<tr class="total"><td colspan="6">Saldo akhir</td><td class="num">${dk(bal)}</td></tr></table></div>`;
  } else if (r.report === 'PL') {
    const rev = d.accounts.filter((a) => a.account_type === 'REVENUE');
    const cogs = d.accounts.filter((a) => a.account_type === 'EXPENSE' && a.account_code.startsWith('5-'));
    const opex = d.accounts.filter((a) => a.account_type === 'EXPENSE' && !a.account_code.startsWith('5-'));
    const sum = (arr) => arr.reduce((t, a) => t + num(a.amount), 0);
    const R = sum(rev), C = sum(cogs), O = sum(opex);
    const rows = (arr) => arr.map((a) => `<tr class="link" data-gl="${esc(a.account_code)}"><td class="ind">${esc(a.account_code)} · ${esc(a.account_name)}</td><td class="num">${rpN(a.amount)}</td></tr>`).join('') || '<tr><td class="ind muted">-</td><td></td></tr>';
    html += `<div class="scroll"><table class="rpt"><tr><th>Keterangan</th><th class="num">Nilai</th></tr>
      <tr class="sec"><td colspan="2">Pendapatan</td></tr>${rows(rev)}<tr class="sub"><td>Total pendapatan</td><td class="num">${rpN(R)}</td></tr>
      <tr class="sec"><td colspan="2">Beban pokok proyek</td></tr>${rows(cogs)}<tr class="sub"><td>Total beban pokok proyek</td><td class="num">${rpN(C)}</td></tr>
      <tr class="sub"><td>Laba kotor</td><td class="num">${rpN(R - C)}</td></tr>
      <tr class="sec"><td colspan="2">Beban usaha</td></tr>${rows(opex)}<tr class="sub"><td>Total beban usaha</td><td class="num">${rpN(O)}</td></tr>
      <tr class="total"><td>Laba (rugi) bersih</td><td class="num">${rpN(R - C - O)}</td></tr></table></div>`;
    html += '<h3 style="margin:18px 0 6px">Per proyek</h3><div class="scroll"><table class="rpt"><tr><th>Proyek</th><th class="num">Pendapatan</th><th class="num">Beban</th><th class="num">Margin</th><th class="num">Margin %</th></tr>'
      + (d.projects.length ? d.projects.map((p) => { const m = num(p.revenue) - num(p.expense); return `<tr><td>${p.code ? esc(p.code) + ' · ' : ''}${esc(p.name)}</td><td class="num">${rpN(p.revenue)}</td><td class="num">${rpN(p.expense)}</td><td class="num">${rpN(m)}</td><td class="num">${num(p.revenue) ? (m / num(p.revenue) * 100).toFixed(1) + '%' : '-'}</td></tr>`; }).join('') : emptyRow(5, 'Belum ada pendapatan / beban'))
      + '</table></div>';
    X.push(['Keterangan', 'Nilai']); X.push(['PENDAPATAN']); rev.forEach((a) => X.push([a.account_code + ' ' + a.account_name, num(a.amount)])); X.push(['Total pendapatan', R]);
    X.push(['BEBAN POKOK PROYEK']); cogs.forEach((a) => X.push([a.account_code + ' ' + a.account_name, num(a.amount)])); X.push(['Total beban pokok proyek', C]); X.push(['Laba kotor', R - C]);
    X.push(['BEBAN USAHA']); opex.forEach((a) => X.push([a.account_code + ' ' + a.account_name, num(a.amount)])); X.push(['Total beban usaha', O]); X.push(['Laba (rugi) bersih', R - C - O]);
    X.push([]); X.push(['Proyek', 'Pendapatan', 'Beban', 'Margin']); d.projects.forEach((p) => X.push([(p.code ? p.code + ' ' : '') + p.name, num(p.revenue), num(p.expense), num(p.revenue) - num(p.expense)]));
  } else if (r.report === 'BS') {
    const by = (t) => d.accounts.filter((a) => a.account_type === t);
    const sum = (arr) => arr.reduce((t, a) => t + num(a.amount), 0);
    const A = by('ASSET'), L = by('LIABILITY'), E = by('EQUITY');
    const sa = sum(A), sl = sum(L), se = sum(E) + num(d.priorEarnings) + num(d.currentEarnings);
    const rows = (arr) => arr.map((a) => `<tr class="link" data-gl="${esc(a.account_code)}"><td class="ind">${esc(a.account_code)} · ${esc(a.account_name)}</td><td class="num">${rpN(a.amount)}</td></tr>`).join('') || '<tr><td class="ind muted">-</td><td></td></tr>';
    const ok = Math.round(sa - sl - se) === 0;
    html += `<div class="scroll"><table class="rpt"><tr><th>Keterangan</th><th class="num">Nilai</th></tr>
      <tr class="sec"><td colspan="2">Aset</td></tr>${rows(A)}<tr class="total"><td>Total aset</td><td class="num">${rpN(sa)}</td></tr>
      <tr class="sec"><td colspan="2">Liabilitas</td></tr>${rows(L)}<tr class="sub"><td>Total liabilitas</td><td class="num">${rpN(sl)}</td></tr>
      <tr class="sec"><td colspan="2">Ekuitas</td></tr>${rows(E)}
      <tr><td class="ind">Laba ditahan (sebelum ${tgl(d.fiscalYearStart)})</td><td class="num">${rpN(d.priorEarnings)}</td></tr>
      <tr><td class="ind">Laba tahun berjalan</td><td class="num">${rpN(d.currentEarnings)}</td></tr>
      <tr class="sub"><td>Total ekuitas</td><td class="num">${rpN(se)}</td></tr>
      <tr class="total"><td>Total liabilitas + ekuitas</td><td class="num">${rpN(sl + se)}</td></tr></table></div>
      <p class="small ${ok ? 'rpt-ok' : 'rpt-bad'}">${ok ? 'Seimbang: total aset = liabilitas + ekuitas.' : 'Tidak seimbang: selisih ' + rp(sa - sl - se) + (r.project ? ' (wajar kalau difilter per proyek)' : '')}</p>`;
    X.push(['Keterangan', 'Nilai']); X.push(['ASET']); A.forEach((a) => X.push([a.account_code + ' ' + a.account_name, num(a.amount)])); X.push(['Total aset', sa]);
    X.push(['LIABILITAS']); L.forEach((a) => X.push([a.account_code + ' ' + a.account_name, num(a.amount)])); X.push(['Total liabilitas', sl]);
    X.push(['EKUITAS']); E.forEach((a) => X.push([a.account_code + ' ' + a.account_name, num(a.amount)])); X.push(['Laba ditahan', num(d.priorEarnings)]); X.push(['Laba tahun berjalan', num(d.currentEarnings)]); X.push(['Total ekuitas', se]); X.push(['Total liabilitas + ekuitas', sl + se]);
  } else if (r.report === 'CF') {
    const c = d.categories || {};
    const lines = [['OPERASI', 'Arus kas dari operasi'], ['INVESTASI', 'Arus kas dari investasi (aset tetap)'], ['PENDANAAN', 'Arus kas dari pendanaan (modal)'], ['SALDO_AWAL', 'Setoran saldo awal rekening']];
    const net = lines.reduce((t, [k]) => t + num(c[k]), 0);
    html += `<div class="scroll"><table class="rpt"><tr><th>Keterangan</th><th class="num">Nilai</th></tr>
      <tr class="sub"><td>Saldo kas &amp; bank awal periode</td><td class="num">${rpN(d.opening)}</td></tr>
      ${lines.map(([k, t]) => `<tr><td class="ind">${t}</td><td class="num">${rpN(c[k] || 0)}</td></tr>`).join('')}
      <tr class="sub"><td>Kenaikan (penurunan) kas</td><td class="num">${rpN(net)}</td></tr>
      <tr class="total"><td>Saldo kas &amp; bank akhir periode</td><td class="num">${rpN(d.closing)}</td></tr></table></div>
      <p class="small muted">Kas &amp; bank = semua akun kas kecil (1-11xx) dan bank (1-12xx). Transfer antar rekening sendiri tidak dihitung.</p>
      <h3 style="margin:18px 0 6px">Rincian</h3><div class="scroll"><table class="rpt"><tr><th>Tanggal</th><th>No. jurnal</th><th>Keterangan</th><th>Kelompok</th><th class="num">Kas masuk / (keluar)</th></tr>`
      + (d.detail.length ? d.detail.map((x) => `<tr class="link" data-jrn="${esc(x.journal_id)}"><td>${tgl(x.journal_date)}</td><td>${esc(x.journal_no || 'DRAFT #' + x.journal_id)}</td><td>${esc(x.description)}</td><td class="small">${esc((lines.find((l) => l[0] === x.category) || [, x.category])[1])}</td><td class="num">${rpN(x.cash_delta)}</td></tr>`).join('') : emptyRow(5, 'Tidak ada arus kas di periode ini')) + '</table></div>';
    X.push(['Keterangan', 'Nilai']); X.push(['Saldo kas & bank awal', num(d.opening)]); lines.forEach(([k, t]) => X.push([t, num(c[k] || 0)])); X.push(['Kenaikan (penurunan) kas', net]); X.push(['Saldo kas & bank akhir', num(d.closing)]);
    X.push([]); X.push(['Tanggal', 'No. jurnal', 'Keterangan', 'Kelompok', 'Kas masuk/(keluar)']); d.detail.forEach((x) => X.push([x.journal_date, x.journal_no || '', x.description, x.category, num(x.cash_delta)]));
  }
  $('rptBody').innerHTML = html;
  rptExportRows = X;
}
$('rptBody').addEventListener('click', async (ev) => {
  const g = ev.target.closest('[data-gl]');
  if (g) { setRptTab('GL'); runReport(g.dataset.gl); return; }
  const j = ev.target.closest('[data-jrn]');
  if (j) openJournalDetail(Number(j.dataset.jrn));
});
async function openJournalDetail(id) {
  try {
    const r = await api('fin_report', { p_report: 'JOURNAL', p_from: null, p_to: null, p_project_id: null, p_account: null, p_include_draft: true, p_journal_id: id });
    const x = r.data;
    const td = x.lines.reduce((t, l) => t + num(l.debit), 0), tc = x.lines.reduce((t, l) => t + num(l.credit), 0);
    openCash(x.journal_no || 'Jurnal DRAFT #' + x.journal_id, `${tgl(x.journal_date)} · ${x.source_system} · ${x.status === 'POSTED' ? 'diposting ' + (x.posted_by || '') : 'DRAFT, belum diposting'}`,
      `<p>${esc(x.description)}</p><div class="scroll"><table class="rpt"><tr><th>Akun</th><th>Proyek</th><th class="num">Debit</th><th class="num">Kredit</th></tr>`
      + x.lines.map((l) => `<tr><td>${esc(l.account_code)} · ${esc(l.account_name || '')}${l.memo ? `<div class="small muted">${esc(l.memo)}</div>` : ''}</td><td>${esc(l.project_code || '-')}</td><td class="num">${num(l.debit) ? rp(l.debit) : ''}</td><td class="num">${num(l.credit) ? rp(l.credit) : ''}</td></tr>`).join('')
      + `<tr class="total"><td colspan="2">Total</td><td class="num">${rp(td)}</td><td class="num">${rp(tc)}</td></tr></table></div>`, null, null);
  } catch (e) { toast(e.message, true); }
}
let xlsxLoading = null;
const loadXlsx = () => xlsxLoading || (xlsxLoading = new Promise((res, rej) => {
  const s = document.createElement('script');
  s.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
  s.onload = () => res(window.XLSX); s.onerror = () => { xlsxLoading = null; rej(new Error('Gagal memuat modul Excel. Cek koneksi internet.')); };
  document.head.appendChild(s);
}));
$('rptExport').addEventListener('click', async () => {
  if (!rptExportRows) { toast('Tampilkan laporan dulu.', true); return; }
  try {
    const XLSX = await loadXlsx();
    const ws = XLSX.utils.aoa_to_sheet(rptExportRows);
    ws['!cols'] = [{ wch: 14 }, { wch: 40 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }];
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let R = range.s.r; R <= range.e.r; ++R) for (let C = range.s.c; C <= range.e.c; ++C) {
      const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })];
      if (cell && cell.t === 'n') cell.z = '#,##0;(#,##0)';
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, RPT_TITLE[rptKind].slice(0, 31));
    XLSX.writeFile(wb, `SmartFin_${RPT_TITLE[rptKind].replace(/\s+/g, '_')}_${$('rptTo').value || today()}.xlsx`);
  } catch (e) { toast(e.message, true); }
});

// ---------- bukti bank keluar (PDF + QR tanda tangan) ----------
const voucherBtn = (src, id) => `<button type="button" class="btn ghost small" data-voucher="${src}:${esc(id)}" title="Cetak Bukti Bank Keluar dengan QR tanda tangan">Cetak BBK</button>`;
const loadScript = (src, test) => new Promise((res, rej) => {
  if (test()) return res();
  const s = document.createElement('script');
  s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error('Gagal memuat modul PDF. Cek koneksi internet.'));
  document.head.appendChild(s);
});
let pdfLibLoading = null;
const loadPdfLib = () => pdfLibLoading || (pdfLibLoading = Promise.all([
  loadScript('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js', () => window.jspdf),
  loadScript('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js', () => window.qrcode)
]).catch((e) => { pdfLibLoading = null; throw e; }));
let logoData = null;
async function logoDataUrl() {
  if (logoData) return logoData;
  const blob = await (await fetch('logo-bima.png')).blob();
  logoData = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
  return logoData;
}
const verifyUrl = (code) => new URL('verifikasi.html?k=' + encodeURIComponent(code), location.href.split('#')[0]).href;

function terbilang(n) {
  n = Math.floor(Math.abs(num(n)));
  const s = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  const f = (x) => x < 12 ? s[x] : x < 20 ? f(x - 10) + ' belas' : x < 100 ? f(Math.floor(x / 10)) + ' puluh ' + f(x % 10)
    : x < 200 ? 'seratus ' + f(x - 100) : x < 1000 ? f(Math.floor(x / 100)) + ' ratus ' + f(x % 100)
    : x < 2000 ? 'seribu ' + f(x - 1000) : x < 1e6 ? f(Math.floor(x / 1000)) + ' ribu ' + f(x % 1000)
    : x < 1e9 ? f(Math.floor(x / 1e6)) + ' juta ' + f(x % 1e6) : x < 1e12 ? f(Math.floor(x / 1e9)) + ' miliar ' + f(x % 1e9)
    : f(Math.floor(x / 1e12)) + ' triliun ' + f(x % 1e12);
  const t = (n === 0 ? 'nol' : f(n)).replace(/\s+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1) + ' rupiah';
}
const wita = (ts) => {
  if (!ts) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) ts += 'T00:00:00+08:00';
  const d = new Date(ts);
  const p = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Makassar', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const g = (t) => (p.find((x) => x.type === t) || {}).value || '';
  const time = `${g('hour')}:${g('minute')}`;
  return `${g('day')} ${g('month')} ${g('year')}${time === '00:00' ? '' : ' ' + time + ' WITA'}`;
};

async function printVoucher(src, id) {
  const [v] = await Promise.all([api('fin_voucher', { p_source: src, p_id: Number(id) }), loadPdfLib()]);
  const logo = await logoDataUrl().catch(() => null);
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, M = 16, CW = W - 2 * M;
  const INK = [20, 22, 25], MUTED = [107, 111, 118], BRAND = [217, 78, 52], LINE = [226, 223, 216];
  const rupiah = (x) => 'Rp ' + num(x).toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const txt = (t, x, y, o = {}) => { doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(o.size || 9.5); doc.setTextColor(...(o.color || INK)); doc.text(String(t ?? ''), x, y, o.align ? { align: o.align } : undefined); };

  // kop
  if (logo) doc.addImage(logo, 'PNG', M, 12, 16, 16);
  txt('Bilal Mitra Aryatama', M + 20, 18, { bold: true, size: 12 });
  txt('SmartFin · Smart Financial System', M + 20, 23.5, { color: MUTED, size: 8.5 });
  txt('BUKTI BANK KELUAR', W - M, 18, { bold: true, size: 14, align: 'right', color: BRAND });
  txt(v.voucher_no, W - M, 24, { bold: true, size: 10, align: 'right' });
  doc.setDrawColor(...BRAND); doc.setLineWidth(0.6); doc.line(M, 31, W - M, 31);

  // info
  let y = 39;
  const info = [['Jenis transaksi', v.kind_label], ['Tanggal bayar', wita(v.date)], ['Dibayar kepada', v.payee], ['Dari rekening', v.bank_label],
    ['Kode proyek', v.project_code || '-'], ['No. referensi', v.ref_no || '-']];
  info.forEach(([k, val], i) => {
    const x = i % 2 ? M + CW / 2 + 2 : M, yy = y + Math.floor(i / 2) * 6.5;
    txt(k, x, yy, { color: MUTED, size: 8.5 }); txt(doc.splitTextToSize(String(val || '-'), CW / 2 - 34)[0], x + 30, yy, { bold: true, size: 9.5 });
  });
  y += 3 * 6.5 + 1;
  if (v.description) {
    txt('Keterangan', M, y, { color: MUTED, size: 8.5 });
    const lines = doc.splitTextToSize(v.description, CW - 30).slice(0, 3);
    txt(lines.join('\n'), M + 30, y, { size: 9.5 }); y += lines.length * 4.6 + 2;
  }

  // rincian
  y += 3;
  const tableHead = (cols, yy) => { doc.setFillColor(243, 242, 238); doc.rect(M, yy - 4.5, CW, 7, 'F'); cols.forEach(([t, x, a]) => txt(t, x, yy, { bold: true, size: 8.5, color: MUTED, align: a })); };
  tableHead([['Rincian', M + 3], ['Jumlah', W - M - 3, 'right']], y);
  y += 7;
  (v.lines || []).forEach((l) => { txt(l.label, M + 3, y); txt((num(l.amount) < 0 ? '- ' : '') + rupiah(Math.abs(num(l.amount))), W - M - 3, y, { align: 'right' }); doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.line(M, y + 2.2, W - M, y + 2.2); y += 6.5; });
  doc.setFillColor(253, 237, 232); doc.rect(M, y - 4.3, CW, 8, 'F');
  txt('JUMLAH DIBAYAR', M + 3, y + 0.8, { bold: true, size: 9.5 }); txt(rupiah(v.amount), W - M - 3, y + 0.8, { bold: true, size: 11, align: 'right', color: BRAND });
  y += 8.5;
  const tb = doc.splitTextToSize('Terbilang: ' + terbilang(v.amount), CW - 6);
  txt(tb.join('\n'), M + 3, y, { size: 8.5, color: MUTED }); y += tb.length * 4 + 5;

  // jurnal
  if ((v.journal || []).length) {
    txt('Jurnal' + (v.journal_no ? ' · ' + v.journal_no : ''), M, y, { bold: true, size: 9.5 }); y += 5;
    tableHead([['Akun', M + 3], ['Nama akun', M + 24], ['Debit', W - M - 36, 'right'], ['Kredit', W - M - 3, 'right']], y); y += 7;
    v.journal.forEach((j) => {
      txt(j.account, M + 3, y, { size: 8.8 }); txt(doc.splitTextToSize(j.name || '', 95)[0], M + 24, y, { size: 8.8 });
      txt(num(j.debit) ? rupiah(j.debit) : '', W - M - 36, y, { size: 8.8, align: 'right' }); txt(num(j.credit) ? rupiah(j.credit) : '', W - M - 3, y, { size: 8.8, align: 'right' });
      doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.line(M, y + 2.2, W - M, y + 2.2); y += 6;
    });
    y += 4;
  }

  // tanda tangan QR
  const signs = v.signs || [];
  const perRow = Math.min(4, Math.max(signs.length, 1)), gap = 4, bw = (CW - gap * (perRow - 1)) / perRow, bh = 56;
  if (y + 8 + bh * Math.ceil(signs.length / perRow) > 280) { doc.addPage(); y = 20; }
  txt('Tanda tangan digital', M, y, { bold: true, size: 9.5 });
  txt('Pindai QR untuk memverifikasi keaslian', W - M, y, { size: 8, color: MUTED, align: 'right' }); y += 4;
  signs.forEach((g, i) => {
    const x = M + (i % perRow) * (bw + gap), yy = y + Math.floor(i / perRow) * (bh + gap);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.roundedRect(x, yy, bw, bh, 2, 2, 'S');
    txt(doc.splitTextToSize(g.role, bw - 4)[0], x + bw / 2, yy + 5.5, { size: 7.8, color: MUTED, align: 'center' });
    const qr = window.qrcode(0, 'M'); qr.addData(verifyUrl(g.code)); qr.make();
    const n = qr.getModuleCount(), qs = Math.min(30, bw - 8), cell = qs / n, qx = x + (bw - qs) / 2, qy = yy + 8;
    doc.setFillColor(0, 0, 0);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) doc.rect(qx + c * cell, qy + r * cell, cell + 0.02, cell + 0.02, 'F');
    txt(doc.splitTextToSize(g.name, bw - 4)[0], x + bw / 2, qy + qs + 6, { bold: true, size: 9, align: 'center' });
    txt(wita(g.at), x + bw / 2, qy + qs + 10.5, { size: 7.5, color: MUTED, align: 'center' });
    doc.setFont('courier', 'normal'); doc.setFontSize(6.8); doc.setTextColor(...MUTED); doc.text(g.code, x + bw / 2, qy + qs + 14.5, { align: 'center' });
  });

  // footer
  doc.setDrawColor(...LINE); doc.line(M, 284, W - M, 284);
  txt(`Dokumen elektronik SmartFin, sah tanpa tanda tangan basah. Dicetak ${v.printed_by || ''} · ${wita(new Date().toISOString())}`, M, 288.5, { size: 7.2, color: MUTED });
  txt(`Terbit ${wita(v.issued_at)}`, W - M, 288.5, { size: 7.2, color: MUTED, align: 'right' });
  doc.save(`${v.voucher_no.replace(/\//g, '-')}.pdf`);
  return v;
}
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-voucher]');
  if (!b) return;
  const [src, id] = b.dataset.voucher.split(':');
  b.disabled = true; const old = b.textContent; b.textContent = 'Menyiapkan…';
  try { const v = await printVoucher(src, id); toast(`${v.voucher_no} diunduh`); }
  catch (e) { toast(e.message, true); }
  finally { b.disabled = false; b.textContent = old; }
});

// ---------- training & sertifikat ----------
// Kode akses yang dibuka tiap modul: PIC (menu) + Author (approval). Dipakai untuk rekap "wajib" dan teks sertifikat.
const TRN_NEED = {
  1: { pic: ['fin-pc', 'fin-ap'], author: ['apc', 'apy'], label: 'FIN-PC · APC · APY' },
  2: { pic: ['fin-ap'], author: ['ai'], label: 'FIN-AP · AI' },
  3: { pic: ['fin-ap'], author: ['apy'], label: 'FIN-AP · APY' },
  4: { pic: ['fin-ap', 'fin-jv'], author: ['pj'], label: 'FIN-AP / FIN-JV · PJ' },
  5: { pic: ['fin-pr', 'fin-ap'], author: ['apy'], label: 'FIN-PR · APY' },
  6: { pic: ['fin-ap', 'fin-jv'], author: ['pj', 'apy'], label: 'FIN-AP · PJ · APY' },
  7: { pic: ['fin-ar', 'fin-jv'], author: ['pj'], label: 'FIN-AR · PJ' },
  // Modul SMMS (11–15): wajib bila punya SALAH SATU kode modul itu. pic/author = kode yang bisa diberikan lewat "Beri akses";
  // match = semua bentuk kode (singkat, panjang, tag lapangan) yang dicocokkan utuh per item dipisah koma.
  11: { smms: true, pic: ['mr'], author: [], label: 'MR', match: ['mr', 'input master resources'] },
  12: { smms: true, pic: ['req'], author: ['rr', 'ar'], label: 'REQ · RR · AR', match: ['req', 'create request', 'review request', 'rr', 'ar', 'approval request'] },
  13: { smms: true, pic: ['iv', 'rfq', 'svr'], author: ['rv', 'av', 'asv'], label: 'IV · RFQ · SVR · RV · AV · ASV',
    match: ['iv', 'input vendor', 'rfq', 'create rfq', 'svr', 'srfq', 'rv', 'review vendor', 'av', 'approval vendor', 'asv', 'approval seleksi vendor'] },
  14: { smms: true, pic: ['po'], author: ['apo'], label: 'PO · APO', match: ['po', 'apo', 'approval po/so'] },
  15: { smms: true, pic: ['tv'], author: [], label: 'TV · tag lapangan',
    match: ['tv', 'trv', 'terima vendor', 'pengirim barang', 'penerima barang', 'serah terima barang'] },
};
const trnIsSmms = (no) => Number(no) >= 11;
// Modul SMMS yang aplikasi latihannya (praktik + penilaian) sudah tersedia.
const TRN_LATIHAN_SIAP = [1, 2, 3, 4, 11, 12, 13, 14, 15];
// Modul SmartFin (1–7) dilatih di fin.fusion4app.com/latihan/, modul SMMS (11+) di smms.fusion4app.com/latihan/.
const trnLatUrl = (no, c) => Number(no) < 11 ? ((c && c.app_url_fin) || 'https://fin.fusion4app.com/latihan/') : ((c && c.app_url) || 'https://smms.fusion4app.com/latihan/');
const trnLatSiap = (no) => TRN_LATIHAN_SIAP.includes(Number(no));
// label nomor modul: 1–7 tetap, 11–15 tampil "SMMS 1–5"
const trnNo = (no) => (trnIsSmms(no) ? `SMMS ${Number(no) - 10}` : (no ?? ''));
const trnShortNo = (no) => (trnIsSmms(no) ? `S${Number(no) - 10}` : `M${no}`);
// kode SMMS dipisah koma, dicocokkan utuh (boleh bersuffix proyek: REQ-101, RR-015A, "Penerima barang 101")
const smmsTokens = (v) => String(v || '').toLowerCase().split(/[,;\n]+/).map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
const smmsHit = (toks, codes) => toks.some((t) => codes.some((c) => t === c || t.startsWith(c + '-') || t.startsWith(c + ' ')));
const trnTokens = (v) => String(v || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
// Karyawan wajib lulus modul m bila punya salah satu PIC modul itu DAN salah satu Author-nya (termasuk varian per proyek, mis. apy-014)
const trnNeeds = (e, m) => {
  const n = TRN_NEED[m]; if (!n) return false;
  const pics = trnTokens(e.pic), auth = trnTokens(e.author);
  if (pics.includes('fin-super')) return false;
  if (n.smms) { const t = [...smmsTokens(e.pic), ...smmsTokens(e.author)]; return !t.includes('all') && smmsHit(t, n.match); }
  return n.pic.some((p) => pics.includes(p)) && auth.some((a) => n.author.some((x) => a === x || a.startsWith(x + '-')));
};
const trnCodesFor = (e, m) => {
  const n = TRN_NEED[m];
  if (!n || !n.smms) return trnFinCodes(e);
  return [...smmsTokens(e.pic), ...smmsTokens(e.author)].filter((t) => smmsHit([t], n.match)).map((t) => t.toUpperCase());
};
const trnFinCodes = (e) => [...trnTokens(e.pic).filter((t) => t.startsWith('fin')), ...trnTokens(e.author).filter((a) => ['apc', 'apy', 'ai', 'pj', 'ab'].some((x) => a === x || a.startsWith(x + '-')))].map((t) => t.toUpperCase());
const trnMissing = (e, m) => {
  const n = TRN_NEED[m], pics = trnTokens(e.pic), auth = trnTokens(e.author);
  if (n.smms) return { pic: n.pic.length > 0 && !smmsHit(smmsTokens(e.pic), n.pic), author: n.author.length > 0 && !smmsHit(smmsTokens(e.author), n.author) };
  return { pic: !n.pic.some((p) => pics.includes(p)), author: !auth.some((a) => n.author.some((x) => a === x || a.startsWith(x + '-'))) };
};
const empOpt = (e) => `${e.name}${e.department ? ' · ' + e.department : ''} · #${e.id}`;
const empIdOf = (v) => { const m = String(v || '').match(/#(\d+)\s*$/); return m ? Number(m[1]) : null; };

async function loadTraining() {
  try {
    const d = await api('fin_training_overview');
    d.latihan = null;
    // Nilai praktik otomatis (migration 030). Gagal/tidak ada = semua modul memakai checklist.
    try {
      const nv = await api('fin_training_nilai');
      const mm = new Map((nv.modules || []).map((m) => [m.module_no, m])), rr = new Map((nv.results || []).map((r) => [r.result_id, r]));
      (d.modules || []).forEach((m) => Object.assign(m, mm.get(m.module_no) || {}));
      (d.my_sessions || []).forEach((r) => Object.assign(r, rr.get(r.result_id) || {}));
      (d.sessions || []).forEach((x) => (x.results || []).forEach((r) => Object.assign(r, rr.get(r.result_id) || {})));
    } catch (e) { /* belum ada migration 030 */ }
    if ((d.my_sessions || []).some((r) => trnIsSmms(r.module_no))) {
      try { d.latihan = await api('fin_my_latihan'); } catch (e) { d.latihan = null; }
    }
    cache.trn = d;
    renderTraining(d);
  } catch (e) { toast(e.message, true); }
}
// Modul yang nilai praktiknya otomatis dari aplikasi latihan (training_module.practice_mode = AUTO).
const trnAuto = (no) => (cache.trn && (cache.trn.modules || []).find((m) => m.module_no === Number(no)) || {}).practice_mode === 'AUTO';
const trnModCfg = (no) => (cache.trn && (cache.trn.modules || []).find((m) => m.module_no === Number(no))) || {};
const trnPracScore = (r) => r.practice_score == null
  ? `<span class="muted">—</span><div class="small muted">${r.practice_status === 'BERJALAN' ? 'belum selesai' : 'belum diambil'}</div>`
  : `<b>${num(r.practice_score)}</b>${r.practice_reason ? '<div class="small" style="color:var(--warn)">dikoreksi trainer</div>' : (r.practice_status === 'BERJALAN' ? '<div class="small muted">belum klik Selesai</div>' : '')}`;
const trnFinal = (r) => r.final_score == null ? '' : `<div class="small muted">Nilai akhir ${num(r.final_score)}</div>`;
// Kode login aplikasi latihan SMMS milik peserta (muncul setelah trainer mengirim peserta).
const trnLatKode = (d, r) => {
  if (!trnLatSiap(r.module_no) || !d.latihan) return '';
  const it = (d.latihan.items || []).find((x) => x.result_id === r.result_id);
  if (!it) return '<div class="small muted" style="margin-top:4px">Aplikasi latihan: menunggu trainer</div>';
  return `<div class="small" style="margin-top:6px"><a href="${esc(trnLatUrl(r.module_no, d.latihan))}" target="_blank" rel="noopener">Praktik & post-test di aplikasi latihan ↗</a>
    <div class="muted">Login: nama + Modul ${trnNo(r.module_no)} + password SMMS</div></div>`;
};
function renderTraining(d) {
  cache.trn = d;
  if (!d) return;
  const admin = !!d.is_admin;
  const active = (d.certs || []).filter((c) => !c.revoked_at);
  const passedSet = new Set(active.map((c) => `${c.employee_id}:${c.module_no}`));
  const emps = d.employees || [];
  const pending = (m) => emps.filter((e) => trnNeeds(e, m) && !passedSet.has(`${e.id}:${m}`));
  const kpi = (label, val, sub, alert) => `<div class="kpi${alert ? ' alert' : ''}"><div class="k-label">${esc(label)}</div><div class="k-val">${esc(val)}</div><div class="k-sub">${esc(sub)}</div></div>`;
  const mine = d.my_certs.filter((c) => !c.revoked_at);
  const gatesOn = d.modules.filter((m) => m.gate_on).length, gateMods = d.modules.filter((m) => !trnIsSmms(m.module_no)).length;
  const owe = admin ? d.modules.reduce((t, m) => t + pending(m.module_no).length, 0) : 0;
  $('trnKpis').innerHTML =
    kpi('Sertifikat saya', String(mine.length), mine.length ? mine.map((c) => trnShortNo(c.module_no)).join(' · ') : 'Belum ada modul yang lulus') +
    kpi('Nilai lulus post-test', String(num(d.pass_score)), `${num(d.quiz_count)} soal · ${num(d.quiz_minutes)} menit · maks ${num(d.max_attempts)}×`) +
    kpi('Gerbang approval aktif', `${gatesOn} / ${gateMods}`, gatesOn ? 'Approval modul itu wajib sertifikat' : 'Semua modul belum digerbang') +
    (admin ? kpi('Wajib, belum lulus', String(owe), 'Pemegang kode approval tanpa sertifikat', owe > 0) : '');

  // sesi saya + post-test
  const maxA = num(d.max_attempts);
  $('trnMySess').innerHTML = '<tr><th>Modul</th><th>Tanggal · trainer</th><th class="num">Post-test</th><th class="center">Praktik</th><th>Hasil</th><th></th></tr>' +
    ((d.my_sessions || []).length ? d.my_sessions.map((r) => {
      const quizOk = r.score != null && Number(r.score) >= Number(d.pass_score), left = maxA - r.attempts_used;
      const act = r.open_attempt ? `<button type="button" class="btn primary small" data-trn-quiz="${r.result_id}">Lanjutkan post-test</button>`
        : quizOk ? '<span class="small muted">Post-test lulus</span>'
        : left > 0 ? `<button type="button" class="btn primary small" data-trn-quiz="${r.result_id}">${r.attempts_used ? 'Coba lagi' : 'Mulai post-test'}</button><div class="small muted">sisa ${left} percobaan</div>`
        : '<span class="small" style="color:var(--warn)">Percobaan habis, hubungi trainer</span>';
      return `<tr><td><b>Modul ${trnNo(r.module_no)}</b> · ${esc(r.module_name)}</td><td>${tgl(r.session_date)}<div class="small muted">${esc(r.trainer_name)}${r.location ? ' · ' + esc(r.location) : ''}</div></td>
        <td class="num">${r.score == null ? '<span class="muted">—</span>' : `<b>${num(r.score)}</b>`}<div class="small muted">${r.attempts_used}/${maxA} percobaan</div></td>
        <td class="center">${trnAuto(r.module_no) ? trnPracScore(r) : (r.practice_ok ? '<span class="badge ok">Lulus</span>' : '<span class="badge">Menunggu trainer</span>')}${trnLatKode(d, r)}</td>
        <td>${r.passed ? '<span class="badge ok">Lulus</span>' : '<span class="badge amber">Belum</span>'}${trnFinal(r)}</td><td>${act}</td></tr>`;
    }).join('') : emptyRow(6, 'Belum terdaftar di sesi training. Trainer (FIN-TRN) akan mendaftarkan Anda.'));

  $('trnMine').innerHTML = '<tr><th>Modul</th><th>No. sertifikat</th><th>Tanggal training</th><th class="num">Nilai</th><th>Status</th><th></th></tr>' +
    (d.my_certs.length ? d.my_certs.map((c) => `<tr><td><b>Modul ${trnNo(c.module_no)}</b> · ${esc(c.module_name)}</td><td><span class="code-chip">${esc(c.cert_no)}</span></td>
      <td>${tgl(c.session_date)}</td><td class="num">${num(c.score)}</td>
      <td>${c.revoked_at ? '<span class="badge">Dicabut</span>' : '<span class="badge ok">Aktif</span>'}</td>
      <td>${c.revoked_at ? '' : `<button type="button" class="btn ghost small" data-trn-cert="${c.cert_id}">Cetak sertifikat</button>`}</td></tr>`).join('')
      : emptyRow(6, 'Belum ada sertifikat. Ikuti sesi training modul sesuai peran Anda.'));

  // gerbang per modul
  $('trnGates').innerHTML = '<tr><th>Modul</th><th>Kode terkait</th><th class="num">Lulus</th>' + (admin ? '<th class="num">Wajib, belum lulus</th>' : '') + '<th>Gerbang approval</th><th></th></tr>' +
    d.modules.map((m) => {
      const p = admin ? pending(m.module_no).length : 0;
      return `<tr><td><b>Modul ${trnNo(m.module_no)}</b> · ${esc(m.name)}</td><td class="small">${esc((TRN_NEED[m.module_no] || {}).label || '-')}</td>
        <td class="num">${num(m.passed)}</td>${admin ? `<td class="num">${p ? `<span style="color:var(--warn);font-weight:600">${p}</span>` : '0'}</td>` : ''}
        <td>${trnIsSmms(m.module_no) ? '<span class="small muted">Tidak berlaku (approval di SMMS)</span>' : m.gate_on ? `<span class="badge ok">Aktif</span><div class="small muted">${esc(m.gate_by || '')} · ${tgl(m.gate_at)}</div>` : '<span class="badge">Mati</span>'}</td>
        <td>${d.is_all && !trnIsSmms(m.module_no) ? `<button type="button" class="btn ${m.gate_on ? 'ghost' : 'primary'} small" data-trn-gate="${m.module_no}" data-on="${m.gate_on ? 0 : 1}" data-pending="${p}">${m.gate_on ? 'Matikan' : 'Nyalakan'}</button>` : ''}</td></tr>`;
    }).join('');

  $('trnAdmin').hidden = !admin;
  $('newTrnBtn').hidden = !admin;
  $('trnCfgBtn').hidden = !d.is_all;
  if (!$('trnTtdBtn')) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost'; b.id = 'trnTtdBtn'; b.textContent = 'Tanda tangan';
    b.addEventListener('click', () => trnTtdForm());
    $('trnCfgBtn').parentNode.insertBefore(b, $('trnCfgBtn'));
  }
  $('trnTtdBtn').hidden = !d.is_admin;
  if (!admin) return;

  // rekap karyawan × modul
  const q = $('trnSearch').value.trim().toLowerCase(), scope = $('trnScope').value;
  const rows = emps.filter((e) => {
    if (q && !`${e.name} ${e.department || ''}`.toLowerCase().includes(q)) return false;
    if (scope === 'NEED') return d.modules.some((m) => trnNeeds(e, m.module_no));
    if (scope === 'OWE') return d.modules.some((m) => trnNeeds(e, m.module_no) && !passedSet.has(`${e.id}:${m.module_no}`));
    if (scope === 'FIN') return trnTokens(e.pic).some((t) => t.startsWith('fin')) || active.some((c) => c.employee_id === e.id);
    return true;
  });
  $('trnMatrix').innerHTML = '<tr><th>Karyawan</th>' + d.modules.map((m) => `<th class="center" title="${esc(m.name)}">${trnShortNo(m.module_no)}</th>`).join('') + '</tr>' +
    (rows.length ? rows.slice(0, 300).map((e) => `<tr><td>${esc(e.name)}<div class="small muted">${esc([e.position, e.department].filter(Boolean).join(' · '))}</div></td>` +
      d.modules.map((m) => {
        const ok = passedSet.has(`${e.id}:${m.module_no}`), need = trnNeeds(e, m.module_no);
        return `<td class="center">${ok ? '<span class="badge ok">Lulus</span>' : need ? '<span class="badge amber">Wajib</span>' : '<span class="muted">—</span>'}</td>`;
      }).join('') + '</tr>').join('')
      : emptyRow(d.modules.length + 1, 'Tidak ada karyawan yang cocok dengan filter'));

  // sesi
  const ss = d.sessions || [];
  $('trnSessions').innerHTML = '<tr><th>Tanggal</th><th>Modul</th><th>Trainer · tempat</th><th class="num">Lulus / peserta</th><th></th></tr>' +
    (ss.length ? ss.map((s) => {
      const ok = s.results.filter((r) => r.passed).length;
      const mod = d.modules.find((m) => m.module_no === s.module_no) || {};
      return `<tr><td>${tgl(s.session_date)}</td><td><b>Modul ${trnNo(s.module_no)}</b> · ${esc(mod.name || '')}</td>
        <td>${esc(s.trainer_name)}<div class="small muted">${esc(s.location || '')}</div></td>
        <td class="num">${ok} / ${s.results.length}</td>
        <td><div class="row-gap" style="flex-wrap:nowrap"><button type="button" class="btn primary small" data-trn-results="${s.session_id}">Peserta</button>
          <button type="button" class="btn ghost small" data-trn-edit="${s.session_id}">Ubah</button>
          ${s.results.some((r) => r.cert_id || r.attempts_any) ? '' : `<button type="button" class="btn ghost small" data-trn-delses="${s.session_id}" title="Hapus sesi (hanya bila belum ada peserta yang mengerjakan post-test)">Hapus</button>`}</div></td></tr>`;
    }).join('') : emptyRow(5, 'Belum ada sesi training. Klik "+ Sesi training".'));

  // lulus tapi belum punya kode akses modul itu
  const empById = new Map(emps.map((e) => [e.id, e]));
  const accRows = active.map((c) => ({ c, e: empById.get(c.employee_id) })).filter((x) => x.e && !trnTokens(x.e.pic).includes('fin-super') && !trnNeeds(x.e, x.c.module_no));
  $('trnAccess').innerHTML = '<tr><th>Karyawan</th><th>Modul lulus</th><th>Kode modul saat ini</th><th>Belum punya</th><th></th></tr>' +
    (accRows.length ? accRows.map(({ c, e }) => {
      const miss = trnMissing(e, c.module_no);
      return `<tr><td>${esc(e.name)}<div class="small muted">${esc([e.position, e.department].filter(Boolean).join(' · '))}</div></td>
        <td><b>Modul ${trnNo(c.module_no)}</b> · ${esc((d.modules.find((m) => m.module_no === c.module_no) || {}).name || '')}<div class="small muted">${esc(c.cert_no)}</div></td>
        <td class="small">${esc(trnCodesFor(e, c.module_no).join(', ') || '—')}</td>
        <td class="small">${[miss.pic ? 'kode menu' : '', miss.author ? 'kode approval' : ''].filter(Boolean).join(' + ')}</td>
        <td>${d.is_all ? `<button type="button" class="btn primary small" data-trn-grant="${e.id}" data-mod="${c.module_no}">Beri akses</button>` : '<span class="small muted">Hanya FIN-SUPER</span>'}${TRN_NEED[c.module_no] && TRN_NEED[c.module_no].smms ? '<div class="small muted">Tag lapangan SMMS diisi di Fusion4</div>' : ''}</td></tr>`;
    }).join('') : emptyRow(5, 'Tidak ada. Semua yang lulus sudah punya kode akses modulnya.'));

  // bank soal & checklist per modul
  $('trnBank').innerHTML = `<tr><th>Modul</th><th class="num">Soal aktif</th><th>Checklist praktik</th><th></th></tr>` +
    d.modules.map((m) => {
      const ci = (m.check_items || []).filter((i) => i.is_active), short = Number(m.questions) < Number(d.quiz_count);
      return `<tr><td><b>Modul ${trnNo(m.module_no)}</b> · ${esc(m.name)}</td>
        <td class="num">${short ? `<span style="color:var(--warn);font-weight:600" title="Kurang dari ${num(d.quiz_count)} soal: post-test tidak bisa dimulai">${num(m.questions)}</span>` : num(m.questions)}</td>
        <td class="small">${ci.length ? `${ci.length} langkah` : '<span style="color:var(--warn)">Kosong</span>'}</td>
        <td><div class="row-gap" style="flex-wrap:nowrap"><button type="button" class="btn ghost small" data-trn-bank="${m.module_no}">Bank soal</button>
          <button type="button" class="btn ghost small" data-trn-ci="${m.module_no}">Checklist praktik</button></div></td></tr>`;
    }).join('');
}

function trnEmpList() {
  return `<datalist id="trnEmpList">${(cache.trn.employees || []).map((e) => `<option value="${esc(empOpt(e))}"></option>`).join('')}</datalist>`;
}
const trnReopen = (sid) => setTimeout(async () => { await loadTraining(); const ns = (cache.trn.sessions || []).find((x) => x.session_id === sid); if (ns) trnPeopleForm(ns); }, 50);
const trnMod = (no) => (cache.trn.modules || []).find((m) => m.module_no === no) || { check_items: [] };
const trnActiveItems = (no) => (trnMod(no).check_items || []).filter((i) => i.is_active);
const trnPracCount = (r, no) => { const it = trnActiveItems(no); return `${it.filter((i) => r.practice && r.practice[String(i.item_id)] === true).length}/${it.length}`; };

function trnSessionForm(s) {
  const d = cache.trn;
  const tr = s ? (d.employees || []).find((e) => e.id === s.trainer_id) : (d.employees || []).find((e) => e.id === d.me);
  openCash(s ? 'Ubah Sesi Training' : 'Sesi Training Baru', 'Setelah sesi dibuat, daftarkan peserta lewat tombol "Peserta". Peserta mengerjakan post-test sendiri dari akun masing-masing.', `
    ${trnEmpList()}
    <div class="row2"><div><label for="tModule">Modul</label><select id="tModule">${d.modules.map((m) => opt(m.module_no, `Modul ${trnNo(m.module_no)} · ${m.name}`, s ? s.module_no === m.module_no : false)).join('')}</select></div>
      <div><label for="tDate">Tanggal training</label><input type="date" id="tDate" value="${s ? s.session_date : today()}" required></div></div>
    <label for="tTrainer">Trainer (ketik nama)</label><input id="tTrainer" list="trnEmpList" value="${tr ? esc(empOpt(tr)) : ''}" required>
    <label for="tLoc">Tempat</label><input id="tLoc" value="${esc(s ? s.location || '' : '')}" placeholder="mis. Ruang meeting kantor Balikpapan / online">
    <label for="tNotes">Catatan</label><input id="tNotes" value="${esc(s ? s.notes || '' : '')}">`, s ? 'Simpan perubahan' : 'Buat sesi', async () => {
    const tid = empIdOf($('tTrainer').value);
    if (!tid) throw new Error('Pilih trainer dari daftar');
    const r = await api('fin_save_training_session', { p_session_id: s ? s.session_id : null, p_module_no: Number($('tModule').value),
      p_session_date: $('tDate').value, p_trainer_id: tid, p_location: fv('tLoc') || null, p_notes: fv('tNotes') || null });
    toast(s ? 'Sesi diperbarui' : 'Sesi dibuat, lanjut daftarkan peserta');
    if (!s) trnReopen(r.session_id);
  });
}

// Peserta sesi (admin): daftar, nilai post-test otomatis, checklist praktik, reset, hapus, tambah peserta
function trnPeopleForm(s) {
  const d = cache.trn, mod = trnMod(s.module_no), maxA = num(d.max_attempts);
  const auto = trnAuto(s.module_no), cfg = trnModCfg(s.module_no);
  const taken = new Set(s.results.map((r) => r.employee_id));
  const rows = s.results.length ? s.results.map((r) => `<tr><td>${esc(r.employee_name)}</td>
      <td class="num">${r.score == null ? '<span class="muted">—</span>' : `<b>${num(r.score)}</b>`}<div class="small muted">${r.attempts_used}/${maxA} percobaan</div></td>
      <td class="center">${auto ? trnPracScore(r) : (r.practice_ok ? '<span class="badge ok">Lulus</span>' : `<span class="small">${trnPracCount(r, s.module_no)}</span>`)}</td>
      <td>${r.passed ? (r.revoked_at ? '<span class="badge">Dicabut</span>' : `<span class="badge ok">Lulus</span><div class="small muted">${esc(r.cert_no || '')}</div>`) : '<span class="badge amber">Belum</span>'}${auto ? trnFinal(r) : ''}</td>
      <td><div class="row-gap" style="flex-wrap:nowrap">${auto
        ? `${r.practice_detail ? `<button type="button" class="btn ghost small" data-trn-rapor="${r.result_id}">Rapor</button>` : ''}<button type="button" class="btn ghost small" data-trn-adj="${r.result_id}">Koreksi</button>`
        : `<button type="button" class="btn primary small" data-trn-prac="${r.result_id}">Praktik</button>`}
        ${!r.passed && r.attempts_any > 0 ? `<button type="button" class="btn ghost small" data-trn-reset="${r.result_id}">Reset post-test</button>` : ''}
        ${r.cert_id && !r.revoked_at ? `<button type="button" class="btn ghost small" data-trn-cert="${r.cert_id}">Sertifikat</button>` : ''}
        ${!r.cert_id && !r.attempts_any ? `<button type="button" class="btn ghost small" data-trn-del="${r.result_id}">Hapus</button>` : ''}</div></td></tr>`).join('')
    : '<tr><td colspan="5" class="empty">Belum ada peserta</td></tr>';
  const owe = (d.employees || []).filter((e) => trnNeeds(e, s.module_no) && !taken.has(e.id) && !(d.certs || []).some((c) => !c.revoked_at && c.employee_id === e.id && c.module_no === s.module_no));
  openCash(`Peserta · Modul ${trnNo(s.module_no)} ${mod.name || ''}`, `${tgl(s.session_date)} · trainer ${s.trainer_name}. Nilai post-test dihitung server dari jawaban peserta (${num(d.quiz_count)} soal acak, ${num(d.quiz_minutes)} menit, maks ${maxA} percobaan). ${auto
    ? `Nilai praktik otomatis dari aplikasi latihan. Nilai akhir = ${num(cfg.w_test)}% post-test + ${num(cfg.w_practice)}% praktik. Lulus = nilai akhir ≥ ${num(d.pass_score)}, post-test ≥ ${num(cfg.min_test)}, dan praktik ≥ ${num(cfg.min_practice)}`
    : `Lulus = nilai ≥ ${num(d.pass_score)} dan semua checklist praktik tercentang`}; sertifikat terbit otomatis.`, `
    ${trnEmpList()}
    ${s.results.length ? `<div class="row-gap" style="justify-content:flex-end;margin-bottom:8px">${trnLatSiap(s.module_no) ? `<button type="button" class="btn ${auto ? 'ghost' : 'primary'} small" data-trn-lat="${s.session_id}">Kirim peserta ke aplikasi latihan</button>` : (trnIsSmms(s.module_no) ? '<span class="small muted" style="align-self:center">Aplikasi latihan modul ini belum tersedia</span>' : '')}${auto ? `<button type="button" class="btn primary small" data-trn-ambil="${s.session_id}">Ambil nilai praktik</button>` : ''}<button type="button" class="btn ghost small" data-trn-inv-all="${s.session_id}">Undangan PDF (${s.results.length} peserta)</button></div>` : ''}
    <div class="scroll"><table class="rpt"><tr><th>Peserta</th><th class="num">Post-test</th><th class="center">Praktik</th><th>Hasil</th><th></th></tr>${rows}</table></div>
    <div class="doc-box" style="margin-top:14px"><div class="doc-box-head"><b>Tambah peserta</b></div>
      <div class="row-gap" style="flex-wrap:nowrap"><input id="tEmp" list="trnEmpList" placeholder="Ketik nama lalu Enter / klik Tambah" style="flex:1">
        <button type="button" class="btn ghost small" id="tEmpAdd">Tambah</button></div>
      ${owe.length ? `<button type="button" class="btn ghost small" id="tEmpOwe" style="margin-top:8px">+ Semua yang wajib modul ini (${owe.length} orang)</button>` : ''}
      <div class="chips" id="tEmpChips" style="margin-top:10px"></div></div>`, 'Daftarkan peserta', async () => {
    if (!pickList.length) { if (s.results.length) return; throw new Error('Belum ada peserta yang dipilih. Ketik nama lalu klik Tambah.'); }
    const r = await api('fin_enroll_training', { p_session_id: s.session_id, p_employee_ids: pickList.map((e) => e.id) });
    toast(`${r.added} peserta didaftarkan`);
    trnReopen(s.session_id);
  });
  const pickList = [];
  const draw = () => {
    $('tEmpChips').innerHTML = pickList.length ? pickList.map((e, i) => `<span class="code-chip">${esc(e.name)} <button type="button" class="btn ghost small" data-chip-del="${i}" aria-label="Hapus ${esc(e.name)}">×</button></span>`).join('')
      : '<span class="small muted">Belum ada yang dipilih.</span>';
    $('cashSubmit').textContent = pickList.length ? `Daftarkan ${pickList.length} peserta` : (s.results.length ? 'Selesai' : 'Daftarkan peserta');
  };
  const add = (e) => { if (e && !taken.has(e.id) && !pickList.some((x) => x.id === e.id)) pickList.push(e); };
  const addTyped = () => {
    const id = empIdOf($('tEmp').value), e = (d.employees || []).find((x) => x.id === id);
    if (!e) { $('cashMsg').textContent = 'Pilih nama dari daftar'; return; }
    if (taken.has(e.id)) { $('cashMsg').textContent = `${e.name} sudah terdaftar di sesi ini`; return; }
    $('cashMsg').textContent = ''; add(e); $('tEmp').value = ''; draw();
  };
  $('tEmpAdd').addEventListener('click', addTyped);
  $('tEmp').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addTyped(); } });
  if ($('tEmpOwe')) $('tEmpOwe').addEventListener('click', () => { owe.forEach(add); draw(); });
  $('tEmpChips').addEventListener('click', (ev) => { const b = ev.target.closest('[data-chip-del]'); if (b) { pickList.splice(Number(b.dataset.chipDel), 1); draw(); } });
  draw();
}

function trnPracticeForm(s, r) {
  const items = trnActiveItems(s.module_no);
  openCash(`Checklist praktik · ${r.employee_name}`, `Modul ${trnNo(s.module_no)} · ${trnMod(s.module_no).name}. Centang langkah yang sudah dipraktikkan peserta di sistem dengan benar. Nilai post-test: ${r.score == null ? 'belum mengerjakan' : num(r.score)}.`, `
    ${items.length ? items.map((i) => `<label class="row-gap" style="flex-wrap:nowrap;font-weight:400;margin:8px 0"><input type="checkbox" data-prac-item="${i.item_id}" ${r.practice && r.practice[String(i.item_id)] === true ? 'checked' : ''} style="width:auto">
      <span>${i.seq}. ${esc(i.label)}</span></label>`).join('') : '<p class="muted">Checklist modul ini masih kosong. Isi dulu lewat "Checklist praktik" di tabel Bank soal.</p>'}
    <label for="tPNotes">Catatan trainer</label><input id="tPNotes" value="${esc(r.notes || '')}">`, items.length ? 'Simpan checklist' : '', async () => {
    const obj = {};
    document.querySelectorAll('#cashFields [data-prac-item]').forEach((c) => { obj[c.dataset.pracItem] = c.checked; });
    const x = await api('fin_set_training_practice', { p_result_id: r.result_id, p_items: obj, p_notes: fv('tPNotes') || null });
    toast(x.passed ? `Lulus · sertifikat ${x.cert_no} terbit` : x.practice_ok ? 'Praktik lulus · menunggu nilai post-test' : 'Checklist tersimpan');
    trnReopen(s.session_id);
  });
}

// ---- aplikasi latihan SMMS: kirim peserta sesi ke Google Sheet latihan ----
// Sheet latihan menyimpan daftar peserta + kode; peserta login di aplikasi latihan dengan nama + kode.
// SmartFin hanya MENGIRIM ke Sheet (atas tindakan trainer); aplikasi latihan tidak pernah membaca database ini.
function trnLatihanConfigForm(s) {
  api('fin_latihan_config').then((c) => {
    openCash('Pengaturan aplikasi latihan', 'Isi sekali saja. URL Web App dan Kunci SmartFin ada di Google Sheet latihan (tab _config). Kunci ini hanya untuk trainer, jangan dibagikan ke peserta.', `
      <label for="latUrl">URL Web App Google Sheet latihan</label><input id="latUrl" value="${esc(c.sheet_url || '')}" placeholder="https://script.google.com/macros/s/…/exec">
      <label for="latKey">Kunci SmartFin (tab _config)</label><input id="latKey" value="${esc(c.sheet_key || '')}" autocomplete="off" spellcheck="false">`, 'Simpan pengaturan', async () => {
      await api('fin_save_latihan_config', { p_sheet_url: fv('latUrl'), p_sheet_key: fv('latKey') });
      toast('Pengaturan aplikasi latihan disimpan');
      if (s) setTimeout(() => trnLatihanSend(s), 60);
    });
  }).catch((e) => toast(e.message, true));
}
// Kirim daftar peserta sesi ke Sheet latihan. Peserta yang sudah LULUS modul ini tidak dikirim,
// jadi otomatis hilang dari daftar login aplikasi latihan.
async function trnLatihanKirim(s, c) {
  const d = await api('fin_latihan_peserta', { p_session_id: s.session_id });
  const lulus = new Set((s.results || []).filter((r) => r.passed).map((r) => r.result_id));
  d.lulus = d.peserta.filter((p) => lulus.has(p.result_id));
  d.peserta = d.peserta.filter((p) => !lulus.has(p.result_id));
  let j;
  try {
    const res = await fetch(c.sheet_url, { method: 'POST', body: JSON.stringify({ action: 'peserta', key: c.sheet_key,
      session_id: d.session_id, module_no: d.module_no, peserta: d.peserta.map((p) => ({ result_id: p.result_id, nama: p.nama, kode: p.kode })) }) });
    j = await res.json();
  } catch (e) { throw new Error('Google Sheet latihan tidak bisa dihubungi. Cek URL Web App di Pengaturan dan pastikan akses "Anyone".'); }
  if (!j || j.ok !== true) throw new Error((j && j.message) || 'Sheet latihan menolak data');
  return d;
}
// Setelah sesi dihapus: kosongkan daftar peserta sesi itu di Sheet latihan (bila aplikasi latihan sudah diatur).
async function trnLatihanBersihkan(s) {
  if (!trnLatSiap(s.module_no)) return;
  try {
    const c = await api('fin_latihan_config');
    if (!c.sheet_url || !c.sheet_key) return;
    await fetch(c.sheet_url, { method: 'POST', body: JSON.stringify({ action: 'peserta', key: c.sheet_key, session_id: s.session_id, module_no: s.module_no, peserta: [] }) });
  } catch (e) { /* daftar login lama tidak bisa dipakai login lagi karena sesinya sudah tidak ada */ }
}
async function trnLatihanSend(s, btn) {
  if (!trnLatSiap(s.module_no)) { toast(`Aplikasi latihan Modul ${trnNo(s.module_no)} belum tersedia`, true); return; }
  const old = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Mengirim…'; }
  try {
    const c = await api('fin_latihan_config');
    if (!c.sheet_url || !c.sheet_key) { trnLatihanConfigForm(s); return; }
    const d = await trnLatihanKirim(s, c);
    trnLatihanResult(s, d, c);
  } catch (e) { toast(e.message, true); }
  finally { if (btn) { btn.disabled = false; btn.textContent = old; } }
}
function trnLatihanResult(s, d, c) {
  const mod = trnMod(s.module_no);
  openCash(`Aplikasi latihan · Modul ${trnNo(s.module_no)} ${mod.name || ''}`, `${d.peserta.length} peserta terkirim. Peserta membuka ${trnLatUrl(s.module_no, c)}, mengetik namanya, memilih "Modul ${trnNo(s.module_no)}", lalu login dengan password SMMS / Fusion4 masing-masing. Praktik, nilai praktik, dan post-test dikerjakan di aplikasi latihan.`, `
    <div class="row-gap" style="justify-content:space-between;margin-bottom:8px"><a href="${esc(trnLatUrl(s.module_no, c))}" target="_blank" rel="noopener" class="btn ghost small">Buka aplikasi latihan ↗</a>
      <button type="button" class="btn ghost small" data-trn-lat-cfg="${s.session_id}">Pengaturan</button></div>
    <div class="scroll"><table class="rpt"><tr><th>Peserta terkirim</th><th>Login di aplikasi latihan</th></tr>${d.peserta.map((p) => `<tr><td>${esc(p.nama)}</td><td class="small">${esc(p.nama)} · Modul ${trnNo(s.module_no)} + password SMMS</td></tr>`).join('')}</table></div>
    ${d.lulus && d.lulus.length ? `<p class="small" style="margin-top:10px">Sudah lulus, tidak ditampilkan lagi di aplikasi latihan: ${d.lulus.map((p) => esc(p.nama)).join(', ')}</p>` : ''}
    <p class="small muted" style="margin-top:10px">Peserta baru ditambahkan atau dihapus? Klik "Kirim peserta ke aplikasi latihan" lagi.</p>`, '', null);
}

// Ambil nilai praktik dari Google Sheet latihan lalu simpan ke database (nilai akhir & sertifikat dihitung server).
async function trnAmbilNilai(s, btn) {
  const old = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Mengambil nilai…'; }
  try {
    const c = await api('fin_latihan_config');
    if (!c.sheet_url || !c.sheet_key) { trnLatihanConfigForm(null); throw new Error('Isi pengaturan aplikasi latihan dulu'); }
    let j;
    try {
      const res = await fetch(c.sheet_url, { method: 'POST', body: JSON.stringify({ action: 'nilai', key: c.sheet_key, session_id: s.session_id }) });
      j = await res.json();
    } catch (e) { throw new Error('Google Sheet latihan tidak bisa dihubungi. Cek URL Web App di Pengaturan.'); }
    if (!j || j.ok !== true) throw new Error((j && j.message) || 'Sheet latihan menolak permintaan');
    const list = j.peserta || [];
    const r = await api('fin_set_training_practice_auto', { p_session_id: s.session_id,
      p_items: list.map((x) => ({ result_id: Number(x.result_id), nilai: x.nilai, status: x.status, detail: Object.assign({}, x.detail, { mulai: x.mulai, selesai: x.selesai }) })) });
    const belum = list.filter((x) => x.status !== 'SELESAI').map((x) => `${x.nama} (${x.status === 'BELUM' ? 'belum mulai' : 'belum klik Selesai'})`);
    // Peserta yang kini lulus dihapus dari daftar login aplikasi latihan.
    let hilang = 0;
    try {
      await loadTraining();
      const ns = (cache.trn.sessions || []).find((x) => x.session_id === s.session_id);
      if (ns) { const dd = await trnLatihanKirim(ns, c); hilang = (dd.lulus || []).length; }
    } catch (e) { /* daftar login diperbarui saat Kirim berikutnya */ }
    toast(`${r.updated} nilai praktik disimpan` + (hilang ? ` · ${hilang} peserta lulus dihapus dari daftar login latihan` : '') +
      (belum.length ? ` · belum selesai: ${belum.join(', ')}` : ''), belum.length > 0);
    trnReopen(s.session_id);
  } catch (e) { toast(e.message, true); }
  finally { if (btn) { btn.disabled = false; btn.textContent = old; } }
}
function trnAdjustForm(s, r) {
  openCash(`Koreksi nilai praktik · ${r.employee_name}`, `Nilai otomatis: ${r.practice_auto == null ? 'belum ada' : num(r.practice_auto)}. Koreksi dipakai bila ada kendala di luar kendali peserta (misal internet/aplikasi error). Nilai otomatis tetap tersimpan; kosongkan nilai untuk kembali ke nilai otomatis.`, `
    ${r.practice_reason ? `<p class="small" style="color:var(--warn)">Koreksi sebelumnya: ${esc(r.practice_reason)}</p>` : ''}
    <label for="tAdjScore">Nilai praktik (0–100)</label><input id="tAdjScore" inputmode="decimal" value="${r.practice_reason && r.practice_score != null ? esc(num(r.practice_score)) : ''}" placeholder="kosongkan = pakai nilai otomatis">
    <label for="tAdjReason">Alasan koreksi (wajib bila nilai diisi)</label><textarea id="tAdjReason" rows="3" placeholder="Contoh: koneksi peserta putus saat Tugas 2, keputusan approval tidak tersimpan"></textarea>`, 'Simpan koreksi', async () => {
    const v = fv('tAdjScore');
    const x = await api('fin_adjust_training_practice', { p_result_id: r.result_id, p_score: v === '' ? null : parseNum(v), p_reason: fv('tAdjReason') });
    toast(v === '' ? 'Kembali ke nilai otomatis' : `Nilai praktik dikoreksi · nilai akhir ${x.final_score == null ? '—' : num(x.final_score)}`);
    trnReopen(s.session_id);
  });
}
function trnRapor(s, r) {
  const d = r.practice_detail || {}, tabel = (t) => !t ? '' : `<div class="doc-box" style="margin-top:12px"><div class="doc-box-head"><b>${esc(t.judul)}</b> <span class="badge">${num(t.nilai)} / 100</span></div>
    <div class="scroll"><table class="rpt"><tr><th>Aspek</th><th>Keterangan</th><th class="num">Poin</th></tr>${(t.rincian || []).map((x) => `<tr><td>${esc(x.label)}</td><td class="small">${esc(x.ket)}</td><td class="num">${x.maks ? `${num(x.poin)}/${num(x.maks)}` : num(x.poin)}</td></tr>`).join('')}</table></div></div>`;
  openCash(`Rapor praktik · ${r.employee_name}`, `Nilai praktik ${r.practice_score == null ? '—' : num(r.practice_score)}${r.practice_reason ? ' (dikoreksi trainer)' : ''} · otomatis ${r.practice_auto == null ? '—' : num(r.practice_auto)} · status ${r.practice_status || '-'}${d.mulai ? ' · mulai ' + esc(d.mulai) : ''}${d.selesai ? ' · selesai ' + esc(d.selesai) : ''}`,
    `${r.practice_reason ? `<p class="small" style="color:var(--warn)">Koreksi: ${esc(r.practice_reason)}</p>` : ''}${Object.keys(d).filter((k) => d[k] && d[k].rincian).map((k) => tabel(d[k])).join('')}`, '', null);
}

// ---- post-test peserta ----
const trnAns = {};
let trnTimer = null;
async function trnStartQuiz(resultId) {
  const q = await api('fin_start_training_quiz', { p_result_id: Number(resultId) });
  const my = (cache.trn.my_sessions || []).find((x) => x.result_id === Number(resultId)) || {};
  const ans = trnAns[q.attempt_id] || (trnAns[q.attempt_id] = new Array(q.total).fill(null));
  const skew = Date.now() - new Date(q.server_now).getTime(), end = new Date(q.expires_at).getTime() + skew;
  const letters = ['A', 'B', 'C', 'D'];
  openCash(`Post-test · Modul ${trnNo(my.module_no || '')} ${my.module_name || ''}`, `${q.total} soal pilihan ganda. Nilai lulus ${num(cache.trn.pass_score)}. Jawaban dinilai otomatis saat dikirim; bila waktu habis jawaban terkirim sendiri. Menutup jendela ini tidak menghentikan waktu.`, `
    <div class="qz-bar"><span>Sisa waktu <b id="qzTimer">--:--</b></span><span id="qzCount"></span></div>
    <div id="qzBody">${q.questions.map((it) => `<fieldset class="qz-q"><legend><b>${it.no}.</b> ${esc(it.question)}</legend>
      ${it.options.map((o, k) => `<label class="qz-opt"><input type="radio" name="qz${it.no}" value="${k}" ${ans[it.no - 1] === k ? 'checked' : ''}><span><b>${letters[k]}.</b> ${esc(o)}</span></label>`).join('')}</fieldset>`).join('')}</div>`,
    'Kirim jawaban', async () => {
      const blank = ans.filter((a) => a == null).length;
      if (blank && Date.now() < end && !confirm(`${blank} soal belum dijawab dan akan dihitung salah. Kirim sekarang?`)) throw new Error('Pengiriman dibatalkan. Lengkapi jawaban dulu.');
      clearInterval(trnTimer);
      const r = await api('fin_submit_training_quiz', { p_attempt_id: q.attempt_id, p_answers: ans });
      delete trnAns[q.attempt_id];
      setTimeout(() => trnQuizResult(r, my), 80);
    });
  const count = () => { $('qzCount').textContent = `${ans.filter((a) => a != null).length} / ${q.total} terjawab`; };
  $('qzBody').addEventListener('change', (ev) => { const m = ev.target.name && ev.target.name.match(/^qz(\d+)$/); if (m) { ans[Number(m[1]) - 1] = Number(ev.target.value); count(); } });
  count();
  clearInterval(trnTimer);
  const tick = () => {
    if (!$('qzTimer') || !$('cashDialog').open) { clearInterval(trnTimer); return; }
    const left = Math.max(0, Math.round((end - Date.now()) / 1000));
    $('qzTimer').textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
    $('qzTimer').style.color = left <= 60 ? 'var(--danger)' : '';
    if (left <= 0) { clearInterval(trnTimer); toast('Waktu habis, jawaban dikirim'); $('cashForm').requestSubmit(); }
  };
  tick(); trnTimer = setInterval(tick, 1000);
}
function trnQuizResult(r, my) {
  const ok = r.quiz_passed;
  openCash(ok ? 'Post-test lulus' : 'Post-test belum lulus', `Modul ${trnNo(my.module_no || '')} ${my.module_name || ''}`, `
    <div class="kpis" style="margin:0"><div class="kpi${ok ? '' : ' alert'}"><div class="k-label">Nilai percobaan ini</div><div class="k-val">${num(r.score)}</div><div class="k-sub">${r.correct} dari ${r.total} benar · lulus ≥ ${num(r.pass_score)}</div></div>
      <div class="kpi"><div class="k-label">Nilai terbaik</div><div class="k-val">${num(r.best)}</div><div class="k-sub">${r.practice_ok ? 'Praktik sudah lulus' : 'Praktik menunggu trainer'}</div></div></div>
    <p style="margin-top:14px">${r.passed ? `Selamat, Anda lulus modul ini. Sertifikat <b>${esc(r.cert_no || '')}</b> sudah terbit dan bisa dicetak di "Sertifikat saya".`
      : ok ? 'Post-test lulus. Sertifikat terbit otomatis setelah trainer mencentang semua checklist praktik Anda.'
      : 'Pelajari lagi materi modul ini, lalu coba lagi bila masih ada sisa percobaan. Bila percobaan habis, hubungi trainer untuk remedial.'}</p>`, '', null);
}

async function trnBankForm(no) {
  const list = await api('fin_training_questions', { p_module_no: no });
  const m = trnMod(no), act = list.filter((x) => x.is_active).length;
  openCash(`Bank soal · Modul ${trnNo(no)} ${m.name || ''}`, `${act} soal aktif · tiap post-test mengambil ${num(cache.trn.quiz_count)} soal acak dan urutan pilihannya diacak. Soal nonaktif tidak dipakai lagi.`, `
    <div class="row-gap" style="margin-bottom:10px"><button type="button" class="btn primary small" data-trn-q="new" data-mod="${no}">+ Soal</button></div>
    <div class="scroll"><table class="rpt"><tr><th>#</th><th>Soal</th><th>Kunci</th><th>Status</th><th></th></tr>
    ${list.length ? list.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.question)}</td><td class="small">${'ABCD'[x.answer_idx]}. ${esc(x.options[x.answer_idx])}</td>
      <td>${x.is_active ? '<span class="badge ok">Aktif</span>' : '<span class="badge">Nonaktif</span>'}</td>
      <td><button type="button" class="btn ghost small" data-trn-q="${x.question_id}" data-mod="${no}">Ubah</button></td></tr>`).join('') : '<tr><td colspan="5" class="empty">Belum ada soal</td></tr>'}</table></div>`, '', null);
  cache.trnBank = { no, list };
}
function trnQuestionForm(no, x) {
  const o = x ? x.options : ['', '', '', ''];
  openCash(x ? 'Ubah soal' : 'Soal baru', `Modul ${trnNo(no)} · ${trnMod(no).name}. Pilih satu kunci jawaban yang benar.`, `
    <label for="tQ">Pertanyaan</label><textarea id="tQ" rows="3" required>${esc(x ? x.question : '')}</textarea>
    ${o.map((v, k) => `<label for="tO${k}">Pilihan ${'ABCD'[k]}</label><div class="row-gap" style="flex-wrap:nowrap"><input type="radio" name="tAns" value="${k}" ${x && x.answer_idx === k ? 'checked' : ''} style="width:auto" aria-label="Kunci ${'ABCD'[k]}"><input id="tO${k}" value="${esc(v)}" required style="flex:1"></div>`).join('')}
    <p class="small muted">Bulatan di kiri = kunci jawaban.</p>
    <label for="tExp">Penjelasan (opsional, untuk trainer)</label><input id="tExp" value="${esc(x ? x.explanation || '' : '')}">
    <label class="row-gap" style="flex-wrap:nowrap;font-weight:400;margin-top:10px"><input type="checkbox" id="tAct" ${!x || x.is_active ? 'checked' : ''} style="width:auto"> Soal aktif</label>`, 'Simpan soal', async () => {
    const k = document.querySelector('#cashFields input[name=tAns]:checked');
    if (!k) throw new Error('Pilih kunci jawaban (bulatan di kiri pilihan)');
    await api('fin_save_training_question', { p_question_id: x ? x.question_id : null, p_module_no: no, p_question: fv('tQ'),
      p_options: [0, 1, 2, 3].map((i) => fv('tO' + i)), p_answer_idx: Number(k.value), p_explanation: fv('tExp') || null, p_is_active: $('tAct').checked });
    toast('Soal tersimpan');
    setTimeout(() => trnBankForm(no).catch((e) => toast(e.message, true)), 80);
  });
}
function trnChecklistForm(no) {
  const items = trnActiveItems(no);
  const row = (i) => `<div class="row-gap trn-ci" style="flex-wrap:nowrap;margin:6px 0" data-item-id="${i ? i.item_id : ''}"><input value="${esc(i ? i.label : '')}" placeholder="Langkah praktik" style="flex:1" aria-label="Langkah praktik">
    <button type="button" class="btn ghost small" data-ci-del aria-label="Hapus langkah">×</button></div>`;
  openCash(`Checklist praktik · Modul ${trnNo(no)} ${trnMod(no).name}`, 'Langkah yang harus dipraktikkan peserta di sistem. Menambah langkah membuat peserta yang sudah lulus perlu dicentang lagi (sertifikatnya dicabut sementara).', `
    <div id="tCiList">${(items.length ? items : [null]).map(row).join('')}</div>
    <button type="button" class="btn ghost small" id="tCiAdd" style="margin-top:6px">+ Langkah</button>`, 'Simpan checklist', async () => {
    const arr = [...document.querySelectorAll('#tCiList .trn-ci')].map((d) => ({ item_id: d.dataset.itemId ? Number(d.dataset.itemId) : null, label: d.querySelector('input').value.trim() })).filter((x) => x.label);
    if (!arr.length) throw new Error('Isi minimal satu langkah');
    const before = items.map((i) => i.item_id), keep = arr.filter((x) => x.item_id).map((x) => x.item_id);
    if ((arr.some((x) => !x.item_id) || before.some((id) => !keep.includes(id))) && !confirm('Checklist berubah. Status praktik semua peserta modul ini dihitung ulang; yang belum mencentang langkah baru menjadi belum lulus. Lanjut?')) throw new Error('Dibatalkan');
    await api('fin_save_training_check_items', { p_module_no: no, p_items: arr });
    toast('Checklist tersimpan');
  });
  $('tCiAdd').addEventListener('click', () => { $('tCiList').insertAdjacentHTML('beforeend', row(null)); $('tCiList').lastElementChild.querySelector('input').focus(); });
  $('tCiList').addEventListener('click', (ev) => { const b = ev.target.closest('[data-ci-del]'); if (b) b.closest('.trn-ci').remove(); });
}

// Font sertifikat (TTF di assets/fonts) — di-cache sebagai base64, didaftarkan ulang tiap dokumen jsPDF baru.
let certFontData = null;
async function certFonts() {
  if (certFontData) return certFontData;
  const files = { CormorantSB: 'Cormorant-SemiBold', CormorantB: 'Cormorant-Bold', CormorantI: 'Cormorant-Italic', Vibes: 'GreatVibes' };
  const b64 = (buf) => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const out = {};
  await Promise.all(Object.entries(files).map(async ([k, f]) => {
    const r = await fetch(`assets/fonts/${f}.ttf`);
    if (!r.ok) throw new Error('font ' + f);
    out[k] = b64(await r.arrayBuffer());
  }));
  return (certFontData = out);
}
const tglPanjang = (ts, withTime) => {
  if (!ts) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) ts += 'T00:00:00+08:00';
  const o = { timeZone: 'Asia/Makassar', day: '2-digit', month: 'long', year: 'numeric' };
  if (withTime) Object.assign(o, { hour: '2-digit', minute: '2-digit', hour12: false });
  const p = new Intl.DateTimeFormat('id-ID', o).formatToParts(new Date(ts));
  const g = (t) => (p.find((x) => x.type === t) || {}).value || '';
  return `${g('day')} ${g('month')} ${g('year')}${withTime ? `, ${g('hour')}:${g('minute')} WITA` : ''}`;
};

function trnSigPng(src) {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => {
      try {
        const cv = document.createElement('canvas'); cv.width = im.naturalWidth; cv.height = im.naturalHeight;
        cv.getContext('2d').drawImage(im, 0, 0); resolve(cv.toDataURL('image/png'));
      } catch (e) { resolve(null); }
    };
    im.onerror = () => resolve(null);
    im.src = src;
  });
}
async function printTrainingCert(id) {
  const [c] = await Promise.all([api('fin_training_cert', { p_cert_id: Number(id) }), loadPdfLib()]);
  const logo = await logoDataUrl().catch(() => null);
  const fonts = await certFonts().catch(() => null);
  // Tanda tangan diubah dulu ke PNG RGBA standar lewat canvas (PNG berpalet bisa membuat PDF rusak di Acrobat).
  c.trainer_sig = await trnSigPng(c.trainer_sig); c.director_sig = await trnSigPng(c.director_sig);
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const W = 297, H = 210, CX = W / 2;
  const NAVY = [20, 33, 61], GOLD = [168, 130, 63], MUTED = [111, 106, 96], INK = [43, 43, 43], PAPER = [251, 246, 234];
  const APP = trnIsSmms(c.module_no) ? { short: 'SMMS', long: 'Smart Material Management System' } : { short: 'SmartFin', long: 'Smart Financial System' };
  // font: Cormorant (serif) + Great Vibes (script); fallback ke font bawaan jika gagal dimuat
  const F = fonts ? { sb: ['CormorantSB', 'normal'], b: ['CormorantB', 'normal'], i: ['CormorantI', 'normal'], script: ['Vibes', 'normal'] }
    : { sb: ['times', 'bold'], b: ['times', 'bold'], i: ['times', 'italic'], script: ['times', 'italic'] };
  if (fonts) Object.entries(fonts).forEach(([k, d]) => { doc.addFileToVFS(k + '.ttf', d); doc.addFont(k + '.ttf', k, 'normal'); });
  F.sans = ['helvetica', 'normal']; F.sansB = ['helvetica', 'bold'];
  // teks dengan letter-spacing + perataan manual (jsPDF tidak menghitung charSpace saat align)
  const width = (t, f, size, cs = 0) => { doc.setFont(...f); doc.setFontSize(size); return doc.getTextWidth(t) + cs * Math.max(0, t.length - 1); };
  const T = (t, x, y, f, size, color = INK, o = {}) => {
    t = String(t ?? ''); const cs = o.cs || 0, w = width(t, f, size, cs);
    const x0 = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
    doc.setTextColor(...color); doc.text(t, x0, y, cs ? { charSpace: cs } : undefined);
    return w;
  };
  const alpha = (a, fn) => { doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: a, 'stroke-opacity': a })); fn(); doc.restoreGraphicsState(); };

  // kertas + pola diagonal halus
  doc.setFillColor(...PAPER); doc.rect(0, 0, W, H, 'F');
  alpha(0.05, () => {
    doc.setDrawColor(...NAVY); doc.setLineWidth(0.12);
    for (let d = -H; d < W; d += 5) { doc.line(d, 0, d + H, H); doc.line(d + H, 0, d, H); }
  });
  // pita kiri + bingkai emas ganda
  doc.setFillColor(...NAVY); doc.rect(0, 0, 5, H, 'F');
  doc.setFillColor(...GOLD); doc.rect(5.6, 0, 0.8, H, 'F');
  doc.setDrawColor(...GOLD); doc.setLineWidth(0.55); doc.rect(9, 9, W - 18, H - 18);
  doc.setLineWidth(0.18); doc.rect(11.2, 11.2, W - 22.4, H - 22.4);
  // ornamen sudut (viewBox 120 → 22 mm)
  const corner = (ox, oy, sx, sy) => {
    const k = 22 / 120, P = (x, y) => [ox + sx * x * k, oy + sy * y * k];
    doc.setDrawColor(...GOLD);
    doc.setLineWidth(0.4); doc.moveTo(...P(4, 116)); doc.lineTo(...P(4, 4)); doc.lineTo(...P(116, 4)); doc.stroke();
    doc.setLineWidth(0.2); doc.moveTo(...P(12, 116)); doc.lineTo(...P(12, 12)); doc.lineTo(...P(116, 12)); doc.stroke();
    doc.setLineWidth(0.4); doc.moveTo(...P(12, 46)); doc.curveTo(...P(30, 46), ...P(46, 30), ...P(46, 12)); doc.stroke();
    doc.setLineWidth(0.25); doc.moveTo(...P(20, 38)); doc.curveTo(...P(30, 36), ...P(36, 30), ...P(38, 20)); doc.stroke();
    doc.setFillColor(...GOLD); doc.circle(...P(24, 24), 4 * k, 'F');
  };
  corner(11, 11, 1, 1); corner(W - 11, 11, -1, 1); corner(11, H - 11, 1, -1); corner(W - 11, H - 11, -1, -1);
  // watermark logo
  if (logo) alpha(0.035, () => doc.addImage(logo, 'PNG', CX - 47.5, 109 - 47, 95, 94.2));

  // kepala
  if (logo) doc.addImage(logo, 'PNG', 26, 16, 13, 13);
  T('PT Bilal Mitra Aryatama', 42, 22.3, F.b, 15, NAVY);
  T(`${APP.short} · ${APP.long}`.toUpperCase(), 42, 27.2, F.sans, 7, MUTED, { cs: 0.55 });
  T('NOMOR SERTIFIKAT', W - 26, 20, F.sans, 6.5, MUTED, { cs: 0.55, align: 'right' });
  T(c.cert_no, W - 26, 25.6, F.sb, 12.5, NAVY, { align: 'right' });

  // judul
  T('SERTIFIKAT KOMPETENSI', CX, 37.5, F.sansB, 7.5, GOLD, { cs: 1.75, align: 'center' });
  T('TRAINING PENGGUNA', CX, 52, F.sb, 40, NAVY, { cs: 2.1, align: 'center' });
  T(`${APP.long} — ${APP.short}`, CX, 60.5, F.i, 15, MUTED, { align: 'center' });
  // pemisah ◆
  doc.setDrawColor(...GOLD); doc.setLineWidth(0.25);
  doc.line(CX - 38, 67.5, CX - 4, 67.5); doc.line(CX + 4, 67.5, CX + 38, 67.5);
  doc.setFillColor(...GOLD); doc.moveTo(CX, 66.1); doc.lineTo(CX + 1.4, 67.5); doc.lineTo(CX, 68.9); doc.lineTo(CX - 1.4, 67.5); doc.fill();
  T('DENGAN BANGGA DIBERIKAN KEPADA', CX, 73, F.sans, 7.5, MUTED, { cs: 1.05, align: 'center' });

  // nama (mengecil otomatis bila panjang)
  const nm = String(c.employee_name || '');
  let ns = 56; while (ns > 28 && width(nm, F.script, ns) > 200) ns -= 2;
  T(nm, CX, 90, F.script, ns, NAVY, { align: 'center' });
  doc.setDrawColor(...GOLD); doc.setLineWidth(0.22); doc.line(CX - 60, 96.5, CX + 60, 96.5);
  T(([c.position, c.department].filter(Boolean).join(' · ') || ' ').toUpperCase(), CX, 101.3, F.sans, 8.5, MUTED, { cs: 0.5, align: 'center' });

  // kalimat + modul
  const s1 = 'atas keberhasilannya mengikuti dan dinyatakan ', s2 = 'lulus', s3 = ` training penggunaan aplikasi ${APP.short} untuk modul`;
  const bw = width(s1, F.i, 13.5) + width(s2, F.b, 13.5) + width(s3, F.i, 13.5);
  let bx = CX - bw / 2;
  bx += T(s1, bx, 110, F.i, 13.5, INK); bx += T(s2, bx, 110, F.b, 13.5, NAVY); T(s3, bx, 110, F.i, 13.5, INK);
  const badge = trnIsSmms(c.module_no) ? `SMMS · MODUL ${c.module_no - 10}` : `MODUL ${c.module_no}`, bdw = width(badge, F.sansB, 7, 0.9) + 5.2, mn = String(c.module_name || '');
  const mw = bdw + 3 + width(mn, F.b, 20); let mx = CX - mw / 2;
  doc.setFillColor(...NAVY); doc.rect(mx, 114.6, bdw, 5.2, 'F');
  T(badge, mx + 2.6, 118.2, F.sansB, 7, [255, 255, 255], { cs: 0.9 });
  T(mn, mx + bdw + 3, 119.6, F.b, 20, NAVY);

  // detail
  // Modul nilai praktik otomatis: nilai sertifikat = nilai akhir (bobot post-test + praktik), rinciannya ikut dicetak.
  const auto = trnAuto(c.module_no), cfgM = trnModCfg(c.module_no);
  const rr = !cache.trn ? null : ((cache.trn.sessions || []).flatMap((x) => x.results || []).find((r) => r.cert_id === c.cert_id)
    || (cache.trn.my_sessions || []).find((r) => r.module_no === c.module_no && r.passed));
  const det = auto
    ? [['TANGGAL TRAINING', tglPanjang(c.session_date)], [`NILAI AKHIR`, `${num(c.score)} / 100`],
       ['POST-TEST · PRAKTIK', rr && rr.score != null && rr.practice_score != null ? `${num(rr.score)} · ${num(rr.practice_score)}` : 'Lulus'],
       ['KODE AKSES TERKAIT', (TRN_NEED[c.module_no] || {}).label || '-']]
    : [['TANGGAL TRAINING', tglPanjang(c.session_date)], ['NILAI POST-TEST', `${num(c.score)} / 100`],
       ['PRAKTIK DI SISTEM', 'Lulus'], ['KODE AKSES TERKAIT', (TRN_NEED[c.module_no] || {}).label || '-']];
  det.forEach(([k, v], i) => {
    const x = 26 + (i % 2) * 45, y = 177 + Math.floor(i / 2) * 11.3;
    T(k, x, y, F.sans, 6, MUTED, { cs: 0.6 }); T(v, x, y + 5, F.b, 12.5, NAVY);
  });

  // stempel emas
  const sx = 148, sy = 177, R = 19;
  doc.setDrawColor(...GOLD); doc.setLineWidth(0.1);
  [[86, 36, 6], [80, 36, 5], [74, 30, 4]].forEach(([r, n, a]) => {
    for (let i = 0; i <= 720; i++) {
      const t = i / 720 * 2 * Math.PI, rr = (r + a * Math.sin(n * t) * Math.cos(t)) * R / 100;
      const x = sx + rr * Math.cos(t), y = sy + rr * Math.sin(t);
      i ? doc.lineTo(x, y) : doc.moveTo(x, y);
    }
    doc.stroke();
  });
  doc.setFillColor(255, 250, 240); doc.setLineWidth(0.3); doc.circle(sx, sy, R * 0.64, 'FD');
  doc.setLineWidth(0.12); doc.setLineDashPattern([0.3, 0.5], 0); doc.circle(sx, sy, R * 0.58, 'S'); doc.setLineDashPattern([], 0);
  T('CERTIFIED', sx, sy - 4.2, F.sans, 5, GOLD, { cs: 0.7, align: 'center' });
  T(APP.short, sx, sy + 2, F.b, 17, NAVY, { align: 'center' });
  T(String(new Date(c.issued_at || Date.now()).getFullYear()), sx, sy + 6.2, F.sans, 5, GOLD, { cs: 0.7, align: 'center' });

  // tanda tangan
  // Gambar tanda tangan (finance.training_signature) bila ada; selain itu nama ditulis dengan huruf tulisan tangan.
  const sig = (x, name, role, img) => {
    const nmS = String(name || ''); let ss = 19; while (ss > 11 && width(nmS, F.script, ss) > 34) ss -= 1;
    let ok = false;
    if (img) {
      try {
        const pr = doc.getImageProperties(img); let w = 38, h = w * pr.height / pr.width;
        if (h > 16) { h = 16; w = h * pr.width / pr.height; }
        doc.addImage(img, 'PNG', x + 17 - w / 2, 182.6 - h, w, h); ok = true;
      } catch (e) { ok = false; }
    }
    if (!ok && nmS) T(nmS, x + 17, 179.5, F.script, ss, [42, 58, 102], { align: 'center' });
    doc.setDrawColor(...NAVY); doc.setLineWidth(0.22); doc.line(x, 183, x + 34, 183);
    T(nmS || ' ', x + 17, 187.6, F.b, 11, NAVY, { align: 'center' });
    T(role.toUpperCase(), x + 17, 192.6, F.sans, 6, MUTED, { cs: 0.5, align: 'center' });
  };
  sig(168, c.trainer_name, `Trainer ${APP.short}`, c.trainer_sig);
  sig(208, c.director_name, 'Director', c.director_sig);

  // QR verifikasi
  const qr = window.qrcode(0, 'M'); qr.addData(verifyUrl(c.sign_code)); qr.make();
  const n = qr.getModuleCount(), qs = 19.8, cell = qs / n, qx = 249.6, qy = 162.6;
  doc.setFillColor(255, 253, 247); doc.setDrawColor(...GOLD); doc.setLineWidth(0.2); doc.rect(qx - 1.6, qy - 1.6, qs + 3.2, qs + 3.2, 'FD');
  doc.setFillColor(...NAVY);
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) doc.rect(qx + k * cell, qy + r * cell, cell + 0.02, cell + 0.02, 'F');
  T('PINDAI UNTUK VERIFIKASI', qx + qs / 2, 187, F.sans, 5, MUTED, { cs: 0.3, align: 'center' });
  T(c.sign_code, qx + qs / 2, 192.6, F.sans, 5, NAVY, { align: 'center' });

  if (c.revoked_at) alpha(0.85, () => { doc.setTextColor(180, 53, 42); doc.setFont('helvetica', 'bold'); doc.setFontSize(60); doc.text('DICABUT', CX, H / 2 + 10, { align: 'center', angle: 20 }); });
  T(`DOKUMEN ELEKTRONIK SMARTFIN · DITERBITKAN ${tglPanjang(c.issued_at, true)}`.toUpperCase(), CX, 204, F.sans, 5.8, MUTED, { cs: 0.55, align: 'center' });
  doc.save(`${c.cert_no.replace(/\//g, '-')}_${c.employee_name.replace(/[^A-Za-z0-9]+/g, '_')}.pdf`);
  return c;
}

// ---- undangan training (satu surat resmi PDF + daftar peserta) ----
const INV_PREP_SMMS = ['Akun Portal SMMS aktif (nama & password yang sama dipakai login halaman Training SmartFin untuk post-test)',
  'HP / laptop dengan koneksi internet (browser Chrome/Edge terbaru)', 'QR Badge / wajah sudah terdaftar (untuk modul lapangan)'];
const INV_PREP = ['Akun SmartFin aktif dan sudah bisa login', 'Laptop dengan koneksi internet (browser Chrome/Edge terbaru)', 'Contoh dokumen transaksi sesuai modul (bila ada)'];
const hariTgl = (d) => {
  if (!d) return '';
  const p = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Makassar', weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })
    .formatToParts(new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? d + 'T00:00:00+08:00' : d));
  const g = (t) => (p.find((x) => x.type === t) || {}).value || '';
  return `${g('weekday')}, ${g('day')} ${g('month')} ${g('year')}`;
};

function trnInviteForm(s) {
  const d = cache.trn, mod = trnMod(s.module_no), key = 'trnInv:' + s.session_id, people = s.results || [];
  if (!people.length) return toast('Belum ada peserta di sesi ini', true);
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(key) || '{}'); } catch (e) { saved = {}; }
  const v = Object.assign({ start: '09:00', end: '12:00', date: today(), signer: d.director_name || '', role: 'Director', contact: s.trainer_name || '', prep: (trnIsSmms(s.module_no) ? INV_PREP_SMMS : INV_PREP).join('\n') }, saved);
  openCash(`Undangan · Modul ${trnNo(s.module_no)} ${mod.name || ''}`, `${hariTgl(s.session_date)} · ${s.location || 'tempat belum diisi'} · trainer ${s.trainer_name}. ` +
    `Satu surat undangan berisi daftar ${people.length} peserta. Isian di bawah diingat untuk sesi ini.`, `
    <div class="row2"><div><label for="iStart">Jam mulai</label><input type="time" id="iStart" value="${esc(v.start)}" required></div>
      <div><label for="iEnd">Jam selesai</label><input type="time" id="iEnd" value="${esc(v.end)}" required></div></div>
    <div class="row2"><div><label for="iDate">Tanggal surat</label><input type="date" id="iDate" value="${esc(v.date)}" required></div>
      <div><label for="iContact">Narahubung</label><input id="iContact" value="${esc(v.contact)}" placeholder="mis. CRV · 0812xxxx"></div></div>
    <div class="row2"><div><label for="iSigner">Penanda tangan</label><input id="iSigner" value="${esc(v.signer)}" required></div>
      <div><label for="iRole">Jabatan</label><input id="iRole" value="${esc(v.role)}" required></div></div>
    <label for="iPrep">Yang perlu dipersiapkan peserta (satu per baris)</label><textarea id="iPrep" rows="4">${esc(v.prep)}</textarea>`,
  'Unduh undangan PDF', async () => {
    const o = { start: fv('iStart'), end: fv('iEnd'), date: fv('iDate'), signer: fv('iSigner'), role: fv('iRole'), contact: fv('iContact'), prep: $('iPrep').value };
    if (o.end <= o.start) throw new Error('Jam selesai harus setelah jam mulai');
    try { localStorage.setItem(key, JSON.stringify(o)); } catch (e) { /* abaikan */ }
    const btn = $('cashSubmit'), lbl = btn.textContent; btn.textContent = 'Menyiapkan…';
    try { await printTrainingInvite(s, o); } finally { btn.textContent = lbl; }
    toast(`Undangan Modul ${trnNo(s.module_no)} (${people.length} peserta) diunduh`);
  });
}

async function printTrainingInvite(s, o) {
  await loadPdfLib();
  const logo = await logoDataUrl().catch(() => null);
  const fonts = await certFonts().catch(() => null);
  const d = cache.trn, mod = trnMod(s.module_no);
  const empById = new Map((d.employees || []).map((e) => [e.id, e]));
  const people = (s.results || []).map((r) => { const e = empById.get(r.employee_id) || {}; return { name: r.employee_name, position: e.position || '', department: e.department || '' }; });
  const no = `UND-TRN/${o.date.slice(0, 4)}/${o.date.slice(5, 7)}/${String(s.session_id).padStart(4, '0')}`;
  buildInvitePdf({ s, mod, people, no, o, d, logo, fonts }).save(`Undangan_Training_Modul${s.module_no}_${s.session_date}.pdf`);
}

function buildInvitePdf({ s, mod, people, no, o, d, logo, fonts }) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, H = 297, L = 24, R = W - 22, CW = R - L, BOTTOM = H - 24;
  const SM = trnIsSmms(s.module_no), APP = SM ? { short: 'SMMS', long: 'Smart Material Management System' } : { short: 'SmartFin', long: 'Smart Financial System' };
  const NAVY = [20, 33, 61], GOLD = [168, 130, 63], MUTED = [111, 106, 96], INK = [43, 43, 43], PAPER = [251, 246, 234];
  const F = fonts ? { sb: ['CormorantSB', 'normal'], b: ['CormorantB', 'normal'], i: ['CormorantI', 'normal'] }
    : { sb: ['times', 'bold'], b: ['times', 'bold'], i: ['times', 'italic'] };
  if (fonts) Object.entries(fonts).forEach(([k, data]) => { doc.addFileToVFS(k + '.ttf', data); doc.addFont(k + '.ttf', k, 'normal'); });
  F.sans = ['helvetica', 'normal']; F.sansB = ['helvetica', 'bold'];
  const width = (t, f, size, cs = 0) => { doc.setFont(...f); doc.setFontSize(size); return doc.getTextWidth(t) + cs * Math.max(0, t.length - 1); };
  const T = (t, x, y, f, size, color = INK, opt = {}) => {
    t = String(t ?? ''); const cs = opt.cs || 0, w = width(t, f, size, cs);
    const x0 = opt.align === 'center' ? x - w / 2 : opt.align === 'right' ? x - w : x;
    doc.setTextColor(...color); doc.text(t, x0, y, cs ? { charSpace: cs } : undefined);
    return w;
  };
  const fit = (t, f, size, maxW) => { t = String(t || ''); if (width(t, f, size) <= maxW) return t; while (t.length > 1 && width(t + '…', f, size) > maxW) t = t.slice(0, -1); return t + '…'; };
  const P = (t, y, size = 10, lh = 5, f = F.sans, color = INK, maxW = CW, x = L) => {
    doc.setFont(...f); doc.setFontSize(size); doc.setTextColor(...color);
    const lines = doc.splitTextToSize(t, maxW);
    lines.forEach((ln, i) => doc.text(ln, x, y + i * lh, i < lines.length - 1 ? { maxWidth: maxW, align: 'justify' } : undefined));
    return y + lines.length * lh;
  };
  const Ph = (t, size = 10, lh = 5, f = F.sans, maxW = CW) => { doc.setFont(...f); doc.setFontSize(size); return doc.splitTextToSize(t, maxW).length * lh; };
  const alpha = (a, fn) => { doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: a, 'stroke-opacity': a })); fn(); doc.restoreGraphicsState(); };
  const diamond = (x, y, r) => { doc.moveTo(x, y - r); doc.lineTo(x + r, y); doc.lineTo(x, y + r); doc.lineTo(x - r, y); doc.fill(); };

  // dekorasi halaman: kertas, pita, bingkai, sudut, watermark, kop, kaki
  const decorate = (sub) => {
    doc.setFillColor(...PAPER); doc.rect(0, 0, W, H, 'F');
    doc.setFillColor(...NAVY); doc.rect(0, 0, 4, H, 'F');
    doc.setFillColor(...GOLD); doc.rect(4.6, 0, 0.7, H, 'F');
    doc.setDrawColor(...GOLD); doc.setLineWidth(0.45); doc.rect(9, 9, W - 18, H - 18);
    doc.setLineWidth(0.15); doc.rect(10.8, 10.8, W - 21.6, H - 21.6);
    const corner = (ox, oy, sx, sy) => {
      const k = 15 / 120, Q = (x, y) => [ox + sx * x * k, oy + sy * y * k];
      doc.setDrawColor(...GOLD);
      doc.setLineWidth(0.35); doc.moveTo(...Q(12, 46)); doc.curveTo(...Q(30, 46), ...Q(46, 30), ...Q(46, 12)); doc.stroke();
      doc.setLineWidth(0.2); doc.moveTo(...Q(20, 38)); doc.curveTo(...Q(30, 36), ...Q(36, 30), ...Q(38, 20)); doc.stroke();
      doc.setFillColor(...GOLD); doc.circle(...Q(24, 24), 4 * k, 'F');
    };
    corner(10.8, 10.8, 1, 1); corner(W - 10.8, 10.8, -1, 1); corner(10.8, H - 10.8, 1, -1); corner(W - 10.8, H - 10.8, -1, -1);
    if (logo) alpha(0.03, () => doc.addImage(logo, 'PNG', W / 2 - 50, 140 - 50, 100, 99));
    if (logo) doc.addImage(logo, 'PNG', L, 17, 14, 14);
    T('PT Bilal Mitra Aryatama', L + 18, 23.5, F.b, 15, NAVY);
    T(`${APP.short} · ${APP.long}`.toUpperCase(), L + 18, 28.6, F.sans, 6.8, MUTED, { cs: 0.5 });
    T(sub[0], R, 22.5, F.sansB, 7.5, GOLD, { cs: 1.6, align: 'right' });
    T(sub[1], R, 29, F.i, 14, NAVY, { align: 'right' });
    doc.setDrawColor(...GOLD); doc.setLineWidth(0.5); doc.line(L, 35.5, R, 35.5);
    doc.setLineWidth(0.15); doc.line(L, 36.6, R, 36.6);
    doc.setDrawColor(...GOLD); doc.setLineWidth(0.15); doc.line(L, H - 19.5, R, H - 19.5);
    T(`DOKUMEN ELEKTRONIK SMARTFIN · ${no}`, W / 2, H - 15, F.sans, 6, MUTED, { cs: 0.5, align: 'center' });
  };

  // tabel peserta; kembalikan y akhir. Pindah halaman lampiran bila penuh.
  const ROW = 6.4, HEAD = 7.5;
  const colNo = L + 3, colName = L + 13, colPos = L + 13 + 70;
  const tableHead = (y) => {
    doc.setFillColor(...NAVY); doc.rect(L, y, CW, HEAD, 'F');
    T('NO', colNo, y + 4.9, F.sansB, 6.5, [255, 255, 255], { cs: 0.6 });
    T('NAMA PESERTA', colName, y + 4.9, F.sansB, 6.5, [255, 255, 255], { cs: 0.6 });
    T('JABATAN · DIVISI', colPos, y + 4.9, F.sansB, 6.5, [255, 255, 255], { cs: 0.6 });
    return y + HEAD;
  };
  const tableRows = (y, from, limit) => {
    let i = from;
    for (; i < people.length && y + ROW <= limit; i++) {
      const p = people[i];
      if (i % 2) { doc.setFillColor(246, 239, 222); doc.rect(L, y, CW, ROW, 'F'); }
      T(String(i + 1), colNo, y + 4.3, F.sans, 9, MUTED);
      T(fit(p.name, F.b, 12, colPos - colName - 3), colName, y + 4.5, F.b, 12, NAVY);
      T(fit([p.position, p.department].filter(Boolean).join(' · ') || '-', F.sans, 8.5, R - colPos - 2), colPos, y + 4.3, F.sans, 8.5, INK);
      y += ROW;
    }
    doc.setDrawColor(...GOLD); doc.setLineWidth(0.25); doc.line(L, y, R, y);
    return { y, next: i };
  };

  // ---- halaman 1: surat ----
  decorate(['UNDANGAN', 'Training Pengguna']);
  const prep = String(o.prep || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const gate = mod.gate_on ? ' Kelulusan modul ini juga menjadi syarat untuk dapat melakukan approval terkait di SmartFin.' : '';
  const cfgU = trnModCfg(s.module_no);
  const pRule = trnAuto(s.module_no) ? `Selama sesi, peserta mempraktikkan transaksi dan mengerjakan post-test di aplikasi latihan ${Number(s.module_no) < 11 ? 'SmartFin (fin.fusion4app.com/latihan' : 'SMMS (smms.fusion4app.com/latihan'}, login dengan nama dan password Portal SMMS masing-masing). Nilai akhir = ${num(cfgU.w_test)}% post-test + ${num(cfgU.w_practice)}% praktik. Peserta dinyatakan lulus apabila nilai akhir minimal ${num(d.pass_score)}, post-test minimal ${num(cfgU.min_test)}, dan praktik minimal ${num(cfgU.min_practice)}; sertifikat kompetensi akan terbit secara otomatis.${gate}` : `Di akhir sesi, peserta mengerjakan post-test di halaman Training SmartFin dengan akun masing-masing${SM ? ' (nama & password sama dengan Portal SMMS)' : ''} dan mempraktikkan langkah transaksi di sistem. Peserta dinyatakan lulus apabila nilai post-test minimal ${num(d.pass_score)} dan seluruh checklist praktik terpenuhi; sertifikat kompetensi akan terbit secara otomatis.${gate}`;
  const pClose = `Mengingat pentingnya training ini, kehadiran Bapak/Ibu sangat kami harapkan.${o.contact ? ` Informasi lebih lanjut dapat menghubungi ${o.contact}.` : ''} Atas perhatian dan kehadirannya, kami ucapkan terima kasih.`;
  // perkiraan tinggi isi setelah tabel untuk memutuskan tabel di halaman 1 atau lampiran
  const intro = (inl) => `Sehubungan dengan penerapan ${APP.long} (${APP.short}${SM ? ' BIMA' : ''}) di lingkungan PT Bilal Mitra Aryatama, dengan ini kami mengundang Bapak/Ibu yang namanya ${inl ? 'tercantum di bawah' : 'tercantum dalam daftar terlampir'} untuk mengikuti training pengguna yang akan dilaksanakan pada:`;
  // tinggi persis tiap bagian -> putuskan tabel di halaman 1 atau di lampiran
  const headEnd = 46 + 3 * 5 + 5 + 7 + 5.4 + 5 + 9 + 6 + Ph(intro(true)) + 3 + 42 + 7;
  const tableH = 3 + HEAD + people.length * ROW + 7;
  const tailH = (prep.length ? 5.5 + prep.reduce((a, p) => a + Ph(p, 10, 5, F.sans, CW - 7) + 0.3, 0) + 2.5 : 0) + (s.notes ? Ph('Catatan: ' + s.notes, 9.5) + 3 : 0)
    + Ph(pRule) + 3 + Ph(pClose) + 4 + 3 + 31;
  const inline = headEnd + tableH + tailH <= BOTTOM;
  let y = 46;

  T(tglPanjang(o.date), R, y, F.sans, 9.5, INK, { align: 'right' });
  [['Nomor', no], ['Lampiran', inline ? '-' : '1 (satu) berkas — Daftar Peserta'], ['Perihal', `Undangan Training ${APP.short} — Modul ${trnNo(s.module_no)} ${mod.name || ''}`]].forEach(([k, val]) => {
    T(k, L, y, F.sans, 9.5, MUTED); T(':', L + 20, y, F.sans, 9.5, MUTED);
    k === 'Perihal' ? T(val, L + 23, y, F.sansB, 9.5, NAVY) : T(val, L + 23, y, F.sans, 9.5, INK);
    y += 5;
  });
  y += 5;
  T('Kepada Yth.', L, y, F.sans, 9.5, INK); y += 7;
  T(`Bapak/Ibu Peserta Training ${APP.short}`, L, y, F.b, 16, NAVY); y += 5.4;
  T((inline ? `${people.length} PESERTA · DAFTAR TERCANTUM DI BAWAH` : `${people.length} PESERTA · DAFTAR TERLAMPIR`), L, y, F.sans, 7.5, MUTED, { cs: 0.45 }); y += 5;
  T('di tempat', L, y, F.i, 12, INK); y += 9;

  T('Dengan hormat,', L, y, F.sans, 10, INK); y += 6;
  y = P(intro(inline), y);
  y += 3;

  const cardY = y, cardH = 42;
  doc.setFillColor(255, 253, 247); doc.setDrawColor(...GOLD); doc.setLineWidth(0.3); doc.rect(L, cardY, CW, cardH, 'FD');
  doc.setFillColor(...NAVY); doc.rect(L, cardY, 2.2, cardH, 'F');
  const cell = (label, val, x, yy, maxW) => { T(label, x, yy, F.sans, 6.3, MUTED, { cs: 0.7 }); T(fit(val || '-', F.b, 13.5, maxW), x, yy + 5.6, F.b, 13.5, NAVY); };
  const cx1 = L + 8, cx2 = L + 8 + (CW - 8) / 2, cw = (CW - 16) / 2;
  cell('MODUL', `Modul ${trnNo(s.module_no)} · ${mod.name || ''}`, cx1, cardY + 7.5, CW - 14);
  doc.setDrawColor(...GOLD); doc.setLineWidth(0.12); doc.line(cx1, cardY + 15.8, R - 6, cardY + 15.8);
  cell('HARI, TANGGAL', hariTgl(s.session_date), cx1, cardY + 21.5, cw);
  cell('WAKTU', `${o.start.replace(':', '.')} – ${o.end.replace(':', '.')} WITA`, cx2, cardY + 21.5, cw);
  cell('TEMPAT', s.location || 'Akan diinformasikan', cx1, cardY + 33.5, cw);
  cell('TRAINER', s.trainer_name, cx2, cardY + 33.5, cw);
  y = cardY + cardH + 7;

  if (inline) {
    T('Daftar peserta:', L, y, F.sansB, 10, NAVY); y += 3;
    y = tableRows(tableHead(y), 0, 999).y + 7;
  }
  if (prep.length) {
    T('Mohon dipersiapkan:', L, y, F.sansB, 10, NAVY); y += 5.5;
    prep.forEach((p) => { doc.setFillColor(...GOLD); diamond(L + 2.2, y - 1.2, 1); y = P(p, y, 10, 5, F.sans, INK, CW - 7, L + 7) + 0.3; });
    y += 2.5;
  }
  if (s.notes) y = P('Catatan: ' + s.notes, y, 9.5, 5, F.sans, MUTED) + 3;
  y = P(pRule, y) + 3;
  y = P(pClose, y) + 4;

  const sx = R - 62, sy = Math.min(y + 3, BOTTOM - 31);
  T('Hormat kami,', sx, sy, F.sans, 10, INK);
  T('PT Bilal Mitra Aryatama', sx, sy + 5.2, F.sansB, 10, NAVY);
  doc.setDrawColor(...NAVY); doc.setLineWidth(0.25); doc.line(sx, sy + 21, sx + 62, sy + 21);
  T(o.signer, sx, sy + 26.3, F.b, 13, NAVY);
  T(String(o.role || '').toUpperCase(), sx, sy + 31, F.sans, 7, MUTED, { cs: 0.6 });

  // ---- lampiran: daftar peserta ----
  if (!inline) {
    let from = 0, page = 1;
    while (from < people.length) {
      doc.addPage(); decorate(['LAMPIRAN', 'Daftar Peserta']);
      let ly = 46;
      if (page === 1) {
        T(`Lampiran surat nomor ${no}`, L, ly, F.sans, 9.5, MUTED); ly += 7;
        T(`Daftar Peserta Training — Modul ${trnNo(s.module_no)} ${mod.name || ''}`, L, ly, F.b, 16, NAVY); ly += 5.4;
        T(`${hariTgl(s.session_date)} · ${o.start.replace(':', '.')} – ${o.end.replace(':', '.')} WITA · ${s.location || ''}`.toUpperCase(), L, ly, F.sans, 7.5, MUTED, { cs: 0.4 }); ly += 6;
      } else { T(`Daftar Peserta (lanjutan) — ${no}`, L, ly, F.sans, 9.5, MUTED); ly += 5; }
      const res = tableRows(tableHead(ly), from, BOTTOM);
      from = res.next; page += 1;
      if (from >= people.length) T(`Jumlah peserta: ${people.length} orang`, R, res.y + 6, F.sans, 9, MUTED, { align: 'right' });
    }
  }
  return doc;
}

// ---- tanda tangan sertifikat (Director & Trainer) ----
// Foto tanda tangan di kertas putih dibersihkan di browser: latar dihapus (transparan), dipotong rapat, warna tinta biru tua.
function trnTtdBersihkan(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error('Pilih file gambar (JPG/PNG)'));
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        URL.revokeObjectURL(url);
        const sc = Math.min(1, 1600 / Math.max(img.width, img.height)), W = Math.round(img.width * sc), H = Math.round(img.height * sc);
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d', { willReadFrequently: true });
        cx.drawImage(img, 0, 0, W, H);
        // latar = gambar diperkecil lalu diperbesar (blur kasar) -> meratakan bayangan / pencahayaan
        const sw = Math.max(8, Math.round(W / 24)), sh = Math.max(8, Math.round(H / 24));
        const bc = document.createElement('canvas'); bc.width = sw; bc.height = sh; const bx = bc.getContext('2d'); bx.imageSmoothingQuality = 'high';
        bx.filter = 'blur(2px)'; bx.drawImage(cv, 0, 0, sw, sh);
        const bg = document.createElement('canvas'); bg.width = W; bg.height = H; const gx = bg.getContext('2d', { willReadFrequently: true }); gx.imageSmoothingQuality = 'high'; gx.drawImage(bc, 0, 0, W, H);
        const px = cx.getImageData(0, 0, W, H), bp = gx.getImageData(0, 0, W, H).data, d = px.data;
        const colN = new Int32Array(W), rowN = new Int32Array(H);
        for (let i = 0, k = 0; i < d.length; i += 4, k++) {
          const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2], b = Math.max(1, 0.299 * bp[i] + 0.587 * bp[i + 1] + 0.114 * bp[i + 2]);
          let a = (200 - Math.min(255, v / b * 255)) / 120; a = a < 0.15 ? 0 : Math.min(1, a);
          d[i] = 20; d[i + 1] = 30; d[i + 2] = 60; d[i + 3] = Math.round(a * 255);
          if (a > 0.35) { colN[k % W]++; rowN[(k / W) | 0]++; }
        }
        // batas tanda tangan dari kepadatan tinta (titik / noda kecil di kertas diabaikan)
        const batas = (arr) => {
          const n = arr.length, w = Math.max(5, Math.round(n / 60)), tot = arr.reduce((a, b) => a + b, 0), min = Math.max(6, tot * 0.004);
          let a = -1, b = -1, run = 0;
          for (let i = 0; i < n; i++) { run += arr[i] - (i >= w ? arr[i - w] : 0); if (run >= min) { if (a < 0) a = Math.max(0, i - w); b = i; } }
          return [a, b];
        };
        let [x0, x1] = batas(colN), [y0, y1] = batas(rowN);
        if (x0 < 0 || y0 < 0) return reject(new Error('Tanda tangan tidak terdeteksi. Pakai foto tinta gelap di kertas putih.'));
        cx.putImageData(px, 0, 0);
        const m = 16; x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
        const cw = x1 - x0 + 1, ch = y1 - y0 + 1, f = Math.min(1, 800 / cw, 360 / ch);
        const out = document.createElement('canvas'); out.width = Math.round(cw * f); out.height = Math.round(ch * f);
        const ox = out.getContext('2d'); ox.imageSmoothingQuality = 'high'; ox.drawImage(cv, x0, y0, cw, ch, 0, 0, out.width, out.height);
        const data = out.toDataURL('image/png');
        if (data.length > 400000) return reject(new Error('Hasil gambar terlalu besar, pakai foto yang lebih kecil'));
        resolve(data);
      } catch (e) { reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Gambar tidak bisa dibaca')); };
    img.src = url;
  });
}
async function trnTtdForm() {
  let t;
  try { t = await api('fin_training_signatures'); } catch (e) { toast(e.message, true); return; }
  const d = cache.trn || {}, items = t.items || [], byKey = new Map(items.map((x) => [x.sig_key, x]));
  const trainers = new Map();
  (d.sessions || []).forEach((x) => { if (x.trainer_id) trainers.set(Number(x.trainer_id), x.trainer_name); });
  items.filter((x) => String(x.sig_key).startsWith('TRAINER:')).forEach((x) => trainers.set(Number(x.employee_id), x.name || trainers.get(Number(x.employee_id)) || ''));
  const row = (key, label, sub, empId, nama, boleh) => {
    const it = byKey.get(key);
    return `<tr><td><b>${esc(label)}</b><div class="small muted">${esc(sub)}</div></td>
      <td style="width:200px"><div data-ttd-prev="${esc(key)}" style="height:64px;display:flex;align-items:center;justify-content:center;background:#fffaf0;border:1px dashed var(--line);border-radius:8px">${it ? `<img src="${it.image}" alt="Tanda tangan ${esc(label)}" style="max-height:60px;max-width:190px">` : '<span class="small muted">belum ada</span>'}</div></td>
      <td>${boleh ? `<input type="file" accept="image/*" data-ttd-file="${esc(key)}" data-ttd-emp="${empId || ''}" data-ttd-nama="${esc(nama || '')}" aria-label="Foto tanda tangan ${esc(label)}">
        ${it ? `<button type="button" class="btn ghost small" data-ttd-del="${esc(key)}" data-ttd-emp="${empId || ''}" style="margin-top:6px">Hapus</button>` : ''}` : '<span class="small muted">Hanya FIN-SUPER</span>'}</td></tr>`;
  };
  openCash('Tanda tangan sertifikat', 'Unggah foto tanda tangan (tinta gelap di kertas putih). Latar otomatis dihapus dan langsung tersimpan. Tanda tangan tercetak di sertifikat berikutnya yang dibuka / dicetak ulang.', `
    <div class="scroll"><table class="rpt"><tr><th>Penanda tangan</th><th>Tanda tangan</th><th>Ganti</th></tr>
      ${row('DIRECTOR', d.director_name || 'Director', 'Director (Pengaturan Training)', '', d.director_name, t.can_director)}
      ${[...trainers.entries()].map(([id, nm]) => row('TRAINER:' + id, nm || ('ID ' + id), 'Trainer', id, nm, true)).join('')}
    </table></div>
    <p class="small muted" style="margin-top:8px">Trainer muncul di daftar setelah memegang minimal satu sesi training.</p>`, '', null);
}
document.addEventListener('change', async (ev) => {
  const el = ev.target.closest('[data-ttd-file]'); if (!el || !el.files || !el.files[0]) return;
  const key = el.dataset.ttdFile;
  try {
    const img = await trnTtdBersihkan(el.files[0]);
    await api('fin_save_training_signature', { p_key: key === 'DIRECTOR' ? 'DIRECTOR' : 'TRAINER', p_employee_id: el.dataset.ttdEmp ? Number(el.dataset.ttdEmp) : null,
      p_name: el.dataset.ttdNama || null, p_image: img });
    const pv = document.querySelector(`[data-ttd-prev="${CSS.escape(key)}"]`); if (pv) pv.innerHTML = `<img src="${img}" alt="" style="max-height:60px;max-width:190px">`;
    toast('Tanda tangan tersimpan');
  } catch (e) { toast(e.message, true); }
  finally { el.value = ''; }
});
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-ttd-del]'); if (!el) return;
  const key = el.dataset.ttdDel;
  try {
    await api('fin_save_training_signature', { p_key: key === 'DIRECTOR' ? 'DIRECTOR' : 'TRAINER', p_employee_id: el.dataset.ttdEmp ? Number(el.dataset.ttdEmp) : null, p_name: null, p_image: null });
    toast('Tanda tangan dihapus'); trnTtdForm();
  } catch (e) { toast(e.message, true); }
});

$('newTrnBtn').addEventListener('click', () => cache.trn && trnSessionForm(null));
$('trnCfgBtn').addEventListener('click', () => {
  const d = cache.trn; if (!d) return;
  openCash('Pengaturan Training', 'Nilai lulus dan aturan post-test berlaku untuk percobaan berikutnya. Sertifikat lama tidak berubah.', `
    <div class="row2"><div><label for="tPass">Nilai lulus post-test (0–100)</label><input id="tPass" inputmode="decimal" value="${num(d.pass_score)}" required></div>
      <div><label for="tDir">Nama Director (penanda tangan)</label><input id="tDir" value="${esc(d.director_name || '')}" placeholder="Kosong = tertulis Director saja"></div></div>
    <div class="row2"><div><label for="tQc">Jumlah soal per post-test (5–50)</label><input id="tQc" inputmode="numeric" value="${num(d.quiz_count)}" required></div>
      <div><label for="tQm">Batas waktu (menit, 5–180)</label><input id="tQm" inputmode="numeric" value="${num(d.quiz_minutes)}" required></div></div>
    <label for="tQa">Maksimal percobaan per peserta per sesi (1–10)</label><input id="tQa" inputmode="numeric" value="${num(d.max_attempts)}" required>`, 'Simpan', async () => {
    await api('fin_save_training_config', { p_pass_score: Number(fv('tPass').replace(',', '.')), p_director_name: fv('tDir'),
      p_quiz_count: parseInt(fv('tQc'), 10), p_quiz_minutes: parseInt(fv('tQm'), 10), p_max_attempts: parseInt(fv('tQa'), 10) });
    toast('Pengaturan training tersimpan');
  });
});
function trnGrantForm(e, m) {
  const n = TRN_NEED[m], pics = trnTokens(e.pic), auth = trnTokens(e.author);
  const mod = (cache.trn.modules || []).find((x) => x.module_no === m) || {};
  const picRow = (p) => { const has = pics.includes(p); return `<label class="row-gap" style="flex-wrap:nowrap;font-weight:400;margin:6px 0"><input type="checkbox" data-g-pic="${p}" ${has ? 'checked disabled' : ''}> <span><b>${p.toUpperCase()}</b>${has ? ' <span class="small muted">sudah ada</span>' : ''}</span></label>`; };
  const autRow = (a) => { const own = auth.filter((x) => x === a || x.startsWith(a + '-')); return `<div class="row-gap" style="flex-wrap:nowrap;margin:6px 0"><label class="row-gap" style="flex-wrap:nowrap;font-weight:400;margin:0;min-width:90px"><input type="checkbox" data-g-aut="${a}"> <b>${a.toUpperCase()}</b></label>
      <span class="small muted">proyek</span><input data-g-suf="${a}" placeholder="kosong = semua proyek" style="width:170px" aria-label="Suffix proyek ${a.toUpperCase()}">${own.length ? `<span class="small muted">sudah ada: ${esc(own.map((x) => x.toUpperCase()).join(', '))}</span>` : ''}</div>`; };
  openCash(`Beri akses · ${e.name}`, `Lulus Modul ${trnNo(m)} (${mod.name || ''}). Kode dipilih ditambahkan ke kolom PIC / Author di tabel password tanpa mengubah kode lain (SMMS & Fusion4 tetap). Tercatat di riwayat.`, `
    <div class="doc-box" style="margin-top:0"><div class="doc-box-head"><b>Kode menu (PIC)</b></div>${n.pic.map(picRow).join('') || '<p class="small muted">Tidak ada.</p>'}</div>
    <div class="doc-box"><div class="doc-box-head"><b>Kode approval (Author)</b></div>${n.author.map(autRow).join('') || '<p class="small muted">Tidak ada kode approval untuk modul ini.</p>'}${n.smms ? '<p class="small muted" style="margin:6px 0 0">Tag lapangan SMMS (Pengirim / Penerima / Serah Terima Barang &lt;Proj&gt;, Monitoring Barang) tetap diisi manual di Data Karyawan Fusion4.</p>' : ''}
      <p class="small muted" style="margin:6px 0 0">Isi nomor proyek (mis. 014) bila approval hanya untuk satu proyek, menjadi mis. APY-014.</p></div>
    <div class="diff-box" id="gPrev"></div>`, 'Beri akses', async () => {
    const sel = trnGrantSel();
    if (!sel.pic.length && !sel.author.length) throw new Error('Pilih minimal satu kode');
    if (!confirm(`Tambahkan ${[...sel.pic, ...sel.author].map((x) => x.toUpperCase()).join(', ')} ke akun ${e.name}?`)) throw new Error('Dibatalkan');
    const r = await api('fin_grant_training_access', { p_employee_id: e.id, p_module_no: m, p_pic: sel.pic, p_author: sel.author });
    toast(`Akses ditambahkan: ${[...r.added_pic, ...r.added_author].join(', ')}. Berlaku setelah ${e.name} login ulang.`);
  });
  const prev = () => {
    const sel = trnGrantSel(), add = [...sel.pic, ...sel.author].map((x) => x.toUpperCase());
    $('gPrev').innerHTML = add.length ? `Akan ditambahkan: <b>${esc(add.join(', '))}</b>` : 'Centang kode yang akan diberikan.';
  };
  $('cashFields').querySelectorAll('input').forEach((i) => i.addEventListener(i.type === 'checkbox' ? 'change' : 'input', () => {
    if (i.dataset.gSuf && i.value.trim()) { const c = $('cashFields').querySelector(`[data-g-aut="${i.dataset.gSuf}"]`); if (c) c.checked = true; }
    prev();
  }));
  prev();
}
function trnGrantSel() {
  const f = $('cashFields');
  const pic = [...f.querySelectorAll('[data-g-pic]:checked:not(:disabled)')].map((c) => c.dataset.gPic);
  const author = [...f.querySelectorAll('[data-g-aut]:checked')].map((c) => {
    const suf = (f.querySelector(`[data-g-suf="${c.dataset.gAut}"]`).value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    return suf ? `${c.dataset.gAut}-${suf}` : c.dataset.gAut;
  });
  return { pic, author };
}
$('trnAccLogBtn').addEventListener('click', async () => {
  try {
    const list = await api('fin_training_access_log');
    openCash('Riwayat pemberian akses', 'Kode yang ditambahkan dari menu Training, terbaru di atas (maks 200).', `
      <div class="scroll"><table class="rpt"><tr><th>Waktu</th><th>Karyawan</th><th>Modul</th><th>Kode ditambahkan</th><th>Oleh</th></tr>
      ${list.length ? list.map((l) => `<tr><td class="small">${wita(l.granted_at)}</td><td>${esc(l.employee_name)}</td><td>M${l.module_no}</td>
        <td class="small">${esc([...(l.added_pic || []), ...(l.added_author || [])].join(', '))}</td><td class="small">${esc(l.granted_by)}</td></tr>`).join('') : '<tr><td colspan="5" class="empty">Belum ada</td></tr>'}</table></div>`, '', null);
  } catch (e) { toast(e.message, true); }
});
$('trnSearch').addEventListener('input', () => renderTraining(cache.trn));
$('trnScope').addEventListener('change', () => renderTraining(cache.trn));
$('page-training').addEventListener('click', async (ev) => {
  const d = cache.trn; if (!d) return;
  const t = (attr) => ev.target.closest(`[${attr}]`);
  const ses = (id) => (d.sessions || []).find((x) => String(x.session_id) === String(id));
  let el;
  if ((el = t('data-trn-results'))) trnPeopleForm(ses(el.dataset.trnResults));
  else if ((el = t('data-trn-edit'))) trnSessionForm(ses(el.dataset.trnEdit));
  else if ((el = t('data-trn-delses'))) {
    const s = ses(el.dataset.trnDelses); if (!s) return;
    const n = s.results.length;
    if (!confirm(`Hapus sesi Modul ${trnNo(s.module_no)} tanggal ${tgl(s.session_date)} (${s.location || s.trainer_name})?` +
      (n ? `\n\n${n} peserta yang terdaftar (belum mengerjakan post-test) ikut terhapus.` : '') + '\n\nLangkah ini tidak bisa dibatalkan.')) return;
    el.disabled = true;
    try {
      await api('fin_delete_training_session', { p_session_id: s.session_id });
      await trnLatihanBersihkan(s);   // hapus juga daftar login sesi ini di aplikasi latihan
      toast('Sesi training dihapus'); loadTraining();
    } catch (e) { toast(e.message, true); el.disabled = false; }
  }
  else if ((el = t('data-trn-quiz'))) {
    el.disabled = true;
    try { await trnStartQuiz(el.dataset.trnQuiz); } catch (e) { toast(e.message, true); loadTraining(); } finally { el.disabled = false; }
  }
  else if ((el = t('data-trn-bank'))) { el.disabled = true; try { await trnBankForm(Number(el.dataset.trnBank)); } catch (e) { toast(e.message, true); } finally { el.disabled = false; } }
  else if ((el = t('data-trn-ci'))) trnChecklistForm(Number(el.dataset.trnCi));
  else if ((el = t('data-trn-grant'))) { const e = (d.employees || []).find((x) => String(x.id) === el.dataset.trnGrant); if (e) trnGrantForm(e, Number(el.dataset.mod)); }
  else if ((el = t('data-trn-gate'))) {
    const m = d.modules.find((x) => String(x.module_no) === el.dataset.trnGate), on = el.dataset.on === '1', p = Number(el.dataset.pending || 0);
    const msg = on ? `Nyalakan gerbang Modul ${trnNo(m.module_no)} (${m.name})? Setelah ini, approval modul tersebut DITOLAK untuk akun yang belum lulus training.${p ? `\n\nPerhatian: masih ada ${p} pemegang kode approval yang belum lulus.` : ''}`
      : `Matikan gerbang Modul ${trnNo(m.module_no)} (${m.name})? Approval tidak lagi mewajibkan sertifikat.`;
    if (!confirm(msg)) return;
    el.disabled = true;
    try { await api('fin_set_training_gate', { p_module_no: m.module_no, p_on: on }); toast(`Gerbang Modul ${trnNo(m.module_no)} ${on ? 'dinyalakan' : 'dimatikan'}`); loadTraining(); }
    catch (e) { toast(e.message, true); el.disabled = false; }
  }
});
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-trn-cert]');
  if (b) {
    b.disabled = true; const old = b.textContent; b.textContent = 'Menyiapkan…';
    try { const c = await printTrainingCert(b.dataset.trnCert); toast(`${c.cert_no} diunduh`); }
    catch (e) { toast(e.message, true); }
    finally { b.disabled = false; b.textContent = old; }
    return;
  }
  const inDlg = (attr) => ev.target.closest(`#cashFields [${attr}]`);
  const sesOf = (rid) => (cache.trn.sessions || []).find((x) => x.results.some((r) => String(r.result_id) === String(rid)));
  let el;
  if ((el = inDlg('data-trn-prac'))) {
    const s = sesOf(el.dataset.trnPrac); if (s) trnPracticeForm(s, s.results.find((r) => String(r.result_id) === el.dataset.trnPrac));
  } else if ((el = inDlg('data-trn-reset'))) {
    const s = sesOf(el.dataset.trnReset), r = s.results.find((x) => String(x.result_id) === el.dataset.trnReset);
    if (!confirm(`Reset post-test ${r.employee_name}? Semua percobaan sebelumnya dibatalkan dan peserta mendapat jatah ${num(cache.trn.max_attempts)} percobaan baru (remedial).`)) return;
    try { await api('fin_reset_training_attempts', { p_result_id: r.result_id }); toast('Post-test direset'); trnReopen(s.session_id); } catch (e) { toast(e.message, true); }
  } else if ((el = inDlg('data-trn-del'))) {
    if (!confirm('Hapus peserta ini dari sesi?')) return;
    const s = sesOf(el.dataset.trnDel);
    try { await api('fin_remove_training_participant', { p_result_id: Number(el.dataset.trnDel) }); toast('Peserta dihapus'); trnReopen(s.session_id); } catch (e) { toast(e.message, true); }
  } else if ((el = inDlg('data-trn-lat'))) {
    const s = (cache.trn.sessions || []).find((x) => String(x.session_id) === el.dataset.trnLat); if (s) trnLatihanSend(s, el);
  } else if ((el = inDlg('data-trn-ambil'))) {
    const s = (cache.trn.sessions || []).find((x) => String(x.session_id) === el.dataset.trnAmbil); if (s) trnAmbilNilai(s, el);
  } else if ((el = inDlg('data-trn-adj'))) {
    const s = sesOf(el.dataset.trnAdj); if (s) trnAdjustForm(s, s.results.find((r) => String(r.result_id) === el.dataset.trnAdj));
  } else if ((el = inDlg('data-trn-rapor'))) {
    const s = sesOf(el.dataset.trnRapor); if (s) trnRapor(s, s.results.find((r) => String(r.result_id) === el.dataset.trnRapor));
  } else if ((el = inDlg('data-trn-lat-cfg'))) {
    const s = (cache.trn.sessions || []).find((x) => String(x.session_id) === el.dataset.trnLatCfg); trnLatihanConfigForm(s);
  } else if ((el = inDlg('data-trn-lat-copy'))) {
    try { await navigator.clipboard.writeText(el.dataset.trnLatCopy); toast('Disalin'); } catch (e) { toast('Gagal menyalin, salin manual dari tabel', true); }
  } else if ((el = inDlg('data-trn-inv-all'))) {
    const s = (cache.trn.sessions || []).find((x) => String(x.session_id) === el.dataset.trnInvAll); if (s && s.results.length) trnInviteForm(s);
  } else if ((el = inDlg('data-trn-q'))) {
    const no = Number(el.dataset.mod), x = el.dataset.trnQ === 'new' ? null : (cache.trnBank.list || []).find((q) => String(q.question_id) === el.dataset.trnQ);
    trnQuestionForm(no, x);
  }
});

const loaders = { training: loadTraining, panduan: () => {}, dana: loadDana, pajak: loadPajak, payroll: loadPayroll, ar: loadAR, laporan: loadLaporan, dashboard: loadDashboard, ap: loadAP, bayar: loadBayar, bank: loadBank, kas: loadKas, jurnal: loadJurnal, budget: loadBudget, aset: loadAset };

// ---------- start ----------
(function init() {
  const d = new Date(); d.setMonth(d.getMonth() - 1);
  $('depPeriod').value = d.toISOString().slice(0, 7);
  // Masuk dari Portal SMMS: #<halaman>&sso=<tiket sekali pakai>. Tiket dibuang dari URL lalu ditukar jadi sesi.
  const sso = location.hash.match(/[#&]sso=([0-9a-f]{64})/);
  if (sso) {
    const page = location.hash.slice(1).split('&')[0] || 'training';
    history.replaceState(null, '', location.pathname + location.search + '#' + page);
    rpc('fin_login_ticket', { p_ticket: sso[1] }).then((r) => {
      if (!r || r.error) throw new Error((r && r.error) || 'Masuk otomatis gagal');
      session = r;
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(r));
      startApp();
    }).catch((e) => {
      session = null; loadAccounts();
      $('loginMsg').textContent = `${e.message} Silakan login dengan nama & password.`;
    });
    return;
  }
  try { session = JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch (e) { session = null; }
  if (session && session.token && new Date(session.expiresAt) > new Date()) startApp();
  else { session = null; loadAccounts(); }
})();
