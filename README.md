# Smart Store

Aplikasi kasir otomatis untuk mengatur keuangan toko. Setiap transaksi di kasir langsung mengurangi stok dan memperbarui omzet, laba, dan laporan.

## Fitur

- **Transaksi (halaman awal):** pilih produk per kategori, keranjang dengan batas stok, bayar Tunai (kembalian otomatis), QRIS, atau Transfer.
- **Mode kasir (hybrid):** tombol *Mode kasir* membuka satu layar penuh khusus transaksi: produk dan keranjang saja, tanpa menu manajemen. Tombol *Kelola toko* kembali ke dashboard, laporan, dan pengaturan. Mode ini diingat per perangkat, jadi perangkat kasir langsung terbuka di mode kasir.
- **Dashboard:** omzet bulan ini vs bulan lalu, progres target bulanan, laba bersih (laba kotor − pengeluaran), penjualan 7 hari, produk terlaris, insight otomatis, catat pengeluaran, dan saran restock.
- **Laporan:** rentang 7 / 30 / 90 hari dibanding periode sebelumnya, grafik omzet harian, metode bayar, omzet per kategori, produk terlaris, dan unduh CSV.
- Tema terang/gelap, pilihan warna aksen, dan tampilan ponsel dengan tab bar bawah.

## Teknologi

React 19, TypeScript, Tailwind CSS v4 (struktur shadcn), Motion, lucide-react, Vite.

## Menjalankan

```bash
npm install
npm run dev
```

Build produksi: `npm run build`.

## Status

Proyek awal. Riwayat penjualan dan pengeluaran masih data contoh, dan data belum tersimpan permanen. Halaman Pipeline, Contacts, dan Activities masih bawaan template.

## Kredit

Tampilan dibangun di atas template **Halden — CRM Dashboard** dari [Code and Chill](https://codeandchill.store/templates/halden).
