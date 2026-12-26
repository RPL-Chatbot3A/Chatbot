import { createClient } from "npm:@supabase/supabase-js@2";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-guest-session-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function getServiceClient() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (!supabaseUrl || !serviceKey) {
    throw new Error("Konfigurasi SUPABASE_SERVICE_ROLE_KEY belum diatur di Supabase.");
  }
  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function getOptionalUserContext(req: Request) {
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  if (!supabaseUrl || !anonKey) throw new Error("Konfigurasi Supabase Edge Function belum lengkap.");

  if (!token || token === anonKey || !token.startsWith("eyJ")) {
    return { isGuest: true as const, client: null, user: null, role: "guest" };
  }

  const client = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) {
    return { isGuest: true as const, client: null, user: null, role: "guest" };
  }

  const { data: profile } = await client
    .from("profiles").select("role").eq("id", user.id).maybeSingle();

  return { isGuest: false as const, client, user, role: profile?.role ?? "student" };
}

export async function getUserContext(req: Request) {
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Sesi login tidak ditemukan.");

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  if (!supabaseUrl || !anonKey) throw new Error("Konfigurasi Supabase Edge Function belum lengkap.");

  const client = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) throw new Error("Sesi login tidak valid atau sudah kedaluwarsa.");

  const { data: profile, error: profileError } = await client
    .from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profileError) throw new Error("Gagal memeriksa hak akses pengguna.");

  return { client, user, role: profile?.role ?? "student" };
}

export async function embedTexts(texts: string[], taskType: string) {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) throw new Error("Secret GEMINI_API_KEY belum diatur di Supabase.");
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents?key=${key}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requests: texts.map((text) => ({
          model: "models/gemini-embedding-001",
          content: { parts: [{ text }] },
          taskType,
          outputDimensionality: 768,
        })),
      }),
    },
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error?.message || "Gagal membuat embedding Gemini.");
  return (data.embeddings || []).map((item: { values: number[] }) => item.values);
}

export function splitIntoChunks(pages: { page: number; text: string }[]) {
  const chunks: { page_number: number; content: string }[] = [];
  const maxChars = 1100;
  const overlap = 160;

  for (const page of pages) {
    const normalized = String(page.text || "").replace(/\s+/g, " ").trim();
    if (!normalized) continue;
    let start = 0;
    while (start < normalized.length) {
      let end = Math.min(start + maxChars, normalized.length);
      if (end < normalized.length) {
        const boundary = normalized.lastIndexOf(" ", end);
        if (boundary > start + 500) end = boundary;
      }
      const content = normalized.slice(start, end).trim();
      if (content.length > 30) chunks.push({ page_number: page.page, content });
      if (end >= normalized.length) break;
      start = Math.max(end - overlap, start + 1);
    }
  }
  return chunks;
}
