# Top-up QRIS (tanpa payment gateway)

Modal "Add credit" dengan pilihan Virtual Account, **QRIS**, dan Crypto.
QRIS memakai **QRIS statis toko Anda sendiri**:

1. User memilih QRIS dan memasukkan nominal (USD).
2. Server mengubah ke rupiah, menambahkan **kode unik 1–999**, lalu membuat QRIS dengan nominal
   (QRIS statis diubah menjadi dinamis: tag 01 → `12`, tag 54 = nominal, CRC dihitung ulang).
3. User scan dan membayar. Nominal sudah terisi di aplikasinya.
4. Admin membuka `/admin`, mencocokkan uang masuk di aplikasi merchant (total + kode unik), lalu menekan **Konfirmasi**.
5. Modal user mengecek status setiap 5 detik. Begitu dikonfirmasi, saldo bertambah.

Tidak ada konfirmasi otomatis: tanpa gateway, tidak ada pihak yang memberi tahu server bahwa uang sudah masuk.

## Menjalankan

```bash
npm install
```

```bash
cp .env.example .env
```

Isi `.env`:

- `QRIS_STATIC`: teks dari QR statis merchant Anda (diawali `000201`, diakhiri `6304` + 4 karakter).
  Cara mendapatkannya: scan QR statis dari aplikasi merchant memakai aplikasi pembaca QR, lalu salin teksnya.
  Server menolak jalan kalau CRC-nya tidak cocok.
- `ADMIN_KEY`: minimal 16 karakter acak.
- `USD_IDR_RATE`, `QRIS_MIN_USD`, `QRIS_MAX_USD`, `QRIS_MINUTES` sesuai kebutuhan.

```bash
npm start
```

Buka `http://localhost:3000` untuk modal, dan `http://localhost:3000/admin` untuk konfirmasi.

```bash
npm test
```

## File

| File | Isi |
|---|---|
| `public/index.html` | Modal top-up. Pengaturan tampilan ada di blok `KONFIGURASI`. Tanpa server, modal jalan dalam mode demo. |
| `public/qrcode.js` | Library pembuat gambar QR (MIT, Kazuhiko Arase). |
| `server.js` | API: `GET /api/config`, `GET /api/balance`, `POST /api/topup/qris`, `GET /api/topup/:ref`, serta API admin. |
| `lib/qris.js` | Parser QRIS, CRC16, dan konversi statis → dinamis. |
| `admin/index.html` | Halaman konfirmasi untuk admin. |
| `data/store.json` | Penyimpanan transaksi dan saldo (dibuat otomatis). |

## Sebelum dipakai di situs asli

- **User login:** ganti `getUserId(req)` di `server.js` dengan id user dari sesi login Anda.
  Saat ini semua transaksi tercatat atas nama `demo`.
- **Database:** ganti penyimpanan file JSON dengan database Anda (tabel top-up + saldo user).
- **HTTPS** untuk situs dan halaman `/admin`.
- QRIS statis yang diubah menjadi dinamis sudah umum dipakai, tetapi tidak resmi didukung oleh semua penerbit.
  Uji dulu dengan nominal kecil dari beberapa aplikasi (GoPay, DANA, mobile banking).
- Aturan QRIS melarang membebankan biaya MDR ke pembeli, jadi modal ini menampilkan QRIS tanpa biaya.
