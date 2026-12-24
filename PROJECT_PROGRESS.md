# LuminaRead — Project Progress Tracker

Dokumen ini melacak seluruh progres pengembangan LuminaRead dari **P1** hingga **L8**, termasuk **P4b (Mobile-First & Realistic Physical Book)** dan **Uji Gabungan A–C**, sesuai gabungan [docs/LuminaRead-Roadmap.md](docs/LuminaRead-Roadmap.md), [docs/LuminaRead-Panduan-Lanjutan.md](docs/LuminaRead-Panduan-Lanjutan.md), dan [docs/LuminaRead-Mobile-First.md](docs/LuminaRead-Mobile-First.md).

---

## Ringkasan Status

| Tahap | Cakupan | Status | Bukti Uji / Catatan |
|---|---|---|---|
| **P1** | Navigasi daftar isi EPUB, bookmark CFI/halaman, stabilitas progres, akhir PDF genap 2 halaman | **Lulus** | `navigation.test.ts` (6/6), verifikasi browser P1, ter-merge ke `main` (`c9f9519`) |
| **P2** | Lapisan teks PDF, seleksi/salin, sorotan warna & catatan, filter, deteksi PDF pindai, Dexie v2 | **Lulus** | `annotations.test.ts` (4/4 incl. migrasi v1→v2), verifikasi browser P2, ter-merge ke `main` |
| **P3** | Pencarian isi buku bertahap (PDF & EPUB), pembatalan `AbortSignal`, kembali ke posisi awal, offline | **Lulus** | `search.test.ts` (5/5), verifikasi browser P3 (online & offline), ter-merge ke `main` |
| **P4** | Gulir kontinu PDF (virtualisasi ±2) & EPUB, Fit Page/Width, Auto/Manual Crop, preferensi per buku | **Lulus** | `pdfLayout.test.ts` (5/5), verifikasi browser P4 + `390×844` + regresi P1–P3, ter-merge ke `main` |
| **P5** | Ekspor `.zip` berversi + biner utuh, validasi & cek kapasitas, deteksi duplikat SHA-256, restore transaksional | **Lulus** | `archive.test.ts` (3/3), verifikasi browser P5 (DB kosong offline, arsip rusak, anti-duplikat), ter-merge ke `main` |
| **P4b** | Mobile-first (`320–430px`), buku fisik (ketebalan dinamis, lipatan mengikuti jari, `page-turn.mp3`, adaptive perf), 4 mode baca PDF & EPUB | **Lulus (Simulasi Desktop & Mobile)** | `bookPhysics.test.ts` (4/4), MP3 `4,076` B, verifikasi `320×640` & `390×844` + 4 mode PDF & EPUB; perangkat HP fisik belum diuji |
| **Uji Gabungan A** | End-to-end EPUB + PDF (P1–P5 + P4b) offline & pulihkan di profil uji kosong | **Lulus** | Ekspor `.zip` (`33,836` B, 9 buku, 8 bookmark, 7 catatan), hapus DB, pulihkan offline, verifikasi isi & lokasi |
| **L1a** | Simpan otomatis & riwayat lima posisi terakhir per buku | **Lulus (Browser & Unit)** | `positionHistory.test.ts` (2/2), verifikasi browser panel Bookmark & `RIWAYAT 5 POSISI TERAKHIR` |
| **L1b** | Kapasitas lokal, peringatan ruang menipis, proteksi penyimpanan penuh, & akses backup | **Lulus (Browser & Unit)** | `storageQuota.test.ts` (2/2), verifikasi browser bar `Kapasitas Penyimpanan Lokal` (`13 KB` → `159 KB`) |
| **L1c** | Folder, koleksi, tempat sampah, pulihkan, dan hapus permanen dengan konfirmasi | **Lulus (Browser & Unit)** | `collectionsTrash.test.ts` (3/3), verifikasi browser buat koleksi & tab `Tempat Sampah` |
| **L2 (L2a)** | Feedback Center (bug/fitur/rating/voting via templat GitHub Issues tanpa lampiran otomatis isi buku/identitas) | **Lulus (Browser & Unit)** | `githubTemplates.test.ts` (4/4), verifikasi browser Pratinjau/Edit/Batal tanpa kirim ke GitHub |
| **L3 (L3a–L3c)** | Study Mode (menu seleksi terpadu, Baca Nyaring, pintasan keyboard, fokus terlihat, `aria-label`, & PDF reflow) | **Lulus (Browser PDF & Unit)** | `studyActions.test.ts` (4/4), `speech.test.ts` (2/2), `l3cAccessibilityReflow.test.ts` (3/3), verifikasi browser `1280×800` & `390×844` tanpa terpotong (EPUB seleksi langsung belum diuji di browser) |
| **L4 (L4a–L4b)** | Statistik membaca aktif (anti-double tab), estimasi sisa waktu, target harian, streak, ringkasan 7 hari, backup & reset statistik aman | **Lulus (Browser & Unit)** | `readingTracker.test.ts` (3/3), `readingGoals.test.ts` (2/2), verifikasi browser Desktop `1280×800` & Mobile `390×844` (ubah target, ringkasan 7 hari, reset tanpa hapus buku) |
| **L5 (L5a–L5c)** | Personal Knowledge Library (pencarian lintas koleksi/catatan, filter buku/bab/warna, ekspor Markdown/Obsidian, kartu kutipan, flashcard & ulasan berkala) | **Lulus (Browser & Unit)** | `libraryKnowledge.test.ts` (2/2), `markdownQuoteExport.test.ts` (3/3), `flashcards.test.ts` (2/2), verifikasi browser & backup/restore jadwal ulasan |
| **Uji Gabungan B** | End-to-end Study Mode (7 aksi), pencarian lintas buku, flashcard, ekspor Markdown, statistik, & backup | **Lulus (Browser & Unit)** | Verifikasi browser `1280×800` & `390×844`: 7 aksi seleksi, `+ Flashcard` → `Balik Kartu` → `Baik` (`Ulas 1h lagi`), Obsidian `.zip`, Backup `.zip`, Statistik (`3 mnt`, 2 sorotan/catatan), & `Buka Sumber` ke Halaman 2 |
| **L6 (L6a–L6c)** | Format tambahan: TXT (Unicode), CBZ (urutan natural `1, 2, 10`), & MOBI tanpa DRM (parser internal 0 dependensi) | **Lulus (Browser & Unit)** | `txtParser.test.ts` (3/3), `cbzParser.test.ts` (3/3), `mobiParser.test.ts` (3/3), verifikasi browser `.azw3` ditolak, `.mobi` rusak ditolak, & `novel-uji.mobi` + sampul + Hal 2 + bookmark + backup |
| **L7 (L7a–L7b)** | Integrasi opsional: Ekspor Notion & sinkronisasi Google Drive lintas perangkat dengan resolusi konflik | **Belum dimulai** | — |
| **L8 (L8a–L8b)** | Asisten AI opsional (mati bawaan, izin eksplisit, batas biaya, Q&A & ringkasan dengan rujukan sumber) | **Belum dimulai** | — |
| **Uji Gabungan C** | End-to-end migrasi versi lama, PWA offline, semua format, backup, putus jaringan & pencabutan izin | **Belum dimulai** | Dijalankan setelah L8 |

---

## Log Pemeriksaan & Pengukuran

| Tanggal & Revisi | ID | Status | Bukti Uji / Lokasi Laporan | Catatan & Langkah Berikutnya |
|---|---|---|---|---|
| 2026-12-24 (`main` pasca-P5) | P1–P5 | Lulus | `npm test` (23/23), `tsc --noEmit`, `next build`, verifikasi browser P1–P5 | Memulai P4b pada branch `feat/p4b-realistic-book-mobile` |
| 2026-12-24 (`feat/p4b-realistic-book-mobile`) | P4b & Uji Gabungan A | Lulus (Simulasi) | `npm test` (27/27), `tsc --noEmit`, `next build`, `eslint` (0 error), verifikasi browser `320×640` & `390×844`, Uji Gabungan A offline | Perangkat HP fisik belum terhubung; siap lanjut ke **L1 (L1a)** setelah persetujuan |
| 2026-12-24 (`feat/l1a-position-history`) | L1a | Perlu diuji (Browser) | `npm test` (29/29), `tsc --noEmit`, `next build`, `eslint` (0 error) | Uji browser L1a belum selesai karena kuota subagent browser (`429`); perlu verifikasi manual/ulang |
| 2026-12-24 (`feat/l1b-storage-capacity`) | L1b | Perlu diuji (Browser) | `npm test` (31/31), `tsc --noEmit`, `next build`, `eslint` (0 error) | Uji penyimpanan penuh & `QuotaExceededError` lulus via Vitest; uji UI browser tertunda kuota (`429`) |
| 2026-12-24 (`feat/l1c-collections-and-trash`) | L1c | Perlu diuji (Browser) | `npm test` (34/34), `tsc --noEmit`, `next build`, `eslint` (0 error) | Multi-koleksi tanpa duplikat, soft delete/pulihkan/hapus permanen, migrasi Dexie v3, & backup v2 lulus Vitest |
| 2026-12-24 (`feat/l2a-feedback-center`) | L2a | Perlu diuji (Browser) | `npm test` (38/38), `tsc --noEmit`, `next build`, `eslint` (0 error) | Templat GitHub Issues (bug, fitur, rating 1–5, voting, pratinjau/edit/salin/batal) & privasi lulus Vitest tanpa kirim ke GitHub |
| 2026-12-24 (`feat/l3a-study-selection`) | L3a | Perlu diuji (Browser) | `npm test` (42/42), `tsc --noEmit`, `next build`, `eslint` (0 error) | Menu seleksi terpadu (`SelectionPopover`) dengan kamus, terjemahan (gerbang izin jaringan), & pratinjau berbagi |
| 2026-12-24 (`feat/l3b-read-aloud`) | L3b | Perlu diuji (Browser) | `npm test` (44/44), `tsc --noEmit`, `next build`, `eslint` (0 error) | Baca Nyaring (`speech.ts`, `SelectionPopover`, `ReaderScreen`) dengan mulai/jeda/lanjut/berhenti & pembatalan saat pindah buku |
| 2026-12-24 (`feat/l3c-accessibility-reflow`) | L3c | Perlu diuji (Browser) | `npm test` (47/47), `tsc --noEmit`, `next build`, `eslint` (0 error) | Pintasan keyboard inti, `:focus-visible`, `aria-label` toolbar, & PDF Reflow (`pdfReflow.ts`) yang dapat dikembalikan ke halaman asli |
| 2026-12-24 (`feat/l4a-reading-stats`) | L1a–L4a | Lulus (Browser & Unit) | `npm test` (50/50), `tsc --noEmit`, `next build`, `eslint` (0 error), verifikasi browser `1280×800` & `390×844` | Seluruh alur UI L1a–L4a terverifikasi di browser tanpa elemen terpotong (`scrollWidth === 390` pada mobile); siap commit/push L4a |
| 2026-12-24 (`feat/l4b-goals-streak-backup`) | L4b | Lulus (Browser & Unit) | `npm test` (52/52), `tsc --noEmit`, `next build`, `eslint` (0 error), verifikasi browser `1280×800` & `390×844` | Target harian, streak zona waktu lokal, ringkasan 7 hari, backup/restore statistik `.zip`, & reset statistik aman lulus unit + browser |
| 2026-12-24 (`feat/l5a-knowledge-library`) | L5a | Lulus (Browser & Unit) | `npm test` (54/54), `tsc --noEmit`, `next build`, `eslint` (0 error di file L5a), verifikasi browser `1280×800` & `390×844` | Indeks & pencarian lintas buku aktif (`libraryKnowledge.ts`), filter buku/bab/warna, pengecualian sampah, & navigasi sumber tepat |
| 2026-12-24 (`feat/l5b-markdown-quote-cards`) | L5b | Lulus (Browser & Unit) | `npm test` (57/57), `tsc --noEmit`, `next build`, `eslint` (0 error), verifikasi browser `1280×800` & `390×844` | Ekspor Markdown Obsidian (`.md` & `.zip` tanpa duplikasi) + Kartu Kutipan lokal (SVG/PNG) terverifikasi tanpa terpotong |
| 2026-12-24 (`feat/l5c-flashcards-spaced-review`) | L5c & Uji Gabungan B | Lulus (Browser & Unit) | `npm test` (59/59), `tsc --noEmit`, `next build`, `eslint` (0 error), Uji Gabungan B `1280×800` & `390×844` | Dexie v5 `flashcards`, jadwal SM-2, backup/restore jadwal ulasan, 7 aksi Study Mode, & tautan sumber Halaman 2 lulus |
| 2026-12-24 (`feat/l6a-txt-format`) | L6a | Lulus (Browser & Unit) | `npm test` (62/62), `tsc --noEmit`, `next build`, `eslint` (0 error), verifikasi browser `uji-unicode.txt` | Parser & `TxtReader` (UTF-8/UTF-16 Unicode, paragraf panjang, pencarian, bookmark, buka ulang, & backup `.zip`) lulus |
| 2026-12-24 (`feat/l6b-cbz-format`) | L6b | Lulus (Browser & Unit) | `npm test` (65/65), `tsc --noEmit`, `next build`, `eslint` (0 error), verifikasi browser `komik-natural.cbz` | `cbzParser.ts` (natural sort `1, 2, 10`, sampul halaman 1) & `CbzReader` (zoom, navigasi, batas pencarian gambar, bookmark, backup) lulus |
| 2026-12-24 (`feat/l6c-mobi-format`) | L6c | Lulus (Browser & Unit) | `npm test` (68/68), `tsc --noEmit`, `next build`, `eslint` (0 error), verifikasi browser `novel-uji.mobi` | Parser MOBI6 internal (0 dependensi, PalmDOC LZ77, deteksi DRM/rusak, sampul, posisi, bookmark, & backup `.zip`) lulus |
