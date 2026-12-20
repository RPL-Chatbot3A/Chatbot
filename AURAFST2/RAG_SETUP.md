# AURA-FST RAG AI - Implementasi awal

Paket ini menambahkan RAG (Retrieval-Augmented Generation) ke project React/Vite AURAFST2.

## Fitur
- Admin dashboard untuk upload PDF/TXT/MD.
- Ekstraksi teks PDF di browser menggunakan pdfjs-dist.
- Gemini `gemini-embedding-001` dengan `outputDimensionality: 768`.
- Penyimpanan embedding di Supabase pgvector.
- Semantic retrieval melalui RPC `match_knowledge`.
- Jawaban dibuat Gemini Flash Lite dengan konteks dokumen yang ditemukan.
- Status dokumen Draft/Published/Archived.
- Chat lama diarahkan ke Edge Function `rag-chat`.
- API key Gemini hanya berada di Supabase Edge Function Secrets.

## 1. Instal dependensi
Di folder AURAFST2 (perintah ini juga memperbarui package-lock.json untuk pdfjs-dist):
```bash
npm install
```

## 2. Jalankan SQL
Buka Supabase Dashboard > SQL Editor, lalu jalankan:
`supabase/migrations/001_rag_knowledge.sql`

Migration ini mengasumsikan tabel `public.profiles(id, role)` sudah tersedia seperti yang dipakai sistem login AURA-FST.
Role admin harus bernilai persis `admin`.

## 3. Set Edge Function secrets
Di Supabase Dashboard > Edge Functions > Secrets, tambahkan:
- `GEMINI_API_KEY` = API key Google AI Studio
- `SUPABASE_ANON_KEY` = Supabase anon key (legacy) atau `SUPABASE_PUBLISHABLE_KEY` = publishable key

`SUPABASE_URL` biasanya sudah tersedia otomatis pada Edge Functions.
Jangan masukkan Gemini API key ke frontend `.env`.

## 4. Deploy Edge Functions
Install/login Supabase CLI, lalu dari folder project:
```bash
supabase login
supabase link --project-ref PROJECT_REF
supabase functions deploy process-document
supabase functions deploy rag-chat
```
Jika CLI meminta project password, masukkan password database Supabase.

## 5. Beri role admin
Jalankan melalui SQL Editor, ganti email:
```sql
UPDATE public.profiles AS p
SET role = 'admin'
FROM auth.users AS u
WHERE p.id = u.id
  AND u.email = 'EMAIL_ADMIN_KAMU';
```
Jangan memberi role admin kepada akun mahasiswa biasa.

## 6. Jalankan frontend
```bash
npm run dev
```
Login menggunakan akun admin. Tombol `Knowledge Manager` akan muncul di sidebar jika role profile adalah `admin`.

## 7. Alur penggunaan
1. Admin upload dokumen PDF berbasis teks / TXT / MD.
2. Browser mengekstrak teks dan mengirim halaman ke `process-document`.
3. Edge Function memecah teks, membuat embedding, dan menyimpan chunks.
4. Dokumen berstatus Draft.
5. Admin memeriksa dokumen lalu klik Publikasikan.
6. Chatbot hanya mencari chunks dari dokumen Published.
7. Jawaban RAG menyertakan judul dokumen dan nomor halaman jika tersedia.

## Catatan penting
- PDF hasil scan/gambar belum didukung OCR. Ubah menjadi PDF searchable atau lakukan OCR dahulu.
- Embedding memiliki dimensi 768; jangan mengubahnya tanpa membuat ulang semua embeddings dan kolom vector.
- `match_threshold` awal 0.52 perlu dievaluasi dengan dokumen dan pertanyaan nyata.
- Dokumen harus diverifikasi sebelum dipublikasikan.
- RPC memakai RLS dan Edge Function memverifikasi role admin dari `profiles`.
- Migration membuat policy Storage bucket privat `knowledge-documents`.
- Untuk produksi, tambahkan rate limit dan audit log.
