import { supabase } from "../config/supabase";

async function extractInvokeError(error, data) {
  let payload = data;
  if (!payload && error?.context && typeof error.context.json === "function") {
    try {
      payload = await error.context.json();
    } catch {
      payload = null;
    }
  }
  const message =
    payload?.error || error?.message || "Gagal menghubungi layanan RAG.";
  const err = new Error(message);
  if (payload?.code) err.code = payload.code;
  if (payload?.guestQuota) err.guestQuota = payload.guestQuota;
  return err;
}

export async function fetchGuestQuota(guestId) {
  if (!guestId) return null;
  try {
    const { data, error } = await supabase.functions.invoke("rag-chat", {
      body: { action: "check_quota", guestId },
      headers: { "x-guest-session-id": guestId },
    });
    if (error || data?.error) return null;
    return data?.guestQuota || null;
  } catch {
    return null;
  }
}

export async function consumeGuestInstantQuota(guestId) {
  const { data, error } = await supabase.functions.invoke("rag-chat", {
    body: { action: "consume_instant", guestId },
    headers: guestId ? { "x-guest-session-id": guestId } : undefined,
  });

  if (error || data?.error) {
    throw await extractInvokeError(error, data);
  }

  return data?.guestQuota || null;
}

export async function askAURARAG(message, history = [], options = {}) {
  const body = { action: "chat", message, history };
  const headers = {};
  if (options?.guestId) {
    body.guestId = options.guestId;
    headers["x-guest-session-id"] = options.guestId;
  }

  const { data, error } = await supabase.functions.invoke("rag-chat", {
    body,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
  });

  if (error || data?.error) {
    throw await extractInvokeError(error, data);
  }
  if (!data?.answer) {
    throw new Error("Layanan RAG tidak mengembalikan jawaban.");
  }

  return {
    answer: data.answer,
    guestQuota: data.guestQuota || null,
  };
}
