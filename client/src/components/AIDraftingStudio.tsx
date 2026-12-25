import React, { useState } from 'react';

type Language = 'en' | 'mr' | 'bilingual';
type Mode = 'blank' | 'template';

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
  const [prompt, setPrompt] = useState('');
  const [templateText, setTemplateText] = useState('');
  const [draft, setDraft] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [refineInstruction, setRefineInstruction] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const request = async (action: string, body: Record<string, unknown>) => {
    setBusy(action);
    setError('');
    try {
      const response = await fetch(`/api/ai/draft/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { 'x-gemini-api-key': apiKey } : {}),
        },
        body: JSON.stringify(body),
      });
      const data = await response.json();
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
    if (content) setDraft(content);
  };

  const refineDraft = async () => {
    const content = await request('refine', { content: draft, instruction: refineInstruction, language });
    if (content) { setDraft(content); setRefineInstruction(''); }
  };

  const translateDraft = async (targetLanguage: 'en' | 'mr') => {
    const content = await request('translate', { content: draft, targetLanguage });
    if (content) setDraft(content);
  };

  const reviewDraft = async () => {
    const content = await request('review', { content: draft, language });
    if (content) setReviewNotes(content);
  };

  const questions = async () => {
    const content = await request('questions', { prompt, documentType, language });
    if (content) setDraft(content);
  };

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
            <div className="flex gap-2">
              <button onClick={() => setMode('blank')} className={`${buttonClass} ${mode === 'blank' ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>Draft from scratch</button>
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

            {mode === 'template' && <label className="block text-sm font-semibold">Paste template / prescribed format
              <textarea className={inputClass + ' mt-1 min-h-24'} value={templateText} onChange={e => setTemplateText(e.target.value)} placeholder="Paste the approved template or document format..." />
            </label>}

            <label className="block text-sm font-semibold">Case facts and drafting instructions
              <textarea className={inputClass + ' mt-1 min-h-48'} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="Describe the parties, facts, dates, events, relief sought, relevant documents and any special instructions..." />
            </label>

            <div className="flex flex-wrap gap-2">
              <button disabled={!!busy || prompt.trim().length < 10} onClick={createDraft} className={buttonClass + ' bg-indigo-600 text-white hover:bg-indigo-700'}>{busy === 'create' ? 'Generating...' : '✦ Generate document'}</button>
              <button disabled={!!busy || !prompt.trim()} onClick={questions} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>{busy === 'questions' ? 'Preparing...' : 'Identify missing facts'}</button>
            </div>
            {error && <p role="alert" className="text-sm text-rose-600 bg-rose-50 dark:bg-rose-950/40 p-3 rounded-lg">{error}</p>}
          </div>

          <div className="p-5 flex flex-col min-h-[420px]">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="font-semibold text-slate-900 dark:text-white">Draft preview</h3>
              <span className="text-xs text-slate-500">{draft.length.toLocaleString()} characters</span>
            </div>
            <textarea className={inputClass + ' flex-1 min-h-[320px] resize-y font-mono text-xs leading-6'} value={draft} onChange={e => setDraft(e.target.value)} placeholder="Your AI-generated draft will appear here. You can edit it before applying it to the LegalAssist document editor." />
            {reviewNotes && <div className="mt-3 rounded-lg border border-amber-300 dark:border-amber-700 p-3 max-h-40 overflow-y-auto"><div className="text-xs font-bold mb-1">AI review notes (draft unchanged)</div><pre className="whitespace-pre-wrap text-xs">{reviewNotes}</pre></div>}\n            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
              <button disabled={!!busy || !draft} onClick={reviewDraft} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>{busy === 'review' ? 'Reviewing...' : 'Review'}</button>
              <button disabled={!!busy || !draft} onClick={() => translateDraft(language === 'mr' ? 'en' : 'mr')} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>Translate</button>
              <button disabled={!!busy || !draft || !refineInstruction.trim()} onClick={refineDraft} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>{busy === 'refine' ? 'Refining...' : 'Refine'}</button>
              <button disabled={!draft.trim()} onClick={() => onApply(draft, documentType)} className={buttonClass + ' bg-emerald-600 text-white hover:bg-emerald-700'}>Use this draft</button>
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
