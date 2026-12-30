import React, { useState, useRef } from 'react';
import {
  X,
  Plus,
  Trash2,
  Edit,
  Copy,
  FileText,
  Search,
  ShieldCheck,
  Tag,
  AlertTriangle,
  CheckCircle,
  Type,
  Download,
  Upload,
  ExternalLink,
  ArrowLeft,
  ChevronRight,
} from 'lucide-react';
import { LegalTemplate, TemplateCategory } from '../types';
import { TemplateEditorModal } from './TemplateEditorModal';

interface TemplateManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  templates: LegalTemplate[];
  onTemplatesChanged: () => void;
  onSelectTemplate: (templateId: string) => void;
}

export const TemplateManagerModal: React.FC<TemplateManagerModalProps> = ({
  isOpen,
  onClose,
  templates,
  onTemplatesChanged,
  onSelectTemplate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedTemplate, setSelectedTemplate] = useState<LegalTemplate | null>(null);
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const authHeaders = (): Record<string, string> => {
    const token = sessionStorage.getItem('legalassist_access_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  // Editor Modal State
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<LegalTemplate | null>(null);

  // Error / Info Message
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  if (!isOpen) return null;

  // Selected preview template default (syncs cleanly when templates list refreshes)
  const activePreview =
    (selectedTemplate && templates.find((t) => t.id === selectedTemplate.id)) ||
    selectedTemplate ||
    templates[0] ||
    null;

  // Filter templates
  const filteredTemplates = templates.filter((t) => {
    const matchesCategory = selectedCategory === 'all' || t.category === selectedCategory;
    const matchesSearch =
      searchQuery === '' ||
      t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.titleMr && t.titleMr.toLowerCase().includes(searchQuery.toLowerCase())) ||
      t.id.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const handleCreateNew = () => {
    setEditingTemplate(null);
    setIsEditorOpen(true);
  };

  const handleExportTemplate = (tmpl: LegalTemplate) => {
    if (!tmpl) return;
    const jsonStr = JSON.stringify(tmpl, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tmpl.id || 'template'}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setActionSuccess(`Exported template "${tmpl.title}" to ${tmpl.id}.json`);
    setTimeout(() => setActionSuccess(null), 4000);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const content = event.target?.result as string;
        const parsed = JSON.parse(content) as Partial<LegalTemplate>;

        if (!parsed.title || (!parsed.templateText && !parsed.fields)) {
          throw new Error('Invalid template JSON file format.');
        }

        // Ensure unique ID for custom import
        let importId = parsed.id || `custom-${Date.now().toString().slice(-6)}`;
        if (templates.some((t) => t.id === importId)) {
          importId = `${importId}-imported-${Date.now().toString().slice(-4)}`;
        }

        const templateToSave: LegalTemplate = {
          id: importId,
          title: parsed.title,
          titleMr: parsed.titleMr,
          category: parsed.category || 'general',
          language: parsed.language || 'mr',
          description: parsed.description || '',
          descriptionMr: parsed.descriptionMr,
          courtApplicable: parsed.courtApplicable ?? true,
          defaultCourt: parsed.defaultCourt || 'मे. दिवाणी न्यायाधीश वरिष्ठ स्तर',
          fields: Array.isArray(parsed.fields) ? parsed.fields : [], // AUTOMATICALLY CREATES FORM INPUT FIELDS
          standardClauses: Array.isArray(parsed.standardClauses) ? parsed.standardClauses : [],
          templateText: parsed.templateText || '',
          templateTextMr: parsed.templateTextMr,
          statutoryRequirements: Array.isArray(parsed.statutoryRequirements) ? parsed.statutoryRequirements : [],
          isBuiltIn: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        // Save imported template to backend API
        const res = await fetch('/api/templates', {
          method: 'POST',
          headers: new Headers({ 'Content-Type': 'application/json', ...authHeaders() }),
          body: JSON.stringify(templateToSave),
        });

        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || 'Failed to save imported template');
        }

        const saved = await res.json();
        setActionSuccess(`Successfully imported "${saved.title}" with ${saved.fields.length} form input fields!`);
        setTimeout(() => setActionSuccess(null), 5000);
        onTemplatesChanged();
        setSelectedTemplate(saved);
      } catch (err: any) {
        setActionError(`Import error: ${err.message}`);
        setTimeout(() => setActionError(null), 5000);
      } finally {
        if (e.target) e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleEdit = (tmpl: LegalTemplate) => {
    if (tmpl.isBuiltIn) {
      setActionError(`"${tmpl.title}" is a built-in template. Use "Clone" to create an editable copy.`);
      setTimeout(() => setActionError(null), 4000);
      return;
    }
    setEditingTemplate(tmpl);
    setIsEditorOpen(true);
  };

  const handleClone = async (tmpl: LegalTemplate) => {
    const newId = `${tmpl.id}-copy-${Date.now().toString().slice(-4)}`;
    const newTitle = `${tmpl.title} (Custom Copy)`;

    try {
      const res = await fetch(`/api/templates/${tmpl.id}/clone`, {
        method: 'POST',
        headers: new Headers({ 'Content-Type': 'application/json', ...authHeaders() }),
        body: JSON.stringify({ newId, newTitle }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to clone template');
      }
      setActionSuccess(`Cloned "${tmpl.title}" as "${newTitle}". You can now edit it.`);
      setTimeout(() => setActionSuccess(null), 4000);
      onTemplatesChanged();
    } catch (err: any) {
      setActionError(err.message);
      setTimeout(() => setActionError(null), 4000);
    }
  };

  const handleRename = async (tmpl: LegalTemplate) => {
    if (tmpl.isBuiltIn) {
      setActionError(`Cannot rename built-in template "${tmpl.title}". Clone it first.`);
      setTimeout(() => setActionError(null), 4000);
      return;
    }

    const newTitle = window.prompt('Enter new title for custom template (English):', tmpl.title);
    if (!newTitle || !newTitle.trim()) return;

    const newTitleMr = window.prompt('Enter new title (Marathi Devanagari):', tmpl.titleMr || tmpl.title);

    try {
      const updated: LegalTemplate = {
        ...tmpl,
        title: newTitle.trim(),
        titleMr: newTitleMr ? newTitleMr.trim() : tmpl.titleMr,
      };

      const res = await fetch(`/api/templates/${tmpl.id}`, {
        method: 'PUT',
        headers: new Headers({ 'Content-Type': 'application/json', ...authHeaders() }),
        body: JSON.stringify(updated),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to rename template');
      }

      const saved = await res.json();
      setActionSuccess(`Renamed template to "${saved.title}".`);
      setTimeout(() => setActionSuccess(null), 4000);
      onTemplatesChanged();
      setSelectedTemplate(saved);
    } catch (err: any) {
      setActionError(err.message);
      setTimeout(() => setActionError(null), 4000);
    }
  };

  const handleDelete = async (tmpl: LegalTemplate) => {
    if (tmpl.isBuiltIn) {
      setActionError(`Cannot delete built-in template "${tmpl.title}".`);
      setTimeout(() => setActionError(null), 4000);
      return;
    }

    if (!window.confirm(`Are you sure you want to delete template "${tmpl.title}"?`)) {
      return;
    }

    try {
      const res = await fetch(`/api/templates/${tmpl.id}`, { method: 'DELETE', headers: new Headers({ ...authHeaders() }) });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to delete template');
      }
      setActionSuccess(`Deleted template "${tmpl.title}".`);
      setTimeout(() => setActionSuccess(null), 4000);
      if (selectedTemplate?.id === tmpl.id) {
        setSelectedTemplate(null);
        setMobileView('list');
      }
      onTemplatesChanged();
    } catch (err: any) {
      setActionError(err.message);
      setTimeout(() => setActionError(null), 4000);
    }
  };

  const handleSaveTemplate = async (templateToSave: LegalTemplate) => {
    const isEdit = !!editingTemplate;
    const url = isEdit ? `/api/templates/${editingTemplate.id}` : '/api/templates';
    const method = isEdit ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: new Headers({ 'Content-Type': 'application/json', ...authHeaders() }),
      body: JSON.stringify(templateToSave),
    });

    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Failed to save template');
    }

    const saved = await res.json();
    setActionSuccess(`${isEdit ? 'Updated' : 'Created'} template "${saved.title}".`);
    setTimeout(() => setActionSuccess(null), 4000);
    onTemplatesChanged();
    setSelectedTemplate(saved);
  };

  const getCategoryLabel = (cat: TemplateCategory) => {
    switch (cat) {
      case 'family':
        return 'Family Court (कौटुंबिक)';
      case 'commercial':
        return 'Commercial (कराराचे)';
      case 'litigation':
        return 'Litigation (दावे)';
      case 'notices':
        return 'Notices (नोटीस)';
      default:
        return 'General / Affidavits (इतर)';
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 lg:p-6">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="template-manager-title"
          className="bg-white dark:bg-slate-900 sm:border border-slate-200 dark:border-slate-800 rounded-none sm:rounded-2xl w-full max-w-6xl h-[100dvh] sm:h-[90vh] sm:max-h-[900px] flex flex-col shadow-2xl overflow-hidden text-slate-900 dark:text-white"
        >
          {/* Header */}
          <div className="px-3.5 sm:px-6 py-3 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 bg-slate-50 dark:bg-slate-900/80 shrink-0">
            <div className="flex items-start justify-between gap-2.5 min-w-0">
              <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="p-2 sm:p-2.5 bg-indigo-50 dark:bg-indigo-600/20 text-indigo-600 dark:text-indigo-400 rounded-xl border border-indigo-200 dark:border-indigo-500/20 shrink-0">
                  <FileText className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="template-manager-title"
                    className="text-sm sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight flex flex-wrap items-center gap-1.5 sm:gap-2 leading-tight"
                  >
                    <span className="truncate">Legal Template Library &amp; Manager</span>
                    <span className="text-[11px] sm:text-xs px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 font-normal whitespace-nowrap shrink-0">
                      {templates.length} Templates
                    </span>
                  </h2>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 hidden sm:block">
                    Manage, create, clone, and edit Marathi &amp; English legal petitions, court applications, and commercial agreements
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Template Manager"
                className="sm:hidden shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
              <input
                type="file"
                ref={fileInputRef}
                accept=".json"
                onChange={handleImportFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 sm:flex-none min-h-[40px] px-3 sm:px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 border border-slate-300 dark:border-slate-700 transition cursor-pointer whitespace-nowrap"
                title="Import Template JSON file (automatically creates Form Input Fields)"
              >
                <Upload className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>Import</span>
                <span className="hidden lg:inline">Template</span>
              </button>
              <button
                type="button"
                onClick={handleCreateNew}
                className="flex-1 sm:flex-none min-h-[40px] px-3 sm:px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 shadow-lg shadow-indigo-600/20 transition whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Create New</span>
                <span className="hidden lg:inline">Template</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Template Manager"
                className="hidden sm:flex shrink-0 min-h-[40px] min-w-[40px] items-center justify-center p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Action Notifications */}
          {actionError && (
            <div role="alert" className="mx-3.5 sm:mx-6 mt-2.5 sm:mt-3 p-2.5 sm:p-3 bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 rounded-xl text-xs flex items-center gap-2 shrink-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="min-w-0 break-words">{actionError}</span>
            </div>
          )}
          {actionSuccess && (
            <div role="status" className="mx-3.5 sm:mx-6 mt-2.5 sm:mt-3 p-2.5 sm:p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 rounded-xl text-xs flex items-center gap-2 shrink-0">
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span className="min-w-0 break-words">{actionSuccess}</span>
            </div>
          )}

          {/* Main Layout: Mobile = List OR Detail with Back button; Tablet/Desktop = Side-by-side Split */}
          <div className="flex-1 flex overflow-hidden min-h-0">
            {/* Left Sidebar List */}
            <div className={`${mobileView === 'list' ? 'flex' : 'hidden'} md:flex w-full md:w-5/12 lg:w-[38%] border-r border-slate-200 dark:border-slate-800 flex-col bg-slate-50/60 dark:bg-slate-950/40 min-h-0 min-w-0`}>
              {/* Search & Category Filter */}
              <div className="p-3 sm:p-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5 sm:space-y-3 shrink-0">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search templates by title or key..."
                    aria-label="Search templates"
                    className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl pl-9 pr-3 py-2 text-slate-900 dark:text-white placeholder-slate-400 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none text-[11px]">
                  {['all', 'family', 'commercial', 'litigation', 'notices', 'general'].map((cat) => (
                    <button
                      type="button"
                      key={cat}
                      onClick={() => setSelectedCategory(cat)}
                      className={`shrink-0 min-h-[32px] px-2.5 py-1 rounded-lg capitalize whitespace-nowrap transition ${
                        selectedCategory === cat
                          ? 'bg-indigo-600 text-white font-medium shadow-sm'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Template Items */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800/60">
                {filteredTemplates.length === 0 ? (
                  <div className="p-8 text-center text-slate-500 text-xs">No templates match your search.</div>
                ) : (
                  filteredTemplates.map((tmpl) => {
                    const isSelected = activePreview?.id === tmpl.id;
                    return (
                      <button
                        type="button"
                        key={tmpl.id}
                        onClick={() => {
                          setSelectedTemplate(tmpl);
                          setMobileView('detail');
                        }}
                        className={`w-full text-left p-3.5 sm:p-4 cursor-pointer transition flex flex-col gap-1.5 sm:gap-2 ${
                          isSelected
                            ? 'md:bg-indigo-50 md:dark:bg-indigo-950/40 md:border-l-4 md:border-indigo-600 md:dark:border-indigo-500 hover:bg-slate-100/70 dark:hover:bg-slate-800/40'
                            : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 w-full">
                          <h4 className="font-semibold text-slate-900 dark:text-white text-xs sm:text-[13px] leading-snug min-w-0 flex-1">{tmpl.title}</h4>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${
                                tmpl.isBuiltIn
                                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700'
                                  : 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                              }`}
                            >
                              {tmpl.isBuiltIn ? 'Built-in' : 'Custom'}
                            </span>
                            <ChevronRight className="w-4 h-4 text-slate-400 md:hidden" aria-hidden="true" />
                          </div>
                        </div>

                        {tmpl.titleMr && <p className="text-[11px] text-indigo-700 dark:text-indigo-300/90 font-serif">{tmpl.titleMr}</p>}

                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5 w-full">
                          <span className="flex items-center gap-1 truncate min-w-0">
                            <Tag className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                            <span className="truncate">{getCategoryLabel(tmpl.category)}</span>
                          </span>
                          <div className="flex items-center gap-1.5 font-mono text-[10px] shrink-0">
                            {tmpl.referencePdf && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-semibold border border-rose-200 dark:border-rose-900/50 flex items-center gap-0.5" title={`Reference PDF: ${tmpl.referencePdf.fileName}`}>
                                <FileText className="w-2.5 h-2.5" /> PDF
                              </span>
                            )}
                            <span className="text-slate-500 whitespace-nowrap">{tmpl.fields.length} fields</span>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Detail Preview (full screen with Back button on mobile; split pane on tablet/desktop) */}
            <div className={`${mobileView === 'detail' ? 'flex' : 'hidden'} md:flex flex-1 flex-col overflow-hidden bg-slate-50 dark:bg-slate-900/60 min-h-0 min-w-0`}>
              {activePreview ? (
                <div className="flex-1 flex flex-col overflow-hidden min-h-0">
                  {/* Top Bar: Mobile Back + Title + Wrapped Action Buttons */}
                  <div className="p-3.5 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 shrink-0">
                    {/* Mobile Back Button */}
                    <button
                      type="button"
                      onClick={() => setMobileView('list')}
                      className="md:hidden inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 -ml-1 rounded-lg text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition"
                    >
                      <ArrowLeft className="w-4 h-4 shrink-0" />
                      <span>Back to Templates</span>
                    </button>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-1.5">
                        <span className="text-[11px] sm:text-xs px-2 sm:px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-mono break-all">
                          ID: {activePreview.id}
                        </span>
                        {activePreview.isBuiltIn ? (
                          <span className="text-[11px] sm:text-xs px-2 sm:px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1 whitespace-nowrap">
                            <ShieldCheck className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" /> System Built-in
                          </span>
                        ) : (
                          <span className="text-[11px] sm:text-xs px-2 sm:px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap">
                            Custom Template
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug break-words">{activePreview.title}</h3>
                      {activePreview.titleMr && <p className="text-xs text-indigo-700 dark:text-indigo-300 font-serif mt-0.5 break-words">{activePreview.titleMr}</p>}
                      {activePreview.referencePdf && (
                        <button
                          type="button"
                          onClick={() => window.open(`/api/templates/${activePreview.id}/pdf`, '_blank')}
                          className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-900/40 text-rose-700 dark:text-rose-300 text-xs font-medium transition cursor-pointer max-w-full"
                          title="Click to view reference court PDF in new tab"
                        >
                          <FileText className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                          <span className="truncate">Reference PDF: {activePreview.referencePdf.fileName}</span>
                          <ExternalLink className="w-3 h-3 text-rose-400 shrink-0" />
                        </button>
                      )}
                    </div>

                    {/* Action Toolbar — cleanly wraps on Mobile, Tablet, and Desktop */}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTemplate(activePreview.id);
                          onClose();
                        }}
                        className="min-h-[38px] px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold shadow-md shadow-indigo-600/20 transition whitespace-nowrap"
                      >
                        Use Template
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExportTemplate(activePreview)}
                        title="Export Template JSON file"
                        className="min-h-[38px] px-2.5 sm:px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 transition whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>Export</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleClone(activePreview)}
                        title="Clone Template"
                        className="min-h-[38px] px-2.5 sm:px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 transition whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5 shrink-0" />
                        <span>Clone</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRename(activePreview)}
                        disabled={activePreview.isBuiltIn}
                        title={activePreview.isBuiltIn ? 'Cannot rename built-in template. Clone it first.' : 'Rename Custom Template'}
                        className="min-h-[38px] px-2.5 sm:px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-300 rounded-xl text-xs inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 transition whitespace-nowrap"
                      >
                        <Type className="w-3.5 h-3.5 shrink-0" />
                        <span>Rename</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleEdit(activePreview)}
                        disabled={activePreview.isBuiltIn}
                        title={activePreview.isBuiltIn ? 'Cannot edit built-in template. Clone it first.' : 'Edit Template'}
                        className="min-h-[38px] px-2.5 sm:px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-300 rounded-xl text-xs inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 transition whitespace-nowrap"
                      >
                        <Edit className="w-3.5 h-3.5 shrink-0" />
                        <span>Edit</span>
                      </button>

                      {!activePreview.isBuiltIn && (
                        <button
                          type="button"
                          onClick={() => handleDelete(activePreview)}
                          title="Delete Template"
                          aria-label="Delete Template"
                          className="min-h-[38px] min-w-[38px] px-2.5 py-1.5 bg-red-50 hover:bg-red-100 dark:bg-red-950/60 dark:hover:bg-red-900/80 text-red-600 dark:text-red-300 rounded-xl text-xs inline-flex items-center justify-center gap-1 transition border border-red-200 dark:border-red-800/40"
                        >
                          <Trash2 className="w-4 h-4 shrink-0" />
                          <span className="sm:hidden">Delete</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Detail Body */}
                  <div className="p-3.5 sm:p-6 overflow-y-auto flex-1 space-y-4 sm:space-y-5 text-xs min-w-0">
                    <div>
                      <h4 className="font-semibold text-slate-800 dark:text-slate-200 mb-1">Description</h4>
                      <p className="text-slate-600 dark:text-slate-400 leading-relaxed break-words">{activePreview.description || 'No description provided.'}</p>
                      {activePreview.descriptionMr && (
                        <p className="text-indigo-700 dark:text-indigo-300/90 mt-1 leading-relaxed break-words">{activePreview.descriptionMr}</p>
                      )}
                    </div>

                    {/* Statutory Requirements */}
                    {activePreview.statutoryRequirements && activePreview.statutoryRequirements.length > 0 && (
                      <div>
                        <h4 className="font-semibold text-slate-800 dark:text-slate-200 mb-2">Statutory Requirements</h4>
                        <div className="space-y-1.5">
                          {activePreview.statutoryRequirements.map((req, idx) => (
                            <div key={idx} className="bg-white dark:bg-slate-950 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 flex items-start gap-2 shadow-sm">
                              <span className="text-emerald-600 dark:text-emerald-400 text-xs font-bold shrink-0">✓</span>
                              <span className="min-w-0 break-words">{req}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Dynamic Fields List */}
                    <div>
                      <h4 className="font-semibold text-slate-800 dark:text-slate-200 mb-2">Form Inputs ({activePreview.fields.length})</h4>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                        {activePreview.fields.map((f, i) => (
                          <div key={i} className="bg-white dark:bg-slate-950 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 font-mono text-[11px] shadow-sm min-w-0">
                            <div className="text-indigo-600 dark:text-indigo-400 font-bold break-all">{'{' + f.key + '}'}</div>
                            <div className="text-slate-800 dark:text-slate-200 font-sans text-xs mt-0.5 font-medium break-words">{f.label} {f.labelMr ? `(${f.labelMr})` : ''}</div>
                            <div className="text-slate-500 text-[10px] mt-1 font-sans capitalize">Type: {f.type} • Group: {f.group || 'general'}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Template Text Preview */}
                    <div>
                      <h4 className="font-semibold text-slate-800 dark:text-slate-200 mb-2">Draft Template Text (Visual Preview)</h4>
                      <div
                        className="bg-white text-slate-900 p-3.5 sm:p-5 rounded-xl border border-slate-300 font-marathi text-xs leading-relaxed max-h-80 overflow-auto shadow-inner break-words"
                        dangerouslySetInnerHTML={{
                          __html: (activePreview.templateText || '')
                            .replace(/&lt;/g, '<')
                            .replace(/&gt;/g, '>')
                            .replace(/&quot;/g, '"')
                            .replace(/&#39;/g, "'")
                            .replace(/&amp;/g, '&')
                            .replace(/<center>([\s\S]*?)<\/center>/gi, '<div style="text-align: center;">$1</div>')
                            .replace(/<p align=["']center["']>([\s\S]*?)<\/p>/gi, '<div style="text-align: center;">$1</div>')
                        }}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-slate-500 text-xs">
                  <p>Select a template to view details</p>
                  <button
                    type="button"
                    onClick={() => setMobileView('list')}
                    className="md:hidden min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                  >
                    Browse Templates
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Template Editor Modal */}
      {isEditorOpen && (
        <div className="relative z-[60]">
          <TemplateEditorModal
            key={editingTemplate ? editingTemplate.id : 'new-template'}
            isOpen={isEditorOpen}
            onClose={() => setIsEditorOpen(false)}
            onSave={handleSaveTemplate}
            initialTemplate={editingTemplate}
            allTemplates={templates}
          />
        </div>
      )}
    </>
  );
};
