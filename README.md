# LuminaRead 📖✨

> **Modern, High-Performance Offline-First E-Book Reader** supporting **PDF, EPUB, TXT, CBZ, dan MOBI tanpa DRM** dengan pengalaman buku fisik realistis, manajemen rak buku lokal, dan integrasi opsional yang transparan.

[![Next.js 16](https://img.shields.io/badge/Next.js-16.4-black?style=for-the-badge&logo=next.js)](https://nextjs.org)
[![React 19](https://img.shields.io/badge/React-19.3-61DAFB?style=for-the-badge&logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0-3178C6?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4.3-38B2AC?style=for-the-badge&logo=tailwind-css)](https://tailwindcss.com)
[![IndexedDB](https://img.shields.io/badge/IndexedDB-Dexie.js-orange?style=for-the-badge&logo=database)](https://dexie.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg?style=for-the-badge)](LICENSE)

---

## 🌟 Deskripsi Singkat

**LuminaRead** adalah aplikasi pembaca buku digital (*e-book reader*) *offline-first* & *mobile-first* yang berjalan langsung di browser tanpa server backend wajib. Semua file buku dan progres baca Anda tersimpan lokal di perangkat menggunakan **IndexedDB (Dexie.js)** serta dapat dipasang sebagai **PWA** yang langsung siap offline sejak kunjungan pertama.

---

## ⚡ Fitur Utama

### 1. 📚 Dukungan Multi-Format Lengkap
* **PDF (`pdfjs-dist`):** Render HiDPI tajam dengan web worker lokal, teks terseleksi untuk sorotan/catatan, auto-crop margin, mode reflow teks, dan dukungan *two-page spread*.
* **EPUB (`epubjs`):** Pembaca *reflowable* dengan sanitasi OPF otomatis, navigasi bab/daftar isi, nomor halaman & lompat halaman, sorotan CFI, serta **Continuous Vertical Scroll lintas bab**.
* **TXT:** Dekoder UTF-8/UTF-16 otomatis dengan paginasi adaptif, daftar isi otomatis, sorotan, dan pencarian lokal.
* **CBZ (Komik):** Pembaca arsip komik `.cbz` dengan pengurutan halaman alami (*natural sort*), zoom, dan bookmark.
* **MOBI (Tanpa DRM):** Ekstraksi metadata, sampul opsional, dan paginasi teks untuk berkas `.mobi` bebas DRM.

### 2. ✨ Pengalaman Membaca Realistis & 4 Mode Baca
* **4 Mode Membaca:** *Realistic Book (Page Curl)* interaktif mengikuti gerakan jari, *Continuous Vertical Scroll*, *Horizontal Slide*, dan *Instant (No Animation)* — dapat diganti tanpa kehilangan progres, bookmark, atau anotasi.
* **Fisika Buku & Audio:** Ketebalan tepi kertas dinamis sesuai progres, bayangan lipatan buku, suara membalik halaman dengan `page-turn.mp3`, serta *Adaptive Performance Guard* untuk perangkat *low-end*.
* **Zen Mode & Aksesibilitas:** Mode layar penuh bebas gangguan, pintasan keyboard, serta fitur *Text-to-Speech* (*Read-Aloud*).

### 3. 🗄️ Rak Buku, Pengetahuan, & Belajar Aktif
* **Manajemen Rak Lokal:** Koleksi/folder, tempat sampah (*Trash*) dengan pemulihan utuh, deduplikasi `contentHash` SHA-256, dan indikator kuota penyimpanan perangkat.
* **Sorotan, Catatan, & Flashcard:** Pencarian lintas buku (*Knowledge Library*), ekspor kutipan Markdown, statistik & target membaca harian, serta kartu belajar *spaced repetition*.
* **Backup & Pulihkan Lokal (`.zip`):** Ekspor dan impor transaksional seluruh buku biner, progres, bookmark, anotasi, dan preferensi.

### 4. 🎨 Tema Tampilan & Warna Aksen
* **3 Mode Tampilan:** *Light*, *Sepia*, dan *Dark Mode* berkontras tinggi.
* **6 Tema Warna Aksen:** *Terracotta*, *Amber*, *Emerald*, *Cobalt*, *Indigo*, dan *Rose*.

---

## 🔒 Privasi & Data yang Dikirim Jika Integrasi Opsional Diaktifkan

Secara bawaan, **LuminaRead berjalan 100% lokal di perangkat** tanpa mengirim data ke server mana pun. Fitur eksternal bersifat **opsional** dan hanya berjalan atas perintah eksplisit pengguna:

| Integrasi Opsional | Data yang Dikirim ke Layanan Terkait | Data yang **Tidak** Dikirim |
| :--- | :--- | :--- |
| **Google Drive Sync** (`appDataFolder`) | Metadata daftar buku (judul, penulis, format, `contentHash`, status hapus/pulih, progres/lokasi baca), bookmark, sorotan & catatan, koleksi, dan flashcard ke berkas `luminaread-sync-state.json`. | **File biner buku (`Blob` PDF/EPUB/TXT/CBZ/MOBI) tidak pernah diunggah otomatis.** |
| **Notion Export** | Kutipan sorotan, catatan pengguna, judul buku, dan label bab/halaman ke *Page* atau *Database* Notion tujuan yang dipilih pengguna (dikirim dalam batch pasangan blok utuh). | File biner buku, daftar buku yang tidak dipilih, dan item yang sudah pernah diekspor tanpa perubahan. |
| **Asisten Baca AI (BYOK)** | Nonaktif secara bawaan. Bila diaktifkan dengan kunci/endpoint sendiri, hanya teks pilihan atau teks halaman/bab aktif dan pertanyaan pengguna yang dikirim ke penyedia AI pilihan pengguna. | Seluruh pustaka/file buku dan kredensial layanan lain. |

> Memutus koneksi integrasi mana pun dari UI hanya menghapus token/konfigurasi lokal dan **tidak menghapus** buku, progres, maupun catatan di IndexedDB.

---

## 🏗️ Tech Stack

* **Frontend:** Next.js 16.4 (App Router), React 19, TypeScript
* **Styling:** Tailwind CSS v4, Lucide React
* **State & Storage:** Zustand, Dexie.js (IndexedDB), JSZip
* **Reader Engines:** `pdfjs-dist`, `epubjs`
* **Offline PWA:** Service Worker (`public/sw.js`, cache `luminaread-v4`) dengan pre-cache otomatis aset inti & chunk Next.js pada kunjungan pertama.

---

## 🚀 Panduan Memulai (Local Setup)

### Prasyarat
* Node.js v20+ (atau v18.18+)
* npm

### Langkah Instalasi & Pengembangan
```bash
git clone https://github.com/DimasNuryadin/lumina-read.git
cd lumina-read
npm ci
npm run dev
```

Buka [http://localhost:3000](http://localhost:3000) di peramban Anda.

### Build Produksi & Verifikasi Kualitas
```bash
npm run lint
npx tsc --noEmit
npm test
npm run build
npm run start
```

---

## 👨‍💻 Penulis

* **Dimas Nuryadin** — [GitHub (@DimasNuryadin)](https://github.com/DimasNuryadin) • [Email](mailto:dimasnuryadinn@gmail.com)

---

## 📄 Lisensi

Proyek ini dilisensikan di bawah lisensi **MIT** — lihat berkas [LICENSE](LICENSE) untuk informasi lebih lanjut.
