import { corsHeaders, json, getUserContext, embedTexts, splitIntoChunks } from "../_shared/rag.ts";

Deno.serve(async (req) => {
  let requestClient: any = null;
  let activeDocumentId = "";
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method tidak didukung." }, 405);

  try {
    const { client, role } = await getUserContext(req);
    requestClient = client;
    if (role !== "admin") return json({ error: "Hanya admin FST yang dapat memproses dokumen." }, 403);

    const body = await req.json();
    const documentId = String(body.documentId || "");
    activeDocumentId = documentId;
    const pages = Array.isArray(body.pages) ? body.pages : [];
    if (!documentId || pages.length === 0) return json({ error: "Dokumen atau teks hasil ekstraksi kosong." }, 400);

    const { data: doc, error: docError } = await client
      .from("knowledge_documents").select("id,status").eq("id", documentId).single();
    if (docError || !doc) return json({ error: "Dokumen tidak ditemukan." }, 404);

    await client.from("knowledge_documents")
      .update({ status: "processing", error_message: null, updated_at: new Date().toISOString() })
      .eq("id", documentId);

    const chunks = splitIntoChunks(pages);
    if (!chunks.length) throw new Error("Tidak ada teks yang dapat diproses dari dokumen.");

    await client.from("knowledge_chunks").delete().eq("document_id", documentId);

    const rows: Record<string, unknown>[] = [];
    const batchSize = 16;
    for (let i = 0; i < chunks.length; i += batchSize) {
      const batch = chunks.slice(i, i + batchSize);
      const vectors = await embedTexts(batch.map((c) => c.content), "RETRIEVAL_DOCUMENT");
      batch.forEach((chunk, index) => {
        rows.push({
          document_id: documentId,
          chunk_index: i + index,
          content: chunk.content,
          page_number: chunk.page_number,
          embedding: vectors[index],
          metadata: { source: "uploaded_document" },
        });
      });
    }

    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await client.from("knowledge_chunks").insert(rows.slice(i, i + 100));
      if (error) throw error;
    }

    const { error: updateError } = await client.from("knowledge_documents")
      .update({ status: "draft", error_message: null, updated_at: new Date().toISOString() })
      .eq("id", documentId);
    if (updateError) throw updateError;

    return json({ success: true, chunks: rows.length, status: "draft" });
  } catch (error) {
    console.error("process-document:", error);
    const message = error instanceof Error ? error.message : "Pemrosesan dokumen gagal.";
    if (requestClient && activeDocumentId) {
      await requestClient.from("knowledge_documents")
        .update({ status: "failed", error_message: message, updated_at: new Date().toISOString() })
        .eq("id", activeDocumentId);
    }
    return json({ error: message }, 400);
  }
});
