// Asisten Humas RS v2.0 — Netlify Function (pengganti Code.gs) + Gemini API
import { getStore } from "@netlify/blobs";

export const config = { path: "/api/*" };

const store = () => getStore({ name: "humas", consistency: "strong" });
const KATEGORI = ["Profil", "Strategi", "Brand", "Stakeholder", "SOP", "Krisis", "Etika", "Media", "Lainnya"];
const MODELS = ["gemini-1.5-flash-latest", "gemini-1.5-pro-latest", "gemini-1.5-flash", "gemini-1.5-pro"];
// USD per 1 juta token. Cek ulang di ai.google.dev/pricing
const HARGA = {
  "gemini-1.5-flash-latest": { miss: 0.075, hit: 0.01875, out: 0.30 },
  "gemini-1.5-pro-latest": { miss: 1.25, hit: 0.3125, out: 5.00 },
  "gemini-1.5-flash": { miss: 0.075, hit: 0.01875, out: 0.30 },
  "gemini-1.5-pro": { miss: 1.25, hit: 0.3125, out: 5.00 },
};
const BATAS_TOTAL = 150000;

class Err extends Error { constructor(kode, msg) { super(msg); this.kode = kode; } }
const V = (m) => { throw new Err("VALIDASI", m); };

// ---------- Data awal ----------
const DEF_CONFIG = {
  nama_rs: "RS Mitra Contoh", kota: "Banjarbaru",
  gaya_bahasa: "Hangat, sopan, profesional, tidak berlebihan, mudah dipahami masyarakat.",
  model: "gemini-1.5-flash-latest", max_tokens: 4000, batas_harian: 100, kurs_idr: 16500,
};
const MODE_META = {
  tanya: ["Tanya jawab", "💬"], rencana: ["Susun PR plan", "🗂️"], konten: ["Produksi konten", "✍️"],
  krisis: ["Krisis & isu", "🚨"], evaluasi: ["Evaluasi KPI", "📊"],
};
const SEED_MODES = {
  tanya: { instruksi: "Jawab pertanyaan singkat seputar kebijakan, layanan, dan komunikasi RS berdasarkan dokumen pengetahuan. Jawab padat (maks. 200 kata) dan sebutkan rujukan.", saran: ["Apa kanal resmi pengaduan RS kita?", "Apa nilai-nilai utama RS yang perlu muncul di materi publik?"] },
  rencana: { instruksi: "Susun rencana program PR dengan tujuan SMART dan kerangka RACE (Research, Action, Communication, Evaluation). Sertakan sasaran, pesan kunci, kanal, jadwal, anggaran kasar [ISI], dan KPI. Kaitkan dengan visi, misi, dan renstra RS.", saran: ["Susun PR plan 3 bulan untuk meningkatkan kunjungan poliklinik."] },
  konten: { instruksi: "Buat konten humas: press release, caption media sosial, naskah video, atau kalender konten. Tanyakan platform bila belum jelas. Hindari klaim berlebihan dan akhiri dengan baris status draf.", saran: ["Buat 3 caption Instagram tentang layanan hemodialisis.", "Buat kalender konten 1 minggu untuk Hari Kesehatan Nasional."] },
  krisis: { instruksi: "Bantu penanganan krisis dan isu: nilai tingkat keparahan (rendah/sedang/tinggi), tentukan juru bicara, susun holding statement, poin tanya-jawab media, dan langkah 24 jam pertama. Jangan menyalahkan pihak mana pun dan jangan mengungkap identitas pasien.", saran: ["Ada keluhan viral di media sosial soal lama antrean IGD. Apa langkah pertama?"] },
  evaluasi: { instruksi: "Analisis capaian KPI pada tabel terlampir: hitung persentase capaian (realisasi/target), tandai yang di bawah target, jelaskan kemungkinan penyebab, dan beri 3 rekomendasi tindak lanjut yang konkret.", saran: ["Analisis capaian KPI bulan ini dan beri rekomendasi."] },
};
const DOK = (kategori, judul, isi) => ({ kategori, judul, isi, aktif: true });
const SEED_DOCS = [
  DOK("Profil", "Profil singkat RS", "- Nama: [ISI: nama RS]\n- Kelas: [BELUM ADA]\n- Layanan unggulan: [BELUM ADA]\n- Jam poliklinik: [BELUM ADA]\n- Akreditasi: [BELUM ADA]"),
  DOK("Strategi", "Visi, misi, dan nilai RS", "- Visi: [ISI: visi RS]\n- Misi: [ISI]\n- Nilai: [ISI]"),
  DOK("Strategi", "Renstra dan target tahun berjalan", "- Tujuan strategis: [ISI]\n- Target tahun berjalan: [ISI]"),
  DOK("Stakeholder", "Peta stakeholder", "- Internal: [ISI]\n- Eksternal (pasien, BPJS, dinas kesehatan, media): [ISI]"),
  DOK("Brand", "Brand and message guideline", "- Pesan kunci: [ISI]\n- Tone: [ISI]\n- Kanal resmi: Instagram @[akun]"),
  DOK("SOP", "SOP penanganan keluhan", "- Kanal pengaduan: [BELUM ADA]\n- Batas waktu respons: [BELUM ADA]"),
  DOK("Media", "Media kit dan FAQ", "- Juru bicara: [NAMA JURU BICARA]\n- Kontak humas: [BELUM ADA]"),
  DOK("Krisis", "Crisis communication plan", "- Tim krisis: [ISI]\n- Alur eskalasi: [ISI]"),
  DOK("Etika", "Checklist etika dan kepatuhan", "- Tidak menampilkan identitas pasien\n- Tidak ada klaim 'terbaik' atau 'pasti sembuh'\n- Semua draf publik disetujui direksi"),
];
const SEED_KPI = [
  { bulan: "2026-10", indikator: "Followers Instagram", target: 5000, realisasi: 4200, satuan: "akun", sumber: "Instagram Insights" },
  { bulan: "2026-10", indikator: "Waktu respons keluhan", target: 24, realisasi: 30, satuan: "jam", sumber: "Log pengaduan" },
  { bulan: "2026-11", indikator: "Pemberitaan positif", target: 10, realisasi: 12, satuan: "berita", sumber: "Media monitoring" },
];

// ---------- Penyimpanan ----------
async function load(key, seed) {
  const v = await store().get(key, { type: "json" });
  if (v !== null && v !== undefined) return v;
  const init = typeof seed === "function" ? seed() : seed;
  await store().setJSON(key, init);
  return init;
}
const save = (key, v) => store().setJSON(key, v);
const getCfg = () => load("config", DEF_CONFIG).then((c) => ({ ...DEF_CONFIG, ...c }));
const getDocs = () => load("pengetahuan", () => SEED_DOCS.map((d) => ({ ...d, id: "k_" + rid(), diperbarui: new Date().toISOString() })));
const getKpiRows = () => load("kpi", SEED_KPI);
const getLogs = () => load("log", []);
async function getModeObj() {
  const saved = await load("modes", Object.fromEntries(Object.entries(SEED_MODES).map(([k, v]) => [k, v])));
  const out = {};
  for (const k of Object.keys(MODE_META)) out[k] = { label: MODE_META[k][0], ikon: MODE_META[k][1], ...(saved[k] || SEED_MODES[k]) };
  return out;
}
const rid = () => Math.random().toString(36).slice(2, 10);
const wita = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10).replace(/-/g, "");

// ---------- Validasi ----------
const isInt = (v) => Number.isInteger(Number(v)) && String(v).trim() !== "";
const isNum = (v) => v !== "" && v !== null && Number.isFinite(Number(v));
function cekKonfigurasi(p) {
  const o = {};
  for (const [k, v] of Object.entries(p || {})) {
    if (!(k in DEF_CONFIG)) V(`Pengaturan "${k}" tidak dikenal.`);
    switch (k) {
      case "nama_rs": if (typeof v !== "string" || !v.trim() || v.length > 100) V("Nama RS wajib, 1–100 karakter."); o[k] = v.trim(); break;
      case "kota": if (typeof v !== "string" || v.length > 100) V("Kota maksimal 100 karakter."); o[k] = v.trim(); break;
      case "gaya_bahasa": if (typeof v !== "string" || v.length > 500) V("Gaya bahasa maksimal 500 karakter."); o[k] = v.trim(); break;
      case "model": if (!MODELS.includes(v)) V("Model harus " + MODELS.join(" atau ") + "."); o[k] = v; break;
      case "max_tokens": if (!isInt(v) || v < 1000 || v > 16000) V("max_tokens harus bilangan bulat 1.000–16.000."); o[k] = Number(v); break;
      case "batas_harian": if (!isInt(v) || v < 1 || v > 1000) V("Batas harian harus bilangan bulat 1–1.000."); o[k] = Number(v); break;
      case "kurs_idr": if (!isNum(v) || v < 1000 || v > 100000) V("Kurs harus angka 1.000–100.000."); o[k] = Number(v); break;
    }
  }
  return o;
}
function cekDokumen(d) {
  if (!d || typeof d !== "object") V("Data dokumen tidak valid.");
  if (!KATEGORI.includes(d.kategori)) V("Kategori tidak valid.");
  if (typeof d.judul !== "string" || !d.judul.trim() || d.judul.length > 120) V("Judul wajib diisi, 1–120 karakter.");
  if (typeof d.isi !== "string" || !d.isi.trim()) V("Isi wajib diisi.");
  if (d.isi.length > 20000) V("Isi maksimal 20.000 karakter per dokumen.");
  return { kategori: d.kategori, judul: d.judul.trim(), isi: d.isi, aktif: d.aktif === true };
}
function cekMode(p) {
  if (!p || typeof p.instruksi !== "string" || !p.instruksi.trim() || p.instruksi.length > 4000) V("Instruksi wajib, 1–4.000 karakter.");
  const s = Array.isArray(p.saran) ? p.saran.map((x) => String(x).trim()).filter(Boolean) : [];
  if (s.length > 5) V("Contoh pertanyaan maksimal 5.");
  if (s.some((x) => x.length > 200)) V("Setiap contoh pertanyaan maksimal 200 karakter.");
  return { instruksi: p.instruksi, saran: s };
}
function cekKpi(rows) {
  if (!Array.isArray(rows)) V("Data KPI harus berupa daftar.");
  if (rows.length > 100) V("Data KPI maksimal 100 baris.");
  return rows.map((r, i) => {
    const n = `Baris ${i + 1}: `;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(r.bulan))) V(n + "bulan harus berformat YYYY-MM.");
    if (typeof r.indikator !== "string" || !r.indikator.trim() || r.indikator.length > 120) V(n + "indikator wajib, 1–120 karakter.");
    if (!isNum(r.target) || !isNum(r.realisasi)) V(n + "target dan realisasi harus angka.");
    const satuan = String(r.satuan ?? ""), sumber = String(r.sumber ?? "");
    if (satuan.length > 30) V(n + "satuan maksimal 30 karakter.");
    if (sumber.length > 120) V(n + "sumber maksimal 120 karakter.");
    return { bulan: String(r.bulan), indikator: r.indikator.trim(), target: Number(r.target), realisasi: Number(r.realisasi), satuan, sumber };
  });
}
const totalAktif = (docs) => docs.filter((d) => d.aktif === true).reduce((a, d) => a + d.isi.length, 0);

// ---------- Penyamaran data pribadi (6.4) ----------
const POLA = [
  [/\b\d{16}\b/g, "[NIK DISAMARKAN]"],
  [/(\+62|62|0)8\d{1,3}[-\s]?\d{3,4}[-\s]?\d{3,5}\b/g, "[NO HP DISAMARKAN]"],
  [/[\w.+-]+@[\w-]+\.[\w.]+/g, "[EMAIL DISAMARKAN]"],
  [/\b(no\.?\s*)?(rm|rekam\s*medis)[\s.:#-]*\d{4,}\b/gi, "[NO RM DISAMARKAN]"],
];
function samarkan_(t) {
  let n = 0;
  for (const [re, ganti] of POLA) t = t.replace(re, () => (n++, ganti));
  return { teks: t, n };
}

// ---------- Penyusun prompt (6.2–6.3) ----------
const ATURAN = [
  "1. Selalu jawab dalam Bahasa Indonesia yang baik, ringkas, dan siap pakai.",
  "2. Dasarkan jawaban pada DOKUMEN PENGETAHUAN RS di bawah. Sebutkan judul dokumen yang kamu rujuk, contoh: (Rujukan: Renstra 2025–2029).",
  '3. Bila informasi tidak ada di dokumen, katakan terus terang "belum ada di dokumen RS", lalu beri saran umum yang ditandai [SARAN UMUM].',
  "4. Jangan mengarang angka, nama pejabat, tanggal, atau data RS. Gunakan placeholder seperti [NAMA DIREKTUR] bila belum diketahui.",
  "5. Jangan meminta, menyimpan, atau menampilkan identitas pasien (nama, NIK, No. RM, diagnosis). Ingatkan pengguna bila mereka menuliskannya.",
  '6. Patuhi kerahasiaan medis, UU Kesehatan, UU Pelindungan Data Pribadi, dan KODERSI. Jangan membuat klaim promosi berlebihan (mis. "terbaik", "pasti sembuh").',
  '7. Semua draf untuk publik adalah DRAF yang wajib disetujui atasan/direksi sebelum terbit. Tutup draf publik dengan baris: "Status: DRAF — perlu persetujuan".',
  "8. Kaitkan rencana dan rekomendasi dengan visi, misi, dan tujuan strategis RS.",
];
function blok1_(cfg, docs) {
  let t = `Kamu adalah Asisten Humas untuk ${cfg.nama_rs}${cfg.kota ? ` di ${cfg.kota}` : ""}. Penggunamu adalah staf humas/PR rumah sakit.\n\nATURAN WAJIB:\n` + ATURAN.join("\n");
  if (cfg.gaya_bahasa) t += `\n9. Gaya bahasa: ${cfg.gaya_bahasa}`;
  t += "\n=== DOKUMEN PENGETAHUAN RS ===";
  const aktif = docs.filter((d) => d.aktif === true);
  if (!aktif.length) t += "\n\n(Belum ada dokumen pengetahuan aktif.)";
  for (const d of aktif) t += `\n\n## [${d.kategori}] ${d.judul}\n${d.isi}`;
  return t + "\n=== AKHIR DOKUMEN ===";
}
const blok2_ = (modes, mode) => `MODE KERJA SAAT INI: ${modes[mode].label.toUpperCase()}\n${modes[mode].instruksi}`;
const lampiranKpi_ = (rows) =>
  "\n\n=== DATA KPI ===\nbulan | indikator | target | realisasi | satuan | sumber\n" +
  (rows.length ? rows.map((r) => [r.bulan, r.indikator, r.target, r.realisasi, r.satuan, r.sumber].join(" | ")).join("\n") : "(Belum ada data KPI.)") +
  "\n=== AKHIR DATA KPI ===";
function rapikan_(riwayat) {
  let n = 0;
  let h = (Array.isArray(riwayat) ? riwayat : []).slice(-10)
    .filter((x) => x && (x.role === "user" || x.role === "assistant") && typeof x.content === "string" && x.content.trim())
    .map((x) => { const m = samarkan_(x.content); n += m.n; return { role: x.role, content: m.teks }; });
  while (h.length && h[0].role !== "user") h.shift();
  return { h, n };
}
async function siapkan_(mode, pesan, riwayat) {
  const modes = await getModeObj();
  if (typeof mode !== "string" || !modes[mode]) V("Mode tidak dikenal.");
  if (typeof pesan !== "string" || !pesan.trim()) V("Pesan tidak boleh kosong.");
  if (pesan.length > 8000) V("Pesan maksimal 8.000 karakter.");
  const cfg = await getCfg(), docs = await getDocs();
  const m = samarkan_(pesan);
  let kirim = m.teks;
  if (mode === "evaluasi") kirim += lampiranKpi_(await getKpiRows());
  const r = rapikan_(riwayat);
  const system = blok1_(cfg, docs) + "\n\n" + blok2_(modes, mode);
  return { cfg, pesanMasked: m.teks, n: m.n + r.n, system, messages: [...r.h, { role: "user", content: kirim }] };
}

// ---------- Pemanggil Gemini (satu permintaan HTTP) ----------
async function panggilLLM_(payload) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    const model = payload.model;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    
    // Konversi format dari OpenAI-style ke Gemini-style
    const systemInstruction = payload.messages.find(m => m.role === 'system')?.content || '';
    const contents = payload.messages
      .filter(m => m.role !== 'system')
      .map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }]
      }));
    
    const geminiPayload = {
      contents,
      systemInstruction: systemInstruction ? { parts: [{ text: systemInstruction }] } : undefined,
      generationConfig: {
        maxOutputTokens: payload.max_tokens,
        temperature: 0.7,
      }
    };
    
    const res = await fetch(url, {
      method: "POST",
      headers: { 
        "Content-Type": "application/json",
        "X-goog-api-key": apiKey
      },
      body: JSON.stringify(geminiPayload),
    });
    let body = null;
    try { body = await res.json(); } catch { body = null; }
    return { status: res.status, body };
  } catch { return { status: 0, body: null }; }
}
const PESAN_GALAT = {
  400: "Permintaan ditolak Gemini (400). Periksa model dan pengaturan.",
  401: "API key tidak valid (401). Periksa Environment Variables Netlify.",
  403: "Akses ditolak (403). Periksa izin API key.",
  404: "Model tidak ditemukan (404). Periksa model di Pengaturan.",
  413: "Permintaan terlalu besar (413). Kurangi pengetahuan aktif atau mulai ulang percakapan.",
  429: "Terlalu banyak permintaan (429). Tunggu sebentar.",
  500: "Server Gemini bermasalah (500). Coba lagi beberapa saat.",
  503: "Server Gemini sedang sibuk (503). Coba lagi beberapa saat.",
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Fungsi server (16) ----------
const F = {};

F.infoAplikasi = async () => {
  const cfg = await getCfg(), tgl = wita();
  const terpakai = Number(await store().get("kuota_" + tgl)) || 0;
  return { versi: "2.0", namaRs: cfg.nama_rs, apiKeyTerpasang: !!process.env.DEEPSEEK_API_KEY, model: cfg.model, kuota: { tanggal: tgl, terpakai, batas: cfg.batas_harian } };
};
F.getKonfigurasi = getCfg;
F.simpanKonfigurasi = async (patch) => { const c = { ...(await getCfg()), ...cekKonfigurasi(patch) }; await save("config", c); return c; };
F.getPengetahuan = getDocs;
F.simpanDokumen = async (dok) => {
  const bersih = cekDokumen(dok), docs = await getDocs();
  let hasil;
  if (!dok.id) { hasil = { id: "k_" + rid(), ...bersih }; docs.push(hasil); }
  else {
    const i = docs.findIndex((d) => d.id === dok.id);
    if (i < 0) throw new Err("TIDAK_DITEMUKAN", "Dokumen tidak ditemukan.");
    hasil = { id: dok.id, ...bersih }; docs[i] = hasil;
  }
  if (totalAktif(docs) > BATAS_TOTAL) throw new Err("BATAS_PENGETAHUAN", `Total pengetahuan aktif melebihi ${BATAS_TOTAL.toLocaleString("id-ID")} karakter.`);
  hasil.diperbarui = new Date().toISOString();
  await save("pengetahuan", docs);
  return hasil;
};
F.hapusDokumen = async (id) => {
  const docs = await getDocs(), i = docs.findIndex((d) => d.id === id);
  if (i < 0) throw new Err("TIDAK_DITEMUKAN", "Dokumen tidak ditemukan.");
  docs.splice(i, 1); await save("pengetahuan", docs); return { id };
};
F.getModes = getModeObj;
F.simpanMode = async (kunci, patch) => {
  if (!MODE_META[kunci]) throw new Err("TIDAK_DITEMUKAN", "Mode tidak dikenal.");
  const b = cekMode(patch), all = await getModeObj();
  const raw = Object.fromEntries(Object.entries(all).map(([k, m]) => [k, { instruksi: m.instruksi, saran: m.saran }]));
  raw[kunci] = b; await save("modes", raw);
  return { label: MODE_META[kunci][0], ikon: MODE_META[kunci][1], ...b };
};
F.getKpi = getKpiRows;
F.simpanKpi = async (rows) => { const b = cekKpi(rows); await save("kpi", b); return b; };

F.pratinjauPrompt = async (mode, pesan, riwayat) => {
  const p = await siapkan_(mode, pesan, riwayat);
  const chars = p.system.length + p.messages.reduce((a, m) => a + m.content.length, 0);
  return { model: p.cfg.model, system: p.system, messages: p.messages, perkiraanToken: Math.ceil(chars / 3), disamarkan: p.n };
};

F.kirimPesan = async (mode, pesan, riwayat) => {
  const p = await siapkan_(mode, pesan, riwayat), cfg = p.cfg;
  if (!process.env.GEMINI_API_KEY) throw new Err("API_KEY_KOSONG", "GEMINI_API_KEY belum diatur di Environment Variables Netlify.");
  // kuota harian (tanggal WITA)
  const kunci = "kuota_" + wita();
  const terpakai = Number(await store().get(kunci)) || 0;
  if (terpakai >= cfg.batas_harian) throw new Err("KUOTA_HABIS", `Kuota harian habis (${terpakai}/${cfg.batas_harian}). Naikkan batas_harian di Pengaturan atau coba besok.`);
  await store().set(kunci, String(terpakai + 1));

  const maxTok = Math.min(cfg.max_tokens, 8192);
  const payload = { model: cfg.model, max_tokens: maxTok, stream: false, messages: [{ role: "system", content: p.system }, ...p.messages] };

  let r = await panggilLLM_(payload);
  if (r.status === 429 || r.status >= 500) { await sleep(2500); r = await panggilLLM_(payload); }
  if (r.status === 0) throw new Err("GALAT_JARINGAN", "Tidak dapat terhubung ke Gemini. Periksa koneksi internet.");
  if (r.status !== 200) {
    const asli = r.body?.error?.message;
    const dasar = PESAN_GALAT[r.status] || (r.status >= 500 ? `Server Gemini bermasalah (${r.status}).` : `Galat dari Gemini (${r.status}).`);
    throw new Err("GALAT_GEMINI", dasar + (asli ? ` Detail: ${asli}` : ""));
  }

  // Parse response Gemini
  const candidate = r.body.candidates?.[0] || {};
  const teks = String(candidate.content?.parts?.[0]?.text || "").trim();
  const finishReason = candidate.finishReason || "STOP";
  
  let jawaban = teks;
  if (finishReason === "SAFETY") jawaban = "⚠️ Permintaan ini ditolak oleh model karena alasan keamanan. Ubah rumusan permintaan, pastikan tidak memuat data pasien atau isi yang melanggar etika.";
  else if (finishReason === "MAX_TOKENS" && !teks) jawaban = "⚠️ Jawaban terpotong sebelum selesai. Naikkan max_tokens di Pengaturan atau persempit permintaan.";
  else if (finishReason === "MAX_TOKENS") jawaban = teks + '\n\n_(Jawaban terpotong — minta "lanjutkan" atau naikkan max_tokens.)_';

  // Parse usage dari Gemini format
  const usageMetadata = r.body.usageMetadata || {};
  const promptTokens = usageMetadata.promptTokenCount || 0;
  const candidatesTokens = usageMetadata.candidatesTokenCount || 0;
  const cachedTokens = usageMetadata.cachedContentTokenCount || 0;
  
  const miss = Math.max(0, promptTokens - cachedTokens);
  const hit = cachedTokens;
  const usage = { input_tokens: miss, output_tokens: candidatesTokens, cache_creation_input_tokens: 0, cache_read_input_tokens: hit };
  const h = HARGA[cfg.model];
  const biayaUsd = Number(((miss * h.miss + usage.output_tokens * h.out + hit * h.hit) / 1e6).toFixed(6));
  const biayaIdr = Number((biayaUsd * cfg.kurs_idr).toFixed(2));

  const logId = "l_" + rid();
  const logs = await getLogs();
  logs.push({ id: logId, waktu: new Date().toISOString(), mode, pesan: p.pesanMasked.slice(0, 2000), jawaban: jawaban.slice(0, 5000),
    token_masuk: miss, token_keluar: usage.output_tokens, token_tulis_cache: 0, token_baca_cache: hit, biaya_usd: biayaUsd,
    stop_reason: finishReason, umpan_balik: "", catatan: "" });
  await save("log", logs);
  return { jawaban, stopReason: finishReason, usage, biayaUsd, biayaIdr, disamarkan: p.n, logId, kuota: { terpakai: terpakai + 1, batas: cfg.batas_harian } };
};

F.simpanUmpanBalik = async (logId, nilai, catatan) => {
  if (!["suka", "tidak"].includes(nilai)) V('Nilai harus "suka" atau "tidak".');
  const c = String(catatan ?? "");
  if (c.length > 500) V("Catatan maksimal 500 karakter.");
  const logs = await getLogs(), l = logs.find((x) => x.id === logId);
  if (!l) throw new Err("TIDAK_DITEMUKAN", "Catatan log tidak ditemukan.");
  l.umpan_balik = nilai; l.catatan = c; await save("log", logs);
  return { logId, nilai };
};

F.getLog = async (batas) => {
  if (!isInt(batas) || batas < 1 || batas > 500) V("Batas harus angka 1–500.");
  const logs = await getLogs();
  const perMode = Object.fromEntries(Object.keys(MODE_META).map((k) => [k, 0]));
  let suka = 0, tidak = 0, usd = 0, tIn = 0, tOut = 0;
  for (const l of logs) {
    if (l.mode in perMode) perMode[l.mode]++;
    if (l.umpan_balik === "suka") suka++; else if (l.umpan_balik === "tidak") tidak++;
    usd += Number(l.biaya_usd) || 0; tIn += Number(l.token_masuk) || 0; tOut += Number(l.token_keluar) || 0;
  }
  const kurs = (await getCfg()).kurs_idr;
  const ringkasan = {
    total: logs.length, perMode, suka, tidak,
    kepuasanPersen: suka + tidak ? Math.round((suka / (suka + tidak)) * 100) : null,
    totalBiayaUsd: Number(usd.toFixed(6)), totalBiayaIdr: Math.round(usd * kurs),
    rataBiayaUsd: logs.length ? Number((usd / logs.length).toFixed(6)) : 0, totalTokenMasuk: tIn, totalTokenKeluar: tOut,
  };
  return { ringkasan, item: logs.slice().reverse().slice(0, Number(batas)) };
};

F.eksporData = async () => {
  const modes = await getModeObj();
  return { versi: "2.0", diekspor: new Date().toISOString(), config: await getCfg(), pengetahuan: await getDocs(), modes, kpi: await getKpiRows() };
};
F.imporData = async (data) => {
  if (!data || typeof data !== "object") V("Berkas impor tidak valid.");
  const config = { ...(await getCfg()), ...cekKonfigurasi(data.config) };
  if (!Array.isArray(data.pengetahuan)) V("Data pengetahuan harus berupa daftar.");
  const docs = data.pengetahuan.map((d) => ({ id: typeof d.id === "string" && d.id.startsWith("k_") ? d.id : "k_" + rid(), ...cekDokumen(d), diperbarui: new Date().toISOString() }));
  if (totalAktif(docs) > BATAS_TOTAL) throw new Err("BATAS_PENGETAHUAN", `Total pengetahuan aktif melebihi ${BATAS_TOTAL.toLocaleString("id-ID")} karakter.`);
  const kpi = cekKpi(data.kpi);
  const cur = await getModeObj(), raw = {};
  for (const k of Object.keys(MODE_META)) {
    if (!data.modes || !data.modes[k]) V(`Mode "${k}" tidak ada di berkas impor.`);
    raw[k] = cekMode(data.modes[k]);
  }
  await save("config", config); await save("pengetahuan", docs); await save("kpi", kpi); await save("modes", raw);
  return { jumlah: { pengetahuan: docs.length, kpi: kpi.length } };
};

// ---------- Router ----------
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

export default async (req) => {
  if (req.method !== "POST") return json({ ok: false, kode: "VALIDASI", error: "Gunakan metode POST." }, 405);
  const pw = process.env.APP_PASSWORD;
  if (pw && req.headers.get("x-app-password") !== pw) return json({ ok: false, kode: "AUTENTIKASI", error: "Kata sandi akses salah atau belum diisi." }, 401);
  const nama = new URL(req.url).pathname.split("/").pop();
  if (!Object.prototype.hasOwnProperty.call(F, nama)) return json({ ok: false, kode: "TIDAK_DITEMUKAN", error: `Fungsi "${nama}" tidak ada.` }, 404);
  try {
    const body = await req.json().catch(() => ({}));
    const data = await F[nama](...(Array.isArray(body.args) ? body.args : []));
    return json({ ok: true, data });
  } catch (e) {
    if (e instanceof Err) return json({ ok: false, kode: e.kode, error: e.message });
    return json({ ok: false, kode: "GALAT_SERVER", error: "Galat server: " + e.message });
  }
};
