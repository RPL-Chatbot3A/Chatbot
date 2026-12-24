import React, { useEffect, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import {
  ArrowLeft, Upload, FileText, RefreshCw, CheckCircle2,
  Archive, Trash2, Sparkles, Database, AlertCircle
} from "lucide-react";
import { supabase } from "../../config/supabase";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

export default function KnowledgeDashboard({ theme = "dark", onBack }) {
  const dark = theme === "dark";
  const panel = dark ? "bg-slate-800 border-slate-700 text-slate-100" : "bg-white border-slate-200 text-slate-800";
  const muted = dark ? "text-slate-400" : "text-slate-500";
  const [documents, setDocuments] = useState([]);
  const [categories, setCategories] = useState([]);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadData = async () => {
    const [{ data: docs, error: docsError }, { data: cats, error: catsError }] = await Promise.all([
      supabase.from("knowledge_documents").select("*, knowledge_categories(name)").order("created_at", { ascending: false }),
      supabase.from("knowledge_categories").select("*").order("name"),
    ]);
    if (docsError) throw docsError;
    if (catsError) throw catsError;
    setDocuments(docs || []);
    setCategories(cats || []);
  };

  useEffect(() => {
    loadData().catch((e) => setError(e.message));
  }, []);

  const extractPages = async (selectedFile) => {
    if (selectedFile.type === "text/plain" || selectedFile.name.toLowerCase().endsWith(".txt") || selectedFile.name.toLowerCase().endsWith(".md")) {
      const text = await selectedFile.text();
      return [{ page: 1, text }];
    }
    if (selectedFile.type !== "application/pdf" && !selectedFile.name.toLowerCase().endsWith(".pdf")) {
      throw new Error("Format belum didukung. Gunakan PDF, TXT, atau MD.");
    }
    const bytes = new Uint8Array(await selectedFile.arrayBuffer());
    const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
    const pages = [];
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      const text = content.items.map((item) => ("str" in item ? item.str : "")).join(" ");
      pages.push({ page: pageNo, text });
    }
    return pages;
  };

  const handleUpload = async (event) => {
    event.preventDefault();
    if (!file) return;
    setBusy(true); setError(""); setMessage("");
    let storagePath = "";
    try {
const pages = await extractPages(file);

const fullText = pages
  .map((p) => p.text || "")
  .join("\n")
  .trim();

console.log("Nama file:", file.name);
console.log("Tipe file:", file.type);
console.log("Jumlah halaman:", pages.length);
console.log("Isi dokumen:", fullText);
console.log("Jumlah karakter:", fullText.length);

if (fullText.length === 0) {
  throw new Error("File berhasil dipilih, tetapi isinya kosong atau gagal dibaca.");
}

if (fullText.length < 40) {
  throw new Error(`Isi dokumen hanya ${fullText.length} karakter. Minimal 40 karakter.`);
}

      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error("Sesi login tidak valid.");

      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      storagePath = `${userData.user.id}/${crypto.randomUUID()}-${safeName}`;

      const { error: uploadError } = await supabase.storage
        .from("knowledge-documents").upload(storagePath, file, { contentType: file.type || "application/octet-stream", upsert: false });
      if (uploadError) throw uploadError;

      const { data: doc, error: insertError } = await supabase
        .from("knowledge_documents")
        .insert({
          title: title.trim() || file.name,
          file_name: file.name,
          storage_path: storagePath,
          category_id: categoryId || null,
          uploaded_by: userData.user.id,
          status: "processing",
        }).select().single();
      if (insertError) throw insertError;

      const { data: processData, error: processError } = await supabase.functions.invoke("process-document", {
        body: { documentId: doc.id, pages },
      });
      if (processError || processData?.error) throw new Error(processData?.error || processError.message);
      setMessage(`Dokumen berhasil diproses menjadi ${processData.chunks} potongan knowledge. Status masih Draft dan perlu dipublikasikan.`);
      setFile(null); setTitle(""); setCategoryId("");
      event.target.reset();
      await loadData();
    } catch (e) {
      setError(e.message || "Upload dokumen gagal.");
      if (storagePath) {
        // File orphan dapat dibersihkan admin dari Storage jika proses insert gagal.
      }
      await loadData().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const updateStatus = async (id, status) => {
    setBusy(true); setError(""); setMessage("");
    const { error: updateError } = await supabase.from("knowledge_documents")
      .update({ status, error_message: null, updated_at: new Date().toISOString() }).eq("id", id);
    if (updateError) setError(updateError.message);
    else setMessage(status === "published" ? "Knowledge berhasil dipublikasikan." : "Status dokumen diperbarui.");
    await loadData().catch((e) => setError(e.message));
    setBusy(false);
  };

  const removeDocument = async (doc) => {
    if (!window.confirm(`Hapus dokumen "${doc.title}" beserta knowledge chunks-nya?`)) return;
    setBusy(true); setError(""); setMessage("");
    const { error: deleteError } = await supabase.from("knowledge_documents").delete().eq("id", doc.id);
    if (deleteError) setError(deleteError.message);
    else {
      await supabase.storage.from("knowledge-documents").remove([doc.storage_path]);
      setMessage("Dokumen dan knowledge chunks berhasil dihapus.");
    }
    await loadData().catch((e) => setError(e.message));
    setBusy(false);
  };

  const published = documents.filter((d) => d.status === "published").length;
  const drafts = documents.filter((d) => d.status === "draft").length;

  return (
    <main className={`h-full overflow-y-auto p-4 sm:p-7 ${dark ? "bg-slate-950 text-slate-100" : "bg-slate-50 text-slate-900"}`}>
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              title="Kembali ke chat"
              aria-label="Kembali ke chat"
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full border text-sm font-medium transition-all cursor-pointer shrink-0 shadow-xs active:scale-95 ${
                dark
                  ? "bg-slate-800/90 hover:bg-slate-700 text-slate-100 border-slate-600/70 hover:border-slate-500"
                  : "bg-white hover:bg-slate-100 text-slate-800 border-slate-300 hover:border-slate-400"
              }`}
            >
              <ArrowLeft size={18} strokeWidth={2.25} />
              <span className="hidden sm:inline">Kembali</span>
            </button>
            <div>
              <p className={`text-xs uppercase tracking-widest ${muted}`}>AURA-FST / ADMIN</p>
              <h1 className="text-2xl font-bold">Knowledge Management</h1>
              <p className={`text-sm ${muted}`}>Kelola sumber pengetahuan untuk AI RAG AURA-FST.</p>
            </div>
          </div>
        <button
  type="button"
  disabled={busy}
  onClick={async () => {
    setBusy(true);
    setError("");
    setMessage("");

    try {
      await loadData();
      setMessage("Data dokumen berhasil diperbarui.");
    } catch (e) {
      setError(e.message || "Gagal memuat ulang data.");
    } finally {
      setBusy(false);
    }
  }}
  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-sm font-medium transition-all cursor-pointer disabled:opacity-50 shadow-xs active:scale-95 ${
    dark
      ? "bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-600/70 hover:border-sky-500/60"
      : "bg-white hover:bg-slate-100 text-slate-800 border-slate-300 hover:border-sky-400"
  }`}
>
  <RefreshCw size={16} className={busy ? "animate-spin" : ""} />
  {busy ? "Memuat..." : "Refresh"}
</button>
        </header>

        <section className="grid sm:grid-cols-3 gap-3">
          <div className={`rounded-2xl border p-4 ${panel}`}><Database className="text-sky-400 mb-2"/><p className="text-2xl font-bold">{documents.length}</p><p className={`text-sm ${muted}`}>Total dokumen</p></div>
          <div className={`rounded-2xl border p-4 ${panel}`}><CheckCircle2 className="text-emerald-400 mb-2"/><p className="text-2xl font-bold">{published}</p><p className={`text-sm ${muted}`}>Dipublikasikan</p></div>
          <div className={`rounded-2xl border p-4 ${panel}`}><FileText className="text-amber-400 mb-2"/><p className="text-2xl font-bold">{drafts}</p><p className={`text-sm ${muted}`}>Menunggu validasi</p></div>
        </section>

        <section className={`rounded-2xl border p-5 ${panel}`}>
          <div className="flex items-center gap-2 mb-4"><Sparkles className="text-sky-400"/><h2 className="font-semibold text-lg">Tambah Knowledge dari Dokumen</h2></div>
          <form onSubmit={handleUpload} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="text-sm space-y-1">Judul dokumen
                <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Contoh: Pedoman Akademik S1 2024" className={`w-full rounded-xl border px-3 py-2.5 outline-none ${dark ? "bg-slate-900 border-slate-600" : "bg-slate-50 border-slate-300"}`}/>
              </label>
              <label className="text-sm space-y-1">Kategori
                <select value={categoryId} onChange={e => setCategoryId(e.target.value)} className={`w-full rounded-xl border px-3 py-2.5 outline-none ${dark ? "bg-slate-900 border-slate-600" : "bg-slate-50 border-slate-300"}`}>
                  <option value="">Pilih kategori (opsional)</option>
                  {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            </div>
            <label className={`flex flex-col items-center justify-center border-2 border-dashed rounded-2xl p-6 cursor-pointer ${dark ? "border-slate-600 hover:bg-slate-700/40" : "border-slate-300 hover:bg-slate-100"}`}>
              <Upload className="text-sky-400 mb-2"/>
              <span className="text-sm font-medium">{file ? file.name : "Pilih dokumen PDF, TXT, atau MD"}</span>
              <span className={`text-xs mt-1 ${muted}`}>PDF berbasis teks didukung; PDF hasil scan perlu OCR terlebih dahulu.</span>
              <input type="file" accept=".pdf,.txt,.md,application/pdf,text/plain" className="hidden" onChange={e => setFile(e.target.files?.[0] || null)}/>
            </label>
            <button disabled={!file || busy} className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 px-5 py-2.5 text-white text-sm font-semibold">
              {busy ? <RefreshCw className="animate-spin" size={16}/> : <Upload size={16}/>} {busy ? "Memproses dokumen..." : "Upload & Proses dengan AI"}
            </button>
          </form>
          {message && <p className="mt-3 text-sm text-emerald-500">{message}</p>}
          {error && <p className="mt-3 text-sm text-rose-500 flex gap-2"><AlertCircle size={16}/>{error}</p>}
        </section>

        <section className={`rounded-2xl border overflow-hidden ${panel}`}>
          <div className="p-5 border-b border-inherit flex justify-between items-center"><h2 className="font-semibold">Daftar Dokumen</h2><span className={`text-xs ${muted}`}>{documents.length} dokumen</span></div>
          {documents.length === 0 ? <p className={`p-8 text-center text-sm ${muted}`}>Belum ada dokumen. Upload dokumen pertama untuk membangun knowledge base.</p> :
            <div className="divide-y divide-slate-700/30">
              {documents.map(doc => (
                <article key={doc.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2"><FileText size={17} className="shrink-0 text-sky-400"/><h3 className="font-medium truncate">{doc.title}</h3></div>
                    <p className={`text-xs mt-1 ${muted}`}>{doc.file_name} · {doc.knowledge_categories?.name || "Tanpa kategori"} · {new Date(doc.created_at).toLocaleDateString("id-ID")}</p>
                    <span className={`inline-block mt-2 text-[11px] px-2 py-1 rounded-full ${doc.status === "published" ? "bg-emerald-500/15 text-emerald-500" : doc.status === "failed" ? "bg-rose-500/15 text-rose-500" : "bg-amber-500/15 text-amber-500"}`}>{doc.status}</span>
                    {doc.error_message && <p className="text-xs text-rose-500 mt-1">{doc.error_message}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    {doc.status === "draft" && <button disabled={busy} onClick={() => updateStatus(doc.id, "published")} className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Publikasikan</button>}
                    {doc.status === "published" && <button disabled={busy} onClick={() => updateStatus(doc.id, "archived")} className={`px-3 py-2 rounded-lg border text-xs ${dark ? "border-slate-600" : "border-slate-300"}`}><Archive size={13} className="inline mr-1"/> Arsipkan</button>}
                    {doc.status === "archived" && <button disabled={busy} onClick={() => updateStatus(doc.id, "published")} className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Publikasikan lagi</button>}
                    <button disabled={busy} onClick={() => removeDocument(doc)} className="p-2 rounded-lg text-rose-500 hover:bg-rose-500/10" title="Hapus"><Trash2 size={16}/></button>
                  </div>
                </article>
              ))}
            </div>}
        </section>
        <p className={`text-xs ${muted}`}>Dokumen berstatus Draft tidak digunakan untuk menjawab pertanyaan. Periksa sumber dan isi dokumen sebelum memilih Publikasikan.</p>
      </div>
    </main>
  );
}
