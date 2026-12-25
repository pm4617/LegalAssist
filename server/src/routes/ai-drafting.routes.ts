import { Router, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';

const router = Router();
const MODEL = process.env.GEMINI_DRAFT_MODEL || 'gemini-2.5-flash';
const MAX_DOCUMENT_CHARS = 60000;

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
router.post('/create', async (req: Request, res: Response) => {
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

router.post('/questions', async (req: Request, res: Response) => {
  const prompt = textField(req.body?.prompt);
  const documentType = textField(req.body?.documentType, 180) || 'Legal document';
  const language = (['en', 'mr', 'bilingual'].includes(req.body?.language) ? req.body.language : 'en') as DraftLanguage;
  if (!prompt) return res.status(400).json({ error: 'Provide the available case facts first.' });
  return generate(req, res, `You are an Indian legal drafting intake assistant. For a ${documentType}, identify only the most important missing facts and documents needed before drafting. Existing facts: ${prompt}. Respond in ${languageName(language)}. Return a concise numbered list of questions, group critical questions first, and do not assume answers. Do not provide legal conclusions.`);
});

router.post('/refine', async (req: Request, res: Response) => {
  const content = textField(req.body?.content, MAX_DOCUMENT_CHARS);
  const instructionText = textField(req.body?.instruction, 3000);
  const language = (['en', 'mr', 'bilingual'].includes(req.body?.language) ? req.body.language : 'en') as DraftLanguage;
  if (!content || !instructionText) return res.status(400).json({ error: 'Document content and refinement instruction are required.' });
  return generate(req, res, `Refine the following legal draft according to the user's instruction. Preserve all supplied facts, names, dates, amounts and legal references exactly unless the instruction explicitly asks to change them. Do not invent law or facts. Language: ${languageName(language)}. Instruction: ${instructionText}\n\nDRAFT:\n${content}\n\nReturn the complete revised draft and a short list of changes made.`);
});

router.post('/translate', async (req: Request, res: Response) => {
  const content = textField(req.body?.content, MAX_DOCUMENT_CHARS);
  const target = req.body?.targetLanguage === 'mr' ? 'Marathi in Devanagari' : 'English';
  if (!content) return res.status(400).json({ error: 'Document content is required.' });
  return generate(req, res, `Translate the legal document faithfully into ${target}. Preserve structure, paragraph numbering, names, dates, amounts, defined terms and citations. Do not add legal content or change legal meaning. If a term has no reliable equivalent, retain the original term in parentheses. Return only the translated document.\n\nDOCUMENT:\n${content}`);
});

router.post('/review', async (req: Request, res: Response) => {
  const content = textField(req.body?.content, MAX_DOCUMENT_CHARS);
  const language = (['en', 'mr', 'bilingual'].includes(req.body?.language) ? req.body.language : 'en') as DraftLanguage;
  if (!content) return res.status(400).json({ error: 'Document content is required.' });
  return generate(req, res, `Review this legal draft for internal consistency, missing information, ambiguous wording, formatting/structure and references that require verification. Language: ${languageName(language)}. Do not rewrite the entire document. Do not declare legal validity. Return sections: (1) Critical missing information, (2) Inconsistencies, (3) Drafting improvements, (4) Legal citations/statutes requiring independent verification. Quote short excerpts to identify issues.\n\nDRAFT:\n${content}`);
});

export default router;
