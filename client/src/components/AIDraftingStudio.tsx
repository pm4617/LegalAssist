import React, { useEffect, useState } from 'react';

type Language = 'en' | 'mr' | 'bilingual';
type Mode = 'blank' | 'template';
type PrivateDocument = {
  id: string; title: string; document_type: string; language: Language; jurisdiction: string;
  template_id?: string | null; facts?: Record<string, unknown>; content: string; status: string;
  version: number; updated_at: string;
};
type TemplateOption = { id: string; title: string; titleMr?: string; templateText?: string; language?: Language };

interface Props {
  apiKey?: string;
  onClose: () => void;
  onApply: (content: string, title: string) => void;
}

export const AIDraftingStudio: React.FC<Props> = ({ apiKey, onClose, onApply }) => {
  const [mode, setMode] = useState<Mode>('blank');
  const [language, setLanguage] = useState<Language>('en');
  const [documentType, setDocumentType] = useState('Legal Notice');
  const [jurisdiction, setJurisdiction] = useState('India, Maharashtra');
  const [documentStatus, setDocumentStatus] = useState<'draft' | 'review' | 'final'>('draft');
  const [prompt, setPrompt] = useState('');
  const [templateText, setTemplateText] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [draft, setDraft] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [refineInstruction, setRefineInstruction] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseAnonKey, setSupabaseAnonKey] = useState('');
  const [authConfigured, setAuthConfigured] = useState(false);
  const [accessToken, setAccessToken] = useState(() => sessionStorage.getItem('legalassist_access_token') || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState('');

  const [savedDocuments, setSavedDocuments] = useState<PrivateDocument[]>([]);
  const [savedDocumentId, setSavedDocumentId] = useState('');
  const [savedVersion, setSavedVersion] = useState(0);
  const [compareVersionNumber, setCompareVersionNumber] = useState(0);
  const [versions, setVersions] = useState<any[]>([]);
  const [comparison, setComparison] = useState<any>(null);
  const [auditEvents, setAuditEvents] = useState<any[]>([]);

  useEffect(() => {
    fetch('/api/ai/draft/config', { cache: 'no-store', credentials: 'same-origin' }).then(r => {
      if (!r.ok) throw new Error(`Config request failed (${r.status})`);
      return r.json();
    }).then(config => {
      setSupabaseUrl(config.supabaseUrl || '');
      setSupabaseAnonKey(config.supabaseAnonKey || '');
      setAuthConfigured(Boolean(config.authConfigured));
    }).catch(() => setAuthConfigured(false));
    fetch('/api/templates').then(r => r.json()).then(items => {
      if (Array.isArray(items)) setTemplates(items);
    }).catch(() => {});
  }, []);

  const authHeaders = (): Record<string, string> => accessToken ? { Authorization: `Bearer ${accessToken}` } : {};

  const privateRequest = async (url: string, init: RequestInit = {}) => {
    if (!accessToken) throw new Error('Sign in to access your private document library.');
    const response = await fetch(url, {
      ...init,
      headers: (() => {
        const headers = new Headers(init.headers);
        headers.set('Content-Type', 'application/json');
        Object.entries(authHeaders()).forEach(([key, value]) => headers.set(key, value));
        return headers;
      })(),
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      setAccessToken('');
      sessionStorage.removeItem('legalassist_access_token');
      sessionStorage.removeItem('legalassist_user_id');
      window.dispatchEvent(new Event('legalassist-auth-changed'));
      setDraft(''); setPrompt(''); setTemplateText(''); setReviewNotes(''); setSavedDocumentId(''); setSavedVersion(0); setVersions([]); setAuditEvents([]); setComparison(null);
      throw new Error(data.error || 'Your session expired. Please sign in again.');
    }
    if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
    return data;
  };

  const authenticate = async () => {
    setAuthBusy(true);
    setAuthMessage('');
    setError('');
    try {
      if (!authConfigured || !supabaseUrl || !supabaseAnonKey) {
        throw new Error('Supabase Auth is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in the server environment.');
      }
      const endpoint = authMode === 'signup'
        ? `${supabaseUrl}/auth/v1/signup`
        : `${supabaseUrl}/auth/v1/token?grant_type=password`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: ({ 'Content-Type': 'application/json', apikey: supabaseAnonKey } as Record<string, string>),
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || 'Authentication failed.');
      if (!data.access_token) {
        setAuthMessage('Check your email to confirm the account, then sign in.');
      } else {
        setAccessToken(data.access_token);
        sessionStorage.setItem('legalassist_access_token', data.access_token);
        if (data.user?.id) sessionStorage.setItem('legalassist_user_id', data.user.id);
        window.dispatchEvent(new Event('legalassist-auth-changed'));
        setPassword('');
        setAuthMessage('Signed in. Your private document library is available.');
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to authenticate.');
    } finally {
      setAuthBusy(false);
    }
  };

  const signOut = () => {
    setAccessToken('');
    sessionStorage.removeItem('legalassist_access_token');
    sessionStorage.removeItem('legalassist_user_id');
    window.dispatchEvent(new Event('legalassist-auth-changed'));
    setDraft(''); setPrompt(''); setTemplateText(''); setReviewNotes(''); setSavedDocumentId(''); setSavedVersion(0); setVersions([]); setAuditEvents([]); setComparison(null);
    setSavedDocuments([]);
    setSavedDocumentId('');
    setVersions([]);
    setAuditEvents([]);
    setAuthMessage('Signed out.');
  };

  const loadSavedDocuments = async () => {
    try {
      const docs = await privateRequest('/api/ai/draft/documents');
      setSavedDocuments(Array.isArray(docs) ? docs : []);
    } catch (err: any) { setError(err.message); }
  };

  useEffect(() => {
    if (accessToken) loadSavedDocuments();
  }, [accessToken]);

  const request = async (action: string, body: Record<string, unknown>) => {
    setBusy(action);
    setError('');
    try {
      const response = await fetch(`/api/ai/draft/${action}`, {
        method: 'POST',
        headers: new Headers({
          'Content-Type': 'application/json',
          ...authHeaders(),
          ...(apiKey ? { 'x-gemini-api-key': apiKey } : {}),
        }),
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (response.status === 401) {
        setAccessToken('');
        sessionStorage.removeItem('legalassist_access_token');
        sessionStorage.removeItem('legalassist_user_id');
        window.dispatchEvent(new Event('legalassist-auth-changed'));
        setDraft(''); setPrompt(''); setTemplateText(''); setReviewNotes(''); setSavedDocumentId(''); setSavedVersion(0); setVersions([]); setAuditEvents([]); setComparison(null);
      }
      if (!response.ok) throw new Error(data.error || 'AI request failed.');
      return data.content as string;
    } catch (err: any) {
      setError(err?.message || 'Unable to complete the AI request.');
      return '';
    } finally {
      setBusy('');
    }
  };

  const createDraft = async () => {
    const content = await request('create', { prompt, documentType, language, mode, templateText, jurisdiction });
    if (content) { setDraft(content); setReviewNotes(''); setDocumentStatus('draft'); setSavedDocumentId(''); setSavedVersion(0); setCompareVersionNumber(0); }
  };

  const refineDraft = async () => {
    const content = await request('refine', { content: draft, instruction: refineInstruction, language });
    if (content) { setDraft(content); setRefineInstruction(''); setReviewNotes(''); setDocumentStatus('draft'); }
  };

  const translateDraft = async (targetLanguage: 'en' | 'mr') => {
    const content = await request('translate', { content: draft, targetLanguage });
    if (content) { setDraft(content); setReviewNotes(''); setDocumentStatus('draft'); }
  };

  const reviewDraft = async () => {
    const content = await request('review', { content: draft, language });
    if (content) setReviewNotes(content);
  };

  const questions = async () => {
    const content = await request('questions', { prompt, documentType, language });
    if (content) setDraft(content);
  };

  const selectTemplate = async (id: string) => {
    setTemplateId(id);
    if (!id) { setTemplateText(''); return; }
    try {
      const response = await fetch(`/api/templates/${encodeURIComponent(id)}`);
      const template = await response.json();
      if (!response.ok) throw new Error(template.error || 'Unable to load template.');
      setTemplateText(template.templateText || '');
      setDocumentType(template.title || 'Legal document');
      if (template.language) setLanguage(template.language);
    } catch (err: any) { setError(err.message); }
  };

  const saveDocument = async () => {
    if (!accessToken) { setError('Sign in before saving confidential legal documents.'); return; }
    if (!draft.trim()) return;
    setBusy('save');
    setError('');
    try {
      const payload = {
        title: documentType || 'Legal document', documentType, language, jurisdiction,
        templateId: templateId || null, facts: { intakeNotes: prompt }, content: draft, status: documentStatus,
      };
      const saved = await privateRequest(
        savedDocumentId ? `/api/ai/draft/documents/${savedDocumentId}` : '/api/ai/draft/documents',
        { method: savedDocumentId ? 'PUT' : 'POST', body: JSON.stringify(payload) },
      );
      setSavedDocumentId(saved.id);
      setSavedVersion(saved.version);
      setCompareVersionNumber(0);
      await loadSavedDocuments();
      await loadVersions(saved.id);
      await loadAudit(saved.id);
      setAuthMessage(`Saved privately · version ${saved.version}`);
    } catch (err: any) { setError(err.message); }
    finally { setBusy(''); }
  };

  const openSavedDocument = async (id: string) => {
    if (!id) return;
    setBusy('load');
    setError('');
    try {
      const saved = await privateRequest(`/api/ai/draft/documents/${id}`);
      setDraft(saved.content || '');
      setDocumentType(saved.document_type || saved.title || 'Legal document');
      setLanguage(saved.language || 'en');
      setJurisdiction(saved.jurisdiction || 'India');
      setDocumentStatus(saved.status || 'draft');
      setTemplateId(saved.template_id || '');
      setPrompt(String(saved.facts?.intakeNotes || ''));
      setSavedDocumentId(saved.id);
      setSavedVersion(saved.version);
      setCompareVersionNumber(0);
      setReviewNotes('');
      await loadVersions(saved.id);
      await loadAudit(saved.id);
    } catch (err: any) { setError(err.message); }
    finally { setBusy(''); }
  };

  const loadVersions = async (id: string) => {
    if (!accessToken || !id) return;
    try { setVersions(await privateRequest(`/api/ai/draft/documents/${id}/versions`)); }
    catch (err: any) { setError(err.message); }
  };

  const loadAudit = async (id: string) => {
    if (!accessToken || !id) return;
    try { setAuditEvents(await privateRequest(`/api/ai/draft/documents/${id}/audit`)); }
    catch (err: any) { setError(err.message); }
  };

  const compareVersion = async (version: number) => {
    if (!savedDocumentId || !version) return;
    try {
      const result = await privateRequest(`/api/ai/draft/documents/${savedDocumentId}/compare/${version}`);
      setComparison(result);
    } catch (err: any) { setError(err.message); }
  };

  const exportDocument = async (format: 'docx' | 'pdf') => {
    if (!savedDocumentId) { setError('Save the document privately before exporting from the secure library.'); return; }
    setBusy(`export-${format}`);
    try {
      const response = await fetch(`/api/ai/draft/documents/${savedDocumentId}/export/${format}`, {
        method: 'POST',
        headers: new Headers({ 'Content-Type': 'application/json', ...authHeaders() }),
        body: JSON.stringify({ paperSize: 'legal' }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Export failed.');
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${documentType.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Legal_Document'}.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err: any) { setError(err.message); }
    finally { setBusy(''); }
  };

  const exportDirectDocx = async () => {
    if (!accessToken) { setError('Sign in before generating a document.'); return; }
    if (mode === 'template' && !templateText.trim()) {
      setError('Choose a template or paste a template format before generating the DOCX.');
      return;
    }
    setBusy('export-direct-docx');
    setError('');
    try {
      const response = await fetch('/api/ai/draft/export-direct/docx', {
        method: 'POST',
        headers: new Headers({
          'Content-Type': 'application/json',
          ...authHeaders(),
          ...(apiKey ? { 'x-gemini-api-key': apiKey } : {}),
        }),
        body: JSON.stringify({
          prompt,
          documentType,
          language,
          templateText: mode === 'template' ? templateText : '',
          jurisdiction,
          paperSize: 'legal',
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'DOCX generation failed.');
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${documentType.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Legal_Document'}.docx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err: any) { setError(err.message); }
    finally { setBusy(''); }
  };

  const deleteSavedDocument = async () => {
    if (!savedDocumentId || !window.confirm('Delete this saved document and its version history?')) return;
    try {
      await privateRequest(`/api/ai/draft/documents/${savedDocumentId}`, { method: 'DELETE' });
      setDraft(''); setSavedDocumentId(''); setSavedVersion(0); setVersions([]); setAuditEvents([]); setComparison(null);
      await loadSavedDocuments();
    } catch (err: any) { setError(err.message); }
  };

  const toEditorHtml = (plainText: string) => plainText
    .split(/\r?\n\s*\r?\n/)
    .map(paragraph => paragraph.trim())
    .filter(Boolean)
    .map(paragraph => `<p>${paragraph
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\r?\n/g, '<br/>')}</p>`)
    .join('');

  const inputClass = 'w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100';
  const buttonClass = 'rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 transition';

  return (
    <div className="fixed inset-0 z-[100] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
      <section className="w-full max-w-6xl max-h-[94vh] overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col">
        <header className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-700">
          <div>
            <h2 className="font-bold text-lg text-slate-900 dark:text-white flex items-center gap-2"><span>✦</span> AI Legal Drafting Studio</h2>
            <p className="text-xs text-slate-500">Create, refine, translate and review Indian legal drafts</p>
          </div>
          <button onClick={onClose} className="rounded-lg px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close drafting studio">✕</button>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-2 min-h-0 flex-1 overflow-y-auto">
          <div className="p-5 space-y-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-700">
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-semibold">Private document account</div>
                {accessToken ? <button onClick={signOut} className="text-xs underline">Sign out</button> : null}
              </div>
              {accessToken ? (
                <div className="text-xs text-emerald-700 dark:text-emerald-300">Signed in · private library enabled</div>
              ) : (
                <>
                  <div className="flex gap-2">
                    <button onClick={() => setAuthMode('signin')} className={buttonClass + (authMode === 'signin' ? ' bg-indigo-600 text-white' : ' bg-slate-100 dark:bg-slate-800')}>Sign in</button>
                    <button onClick={() => setAuthMode('signup')} className={buttonClass + (authMode === 'signup' ? ' bg-indigo-600 text-white' : ' bg-slate-100 dark:bg-slate-800')}>Create account</button>
                  </div>
                  <input className={inputClass} type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email address" />
                  <input className={inputClass} type="password" autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" />
                  <button disabled={authBusy || !email || password.length < 6 || !authConfigured} onClick={authenticate} className={buttonClass + ' bg-indigo-600 text-white'}>
                    {authBusy ? 'Please wait...' : authMode === 'signin' ? 'Sign in securely' : 'Create account'}
                  </button>
                  {!authConfigured && <p className="text-xs text-amber-700 dark:text-amber-300">Configure SUPABASE_URL and SUPABASE_ANON_KEY to enable sign-in.</p>}
                </>
              )}
              {authMessage && <p className="text-xs text-slate-600 dark:text-slate-300">{authMessage}</p>}
            </div>

            {accessToken && <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              <div className="text-sm font-semibold">Saved legal documents</div>
              <select className={inputClass} value={savedDocumentId} onChange={e => openSavedDocument(e.target.value)}>
                <option value="">Choose a saved document...</option>
                {savedDocuments.map(doc => <option key={doc.id} value={doc.id}>{doc.title} · v{doc.version}</option>)}
              </select>
              <div className="flex flex-wrap gap-2">
                <button onClick={saveDocument} disabled={!!busy || !draft.trim()} className={buttonClass + ' bg-emerald-600 text-white'}>{busy === 'save' ? 'Saving...' : savedDocumentId ? 'Save new version' : 'Save privately'}</button>
                {savedDocumentId && <button onClick={deleteSavedDocument} disabled={!!busy} className={buttonClass + ' bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'}>Delete</button>}
              </div>
              {savedVersion > 0 && <p className="text-xs text-slate-500">Current saved version: {savedVersion}</p>}
              {savedDocumentId && versions.length > 0 && <div className="flex gap-2">
                <select className={inputClass} defaultValue="" onChange={e => setCompareVersionNumber(Number(e.target.value))}>
                  <option value="" disabled>Compare with version...</option>
                  {versions.map(v => <option key={v.version} value={v.version}>Version {v.version}</option>)}
                </select>
                <button onClick={() => compareVersion(compareVersionNumber)} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>Compare</button>
              </div>}
              {comparison && <div className="text-xs border rounded-lg p-2 max-h-48 overflow-auto dark:border-slate-700">
                <div className="font-semibold mb-2">Version {comparison.previous.version} → current {comparison.current.version} · {comparison.changes?.length || 0} changed lines</div>
                {(comparison.changes || []).slice(0, 60).map((change: any) => <div key={change.line} className="mb-2 border-b border-slate-100 dark:border-slate-800 pb-1">
                  <div className="text-slate-500">Line {change.line}</div>
                  {change.before && <div className="text-rose-700 dark:text-rose-300 whitespace-pre-wrap">− {change.before}</div>}
                  {change.after && <div className="text-emerald-700 dark:text-emerald-300 whitespace-pre-wrap">+ {change.after}</div>}
                </div>)}
              </div>}
              {auditEvents.length > 0 && <details className="text-xs"><summary className="cursor-pointer">Audit activity ({auditEvents.length})</summary><ul className="mt-2 space-y-1">{auditEvents.map((e, i) => <li key={i}>{e.action} · {new Date(e.created_at).toLocaleString()}</li>)}</ul></details>}
            </div>}

            <div className="flex gap-2">
              <button onClick={() => { setMode('blank'); setTemplateId(''); setTemplateText(''); }} className={`${buttonClass} ${mode === 'blank' ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>Draft from scratch</button>
              <button onClick={() => setMode('template')} className={`${buttonClass} ${mode === 'template' ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>Use template</button>
            </div>

            <label className="block text-sm font-semibold">Document type
              <select className={inputClass + ' mt-1'} value={documentType} onChange={e => setDocumentType(e.target.value)}>
                {['Legal Notice','Civil Petition','Affidavit','Bail Application','Family Court Petition','Commercial Agreement','Written Statement','Application','Other'].map(x => <option key={x}>{x}</option>)}
              </select>
            </label>

            <label className="block text-sm font-semibold">Drafting language
              <select className={inputClass + ' mt-1'} value={language} onChange={e => setLanguage(e.target.value as Language)}>
                <option value="en">English</option><option value="mr">Marathi (मराठी)</option><option value="bilingual">English + Marathi</option>
              </select>
            </label>

            <label className="block text-sm font-semibold">Jurisdiction
              <input className={inputClass + ' mt-1'} value={jurisdiction} onChange={e => setJurisdiction(e.target.value)} />
            </label>
            <label className="block text-sm font-semibold">Document status
              <select className={inputClass + ' mt-1'} value={documentStatus} onChange={e => { const next = e.target.value as 'draft' | 'review' | 'final'; if (next === 'final' && !window.confirm('Confirm that an advocate has independently reviewed and approved this document?')) return; setDocumentStatus(next); }}>
                <option value="draft">Draft</option><option value="review">Ready for advocate review</option><option value="final">Approved final</option>
              </select>
            </label>

            {mode === 'template' && <div className="space-y-2">
              <label className="block text-sm font-semibold">Choose an existing LegalAssist template
                <select className={inputClass + ' mt-1'} value={templateId} onChange={e => selectTemplate(e.target.value)}>
                  <option value="">Choose a template...</option>
                  {templates.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </label>
              <label className="block text-sm font-semibold">Template text (editable)
                <textarea className={inputClass + ' mt-1 min-h-24'} value={templateText} onChange={e => setTemplateText(e.target.value)} placeholder="Select a template or paste a prescribed format..." />
              </label>
            </div>}

            <label className="block text-sm font-semibold">Case facts and drafting instructions
              <textarea className={inputClass + ' mt-1 min-h-48'} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="Describe the parties, facts, dates, events, relief sought, relevant documents and any special instructions..." />
            </label>

            <div className="flex flex-wrap gap-2">
              <button disabled={!!busy || !accessToken || prompt.trim().length < 10} onClick={createDraft} className={buttonClass + ' bg-indigo-600 text-white hover:bg-indigo-700'}>{busy === 'create' ? 'Generating...' : '✦ Generate document'}</button>
              <button disabled={!!busy || !accessToken || prompt.trim().length < 10} onClick={exportDirectDocx} className={buttonClass + ' bg-emerald-600 text-white hover:bg-emerald-700'}>{busy === 'export-direct-docx' ? 'Generating DOCX...' : 'Generate & download DOCX'}</button>
              <button disabled={!!busy || !accessToken || !prompt.trim()} onClick={questions} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>{busy === 'questions' ? 'Preparing...' : 'Identify missing facts'}</button>
            </div>
            {error && <p role="alert" className="text-sm text-rose-600 bg-rose-50 dark:bg-rose-950/40 p-3 rounded-lg">{error}</p>}
          </div>

          <div className="p-5 flex flex-col min-h-[420px]">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="font-semibold text-slate-900 dark:text-white">Draft preview</h3>
              <span className="text-xs text-slate-500">{draft.length.toLocaleString()} characters</span>
            </div>
            <textarea className={inputClass + ' flex-1 min-h-[320px] resize-y font-mono text-xs leading-6'} value={draft} onChange={e => setDraft(e.target.value)} placeholder="Your AI-generated draft will appear here. You can edit it before applying it to the LegalAssist document editor." />
            {reviewNotes && <div className="mt-3 rounded-lg border border-amber-300 dark:border-amber-700 p-3 max-h-40 overflow-y-auto"><div className="text-xs font-bold mb-1">AI review notes (draft unchanged)</div><pre className="whitespace-pre-wrap text-xs">{reviewNotes}</pre></div>}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
              <button disabled={!!busy || !accessToken || !draft} onClick={reviewDraft} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>{busy === 'review' ? 'Reviewing...' : 'Review'}</button>
              <button disabled={!!busy || !accessToken || !draft} onClick={() => translateDraft(language === 'mr' ? 'en' : 'mr')} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>Translate</button>
              <button disabled={!!busy || !accessToken || !draft || !refineInstruction.trim()} onClick={refineDraft} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>{busy === 'refine' ? 'Refining...' : 'Refine'}</button>
              <button disabled={!draft.trim()} onClick={() => onApply(toEditorHtml(draft), documentType)} className={buttonClass + ' bg-emerald-600 text-white hover:bg-emerald-700'}>Use this draft</button>
            </div>
            <label className="block text-xs font-semibold mt-3 text-slate-600 dark:text-slate-300">Refinement instruction
              <input className={inputClass + ' mt-1'} value={refineInstruction} onChange={e => setRefineInstruction(e.target.value)} placeholder="e.g. Strengthen the facts section and improve formal language" />
            </label>
            {savedDocumentId && <div className="flex gap-2 mt-3"><button onClick={() => exportDocument('docx')} disabled={!!busy} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>{busy === 'export-docx' ? 'Exporting...' : 'Export DOCX'}</button><button onClick={() => exportDocument('pdf')} disabled={!!busy} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>{busy === 'export-pdf' ? 'Exporting...' : 'Export PDF'}</button></div>}
            <p className="text-[11px] leading-5 text-amber-700 dark:text-amber-300 mt-3">AI output is a working draft. Verify all facts, statutory provisions, case citations, jurisdictional requirements and filing rules with an advocate before use.</p>
          </div>
        </div>
      </section>
    </div>
  );
};
