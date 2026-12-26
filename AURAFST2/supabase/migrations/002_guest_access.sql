-- AURA-FST CR-01: Guest Access with Query Limit & Rate Limiting
-- Jalankan di Supabase SQL Editor setelah 001_rag_knowledge.sql.

-- 1. Visibility dokumen knowledge agar akses guest dibatasi hanya ke informasi publik
ALTER TABLE public.knowledge_documents
  ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public'
  CHECK (visibility IN ('public', 'internal'));

CREATE INDEX IF NOT EXISTS knowledge_documents_status_visibility_idx
  ON public.knowledge_documents(status, visibility);

-- 2. Tabel pelacakan kuota & rate limit guest di sisi server
CREATE TABLE IF NOT EXISTS public.guest_sessions (
  guest_id text PRIMARY KEY,
  query_count integer NOT NULL DEFAULT 0,
  rate_window_start timestamptz NOT NULL DEFAULT now(),
  rate_count integer NOT NULL DEFAULT 0,
  last_ip text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.guest_ip_limits (
  ip_address text PRIMARY KEY,
  rate_window_start timestamptz NOT NULL DEFAULT now(),
  rate_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Kunci penuh akses client langsung (hanya Edge Function service_role yang boleh mengakses)
ALTER TABLE public.guest_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_ip_limits ENABLE ROW LEVEL SECURITY;

-- 3. RPC read-only untuk memeriksa sisa kuota guest
CREATE OR REPLACE FUNCTION public.get_guest_quota(
  p_guest_id text,
  p_max_queries integer DEFAULT 5
)
RETURNS TABLE (
  query_count integer,
  remaining integer,
  max_limit integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  IF p_guest_id IS NULL OR length(trim(p_guest_id)) < 16 THEN
    RETURN QUERY SELECT 0, p_max_queries, p_max_queries;
    RETURN;
  END IF;

  SELECT gs.query_count INTO v_count
  FROM public.guest_sessions gs
  WHERE gs.guest_id = p_guest_id;

  v_count := COALESCE(v_count, 0);
  RETURN QUERY SELECT v_count, GREATEST(p_max_queries - v_count, 0), p_max_queries;
END;
$$;

REVOKE ALL ON FUNCTION public.get_guest_quota(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_guest_quota(text, integer) TO service_role;

-- 4. RPC atomik untuk validasi rate limit + konsumsi kuota guest di server
CREATE OR REPLACE FUNCTION public.consume_guest_quota(
  p_guest_id text,
  p_ip text DEFAULT NULL,
  p_max_queries integer DEFAULT 5,
  p_rate_limit integer DEFAULT 6,
  p_rate_window_seconds integer DEFAULT 60
)
RETURNS TABLE (
  allowed boolean,
  reason text,
  query_count integer,
  remaining integer,
  max_limit integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
  v_session public.guest_sessions%ROWTYPE;
  v_ip_rec public.guest_ip_limits%ROWTYPE;
  v_new_rate_count integer;
  v_new_ip_count integer;
BEGIN
  IF p_guest_id IS NULL OR length(trim(p_guest_id)) < 16 OR length(p_guest_id) > 128 THEN
    RETURN QUERY SELECT false, 'invalid_guest_id'::text, 0, 0, p_max_queries;
    RETURN;
  END IF;

  -- Cek & update rate limit berbasis IP (jika tersedia)
  IF p_ip IS NOT NULL AND length(trim(p_ip)) > 0 THEN
    INSERT INTO public.guest_ip_limits (ip_address, rate_window_start, rate_count, updated_at)
    VALUES (p_ip, v_now, 0, v_now)
    ON CONFLICT (ip_address) DO NOTHING;

    SELECT * INTO v_ip_rec
    FROM public.guest_ip_limits
    WHERE ip_address = p_ip
    FOR UPDATE;

    IF v_now - v_ip_rec.rate_window_start > make_interval(secs => p_rate_window_seconds) THEN
      v_new_ip_count := 1;
      UPDATE public.guest_ip_limits
      SET rate_window_start = v_now, rate_count = 1, updated_at = v_now
      WHERE ip_address = p_ip;
    ELSE
      v_new_ip_count := v_ip_rec.rate_count + 1;
      IF v_new_ip_count > (p_rate_limit * 2) THEN
        RETURN QUERY SELECT false, 'rate_limited'::text, 0, 0, p_max_queries;
        RETURN;
      END IF;
      UPDATE public.guest_ip_limits
      SET rate_count = v_new_ip_count, updated_at = v_now
      WHERE ip_address = p_ip;
    END IF;
  END IF;

  -- Inisialisasi & kunci baris guest_sessions secara atomik
  INSERT INTO public.guest_sessions (guest_id, query_count, rate_window_start, rate_count, last_ip, created_at, updated_at)
  VALUES (p_guest_id, 0, v_now, 0, p_ip, v_now, v_now)
  ON CONFLICT (guest_id) DO NOTHING;

  SELECT * INTO v_session
  FROM public.guest_sessions
  WHERE guest_id = p_guest_id
  FOR UPDATE;

  -- Rate limit per guest_id
  IF v_now - v_session.rate_window_start > make_interval(secs => p_rate_window_seconds) THEN
    v_new_rate_count := 1;
    UPDATE public.guest_sessions
    SET rate_window_start = v_now, rate_count = 1, last_ip = COALESCE(p_ip, last_ip), updated_at = v_now
    WHERE guest_id = p_guest_id;
  ELSE
    v_new_rate_count := v_session.rate_count + 1;
    IF v_new_rate_count > p_rate_limit THEN
      RETURN QUERY SELECT false, 'rate_limited'::text, v_session.query_count, GREATEST(p_max_queries - v_session.query_count, 0), p_max_queries;
      RETURN;
    END IF;
    UPDATE public.guest_sessions
    SET rate_count = v_new_rate_count, last_ip = COALESCE(p_ip, last_ip), updated_at = v_now
    WHERE guest_id = p_guest_id;
  END IF;

  -- Validasi batas maksimal kuota pertanyaan guest
  IF v_session.query_count >= p_max_queries THEN
    RETURN QUERY SELECT false, 'quota_exceeded'::text, v_session.query_count, 0, p_max_queries;
    RETURN;
  END IF;

  UPDATE public.guest_sessions
  SET query_count = v_session.query_count + 1, updated_at = v_now
  WHERE guest_id = p_guest_id;

  RETURN QUERY SELECT
    true,
    'ok'::text,
    v_session.query_count + 1,
    GREATEST(p_max_queries - (v_session.query_count + 1), 0),
    p_max_queries;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_guest_quota(text, text, integer, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_guest_quota(text, text, integer, integer, integer) TO service_role;

-- 5. RPC retrieval khusus guest: hanya dokumen berstatus published dan visibility = 'public'
CREATE OR REPLACE FUNCTION public.match_public_knowledge(
  query_embedding extensions.vector(768),
  match_count integer DEFAULT 5,
  match_threshold float DEFAULT 0.55
)
RETURNS TABLE (
  chunk_id uuid,
  document_id uuid,
  document_title text,
  content text,
  page_number integer,
  similarity float
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    c.id,
    d.id,
    d.title,
    c.content,
    c.page_number,
    (1 - (c.embedding OPERATOR(extensions.<=>) query_embedding))::float
  FROM public.knowledge_chunks c
  JOIN public.knowledge_documents d ON d.id = c.document_id
  WHERE d.status = 'published'
    AND d.visibility = 'public'
    AND c.embedding IS NOT NULL
    AND 1 - (c.embedding OPERATOR(extensions.<=>) query_embedding) >= match_threshold
  ORDER BY c.embedding OPERATOR(extensions.<=>) query_embedding
  LIMIT LEAST(GREATEST(match_count, 1), 10);
$$;

REVOKE ALL ON FUNCTION public.match_public_knowledge(extensions.vector, integer, float) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.match_public_knowledge(extensions.vector, integer, float) TO service_role;
