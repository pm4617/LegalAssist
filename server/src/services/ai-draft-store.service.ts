import { randomUUID } from 'crypto';
import { ensureSupabaseTables, executePgQuery, pgPool, supabaseClient } from './supabase.service.js';

export interface PrivateLegalDocument {
  id: string;
  title: string;
  document_type: string;
  language: 'en' | 'mr' | 'bilingual';
  jurisdiction: string;
  template_id: string | null;
  facts: Record<string, unknown>;
  content: string;
  status: 'draft' | 'review' | 'final';
  version: number;
  created_at: string;
  updated_at: string;
}

function requireStorage() {
  // The REST fallback must use a service-role key server-side; the anon key cannot bypass RLS.
  if (!pgPool && (!supabaseClient || !process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    throw new Error('Private document storage requires DATABASE_URL/PG credentials or SUPABASE_SERVICE_ROLE_KEY.');
  }
}

export async function listPrivateDocuments(ownerId: string): Promise<PrivateLegalDocument[]> {
  requireStorage();
  await ensureSupabaseTables();
  if (pgPool) {
    const result = await executePgQuery(
      'SELECT id, title, document_type, language, jurisdiction, template_id, facts, content, status, version, created_at, updated_at FROM public.legal_documents WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 200',
      [ownerId],
    );
    return result.rows as PrivateLegalDocument[];
  }
  const { data, error } = await supabaseClient!.from('legal_documents')
    .select('id,title,document_type,language,jurisdiction,template_id,facts,content,status,version,created_at,updated_at')
    .eq('owner_id', ownerId).order('updated_at', { ascending: false }).limit(200);
  if (error) throw error;
  return (data || []) as PrivateLegalDocument[];
}

export async function getPrivateDocument(ownerId: string, id: string): Promise<PrivateLegalDocument | null> {
  requireStorage();
  await ensureSupabaseTables();
  if (pgPool) {
    const result = await executePgQuery(
      'SELECT id, title, document_type, language, jurisdiction, template_id, facts, content, status, version, created_at, updated_at FROM public.legal_documents WHERE owner_id = $1 AND id = $2 LIMIT 1',
      [ownerId, id],
    );
    return (result.rows[0] as PrivateLegalDocument) || null;
  }
  const { data, error } = await supabaseClient!.from('legal_documents')
    .select('id,title,document_type,language,jurisdiction,template_id,facts,content,status,version,created_at,updated_at')
    .eq('owner_id', ownerId).eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as PrivateLegalDocument) || null;
}

export async function savePrivateDocument(ownerId: string, input: {
  id?: string;
  title: string;
  documentType: string;
  language: 'en' | 'mr' | 'bilingual';
  jurisdiction: string;
  templateId?: string | null;
  facts?: Record<string, unknown>;
  content: string;
  status?: 'draft' | 'review' | 'final';
}): Promise<PrivateLegalDocument> {
  requireStorage();
  await ensureSupabaseTables();
  const now = new Date().toISOString();
  const facts = input.facts || {};
  const status = input.status || 'draft';

  if (input.id) {
    const current = await getPrivateDocument(ownerId, input.id);
    if (!current) throw new Error('Document not found.');
    const nextVersion = current.version + 1;
    const snapshot = {
      title: current.title, document_type: current.document_type, language: current.language,
      jurisdiction: current.jurisdiction, template_id: current.template_id, facts: current.facts,
      content: current.content, status: current.status, version: current.version,
      created_at: current.created_at, updated_at: current.updated_at,
    };
    if (pgPool) {
      await executePgQuery(
        'INSERT INTO public.legal_document_versions (document_id, owner_id, version, snapshot, created_by) VALUES ($1,$2,$3,$4,$2)',
        [current.id, ownerId, current.version, JSON.stringify(snapshot)],
      );
      const result = await executePgQuery(
        'UPDATE public.legal_documents SET title=$3, document_type=$4, language=$5, jurisdiction=$6, template_id=$7, facts=$8, content=$9, status=$10, version=$11, updated_at=$12 WHERE owner_id=$1 AND id=$2 RETURNING id,title,document_type,language,jurisdiction,template_id,facts,content,status,version,created_at,updated_at',
        [ownerId, input.id, input.title, input.documentType, input.language, input.jurisdiction, input.templateId || null, JSON.stringify(facts), input.content, status, nextVersion, now],
      );
      return result.rows[0] as PrivateLegalDocument;
    }
    const { error: versionError } = await supabaseClient!.from('legal_document_versions').insert({
      document_id: current.id, owner_id: ownerId, version: current.version, snapshot, created_by: ownerId,
    });
    if (versionError) throw versionError;
    const { data, error } = await supabaseClient!.from('legal_documents').update({
      title: input.title, document_type: input.documentType, language: input.language,
      jurisdiction: input.jurisdiction, template_id: input.templateId || null, facts,
      content: input.content, status, version: nextVersion, updated_at: now,
    }).eq('owner_id', ownerId).eq('id', input.id)
      .select('id,title,document_type,language,jurisdiction,template_id,facts,content,status,version,created_at,updated_at').single();
    if (error) throw error;
    return data as PrivateLegalDocument;
  }

  const id = randomUUID();
  const initial = {
    id, owner_id: ownerId, title: input.title, document_type: input.documentType,
    language: input.language, jurisdiction: input.jurisdiction, template_id: input.templateId || null,
    facts, content: input.content, status, version: 1, created_at: now, updated_at: now,
  };
  if (pgPool) {
    const result = await executePgQuery(
      'INSERT INTO public.legal_documents (id,owner_id,title,document_type,language,jurisdiction,template_id,facts,content,status,version,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,$11,$11) RETURNING id,title,document_type,language,jurisdiction,template_id,facts,content,status,version,created_at,updated_at',
      [id, ownerId, input.title, input.documentType, input.language, input.jurisdiction, input.templateId || null, JSON.stringify(facts), input.content, status, now],
    );
    await executePgQuery(
      'INSERT INTO public.legal_document_versions (document_id,owner_id,version,snapshot,created_by) VALUES ($1,$2,1,$3,$2)',
      [id, ownerId, JSON.stringify(initial)],
    );
    return result.rows[0] as PrivateLegalDocument;
  }
  const { data, error } = await supabaseClient!.from('legal_documents').insert(initial)
    .select('id,title,document_type,language,jurisdiction,template_id,facts,content,status,version,created_at,updated_at').single();
  if (error) throw error;
  const { error: versionError } = await supabaseClient!.from('legal_document_versions').insert({
    document_id: id, owner_id: ownerId, version: 1, snapshot: initial, created_by: ownerId,
  });
  if (versionError) throw versionError;
  return data as PrivateLegalDocument;
}

export async function deletePrivateDocument(ownerId: string, id: string): Promise<boolean> {
  requireStorage();
  await ensureSupabaseTables();
  if (pgPool) {
    const result = await executePgQuery('DELETE FROM public.legal_documents WHERE owner_id=$1 AND id=$2', [ownerId, id]);
    return (result.rowCount || 0) > 0;
  }
  const { data, error } = await supabaseClient!.from('legal_documents').delete()
    .eq('owner_id', ownerId).eq('id', id).select('id');
  if (error) throw error;
  return !!data?.length;
}

export async function listDocumentVersions(ownerId: string, id: string): Promise<any[]> {
  requireStorage();
  await ensureSupabaseTables();
  const doc = await getPrivateDocument(ownerId, id);
  if (!doc) throw new Error('Document not found.');
  if (pgPool) {
    const result = await executePgQuery(
      'SELECT version, snapshot, created_at FROM public.legal_document_versions WHERE owner_id=$1 AND document_id=$2 ORDER BY version DESC LIMIT 50',
      [ownerId, id],
    );
    return result.rows;
  }
  const { data, error } = await supabaseClient!.from('legal_document_versions')
    .select('version,snapshot,created_at').eq('owner_id', ownerId).eq('document_id', id)
    .order('version', { ascending: false }).limit(50);
  if (error) throw error;
  return data || [];
}

export async function logDocumentEvent(ownerId: string, action: string, documentId?: string, metadata: Record<string, unknown> = {}) {
  requireStorage();
  await ensureSupabaseTables();
  const safeMetadata = {
    ...metadata,
    // Deliberately never store prompts, full document text, access tokens, or API keys.
  };
  if (pgPool) {
    await executePgQuery(
      'INSERT INTO public.legal_document_audit_events (owner_id,document_id,action,metadata) VALUES ($1,$2,$3,$4)',
      [ownerId, documentId || null, action, JSON.stringify(safeMetadata)],
    );
    return;
  }
  const { error } = await supabaseClient!.from('legal_document_audit_events').insert({
    owner_id: ownerId, document_id: documentId || null, action, metadata: safeMetadata,
  });
  if (error) throw error;
}

export async function listDocumentAuditEvents(ownerId: string, id?: string): Promise<any[]> {
  requireStorage();
  await ensureSupabaseTables();
  if (pgPool) {
    const result = id
      ? await executePgQuery('SELECT action,metadata,created_at FROM public.legal_document_audit_events WHERE owner_id=$1 AND document_id=$2 ORDER BY created_at DESC LIMIT 100',[ownerId,id])
      : await executePgQuery('SELECT action,metadata,created_at FROM public.legal_document_audit_events WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 100',[ownerId]);
    return result.rows;
  }
  let query = supabaseClient!.from('legal_document_audit_events').select('action,metadata,created_at')
    .eq('owner_id', ownerId).order('created_at', { ascending: false }).limit(100);
  if (id) query = query.eq('document_id', id);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}


export async function listUserCaseDrafts(ownerId: string): Promise<any[]> {
  requireStorage();
  await ensureSupabaseTables();
  if (pgPool) {
    const result = await executePgQuery(
      'SELECT draft_data FROM public.user_case_drafts WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 300',
      [ownerId],
    );
    return result.rows.map((row: any) => row.draft_data);
  }
  const { data, error } = await supabaseClient!.from('user_case_drafts')
    .select('draft_data').eq('owner_id', ownerId).order('updated_at', { ascending: false }).limit(300);
  if (error) throw error;
  return (data || []).map((row: any) => row.draft_data);
}

export async function saveUserCaseDraft(ownerId: string, draft: any): Promise<any> {
  requireStorage();
  await ensureSupabaseTables();
  const now = new Date().toISOString();
  const createdAt = draft.createdAt || now;
  const safeDraft = {
    ...draft,
    id: String(draft.id),
    name: String(draft.name || 'Untitled Draft').slice(0, 180),
    templateId: String(draft.templateId || ''),
    createdAt,
    updatedAt: now,
  };
  if (pgPool) {
    const result = await executePgQuery(
      'INSERT INTO public.user_case_drafts (owner_id,id,name,template_id,draft_data,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (owner_id,id) DO UPDATE SET name=EXCLUDED.name,template_id=EXCLUDED.template_id,draft_data=EXCLUDED.draft_data,updated_at=EXCLUDED.updated_at RETURNING draft_data',
      [ownerId, safeDraft.id, safeDraft.name, safeDraft.templateId, JSON.stringify(safeDraft), createdAt, now],
    );
    return result.rows[0].draft_data;
  }
  const { data, error } = await supabaseClient!.from('user_case_drafts').upsert({
    owner_id: ownerId, id: safeDraft.id, name: safeDraft.name, template_id: safeDraft.templateId,
    draft_data: safeDraft, created_at: createdAt, updated_at: now,
  }, { onConflict: 'owner_id,id' }).select('draft_data').single();
  if (error) throw error;
  return data.draft_data;
}

export async function deleteUserCaseDraft(ownerId: string, id: string): Promise<boolean> {
  requireStorage();
  await ensureSupabaseTables();
  if (pgPool) {
    const result = await executePgQuery('DELETE FROM public.user_case_drafts WHERE owner_id=$1 AND id=$2', [ownerId, id]);
    return (result.rowCount || 0) > 0;
  }
  const { data, error } = await supabaseClient!.from('user_case_drafts').delete()
    .eq('owner_id', ownerId).eq('id', id).select('id');
  if (error) throw error;
  return !!data?.length;
}
