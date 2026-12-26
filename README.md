# Smart Store

Aplikasi kasir otomatis untuk mengatur keuangan toko. Setiap transaksi di kasir langsung mengurangi stok dan memperbarui omzet, laba, dan laporan.

**Coba langsung:** https://rv7-blub.github.io/smart-store/

## Fitur

- **Transaksi (halaman awal):** pilih produk per kategori, keranjang dengan batas stok, bayar Tunai (kembalian otomatis), QRIS, atau Transfer.
- **Mode kasir (hybrid):** tombol *Mode kasir* membuka satu layar penuh khusus transaksi: produk dan keranjang saja, tanpa menu manajemen. Tombol *Kelola toko* kembali ke dashboard, laporan, dan pengaturan. Mode ini diingat per perangkat, jadi perangkat kasir langsung terbuka di mode kasir.
- **Cari cepat (mode kasir):** halaman kedua di mode kasir. Kolom cari besar di kiri, keranjang lebar di kanan. Ketik nama atau kode produk, atau scan barcode, lalu Enter untuk menambah (↑/↓ pilih hasil, Esc kosongkan, `/` kembali ke kolom cari). Kode yang persis sama selalu di urutan teratas. Keranjang tetap sama saat pindah antara Katalog dan Cari cepat, dan halaman terakhir diingat per perangkat.
- **Kode barang / barcode:** setiap barang punya kode unik (barcode kemasan atau kode toko otomatis berawalan `200`, format EAN-13). Kode yang sudah dipakai barang lain ditolak, jadi pencarian dan scan tidak tertukar. Pencarian di Kasir, Cari cepat, dan Stok bisa pakai nama atau kode. File simpanan lama tanpa kode tetap bisa dibuka, kodenya diisi otomatis.
- **Hutang pelanggan (kasbon):** metode bayar *Hutang* di kasir dengan nama pembeli (wajib, ada saran nama) dan catatan opsional. Stok berkurang dan omzet tercatat seperti biasa. Kartu *Hutang pelanggan* di Beranda menunjukkan total yang belum dibayar, jumlah transaksi, dan penghutang terbesar; klik untuk membuka daftar hutang dan menandai *Sudah bayar* atau mengembalikan ke *Belum bayar*.
- **Cicilan hutang:** tombol *Bayar sebagian* di daftar hutang mencatat pembayaran sebagian. Sisa hutang dan riwayat cicilan terlihat di daftar hutang, Riwayat transaksi, dan struk; jumlah yang melebihi sisa ditolak, dan hutang otomatis lunas saat sisanya 0. Salah catat? Pakai *Hapus cicilan terakhir*. Omzet tidak berubah karena sudah tercatat saat transaksi. Kalau barangnya diretur, sisa hutang dipotong dulu, lalu kelebihan cicilannya dikembalikan ke pembeli.
- **Batal & retur transaksi:** klik transaksi di *Transaksi terakhir* (Kasir) atau tombol *Batal / retur* di Riwayat transaksi (Laporan). *Retur sebagian* mengembalikan sebagian barang; *Batalkan transaksi* mengeluarkan seluruh transaksi dari omzet dan laba. Barang bisa masuk lagi ke stok (atau tidak, kalau rusak), alasan opsional, dan untuk hutang yang belum dibayar nilainya langsung dipotong dari hutang. Riwayat tetap terlihat dengan tanda *Dibatalkan* / *Ada retur*.
- **Tukar / tambah barang:** di dialog *Ubah transaksi* (klik transaksi di *Transaksi terakhir*, atau tombol *Tukar / retur / batal* di Riwayat transaksi) pilih barang yang dikembalikan (boleh kosong) lalu cari barang pengganti atau tambahan (nama/kode, Enter untuk tambah). Selisihnya dihitung otomatis: *Pembeli bayar tambahan*, *Uang kembalian*, atau untuk hutang yang belum dibayar *Hutang bertambah/berkurang*. Stok barang lama kembali (kalau dicentang) dan stok barang baru berkurang. Barang yang sudah ada di transaksi memakai harga di transaksi itu. Riwayat tercatat sebagai *Tukar* / *Tambah barang*. Seperti retur, perubahan omzet dan laba masuk ke tanggal transaksi aslinya, dan selisihnya dihitung di metode bayar transaksi itu.
- **Stok barang:** tambah, edit, dan hapus barang; atur harga jual dan modal (margin dihitung otomatis); stok minimum per barang; catat stok masuk (jumlah terisi saran pesan). Status Aman / Menipis / Habis, saran jumlah pesan, dan filter per status atau kategori.
- **Peringatan stok:** bisa dinyalakan atau dimatikan untuk stok menipis (≤ stok minimum) dan stok habis. Peringatan tampil sebagai banner di halaman Stok, badge di menu, daftar di lonceng notifikasi, dan pemberitahuan di kasir begitu transaksi membuat stok menipis atau habis.
- **Saran restock (satu rumus):** daftar *Perlu restock* di Stok, kartu *Saran restock* di Dashboard, dan dialog *Stok masuk* memakai hitungan yang sama. Barang masuk daftar kalau stok ≤ minimum atau diperkirakan habis dalam 3 hari; jumlah pesan = isi stok untuk 14 hari penjualan (rata-rata 14 hari terakhir), minimal 2× stok minimum.
- **Dashboard:** omzet bulan ini vs bulan lalu, progres target bulanan, laba bersih (laba kotor − pengeluaran), penjualan 7 hari, produk terlaris, insight otomatis, pengeluaran bulan ini (catat, lalu klik untuk mengubah atau menghapus), dan saran restock.
- **Laporan:** rentang 7 / 30 / 90 hari dibanding periode sebelumnya, grafik omzet harian, metode bayar, omzet per kategori, produk terlaris, unduh CSV, dan **riwayat transaksi**: setiap transaksi punya kode dari waktu bayar `JJMMTTBBYY` (jam, menit, tanggal, bulan, tahun; contoh `0752101226` = 07.52, 10-12-26, akhiran `-2` kalau ada dua transaksi di menit yang sama), bisa dicari per kode atau barang, dan diklik untuk melihat rinciannya.
- **Settings:** ringkasan per bulan dan per tahun (omzet, laba kotor, pengeluaran, laba bersih, transaksi, grafik), mode terang/gelap, 8 warna tema (diingat per perangkat), simpan dan import file data toko (JSON), **muat data barang** dari TSV, CSV, atau Excel .xlsx (judul kolom dikenali otomatis, pratinjau baru/diperbarui/dilewati, pilihan *Tambah & perbarui* atau *Ganti semua barang*, plus *Unduh daftar (TSV)* untuk diedit di Excel lalu dimuat lagi), kosongkan data (transaksi, riwayat, dan pengeluaran; barang opsional), dan target omzet bulanan.
- Tampilan ponsel dengan tab bar bawah: Kasir, Beranda, Stok, Laporan, Settings.

## Teknologi

React 19, TypeScript, Tailwind CSS v4 (struktur shadcn), Motion, lucide-react, Vite.

## Menjalankan

```bash
npm install
npm run dev
```

Build produksi: `npm run build`.

## Status

Proyek awal. Riwayat penjualan dan pengeluaran masih data contoh, dan ikut tersimpan setelah perubahan pertama. Sebelum dipakai di toko, hapus lewat Settings → Kosongkan data. Data toko tersimpan otomatis di browser (localStorage) per perangkat; pakai Simpan file di Settings untuk cadangan atau pindah perangkat.

## Kredit

Tampilan dibangun di atas template **Halden — CRM Dashboard** dari [Code and Chill](https://codeandchill.store/templates/halden).
