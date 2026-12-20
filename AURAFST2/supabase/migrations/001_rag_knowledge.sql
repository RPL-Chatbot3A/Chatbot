-- AURA-FST RAG migration 001
-- Jalankan di Supabase SQL Editor.

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.is_fst_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid()) AND role = 'admin'
  );
$$;

REVOKE ALL ON FUNCTION public.is_fst_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_fst_admin() TO authenticated;

CREATE TABLE IF NOT EXISTS public.knowledge_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.knowledge_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  file_name text NOT NULL,
  storage_path text NOT NULL UNIQUE,
  category_id uuid REFERENCES public.knowledge_categories(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','processing','published','failed','archived')),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.knowledge_documents(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL,
  content text NOT NULL,
  page_number integer,
  embedding extensions.vector(768),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_hnsw
  ON public.knowledge_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS knowledge_chunks_document_id
  ON public.knowledge_chunks(document_id);

ALTER TABLE public.knowledge_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "categories readable" ON public.knowledge_categories;
CREATE POLICY "categories readable" ON public.knowledge_categories
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "categories admin manage" ON public.knowledge_categories;
CREATE POLICY "categories admin manage" ON public.knowledge_categories
  FOR ALL TO authenticated USING (public.is_fst_admin())
  WITH CHECK (public.is_fst_admin());

DROP POLICY IF EXISTS "published documents readable" ON public.knowledge_documents;
CREATE POLICY "published documents readable" ON public.knowledge_documents
  FOR SELECT TO authenticated USING (status = 'published' OR public.is_fst_admin());
DROP POLICY IF EXISTS "documents admin manage" ON public.knowledge_documents;
CREATE POLICY "documents admin manage" ON public.knowledge_documents
  FOR ALL TO authenticated USING (public.is_fst_admin())
  WITH CHECK (public.is_fst_admin());

DROP POLICY IF EXISTS "published chunks readable" ON public.knowledge_chunks;
CREATE POLICY "published chunks readable" ON public.knowledge_chunks
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.knowledge_documents d
      WHERE d.id = document_id
        AND (d.status = 'published' OR public.is_fst_admin())
    )
  );
DROP POLICY IF EXISTS "chunks admin manage" ON public.knowledge_chunks;
CREATE POLICY "chunks admin manage" ON public.knowledge_chunks
  FOR ALL TO authenticated USING (public.is_fst_admin())
  WITH CHECK (public.is_fst_admin());

CREATE OR REPLACE FUNCTION public.match_knowledge(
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
SECURITY INVOKER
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
    AND c.embedding IS NOT NULL
    AND 1 - (c.embedding OPERATOR(extensions.<=>) query_embedding) >= match_threshold
  ORDER BY c.embedding OPERATOR(extensions.<=>) query_embedding
  LIMIT LEAST(GREATEST(match_count, 1), 10);
$$;

GRANT EXECUTE ON FUNCTION public.match_knowledge(extensions.vector, integer, float)
  TO authenticated;

INSERT INTO public.knowledge_categories(name, description) VALUES
 ('Akademik','KRS, SKS, cuti, kalender dan prosedur akademik'),
 ('Tugas Akhir','Proposal, seminar, bimbingan dan sidang tugas akhir'),
 ('PMB','Penerimaan mahasiswa baru dan jalur masuk'),
 ('Profil FST','Profil fakultas, program studi dan akreditasi'),
 ('Kemahasiswaan','Layanan dan kegiatan kemahasiswaan'),
 ('Administrasi','Layanan Tata Usaha dan surat administrasi')
ON CONFLICT (name) DO NOTHING;

-- Storage bucket privat untuk dokumen sumber
INSERT INTO storage.buckets(id, name, public)
VALUES ('knowledge-documents','knowledge-documents',false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "admin upload knowledge docs" ON storage.objects;
CREATE POLICY "admin upload knowledge docs" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'knowledge-documents' AND public.is_fst_admin());

DROP POLICY IF EXISTS "admin read knowledge docs" ON storage.objects;
CREATE POLICY "admin read knowledge docs" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'knowledge-documents' AND public.is_fst_admin());

DROP POLICY IF EXISTS "admin update knowledge docs" ON storage.objects;
CREATE POLICY "admin update knowledge docs" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'knowledge-documents' AND public.is_fst_admin())
  WITH CHECK (bucket_id = 'knowledge-documents' AND public.is_fst_admin());

DROP POLICY IF EXISTS "admin delete knowledge docs" ON storage.objects;
CREATE POLICY "admin delete knowledge docs" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'knowledge-documents' AND public.is_fst_admin());
