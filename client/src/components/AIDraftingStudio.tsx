import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Upload,
  X,
} from 'lucide-react';
import { LegalTemplate } from '../types';
import { TemplateEditorModal } from './TemplateEditorModal';

type Language = 'en' | 'mr' | 'bilingual';
type TemplateOption = LegalTemplate;

type AttachedFileKind = 'image' | 'pdf' | 'docx' | 'text';
type AttachedFileStatus = 'reading' | 'ready' | 'error';

type AttachedFile = {
  id: string;
  fileName: string;
  mimeType: string;
  kind: AttachedFileKind;
  sizeBytes: number;
  base64?: string;
  extractedText?: string;
  previewUrl?: string;
  status: AttachedFileStatus;
  statusNote?: string;
  error?: string;
};

type AttachmentPayload = {
  fileName: string;
  mimeType: string;
  base64?: string;
  extractedText?: string;
};

const MAX_ATTACHMENT_COUNT = 6;
const MAX_SINGLE_FILE_BYTES = 3 * 1024 * 1024;
const MAX_TOTAL_INLINE_BYTES = 3 * 1024 * 1024;
const IMAGE_COMPRESS_THRESHOLD_BYTES = 700 * 1024;
const MAX_IMAGE_DIMENSION = 2048;

const TEXT_EXTENSIONS = new Set(['txt', 'md', 'csv', 'json', 'log', 'xml', 'html', 'htm', 'rtf']);
const NATIVE_IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};
const CONVERTIBLE_IMAGE_EXTS = new Set(['gif', 'bmp']);

const ACCEPTED_ATTACHMENT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/heic',
  'image/heif',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/html',
  'text/xml',
  'application/json',
  'application/rtf',
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.heic', '.heif',
  '.pdf', '.docx', '.txt', '.md', '.csv', '.json', '.rtf', '.xml', '.html', '.htm', '.log',
].join(',');

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileExtension(name: string): string {
  const parts = name.toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() || '' : '';
}

function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : '');
    };
    reader.onerror = () => reject(reader.error || new Error('Unable to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Unable to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return file.text().then((text) => text.replace(/^\uFEFF/, '').trim());
}

function optimizeImageForAi(file: File, targetMime: string): Promise<{ base64: string; mimeType: string; sizeBytes: number; previewUrl: string; compressed: boolean }> {
  const needsConversion = targetMime === 'image/gif' || targetMime === 'image/bmp';
  const shouldOptimize = needsConversion || file.size > IMAGE_COMPRESS_THRESHOLD_BYTES;

  if (!shouldOptimize || targetMime === 'image/heic' || targetMime === 'image/heif') {
    return readFileAsDataUrl(file).then((dataUrl) => ({
      base64: dataUrl.includes(',') ? dataUrl.split(',')[1] : '',
      mimeType: targetMime,
      sizeBytes: file.size,
      previewUrl: targetMime === 'image/heic' || targetMime === 'image/heif' ? '' : dataUrl,
      compressed: false,
    }));
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Unable to process image in this browser.'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const outMime = 'image/jpeg';
      const dataUrl = canvas.toDataURL(outMime, 0.84);
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      const approxBytes = Math.round((base64.length * 3) / 4);
      if (!needsConversion && approxBytes >= file.size) {
        readFileAsDataUrl(file).then((origUrl) => resolve({
          base64: origUrl.includes(',') ? origUrl.split(',')[1] : '',
          mimeType: targetMime,
          sizeBytes: file.size,
          previewUrl: origUrl,
          compressed: false,
        })).catch(reject);
        return;
      }
      resolve({
        base64,
        mimeType: outMime,
        sizeBytes: approxBytes,
        previewUrl: dataUrl,
        compressed: true,
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      if (needsConversion) {
        reject(new Error(`Unable to convert image "${file.name}". Please upload PNG, JPG, or WEBP.`));
        return;
      }
      readFileAsDataUrl(file).then((dataUrl) => resolve({
        base64: dataUrl.includes(',') ? dataUrl.split(',')[1] : '',
        mimeType: targetMime,
        sizeBytes: file.size,
        previewUrl: dataUrl,
        compressed: false,
      })).catch(reject);
    };
    img.src = objectUrl;
  });
}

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
  const [attachments, setAttachments] = useState<AttachedFile[]>([]);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [attachmentStatus, setAttachmentStatus] = useState('');
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [editingTemplate, setEditingTemplate] = useState<LegalTemplate | null>(null);
  const [isTemplateEditorOpen, setIsTemplateEditorOpen] = useState(false);
  const [editTemplateBusy, setEditTemplateBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [refineInstruction, setRefineInstruction] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [tokenUsage, setTokenUsage] = useState<{ input: number; output: number; total: number } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const templateInputId = useId();
  const templateSelectId = useId();
  const templateTextId = useId();
  const promptInputId = useId();
  const attachmentInputId = useId();
  const attachmentHelpId = useId();
  const refineInputId = useId();

  const loadTemplates = () => {
    return fetch('/api/templates').then(r => r.json()).then(items => {
      if (Array.isArray(items)) setTemplates(items);
    }).catch(() => {});
  };

  useEffect(() => {
    void loadTemplates();
  }, []);

  const readyAttachments = useMemo(
    () => attachments.filter((item) => item.status === 'ready'),
    [attachments],
  );
  const hasReadingAttachments = useMemo(
    () => attachments.some((item) => item.status === 'reading'),
    [attachments],
  );
  const totalInlineBytes = useMemo(
    () => attachments.reduce((sum, item) => (
      item.status !== 'error' && item.base64 && (item.kind === 'image' || item.kind === 'pdf')
        ? sum + item.sizeBytes
        : sum
    ), 0),
    [attachments],
  );

  const buildAttachmentPayloads = (): AttachmentPayload[] => readyAttachments.map((item) => ({
    fileName: item.fileName,
    mimeType: item.mimeType,
    ...(item.kind === 'image' || item.kind === 'pdf'
      ? (item.base64 ? { base64: item.base64 } : {})
      : {}),
    ...(item.extractedText ? { extractedText: item.extractedText } : {}),
  }));

  const formatHttpError = async (response: Response, fallback: string): Promise<string> => {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await response.json().catch(() => ({}));
      if (data?.error) return String(data.error);
    } else if (response.status === 504 || response.status === 502 || response.status === 408) {
      return `The server timed out (HTTP ${response.status}). Try again or use a smaller template / fewer attached files.`;
    }
    return `${fallback} (HTTP ${response.status})`;
  };

  const request = async (action: string, body: Record<string, unknown>, busyKey = action) => {
    setBusy(busyKey);
    setError('');
    try {
      const response = await fetch(`/api/ai/draft/${action}`, {
        method: 'POST',
        headers: new Headers({
          'Content-Type': 'application/json',
          ...(apiKey ? { 'x-gemini-api-key': apiKey } : {}),
        }),
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        throw new Error(await formatHttpError(response, 'AI request failed.'));
      }
      const data = await response.json();
      if (data?.usage) {
        setTokenUsage({
          input: Number(data.usage.inputTokens || 0),
          output: Number(data.usage.outputTokens || 0),
          total: Number(data.usage.totalTokens || 0),
        });
      }
      return data.content as string;
    } catch (err: any) {
      setError(err?.message || 'Unable to complete the AI request.');
      return '';
    } finally {
      setBusy('');
    }
  };

  const createDraft = async () => {
    const content = await request('export-direct/docx', {
      prompt: prompt.trim(),
      documentType,
      language,
      templateText,
      jurisdiction,
      paperSize: 'legal',
      previewOnly: true,
      attachments: buildAttachmentPayloads(),
    }, 'create');
    if (content) { setDraft(content); setReviewNotes(''); }
  };

  const refineDraft = async () => {
    const content = await request('refine', {
      content: draft,
      instruction: refineInstruction,
      language,
      attachments: buildAttachmentPayloads(),
    });
    if (content) { setDraft(content); setRefineInstruction(''); setReviewNotes(''); }
  };

  const reviewDraft = async () => {
    const content = await request('review', {
      content: draft,
      language,
      attachments: buildAttachmentPayloads(),
    });
    if (content) setReviewNotes(content);
  };

  const questions = async () => {
    const content = await request('questions', {
      prompt: prompt.trim(),
      documentType,
      language,
      attachments: buildAttachmentPayloads(),
    });
    if (content) setDraft(content);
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

  const openEditTemplate = async () => {
    if (!templateId) {
      setError('Select an existing template from the dropdown first to edit it.');
      return;
    }
    setEditTemplateBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/templates/${encodeURIComponent(templateId)}`);
      const template = await response.json();
      if (!response.ok) throw new Error(template.error || 'Unable to load template for editing.');
      setEditingTemplate(template as LegalTemplate);
      setIsTemplateEditorOpen(true);
    } catch (err: any) {
      setError(err?.message || 'Unable to open template editor.');
    } finally {
      setEditTemplateBusy(false);
    }
  };

  const handleSaveEditedTemplate = async (updated: LegalTemplate) => {
    const isBuiltInSource = Boolean(editingTemplate?.isBuiltIn);
    let url = `/api/templates/${encodeURIComponent(updated.id)}`;
    let method: 'PUT' | 'POST' = 'PUT';
    let payload: LegalTemplate = updated;

    if (isBuiltInSource) {
      const suffix = Date.now().toString().slice(-4);
      const safeBase = updated.id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48) || 'template';
      payload = {
        ...updated,
        id: `${safeBase}-copy-${suffix}`,
        title: updated.title.includes('(Copy)') ? updated.title : `${updated.title} (Copy)`,
        isBuiltIn: false,
      };
      url = '/api/templates';
      method = 'POST';
    }

    const response = await fetch(url, {
      method,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    const saved = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(saved.error || 'Failed to save template.');
    }
    await loadTemplates();
    setTemplateId(saved.id || payload.id);
    setTemplateText(saved.templateText ?? payload.templateText ?? '');
    setTemplateFileName('');
    setIsTemplateEditorOpen(false);
    setEditingTemplate(null);
  };

  const attachTemplateFile = async (file: File) => {
    const extension = getFileExtension(file.name);
    if (!extension || !['docx', 'pdf'].includes(extension)) {
      setError('Only .docx and .pdf template files are supported.');
      return;
    }
    if (file.size > MAX_SINGLE_FILE_BYTES) {
      setError('Template file exceeds the 3 MB upload limit.');
      return;
    }

    setTemplateFileBusy(true);
    setError('');
    try {
      const base64 = await readFileAsBase64(file);
      const response = await fetch('/api/ai/draft/template-file', {
        method: 'POST',
        headers: new Headers({
          'Content-Type': 'application/json',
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

  const updateAttachment = (id: string, patch: Partial<AttachedFile>) => {
    setAttachments((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => {
      const target = prev.find((item) => item.id === id);
      const next = prev.filter((item) => item.id !== id);
      if (target) setAttachmentStatus(`Removed ${target.fileName}. ${next.length} file${next.length === 1 ? '' : 's'} attached.`);
      return next;
    });
  };

  const insertExtractedText = (item: AttachedFile) => {
    if (!item.extractedText) return;
    setPrompt((current) => {
      const trimmed = current.trim();
      const block = `[From ${item.fileName}]\n${item.extractedText}`;
      return trimmed ? `${trimmed}\n\n${block}` : block;
    });
    setAttachmentStatus(`Inserted text from ${item.fileName} into case facts.`);
  };

  const attachFactFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    setError('');
    const activeCount = attachments.length;
    if (activeCount >= MAX_ATTACHMENT_COUNT) {
      setError(`You can attach up to ${MAX_ATTACHMENT_COUNT} files at a time. Remove an existing file first.`);
      return;
    }

    const allowedSlots = MAX_ATTACHMENT_COUNT - activeCount;
    const filesToProcess = incoming.slice(0, allowedSlots);
    if (incoming.length > allowedSlots) {
      setError(`Only ${allowedSlots} more file${allowedSlots === 1 ? '' : 's'} can be attached (maximum ${MAX_ATTACHMENT_COUNT} total).`);
    }

    let runningInlineBytes = totalInlineBytes;

    for (const file of filesToProcess) {
      const ext = getFileExtension(file.name);
      const mimeLower = (file.type || '').toLowerCase().split(';')[0];

      if (ext === 'doc') {
        setError(`Legacy .doc file "${file.name}" is not supported. Save it as .docx or .pdf and try again.`);
        continue;
      }

      const isImage = ext in NATIVE_IMAGE_MIME_BY_EXT
        || CONVERTIBLE_IMAGE_EXTS.has(ext)
        || mimeLower.startsWith('image/');
      const isPdf = ext === 'pdf' || mimeLower === 'application/pdf';
      const isDocx = ext === 'docx' || mimeLower === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      const isText = TEXT_EXTENSIONS.has(ext) || mimeLower.startsWith('text/') || mimeLower === 'application/json' || mimeLower === 'application/xml';

      if (!isImage && !isPdf && !isDocx && !isText) {
        setError(`Unsupported file "${file.name}". Attach images, PDF, Word (.docx), or text files (.txt, .md, .csv, .json, .rtf, .html, .xml).`);
        continue;
      }

      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const kind: AttachedFileKind = isImage ? 'image' : isPdf ? 'pdf' : isDocx ? 'docx' : 'text';

      if (!isImage && file.size > MAX_SINGLE_FILE_BYTES) {
        setError(`"${file.name}" exceeds the 3 MB upload limit.`);
        continue;
      }

      setAttachments((prev) => [
        ...prev,
        {
          id,
          fileName: file.name,
          mimeType: file.type || (isPdf ? 'application/pdf' : 'application/octet-stream'),
          kind,
          sizeBytes: file.size,
          status: 'reading',
          statusNote: isImage ? 'Preparing image...' : 'Reading file...',
        },
      ]);
      setAttachmentStatus(`Processing ${file.name}...`);

      try {
        if (isImage) {
          const initialMime = NATIVE_IMAGE_MIME_BY_EXT[ext]
            || (mimeLower === 'image/jpg' ? 'image/jpeg' : mimeLower)
            || 'image/jpeg';
          const optimized = await optimizeImageForAi(file, initialMime);
          if (optimized.sizeBytes > MAX_SINGLE_FILE_BYTES) {
            throw new Error(`Image "${file.name}" is still over 3 MB after optimization.`);
          }
          if (runningInlineBytes + optimized.sizeBytes > MAX_TOTAL_INLINE_BYTES) {
            throw new Error(`Adding "${file.name}" would exceed the 3 MB combined image/PDF limit. Remove another file or upload a smaller copy.`);
          }
          runningInlineBytes += optimized.sizeBytes;
          updateAttachment(id, {
            mimeType: optimized.mimeType,
            sizeBytes: optimized.sizeBytes,
            base64: optimized.base64,
            previewUrl: optimized.previewUrl || undefined,
            status: 'ready',
            statusNote: optimized.compressed ? 'Optimized · Sent to AI as image' : 'Sent to AI as image',
          });
          setAttachmentStatus(`${file.name} attached and ready for AI.`);
          continue;
        }

        if (isPdf) {
          if (runningInlineBytes + file.size > MAX_TOTAL_INLINE_BYTES) {
            throw new Error(`Adding "${file.name}" would exceed the 3 MB combined image/PDF limit. Remove another file or upload a smaller PDF.`);
          }
          const base64 = await readFileAsBase64(file);
          runningInlineBytes += file.size;
          let extractedText = '';
          try {
            const response = await fetch('/api/ai/draft/facts-file', {
              method: 'POST',
              headers: new Headers({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ fileName: file.name, mimeType: 'application/pdf', base64 }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
              if (data.code === 'INVALID_PDF') throw new Error(data.error);
            } else {
              extractedText = String(data.factsText || '').trim();
            }
          } catch (pdfErr: any) {
            if (/valid PDF/i.test(pdfErr?.message || '')) throw pdfErr;
          }
          updateAttachment(id, {
            mimeType: 'application/pdf',
            base64,
            extractedText: extractedText || undefined,
            status: 'ready',
            statusNote: extractedText
              ? `PDF · AI reads pages + ${extractedText.length.toLocaleString()} chars`
              : 'Scanned PDF · AI will read pages directly',
          });
          setAttachmentStatus(`${file.name} attached and ready for AI.`);
          continue;
        }

        if (isDocx) {
          const base64 = await readFileAsBase64(file);
          const response = await fetch('/api/ai/draft/facts-file', {
            method: 'POST',
            headers: new Headers({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ fileName: file.name, mimeType: file.type, base64 }),
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error || `Unable to read "${file.name}".`);
          const extractedText = String(data.factsText || '').trim();
          if (!extractedText) throw new Error(`No readable text was found in "${file.name}".`);
          updateAttachment(id, {
            mimeType: data.mimeType || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            extractedText,
            status: 'ready',
            statusNote: `Word text extracted · ${extractedText.length.toLocaleString()} chars`,
          });
          setAttachmentStatus(`${file.name} read and ready for AI.`);
          continue;
        }

        const extractedText = await readFileAsText(file);
        if (!extractedText) throw new Error(`No readable text was found in "${file.name}".`);
        updateAttachment(id, {
          mimeType: file.type || 'text/plain',
          extractedText,
          status: 'ready',
          statusNote: `Text ready · ${extractedText.length.toLocaleString()} chars`,
        });
        setAttachmentStatus(`${file.name} read and ready for AI.`);
      } catch (err: any) {
        updateAttachment(id, {
          status: 'error',
          error: err?.message || `Unable to attach "${file.name}".`,
          statusNote: undefined,
        });
        setError(err?.message || `Unable to attach "${file.name}".`);
      }
    }
  };

  const handleDropFiles = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFiles(false);
    if (e.dataTransfer.files?.length) {
      void attachFactFiles(e.dataTransfer.files);
    }
  };

  const downloadDraftFile = async (format: 'docx' | 'pdf', contentToExport: string, busyKey = `export-preview-${format}`) => {
    if (!contentToExport.trim()) {
      setError(`Generate a draft before exporting to ${format.toUpperCase()}.`);
      return;
    }
    setBusy(busyKey);
    setError('');
    try {
      const response = await fetch(`/api/ai/draft/export-preview/${format}`, {
        method: 'POST',
        headers: new Headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: documentType,
          content: contentToExport,
          language,
          paperSize: 'legal',
        }),
      });
      if (!response.ok) {
        throw new Error(await formatHttpError(response, `${format.toUpperCase()} export failed.`));
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${documentType.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Legal_Document'}.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err: any) {
      setError(err?.message || `${format.toUpperCase()} export failed.`);
    } finally {
      setBusy('');
    }
  };

  const exportDirect = async (format: 'docx' | 'pdf') => {
    if (!templateText.trim()) {
      setError(`Choose a template or paste a template format before generating the ${format.toUpperCase()}.`);
      return;
    }
    const busyKey = `export-direct-${format}`;
    setBusy(busyKey);
    setError('');
    try {
      // Step 1: Generate draft JSON in its own serverless call (saves timeout budget & shows preview).
      const genResponse = await fetch(`/api/ai/draft/export-direct/${format}`, {
        method: 'POST',
        headers: new Headers({
          'Content-Type': 'application/json',
          ...(apiKey ? { 'x-gemini-api-key': apiKey } : {}),
        }),
        body: JSON.stringify({
          prompt: prompt.trim(),
          documentType,
          language,
          templateText,
          jurisdiction,
          paperSize: 'legal',
          previewOnly: true,
          attachments: buildAttachmentPayloads(),
        }),
      });
      if (!genResponse.ok) {
        throw new Error(await formatHttpError(genResponse, `${format.toUpperCase()} generation failed.`));
      }
      const genData = await genResponse.json();
      const generatedContent = String(genData?.content || '').trim();
      if (!generatedContent) {
        throw new Error('The AI returned an empty draft.');
      }
      if (genData?.usage) {
        setTokenUsage({
          input: Number(genData.usage.inputTokens || 0),
          output: Number(genData.usage.outputTokens || 0),
          total: Number(genData.usage.totalTokens || 0),
        });
      }
      setDraft(generatedContent);
      setReviewNotes('');

      // Step 2: Convert the generated draft HTML to DOCX/PDF in a fast non-AI request.
      await downloadDraftFile(format, generatedContent, busyKey);
    } catch (err: any) {
      setError(err?.message || `${format.toUpperCase()} generation failed.`);
      setBusy('');
    }
  };

  const exportDirectDocx = () => exportDirect('docx');
  const exportDirectPdf = () => exportDirect('pdf');
  const exportPreviewDocx = () => downloadDraftFile('docx', draft);
  const exportPreviewPdf = () => downloadDraftFile('pdf', draft);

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

  const canDraft = Boolean(templateText.trim()) && (prompt.trim().length >= 10 || readyAttachments.length > 0);
  const canAskQuestions = Boolean(prompt.trim() || readyAttachments.length > 0);

  const inputClass = 'w-full min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';
  const buttonClass = 'min-h-11 rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';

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
          <button type="button" onClick={onClose} className="min-h-11 min-w-11 rounded-lg px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-indigo-600" aria-label="Close drafting studio">✕</button>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 min-h-0 flex-1 overflow-y-auto md:overflow-y-hidden">
          <div className="p-4 sm:p-5 space-y-4 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-700 md:overflow-y-auto">
            <div className="space-y-2">
              <div>
                <label htmlFor={templateInputId} className="block text-sm font-semibold mb-1">Attach template file (.docx or .pdf)</label>
                <input
                  id={templateInputId}
                  type="file"
                  accept=".docx,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf"
                  disabled={templateFileBusy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void attachTemplateFile(file);
                    e.target.value = '';
                  }}
                  className={inputClass}
                />
              </div>
              {templateFileBusy && <p className="text-xs text-indigo-700 dark:text-indigo-300" role="status">Reading template file...</p>}
              {templateFileName && <p className="text-xs text-slate-500">Attached template: {templateFileName}</p>}
              <div>
                <label htmlFor={templateSelectId} className="block text-sm font-semibold mb-1">Choose an existing LegalAssist template</label>
                <div className="flex items-center gap-2">
                  <select id={templateSelectId} className={inputClass + ' flex-1 min-w-0'} value={templateId} onChange={e => selectTemplate(e.target.value)}>
                    <option value="">Choose a template...</option>
                    {templates.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
                  </select>
                  <button
                    type="button"
                    disabled={!templateId || editTemplateBusy}
                    onClick={() => void openEditTemplate()}
                    className={buttonClass + ' shrink-0 border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 inline-flex items-center gap-1.5 whitespace-nowrap'}
                    title={templateId ? 'Edit selected template' : 'Select a template first to edit it'}
                    aria-label="Edit selected template"
                  >
                    {editTemplateBusy ? <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" /> : <Pencil className="w-4 h-4 shrink-0" aria-hidden="true" />}
                    <span>Edit Template</span>
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor={templateTextId} className="block text-sm font-semibold mb-1">Template text (editable)</label>
                <textarea id={templateTextId} className={inputClass + ' min-h-24'} value={templateText} onChange={e => setTemplateText(e.target.value)} placeholder="Select a template or paste a prescribed format..." />
              </div>
            </div>

            <div>
              <label htmlFor={promptInputId} className="block text-sm font-semibold mb-1">Case facts and drafting instructions</label>
              <textarea
                id={promptInputId}
                className={inputClass + ' min-h-40'}
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                placeholder="Describe the parties, facts, dates, events, relief sought, and any special instructions. You can also attach supporting files below for the AI to read and fill into the template..."
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={attachmentInputId} className="text-sm font-semibold flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
                  <Paperclip className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                  Attach case files (sent to AI)
                </label>
                <span className="text-[11px] text-slate-500">
                  {attachments.length}/{MAX_ATTACHMENT_COUNT} files
                  {totalInlineBytes > 0 ? ` · ${formatBytes(totalInlineBytes)} / 3 MB` : ''}
                </span>
              </div>

              <div
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setIsDraggingFiles(true); }}
                onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setIsDraggingFiles(false); }}
                onDrop={handleDropFiles}
                className={`rounded-xl border-2 border-dashed p-3 transition ${
                  isDraggingFiles
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50'
                    : 'border-slate-300 dark:border-slate-600 bg-slate-50/70 dark:bg-slate-800/40'
                }`}
              >
                <input
                  ref={fileInputRef}
                  id={attachmentInputId}
                  type="file"
                  multiple
                  accept={ACCEPTED_ATTACHMENT_TYPES}
                  aria-describedby={attachmentHelpId}
                  onChange={(e) => {
                    if (e.target.files?.length) void attachFactFiles(e.target.files);
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="mt-0.5 rounded-lg bg-indigo-100 dark:bg-indigo-900/50 p-2 text-indigo-600 dark:text-indigo-300 shrink-0">
                      <Upload className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {isDraggingFiles ? 'Drop files here to attach for AI drafting' : 'Drag & drop files here or browse'}
                      </p>
                      <p id={attachmentHelpId} className="text-[11px] text-slate-500 dark:text-slate-400 leading-4 mt-0.5">
                        Images (PNG, JPG, WEBP, HEIC), PDF (incl. scanned), Word (.docx), TXT, CSV, MD, JSON, RTF. Max {MAX_ATTACHMENT_COUNT} files, 3 MB total for images/PDFs.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={attachments.length >= MAX_ATTACHMENT_COUNT}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-10 shrink-0 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 focus-visible:outline-2 focus-visible:outline-indigo-600"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Add files
                  </button>
                </div>
              </div>

              {attachmentStatus && (
                <p className="sr-only" role="status" aria-live="polite">{attachmentStatus}</p>
              )}

              {attachments.length > 0 && (
                <ul className="space-y-2" aria-label="Attached case files">
                  {attachments.map((item) => (
                    <li
                      key={item.id}
                      className={`flex items-center gap-2.5 rounded-lg border p-2 text-xs ${
                        item.status === 'error'
                          ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80'
                      }`}
                    >
                      {item.previewUrl ? (
                        <img
                          src={item.previewUrl}
                          alt=""
                          className="w-10 h-10 rounded-md object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className={`w-10 h-10 rounded-md flex items-center justify-center shrink-0 ${
                          item.kind === 'image'
                            ? 'bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300'
                            : item.kind === 'pdf'
                              ? 'bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300'
                              : item.kind === 'docx'
                                ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                        }`}>
                          {item.kind === 'image' ? <ImageIcon className="w-4 h-4" aria-hidden="true" /> : <FileText className="w-4 h-4" aria-hidden="true" />}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate" title={item.fileName}>{item.fileName}</span>
                          <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 shrink-0">
                            {item.kind}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{formatBytes(item.sizeBytes)}</span>
                          {item.status === 'reading' && (
                            <span className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-300">
                              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                              {item.statusNote || 'Reading...'}
                            </span>
                          )}
                          {item.status === 'ready' && (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              {item.statusNote || 'Ready for AI'}
                            </span>
                          )}
                          {item.status === 'error' && (
                            <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                              <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                              {item.error}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.status === 'ready' && item.extractedText && (
                          <button
                            type="button"
                            onClick={() => insertExtractedText(item)}
                            className="rounded-md px-2 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 focus-visible:outline-2 focus-visible:outline-indigo-600"
                            title="Copy extracted text into the case facts box to view or edit"
                          >
                            Insert text
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeAttachment(item.id)}
                          aria-label={`Remove ${item.fileName}`}
                          className="min-w-8 min-h-8 rounded-md flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 focus-visible:outline-2 focus-visible:outline-rose-600"
                        >
                          <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {busy === 'translate' && <p className="text-xs text-indigo-700 dark:text-indigo-300" role="status">Translating case facts to Marathi...</p>}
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
              <button type="button" disabled={!!busy || hasReadingAttachments || !canDraft} onClick={createDraft} className={buttonClass + ' w-full bg-indigo-600 text-white hover:bg-indigo-700'}>{busy === 'create' ? 'Generating...' : '✦ Generate document'}</button>
              <button type="button" disabled={!!busy || hasReadingAttachments || !canDraft} onClick={exportDirectDocx} className={buttonClass + ' w-full bg-emerald-600 text-white hover:bg-emerald-700'}>{busy === 'export-direct-docx' ? 'Generating DOCX...' : 'Generate & download DOCX'}</button>
              <button type="button" disabled={!!busy || hasReadingAttachments || !canDraft} onClick={exportDirectPdf} className={buttonClass + ' w-full bg-rose-600 text-white hover:bg-rose-700'}>{busy === 'export-direct-pdf' ? 'Generating PDF...' : 'Generate & download PDF'}</button>
              <button type="button" disabled={!!busy || hasReadingAttachments || !canAskQuestions} onClick={questions} className={buttonClass + ' w-full bg-slate-100 dark:bg-slate-800'}>{busy === 'questions' ? 'Preparing...' : 'Identify missing facts'}</button>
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
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2 mt-3">
              <button type="button" disabled={!!busy || hasReadingAttachments || !draft} onClick={reviewDraft} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>{busy === 'review' ? 'Reviewing...' : 'Review'}</button>
              <button type="button" disabled={!!busy || hasReadingAttachments || !draft || !refineInstruction.trim()} onClick={refineDraft} className={buttonClass + ' bg-slate-100 dark:bg-slate-800'}>{busy === 'refine' ? 'Refining...' : 'Refine'}</button>
              <button type="button" disabled={!!busy || !draft.trim()} onClick={exportPreviewDocx} className={buttonClass + ' bg-blue-600 text-white hover:bg-blue-700'}>{busy === 'export-preview-docx' ? 'Exporting...' : 'Export DOCX'}</button>
              <button type="button" disabled={!!busy || !draft.trim()} onClick={exportPreviewPdf} className={buttonClass + ' bg-rose-600 text-white hover:bg-rose-700'}>{busy === 'export-preview-pdf' ? 'Exporting...' : 'Export PDF'}</button>
              <button type="button" disabled={!draft.trim()} onClick={() => onApply(toEditorHtml(draft), documentType)} className={buttonClass + ' bg-emerald-600 text-white hover:bg-emerald-700'}>Use this draft</button>
            </div>
            <div className="mt-3">
              <label htmlFor={refineInputId} className="block text-xs font-semibold mb-1 text-slate-600 dark:text-slate-300">Refinement instruction</label>
              <input id={refineInputId} className={inputClass} value={refineInstruction} onChange={e => setRefineInstruction(e.target.value)} placeholder="e.g. Strengthen the facts section and improve formal language" />
            </div>
            <p className="text-[11px] leading-5 text-amber-700 dark:text-amber-300 mt-3">AI output is a working draft. Verify all facts, statutory provisions, case citations, jurisdictional requirements and filing rules with an advocate before use.</p>
          </div>
        </div>
      </section>
      {isTemplateEditorOpen && (
        <div className="relative z-[120]">
          <TemplateEditorModal
            isOpen={isTemplateEditorOpen}
            onClose={() => {
              setIsTemplateEditorOpen(false);
              setEditingTemplate(null);
            }}
            onSave={handleSaveEditedTemplate}
            initialTemplate={editingTemplate}
            allTemplates={templates}
          />
        </div>
      )}
    </div>
  );
};
