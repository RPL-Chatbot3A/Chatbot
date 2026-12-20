import { supabase } from "../config/supabase";

export async function askAURARAG(message, history = []) {
  const { data, error } = await supabase.functions.invoke("rag-chat", {
    body: { message, history },
  });

  if (error) {
    const details = data?.error || error.message || "Gagal menghubungi layanan RAG.";
    throw new Error(details);
  }
  if (data?.error) throw new Error(data.error);
  if (!data?.answer) throw new Error("Layanan RAG tidak mengembalikan jawaban.");

  return data.answer;
}
