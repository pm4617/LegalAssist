import 'dotenv/config';
import { Router, Request, Response, NextFunction } from 'express';
import { GoogleGenAI } from '@google/genai';
import { requireSupabaseUser } from '../middleware/require-supabase-user.js';
import { exportService } from '../services/export.service.js';
import { deletePrivateDocument, getPrivateDocument, listDocumentAuditEvents, listDocumentVersions, listPrivateDocuments, logDocumentEvent, savePrivateDocument } from '../services/ai-draft-store.service.js';

const router = Router();
const MODEL = process.env.GEMINI_DRAFT_MODEL || 'gemini-3.5-flash-lite';
const MAX_DOCUMENT_CHARS = 60000;

// Supabase public project config only; the anon key is designed for browser use.
router.get('/config', (_req: Request, res: Response) => {
  const url = process.env.SUPABASE_URL?.trim() || '';
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim() || '';
  res.json({ authConfigured: Boolean(url && anonKey), supabaseUrl: url, supabaseAnonKey: anonKey });
});

router.use(requireSupabaseUser);

const requestWindows = new Map<string, { count: number; resetAt: number }>();
function aiRateLimit(req: Request, res: Response, next: NextFunction) {
  const key = req.authUser?.id || req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const entry = requestWindows.get(key);
  if (!entry || entry.resetAt <= now) {
    requestWindows.set(key, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  if (entry.count >= 12) return res.status(429).json({ error: 'AI request limit reached. Please wait one minute and try again.', code: 'RATE_LIMITED' });
  entry.count += 1;
  return next();
}

type DraftLanguage = 'en' | 'mr' | 'bilingual';

function getClient(req: Request): GoogleGenAI | null {
  // Prefer server-managed credentials. The header is retained for deployments
  // that currently use a user-provided Gemini key; never persist it.
  const key = process.env.GEMINI_API_KEY || req.header('x-gemini-api-key');
  return key && key.trim().length > 5 ? new GoogleGenAI({ apiKey: key.trim() }) : null;
}

function textField(value: unknown, max = 12000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function languageName(language: DraftLanguage): string {
  if (language === 'mr') return 'Marathi (Devanagari script)';
  if (language === 'bilingual') return 'English and Marathi, with corresponding sections in both languages';
  return 'English';
}

async function generate(req: Request, res: Response, instruction: string) {
  const client = getClient(req);
  if (!client) {
    return res.status(503).json({
      error: 'Gemini is not configured. Set GEMINI_API_KEY on the server, or provide an x-gemini-api-key header for this request.',
      code: 'AI_NOT_CONFIGURED',
    });
  }

  try {
    const result = await client.models.generateContent({
      model: MODEL,
      contents: instruction,
      config: { temperature: 0.2 },
    });
    const content = (result.text || '').trim();
    if (!content) return res.status(502).json({ error: 'The AI provider returned an empty response.' });
    if (req.authUser?.id) {
      await logDocumentEvent(req.authUser.id, 'ai_generation', undefined, { route: req.path, model: MODEL, outputLength: content.length }).catch(() => {});
    }
    return res.json({ content, model: MODEL });
  } catch (error: any) {
    const message = typeof error?.message === 'string' ? error.message : 'AI drafting request failed.';
    const status = Number(error?.status);
    return res.status(status >= 400 && status < 600 ? status : 502).json({
      error: message.slice(0, 500),
      code: status === 429 ? 'AI_RATE_LIMIT' : 'AI_PROVIDER_ERROR',
    });
  }
}

/**
 * POST /api/ai/draft/create
 * Body: { prompt, documentType, language, mode, templateText?, jurisdiction? }
 */
router.post('/create', aiRateLimit, async (req: Request, res: Response) => {
  const prompt = textField(req.body?.prompt);
  const documentType = textField(req.body?.documentType, 180) || 'Legal document';
  const language = (['en', 'mr', 'bilingual'].includes(req.body?.language) ? req.body.language : 'en') as DraftLanguage;
  const mode = req.body?.mode === 'template' ? 'template' : 'blank';
  const templateText = textField(req.body?.templateText, MAX_DOCUMENT_CHARS);
  const jurisdiction = textField(req.body?.jurisdiction, 500) || 'India';
  if (prompt.length < 10) return res.status(400).json({ error: 'Please provide at least 10 characters describing the matter.' });

  const instruction = `You are a careful legal drafting assistant supporting advocates in India.
Create a structured first draft. This is a draft for professional review, not legal advice or a filing-ready assurance.
Document type: ${documentType}
Drafting mode: ${mode === 'template' ? 'Follow and populate the supplied template without changing its essential structure.' : 'Create a suitable document structure from the facts and instructions.'}
Language: ${languageName(language)}
Jurisdiction: ${jurisdiction}
${templateText ? `TEMPLATE / FORMAT:\n${templateText}\n` : ''}
CLIENT FACTS AND INSTRUCTIONS:
${prompt}

Requirements:
- Use only facts supplied above. Do not invent names, dates, events, amounts, court details, case numbers, statutory provisions or precedents.
- Where material information is missing, insert a conspicuous [TO BE CONFIRMED: ...] placeholder.
- Never fabricate section numbers, case citations or quotations. If a legal reference cannot be verified from supplied material, mark it [LEGAL REFERENCE TO BE VERIFIED].
- Use appropriate Indian legal drafting conventions and formal terminology.
- Organize with a title, parties, numbered paragraphs, relevant grounds/clauses and relief/prayer where appropriate.
- Do not claim that the document is legally sufficient or ready for filing.
- Return the document draft only, followed by a short "Items requiring advocate verification" list.
`;
  return generate(req, res, instruction);
});

router.post('/questions', aiRateLimit, async (req: Request, res: Response) => {
  const prompt = textField(req.body?.prompt);
  const documentType = textField(req.body?.documentType, 180) || 'Legal document';
  const language = (['en', 'mr', 'bilingual'].includes(req.body?.language) ? req.body.language : 'en') as DraftLanguage;
  if (!prompt) return res.status(400).json({ error: 'Provide the available case facts first.' });
  return generate(req, res, `You are an Indian legal drafting intake assistant. For a ${documentType}, identify only the most important missing facts and documents needed before drafting. Existing facts: ${prompt}. Respond in ${languageName(language)}. Return a concise numbered list of questions, group critical questions first, and do not assume answers. Do not provide legal conclusions.`);
});

router.post('/refine', aiRateLimit, async (req: Request, res: Response) => {
  const content = textField(req.body?.content, MAX_DOCUMENT_CHARS);
  const instructionText = textField(req.body?.instruction, 3000);
  const language = (['en', 'mr', 'bilingual'].includes(req.body?.language) ? req.body.language : 'en') as DraftLanguage;
  if (!content || !instructionText) return res.status(400).json({ error: 'Document content and refinement instruction are required.' });
  return generate(req, res, `Refine the following legal draft according to the user's instruction. Preserve all supplied facts, names, dates, amounts and legal references exactly unless the instruction explicitly asks to change them. Do not invent law or facts. Language: ${languageName(language)}. Instruction: ${instructionText}\n\nDRAFT:\n${content}\n\nReturn the complete revised draft and a short list of changes made.`);
});

router.post('/translate', aiRateLimit, async (req: Request, res: Response) => {
  const content = textField(req.body?.content, MAX_DOCUMENT_CHARS);
  const target = req.body?.targetLanguage === 'mr' ? 'Marathi in Devanagari' : 'English';
  if (!content) return res.status(400).json({ error: 'Document content is required.' });
  return generate(req, res, `Translate the legal document faithfully into ${target}. Preserve structure, paragraph numbering, names, dates, amounts, defined terms and citations. Do not add legal content or change legal meaning. If a term has no reliable equivalent, retain the original term in parentheses. Return only the translated document.\n\nDOCUMENT:\n${content}`);
});

router.post('/review', aiRateLimit, async (req: Request, res: Response) => {
  const content = textField(req.body?.content, MAX_DOCUMENT_CHARS);
  const language = (['en', 'mr', 'bilingual'].includes(req.body?.language) ? req.body.language : 'en') as DraftLanguage;
  if (!content) return res.status(400).json({ error: 'Document content is required.' });
  return generate(req, res, `Review this legal draft for internal consistency, missing information, ambiguous wording, formatting/structure and references that require verification. Language: ${languageName(language)}. Do not rewrite the entire document. Do not declare legal validity. Return sections: (1) Critical missing information, (2) Inconsistencies, (3) Drafting improvements, (4) Legal citations/statutes requiring independent verification. Quote short excerpts to identify issues.\n\nDRAFT:\n${content}`);
});


/** Private document library. All queries are scoped to the verified Supabase Auth user. */
router.get('/documents', async (req: Request, res: Response) => {
  try {
    const documents = await listPrivateDocuments(req.authUser!.id);
    res.json(documents);
  } catch (error: any) {
    res.status(503).json({ error: error?.message || 'Private document storage is unavailable.' });
  }
});

router.post('/documents', async (req: Request, res: Response) => {
  try {
    const title = textField(req.body?.title, 180);
    const content = textField(req.body?.content, MAX_DOCUMENT_CHARS);
    const documentType = textField(req.body?.documentType, 180) || 'Legal document';
    const language = (['en', 'mr', 'bilingual'].includes(req.body?.language) ? req.body.language : 'en') as DraftLanguage;
    const jurisdiction = textField(req.body?.jurisdiction, 500) || 'India';
    if (!title || !content) return res.status(400).json({ error: 'Document title and content are required.' });
    const saved = await savePrivateDocument(req.authUser!.id, {
      title, content, documentType, language, jurisdiction,
      templateId: textField(req.body?.templateId, 180) || null,
      facts: req.body?.facts && typeof req.body.facts === 'object' ? req.body.facts : {},
      status: ['draft', 'review', 'final'].includes(req.body?.status) ? req.body.status : 'draft',
    });
    await logDocumentEvent(req.authUser!.id, 'document_saved', saved.id, { version: saved.version, contentLength: saved.content.length, status: saved.status });
    res.status(201).json(saved);
  } catch (error: any) {
    res.status(503).json({ error: error?.message || 'Unable to save document.' });
  }
});

router.get('/documents/:id', async (req: Request, res: Response) => {
  try {
    const document = await getPrivateDocument(req.authUser!.id, req.params.id);
    if (!document) return res.status(404).json({ error: 'Document not found.' });
    await logDocumentEvent(req.authUser!.id, 'document_opened', document.id, { version: document.version }).catch(() => {});
    res.json(document);
  } catch (error: any) {
    res.status(503).json({ error: error?.message || 'Unable to load document.' });
  }
});

router.put('/documents/:id', async (req: Request, res: Response) => {
  try {
    const title = textField(req.body?.title, 180);
    const content = textField(req.body?.content, MAX_DOCUMENT_CHARS);
    const documentType = textField(req.body?.documentType, 180) || 'Legal document';
    const language = (['en', 'mr', 'bilingual'].includes(req.body?.language) ? req.body.language : 'en') as DraftLanguage;
    if (!title || !content) return res.status(400).json({ error: 'Document title and content are required.' });
    const saved = await savePrivateDocument(req.authUser!.id, {
      id: req.params.id, title, content, documentType, language,
      jurisdiction: textField(req.body?.jurisdiction, 500) || 'India',
      templateId: textField(req.body?.templateId, 180) || null,
      facts: req.body?.facts && typeof req.body.facts === 'object' ? req.body.facts : {},
      status: ['draft', 'review', 'final'].includes(req.body?.status) ? req.body.status : 'draft',
    });
    await logDocumentEvent(req.authUser!.id, 'document_updated', saved.id, { version: saved.version, contentLength: saved.content.length });
    res.json(saved);
  } catch (error: any) {
    const message = error?.message || 'Unable to update document.';
    res.status(message === 'Document not found.' ? 404 : 503).json({ error: message });
  }
});

router.delete('/documents/:id', async (req: Request, res: Response) => {
  try {
    const existing = await getPrivateDocument(req.authUser!.id, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Document not found.' });
    await logDocumentEvent(req.authUser!.id, 'document_deleted', existing.id, { version: existing.version });
    await deletePrivateDocument(req.authUser!.id, req.params.id);
    res.json({ success: true });
  } catch (error: any) {
    res.status(503).json({ error: error?.message || 'Unable to delete document.' });
  }
});

router.get('/documents/:id/versions', async (req: Request, res: Response) => {
  try {
    res.json(await listDocumentVersions(req.authUser!.id, req.params.id));
  } catch (error: any) {
    const message = error?.message || 'Unable to load document versions.';
    res.status(message === 'Document not found.' ? 404 : 503).json({ error: message });
  }
});

router.get('/documents/:id/compare/:version', async (req: Request, res: Response) => {
  try {
    const version = Number(req.params.version);
    if (!Number.isInteger(version) || version < 1) return res.status(400).json({ error: 'A valid version number is required.' });
    const current = await getPrivateDocument(req.authUser!.id, req.params.id);
    if (!current) return res.status(404).json({ error: 'Document not found.' });
    const versions = await listDocumentVersions(req.authUser!.id, req.params.id);
    const previous = versions.find((item: any) => Number(item.version) === version);
    if (!previous) return res.status(404).json({ error: 'Requested version was not found.' });
    const previousContent = String(previous.snapshot?.content || '');
    const oldLines = previousContent.split(/\r?\n/);
    const newLines = current.content.split(/\r?\n/);
    const changes: Array<{ line: number; before: string; after: string }> = [];
    for (let index = 0; index < Math.max(oldLines.length, newLines.length); index += 1) {
      const before = oldLines[index] || '';
      const after = newLines[index] || '';
      if (before !== after) changes.push({ line: index + 1, before, after });
      if (changes.length >= 500) break;
    }
    await logDocumentEvent(req.authUser!.id, 'document_version_compared', current.id, { fromVersion: version, toVersion: current.version }).catch(() => {});
    res.json({ current: { version: current.version, content: current.content }, previous: previous.snapshot, changes });
  } catch (error: any) {
    res.status(503).json({ error: error?.message || 'Unable to compare versions.' });
  }
});

router.get('/documents/:id/audit', async (req: Request, res: Response) => {
  try {
    res.json(await listDocumentAuditEvents(req.authUser!.id, req.params.id));
  } catch (error: any) {
    res.status(503).json({ error: error?.message || 'Unable to load audit history.' });
  }
});

router.post('/documents/:id/export/:format', async (req: Request, res: Response) => {
  try {
    const document = await getPrivateDocument(req.authUser!.id, req.params.id);
    if (!document) return res.status(404).json({ error: 'Document not found.' });
    const title = document.title || 'Legal_Document';
    const paperSize = req.body?.paperSize === 'a4' ? 'a4' : 'legal';
    const isDevanagari = document.language === 'mr' || /[\u0900-\u097F]/.test(document.content);
    const safeTitle = title.replace(/[^a-zA-Z0-9_\u0900-\u097F-]/g, '_').slice(0, 60) || 'Legal_Document';
    if (req.params.format === 'docx') {
      const buffer = await exportService.generateDocx({ title, content: document.content, isDevanagari, paperSize });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(safeTitle)}.docx"`);
      await logDocumentEvent(req.authUser!.id, 'document_exported_docx', document.id, { version: document.version });
      return res.send(buffer);
    }
    if (req.params.format === 'pdf') {
      const buffer = await exportService.generatePdf({ title, content: document.content, paperSize });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(safeTitle)}.pdf"`);
      await logDocumentEvent(req.authUser!.id, 'document_exported_pdf', document.id, { version: document.version });
      return res.send(buffer);
    }
    return res.status(400).json({ error: 'Supported export formats are docx and pdf.' });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Document export failed.' });
  }
});

router.get('/audit', async (req: Request, res: Response) => {
  try {
    res.json(await listDocumentAuditEvents(req.authUser!.id));
  } catch (error: any) {
    res.status(503).json({ error: error?.message || 'Unable to load audit events.' });
  }
});

export default router;
