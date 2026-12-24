# LuminaRead — Roadmap pengembangan dan prompt agen

Rencana 24 Desember 2026 · [DimasNuryadin/lumina-read](https://github.com/DimasNuryadin/lumina-read/tree/1ed88e2e7d62337793b1f43ee725a67d7c50335c) · Acuan awal `1ed88e2`

Gunakan satu agen Antigravity untuk perubahan inti. Lampirkan dokumen ini di sesi proyek. Mulai dengan prompt pertama. Semua kotak di bawah adalah pekerjaan yang perlu diverifikasi dan belum dinyatakan selesai.

## Prompt pertama

```text
Kerjakan hanya P1 di proyek LuminaRead lokal. Baca panduan repo, periksa git status dan revisi terkini. Pertahankan perubahan pengguna. Verifikasi temuan roadmap terhadap kode aktual. Buat rencana singkat, lalu implementasikan perbaikan dan pengujian pada branch lokal terpisah.

Mulai dari src/components/reader/{ReaderToolbar,ReaderScreen,EpubReader,PdfReader}.tsx, src/lib/store/useReaderStore.ts, src/types/book.ts dan src/lib/db/index.ts. Telusuri aliran posisi dari halaman atau paragraf yang terlihat, ke penyimpanan, lalu kembali ke pembaca. Gunakan nomor halaman untuk PDF dan CFI untuk EPUB. Pastikan daftar isi dan bookmark benar-benar membuka tujuan. Jangan menebak posisi bookmark lama yang tidak memiliki CFI.

Reproduksi masalah dengan buku uji dan profil browser terpisah. Buat tes regresi dengan alat yang tersedia, atau tambahkan pengujian minimum bila belum ada. Jalankan lint, build, tes, dan skenario browser P1. Pertahankan mode offline dan data lama. Jangan mengunggah buku, mengaktifkan layanan berbayar, push, merge, atau deploy.

Laporkan file yang berubah, hasil perintah, masalah yang berhasil direproduksi, risiko tersisa, dan pemeriksaan yang belum dijalankan. Berhenti sesudah P1. Jangan mulai fitur berikutnya.
```

## Lima prioritas pertama

Selesaikan satu prioritas per tahap. Jika satu tahap terlalu besar, pecah menjadi perubahan kecil yang bisa diuji sendiri. Gunakan salinan data uji untuk simulasi kegagalan dan pemulihan.

### P1 · Navigasi dan posisi baca

- [x] Hubungkan pilihan bab EPUB ke pembaca. Buat setiap entri bookmark bisa dibuka dengan klik, sentuhan, dan keyboard. Pisahkan aksi hapus dari aksi buka.
- [x] Pakai satu jalur navigasi untuk daftar isi, bookmark, dan kelak hasil pencarian. Simpan nomor halaman PDF dan lokasi teks EPUB (CFI). Pertahankan pembacaan data lama dan tandai penanda yang lokasinya tidak bisa dipulihkan.
- [x] Uji apakah perubahan tema, font, atau render ulang membuat EPUB dimuat ulang atau progres tertimpa. Perbaiki jika terkonfirmasi. Pastikan mode dua halaman mencapai akhir PDF berjumlah halaman genap.

**Uji penerimaan** — Tandai dua paragraf berbeda di satu bab, pindah bab, perbesar font, tutup buku, lalu buka kembali secara offline. Kedua penanda harus mengarah ke paragraf masing-masing. Ulangi dengan dua halaman PDF. Buka buku lain dan pastikan penanda tidak tertukar.

### P2 · Highlight dan catatan

- [x] Tambahkan lapisan teks PDF yang sejajar dengan canvas. Sediakan seleksi, salin, sorot warna, tulis, ubah, dan hapus catatan. Gunakan rentang CFI untuk EPUB dan posisi relatif halaman untuk PDF.
- [x] Buat daftar anotasi per buku yang bisa difilter menurut bab dan warna. Simpan kutipan beserta catatannya. Versikan skema Dexie dan uji migrasi dari data lama.
- [x] Bedakan PDF teks dari PDF hasil pindai tanpa lapisan teks. Beri penjelasan saat seleksi tidak tersedia. Jangan menganggap OCR sudah tersedia.

**Uji penerimaan** — Sorotan tetap pada teks yang benar setelah zoom, perubahan font, rotasi layar, dan buka ulang offline. Migrasi tidak menghapus buku, progres, atau bookmark lama.

### P3 · Pencarian isi buku

- [x] Gunakan kembali ekstraksi teks P2 dan navigasi P1. Mulai dari satu buku aktif. Tampilkan potongan kalimat, bab atau halaman, jumlah hasil, serta tombol hasil berikutnya dan sebelumnya.
- [x] Sediakan tombol kembali ke posisi sebelum pencarian. Proses dokumen besar bertahap dan batalkan pencarian lama jika kata kunci berubah.

**Uji penerimaan** — Cari istilah yang muncul di tiga lokasi. Buka hasil kedua lalu kembali ke paragraf awal. Uji juga hasil kosong, PDF pindai, dan pencarian offline.

### P4 · Mode baca dan kenyamanan PDF di HP

- [x] Tambahkan opsi gulir kontinu PDF dan EPUB. Pertahankan mode halaman, dua halaman, dan gestur zoom. Render hanya halaman PDF yang terlihat dan beberapa di sekitarnya.
- [x] Sediakan Fit Page, Fit Width, potong margin otomatis per halaman, koreksi manual, dan reset. Ingat pengaturan per buku. Gunakan koordinat halaman asli untuk sorotan.
- [x] Uji kembali P1–P3 setelah mode tampilan berganti.

**Uji penerimaan** — Uji PDF dengan margin kiri dan kanan bergantian, tabel lebar, dan gambar hingga tepi. Pengguna dapat menonaktifkan pemotongan. Posisi baca, penanda, dan sorotan tetap sesuai. Cek layar sempit dan satu HP fisik jika tersedia.

### P5 · Backup dan pemulihan lokal

- [x] Ekspor arsip berversi berisi buku, progres, bookmark, anotasi, dan preferensi. Jelaskan cakupan dan ukuran sebelum ekspor. Tangani data biner buku secara utuh.
- [x] Validasi arsip sebelum mengubah basis data. Tampilkan pratinjau, konflik, dan opsi pemulihan. Kenali file identik berdasarkan isi saat impor maupun pemulihan. Jangan gabungkan edisi berbeda berdasarkan judul saja.
- [x] Cegah penimpaan data bila ruang tidak cukup atau arsip rusak. Gunakan transaksi atau area sementara dan uji pembatalan.

**Uji penerimaan** — Pulihkan arsip ke profil browser kosong tanpa internet. Bandingkan isi buku dan lokasi catatan. Impor kedua kali tidak membuat duplikat. Arsip rusak tidak mengubah koleksi awal.

## Setelah P1–P5 lulus

Urutan berikut adalah usulan. Setiap baris dapat dipecah menjadi beberapa rilis kecil. Pertahankan akses baca lokal tanpa wajib login.

| Tahap | Cakupan | Bukti selesai |
|---|---|---|
| L1 · Keandalan dan rak | Simpan progres otomatis, riwayat lima posisi, peringatan kapasitas, folder, koleksi, tempat sampah, pulihkan buku | Buku yang dipulihkan membawa semua catatan. Pembaca bisa kembali ke posisi sebelum lompatan. Folder dan koleksi ikut backup. |
| L2 · Masukan pengguna | Lapor bug, permintaan fitur, penilaian pengalaman, voting. Awali dengan templat GitHub Issues dan reaksi. | Pengguna melihat apa yang akan dikirim, termasuk jika laporan bersifat publik. Isi bacaan dan identitas pribadi tidak terlampir otomatis. |
| L3 · Alat bantu baca | Kamus, terjemahan, baca nyaring (TTS), pintasan keyboard, aksesibilitas, mode reflow untuk PDF yang sesuai | Navigasi berjalan dengan keyboard. Tersedia kontrol jeda dan lanjut. Beri tahu jika perlu jaringan. Reflow bisa dikembalikan ke tata letak asli. |
| L4 · Statistik | Durasi membaca aktif, progres, jumlah sorotan dan catatan, estimasi sisa waktu, target harian, streak | Tab latar tidak menambah waktu. Statistik harian mengikuti zona waktu pembaca. Data dapat direset dan dicadangkan. |
| L5 · Pustaka pengetahuan | Pencarian lintas buku dan catatan, ringkasan aktivitas per buku, ekspor Markdown dan Obsidian, kartu kutipan, berbagi, flashcard, ulasan berkala | Setiap catatan dapat dibuka di sumbernya. Hasil ekspor memuat kutipan satu kali beserta bab atau halaman dan catatan terkait. |
| L6 · Format tambahan | TXT, CBZ, lalu MOBI tanpa DRM. Uji setiap format secara terpisah. | Impor, sampul atau tampilan pengganti, buka ulang, progres, bookmark, dan backup berfungsi. Jelaskan batas pencarian untuk komik gambar. |
| L7 · Integrasi opsional | Ekspor Notion dan sinkronisasi Google Drive lintas perangkat. Pisahkan izin, status, serta tindakan putus koneksi. | Uji dua perangkat yang mengubah buku yang sama saat offline. Tidak ada catatan yang tertimpa diam-diam. Akses lokal tetap berjalan saat izin dicabut. |
| L8 · Asisten AI opsional | Tanya jawab bacaan dan ringkasan dengan rujukan halaman atau bab. Tampilkan cakupan teks yang diproses, pilihan penyedia, dan batas biaya. | Fitur mati secara bawaan. Pengguna menyetujui pengiriman teks ke luar perangkat. Jawaban bisa ditelusuri ke sumber atau menyatakan bagian terkait tidak ditemukan. |

## Cara membagi pekerjaan

- **P1–P5** — Satu agen memegang kode pembaca dan skema data. Agen kedua, bila perlu, hanya menulis tes pada direktori pengujian atau melakukan review tanpa mengedit kode aplikasi.
- **L1–L8** — Gunakan tugas paralel setelah antarmuka data disepakati. Contoh pasangan yang relatif terpisah adalah templat laporan GitHub dan fungsi ekspor Markdown. Tentukan satu pemilik untuk migrasi Dexie, tipe bersama, toolbar, dan integrasi akhir.
- **Setiap tahap** — Jalankan pemeriksaan pada gabungan perubahan. Catat bukti hasil aktual, pengujian yang terlewat, dan cara membatalkan perubahan. Pisahkan kegagalan yang sudah ada dari regresi baru. Jangan menguji pemulihan dengan menghapus data asli.

## Prompt lanjutan

```text
Kerjakan hanya tahap [ID] dari roadmap LuminaRead. Bandingkan kondisi repo saat ini dengan kriteria di tahap tersebut. Jaga kompatibilitas data lama dan mode offline. Pisahkan pekerjaan paralel hanya jika kepemilikan file jelas. Kerjakan implementasi dan tes regresi, lalu jalankan lint, build, pengujian terkait, dan pemeriksaan browser. Laporkan hasil nyata per kriteria dan risiko yang tersisa. Jangan push, merge, deploy, atau mengaktifkan integrasi luar tanpa instruksi. Berhenti setelah tahap ini.
```

## Referensi alat

- [Memilih pola kerja agen di Antigravity](https://antigravity.google/docs/learn/choosing-an-agent-pattern/)
- [Uji browser](https://antigravity.google/docs/commands/browser/) · [Swarm](https://antigravity.google/docs/swarm/) · [Teamwork](https://antigravity.google/docs/teamwork/)
- [Orkestrasi Orca](https://orca.dev/docs/cli/orchestration) · [Antigravity CLI di Orca](https://orca.dev/docs/agents/antigravity)
