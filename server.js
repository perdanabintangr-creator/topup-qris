// Server top-up QRIS tanpa payment gateway.
// QRIS statis toko Anda diubah jadi QRIS bernominal + kode unik 3 digit,
// lalu admin mengonfirmasi pembayaran secara manual dari halaman /admin.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const qris = require('./lib/qris');

const cfg = {
  port: Number(process.env.PORT || 3000),
  qrisStatic: (process.env.QRIS_STATIC || '').trim(),
  rate: Number(process.env.USD_IDR_RATE || 16250), // Rp per 1 USD
  minUsd: Number(process.env.QRIS_MIN_USD || 1),
  maxUsd: Number(process.env.QRIS_MAX_USD || 600), // batas QRIS per transaksi Rp10 juta
  minutes: Number(process.env.QRIS_MINUTES || 15),
  adminKey: process.env.ADMIN_KEY || '',
  dataFile: process.env.DATA_FILE || path.join(__dirname, 'data', 'store.json'),
};

let merchant = '';
if (cfg.qrisStatic) {
  qris.validate(cfg.qrisStatic); // berhenti di awal kalau string QRIS salah
  merchant = qris.merchantName(cfg.qrisStatic);
} else {
  console.warn('QRIS_STATIC belum diisi: endpoint QRIS akan menolak permintaan.');
}
if (!cfg.adminKey || cfg.adminKey.length < 16) console.warn('ADMIN_KEY kosong/terlalu pendek: halaman admin dinonaktifkan.');

// ---------- penyimpanan sederhana (file JSON) ----------
// Untuk produksi, ganti dengan database Anda (tabel topups + saldo user).
let db = { topups: [], balances: {} };
try { db = JSON.parse(fs.readFileSync(cfg.dataFile, 'utf8')); } catch {}
function save() {
  fs.mkdirSync(path.dirname(cfg.dataFile), { recursive: true });
  fs.writeFileSync(cfg.dataFile + '.tmp', JSON.stringify(db, null, 2));
  fs.renameSync(cfg.dataFile + '.tmp', cfg.dataFile);
}
function expireOld() {
  const now = Date.now();
  let changed = false;
  for (const t of db.topups) if (t.status === 'pending' && t.expires_at < now) { t.status = 'expired'; changed = true; }
  if (changed) save();
}

// Ganti dengan id user dari sesi login aplikasi Anda.
// JANGAN percaya id user yang dikirim browser tanpa autentikasi.
function getUserId(req) {
  return req.session?.userId || req.user?.id || 'demo';
}

// ---------- app ----------
const app = express();
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/config', (req, res) => {
  res.json({ qris: !!cfg.qrisStatic, merchant, rate: cfg.rate, minUsd: cfg.minUsd, maxUsd: cfg.maxUsd, minutes: cfg.minutes });
});

app.get('/api/balance', (req, res) => {
  const uid = getUserId(req);
  res.json({ balance: db.balances[uid] || 0, history: db.topups.filter(t => t.user === uid && t.status === 'paid').slice(-20).reverse().map(pub) });
});

// batas sederhana: 10 permintaan QRIS per 10 menit per IP
const hits = new Map();
function limited(ip) {
  const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < 600000);
  list.push(now); hits.set(ip, list);
  return list.length > 10;
}

const pub = t => ({ ref: t.ref, status: t.status, amount_usd: t.amount_usd, base_idr: t.base_idr, unique_code: t.unique_code,
  total_idr: t.total_idr, qr_string: t.qr_string, merchant, created_at: t.created_at, expires_at: t.expires_at, paid_at: t.paid_at || null });

app.post('/api/topup/qris', (req, res) => {
  if (!cfg.qrisStatic) return res.status(503).json({ error: 'QRIS belum dikonfigurasi' });
  if (limited(req.ip)) return res.status(429).json({ error: 'Terlalu banyak permintaan, coba lagi nanti' });
  const usd = Math.round(Number(req.body?.amountUsd) * 100) / 100;
  if (!(usd >= cfg.minUsd && usd <= cfg.maxUsd)) return res.status(400).json({ error: `Nominal harus $${cfg.minUsd}–$${cfg.maxUsd}` });

  expireOld();
  const base = Math.ceil(usd * cfg.rate);
  // kode unik 1–999 supaya admin bisa mencocokkan mutasi masuk dengan transaksi
  const taken = new Set(db.topups.filter(t => t.status === 'pending').map(t => t.total_idr));
  let code = 0;
  for (let i = 0; i < 50 && !code; i++) { const c = crypto.randomInt(1, 1000); if (!taken.has(base + c)) code = c; }
  if (!code) return res.status(503).json({ error: 'Sedang ramai, coba lagi sebentar' });

  const total = base + code;
  const t = {
    ref: 'TU-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
    user: getUserId(req), method: 'qris', status: 'pending',
    amount_usd: usd, rate: cfg.rate, base_idr: base, unique_code: code, total_idr: total,
    qr_string: qris.toDynamic(cfg.qrisStatic, total),
    created_at: Date.now(), expires_at: Date.now() + cfg.minutes * 60000,
  };
  db.topups.push(t); save();
  res.status(201).json(pub(t));
});

app.get('/api/topup/:ref', (req, res) => {
  expireOld();
  const t = db.topups.find(x => x.ref === req.params.ref && x.user === getUserId(req));
  if (!t) return res.status(404).json({ error: 'Tidak ditemukan' });
  res.json(pub(t));
});

// ---------- admin ----------
function admin(req, res, next) {
  const k = Buffer.from(String(req.get('x-admin-key') || ''));
  const want = Buffer.from(cfg.adminKey);
  if (cfg.adminKey.length < 16 || k.length !== want.length || !crypto.timingSafeEqual(k, want)) return res.status(401).json({ error: 'Kunci admin salah' });
  next();
}
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'admin', 'index.html')));
app.get('/api/admin/topups', admin, (req, res) => {
  expireOld();
  res.json(db.topups.slice(-200).reverse().map(t => ({ ...pub(t), user: t.user, qr_string: undefined })));
});
app.post('/api/admin/topups/:ref/:action', admin, (req, res) => {
  if (!['confirm', 'reject'].includes(req.params.action)) return res.status(404).json({ error: 'Aksi tidak dikenal' });
  expireOld();
  const t = db.topups.find(x => x.ref === req.params.ref);
  if (!t) return res.status(404).json({ error: 'Tidak ditemukan' });
  if (req.params.action === 'confirm') {
    // pembayaran bisa masuk sedikit setelah kode kedaluwarsa, jadi expired tetap boleh dikonfirmasi
    if (!['pending', 'expired'].includes(t.status)) return res.status(409).json({ error: 'Status sudah ' + t.status });
    t.status = 'paid'; t.paid_at = Date.now();
    db.balances[t.user] = Math.round(((db.balances[t.user] || 0) + t.amount_usd) * 100) / 100;
  } else {
    if (t.status !== 'pending' && t.status !== 'expired') return res.status(409).json({ error: 'Status sudah ' + t.status });
    t.status = 'rejected';
  }
  save();
  res.json({ ...pub(t), user: t.user });
});

if (require.main === module) app.listen(cfg.port, () => console.log(`Top-up QRIS berjalan di http://localhost:${cfg.port}  (admin: /admin)`));
module.exports = app;
