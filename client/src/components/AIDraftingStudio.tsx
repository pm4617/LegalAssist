import React, { useEffect, useState } from 'react';

type Language = 'en' | 'mr' | 'bilingual';
type TemplateOption = { id: string; title: string; titleMr?: string; templateText?: string; language?: Language };

interface Props {
  apiKey?: string;
  onClose: () => void;
  onApply: (content: string, title: string) => void;
  fullScreen?: boolean;
}

export const AIDraftingStudio: React.FC<Props> = ({ apiKey, onClose, onApply, fullScreen = false }) => {
  const documentType = 'Legal Document';
  const language: Language = 'bilingual';
  const jurisdiction = 'Maharashtra, India';
  const [prompt, setPrompt] = useState('');
  const [templateText, setTemplateText] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [templateFileName, setTemplateFileName] = useState('');
  const [templateFileBusy, setTemplateFileBusy] = useState(false);
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [draft, setDraft] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [refineInstruction, setRefineInstruction] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [tokenUsage, setTokenUsage] = useState<{ input: number; output: number; total: number } | null>(null);

  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseAnonKey, setSupabaseAnonKey] = useState('');
  const [authConfigured, setAuthConfigured] = useState(false);
  const [accessToken, setAccessToken] = useState(() => sessionStorage.getItem('legalassist_access_token') || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState('');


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
        setAuthMessage('Signed in. You can now generate and download documents.');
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
    setDraft(''); setPrompt(''); setTemplateText(''); setReviewNotes('');
    setAuthMessage('Signed out.');
  };

  const request = async (action: string, body: Record<string, unknown>, busyKey = action) => {
    setBusy(busyKey);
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
    const facts = await translateFactsToMarathi();
    if (facts === null) return;
    const content = await request('export-direct/docx', {
      prompt: facts,
      documentType,
      language,
      templateText,
      jurisdiction,
      paperSize: 'legal',
      previewOnly: true,
    }, 'create');
    if (content) { setDraft(content); setReviewNotes(''); }
  };

  const refineDraft = async () => {
    const content = await request('refine', { content: draft, instruction: refineInstruction, language });
    if (content) { setDraft(content); setRefineInstruction(''); setReviewNotes(''); }
  };

  const reviewDraft = async () => {
    const content = await request('review', { content: draft, language });
    if (content) setReviewNotes(content);
  };

  const questions = async () => {
    const facts = await translateFactsToMarathi();
    if (facts === null) return;
    const content = await request('questions', { prompt: facts, documentType, language });
    if (content) setDraft(content);
  };

  const translateFactsToMarathi = async (): Promise<string | null> => {
    const facts = prompt.trim();
    if (!facts || !/[A-Za-z]/.test(facts)) return facts;

    const translated = await request('translate', {
      content: facts,
      targetLanguage: 'mr',
    });
    if (!translated) return null;
    setPrompt(translated);
    return translated;
  };

  const selectTemplate = async (id: string) => {
    setTemplateId(id);
    setTemplateFileName('');
    if (!id) { setTemplateText(''); return; }
    try {
      const response = await fetch(`/api/templates/${encodeURIComponent(id)}`);
      const template = await response.json();
      if (!response.ok) throw new Error(template.error || 'Unable to load template.');
      setTemplateText(template.templateText || '');
    } catch (err: any) { setError(err.message); }
  };

  const attachTemplateFile = async (file: File) => {
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (!extension || !['docx', 'pdf'].includes(extension)) {
      setError('Only .docx and .pdf template files are supported.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError('Template file exceeds the 3 MB upload limit.');
      return;
    }

    setTemplateFileBusy(true);
    setError('');
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          resolve(result.includes(',') ? result.split(',')[1] : '');
        };
        reader.onerror = () => reject(reader.error || new Error('Unable to read the template file.'));
        reader.readAsDataURL(file);
      });
      const response = await fetch('/api/ai/draft/template-file', {
        method: 'POST',
        headers: new Headers({
          'Content-Type': 'application/json',
          ...authHeaders(),
        }),
        body: JSON.stringify({
          fileName: file.name,
          base64,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to read the template file.');
      setTemplateId('');
      setTemplateText(data.templateText || '');
      setTemplateFileName(file.name);
    } catch (err: any) {
      setError(err?.message || 'Unable to attach the template file.');
    } finally {
      setTemplateFileBusy(false);
    }
  };

  const exportDirect = async (format: 'docx' | 'pdf') => {
    if (!accessToken) { setError('Sign in before generating a document.'); return; }
    if (!templateText.trim()) {
      setError(`Choose a template or paste a template format before generating the ${format.toUpperCase()}.`);
      return;
    }
    const facts = await translateFactsToMarathi();
    if (facts === null) return;
    setBusy(`export-direct-${format}`);
    setError('');
    try {
      const response = await fetch(`/api/ai/draft/export-direct/${format}`, {
        method: 'POST',
        headers: new Headers({
          'Content-Type': 'application/json',
          ...authHeaders(),
          ...(apiKey ? { 'x-gemini-api-key': apiKey } : {}),
        }),
        body: JSON.stringify({
          prompt: facts,
          documentType,
          language,
          templateText,
          jurisdiction,
          paperSize: 'legal',
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `${format.toUpperCase()} generation failed.`);
      }
      setTokenUsage({
        input: Number(response.headers.get('X-Input-Tokens') || 0),
        output: Number(response.headers.get('X-Output-Tokens') || 0),
        total: Number(response.headers.get('X-Total-Tokens') || 0),
      });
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

  const exportDirectDocx = () => exportDirect('docx');
  const exportDirectPdf = () => exportDirect('pdf');

  const toEditorHtml = (plainText: string) => {
    if (/^<(?:h[1-6]|p|div|table|section|article|hr)\b/i.test(plainText.trim())) {
      return plainText;
    }
    return plainText
      .split(/\r?\n\s*\r?\n/)
      .map(paragraph => paragraph.trim())
      .filter(Boolean)
      .map(paragraph => `<p>${paragraph
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\r?\n/g, '<br />')}</p>`)
      .join('');
  };

  const inputClass = 'w-full min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100';
  const buttonClass = 'min-h-11 rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 transition';

  return (
    <div className={fullScreen
      ? 'fixed inset-0 z-[100] bg-white dark:bg-slate-900 flex items-center justify-center'
      : 'fixed inset-0 z-[100] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6'}>
      <section className={fullScreen
        ? 'w-full h-dvh max-w-none max-h-none overflow-hidden bg-white dark:bg-slate-900 flex flex-col'
        : 'w-full max-w-6xl max-h-[94vh] overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col'}>
        <header className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 sm:py-4 border-b border-slate-200 dark:border-slate-700 shrink-0">
          <div>
            <h2 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white flex items-center gap-2"><span>✦</span> AI Legal Drafting Studio</h2>
            <p className="text-[11px] sm:text-xs text-slate-500">Create, refine, translate and review Indian legal drafts</p>
          </div>
          <button onClick={onClose} className="min-h-11 min-w-11 rounded-lg px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close drafting studio">✕</button>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 min-h-0 flex-1 overflow-y-auto md:overflow-y-hidden">
          <div className="p-4 sm:p-5 space-y-4 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-700 md:overflow-y-auto">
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

            <div className="space-y-2">
              <label className="block text-sm font-semibold">Attach template file (.docx or .pdf)
                <input
                  type="file"
                  accept=".docx,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf"
                  disabled={templateFileBusy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void attachTemplateFile(file);
                    e.target.value = '';
                  }}
                  className={inputClass + ' mt-1'}
                />
              </label>
              {templateFileBusy && <p className="text-xs text-indigo-700 dark:text-indigo-300">Reading template file...</p>}
              {templateFileName && <p className="text-xs text-slate-500">Attached: {templateFileName}</p>}
              <label className="block text-sm font-semibold">Choose an existing LegalAssist template
                <select className={inputClass + ' mt-1'} value={templateId} onChange={e => selectTemplate(e.target.value)}>
                  <option value="">Choose a template...</option>
                  {templates.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </label>
              <label className="block text-sm font-semibold">Template text (editable)
                <textarea className={inputClass + ' mt-1 min-h-24'} value={templateText} onChange={e => setTemplateText(e.target.value)} placeholder="Select a template or paste a prescribed format..." />
              </label>
            </div>

            <label className="block text-sm font-semibold">Case facts and drafting instructions
              <textarea className={inputClass + ' mt-1 min-h-48'} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="Describe the parties, facts, dates, events, relief sought, relevant documents and any special instructions..." />
            </label>
            {busy === 'translate' && <p className="text-xs text-indigo-700 dark:text-indigo-300">Translating case facts to Marathi...</p>}
            {tokenUsage && (
              <div className="rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 px-3 py-2 text-xs text-indigo-900 dark:text-indigo-200">
                <div className="font-semibold mb-1">Last export token usage</div>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <span>Input: <strong>{tokenUsage.input.toLocaleString()}</strong></span>
                  <span>Output: <strong>{tokenUsage.output.toLocaleString()}</strong></span>
                  <span>Total: <strong>{tokenUsage.total.toLocaleString()}</strong></span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button disabled={!!busy || !accessToken || prompt.trim().length < 10 || !templateText.trim()} onClick={createDraft} className={buttonClass + ' w-full bg-indigo-600 text-white hover:bg-indigo-700'}>{busy === 'create' ? 'Generating...' : '✦ Generate document'}</button>
              <button disabled={!!busy || !accessToken || prompt.trim().length < 10 || !templateText.trim()} onClick={exportDirectDocx} className={buttonClass + ' w-full bg-emerald-600 text-white hover:bg-emerald-700'}>{busy === 'export-direct-docx' ? 'Generating DOCX...' : 'Generate & download DOCX'}</button>
              <button disabled={!!busy || !accessToken || prompt.trim().length < 10 || !templateText.trim()} onClick={exportDirectPdf} className={buttonClass + ' w-full bg-rose-600 text-white hover:bg-rose-700'}>{busy === 'export-direct-pdf' ? 'Generating PDF...' : 'Generate & download PDF'}</button>
              <button disabled={!!busy || !accessToken || !prompt.trim()} onClick={questions} className={buttonClass + ' w-full bg-slate-100 dark:bg-slate-800'}>{busy === 'questions' ? 'Preparing...' : 'Identify missing facts'}</button>
            </div>
            {error && <p role="alert" className="text-sm text-rose-600 bg-rose-50 dark:bg-rose-950/40 p-3 rounded-lg">{error}</p>}
          </div>

          <div className="p-4 sm:p-5 flex flex-col min-h-[420px] md:overflow-y-auto">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="font-semibold text-slate-900 dark:text-white">Draft preview</h3>
              <span className="text-xs text-slate-500">{draft.length.toLocaleString()} characters</span>
            </div>
            <div className="flex-1 min-h-[420px] overflow-auto rounded-xl bg-slate-200 dark:bg-slate-950 p-2 sm:p-4">
              {draft ? (
                <div
                  className="document-page paper-legal mx-auto w-[816px] max-w-none"
                  contentEditable
                  suppressContentEditableWarning
                  onInput={(event) => setDraft(event.currentTarget.innerHTML)}
                  dangerouslySetInnerHTML={{ __html: toEditorHtml(draft) }}
                />
              ) : (
                <div className="min-h-[320px] flex items-center justify-center text-sm text-slate-500">
                  Your AI-generated draft will appear here.
                </div>
              )}
            </div>
            {reviewNotes && <div className="mt-3 rounded-lg border border-amber-300 dark:border-amber-700 p-3 max-h-40 overflow-y-auto"><div className="text-xs font-bold mb-1">AI review notes (draft unchanged)</div><pre className="whitespace-pre-wrap text-xs">{reviewNotes}</pre></div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 mt-3">
              <button disabled={!!busy || !accessToken || !draft} onClick={reviewDraft} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>{busy === 'review' ? 'Reviewing...' : 'Review'}</button>
              <button disabled={!!busy || !accessToken || !draft || !refineInstruction.trim()} onClick={refineDraft} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>{busy === 'refine' ? 'Refining...' : 'Refine'}</button>
              <button disabled={!draft.trim()} onClick={() => onApply(toEditorHtml(draft), documentType)} className={buttonClass + ' bg-emerald-600 text-white hover:bg-emerald-700'}>Use this draft</button>
            </div>
            <label className="block text-xs font-semibold mt-3 text-slate-600 dark:text-slate-300">Refinement instruction
              <input className={inputClass + ' mt-1'} value={refineInstruction} onChange={e => setRefineInstruction(e.target.value)} placeholder="e.g. Strengthen the facts section and improve formal language" />
            </label>
            <p className="text-[11px] leading-5 text-amber-700 dark:text-amber-300 mt-3">AI output is a working draft. Verify all facts, statutory provisions, case citations, jurisdictional requirements and filing rules with an advocate before use.</p>
          </div>
        </div>
      </section>
    </div>
  );
};
