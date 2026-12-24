# LuminaRead — Panduan melanjutkan pengembangan

Gunakan bersama `LuminaRead-Roadmap.md` setelah pekerjaan aktif berhenti di suatu tahap. Pertahankan roadmap awal, perubahan lokal, dan semua bukti uji yang sudah ada. Panduan ini tidak mengasumsikan tahap tertentu sudah selesai.

## 1. Tentukan titik lanjut

| Kondisi terakhir | Tindakan |
|---|---|
| Agen masih bekerja | Biarkan tugas saat ini mencapai titik berhenti. Jangan jalankan agen kedua yang mengubah file yang sama. |
| Agen menunggu persetujuan rencana | Tinjau ruang lingkup dan izinkan hanya tahap yang sesuai. |
| Pekerjaan terputus atau status tidak jelas | Pakai prompt pemeriksaan di bawah. Pertahankan perubahan yang belum di-commit. |
| Kode sudah ada tetapi pengujian belum lengkap | Uji bagian yang belum terbukti. Perbaiki kegagalan tanpa menulis ulang fitur yang sudah berfungsi. |
| P1–P5 sudah lulus | Jalankan uji gabungan A. Lanjutkan ke L1 jika lulus. |
| Sebagian L1–L8 sudah dikerjakan | Cocokkan setiap bagian dengan kriteria di bawah. Lanjutkan dari kekurangan pertama yang relevan. |

### Prompt pemeriksaan awal

Lampirkan kedua file Markdown di percakapan proyek, lalu kirim blok ini satu kali.

```text
Baca LuminaRead-Roadmap.md dan LuminaRead-Panduan-Lanjutan.md. Untuk giliran ini lakukan pemeriksaan tanpa mengubah file. Periksa branch, git status, perubahan lokal termasuk file baru, riwayat, checklist, kode, tes, dan laporan uji yang tersedia. Jangan reset, membersihkan, atau menimpa pekerjaan yang sedang berlangsung.

Petakan P1–P5 dan L1–L8 ke status Belum dimulai, Sebagian, Perlu diuji, Lulus, atau Terhambat. Sebutkan bukti dan kekurangan per tahap. Jangan menyimpulkan fitur lulus hanya dari checkbox atau kode yang terlihat. Gunakan bukti uji lama jika masih sesuai dengan revisi saat ini.

Pilih satu pekerjaan terkecil berikutnya, jelaskan dependensi, file yang perlu disentuh, risiko data, dan cara mengujinya. Tunjukkan rencana dalam bahasa Indonesia lalu tunggu persetujuan saya.
```

### Prompt pelaksanaan setelah rencana disetujui

```text
Saya setujui hanya pekerjaan berikutnya yang baru kamu usulkan. Pertahankan perubahan lokal dan fungsi yang sudah lulus. Kerjakan implementasi serta tes regresinya, lalu jalankan lint, build, tes yang relevan, dan uji browser sesuai kriteria. Gunakan profil dan buku uji tanpa data pribadi. Jangan commit, push, merge, deploy, mengirim data keluar, atau mengaktifkan biaya tanpa izin.

Perbarui hanya status yang ada buktinya. Laporkan perubahan, perintah dan hasil aktual, kegagalan, pengujian yang belum dijalankan, serta cara memulihkan perubahan. Jika tahap sudah lulus, usulkan satu pekerjaan berikutnya dan berhenti sebelum mulai mengerjakannya.
```

### Prompt untuk sesi baru atau sesudah beberapa tahap

```text
Baca kedua dokumen LuminaRead dan catatan progres terakhir. Cocokkan dengan kode dan perubahan lokal terkini. Pertahankan pekerjaan yang lulus. Jika kode berubah, ulangi hanya tes yang relevan. Usulkan satu bagian berikutnya yang belum lulus beserta uji penerimaan. Tunggu persetujuan sebelum mengedit.
```

## 2. Selesaikan lima prioritas pada roadmap pertama

Ikuti kriteria lengkap P1–P5 dari dokumen awal. Tabel ini membantu mengenali bagian yang perlu dilanjutkan.

| ID | Urutan implementasi | Bukti minimum untuk lanjut |
|---|---|---|
| P1 | Perbaiki navigasi daftar isi EPUB, bookmark interaktif, posisi teks EPUB (CFI), halaman PDF, dan pemulihan progres. | Dua penanda pada bab yang sama kembali ke paragraf berbeda setelah ukuran font berubah. PDF genap bisa ditamatkan dalam mode dua halaman. |
| P2 | Tambah seleksi dan salin teks, highlight warna, buat/edit/hapus catatan, filter bab dan warna, serta migrasi data. | Setelah rotasi, zoom, dan buka ulang offline, kutipan tetap tepat dan data lama utuh. PDF tanpa lapisan teks menampilkan penjelasan. |
| P3 | Cari isi buku aktif, tampilkan jumlah dan cuplikan beserta halaman atau bab. Sediakan navigasi antarhasil dan kembali ke posisi asal. | Hasil kedua dapat dibuka dan pembaca bisa kembali. Kueri lama tidak menimpa hasil baru. |
| P4 | Sediakan gulir kontinu PDF dan EPUB, Fit Page, Fit Width, Auto Crop, koreksi manual, reset, dan preferensi per buku. | Uji margin kiri/kanan bergantian, gambar tepi, dan tabel. Sorotan serta hasil pencarian tetap sejajar saat mode diganti. |
| P5 | Ekspor dan pulihkan buku beserta progres, bookmark, anotasi, dan pengaturan. Validasi arsip, ruang kosong, konflik, dan duplikat saat impor maupun pemulihan. | Pulihkan ke profil kosong tanpa jaringan. Impor dua kali tidak menduplikasi buku. Arsip rusak tidak mengubah data lama. |

**Uji gabungan A** — Gunakan satu EPUB dan satu PDF teks. Tandai posisi, buat sorotan dan catatan, cari isi buku, ganti mode baca, tutup dan buka offline. Ekspor lalu pulihkan di profil uji lain. Pastikan isi buku, lokasi, catatan, dan jumlah penanda sama. Jika gagal, perbaiki jalur yang gagal sebelum memperluas skema data.

## 3. Kerjakan semua fitur lanjutan

Setiap baris bisa menjadi satu tugas agen. Huruf a, b, dan c membagi tahap lama tanpa mengubah ID induk. Luluskan tahap induk setelah seluruh bagiannya lulus.

### L1 — Keandalan dan rak buku

| ID | Pekerjaan | Uji penerimaan |
|---|---|---|
| L1a | Simpan otomatis dan sediakan riwayat lima posisi terakhir per buku. Gunakan penyimpanan posisi dari P1. | Setelah enam lompatan, lima posisi terakhir dapat dibuka. Pindah buku dan buka ulang tidak mencampur riwayat. |
| L1b | Tampilkan kapasitas lokal bila tersedia, peringatan ruang menipis, dan akses ke backup. | Simulasikan penyimpanan penuh. Progres lama tetap ada dan pesan menjelaskan cara mengosongkan ruang. |
| L1c | Folder, koleksi, tempat sampah, pulihkan, dan hapus permanen dengan konfirmasi. | Satu buku dapat masuk beberapa koleksi tanpa menggandakan file. Pemulihan mengembalikan catatan, progres, dan keanggotaan koleksi. Backup mencakup data baru. |

### L2 — Feedback Center

| ID | Pekerjaan | Uji penerimaan |
|---|---|---|
| L2a | Form laporan bug, permintaan fitur, penilaian pengalaman baca, serta voting. Gunakan templat GitHub Issues dan reaksi untuk versi awal jika sesuai. | Pengguna bisa meninjau, mengubah, atau membatalkan kiriman. Tandai laporan publik dan kebutuhan akun GitHub. Isi buku, kutipan, serta identitas pengguna tidak dilampirkan otomatis. Uji tanpa mengirim laporan sungguhan. |

### L3 — Study Mode, alat baca, dan aksesibilitas

| ID | Pekerjaan | Uji penerimaan |
|---|---|---|
| L3a | Satukan aksi pada menu seleksi teks. Gunakan kembali highlight, catatan, dan salin dari P2. Tambahkan kamus, terjemahan, dan berbagi teks. | Seleksi lewat sentuhan dan mouse bekerja pada EPUB dan PDF teks. Menu tidak terpotong. Tampilkan kebutuhan jaringan dan minta izin sebelum mengirim teks. |
| L3b | Tambahkan Baca Nyaring ke menu yang sama. Sediakan mulai, jeda, lanjut, dan berhenti. | Pengguna dapat mendengarkan bagian terpilih, menghentikannya, lalu berpindah buku tanpa suara ganda. Jelaskan jika suara tidak tersedia. |
| L3c | Pintasan keyboard, fokus terlihat, label tombol untuk pembaca layar, dan reflow pada PDF yang mendukungnya. | Semua aksi inti bisa dijangkau dengan keyboard. Reflow dapat dikembalikan ke tampilan asli. Dokumen kompleks tetap dapat dibaca dalam mode halaman. |

### L4 — Statistik dan kebiasaan membaca

| ID | Pekerjaan | Uji penerimaan |
|---|---|---|
| L4a | Hitung waktu baca aktif, progres, jumlah highlight, catatan dan bookmark, serta estimasi sisa waktu per buku. | Tab tersembunyi tidak menambah waktu. Dua tab tidak menggandakan durasi. Tampilkan keterangan saat data belum cukup untuk estimasi. |
| L4b | Target harian, streak, ringkasan harian, backup dan reset statistik. | Uji pergantian hari menurut zona waktu pengguna, hari yang terlewat, dan pemulihan statistik. Reset statistik tidak menghapus isi buku. |

### L5 — Personal Knowledge Library

| ID | Pekerjaan | Uji penerimaan |
|---|---|---|
| L5a | Gabungkan ringkasan per buku, pencarian isi lintas koleksi dan catatan, serta filter buku, bab, dan warna. | Dua buku berisi istilah yang sama. Setiap hasil membuka sumber dan posisi yang tepat. Buku di tempat sampah tidak muncul sebagai hasil aktif. |
| L5b | Ekspor Markdown yang bisa dibuka di Obsidian. Buat kartu kutipan untuk dibagikan ke media sosial. | Kutipan dan catatan muncul sekali dengan sumbernya. Kartu bisa ditinjau dan disimpan lokal tanpa dipublikasikan. |
| L5c | Buat flashcard dari sorotan dan sediakan ulasan berkala untuk kartu serta highlight. | Pengguna bisa meninjau ulang, membuka sumber, dan memulihkan jadwal ulasan dari backup. |

**Uji gabungan B** — Dari satu seleksi teks, uji tujuh aksi Study Mode. Buat highlight, tambah catatan, salin, terjemahkan, buka kamus, gunakan baca nyaring, dan bagikan lewat pratinjau. Lalu cari kembali catatan dari rak, buat flashcard, ekspor Markdown dan pulihkan backup. Periksa statistik serta tautan sumber.

### L6 — Format tambahan

| ID | Pekerjaan | Uji penerimaan |
|---|---|---|
| L6a | TXT, termasuk teks Unicode dan paragraf panjang. | Uji impor, pencarian, posisi baca, bookmark, buka ulang, dan backup. |
| L6b | CBZ untuk komik dengan urutan halaman natural. | Urutan 1, 2, 10 benar. Sampul, zoom, navigasi, posisi, bookmark, dan backup berfungsi. Jelaskan batas pencarian pada gambar. |
| L6c | MOBI tanpa DRM. Evaluasi kecocokan parser, lisensi, dan dampak ukuran aplikasi sebelum memilih dependensi. | Uji buku yang didukung, berkas rusak, dan format yang tidak didukung. Verifikasi sampul, posisi, bookmark, serta pemulihan. |

### L7 — Integrasi pilihan pengguna

| ID | Pekerjaan | Uji penerimaan |
|---|---|---|
| L7a | Ekspor catatan dan highlight ke Notion dengan pemilihan tujuan serta pratinjau. | Pengguna bisa membatalkan. Ekspor berulang ditangani tanpa duplikat diam-diam. Putus akses tidak memengaruhi catatan lokal. |
| L7b | Sinkronisasi Google Drive lintas perangkat. Jelaskan data yang disinkronkan, status, konflik, coba lagi, dan putus koneksi. | Dua perangkat mengubah catatan yang sama saat offline. Saat terhubung, kedua perubahan dapat ditinjau dan dipulihkan. Hapus dan pulihkan buku tanpa menghilangkan isi perangkat lain secara diam-diam. |

### L8 — Asisten AI opsional

| ID | Pekerjaan | Uji penerimaan |
|---|---|---|
| L8a | Kontrol aktif/nonaktif, pilihan penyedia, cakupan teks, persetujuan pengiriman, dan batas biaya. | Mati secara bawaan. Tidak ada permintaan AI saat nonaktif, izin ditolak, atau batas tercapai. Pembaca lokal tetap berjalan. |
| L8b | Ringkasan dan tanya jawab berdasarkan bacaan dengan rujukan bab atau halaman yang dapat dibuka. | Uji pertanyaan dengan dan tanpa jawaban di buku. Rujukan membuka sumber yang benar. Jika bukti tidak cukup, aplikasi menyatakannya. |

**Uji gabungan C** — Uji migrasi dari data versi lama, instalasi baru, pembukaan ulang PWA offline, seluruh format, backup, putus jaringan, dan pencabutan izin integrasi. Jika layanan asli belum diuji dengan izin dan akun uji, tandai integrasinya “Perlu diuji”. Bedakan hasil simulasi dan hasil nyata.

## 4. Jaga kualitas selama pengembangan

- Pertahankan pembaca inti gratis, tanpa iklan, offline-first, dan tanpa wajib login. Integrasi daring serta AI bersifat opsional bagi pembaca dan tetap termasuk target pembangunan.
- Gunakan komponen dan tema LuminaRead yang sudah ada. Uji layar sempit, desktop, tema terang, sepia, gelap, serta Zen Mode. Pastikan panel menampilkan keadaan kosong, proses berlangsung, kegagalan, dan cara mencoba lagi jika relevan.
- Untuk tiap perubahan data, dokumentasikan versi skema, migrasi, cakupan backup, dan cara pemulihan. Uji hanya dengan salinan data. Pertahankan satu penanggung jawab untuk skema dan integrasi bersama.
- Ukur waktu buka buku, pencarian pertama, dan penggunaan memori pada buku serta perangkat uji yang sama sebelum dan sesudah perubahan besar. Catat median tiga percobaan jika memungkinkan. Investigasi perlambatan yang berulang.
- Jalankan pengujian pada hasil gabungan. Periksa regresi saat mengubah format, navigasi, penyimpanan, dan tampilan. Tandai batasan perangkat atau layanan yang belum bisa diuji.
- Gunakan satu agen untuk perubahan inti. Jika membagi pekerjaan, pisahkan kepemilikan file. Contoh yang dapat berjalan bersamaan adalah templat feedback dan pengujian ekspor Markdown setelah format datanya stabil.

## 5. Catatan progres untuk pergantian sesi

Gunakan catatan proyek yang sudah ada. Jika belum tersedia, simpan tabel berikut dalam dokumen progres terpisah. Tambahkan satu baris setiap selesai menguji bagian tertentu. Jangan hapus riwayat lama.

| Tanggal dan revisi | ID | Status | Bukti uji atau lokasi laporan | Kekurangan dan langkah berikutnya |
|---|---|---|---|---|
| … | … | … | … | … |

**Selesai** berarti semua bagian P1–P5, L1–L8 dan uji gabungan A–C sudah memiliki bukti yang relevan. Catat setiap pengecualian secara terbuka sebelum rilis.
