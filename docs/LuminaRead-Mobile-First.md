# LuminaRead · Mobile-first dan sensasi buku fisik

Berlaku sejak tahap yang sedang berjalan sampai L8. Pertahankan semua fitur pada kedua roadmap. Prioritas tertinggi adalah respons sentuhan yang ringan, keterbacaan, dan posisi baca yang benar. Perhalus efek sejauh perangkat mampu.

## Prompt untuk Antigravity

```text
Baca LuminaRead-Mobile-First.md bersama roadmap yang sedang digunakan. Terapkan mobile-first dan batas performa pada semua tahap, termasuk UI rak, pencarian, pengaturan, catatan dan integrasi. Selesaikan pekerjaan aktif dengan aman. Jangan mengulang bagian yang sudah lulus.

Saat mencapai P4, masukkan pekerjaan M1–M4 di bawah ke rencana P4. Jika P4 sudah selesai, kerjakan sebagai P4b di titik berhenti terdekat. Jika P4 sedang berlangsung, gabungkan dengan rencana P4 yang ada. Periksa kode lokal terbaru dan jadikan reference/LuminaRead-Book.html sebagai contoh gerakan saja. Pertahankan identitas visual LuminaRead. Gunakan aset lokal public/audio/page-turn.mp3 untuk efek kertas dan jangan putar dua sumber suara sekaligus.

Tunjukkan rencana, risiko, serta cara mengukur performa. Ikuti alur persetujuan proyek. Jangan commit, push, merge atau deploy tanpa instruksi. Laporkan pengujian yang benar-benar dijalankan. Jika HP fisik tidak tersedia, tandai hasil perangkat nyata belum teruji.
```

## Dasar implementasi

Tinjauan GitHub pada revisi `6deb299` menemukan kontrol curl, slide, dan tanpa animasi di ReaderToolbar. PdfReader memakai translateX dan tumpukan lebar tetap. EpubReader memanggil navigasi rendition dan suara. Verifikasi kembali karena kode lokal bisa lebih baru.

Paket menyertakan contoh enam halaman fiksi yang bisa dibuka offline dan satu efek suara MP3 mono sekitar 4 KB. Contoh hanya memperagakan lipatan, suara dan tepi halaman. Hindari menyalin teks contoh, pembatasan seleksi, penyisipan audio base64 atau markup HTML contoh ke pembaca produksi. Pakai elemen dan API PDF/EPUB asli. Jangan memuat contoh sebagai bagian bundle aplikasi.

### M1 · HP sebagai ukuran dasar

- [ ] Mulai dari lebar 320, 360, 390 dan 430 piksel CSS. Uji portrait, landscape, perubahan tinggi bilah browser, keyboard virtual, dan safe area. Tombol utama minimal 44 × 44 piksel CSS sebagai sasaran desain. Pastikan halaman terakhir dan kolom catatan tetap bisa dijangkau.
- [ ] Tampilkan satu halaman untuk HP portrait. Sediakan dua halaman di layar yang cukup lebar. Prioritaskan lebar isi, gunakan tepi lebih tipis saat ruang sempit. Sediakan navigasi tombol, ketukan dan usapan. Pertahankan akses ke Zen Mode.
- [ ] Saat pengguna memilih teks, membuat sorotan, menggeser PDF yang diperbesar, mencubit, membuka panel, atau menggulir vertikal, jangan membalik halaman. Hentikan interaksi saat pointer dibatalkan atau perangkat diputar. Jangan mengambil alih gestur sistem di tepi layar.

### M2 · Buku tampak dari depan

- [ ] Tampilkan lembar datar saat diam. Tambahkan garis punggung, bayangan kontak, serat tepi tipis, dan sedikit sampul yang terlihat di belakang. Gunakan lapisan dekoratif CSS yang tidak menangkap sentuhan. Jangan menggambar satu elemen per lembar.
- [ ] Untuk buku kiri-ke-kanan, awal buku tebal di kanan, tengah seimbang, akhir tebal di kiri. Gunakan progres tampilan PDF dari nomor halaman pertama hingga terakhir dan progres lokasi EPUB yang sudah siap. Tangani buku satu halaman dan progres yang belum diketahui. Untuk buku kanan-ke-kiri, cerminkan arah.
- [ ] Saran awal untuk HP adalah total ruang tepi tetap 8–14 piksel CSS. Bagi ruang mengikuti progres dengan batas minimum di tiap sisi. Pertahankan luas teks dan posisi halaman agar tata letak EPUB tidak berubah atau memicu pagination ulang. Skala ketebalan total untuk buku tipis dan tebal dalam batas itu.
- [ ] Pertahankan tema terang, sepia dan OLED. Hindari efek yang mengaburkan huruf. Dalam mode gulir kontinu, sembunyikan efek pembalikan.

### M3 · Gerakan lembar mengikuti jari

- [ ] Gunakan satu pengendali gestur untuk PDF dan EPUB. Saat jari menarik sisi kanan ke kiri, angkat sudut sesuai tinggi sentuhan. Gerakkan garis lipatan mengikuti jari. Tampilkan sisi belakang kertas, pantulan cahaya tipis pada lengkungan, bayangan bergerak dan halaman tujuan di bawah. Arah mundur harus simetris. Untuk penyempurnaan kelengkungan, uji beberapa pita tipis hanya di sekitar lipatan jika pengukuran masih memenuhi sasaran.
- [ ] Jika jari berhenti, tahan lipatan tanpa menjalankan loop animasi. Jika tarikan dibatalkan, kembalikan halaman tanpa suara atau perubahan progres. Saat disetujui, lanjutkan dari posisi jari dengan perlambatan halus. Titik awal penyetelan adalah 30–35% lebar atau usapan cepat, dengan 250–380 ms untuk satu ketukan penuh.
- [ ] Siapkan paling banyak satu pratinjau tujuan di luar halaman yang sedang dibaca. Gunakan kembali render yang tersedia. Batasi piksel salinan sementara. Hindari render PDF per frame, duplikasi iframe EPUB aktif, atau rasterisasi seluruh dokumen. Jika halaman tujuan belum siap, jaga konten lama hingga siap dan gunakan transisi ringan.
- [ ] Gunakan requestAnimationFrame hanya saat ada perubahan. Jangan memicu render React atau penulisan IndexedDB di setiap gerakan. Abaikan hasil render yang sudah kedaluwarsa. Lepas buffer, listener dan pekerjaan yang tak diperlukan setelah berganti buku.
- [ ] Perbarui progres tepat sekali setelah navigasi berhasil. Pertahankan lapisan teks, koordinat anotasi, pilihan huruf, mode zoom dan bookmark. Jangan memperlihatkan lapisan dekoratif ke pembaca layar.

### M4 · Desir kertas dan performa

- [ ] Pakai satu pemutar audio yang dipakai ulang. Siapkan setelah interaksi pengguna, simpan aset lokal untuk penggunaan offline, dan periksa cache PWA lama. Pertahankan pilihan suara pengguna. Kegagalan memuat atau memutar audio tidak boleh menunda navigasi.
- [ ] Putar satu desir lembut saat lipatan dilepas untuk beralih ke halaman valid. Selaraskan puncak bunyi dengan kertas mendarat. Hindari tumpang tindih saat ketuk cepat. Jangan bunyikan ketika batal, di batas buku, ketika lompat antar bab, membuka bookmark, atau saat menggulir.
- [ ] Hormati pilihan curl, slide, dan tanpa animasi. Hormati pengaturan pengurangan gerakan perangkat. Bila frame tersendat berulang, sederhanakan bayangan dan lipatan, lalu gunakan slide atau perpindahan instan. Simpan preferensi asli dan pisahkan kontrol suara dari gerak.

## Sasaran pengukuran sebelum P4 dinyatakan lulus

Angka ini usulan awal untuk diuji pada build produksi. Ukur di HP sasaran yang sama sebelum dan sesudah perubahan. Catat model, browser, dokumen, ukuran, mode, dan hasil. Pisahkan waktu muat dokumen dari latensi efek.

| Pemeriksaan | Sasaran awal |
|---|---|
| Respons awal gestur | Persentil ke-95 di bawah 100 ms dari input ke perubahan visual pertama untuk 30 perpindahan yang halamannya siap. |
| Kelancaran | Target 60 fps pada layar 60 Hz. Jika beberapa putaran memiliki persentil ke-95 interval frame di atas 33 ms, turunkan efek untuk sesi itu lalu uji lagi. |
| Biaya fitur | Usahakan tambahan JavaScript dan CSS efek ≤ 15 KB gzip. MP3 ≤ 8 KB. Jangan tambah mesin 3D besar. Ukur hasil build sebelum dan sesudah. |
| Diam dan memori | Tidak ada loop animasi lembar saat diam. Setelah 100 kali maju-mundur, jumlah canvas, listener, dan buffer tidak bertambah tanpa batas. Bandingkan setelah beban stabil setiap 20 putaran. |
| Waktu buka | Bandingkan median lima pembukaan pada kondisi cache yang sama. Investigasi regresi lebih dari 10% dan tunda pemuatan efek jika menghalangi isi pertama. |

## Uji penerimaan

1. Uji PDF teks besar, PDF gambar, EPUB panjang, dokumen satu halaman, dan PDF genap dalam dua halaman. Bandingkan tepi pada awal, tengah, akhir. Ulangi setelah rotasi dan perubahan ukuran font.
2. Tarik dari sudut atas, tengah dan bawah. Tahan, tarik balik, lalu lepaskan. Periksa bahwa halaman tetap, progres tetap, dan suara tidak berbunyi. Uji arah sebaliknya, sepuluh ketukan cepat dan batas buku.
3. Uji pilihan teks, salin, highlight, catatan, pinch zoom, pan, pencarian, bookmark, Zen Mode dan gulir kontinu. Pastikan tidak bentrok dengan gestur. Pastikan pengaturan efek bertahan setelah buka ulang offline.
4. Uji suara aktif, mati, pemutaran ditolak dan MP3 tidak tersedia. Uji mode pengurangan gerakan, tombol keyboard dan pembaca layar. Uji Chrome Android dan Safari iPhone fisik bila tersedia. Tandai simulasi secara terpisah.
5. Laporkan hasil ukur, kegagalan, dan bukti tampilan pada awal, tengah, akhir, serta pertengahan lipatan. Gunakan buku uji tanpa data pribadi. Bandingkan secara visual dengan buku sungguhan sebelum menilai kemiripan.
