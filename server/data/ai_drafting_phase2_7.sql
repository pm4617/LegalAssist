-- AI Drafting Studio: private documents, immutable snapshots, and audit events.
-- Apply this migration in Supabase SQL Editor before enabling the private-document API.
-- No anonymous/public policies are created. Supabase Auth users own their documents.

CREATE TABLE IF NOT EXISTS public.legal_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  document_type TEXT NOT NULL DEFAULT 'Legal document',
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en','mr','bilingual')),
  jurisdiction TEXT NOT NULL DEFAULT 'India',
  template_id TEXT,
  facts JSONB NOT NULL DEFAULT '{}'::jsonb,
  content TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','final')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_legal_documents_owner_updated
  ON public.legal_documents(owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.legal_document_versions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES public.legal_documents(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  UNIQUE(document_id, version)
);

CREATE INDEX IF NOT EXISTS idx_legal_document_versions_owner
  ON public.legal_document_versions(owner_id, document_id, version DESC);

CREATE TABLE IF NOT EXISTS public.legal_document_audit_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_id UUID REFERENCES public.legal_documents(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_legal_document_audit_owner_created
  ON public.legal_document_audit_events(owner_id, created_at DESC);

ALTER TABLE public.legal_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_document_audit_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public access to legal_documents" ON public.legal_documents;
DROP POLICY IF EXISTS "Public access to legal_document_versions" ON public.legal_document_versions;
DROP POLICY IF EXISTS "Public access to legal_document_audit_events" ON public.legal_document_audit_events;

DROP POLICY IF EXISTS "Owners manage legal documents" ON public.legal_documents;
CREATE POLICY "Owners manage legal documents"
  ON public.legal_documents FOR ALL TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Owners read legal document versions" ON public.legal_document_versions;
CREATE POLICY "Owners read legal document versions"
  ON public.legal_document_versions FOR SELECT TO authenticated
  USING (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Owners read legal document audit" ON public.legal_document_audit_events;
CREATE POLICY "Owners read legal document audit"
  ON public.legal_document_audit_events FOR SELECT TO authenticated
  USING (auth.uid() = owner_id);

-- Legacy tables custom_drafts and custom_templates are intentionally not altered here.
-- They predate Supabase Auth ownership and require a separate data migration before
-- their permissive policies can safely be replaced without losing existing records.


-- Owner-scoped compatibility table for the existing LegalWorkspace draft manager.
CREATE TABLE IF NOT EXISTS public.user_case_drafts (
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  template_id TEXT,
  draft_data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX IF NOT EXISTS idx_user_case_drafts_owner_updated
  ON public.user_case_drafts(owner_id, updated_at DESC);
ALTER TABLE public.user_case_drafts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owners manage case drafts" ON public.user_case_drafts;
CREATE POLICY "Owners manage case drafts"
  ON public.user_case_drafts FOR ALL TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);


-- Close the pre-existing anonymous write/read path for legacy draft rows.
-- Legacy rows remain available to server administrators for a controlled ownership migration.
ALTER TABLE public.custom_drafts ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.custom_drafts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public access to custom_drafts" ON public.custom_drafts;
DROP POLICY IF EXISTS "Owners manage legacy drafts" ON public.custom_drafts;
CREATE POLICY "Owners manage legacy drafts"
  ON public.custom_drafts FOR ALL TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

-- Templates are shared reference material, not client matter files: public read only.
ALTER TABLE public.custom_templates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public access to custom_templates" ON public.custom_templates;
DROP POLICY IF EXISTS "Public read custom templates" ON public.custom_templates;
CREATE POLICY "Public read custom templates"
  ON public.custom_templates FOR SELECT TO anon, authenticated USING (true);


-- Reference template PDFs are readable as shared template assets, but anonymous writes are closed.
ALTER TABLE public.template_pdfs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public access to template_pdfs" ON public.template_pdfs;
DROP POLICY IF EXISTS "Public read template PDFs" ON public.template_pdfs;
CREATE POLICY "Public read template PDFs"
  ON public.template_pdfs FOR SELECT TO anon, authenticated USING (true);
