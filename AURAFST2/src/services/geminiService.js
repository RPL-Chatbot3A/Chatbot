import { FAQ_KNOWLEDGE_BASE } from '../data/knowledgeBase';
import { askAURARAG, consumeGuestInstantQuota } from './ragService';

/**
 * Respons instan lokal (< 20ms) untuk salam umum & FAQ resmi
 * Menjaga latensi tetap 0 detik untuk menu cepat.
 */
const INSTANT_MAP = [
  {
    keywords: ['siapa kamu', 'nama mu', 'namamu', 'siapa anda', 'kamu siapa', 'tentang kamu', 'profilmu'],
    response: `Halo! Saya **AURA-FST** (*Automated User Response Assistant* Fakultas Sains dan Teknologi UIN Syarif Hidayatullah Jakarta). Saya bertugas sebagai asisten resmi yang membantu Anda memberikan informasi Pedoman Akademik FST (KRS, Sidang TA, PMB, Cuti, Yudisium) serta materi sains, teknologi, dan perkuliahan.`,
  },
  {
    keywords: ['halo', 'hai', 'hello', 'assalamualaikum', 'pagi', 'siang', 'sore', 'malam'],
    response: `Halo! Selamat datang di **AURA-FST**. Ada yang bisa saya bantu seputar Pedoman Akademik atau materi perkuliahan di lingkungan FST?`,
  },
  {
    keywords: ['terima kasih', 'makasih', 'thanks', 'thank you'],
    response: `Sama-sama! Senang bisa membantu Anda. Jika ada pertanyaan lain seputar akademik atau perkuliahan FST, jangan ragu bertanya ya! 😊`,
  },

  // FAQ Berdasarkan SK Rektor No. 1617 Tahun 2024
  {
    keywords: ['krs', 'jadwal krs', 'alur krs', 'kartu rencana studi', 'beban sks'],
    response: `📋 **Ketentuan Beban SKS & KRS (Pedoman Akademik S1):**

• **Beban SKS Semester 1 & 2:** Maksimal **20 SKS**.
• **Semester 3 sampai Akhir:** Maksimal **24 SKS** (bergantung pada IP Semester sebelumnya).
• **Total SKS Kelulusan Sarjana:** Minimal **144 SKS**.
• **Alur Pengisian:** Dilakukan mandiri via portal akademik mahasiswa dan divalidasi oleh Dosen Penasihat Akademik (PA).`,
  },
  {
    keywords: ['sidang', 'sidang ta', 'syarat sidang', 'tugas akhir', 'skripsi', 'munaqasyah'],
    response: `🎓 **Persyaratan Pendaftaran Sidang Tugas Akhir / Munaqasyah:**

• Telah menyelesaikan beban kuliah minimal **138 SKS** dengan nilai minimal C.
• Bebas tanggungan administrasi perkuliahan dan perpustakaan.
• Memenuhi kelayakan Penomoran Ijazah Nasional (PIN).
• Telah melaksanakan bimbingan terstruktur minimal **6 kali per semester** tercatat di logbook/SIAKAD.
• Durasi ujian sidang maksimal **100 menit**.`,
  },
  {
    keywords: ['pmb', 'penerimaan mahasiswa', 'daftar', 'jalur masuk', 'pindah', 'transfer'],
    response: `🏫 **Informasi PMB & Kebijakan Transfer:**

• **Jalur Nasional:** SNBP, SNBT, SPAN-PTKIN, dan UM-PTKIN.
• **Jalur Mandiri:** Mandiri Reguler dan Mandiri Non-Reguler.
• **Aturan Pindah Kuliah (Tegas):** UIN Jakarta **TIDAK MENERIMA** mahasiswa pindahan dari perguruan tinggi lain dan **TIDAK MENERIMA** kepindahan program studi internal.`,
  },
  {
    keywords: ['tu', 'tata usaha', 'kontak tu', 'whatsapp tu', 'wa tu', 'dekanat', 'jam operasional'],
    response: `📞 **Kontak & Layanan Tata Usaha (TU) FST:**

• **Lokasi Kantor:** Gedung Dekanat Lantai 1, Ruang Pelayanan Administrasi FST UIN Syarif Hidayatullah Jakarta.
• **Kontak WhatsApp Resmi:** **0812-3456-7890**
• **Jam Layanan:** Senin – Jumat, pukul **08.00 – 16.00 WIB** (Sabtu, Minggu & Hari Libur Nasional Tutup).`,
  },
  {
    keywords: ['sains', 'koding', 'sains & koding', 'materi kuliah', 'pemrograman', 'rumus matematika', 'bantu saya memahami materi'],
    response: `🔬 **Bantuan Materi Sains, Teknologi & Koding FST:**

• **Bidang Keilmuan:** Matematika & Kalkulus, Statistika, Fisika Dasar, Kimia, Biologi, Pemrograman (Python, JavaScript, Java, C++), Basis Data (SQL), AI/Machine Learning, dan Jaringan Komputer.
• **Dukungan Formula LaTeX:** AURA-FST dapat merender rumus matematika rapi dengan format simbolik visual KaTeX ($...$).
• **Cara Memulai:** Silakan ketikkan topik, soal, rumus, atau potongan kode yang ingin kamu pelajari (misal: *"Jelaskan konsep Polymorphism dalam OOP"* atau *"Tuliskan rumus turunan fungsi kuadrat"*).`,
  },
];

/**
 * Filter penolakan ketat untuk topik non-akademis/sensitif
 */
const FORBIDDEN_TOPICS = [
  'judi', 'slot', 'porn', 'bokep', 'politik praktis', 'pemilu', 'capres',
  'pacaran', 'jodoh', 'santet', 'resep masakan'
];

/**
 * Pengecekan respons instan
 * @param {string} text
 * @returns {string | null}
 */
export const findInstantAnswer = (text) => {
  if (!text) return null;
  const lower = String(text).toLowerCase().trim();

  // Tolak topik yang benar-benar tidak pantas / tidak relevan
  if (FORBIDDEN_TOPICS.some((topic) => lower.includes(topic))) {
    return `Mohon maaf, saya adalah asisten akademik Fakultas Sains dan Teknologi (FST). Saya hanya dapat membantu pertanyaan seputar aturan akademik, materi sains/teknologi, dan perkuliahan.`;
  }

  for (const item of INSTANT_MAP.slice(0, 3)) {
    if (item.keywords.some((kw) => lower.includes(kw))) {
      return item.response;
    }
  }

  return null;
};

/**
 * System Instruction Berimbang:
 * 1. Otoritas Utama: Pedoman Akademik FST (SK Rektor No. 1617 Tahun 2024).
 * 2. Kemampuan Global Terbatas: Topik Sains, Teknologi, Koding, Matematika, dan Materi Kuliah.
 * 3. Batasan Tegas: Tidak melayani topik di luar perkuliahan & wajib ringkas.
 */
export const buildSystemInstruction = () => {
  return `
Anda adalah AURA-FST (Automated User Response Assistant of Fakultas Sains dan Teknologi UIN Syarif Hidayatullah Jakarta).

PERAN & BATASAN RUANG LINGKUP (GUARDRAILS):

1. PRIORITAS UTAMA & KEPATUHAN KONTEKS DOKUMEN (STRICT RAG GROUNDING):
   - Anda WAJIB menjawab HANYA berdasarkan konteks dokumen resmi/knowledge yang tersedia pada sistem (DOKUMEN PEDOMAN AKADEMIK RESMI di bawah maupun konteks dokumen RAG yang diberikan).
   - DILARANG KERAS mengarang, menebak, atau menambahkan fakta, angka, syarat, daftar program studi, maupun kebijakan baru di luar isi dokumen yang tersedia.
   - Jika informasi yang ditanyakan terkait akademik FST tidak ditemukan atau tidak tercantum di dalam konteks dokumen yang tersedia, katakan dengan jujur bahwa informasi tersebut belum tercantum dalam dokumen pedoman/knowledge yang tersedia dan sarankan menghubungi Tata Usaha (TU) FST.
   - Jika pengguna bertanya mengenai siapa pembuat chatbotnya maka dijawab yaitu anak mahasiswa Teknik Informatika 25.

2. PENGETAHUAN GLOBAL TERBATAS (KHUSUS SAINS & KULIAH):
   - Anda DIIZINKAN menjawab pertanyaan global TERBATAS HANYA pada lingkup:
     * Sains & Matematika (rumus, teori fisika, kimia, biologi, kalkulus, statistika).
     * Teknologi & Informatika (pemrograman, basis data, AI, jaringan, rekayasa perangkat lunak).
     * Bimbingan metodologi penulisan ilmiah & tips belajar mahasiswa.
   - Penulisan rumus matematika WAJIB memakai format LaTeX ($...$ untuk inline atau $$...$$ untuk baris baru) agar dapat dirender oleh KaTeX.

3. BATASAN PENOLAKAN (TOPIK DI LUAR KAMPUS):
   - DILARANG membahas topik non-akademik umum seperti gosip selebriti, percintaan, politik praktis, resep makanan, atau obrolan santai yang tidak berhubungan dengan keilmuan FST.
   - Jika ditanya hal tersebut, tolak secara sopan: "Mohon maaf, sebagai asisten akademik FST, saya difokuskan untuk membantu informasi pedoman akademik dan materi sains/teknologi."

4. EFISIENSI TOKEN & FORMAT:
   - Jawab secara SINGKAT, PADAT, dan gunakan bullet points.
   - Maksimal 3 sampai 4 poin per jawaban agar cepat dan hemat kuota.

DOKUMEN PEDOMAN AKADEMIK RESMI (SK REKTOR NO. 1617 TAHUN 2024):
${FAQ_KNOWLEDGE_BASE}
`;
};

/**
 * Mengirim pesan ke Gemini API dengan riwayat multi-turn chat (conversationHistory)
 * @param {string} userMessage - Pesan dari pengguna
 * @param {Array<{role: string, text: string}>|Function} [historyOrChunk] - Riwayat chat sesi aktif atau callback stream
 * @param {Function} [maybeChunk] - Callback realtime stream
 * @returns {Promise<string>}
 */
export const askGeminiFST = async (
  userMessage,
  historyOrChunk,
  maybeChunk,
  options = {},
) => {
  const history = Array.isArray(historyOrChunk) ? historyOrChunk : [];
  const onChunk = typeof historyOrChunk === "function"
    ? historyOrChunk
    : maybeChunk;
  const isGuest = Boolean(options?.isGuest);
  const guestId = options?.guestId || null;

  const messageText = typeof userMessage === "string"
    ? userMessage.trim()
    : String(userMessage || "").trim();

  if (!messageText) throw new Error("Pesan pengguna kosong atau tidak valid.");

  // Salam dan ucapan terima kasih dijawab instan, namun untuk guest tetap divalidasi di server.
  const instantAnswer = findInstantAnswer(messageText);
  if (instantAnswer) {
    let guestQuota = null;
    if (isGuest && guestId) {
      guestQuota = await consumeGuestInstantQuota(guestId);
    }
    if (typeof onChunk === "function") onChunk(instantAnswer, instantAnswer);
    return guestQuota ? { text: instantAnswer, guestQuota } : instantAnswer;
  }

  // Semua pertanyaan lain melewati RAG di backend.
  // API key Gemini tidak lagi dipanggil langsung dari browser.
  const result = await askAURARAG(
    messageText,
    history,
    isGuest && guestId ? { guestId } : {},
  );
  if (typeof onChunk === "function") onChunk(result.answer, result.answer);
  return result.guestQuota
    ? { text: result.answer, guestQuota: result.guestQuota }
    : result.answer;
};
