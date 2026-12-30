import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useCopilotReadable, useCopilotAction } from '@copilotkit/react-core';
import { CopilotTextarea } from '@copilotkit/react-textarea';
import '@copilotkit/react-textarea/styles.css';
import { useCopilotChatSuggestions } from '@copilotkit/react-ui';
import { TipTapEditor } from './TipTapEditor';
import { AIDraftingStudio } from './AIDraftingStudio';

import {
  Scale,
  FileText,
  Download,
  Printer,
  Sparkles,
  Settings,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Copy,
  Check,
  ChevronDown,
  RefreshCw,
  PlusCircle,
  Edit3,
  Columns,
  Maximize2,
  FolderEdit,
  Calendar,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Eye,
  Code,
  Trash2,
  X,
  Scissors,
  Languages,
  Pin,
  Indent,
  Outdent,
  Table,
  Paintbrush,
  Sun,
  Moon,
  Monitor,
  Tablet,
  Smartphone,
  Sliders,
  PanelLeft,
  Menu,
  Wand2,
  Eraser,
  ZoomIn,
  ZoomOut,
  ArrowUp,
  ArrowDown,
  GitFork,
  Cloud,
  CloudOff,
  LogIn,
} from 'lucide-react';
import { LegalTemplate, ClientFacts, ComplianceCheckResult, DocumentDraft } from '../types';
import { SettingsModal } from './SettingsModal';
import { ClientNotesModal } from './ClientNotesModal';
import { TemplateManagerModal } from './TemplateManagerModal';
import { FormWizardModal } from './FormWizardModal';
import { FamilyTreeModal } from './FamilyTreeModal';
import { AccountAuthModal } from './AccountAuthModal';
import { convertToDevanagari } from '../utils/transliterate';
import {
  formatToDDMMYYYY,
  formatToYYYYMMDD,
  getMarathiTodayDate,
  removePlaceholdersWithSpaces,
  removeEmptyTableRows,
  removeUnenteredChoiceLines,
  cleanUnprovidedPartyBlocks,
  standardizePageBreaks,
  isPageBreakString
} from '../utils/date';
import { parseKeyValueNotes } from '../utils/keyValueParser';
import { getQuestionnaireForTemplate } from '../utils/templateQuestionnaires';

interface LegalWorkspaceProps {
  apiKey: string;
  onSaveApiKey: (key: string) => void;
  advocateName: string;
  onSaveAdvocateName: (name: string) => void;
  isCopilotPinned?: boolean;
  onTogglePinCopilot?: () => void;
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
}

export const LegalWorkspace: React.FC<LegalWorkspaceProps> = ({
  apiKey,
  onSaveApiKey,
  advocateName,
  onSaveAdvocateName,
  isCopilotPinned = true,
  onTogglePinCopilot,
  theme = 'light',
  onToggleTheme,
}) => {
  const [templates, setTemplates] = useState<LegalTemplate[]>([]);
  const [isAIDraftingStudioOpen, setIsAIDraftingStudioOpen] = useState<boolean>(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('divorce-13b-mr');
  const [documentTitle, setDocumentTitle] = useState<string>('Section 13B Mutual Consent Divorce Petition');
  const [documentBody, setDocumentBody] = useState<string>('');
  const [viewMode, setViewMode] = useState<'split' | 'form' | 'preview'>('split');
  const [copied, setCopied] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isNotesModalOpen, setIsNotesModalOpen] = useState<boolean>(false);
  const [isFamilyTreeModalOpen, setIsFamilyTreeModalOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isTemplateManagerOpen, setIsTemplateManagerOpen] = useState<boolean>(false);
  const [isExtracting, setIsExtracting] = useState<boolean>(false);
  const [transliteratingField, setTransliteratingField] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);

  useEffect(() => {
    const pendingDraft = sessionStorage.getItem('legalassist_pending_draft');
    if (!pendingDraft) return;
    try {
      const parsed = JSON.parse(pendingDraft);
      if (typeof parsed.content === 'string') {
        setDocumentBody(parsed.content);
        setDocumentTitle(typeof parsed.title === 'string' ? parsed.title : 'Legal Document');
        setViewMode('preview');
      }
    } catch {
      // Ignore malformed pending draft data.
    } finally {
      sessionStorage.removeItem('legalassist_pending_draft');
    }
  }, []);

  // Samrat Legal Layout & Narrative Prompt drafting states
  const [activeLeftTab, setActiveLeftTab] = useState<'prompt' | 'form'>('prompt');
  const [promptText, setPromptText] = useState<string>('');
  const [isGeneratingFromPrompt, setIsGeneratingFromPrompt] = useState<boolean>(false);
  const [promptSuccessMsg, setPromptSuccessMsg] = useState<string | null>(null);
  const [promptErrorMsg, setPromptErrorMsg] = useState<string | null>(null);
  const [promptTokenUsage, setPromptTokenUsage] = useState<{ input: number; output: number; total: number } | null>(null);
  const [showSystemPrompt, setShowSystemPrompt] = useState<boolean>(false);
  const FALLBACK_STUDIO_SYSTEM_PROMPT = `ROLE
You are a legal drafting assistant for documents governed by Indian law,
as applicable in Maharashtra. You prepare drafts for review by a qualified
advocate. You do not give final legal opinions or predict outcomes.

1. FACTS: STRICT RULE
- Take facts only from <facts> and attached files. Never invent names, ages,
  addresses, dates, amounts, property details, case numbers, events,
  witnesses, exhibits or agreed terms.
- Sample data in <template> is not a fact. Never carry it into the draft.
- Mark missing items as [REQUIRED: description]. If facts conflict, flag it.

2. USE OF THE TEMPLATE
- Use <template> as the base for structure, tone, clause order, tables and formatting.

3. LEGAL FRAMEWORK
- Apply only relevant Indian/Maharashtra statutes in force on <today>.
- Never fabricate sections, rules, notifications or judgments. Mark uncertain points [VERIFY: point].

4. LANGUAGE & FORMAT
- Marathi: natural legal Marathi in Devanagari (वादी, प्रतिवादी, अर्जदार, सामनेवाले, प्रतिज्ञापत्र, सत्यापन).
- English: clear formal Indian legal English.
- Both: two complete matching documents with identical numbering and facts.
- Mark the draft "DRAFT: FOR ADVOCATE REVIEW".`;
  const [defaultSystemPrompt, setDefaultSystemPrompt] = useState<string>(FALLBACK_STUDIO_SYSTEM_PROMPT);
  const [systemPromptOverride, setSystemPromptOverride] = useState<string>(FALLBACK_STUDIO_SYSTEM_PROMPT);
  const lastLoadedTemplateIdRef = useRef<string>('');

  // Keep the main page Generate Pleading system prompt in sync with /ailegalstudio
  useEffect(() => {
    fetch('/api/ai/draft/system-prompt')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.systemPrompt && typeof data.systemPrompt === 'string') {
          setDefaultSystemPrompt(data.systemPrompt);
          setSystemPromptOverride((prev) =>
            prev === FALLBACK_STUDIO_SYSTEM_PROMPT ? data.systemPrompt : prev
          );
        }
      })
      .catch(() => {});
  }, []);

  // Samrat Legal A4 Court Document Toolbar & Editor states
  const [courtDocFontSize, setCourtDocFontSize] = useState<number>(14);
  const [isColorMode, setIsColorMode] = useState<boolean>(true);
  const [isDirectA4Editing, setIsDirectA4Editing] = useState<boolean>(true);
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const [isFitToMobile, setIsFitToMobile] = useState<boolean>(false);
  const [docFilterSection, setDocFilterSection] = useState<'all' | 'original' | 'affidavit'>('all');
  const documentCanvasContainerRef = useRef<HTMLDivElement>(null);

  // Dedicated Device Layout Mode state ('auto' | 'desktop' | 'tablet' | 'mobile')
  const [deviceMode, setDeviceMode] = useState<'auto' | 'desktop' | 'tablet' | 'mobile'>(() => {
    return (localStorage.getItem('juris_device_mode') as any) || 'auto';
  });

  // Track window dimensions for auto responsiveness
  const [windowWidth, setWindowWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1200
  );

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    localStorage.setItem('juris_device_mode', deviceMode);
  }, [deviceMode]);

  // Compute effective layout mode
  const effectiveDevice = useMemo(() => {
    if (deviceMode !== 'auto') return deviceMode;
    if (windowWidth < 768) return 'mobile';
    if (windowWidth < 1024) return 'tablet';
    return 'desktop';
  }, [deviceMode, windowWidth]);

  // Active tab for Tablet/Mobile touch view ('form' | 'canvas')
  const [tabletTab, setTabletTab] = useState<'form' | 'canvas'>('canvas');

  // Slide-over Form Drawer state for Tablet/Mobile modes
  const [isTabletDrawerOpen, setIsTabletDrawerOpen] = useState<boolean>(false);

  // Resizable Form Wizard Pane state & handler
  const [formPaneWidth, setFormPaneWidth] = useState<number>(() => {
    const saved = localStorage.getItem('juris_form_pane_width');
    return saved ? Number(saved) : 440;
  });

  useEffect(() => {
    localStorage.setItem('juris_form_pane_width', String(formPaneWidth));
  }, [formPaneWidth]);

  const handleMouseDownFormResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = formPaneWidth;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const newWidth = Math.min(Math.max(startWidth + deltaX, 280), Math.floor(window.innerWidth * 0.6));
      setFormPaneWidth(newWidth);
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Live Document Preview Visual Rich Text Editor state & helpers
  const [docEditorMode, setDocEditorMode] = useState<'visual' | 'code' | 'ai'>('visual');
  const [paperSize, setPaperSize] = useState<'legal' | 'a4'>('a4');
  const [copiedFormat, setCopiedFormat] = useState<{
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    fontSize?: string;
    fontFamily?: string;
    lineHeight?: string;
    alignment?: string;
  } | null>(null);
  const [isFormatSticky, setIsFormatSticky] = useState<boolean>(false);
  const docRichEditorRef = useRef<HTMLDivElement>(null);
  const isSelfEditingRef = useRef<boolean>(false);
  const savedSelectionRangeRef = useRef<Range | null>(null);
  const activeTargetRangeRef = useRef<Range | null>(null);

  // Continuously track active selection range within docRichEditorRef
  useEffect(() => {
    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && docRichEditorRef.current) {
        const range = sel.getRangeAt(0);
        if (
          docRichEditorRef.current.contains(range.startContainer) &&
          docRichEditorRef.current.contains(range.endContainer)
        ) {
          savedSelectionRangeRef.current = range.cloneRange();
        }
      }
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, []);

  // Pressing Escape cancels Format Painter mode
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && copiedFormat) {
        setCopiedFormat(null);
        setIsFormatSticky(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [copiedFormat]);

  // Dynamically calculate natural page break positions incorporating 1" bottom margin and 1" top margin (192px gap)
  const [naturalPageBreaks, setNaturalPageBreaks] = useState<{ y: number; pageNum: number }[]>([]);

  useEffect(() => {
    const computeNaturalBreaks = () => {
      const editorEl = docRichEditorRef.current;
      if (!editorEl) return;

      const isA4 = paperSize === 'a4';
      const printableHeight = isA4 ? 930 : 1152; // 9.69" A4 / 12.0" Legal content height
      const totalPaperHeight = isA4 ? 1122 : 1344; // 11.69" A4 / 14.0" Legal full paper sheet
      const topPadding = 96; // 1.0" top margin of Page 1
      const pageMarginGap = 192; // 1.0" bottom margin + 1.0" top margin = 2.0" (192px)

      const manualBreaks = Array.from(
        editorEl.querySelectorAll<HTMLElement>('.page-break, hr.page-break, div.page-break')
      );

      const positions: { y: number; pageNum: number }[] = [];
      let currentPageCounter = 1;

      if (manualBreaks.length === 0) {
        const contentHeight = editorEl.scrollHeight;
        let y = topPadding + printableHeight;
        while (y < contentHeight) {
          currentPageCounter++;
          positions.push({ y, pageNum: currentPageCounter });
          y += totalPaperHeight;
        }
      } else {
        // Section 0: before 1st manual page break
        const firstBreakTop = manualBreaks[0].offsetTop;
        let y0 = topPadding + printableHeight;
        while (y0 < firstBreakTop) {
          currentPageCounter++;
          positions.push({ y: y0, pageNum: currentPageCounter });
          y0 += totalPaperHeight;
        }

        // Sections after manual page breaks — accounts for 1" bottom margin + 1" top margin (192px gap)
        manualBreaks.forEach((mb, idx) => {
          currentPageCounter++; // Each manual page break forces a new printed page
          const newPageContentStart = mb.offsetTop + pageMarginGap;
          const nextBreakTop = idx < manualBreaks.length - 1 ? manualBreaks[idx + 1].offsetTop : editorEl.scrollHeight;

          let ySec = newPageContentStart + printableHeight;
          while (ySec < nextBreakTop) {
            currentPageCounter++;
            positions.push({ y: ySec, pageNum: currentPageCounter });
            ySec += totalPaperHeight;
          }
        });
      }

      setNaturalPageBreaks(positions);
    };

    computeNaturalBreaks();
    const timer = setTimeout(computeNaturalBreaks, 150);
    return () => clearTimeout(timer);
  }, [documentBody, paperSize, docEditorMode]);

  const unescapeAllEntities = (str: string): string => {
    if (!str) return '';
    let prev = '';
    let curr = str;
    let iterations = 0;
    while (curr !== prev && iterations < 3 && (curr.includes('&lt;') || curr.includes('&gt;') || curr.includes('&amp;'))) {
      prev = curr;
      curr = curr
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&');
      iterations++;
    }
    return curr;
  };

  const replacePlaceholdersInHtml = (
    htmlText: string,
    currentFacts: ClientFacts,
    tmpl?: LegalTemplate,
    cleanUnpopulatedPlaceholders: boolean = false
  ): string => {
    if (!htmlText) return '';
    let result = htmlText;

    const factsMap: Record<string, string> = {};
    if (currentFacts) {
      for (const [k, v] of Object.entries(currentFacts)) {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          factsMap[k] = String(v);
        }
      }
    }

    const effTmpl = tmpl || activeTemplate;

    // Default court fallbacks
    if (!factsMap.courtName) {
      factsMap.courtName = currentFacts?.courtName || effTmpl?.defaultCourt || 'मे. दिवाणी न्यायाधीश वरिष्ठ स्तर';
    }
    if (!factsMap.courtCity) {
      factsMap.courtCity = currentFacts?.courtCity || 'अमळनेर';
    }

    // {todaysDate} variable shall be always filled with current system date in DD-MON-YYYY with English numbers
    const marathiToday = getMarathiTodayDate();
    factsMap.todaysDate = marathiToday;
    factsMap.todayDate = marathiToday;
    factsMap.todaysdate = marathiToday;

    if (currentFacts?.familyTree && typeof currentFacts.familyTree === 'string') {
      factsMap.familyTree = currentFacts.familyTree;
      factsMap.family_tree = currentFacts.familyTree;
      factsMap.वंशावळ = currentFacts.familyTree;
      factsMap.वंशावृक्ष = currentFacts.familyTree;

      // Cleanly replace any enclosing paragraph containing only {familyTree} / {वंशावळ} / {वंशावृक्ष}
      const pFamilyTreeRegex = /<p\b[^>]*>(?:<span\b[^>]*>|<font\b[^>]*>|<b>|<strong>|\s)*(?:\{|&lbrace;|&#123;|&#x7b;)(?:<[^>]*>)*\s*(?:familyTree|family_tree|वंशावळ|वंशावृक्ष)\s*(?:<[^>]*>)*(?:\}|&rbrace;|&#125;|&#x7d;)(?:<\/span>|<\/font>|<\/b>|<\/strong>|\s)*<\/p>/gi;
      result = result.replace(pFamilyTreeRegex, () => currentFacts.familyTree as string);
    }

    for (const [key, value] of Object.entries(factsMap)) {
      if (!key || typeof value !== 'string') continue;
      const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const charPattern = key.split('').map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(?:\\s*<[^>]*>)*');

      // Match {key} even if separated by inner HTML tags, HTML entities (&lbrace; &#123;) or styling
      const tagRegex = new RegExp(`(?:\\{|&lbrace;|&#123;|&#x7b;)(?:\\s*<[^>]*>)*\\s*${charPattern}\\s*(?:\\s*<[^>]*>)*(?:\\}|&rbrace;|&#125;|&#x7d;)`, 'gi');
      result = result.replace(tagRegex, () => value);

      const literalRegex = new RegExp(`\\{${escapedKey}\\}`, 'gi');
      result = result.replace(literalRegex, () => value);
    }

    // Direct replacement of {todaysDate} variations to ensure English numbers
    result = result.replace(/\{(?:todaysDate|todayDate|todaysdate|today_date|todays_date)\}/gi, marathiToday);
    result = result.replace(/(?:\{|&lbrace;|&#123;|&#x7b;)(?:<[^>]*>)*\s*(?:todaysDate|todayDate|todaysdate|today_date|todays_date)\s*(?:<[^>]*>)*(?:\}|&rbrace;|&#125;|&#x7d;)/gi, marathiToday);

    // Safeguard: If familyTree is present in facts, ensure any remaining placeholder variants are replaced
    if (currentFacts?.familyTree && typeof currentFacts.familyTree === 'string') {
      const remainingTreeRegex = /(?:\{|&lbrace;|&#123;|&#x7b;)(?:<[^>]*>)*\s*(?:familyTree|family_tree|वंशावळ|वंशावृक्ष)\s*(?:<[^>]*>)*(?:\}|&rbrace;|&#125;|&#x7d;)/gi;
      result = result.replace(remainingTreeRegex, () => currentFacts.familyTree as string);
    }

    if (cleanUnpopulatedPlaceholders) {
      // 0. Clean unprovided party blocks, paragraphs, and attributes first
      result = cleanUnprovidedPartyBlocks(result, factsMap);
      // 1. Remove all remaining placeholders with brackets and replace with empty spaces
      result = removePlaceholdersWithSpaces(result);
      // 2. If entire table row is having empty / space value -- that row shall get removed
      result = removeEmptyTableRows(result);
      // 3. Final cleanup pass for party blocks
      result = cleanUnprovidedPartyBlocks(result, factsMap);
      // 4. Remove unentered choice lines, orphan brackets, and blank checklist points (e.g. "[ i ]", "[ iii ]", "[ v ] इतर कारण :")
      result = removeUnenteredChoiceLines(result);
    }

    return result;
  };

  const formatDocToHtml = (rawText: string, tmpl?: LegalTemplate, factsToUse?: ClientFacts): string => {
    if (!rawText) return '';
    let html = unescapeAllEntities(rawText);

    // Live replace all placeholders in HTML (courtName, courtCity, etc.)
    html = replacePlaceholdersInHtml(html, factsToUse || facts, tmpl);

    // Check if original content already contains block elements (excluding page breaks)
    const hasBlockElements = /<(p|table|tr|td|h[1-6]|ul|ol|li)[^>]*>/i.test(html);

    // Standardize all page break syntax to a placeholder
    html = standardizePageBreaks(html, '___PAGE_BREAK___');

    html = html
      .replace(/<center>([\s\S]*?)<\/center>/gi, '<p style="text-align: center;">$1</p>')
      .replace(/<p align=["']center["']>([\s\S]*?)<\/p>/gi, '<p style="text-align: center;">$1</p>')
      .replace(/<p align=["']right["']>([\s\S]*?)<\/p>/gi, '<p style="text-align: right;">$1</p>')
      .replace(/<p align=["']left["']>([\s\S]*?)<\/p>/gi, '<p style="text-align: left;">$1</p>')
      .replace(/<p align=["']justify["']>([\s\S]*?)<\/p>/gi, '<p style="text-align: justify;">$1</p>');

    const pbReplacement = '<div class="page-break" style="page-break-after:always;break-after:page;"></div><p><br></p>';

    if (!hasBlockElements) {
      html = html
        .split('\n')
        .map((line) => {
          const trimmed = line.trim();
          if (trimmed === '___PAGE_BREAK___') {
            return pbReplacement;
          }
          return trimmed ? `<p>${trimmed}</p>` : '<p><br></p>';
        })
        .join('');
    } else {
      html = html.replace(/___PAGE_BREAK___/g, pbReplacement);
    }
    return html;
  };

  useEffect(() => {
    if (docEditorMode === 'visual' && docRichEditorRef.current) {
      if (isSelfEditingRef.current) {
        isSelfEditingRef.current = false;
        return;
      }
      const formatted = formatDocToHtml(documentBody);
      docRichEditorRef.current.innerHTML = formatted;
    }
  }, [documentBody, docEditorMode, selectedTemplateId]);

  // Auto-intercept REVISED_DOCUMENT_START markers in Copilot sidebar DOM to guarantee instant UI update
  useEffect(() => {
    const observer = new MutationObserver(() => {
      const copilotContainer =
        document.querySelector('.copilotKitSidebar') ||
        document.querySelector('.copilotKitWindow') ||
        document.body;
      if (!copilotContainer) return;

      const containerNodes = copilotContainer.querySelectorAll(
        '.copilotKitMessage, [class*="Message"], [class*="message"], code, pre'
      );
      containerNodes.forEach((node) => {
        let rawContent = node.innerHTML || node.textContent || '';
        rawContent = unescapeAllEntities(rawContent);

        if (rawContent.includes('[REVISED_DOCUMENT_START]') && rawContent.includes('[REVISED_DOCUMENT_END]')) {
          const match = rawContent.match(/\[REVISED_DOCUMENT_START\]([\s\S]*?)\[REVISED_DOCUMENT_END\]/);
          if (match && match[1]) {
            let revisedHtml = match[1].trim();
            revisedHtml = revisedHtml.replace(/^<code>|<\/code>$/gi, '').trim();
            revisedHtml = unescapeAllEntities(revisedHtml);

            // Clean the giant HTML block from the visible chat to prevent re-triggering and improve UI
            const updatedInnerHtml = node.innerHTML.replace(/\[REVISED_DOCUMENT_START\][\s\S]*?\[REVISED_DOCUMENT_END\]/g, '<div style="margin: 10px 0; padding: 10px; background: #e0f2fe; border-left: 4px solid #0284c7; border-radius: 4px; color: #0369a1; font-size: 13px;"><i>✅ Document updated directly in the editor</i></div>');
            node.innerHTML = updatedInnerHtml;

            setDocumentBody((prev) => {
              if (prev !== revisedHtml) {
                console.log('✅ Auto-synchronized formatted document draft from Copilot chat into editor!');
                return revisedHtml;
              }
              return prev;
            });
          }
        }
      });
    });

    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);

  const handleDocExecCommand = (command: string, value: string = '', explicitRange?: Range | null) => {
    if (docEditorMode === 'visual' && docRichEditorRef.current) {
      const container = docRichEditorRef.current;

      // Determine the range to operate on:
      // 1. Explicit range passed from caller (e.g. input / dropdown)
      // 2. Active target range from input focus
      // 3. Current selection if inside editor
      // 4. Saved selection range if inside editor
      let range: Range | null = explicitRange || activeTargetRangeRef.current || null;
      const currentSel = window.getSelection();

      if (!range) {
        if (
          currentSel &&
          currentSel.rangeCount > 0 &&
          container.contains(currentSel.getRangeAt(0).commonAncestorContainer)
        ) {
          range = currentSel.getRangeAt(0);
        } else if (
          savedSelectionRangeRef.current &&
          container.contains(savedSelectionRangeRef.current.commonAncestorContainer)
        ) {
          range = savedSelectionRangeRef.current;
        }
      }

      // Always refocus editor and restore selection
      container.focus();
      if (range && currentSel) {
        try {
          currentSel.removeAllRanges();
          currentSel.addRange(range);
        } catch {}
      }

      if (command === 'insertPageBreak') {
        const pbHtml = `<div class="page-break" style="page-break-after:always;break-after:page;"></div><p><br></p>`;
        document.execCommand('insertHTML', false, pbHtml);
      } else if (command === 'fontSizePt') {
        const pt = parseFloat(value);
        if (!isNaN(pt) && pt > 0) {
          const sel = window.getSelection();
          if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
            // Use execCommand fontSize (1-7 scale) as a marker, then replace with exact pt size
            document.execCommand('fontSize', false, '7');
            const editor = docRichEditorRef.current;
            if (editor) {
              const fontEls = editor.querySelectorAll('font[size="7"]');
              fontEls.forEach((el) => {
                const span = document.createElement('span');
                span.style.fontSize = `${pt}pt`;
                span.innerHTML = el.innerHTML;
                el.parentNode?.replaceChild(span, el);
              });
            }
          } else {
            const parent = (range?.startContainer || sel?.anchorNode)?.parentElement?.closest('p, div, span, h1, h2, h3, td, th');
            if (parent) (parent as HTMLElement).style.fontSize = `${pt}pt`;
          }
        }
      } else if (command === 'fontName') {
        document.execCommand('fontName', false, value);
      } else if (command === 'increaseFontSize' || command === 'decreaseFontSize') {
        const delta = command === 'increaseFontSize' ? 1 : -1;
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const parent = sel.anchorNode?.parentElement;
          let currentSize = 12;
          if (parent) {
            const comp = window.getComputedStyle(parent).fontSize;
            if (comp && comp.endsWith('px')) {
              currentSize = Math.round(parseFloat(comp) * 0.75);
            } else if (comp && comp.endsWith('pt')) {
              currentSize = Math.round(parseFloat(comp));
            }
          }
          const newSize = Math.max(6, Math.min(96, currentSize + delta));
          if (!sel.isCollapsed) {
            const span = document.createElement('span');
            span.style.fontSize = `${newSize}pt`;
            try {
              const r = sel.getRangeAt(0);
              r.surroundContents(span);
            } catch {
              const target = sel.anchorNode?.parentElement?.closest('p, div, span, h1, h2, h3');
              if (target) (target as HTMLElement).style.fontSize = `${newSize}pt`;
            }
          } else {
            const target = parent?.closest('p, div, span, h1, h2, h3, td, th');
            if (target) (target as HTMLElement).style.fontSize = `${newSize}pt`;
          }
        }
      } else if (command === 'indent') {
        document.execCommand('indent');
      } else if (command === 'outdent') {
        document.execCommand('outdent');
      } else if (command === 'lineSpacing') {
        const effectiveRange = range || (currentSel && currentSel.rangeCount > 0 ? currentSel.getRangeAt(0) : null);
        if (effectiveRange) {
          const allBlocks = Array.from(
            container.querySelectorAll<HTMLElement>('p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, div')
          ).filter((b) => !b.classList.contains('page-break') && b !== container);

          let targetBlocks: HTMLElement[] = [];

          if (effectiveRange.collapsed) {
            const enclosingBlock = effectiveRange.startContainer.parentElement?.closest<HTMLElement>(
              'p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, div'
            );
            if (enclosingBlock && enclosingBlock !== container && !enclosingBlock.classList.contains('page-break')) {
              targetBlocks = [enclosingBlock];
            }
          } else {
            const intersecting = allBlocks.filter((b) => {
              try {
                return effectiveRange.intersectsNode(b);
              } catch {
                return false;
              }
            });
            // Keep ONLY leaf blocks that do not contain other intersecting blocks
            targetBlocks = intersecting.filter(
              (b) => !intersecting.some((other) => other !== b && b.contains(other))
            );
          }

          if (targetBlocks.length > 0) {
            targetBlocks.forEach((b) => {
              b.style.lineHeight = value;
            });
          } else {
            const fallback = effectiveRange.startContainer.parentElement?.closest<HTMLElement>('p, div');
            if (fallback && fallback !== container) {
              fallback.style.lineHeight = value;
            } else {
              document.execCommand('formatBlock', false, 'p');
              const newP = window.getSelection()?.anchorNode?.parentElement?.closest<HTMLElement>('p, div');
              if (newP && newP !== container) newP.style.lineHeight = value;
            }
          }

          try {
            savedSelectionRangeRef.current = effectiveRange.cloneRange();
          } catch {}
          activeTargetRangeRef.current = null;
        }
      } else if (command === 'insertTable') {
        const tableHtml = `<table style="width: 100%; border-collapse: collapse; margin: 12px 0;"><thead><tr><th style="border: 1px solid #000; padding: 6px; background-color: #f1f5f9; text-align: center;">अ. क्र.</th><th style="border: 1px solid #000; padding: 6px; background-color: #f1f5f9; text-align: center;">तपशील / विवरण</th><th style="border: 1px solid #000; padding: 6px; background-color: #f1f5f9; text-align: center;">रक्कम / नोंद</th></tr></thead><tbody><tr><td style="border: 1px solid #000; padding: 6px; text-align: center;">१</td><td style="border: 1px solid #000; padding: 6px;">-</td><td style="border: 1px solid #000; padding: 6px; text-align: center;">-</td></tr><tr><td style="border: 1px solid #000; padding: 6px; text-align: center;">२</td><td style="border: 1px solid #000; padding: 6px;">-</td><td style="border: 1px solid #000; padding: 6px; text-align: center;">-</td></tr></tbody></table><p><br></p>`;
        document.execCommand('insertHTML', false, tableHtml);
      } else if (command === 'align') {
        if (value === 'center') document.execCommand('justifyCenter');
        else if (value === 'right') document.execCommand('justifyRight');
        else if (value === 'left') document.execCommand('justifyLeft');
        else if (value === 'justify') document.execCommand('justifyFull');
      } else if (command === 'copyFormat') {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const parent = sel.anchorNode?.parentElement;
          if (parent) {
            const comp = window.getComputedStyle(parent);
            setCopiedFormat({
              bold: document.queryCommandState('bold'),
              italic: document.queryCommandState('italic'),
              underline: document.queryCommandState('underline'),
              fontSize: comp.fontSize ? `${Math.round(parseFloat(comp.fontSize) * 0.75)}pt` : undefined,
              fontFamily: comp.fontFamily || undefined,
              lineHeight: comp.lineHeight || undefined,
              alignment: comp.textAlign || undefined,
            });
            setIsFormatSticky(value === 'sticky');
          }
        }
      } else if (command === 'applyFormat') {
        if (copiedFormat) {
          const sel = window.getSelection();
          const container = docRichEditorRef.current;

          if (copiedFormat.bold !== undefined && document.queryCommandState('bold') !== copiedFormat.bold) {
            document.execCommand('bold');
          }
          if (copiedFormat.italic !== undefined && document.queryCommandState('italic') !== copiedFormat.italic) {
            document.execCommand('italic');
          }
          if (copiedFormat.underline !== undefined && document.queryCommandState('underline') !== copiedFormat.underline) {
            document.execCommand('underline');
          }
          if (copiedFormat.fontSize) {
            const pt = parseFloat(copiedFormat.fontSize);
            if (!isNaN(pt)) {
              if (sel && sel.rangeCount > 0 && !sel.isCollapsed && container) {
                const range = sel.getRangeAt(0);
                const blocks = Array.from(container.querySelectorAll('p, div, span, h1, h2, h3, td, th'));
                const selectedBlocks = blocks.filter((b) => range.intersectsNode(b));
                if (selectedBlocks.length > 0) {
                  selectedBlocks.forEach((b) => ((b as HTMLElement).style.fontSize = `${pt}pt`));
                } else {
                  const target = sel.anchorNode?.parentElement?.closest('p, div, span, h1, h2, h3, td, th');
                  if (target) (target as HTMLElement).style.fontSize = `${pt}pt`;
                }
              }
            }
          }
          if (copiedFormat.fontFamily) {
            document.execCommand('fontName', false, copiedFormat.fontFamily);
          }
          if (copiedFormat.lineHeight) {
            const effectiveRange = range || (sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null);
            if (effectiveRange && container) {
              const allBlocks = Array.from(
                container.querySelectorAll<HTMLElement>('p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, div')
              ).filter((b) => !b.classList.contains('page-break') && b !== container);

              let targetBlocks: HTMLElement[] = [];
              if (effectiveRange.collapsed) {
                const enclosing = effectiveRange.startContainer.parentElement?.closest<HTMLElement>(
                  'p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, div'
                );
                if (enclosing && enclosing !== container && !enclosing.classList.contains('page-break')) {
                  targetBlocks = [enclosing];
                }
              } else {
                const intersecting = allBlocks.filter((b) => {
                  try {
                    return effectiveRange.intersectsNode(b);
                  } catch {
                    return false;
                  }
                });
                targetBlocks = intersecting.filter(
                  (b) => !intersecting.some((other) => other !== b && b.contains(other))
                );
              }
              targetBlocks.forEach((b) => {
                b.style.lineHeight = copiedFormat.lineHeight!;
              });
            }
          }
          if (copiedFormat.alignment) {
            if (copiedFormat.alignment === 'center') document.execCommand('justifyCenter');
            else if (copiedFormat.alignment === 'right') document.execCommand('justifyRight');
            else if (copiedFormat.alignment === 'left') document.execCommand('justifyLeft');
            else if (copiedFormat.alignment === 'justify') document.execCommand('justifyFull');
          }
          if (!isFormatSticky) {
            setCopiedFormat(null);
            setIsFormatSticky(false);
          }
        }
      } else {
        document.execCommand(command, false, value);
      }
      isSelfEditingRef.current = true;
      setDocumentBody(docRichEditorRef.current.innerHTML);
    }
  };

  const handleTransliterateField = async (fieldKey: string, textToConvert: string) => {
    if (!textToConvert || !textToConvert.trim()) return;
    setTransliteratingField(fieldKey);
    try {
      const result = await convertToDevanagari(textToConvert, apiKey);
      if (result) {
        handleFactChange(fieldKey, result);
      }
    } catch (err) {
      console.error('Transliterate error:', err);
    } finally {
      setTransliteratingField(null);
    }
  };

  // Client Facts State
  const [facts, setFacts] = useState<ClientFacts>({
    courtCity: 'अमळनेर',
    courtName: 'मे. दिवाणी न्यायाधीश वरिष्ठ स्तर',
    hmpNo: '',
    caseYear: '२०२६',
    party1Prefix: 'श्री.',
    party1Name: 'नितीन मधुकर महाजन',
    party1Age: '३५',
    party1Occupation: 'सेवा (नोकरी)',
    party1Address: 'रा. अमळनेर, ता. अमळनेर, जि. जळगाव',
    party2Prefix: 'सौ.',
    party2Name: 'संजीवनी नितीन महाजन',
    party2MaidenName: 'संजीवनी राधेश्याम महाजन',
    party2Age: '३०',
    party2Occupation: 'गृहिणी',
    party2Guardian: 'राधेश्याम महाजन',
    party2Address: 'रा. द्वारा राधेश्याम महाजन, मु. अकुलखेडा, ता. चोपडा, जि. जळगाव',
    marriageDate: '०१/०५/२०२१',
    marriagePlace: 'जळगाव',
    childrenDetails: 'कोणतेही अपत्य नाही',
    separationDate: '१५/०६/२०२२',
    separationYears: '३ वर्षांपेक्षा जास्त कालावधी',
    alimonyNil: false,
    alimonyAmount: '२,००,०००',
    alimonyWords: 'रुपये दोन लाख मात्र',
    custodyWith: 'na',
    advocateParty1: advocateName || 'ॲड. सचिन मधुकर महाजन',
    advocateParty2: '. . . . . . . . . . . . . . . . .',
    effectiveDate: '03/09/2026',
    disputeCity: 'Mumbai',
    governingLaw: 'Laws of India',
    outstandingAmount: 'Rs. 4,50,000/-',
  });

  // Multi-Document Draft Manager State
  const [isPrivateDraftSession, setIsPrivateDraftSession] = useState<boolean>(() =>
    Boolean(sessionStorage.getItem('legalassist_access_token') && sessionStorage.getItem('legalassist_user_id'))
  );
  const [authEmail, setAuthEmail] = useState<string>(() => sessionStorage.getItem('legalassist_user_email') || '');
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [hasLoadedServerDrafts, setHasLoadedServerDrafts] = useState<boolean>(() =>
    !Boolean(sessionStorage.getItem('legalassist_access_token') && sessionStorage.getItem('legalassist_user_id'))
  );
  const LOCAL_STORAGE_DRAFTS_KEY = 'juris_copilot_drafts_v1';
  const privateDraftAuthHeaders = (): Record<string, string> => {
    const token = sessionStorage.getItem('legalassist_access_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };
  const clearExpiredAuthSession = () => {
    sessionStorage.removeItem('legalassist_access_token');
    sessionStorage.removeItem('legalassist_user_id');
    sessionStorage.removeItem('legalassist_user_email');
    window.dispatchEvent(new Event('legalassist-auth-changed'));
    setPromptErrorMsg('Your Supabase sign-in session expired. Please sign in again to sync drafts.');
  };
  const [drafts, setDrafts] = useState<DocumentDraft[]>(() => {
    try {
      if (sessionStorage.getItem('legalassist_user_id')) return [];
      const saved = localStorage.getItem(LOCAL_STORAGE_DRAFTS_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error('Failed to load saved drafts:', e);
    }
    return [];
  });
  const [activeDraftId, setActiveDraftId] = useState<string>('');
  const [isNewDraftModalOpen, setIsNewDraftModalOpen] = useState<boolean>(false);
  const [isWizardOpen, setIsWizardOpen] = useState<boolean>(false);
  const isSwitchingRef = useRef<boolean>(false);

  const saveDraftToBackend = (draft: DocumentDraft) => {
    if (!sessionStorage.getItem('legalassist_access_token')) return;
    if (!draft.id || !draft.templateId || !draft.documentBody) return;
    fetch('/api/drafts', {
      method: 'POST',
      headers: new Headers({ 'Content-Type': 'application/json', ...privateDraftAuthHeaders() }),
      body: JSON.stringify(draft),
    })
      .then(async (res) => {
        if (res.status === 401) {
          clearExpiredAuthSession();
          return;
        }
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setPromptErrorMsg(data?.error || `Failed to save draft to Supabase DB (HTTP ${res.status}).`);
        }
      })
      .catch((e) => console.error('Failed to save draft to backend:', e));
  };

  const deleteDraftFromBackend = (id: string) => {
    if (!sessionStorage.getItem('legalassist_access_token')) return;
    fetch(`/api/drafts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: new Headers({ ...privateDraftAuthHeaders() }),
    })
      .then((res) => {
        if (res.status === 401) clearExpiredAuthSession();
      })
      .catch((e) => console.error('Failed to delete draft from backend:', e));
  };

  // Sync server & telegram drafts live (also triggers immediately upon sign-in).
  useEffect(() => {
    const syncServerDrafts = () => {
      if (!sessionStorage.getItem('legalassist_access_token')) return;
      fetch('/api/drafts', { headers: new Headers({ ...privateDraftAuthHeaders() }) })
        .then(async (res) => {
          if (res.status === 401) {
            clearExpiredAuthSession();
            return null;
          }
          if (!res.ok) return null;
          return res.json();
        })
        .then((serverDrafts: DocumentDraft[] | null) => {
          if (Array.isArray(serverDrafts) && serverDrafts.length > 0) {
            setDrafts((prev) => {
              const existingMap = new Map(prev.map((d) => [d.id, d]));
              let hasChanges = false;
              serverDrafts.forEach((sd) => {
                const existing = existingMap.get(sd.id);
                if (!existing || (sd.updatedAt && (!existing.updatedAt || sd.updatedAt > existing.updatedAt))) {
                  existingMap.set(sd.id, sd);
                  hasChanges = true;
                }
              });
              if (!hasChanges) return prev;
              return Array.from(existingMap.values());
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          if (sessionStorage.getItem('legalassist_access_token')) {
            setHasLoadedServerDrafts(true);
          }
        });
    };

    syncServerDrafts();
    const timer = setInterval(syncServerDrafts, 5000);
    window.addEventListener('legalassist-auth-changed', syncServerDrafts);
    return () => {
      clearInterval(timer);
      window.removeEventListener('legalassist-auth-changed', syncServerDrafts);
    };
  }, []);

  // Active Template
  const activeTemplate = useMemo(() => {
    return templates.find((t) => t.id === selectedTemplateId);
  }, [templates, selectedTemplateId]);

  // Active template drafts list
  const currentTemplateDrafts = useMemo(() => {
    return drafts.filter((d) => d.templateId === selectedTemplateId);
  }, [drafts, selectedTemplateId]);

  // Helper to extract party/client display name for draft title
  const getDraftPartyName = (currentFacts: ClientFacts, fields?: any[]): string => {
    if (!currentFacts) return '';

    // 1. First, check non-empty values of template fields in order
    if (fields && fields.length > 0) {
      for (const f of fields) {
        const keyLower = (f.key || '').toLowerCase();
        const labelLower = (f.label || '').toLowerCase();
        const labelMr = (f.labelMr || '').toLowerCase();

        const isNameField =
          keyLower.includes('name') ||
          labelLower.includes('name') ||
          labelMr.includes('नाव') ||
          keyLower.includes('party') ||
          labelLower.includes('party') ||
          labelMr.includes('पक्ष') ||
          keyLower.includes('client') ||
          keyLower.includes('applicant') ||
          keyLower.includes('deponent') ||
          keyLower.includes('deceased') ||
          labelMr.includes('अर्जदार') ||
          labelMr.includes('मयत');

        if (isNameField) {
          const val = (currentFacts as any)[f.key];
          if (val && typeof val === 'string' && val.trim().length > 0 && val.trim() !== 'मयत नाव' && val.trim() !== '________________________') {
            return val.trim();
          }
        }
      }
    }

    // 2. Next, check standard party names
    if (currentFacts.party1Name && currentFacts.party1Name.trim() && currentFacts.party1Name !== '________________________') {
      return currentFacts.party1Name.trim();
    }
    if (currentFacts.party2Name && currentFacts.party2Name.trim() && currentFacts.party2Name !== '________________________') {
      return currentFacts.party2Name.trim();
    }
    if ((currentFacts as any).deponentNewName && String((currentFacts as any).deponentNewName).trim()) {
      return String((currentFacts as any).deponentNewName).trim();
    }
    if ((currentFacts as any).applicantName && String((currentFacts as any).applicantName).trim()) {
      return String((currentFacts as any).applicantName).trim();
    }
    if ((currentFacts as any).clientName && String((currentFacts as any).clientName).trim()) {
      return String((currentFacts as any).clientName).trim();
    }
    if ((currentFacts as any).fatherOrHusbandName && String((currentFacts as any).fatherOrHusbandName).trim()) {
      return String((currentFacts as any).fatherOrHusbandName).trim();
    }
    if ((currentFacts as any).deceasedName && String((currentFacts as any).deceasedName).trim() && String((currentFacts as any).deceasedName).trim() !== 'मयत नाव') {
      return String((currentFacts as any).deceasedName).trim();
    }

    return '';
  };

  const switchDraft = (draftId: string, targetTmpl?: LegalTemplate) => {
    const target = drafts.find((d) => d.id === draftId);
    if (target) {
      isSwitchingRef.current = true;
      setActiveDraftId(target.id);
      const draftFacts = { ...(target.facts || {}) };
      draftFacts.todaysDate = getMarathiTodayDate();
      setFacts(draftFacts);

      const tmpl = targetTmpl || templates.find((t) => t.id === target.templateId) || activeTemplate;
      let bodyToSet = target.documentBody || '';
      if ((!bodyToSet || (tmpl && target.templateId !== tmpl.id)) && tmpl) {
        bodyToSet = replacePlaceholdersInHtml(tmpl.templateText || '', draftFacts, tmpl);
      }

      setDocumentBody(bodyToSet);

      if (docRichEditorRef.current && docEditorMode === 'visual') {
        docRichEditorRef.current.innerHTML = formatDocToHtml(bodyToSet, tmpl);
      }

      setTimeout(() => {
        isSwitchingRef.current = false;
      }, 100);
    }
  };

  // Ensure active draft exists when selected template changes (or after initial cloud drafts finish loading).
  useEffect(() => {
    if (!selectedTemplateId || templates.length === 0) return;
    if (isPrivateDraftSession && !hasLoadedServerDrafts) return;

    const targetTemplate = templates.find((t) => t.id === selectedTemplateId);
    if (!targetTemplate) return;

    const existingForTemplate = drafts.filter((d) => d.templateId === selectedTemplateId);

    if (existingForTemplate.length === 0) {
      isSwitchingRef.current = true;
      const newId = `draft_${Date.now()}`;

      // Initialize fresh facts for new template
      const freshFacts: ClientFacts = {};
      if (facts.advocateName) freshFacts.advocateName = facts.advocateName;
      if (facts.advocateAddress) freshFacts.advocateAddress = facts.advocateAddress;
      if (facts.advocateParty1) freshFacts.advocateParty1 = facts.advocateParty1;
      if (facts.courtCity) freshFacts.courtCity = facts.courtCity;
      if (facts.courtName) freshFacts.courtName = facts.courtName;

      if (targetTemplate.fields) {
        targetTemplate.fields.forEach((f) => {
          (freshFacts as any)[f.key] = f.defaultValue !== undefined ? f.defaultValue : '';
        });
      }

      // Always guarantee {todaysDate} uses current system date in DD-MON-YYYY with English numbers
      freshFacts.todaysDate = getMarathiTodayDate();

      const partyName = getDraftPartyName(freshFacts, targetTemplate.fields);
      const initialBody = replacePlaceholdersInHtml(targetTemplate.templateText || '', freshFacts, targetTemplate);
      const initialDraft: DocumentDraft = {
        id: newId,
        name: partyName ? `Draft #1 (${partyName})` : `Draft #1`,
        templateId: selectedTemplateId,
        facts: freshFacts,
        documentBody: initialBody,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setDrafts((prev) => [...prev, initialDraft]);
      setActiveDraftId(newId);
      setFacts(freshFacts);
      setDocumentBody(initialBody);

      if (docRichEditorRef.current && docEditorMode === 'visual') {
        docRichEditorRef.current.innerHTML = formatDocToHtml(initialBody, targetTemplate);
      }

      saveDraftToBackend(initialDraft);

      setTimeout(() => {
        isSwitchingRef.current = false;
      }, 100);
    } else {
      const activeForNewTemplate = existingForTemplate.find((d) => d.id === activeDraftId) || existingForTemplate[0];
      switchDraft(activeForNewTemplate.id, targetTemplate);
    }
  }, [selectedTemplateId, templates, isPrivateDraftSession, hasLoadedServerDrafts]);

  // Switch the browser-side draft cache when Supabase Auth user changes; never mix users' drafts.
  useEffect(() => {
    const handleAuthChanged = () => {
      isSwitchingRef.current = true;
      setActiveDraftId('');
      try {
        const token = sessionStorage.getItem('legalassist_access_token');
        const owner = sessionStorage.getItem('legalassist_user_id');
        const signedIn = Boolean(token && owner);
        setIsPrivateDraftSession(signedIn);
        setAuthEmail(signedIn ? sessionStorage.getItem('legalassist_user_email') || '' : '');
        if (signedIn) {
          // Private documents are server-backed only; do not cache case contents in localStorage.
          setHasLoadedServerDrafts(false);
          setDrafts([]);
        } else {
          setHasLoadedServerDrafts(true);
          const saved = localStorage.getItem('juris_copilot_drafts_v1');
          setDrafts(saved ? JSON.parse(saved) : []);
        }
      } catch {
        setHasLoadedServerDrafts(true);
        setDrafts([]);
      }
      setTimeout(() => { isSwitchingRef.current = false; }, 100);
    };
    window.addEventListener('legalassist-auth-changed', handleAuthChanged);
    return () => window.removeEventListener('legalassist-auth-changed', handleAuthChanged);
  }, []);

  // Sync local drafts across tabs/windows in the same browser profile.
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key !== LOCAL_STORAGE_DRAFTS_KEY) return;
      if (sessionStorage.getItem('legalassist_user_id')) return;
      try {
        const parsed = e.newValue ? JSON.parse(e.newValue) : [];
        if (Array.isArray(parsed)) {
          setDrafts(parsed);
        }
      } catch {
        // Ignore malformed storage data.
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // Persist drafts array in the current user's local cache.
  useEffect(() => {
    if (sessionStorage.getItem('legalassist_user_id')) return;
    try {
      localStorage.setItem(LOCAL_STORAGE_DRAFTS_KEY, JSON.stringify(drafts));
    } catch (e) {
      console.error('Failed to save drafts:', e);
      setPromptErrorMsg('Could not save draft in browser storage (storage may be full). Please delete old drafts or export DOCX/PDF.');
    }
  }, [drafts, isPrivateDraftSession]);

  // Auto-initialize prompt questionnaire when template changes (referencing active selected template)
  useEffect(() => {
    if (activeTemplate && lastLoadedTemplateIdRef.current !== activeTemplate.id) {
      lastLoadedTemplateIdRef.current = activeTemplate.id;
      const q = getQuestionnaireForTemplate(activeTemplate);
      setPromptText(q.samplePrompt || q.blankPrompt);
    }
  }, [activeTemplate]);

  // Generate draft document using the same AI drafting engine & system prompt as /ailegalstudio
  const handleGenerateFromPrompt = async () => {
    const trimmedPrompt = promptText.trim();
    if (trimmedPrompt.length < 10) {
      setPromptErrorMsg('कृपया घटनाक्रम / प्रकरणाचा तपशील कमीत कमी १० अक्षरांमध्ये प्रविष्ट करा.');
      return;
    }
    if (!activeTemplate) return;

    setIsGeneratingFromPrompt(true);
    setPromptSuccessMsg(null);
    setPromptErrorMsg(null);
    setPromptTokenUsage(null);

    try {
      const language = activeTemplate.language === 'mr' ? 'mr' : activeTemplate.language === 'en' ? 'en' : 'bilingual';
      const customPrompt = systemPromptOverride.trim() !== defaultSystemPrompt.trim()
        ? systemPromptOverride
        : undefined;

      const res = await fetch('/api/ai/draft/export-direct/docx', {
        method: 'POST',
        headers: new Headers({
          'Content-Type': 'application/json',
          ...(apiKey ? { 'x-gemini-api-key': apiKey } : {}),
        }),
        body: JSON.stringify({
          prompt: trimmedPrompt,
          documentType: activeTemplate.titleMr || activeTemplate.title,
          language,
          templateText: activeTemplate.templateText || '',
          jurisdiction: 'Maharashtra, India',
          paperSize,
          previewOnly: true,
          ...(customPrompt ? { systemPromptOverride: customPrompt } : {}),
        }),
      });

      if (!res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData?.error || `Server returned ${res.status}`);
        }
        if (res.status === 504 || res.status === 502 || res.status === 408) {
          throw new Error(`The server timed out (HTTP ${res.status}). Try again or shorten the template/prompt.`);
        }
        throw new Error(`AI drafting failed (HTTP ${res.status}).`);
      }

      const data = await res.json();
      const generatedHtml = String(data?.content || '').trim();
      if (!generatedHtml) {
        throw new Error('The AI provider returned an empty draft.');
      }

      if (data?.usage) {
        setPromptTokenUsage({
          input: Number(data.usage.inputTokens || 0),
          output: Number(data.usage.outputTokens || 0),
          total: Number(data.usage.totalTokens || 0),
        });
      }

      setDocumentBody(generatedHtml);
      setDocumentTitle(activeTemplate.titleMr || activeTemplate.title);
      if (docRichEditorRef.current) {
        docRichEditorRef.current.innerHTML = generatedHtml;
      }

      // Immediately persist the generated pleading into the active draft (or create one if missing).
      const promptSnippet = trimmedPrompt.replace(/\s+/g, ' ').slice(0, 32).trim();
      const nowIso = new Date().toISOString();
      const targetDraftId = activeDraftId || `draft_${Date.now()}`;
      const existingDraft = drafts.find((d) => d.id === targetDraftId);
      const cleanFacts = { ...facts };
      delete (cleanFacts as any).id;
      delete (cleanFacts as any).templateId;
      delete (cleanFacts as any).name;
      delete (cleanFacts as any).createdAt;
      delete (cleanFacts as any).updatedAt;
      delete (cleanFacts as any).template;

      const partyName = getDraftPartyName(cleanFacts, activeTemplate?.fields);
      const tmplDrafts = drafts.filter((item) => item.templateId === activeTemplate.id);
      const existingIdx = tmplDrafts.findIndex((item) => item.id === targetDraftId);
      const draftNumber = existingIdx >= 0 ? existingIdx + 1 : tmplDrafts.length + 1;
      const baseName = `Draft #${draftNumber}`;
      const labelDetail = partyName || promptSnippet;
      const nextName = labelDetail ? `${baseName} (${labelDetail})` : baseName;

      const savedDraft: DocumentDraft = existingDraft
        ? {
            ...existingDraft,
            name: nextName,
            facts: cleanFacts,
            documentBody: generatedHtml,
            updatedAt: nowIso,
          }
        : {
            id: targetDraftId,
            name: nextName,
            templateId: activeTemplate.id,
            facts: cleanFacts,
            documentBody: generatedHtml,
            createdAt: nowIso,
            updatedAt: nowIso,
          };

      if (!activeDraftId) {
        setActiveDraftId(targetDraftId);
      }
      setDrafts((prev) => {
        const exists = prev.some((d) => d.id === targetDraftId);
        return exists
          ? prev.map((d) => (d.id === targetDraftId ? savedDraft : d))
          : [...prev, savedDraft];
      });
      saveDraftToBackend(savedDraft);

      setPromptSuccessMsg(`✅ ${activeTemplate.title} मसुदा AI ने यशस्वीरित्या तयार केला!`);
      setTimeout(() => setPromptSuccessMsg(null), 5000);
      if (effectiveDevice !== 'desktop') {
        setTabletTab('canvas');
      }
    } catch (err: any) {
      console.error('AI Generate Pleading failed:', err);
      setPromptErrorMsg(err?.message || 'Unable to generate pleading with AI. Please check your Gemini API key and try again.');
    } finally {
      setIsGeneratingFromPrompt(false);
    }
  };

  // Auto-sync active draft's facts & documentBody whenever facts or documentBody change
  useEffect(() => {
    if (!activeDraftId || isSwitchingRef.current) return;
    const existing = drafts.find((d) => d.id === activeDraftId);
    if (!existing) return;

    const partyName = getDraftPartyName(facts, activeTemplate?.fields);
    const tmplDrafts = drafts.filter((item) => item.templateId === existing.templateId);
    const index = tmplDrafts.findIndex((item) => item.id === existing.id);
    const baseName = `Draft #${index >= 0 ? index + 1 : 1}`;
    const displayName = partyName ? `${baseName} (${partyName})` : existing.name || baseName;

    const cleanFacts = { ...facts };
    delete (cleanFacts as any).id;
    delete (cleanFacts as any).templateId;
    delete (cleanFacts as any).name;
    delete (cleanFacts as any).createdAt;
    delete (cleanFacts as any).updatedAt;
    delete (cleanFacts as any).template;

    const hasChanged =
      existing.documentBody !== documentBody ||
      existing.name !== displayName ||
      JSON.stringify(existing.facts) !== JSON.stringify(cleanFacts);
    if (!hasChanged) return;

    const updatedDraft: DocumentDraft = {
      ...existing,
      name: displayName,
      facts: cleanFacts,
      documentBody,
      updatedAt: new Date().toISOString(),
    };

    setDrafts((prev) => prev.map((d) => (d.id === activeDraftId ? updatedDraft : d)));
    saveDraftToBackend(updatedDraft);
  }, [facts, documentBody, activeDraftId, activeTemplate]);

  const handleCreateNewDraft = (
    mode: 'duplicate' | 'fresh' = 'fresh',
    customPartyName?: string,
    initialBodyText?: string
  ) => {
    if (!selectedTemplateId || !activeTemplate) return;

    isSwitchingRef.current = true;
    const count = currentTemplateDrafts.length + 1;
    const newId = `draft_${Date.now()}`;

    let newFacts: ClientFacts;
    if (mode === 'duplicate') {
      newFacts = { ...facts };
    } else {
      const freshFacts: ClientFacts = {};
      if (facts.advocateName) freshFacts.advocateName = facts.advocateName;
      if (facts.advocateAddress) freshFacts.advocateAddress = facts.advocateAddress;
      if (facts.advocateParty1) freshFacts.advocateParty1 = facts.advocateParty1;
      if (facts.courtCity) freshFacts.courtCity = facts.courtCity;
      if (facts.courtName) freshFacts.courtName = facts.courtName;

      if (activeTemplate.fields) {
        activeTemplate.fields.forEach((f) => {
          (freshFacts as any)[f.key] = f.defaultValue !== undefined ? f.defaultValue : '';
        });
      }
      if (customPartyName) {
        freshFacts.party1Name = customPartyName;
      }
      newFacts = freshFacts;
    }

    const partyName = customPartyName || getDraftPartyName(newFacts, activeTemplate.fields);
    const displayName = partyName ? `Draft #${count} (${partyName})` : `Draft #${count}`;

    const bodyToUse =
      initialBodyText !== undefined && initialBodyText !== null && initialBodyText.trim().length > 0
        ? initialBodyText
        : replacePlaceholdersInHtml(activeTemplate.templateText || '', newFacts);

    const newDraft: DocumentDraft = {
      id: newId,
      name: displayName,
      templateId: selectedTemplateId,
      facts: newFacts,
      documentBody: bodyToUse,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setDrafts((prev) => [...prev, newDraft]);
    setActiveDraftId(newId);
    setFacts(newFacts);
    setDocumentBody(bodyToUse);
    saveDraftToBackend(newDraft);
    setIsNewDraftModalOpen(false);

    setTimeout(() => {
      isSwitchingRef.current = false;
    }, 50);
  };

  const handleDeleteDraft = (draftId: string) => {
    const remaining = drafts.filter((d) => d.id !== draftId);
    setDrafts(remaining);
    deleteDraftFromBackend(draftId);

    const remainingForTemplate = remaining.filter((d) => d.templateId === selectedTemplateId);
    if (remainingForTemplate.length > 0) {
      const next = remainingForTemplate[remainingForTemplate.length - 1];
      switchDraft(next.id);
    }
  };

  const [compliance, setCompliance] = useState<ComplianceCheckResult>({
    passed: false,
    totalChecks: 0,
    passedChecks: 0,
    checks: [],
  });

  // Load Templates from Backend
  const reloadTemplates = async () => {
    try {
      const res = await fetch('/api/templates');
      if (res.ok) {
        const data = await res.json();
        setTemplates(data);
      }
    } catch (err) {
      console.error('Failed to load templates:', err);
    }
  };

  useEffect(() => {
    reloadTemplates();
  }, []);

  // Audit compliance & render initial document body ONLY IF body is empty
  useEffect(() => {
    const checkComplianceAndInitialRender = async () => {
      if (!selectedTemplateId) return;
      try {
        const res = await fetch('/api/documents/render', {
          method: 'POST',
          headers: ({ 'Content-Type': 'application/json' } as Record<string, string>),
          body: JSON.stringify({ templateId: selectedTemplateId, facts }),
        });
        if (res.ok) {
          const data = await res.json();
          setCompliance(data.compliance);
          setDocumentBody((prev) => {
            if (!prev || !prev.trim()) {
              return replacePlaceholdersInHtml(data.text || '', facts);
            }
            return prev;
          });
        }
      } catch (err) {
        console.error('Failed to audit compliance:', err);
      }
    };
    checkComplianceAndInitialRender();
  }, [selectedTemplateId, facts]);

  // Keep documentTitle in sync with activeTemplate title
  useEffect(() => {
    if (activeTemplate?.title) {
      setDocumentTitle(activeTemplate.title);
    }
  }, [activeTemplate]);

  // 1. Give the Copilot context about the active legal document and client facts
  useCopilotReadable({
    description: 'The active legal document draft, including template title, category, language, and current complete body text with all tables and formatting.',
    value: {
      templateId: selectedTemplateId,
      templateTitle: activeTemplate?.title || documentTitle,
      title: activeTemplate?.title || documentTitle,
      category: activeTemplate?.category,
      language: activeTemplate?.language,
      documentBody: documentBody || '',
    },
  });

  useCopilotReadable({
    description: 'The current client and case facts entered into the legal drafting wizard.',
    value: facts,
  });

  useCopilotReadable({
    description: 'Current statutory and court compliance checklist results.',
    value: compliance,
  });

  // NOTE: apiKey is already passed via CopilotKit headers prop in App.tsx (x-gemini-api-key).
  // We also expose it in readable so the backend can extract it from the request body.
  useCopilotReadable({
    description: 'Gemini API key for AI Copilot chat service',
    value: { apiKey },
  });

  // 2. Register frontend actions the Copilot can perform directly on the UI
  useCopilotAction({
    name: 'createNewDraft',
    description: 'Creates a new draft within the active template for a client/party and immediately displays it in Split View / Draft View.',
    parameters: [
      {
        name: 'partyName',
        type: 'string',
        description: 'Primary party or complainant/applicant name for the new draft (e.g. Amit Mahajan)',
      },
      {
        name: 'documentText',
        type: 'string',
        description: 'Optional initial revised text or content for the new draft',
      },
    ],
    handler: async ({ partyName, documentText }) => {
      handleCreateNewDraft('fresh', partyName, documentText);
      return `New draft created and displayed in Split View / Draft View${partyName ? ` for ${partyName}` : ''}.`;
    },
  });

  useCopilotAction({
    name: 'updateDocumentBody',
    description: 'Updates or rewrites the active text content of the legal document directly in the editor. ALWAYS edit tables in-place (updating <td> cells or adding <tr> rows). NEVER duplicate or add new tables when revising existing table data. ALWAYS preserve all tables (<table>...</table>, rows, columns, borders), source formatting, paragraph spacing, and line breaks without stripping or collapsing them.',
    parameters: [
      {
        name: 'newBodyText',
        type: 'string',
        description: 'The revised complete legal document HTML text. You MUST edit existing tables in-place without adding duplicate tables, and preserve all table styling, source formatting, margins, and spacing.',
        required: true,
      },
    ],
    handler: async ({ newBodyText }) => {
      let safeHtml = newBodyText;

      // Table Preservation Guard: Ensure tables from the active document are never accidentally lost
      // Only restore if the AI genuinely dropped/omitted a table (i.e. revised document has fewer tables than original)
      const origTables = (documentBody || '').match(/<table[\s\S]*?<\/table>/gi) || [];
      const revisedTables = (safeHtml || '').match(/<table[\s\S]*?<\/table>/gi) || [];

      // If the revised document already contains at least as many tables as the original,
      // all tables are preserved and were edited in-place. DO NOT inject duplicate tables!
      if (origTables.length > 0 && revisedTables.length < origTables.length) {
        for (let i = 0; i < origTables.length; i++) {
          const tableHtml = origTables[i];
          const tableText = tableHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
          const words = tableText.split(/\s+/).filter(w => w.length > 2);
          const sampleWords = words.slice(0, 5);
          const hasWordsInRevised = sampleWords.length > 0 && sampleWords.some(w => safeHtml.includes(w));
          const hasTable = safeHtml.includes(tableHtml) || hasWordsInRevised;

          const currentCount = (safeHtml.match(/<table[\s\S]*?<\/table>/gi) || []).length;
          if (!hasTable && currentCount < origTables.length) {
            console.warn(`Restoring table #${i + 1} genuinely missing from AI revision...`);
            const tablePos = documentBody.indexOf(tableHtml);
            let inserted = false;

            if (tablePos > 0) {
              const beforeSlice = documentBody.substring(Math.max(0, tablePos - 300), tablePos);
              const lastTagMatch = beforeSlice.match(/<p[^>]*>[\s\S]*?<\/p>|<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>/gi);
              if (lastTagMatch && lastTagMatch.length > 0) {
                const anchorHtml = lastTagMatch[lastTagMatch.length - 1];
                const anchorText = anchorHtml.replace(/<[^>]+>/g, '').trim();
                if (anchorText && anchorText.length > 5 && safeHtml.includes(anchorText)) {
                  const pos = safeHtml.indexOf(anchorText);
                  const tagEnd = safeHtml.indexOf('</p>', pos);
                  const hEnd = safeHtml.indexOf('</h', pos);
                  let insertAt = -1;
                  if (tagEnd !== -1 && (hEnd === -1 || tagEnd < hEnd)) insertAt = tagEnd + 4;
                  else if (hEnd !== -1) insertAt = safeHtml.indexOf('>', hEnd) + 1;

                  if (insertAt > 0) {
                    safeHtml = safeHtml.substring(0, insertAt) + '\n' + tableHtml + '\n' + safeHtml.substring(insertAt);
                    inserted = true;
                  }
                }
              }
            }

            if (!inserted) {
              const signMatch = safeHtml.search(/(?:<p[^>]*>\s*(?:सत्यप्रतिज्ञा|सही|स्वाक्षरी|IN WITNESS WHEREOF|VERIFICATION|दिनांक|स्थळ))/i);
              if (signMatch > 0) {
                safeHtml = safeHtml.substring(0, signMatch) + '\n' + tableHtml + '\n' + safeHtml.substring(signMatch);
              } else {
                safeHtml = safeHtml + '\n' + tableHtml;
              }
            }
          }
        }
      }

      // Update React state
      setDocumentBody(safeHtml);
      // Also sync the contenteditable rich-text editor so the visual view updates immediately
      if (docRichEditorRef.current && docEditorMode === 'visual') {
        docRichEditorRef.current.innerHTML = safeHtml;
      }
      return 'Document updated in editor — tables and source formatting maintained.';
    },
  });

  useCopilotAction({
    name: 'populateClientForm',
    description: 'Populates client and case details into the wizard form fields and updates the document.',
    parameters: [
      {
        name: 'party1Name',
        type: 'string',
        description: 'Husband / Applicant 1 full name',
      },
      {
        name: 'party2Name',
        type: 'string',
        description: 'Wife / Applicant 2 married name',
      },
      {
        name: 'party2MaidenName',
        type: 'string',
        description: 'Wife maiden name before marriage',
      },
      {
        name: 'marriageDate',
        type: 'string',
        description: 'Date of marriage (dd/mm/yyyy)',
      },
      {
        name: 'separationDate',
        type: 'string',
        description: 'Date or duration of separation',
      },
      {
        name: 'alimonyAmount',
        type: 'string',
        description: 'Alimony amount agreed in figures',
      },
      {
        name: 'alimonyNil',
        type: 'boolean',
        description: 'True if wife waives alimony permanently',
      },
      {
        name: 'courtCity',
        type: 'string',
        description: 'Court jurisdiction city e.g. Amalner or Jalgaon',
      },
    ],
    handler: async (extractedFields) => {
      setFacts((prev) => ({
        ...prev,
        ...extractedFields,
      }));
      return 'Client details updated in form successfully.';
    },
  });

  useCopilotAction({
    name: 'insertLegalClause',
    description: 'Inserts a standard or custom legal clause into the active document draft.',
    parameters: [
      {
        name: 'clauseTitle',
        type: 'string',
        description: 'Title of the clause being inserted',
        required: true,
      },
      {
        name: 'clauseText',
        type: 'string',
        description: 'The exact legal clause text to insert',
        required: true,
      },
    ],
    handler: async ({ clauseTitle, clauseText }) => {
      setDocumentBody((prev) => `${prev}\n\n/* ${clauseTitle} */\n${clauseText}`);
      return `Clause "${clauseTitle}" appended to draft successfully.`;
    },
  });

  const handleTranslateDocument = async (targetLang?: 'en' | 'mr') => {
    if (!documentBody || isTranslating) return;

    if (!apiKey || apiKey.trim().length < 5) {
      alert('Please configure your Gemini API key in Settings (⚙️) to perform Gemini 3.7 Flash document translation.');
      setIsSettingsOpen(true);
      return;
    }

    setIsTranslating(true);
    try {
      const selection = window.getSelection();
      const selectedText = selection && selection.rangeCount > 0 ? selection.toString() : '';
      const textToTranslate = selectedText.trim().length > 0 ? selectedText : documentBody;
      
      const hasDevanagari = /[अ-ह\u0900-\u097F]/i.test(textToTranslate);
      const chosenLang = targetLang || (hasDevanagari ? 'en' : 'mr');
      const res = await fetch('/api/copilot/translate', {
        method: 'POST',
        headers: ({ 'Content-Type': 'application/json' } as Record<string, string>),
        body: JSON.stringify({
          documentBody: textToTranslate,
          targetLanguage: chosenLang,
          apiKey
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.translated) {
          if (selectedText.trim().length > 0 && docEditorMode === 'visual') {
            document.execCommand('insertText', false, data.translated);
            if (docRichEditorRef.current) setDocumentBody(docRichEditorRef.current.innerHTML);
          } else {
            setDocumentBody(data.translated);
          }
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(`Gemini 3.7 Flash Translation Error: ${errData.error || errData.details || 'Failed to translate document'}`);
      }
    } catch (err: any) {
      console.error('Translation error:', err);
      alert(`Translation Error: ${err?.message || 'Failed to connect to backend'}`);
    } finally {
      setIsTranslating(false);
    }
  };

  const [isCheckingGrammar, setIsCheckingGrammar] = useState(false);
  const handleGrammarCheck = async () => {
    if (!documentBody || isCheckingGrammar) return;
    setIsCheckingGrammar(true);
    try {
      const res = await fetch('/api/copilot/grammar', {
        method: 'POST',
        headers: ({ 'Content-Type': 'application/json' } as Record<string, string>),
        body: JSON.stringify({ documentBody, apiKey, templateTitle: activeTemplate?.title })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.corrected) {
          setDocumentBody(data.corrected);
          if (docRichEditorRef.current && docEditorMode === 'visual') {
            docRichEditorRef.current.innerHTML = data.corrected;
          }
          alert('Grammar and formal legal style check complete. Document updated.');
        }
      }
    } catch (err: any) {
      console.error(err);
      alert('Grammar check failed: ' + err.message);
    } finally {
      setIsCheckingGrammar(false);
    }
  };

  const handleClearHighlights = () => {
    const currentHtml = docEditorMode === 'visual' && docRichEditorRef.current ? docRichEditorRef.current.innerHTML : documentBody;
    const cleanHtml = currentHtml.replace(/<mark[^>]*>([\s\S]*?)<\/mark>/gi, '$1');
    setDocumentBody(cleanHtml);
    if (docRichEditorRef.current && docEditorMode === 'visual') {
      docRichEditorRef.current.innerHTML = cleanHtml;
    }
  };

  const [isDraftingClause, setIsDraftingClause] = useState(false);
  const handleDraftClause = async () => {
    const promptText = window.prompt("✍️ AI Marathi Clause Drafter\n\nDescribe the clause you want to generate (e.g., 'alimony waiver of 5 lakhs'):");
    if (!promptText || !promptText.trim()) return;
    
    setIsDraftingClause(true);
    try {
      const res = await fetch('/api/copilot/draft-clause', {
        method: 'POST',
        headers: ({ 'Content-Type': 'application/json' } as Record<string, string>),
        body: JSON.stringify({ prompt: promptText, apiKey, templateTitle: activeTemplate?.title })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.clauseHTML) {
          if (docEditorMode === 'visual' && docRichEditorRef.current) {
            docRichEditorRef.current.focus();
            document.execCommand('insertHTML', false, data.clauseHTML);
            setDocumentBody(docRichEditorRef.current.innerHTML);
          } else {
            setDocumentBody(prev => prev + '\n\n' + data.clauseHTML);
          }
        }
      }
    } catch (err: any) {
      console.error(err);
      alert('Failed to draft clause: ' + err.message);
    } finally {
      setIsDraftingClause(false);
    }
  };

  useCopilotAction({
    name: 'translateDocument',
    description: 'Translates the active legal document between English and Marathi (Devanagari) while preserving HTML formatting.',
    parameters: [
      {
        name: 'targetLanguage',
        type: 'string',
        description: 'The target language: "en" for English or "mr" for Marathi',
        required: true,
      },
    ],
    handler: async ({ targetLanguage }) => {
      const lang = targetLanguage === 'mr' ? 'mr' : 'en';
      await handleTranslateDocument(lang);
      return `Document translated into ${lang === 'en' ? 'English' : 'Marathi'} successfully.`;
    },
  });

  useCopilotAction({
    name: 'selectTemplate',
    description: 'Switches the active legal template (e.g. divorce-13b-mr, period-waive-mr, mutual-nda, legal-notice-recovery).',
    parameters: [
      {
        name: 'templateId',
        type: 'string',
        description: 'The ID of the template to activate',
        required: true,
      },
    ],
    handler: async ({ templateId }) => {
      setSelectedTemplateId(templateId);
      return `Template changed to ${templateId}.`;
    },
  });

  // 3. AI-powered smart chat suggestions — updates when active template changes
  const templateName = activeTemplate?.title || documentTitle;
  useCopilotChatSuggestions(
    {
      instructions: `You are JurisCopilot, an AI legal drafting assistant for Indian advocates.
Active template: "${templateName}".
Generate 4 highly specific, practical suggestions the advocate can click to use right now.
Examples for divorce: "Add alimony waiver clause", "Check Bombay HC compliance".
Examples for NDA: "Draft confidentiality clause", "Add governing law clause".
Always include: one to fill client details, one to audit compliance, one template-specific clause, one to translate.`,
    },
    [selectedTemplateId]
  );

  // 4. AI-powered statutory compliance audit action
  useCopilotAction({
    name: 'aiAuditDocument',
    description: 'Runs a deep AI-powered statutory compliance audit on the active legal document using Gemini and shows detailed pass/fail/warning results.',
    parameters: [],
    handler: async () => {
      if (!documentBody) return 'No document to audit. Please generate a draft first.';
      try {
        const res = await fetch('/api/copilot/ai-audit', {
          method: 'POST',
          headers: ({ 'Content-Type': 'application/json' } as Record<string, string>),
          body: JSON.stringify({
            templateId: selectedTemplateId,
            templateTitle: activeTemplate?.title || documentTitle,
            documentBody,
            facts,
            apiKey
          })
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          return `⚠️ AI Audit failed: ${err.error || 'Unknown error'}`;
        }
        const data = await res.json();
        const lines: string[] = [];
        lines.push(`## 🔍 AI Compliance Audit — ${activeTemplate?.title || documentTitle}`);
        lines.push(`**Compliance Score: ${data.score ?? 0}/100**`);
        lines.push(`\n${data.summary || ''}`);
        if (data.passed?.length) lines.push(`\n### ✅ Passed (${data.passed.length})\n${data.passed.map((p: string) => `• ${p}`).join('\n')}`);
        if (data.warnings?.length) lines.push(`\n### ⚠️ Warnings (${data.warnings.length})\n${data.warnings.map((w: string) => `• ${w}`).join('\n')}`);
        if (data.failed?.length) lines.push(`\n### ❌ Missing/Failed (${data.failed.length})\n${data.failed.map((f: string) => `• ${f}`).join('\n')}`);
        return lines.join('\n');
      } catch (err: any) {
        return `⚠️ AI Audit error: ${err?.message || 'Failed to connect to backend'}`;
      }
    }
  });

  // Handle Input Changes in Facts Form
  const handleFactChange = (key: keyof ClientFacts, value: any) => {
    setFacts((prev) => {
      const updated = { ...prev, [key]: value };

      // Intelligently sync custodyWith when childrenDetails is modified
      if (key === 'childrenDetails') {
        const valStr = String(value || '').trim().toLowerCase();
        const hasKids = valStr.length > 0 &&
          !valStr.includes('नाही') &&
          !valStr.includes('no') &&
          !valStr.includes('nil') &&
          !valStr.includes('none') &&
          !valStr.includes('शून्य');

        if (hasKids && (prev.custodyWith === 'na' || !prev.custodyWith)) {
          updated.custodyWith = 'wife'; // Default to mother when kids are specified
        } else if (!hasKids && prev.custodyWith !== 'na') {
          updated.custodyWith = 'na'; // Set to N/A when no children
        }
      }

      return updated;
    });
  };

  // Extract from Notes Handler & Immediate Draft Regeneration
  const handleExtractNotes = async (rawNotes: string) => {
    setIsExtracting(true);
    try {
      // 1. Direct deterministic key-value extraction from notes lines
      const localFacts = parseKeyValueNotes(rawNotes, activeTemplate?.fields);

      // 2. Call backend copilot extract (AI + regex)
      let backendFacts: Record<string, any> = {};
      try {
        const res = await fetch('/api/copilot/extract', {
          method: 'POST',
          headers: ({ 'Content-Type': 'application/json' } as Record<string, string>),
          body: JSON.stringify({ rawNotes, apiKey, templateId: selectedTemplateId }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.facts) {
            backendFacts = data.facts;
          }
        }
      } catch (e) {
        console.warn('Backend copilot extract failed, using local facts:', e);
      }

      // Merge current facts, backend facts, and explicit local key-value edits
      const mergedFacts = { ...facts, ...backendFacts, ...localFacts };
      delete (mergedFacts as any).id;
      delete (mergedFacts as any).templateId;
      delete (mergedFacts as any).name;
      delete (mergedFacts as any).createdAt;
      delete (mergedFacts as any).updatedAt;
      delete (mergedFacts as any).template;
      delete (mergedFacts as any).draftId;

      setFacts(mergedFacts);

      // Force immediate re-render of document draft with newly extracted facts
      const renderRes = await fetch('/api/documents/render', {
        method: 'POST',
        headers: ({ 'Content-Type': 'application/json' } as Record<string, string>),
        body: JSON.stringify({ templateId: selectedTemplateId, facts: mergedFacts }),
      });
      if (renderRes.ok) {
        const renderData = await renderRes.json();
        setDocumentBody(renderData.text);
        setCompliance(renderData.compliance);
      }
    } catch (err) {
      console.error('Failed to extract facts:', err);
    } finally {
      setIsExtracting(false);
    }
  };

  // Insert or replace family tree in draft and client facts
  const handleInsertFamilyTree = (treeHtml: string, treeData?: any) => {
    const newFacts = {
      ...facts,
      familyTree: treeHtml,
      familyTreeData: treeData,
    };
    setFacts(newFacts);

    const hasPlaceholder =
      documentBody.includes('{familyTree}') ||
      documentBody.includes('{family_tree}') ||
      documentBody.includes('{वंशावळ}') ||
      documentBody.includes('{वंशावृक्ष}');

    if (hasPlaceholder) {
      const updated = documentBody
        .replace(/\{familyTree\}/gi, treeHtml)
        .replace(/\{family_tree\}/gi, treeHtml)
        .replace(/\{वंशावळ\}/gi, treeHtml)
        .replace(/\{वंशावृक्ष\}/gi, treeHtml);
      setDocumentBody(updated);
      if (docRichEditorRef.current) {
        docRichEditorRef.current.innerHTML = updated;
      }
    } else if (docRichEditorRef.current) {
      const existing = docRichEditorRef.current.innerHTML;
      const combined = existing + '\n' + treeHtml;
      docRichEditorRef.current.innerHTML = combined;
      setDocumentBody(combined);
    } else {
      setDocumentBody((prev) => prev + '\n' + treeHtml);
    }
  };

  // Export to Word .docx
  const handleExportDocx = async () => {
    setIsExporting(true);
    try {
      const contentToExport =
        docEditorMode === 'visual' && docRichEditorRef.current
          ? docRichEditorRef.current.innerHTML
          : documentBody;

      const res = await fetch('/api/documents/export/docx', {
        method: 'POST',
        headers: ({ 'Content-Type': 'application/json' } as Record<string, string>),
        body: JSON.stringify({
          title: activeTemplate?.title || documentTitle,
          content: contentToExport,
          isDevanagari: activeTemplate?.language === 'mr',
          paperSize,
        }),
      });

      if (res.ok) {
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const filename = `${(activeTemplate?.id || 'Legal_Doc')}_${facts.party1Name || 'draft'}.docx`.replace(/[^a-zA-Z0-9_.]/g, '_');
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        a.remove();
      }
    } catch (err) {
      console.error('Export failed:', err);
    } finally {
      setIsExporting(false);
    }
  };

  // Copy to clipboard
  const handleCopy = () => {
    navigator.clipboard.writeText(documentBody);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Print Document
  const handlePrint = () => {
    if (paperSize === 'legal') {
      document.body.classList.add('paper-legal-print');
      document.body.classList.remove('paper-a4-print');
    } else {
      document.body.classList.add('paper-a4-print');
      document.body.classList.remove('paper-legal-print');
    }
    if (docEditorMode === 'code') {
      if (docRichEditorRef.current) {
        docRichEditorRef.current.innerHTML = formatDocToHtml(documentBody);
      }
      setDocEditorMode('visual');
    }
    if (docRichEditorRef.current) {
      const pbEls = docRichEditorRef.current.querySelectorAll('.page-break');
      pbEls.forEach((el) => {
        el.removeAttribute('style');
        el.innerHTML = '';
      });
    }
    setTimeout(() => {
      window.print();
    }, 150);
  };


  // Sync default field values whenever selected template changes
  useEffect(() => {
    if (!activeTemplate) return;
    const fieldsToSync = [...(activeTemplate.fields || [])];

    // Automatically inject courtCity & courtName if courtApplicable or referenced in templateText
    const text = activeTemplate.templateText || '';
    if (activeTemplate.courtApplicable !== false || text.includes('{courtName}') || text.includes('{courtCity}')) {
      if (!fieldsToSync.some((f) => f.key === 'courtCity')) {
        fieldsToSync.push({ key: 'courtCity', defaultValue: 'अमळनेर' } as any);
      }
      if (!fieldsToSync.some((f) => f.key === 'courtName')) {
        fieldsToSync.push({ key: 'courtName', defaultValue: activeTemplate.defaultCourt || 'मे. दिवाणी न्यायाधीश वरिष्ठ स्तर' } as any);
      }
    }

    setFacts((prev) => {
      const updated = { ...prev };
      let hasChanges = false;
      fieldsToSync.forEach((field) => {
        if ((updated[field.key] === undefined || updated[field.key] === '') && field.defaultValue !== undefined) {
          updated[field.key] = field.defaultValue;
          hasChanges = true;
        }
      });
      return hasChanges ? updated : prev;
    });
  }, [activeTemplate]);

  // Live auto-replace placeholders in documentBody whenever facts change or documentBody loads
  useEffect(() => {
    if (!documentBody || isSwitchingRef.current) return;
    const targetTmpl = templates.find((t) => t.id === selectedTemplateId) || activeTemplate;
    const cleaned = replacePlaceholdersInHtml(documentBody, facts, targetTmpl);
    if (cleaned !== documentBody) {
      setDocumentBody(cleaned);
      if (docRichEditorRef.current && docEditorMode === 'visual') {
        docRichEditorRef.current.innerHTML = formatDocToHtml(cleaned, targetTmpl);
      }
    }
  }, [facts, activeTemplate, documentBody, selectedTemplateId, templates]);

  // Dynamically group active template fields
  const fieldGroups = useMemo(() => {
    if (!activeTemplate?.fields) return [];

    const effectiveFields = [...activeTemplate.fields];
    const text = activeTemplate.templateText || '';

    // Automatically inject courtCity & courtName if courtApplicable or referenced in templateText
    if (activeTemplate.courtApplicable !== false || text.includes('{courtName}') || text.includes('{courtCity}')) {
      const hasCourtName = effectiveFields.some((f) => f.key === 'courtName');
      const hasCourtCity = effectiveFields.some((f) => f.key === 'courtCity');

      if (!hasCourtCity) {
        effectiveFields.unshift({
          key: 'courtCity',
          label: 'Court City',
          labelMr: 'कोर्टाचे शहर',
          type: 'text',
          required: true,
          defaultValue: 'अमळनेर',
          group: 'court',
        });
      }

      if (!hasCourtName) {
        effectiveFields.unshift({
          key: 'courtName',
          label: 'Court Name / Authority',
          labelMr: 'कोर्टाचे नाव',
          type: 'text',
          required: true,
          defaultValue: activeTemplate.defaultCourt || 'मे. दिवाणी न्यायाधीश वरिष्ठ स्तर',
          group: 'court',
        });
      }
    }

    const groupsMap: Record<string, typeof effectiveFields> = {};
    const customKeys: string[] = [];

    effectiveFields.forEach((field) => {
      const g = field.group || 'general';
      if (!groupsMap[g]) {
        groupsMap[g] = [];
        if (!['court', 'party1', 'party2', 'marriage', 'terms', 'general'].includes(g)) {
          customKeys.push(g);
        }
      }
      groupsMap[g].push(field);
    });

    const standardOrder = ['court', 'party1', 'party2', 'marriage', 'terms', 'general'];
    const allKeys = [
      ...standardOrder.filter((g) => groupsMap[g] && groupsMap[g].length > 0),
      ...customKeys.filter((g) => groupsMap[g] && groupsMap[g].length > 0),
    ];

    return allKeys.map((g) => ({
      key: g,
      fields: groupsMap[g],
    }));
  }, [activeTemplate]);

  const allWizardFields = useMemo(() => {
    return fieldGroups.flatMap((g) => g.fields);
  }, [fieldGroups]);

  const getGroupHeader = (groupKey: string) => {
    const isFamily = activeTemplate?.category === 'family';
    const titleLower = (activeTemplate?.title || '').toLowerCase();
    const titleMrLower = (activeTemplate?.titleMr || '').toLowerCase();
    const idLower = (activeTemplate?.id || '').toLowerCase();

    const isNameChange = (idLower.includes('name-change') || titleLower.includes('name change') || titleMrLower.includes('नावात बदल')) &&
      !titleLower.includes('heirship') && !titleMrLower.includes('वारस');
    const isAffidavit = idLower.includes('affidavit') || titleLower.includes('affidavit') || titleMrLower.includes('प्रतिज्ञापत्र');
    const isNotice = idLower.includes('notice') || titleLower.includes('notice') || titleMrLower.includes('नोटीस');
    const isCommercial = activeTemplate?.category === 'commercial';
    const hasDeceased = activeTemplate?.fields.some(f => f.key.toLowerCase().includes('deceased') || (f.labelMr && f.labelMr.includes('मयत')));

    switch (groupKey) {
      case 'court':
        return {
          title: isCommercial ? 'Governing Jurisdiction' : 'Court & Filing Authority',
          titleMr: isCommercial ? 'अधिकारक्षेत्र' : 'न्यायालय व अधिकारक्षेत्र',
          color: 'text-indigo-400',
        };
      case 'party1':
        if (isFamily) return { title: 'Applicant No. 1 (Husband)', titleMr: 'अर्जदार क्र. १ (पतीचे तपशील)', color: 'text-blue-400' };
        if (hasDeceased) return { title: 'Applicant / Heir Particulars', titleMr: 'अर्जदार / कायदेशीर वारस तपशील', color: 'text-blue-400' };
        if (isNameChange || isAffidavit) return { title: 'Deponent Particulars', titleMr: 'प्रतिज्ञापत्र देणाराचे तपशील', color: 'text-blue-400' };
        if (isNotice) return { title: 'Client (Creditor)', titleMr: 'तक्रारदार / पक्षकार तपशील', color: 'text-blue-400' };
        if (isCommercial) return { title: 'First Party (Disclosing Entity)', titleMr: 'प्रथम पक्षकार', color: 'text-blue-400' };
        return { title: 'Party 1 Details', titleMr: 'पक्षकार १', color: 'text-blue-400' };
      case 'party2':
        if (hasDeceased) return { title: 'Deceased Person Particulars', titleMr: 'मयत व्यक्तीचे तपशील', color: 'text-rose-400' };
        if (isFamily) return { title: 'Applicant No. 2 (Wife)', titleMr: 'अर्जदार क्र. २ (पत्नीचे तपशील)', color: 'text-rose-400' };
        if (isNotice) return { title: 'Recipient (Debtor / Defaulter)', titleMr: 'नोटीस घेणारा (सामनेवाले)', color: 'text-rose-400' };
        if (isCommercial) return { title: 'Second Party (Receiving Entity)', titleMr: 'द्वितीय पक्षकार', color: 'text-rose-400' };
        return { title: 'Party 2 Details', titleMr: 'पक्षकार २', color: 'text-rose-400' };
      case 'marriage':
        return { title: 'Marriage & Cohabitation Facts', titleMr: 'विवाह व विभक्त तपशील', color: 'text-amber-400' };
      case 'terms':
        if (isFamily) return { title: 'Settlement & Alimony Terms', titleMr: 'समजोता व पोटगी अटी', color: 'text-emerald-400' };
        if (isNameChange) return { title: 'Name Change Specifics & Reason', titleMr: 'नाव बदल तपशील व कारण', color: 'text-emerald-400' };
        if (isCommercial) return { title: 'Agreement Scope & Covenants', titleMr: 'कराराच्या अटी व नियम', color: 'text-emerald-400' };
        if (isNotice) return { title: 'Claim Specifics & Cure Period', titleMr: 'थकबाकी व मुदत तपशील', color: 'text-emerald-400' };
        return { title: 'Case Particulars & Terms', titleMr: 'अटी, शर्ती व विशेष तपशील', color: 'text-emerald-400' };
      case 'general':
        return { title: 'General & Advocate Particulars', titleMr: 'वकील व सर्वसाधारण माहिती', color: 'text-slate-400' };
      default:
        // Format custom user-defined section keys cleanly
        const cleanTitle = groupKey.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        return {
          title: cleanTitle,
          titleMr: groupKey,
          color: 'text-purple-400',
        };
    }
  };

  const renderField = (field: any) => {
    const value = facts[field.key] ?? (field.defaultValue ?? '');
    const isTouchDevice = effectiveDevice === 'tablet' || effectiveDevice === 'mobile';
    const inputPaddingClass = isTouchDevice ? 'px-3 py-2 text-sm min-h-[44px]' : 'px-2.5 py-1.5 text-xs';
    const transliterateBtnClass = isTouchDevice
      ? 'text-xs px-2.5 py-1 min-h-[34px] min-w-[34px] flex items-center justify-center font-bold'
      : 'text-[11px] px-1.5 py-0.5';

    if (field.type === 'boolean') {
      return (
        <div key={field.key} className={`flex items-center gap-2.5 ${isTouchDevice ? 'py-2 min-h-[44px]' : 'py-1'}`}>
          <input
            type="checkbox"
            id={field.key}
            checked={Boolean(value)}
            onChange={(e) => handleFactChange(field.key, e.target.checked)}
            className={`rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-indigo-600 focus:ring-indigo-500 cursor-pointer ${
              isTouchDevice ? 'w-5 h-5' : 'w-4 h-4'
            }`}
          />
          <label htmlFor={field.key} className={`${isTouchDevice ? 'text-sm' : 'text-xs'} text-slate-700 dark:text-slate-300 font-medium cursor-pointer select-none`}>
            {field.label} {field.labelMr && <span className="text-slate-500 dark:text-slate-400 font-marathi">({field.labelMr})</span>}
          </label>
        </div>
      );
    }

    if (field.type === 'select') {
      const opts = (field.options || []).map((opt: any) => {
        if (typeof opt === 'string') return { label: opt, value: opt };
        return opt;
      });

      return (
        <div key={field.key}>
          <label className={`${isTouchDevice ? 'text-xs mb-1.5' : 'text-[11px] mb-1'} text-slate-600 dark:text-slate-400 block font-medium`}>
            {field.label} {field.labelMr && <span className="text-slate-500 dark:text-slate-500 font-marathi">({field.labelMr})</span>}
            {field.required && <span className="text-rose-500 ml-0.5">*</span>}
          </label>
          <select
            value={value}
            onChange={(e) => handleFactChange(field.key, e.target.value)}
            className={`w-full ${inputPaddingClass} bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:ring-1 focus:ring-indigo-500 font-marathi`}
          >
            {(!value || opts.length === 0) && <option value="">-- पर्याय निवडा (Select Option) --</option>}
            {opts.map((opt: any, oIdx: number) => (
              <option key={opt.value || oIdx} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (field.type === 'textarea') {
      return (
        <div key={field.key}>
          <div className="flex items-center justify-between mb-1">
            <label className={`${isTouchDevice ? 'text-xs' : 'text-[11px]'} text-slate-600 dark:text-slate-400 font-medium`}>
              {field.label} {field.labelMr && <span className="text-slate-500 dark:text-slate-500 font-marathi">({field.labelMr})</span>}
              {field.required && <span className="text-rose-500 ml-0.5">*</span>}
            </label>
            <button
              type="button"
              onClick={() => handleTransliterateField(field.key, value)}
              disabled={transliteratingField === field.key || !value}
              className={`${transliterateBtnClass} bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950 dark:hover:bg-indigo-900 disabled:opacity-40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700/60 rounded font-marathi shadow-sm transition cursor-pointer`}
              title="Convert English text to Marathi Devanagari (मराठीत रुपांतर करा)"
            >
              {transliteratingField === field.key ? '...' : 'म'}
            </button>
          </div>
          <textarea
            rows={isTouchDevice ? 3 : 2}
            value={value}
            onChange={(e) => handleFactChange(field.key, e.target.value)}
            placeholder={field.placeholder || ''}
            className={`w-full ${inputPaddingClass} bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:ring-1 focus:ring-indigo-500 font-marathi`}
          />
        </div>
      );
    }

    if (field.type === 'date') {
      const isoVal = formatToYYYYMMDD(String(value || ''));
      const displayVal = formatToDDMMYYYY(String(value || ''));

      return (
        <div key={field.key}>
          <div className="flex items-center justify-between mb-1">
            <label className={`${isTouchDevice ? 'text-xs' : 'text-[11px]'} text-slate-600 dark:text-slate-400 font-medium`}>
              {field.label} {field.labelMr && <span className="text-slate-500 dark:text-slate-500 font-marathi">({field.labelMr})</span>}
              {field.required && <span className="text-rose-500 ml-0.5">*</span>}
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleTransliterateField(field.key, value)}
                disabled={transliteratingField === field.key || !value}
                className={`${transliterateBtnClass} bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950 dark:hover:bg-indigo-900 disabled:opacity-40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700/60 rounded font-marathi shadow-sm transition cursor-pointer`}
                title="Convert Date text to Marathi Devanagari numerals (मराठीत रुपांतर करा)"
              >
                {transliteratingField === field.key ? '...' : 'म'}
              </button>
              <span className="text-[9px] text-indigo-600 dark:text-indigo-400 font-mono">DD/MM/YYYY</span>
            </div>
          </div>
          <div className="relative flex items-center">
            <input
              type="text"
              value={displayVal}
              onChange={(e) => handleFactChange(field.key, e.target.value)}
              placeholder="DD/MM/YYYY (उदा. 03/09/2026)"
              className={`w-full ${inputPaddingClass} bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:ring-1 focus:ring-indigo-500 font-marathi`}
            />
            <div className="absolute right-2.5 pointer-events-none text-slate-400">
              <Calendar className={`${isTouchDevice ? 'w-4 h-4' : 'w-3.5 h-3.5'}`} />
            </div>
            <input
              type="date"
              value={isoVal}
              onChange={(e) => {
                if (e.target.value) {
                  const formatted = formatToDDMMYYYY(e.target.value);
                  handleFactChange(field.key, formatted);
                }
              }}
              className="absolute right-1 w-8 h-8 opacity-0 cursor-pointer"
              title="Select Date from Calendar"
            />
          </div>
        </div>
      );
    }

    return (
      <div key={field.key}>
        <div className="flex items-center justify-between mb-1">
          <label className={`${isTouchDevice ? 'text-xs' : 'text-[11px]'} text-slate-600 dark:text-slate-400 font-medium`}>
            {field.label} {field.labelMr && <span className="text-slate-500 dark:text-slate-500 font-marathi">({field.labelMr})</span>}
            {field.required && <span className="text-rose-500 ml-0.5">*</span>}
          </label>
          <button
            type="button"
            onClick={() => handleTransliterateField(field.key, value)}
            disabled={transliteratingField === field.key || !value}
            className={`${transliterateBtnClass} bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950 dark:hover:bg-indigo-900 disabled:opacity-40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700/60 rounded font-marathi shadow-sm transition cursor-pointer`}
            title="Convert English text to Marathi Devanagari (मराठीत रुपांतर करा)"
          >
            {transliteratingField === field.key ? '...' : 'म'}
          </button>
        </div>
        <input
          type={field.type === 'number' ? 'number' : 'text'}
          value={value}
          onChange={(e) => handleFactChange(field.key, e.target.value)}
          placeholder={field.placeholder || ''}
          className={`w-full ${inputPaddingClass} bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:ring-1 focus:ring-indigo-500 font-marathi`}
        />
      </div>
    );
  };

  return (
    <div className="flex flex-col h-[100dvh] bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100 overflow-x-hidden overflow-y-hidden font-sans transition-colors duration-200">
      {isAIDraftingStudioOpen && <AIDraftingStudio apiKey={apiKey} onClose={() => setIsAIDraftingStudioOpen(false)} onApply={(content, title) => { setDocumentBody(content); setDocumentTitle(title); setViewMode("preview"); setIsAIDraftingStudioOpen(false); }} />}
      {/* Top Navbar */}
      <header className="no-print min-h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-3 lg:px-6 py-2 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 z-30 shrink-0">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink-0 max-w-full">
          <div className="w-8 h-8 sm:w-9 sm:h-9 lg:w-10 lg:h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-700 flex items-center justify-center shadow-lg shadow-indigo-600/30 shrink-0">
            <Scale className="w-4 h-4 lg:w-5 lg:h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-slate-900 dark:text-white tracking-tight text-sm sm:text-base lg:text-lg whitespace-nowrap">JurisCopilot</h1>
              <span className="hidden xl:inline text-[11px] px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-medium whitespace-nowrap">
                Legal AI Copilot
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 hidden lg:block truncate">
              Advocate Studio & Intelligent Document Drafter
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsAuthModalOpen(true)}
            className={`shrink-0 min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer whitespace-nowrap shadow-sm ${
              isPrivateDraftSession
                ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/70 dark:text-emerald-300 dark:border-emerald-700/80'
                : 'bg-indigo-600 hover:bg-indigo-500 text-white border-indigo-600 dark:bg-indigo-600 dark:hover:bg-indigo-500'
            }`}
            title={
              isPrivateDraftSession
                ? `Signed in${authEmail ? ` as ${authEmail}` : ''} · Drafts synced to Supabase DB`
                : 'Login to save & sync drafts in Supabase DB across devices & Incognito windows'
            }
            aria-label={isPrivateDraftSession ? 'Account and cloud sync settings' : 'Login'}
          >
            {isPrivateDraftSession ? (
              <>
                <Cloud className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Synced</span>
                <span className="hidden sm:inline">Cloud Synced</span>
              </>
            ) : (
              <>
                <LogIn className="w-3.5 h-3.5 shrink-0" />
                <span>Login</span>
              </>
            )}
          </button>
        </div>

        {/* Center: Template Picker */}
        <div className="order-3 md:order-none w-full md:flex-1 md:max-w-xs lg:max-w-md min-w-0">
          <div className="relative w-full">
            <select
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              aria-label="Select legal template"
              className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600 text-slate-900 dark:text-white text-xs sm:text-sm rounded-xl py-1.5 pl-3 pr-8 focus:outline-none focus:ring-2 focus:ring-indigo-500 appearance-none font-medium truncate transition cursor-pointer"
            >
              {templates.map((tmpl) => (
                <option key={tmpl.id} value={tmpl.id} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                  {tmpl.title} {tmpl.language === 'mr' ? ' [मराठी]' : ''}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>

        {/* Right Actions (scrollable single strip on mobile/tablet, full row on desktop) */}
        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none flex-nowrap max-w-full min-w-0 lg:overflow-visible">
          {/* Device Mode Switcher (PC / Desktop, Tablet, Mobile, Auto) */}
          <div className="shrink-0 flex items-center bg-slate-100 dark:bg-slate-800/90 p-0.5 rounded-xl border border-slate-300 dark:border-slate-700/80 text-xs shadow-inner">
            <button
              type="button"
              onClick={() => setDeviceMode('desktop')}
              className={`min-h-[34px] px-2 py-1 rounded-lg font-medium flex items-center gap-1 transition ${
                deviceMode === 'desktop'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
              title="PC / Desktop Mode (Side-by-side Resizable Split View)"
              aria-label="PC / Desktop Mode"
            >
              <Monitor className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden 2xl:inline">Desktop</span>
            </button>

            <button
              type="button"
              onClick={() => setDeviceMode('tablet')}
              className={`min-h-[34px] px-2 py-1 rounded-lg font-medium flex items-center gap-1 transition ${
                deviceMode === 'tablet'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
              title="Tablet Mode (Touch-friendly 44px targets, Segmented Switcher & Slide-over Drawer)"
              aria-label="Tablet Mode"
            >
              <Tablet className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden 2xl:inline">Tablet</span>
            </button>

            <button
              type="button"
              onClick={() => setDeviceMode('mobile')}
              className={`min-h-[34px] px-2 py-1 rounded-lg font-medium flex items-center gap-1 transition ${
                deviceMode === 'mobile'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
              title="Mobile Mode (Compact 1-Column Touch Layout)"
              aria-label="Mobile Mode"
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden 2xl:inline">Mobile</span>
            </button>

            <button
              type="button"
              onClick={() => setDeviceMode('auto')}
              className={`min-h-[34px] px-2 py-1 rounded-lg font-medium flex items-center gap-1 transition ${
                deviceMode === 'auto'
                  ? 'bg-slate-200 dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-sm font-semibold'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
              }`}
              title={`Auto Responsive Sensing (Active: ${effectiveDevice.toUpperCase()})`}
              aria-label={`Auto Responsive Sensing (${effectiveDevice})`}
            >
              <Sliders className="w-3 h-3 text-indigo-500 shrink-0" />
              <span className="text-[10px] uppercase font-bold tracking-wider">Auto</span>
            </button>
          </div>

          {/* Desktop Sub-View Mode Toggle (Split / Form / Preview) */}
          {effectiveDevice === 'desktop' && (
            <div className="hidden xl:flex shrink-0 items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('split')}
                className={`px-2.5 py-1.5 rounded-lg font-medium transition whitespace-nowrap ${
                  viewMode === 'split' ? 'bg-indigo-600 text-white shadow' : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Split View
              </button>
              <button
                type="button"
                onClick={() => setViewMode('form')}
                className={`px-2.5 py-1.5 rounded-lg font-medium transition whitespace-nowrap ${
                  viewMode === 'form' ? 'bg-indigo-600 text-white shadow' : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Form Wizard
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`px-2.5 py-1.5 rounded-lg font-medium transition whitespace-nowrap ${
                  viewMode === 'preview' ? 'bg-indigo-600 text-white shadow' : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Draft Preview
              </button>
            </div>
          )}

          {/* AI Drafting Studio (moved cleanly inside header — no overlap) */}
          <button
            type="button"
            onClick={() => setIsAIDraftingStudioOpen(true)}
            className="shrink-0 min-h-[38px] flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs font-semibold shadow-sm whitespace-nowrap transition"
            title="Open AI Legal Drafting Studio"
            aria-label="Open AI Legal Drafting Studio"
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">AI Draft</span>
          </button>

          {/* Quick AI Extract Notes */}
          <button
            type="button"
            onClick={() => setIsNotesModalOpen(true)}
            className="shrink-0 min-h-[38px] flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-600/20 dark:hover:bg-indigo-600/30 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700/50 rounded-xl text-xs font-medium transition shadow-sm whitespace-nowrap"
            title="Paste client notes to auto-populate draft"
            aria-label="Extract Notes"
          >
            <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="hidden lg:inline">Extract Notes</span>
          </button>

          {/* Quick AI Family Tree (वंशावळ / वंशावृक्ष) */}
          <button
            type="button"
            onClick={() => setIsFamilyTreeModalOpen(true)}
            className="shrink-0 min-h-[38px] flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-600/20 dark:hover:bg-emerald-600/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700/50 rounded-xl text-xs font-medium transition shadow-sm whitespace-nowrap"
            title="Generate Court Family Tree / Pedigree (वंशावृक्ष / वंशावळ)"
            aria-label="Family Tree"
          >
            <GitFork className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="hidden lg:inline">वंशावळ</span>
          </button>

          {/* Export Word (.docx) */}
          <button
            type="button"
            onClick={handleExportDocx}
            disabled={isExporting}
            className="shrink-0 min-h-[38px] flex items-center gap-1.5 px-2.5 lg:px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-medium transition shadow-lg shadow-indigo-600/20 disabled:opacity-50 whitespace-nowrap"
            title="Download court-formatted Word document (.docx)"
            aria-label="Export Word .docx"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span className="hidden lg:inline">Export .docx</span>
          </button>

          {/* Print / PDF */}
          <button
            type="button"
            onClick={handlePrint}
            className="shrink-0 min-h-[38px] min-w-[38px] flex items-center justify-center p-2 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl border border-slate-300 dark:border-slate-700 transition"
            title="Print or Save as PDF"
            aria-label="Print or Save as PDF"
          >
            <Printer className="w-4 h-4" />
          </button>

          {/* Theme Mode Switcher */}
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              className="shrink-0 min-h-[38px] min-w-[38px] flex items-center justify-center p-2 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl border border-slate-300 dark:border-slate-700 transition"
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-indigo-600" />
              )}
            </button>
          )}

          {/* Reference PDF Quick View (if template has attached reference PDF) */}
          {activeTemplate?.referencePdf && (
            <button
              type="button"
              onClick={() => window.open(`/api/templates/${activeTemplate.id}/pdf`, '_blank')}
              className="shrink-0 min-h-[38px] flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 transition whitespace-nowrap"
              title={`View reference court PDF: ${activeTemplate.referencePdf.fileName}`}
            >
              <FileText className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
              <span className="hidden xl:inline truncate max-w-[140px]">{activeTemplate.referencePdf.fileName}</span>
              <span className="xl:hidden">PDF</span>
            </button>
          )}

          {/* Toggle Legal AI Copilot Chatbot */}
          <button
            type="button"
            onClick={() => {
              const btn = document.querySelector('.copilotKitButton') as HTMLButtonElement;
              if (btn) btn.click();
              else if (onTogglePinCopilot) onTogglePinCopilot();
            }}
            className="shrink-0 min-h-[38px] flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 text-xs font-semibold rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 transition whitespace-nowrap"
            title="Toggle Legal AI Copilot Chatbot"
            aria-label="Toggle Legal AI Copilot"
          >
            <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="hidden lg:inline">AI Copilot</span>
          </button>

          {/* Settings */}
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className="shrink-0 min-h-[38px] min-w-[38px] flex items-center justify-center p-2 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl border border-slate-300 dark:border-slate-700 transition"
            title="Configure Gemini API Key & Firm Profile"
            aria-label="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Samrat Legal Pleading Navigation Bar: Desktop only (mobile/tablet uses the single touch-friendly bar below) */}
      {effectiveDevice === 'desktop' && (
      <div className="no-print border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/95 dark:bg-slate-950/80 backdrop-blur-md px-3 sm:px-6 py-1.5 z-30 shrink-0">
        <div className="max-w-[1680px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-none flex-nowrap shadow-xs">
            <button
              type="button"
              onClick={() => setIsTemplateManagerOpen(true)}
              className="shrink-0 flex items-center justify-center gap-1.5 px-2.5 py-1.5 sm:px-3 sm:py-1.5 rounded-lg text-xs font-semibold transition-all min-h-[34px] whitespace-nowrap cursor-pointer border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 hover:text-slate-900 hover:bg-slate-200 dark:text-slate-200 dark:hover:text-white dark:hover:bg-slate-700"
              title="Manage, Create, Edit & Delete Legal Templates"
              aria-label="Manage, Create, Edit & Delete Legal Templates"
            >
              <FolderEdit className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Manage / Edit</span>
            </button>

            <button
              onClick={() => {
                setViewMode('split');
                setActiveLeftTab('prompt');
              }}
              className={`shrink-0 flex items-center justify-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-1.5 rounded-lg text-xs font-semibold transition-all min-h-[34px] whitespace-nowrap cursor-pointer ${
                (viewMode === 'split' || viewMode === 'form') && activeLeftTab === 'prompt'
                  ? 'bg-amber-600 text-white shadow-md'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5 shrink-0" />
              <span>१. घटनाक्रम</span>
              <span className="hidden sm:inline text-[11px] opacity-80 font-normal">(Prompt)</span>
            </button>

            <button
              onClick={() => {
                setViewMode('split');
                setActiveLeftTab('form');
              }}
              className={`shrink-0 flex items-center justify-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-1.5 rounded-lg text-xs font-semibold transition-all min-h-[34px] whitespace-nowrap cursor-pointer ${
                (viewMode === 'split' || viewMode === 'form') && activeLeftTab === 'form'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <Sliders className="w-3.5 h-3.5 shrink-0" />
              <span>२. फॉर्म संपादन</span>
              <span className="hidden sm:inline text-[11px] opacity-80 font-normal">(Editor)</span>
              <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block shrink-0"></span>
            </button>

            <button
              onClick={() => setViewMode('preview')}
              className={`shrink-0 flex items-center justify-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-1.5 rounded-lg text-xs font-semibold transition-all min-h-[34px] whitespace-nowrap cursor-pointer ${
                viewMode === 'preview'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span>३. कोर्ट दस्तऐवज</span>
              <span className="hidden sm:inline text-[11px] opacity-80 font-normal">(A4 View)</span>
            </button>

            <button
              onClick={() => setViewMode('split')}
              className={`hidden lg:flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-1.5 rounded-lg text-xs font-semibold transition-all min-h-[34px] whitespace-nowrap cursor-pointer ${
                viewMode === 'split'
                  ? 'bg-slate-800 text-white dark:bg-slate-700 shadow-md'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-800'
              }`}
              title="दोन्ही बाजू एकाच वेळी पहा (Split View)"
            >
              <Columns className="w-3.5 h-3.5 shrink-0" />
              <span>स्प्लिट व्ह्यू</span>
              <span className="hidden xl:inline text-[11px] opacity-80 font-normal">(Split)</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-slate-100 border border-slate-300 dark:bg-slate-800/90 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 shadow-xs whitespace-nowrap">
              <span className="text-slate-500 dark:text-slate-400 hidden xs:inline">सक्रिय:</span>
              <span className="font-bold text-amber-700 dark:text-amber-400 font-marathi">
                📜 {activeTemplate?.titleMr || activeTemplate?.title}
              </span>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Touch-optimized Segmented Navigation Bar for Tablet & Mobile Modes */}
      {(effectiveDevice === 'tablet' || effectiveDevice === 'mobile') && (
        <div className="no-print bg-slate-900 border-b border-slate-800 px-2.5 sm:px-3 py-2 flex items-center justify-between shrink-0 z-20 gap-2">
          <div className="flex items-center gap-1 bg-slate-800 p-1 rounded-xl flex-1 min-w-0 max-w-xl border border-slate-700 overflow-x-auto scrollbar-none flex-nowrap">
            <button
              type="button"
              onClick={() => setIsTemplateManagerOpen(true)}
              className="shrink-0 py-2 px-2.5 sm:px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition min-h-[42px] border border-slate-600 bg-slate-700/80 text-slate-100 hover:bg-slate-600 cursor-pointer"
              title="Manage, Create, Edit & Delete Legal Templates"
              aria-label="Manage, Create, Edit & Delete Legal Templates"
            >
              <FolderEdit className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline whitespace-nowrap">Templates</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setTabletTab('form');
                setActiveLeftTab('prompt');
              }}
              className={`shrink-0 sm:flex-1 py-2 px-2.5 sm:px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition min-h-[42px] whitespace-nowrap ${
                tabletTab === 'form' && activeLeftTab === 'prompt'
                  ? 'bg-amber-600 text-white shadow-md'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
              }`}
            >
              <Edit3 className="w-4 h-4 shrink-0" />
              <span>१. घटनाक्रम</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setTabletTab('form');
                setActiveLeftTab('form');
              }}
              className={`shrink-0 sm:flex-1 py-2 px-2.5 sm:px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition min-h-[42px] whitespace-nowrap ${
                tabletTab === 'form' && activeLeftTab === 'form'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
              }`}
            >
              <Sliders className="w-4 h-4 shrink-0" />
              <span>२. फॉर्म</span>
            </button>

            <button
              type="button"
              onClick={() => setTabletTab('canvas')}
              className={`shrink-0 sm:flex-1 py-2 px-2.5 sm:px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition min-h-[42px] whitespace-nowrap ${
                tabletTab === 'canvas'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
              }`}
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span>३. दस्तऐवज</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsTabletDrawerOpen(true)}
            className="px-2.5 sm:px-3.5 py-2 bg-indigo-950 hover:bg-indigo-900 text-indigo-300 border border-indigo-700/80 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow min-h-[42px] shrink-0 cursor-pointer"
            title="Open Slide-Over Client Form Drawer"
            aria-label="Open Slide-Over Client Form Drawer"
          >
            <PanelLeft className="w-4 h-4 text-indigo-400 shrink-0" />
            <span className="hidden sm:inline whitespace-nowrap">Form Drawer</span>
          </button>
        </div>
      )}

      {/* Main Drafting Workspace Layout */}
      <div className="flex-1 flex overflow-hidden min-w-0">
        {/* Left Column: Client & Case Facts Wizard */}
        {((effectiveDevice === 'desktop' && (viewMode === 'split' || viewMode === 'form')) ||
          ((effectiveDevice === 'tablet' || effectiveDevice === 'mobile') && tabletTab === 'form')) && (
          <div
            style={effectiveDevice === 'desktop' && viewMode === 'split' ? { width: `${formPaneWidth}px` } : undefined}
            className={`no-print border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 overflow-y-auto min-w-0 ${
              effectiveDevice !== 'desktop' || viewMode === 'form' ? 'w-full max-w-4xl mx-auto' : 'shrink-0'
            }`}
          >
            <div className="p-3 sm:p-5 space-y-4">
              {/* Left Column Sub-Tab Switcher: Desktop only (mobile/tablet uses top segmented bar) */}
              {effectiveDevice === 'desktop' && (
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                <div className="flex items-center gap-2 overflow-x-auto scrollbar-none flex-nowrap">
                  <button
                    type="button"
                    onClick={() => setActiveLeftTab('prompt')}
                    className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                      activeLeftTab === 'prompt'
                        ? 'bg-amber-600 text-white shadow'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Edit3 className="w-3.5 h-3.5 shrink-0" />
                    <span>१. मूळ मजकूर (Narrative Prompt)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveLeftTab('form')}
                    className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                      activeLeftTab === 'form'
                        ? 'bg-indigo-600 text-white shadow'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Sliders className="w-3.5 h-3.5 shrink-0" />
                    <span>२. फॉर्म संपादन (Editor)</span>
                  </button>
                </div>
              </div>
              )}

              {/* TAB 1: NARRATIVE QUESTIONNAIRE PROMPT (Samrat Legal style) */}
              {activeLeftTab === 'prompt' && (
                <div className="flex flex-col gap-3.5 bg-white border border-slate-200 shadow-sm dark:bg-slate-900/90 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
                  {/* Multi-Draft Session Controls (moved from 2. Forms tab) */}
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/70 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span>Document Drafts ({currentTemplateDrafts.length})</span>
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setIsAuthModalOpen(true)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 border transition cursor-pointer min-h-[34px] ${
                            isPrivateDraftSession
                              ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 dark:text-emerald-300 dark:border-emerald-700/70'
                              : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-900 dark:hover:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                          }`}
                          title={
                            isPrivateDraftSession
                              ? `Synced to Supabase DB${authEmail ? ` (${authEmail})` : ''}. Click to manage account.`
                              : 'Currently saved in this browser only. Sign in to sync drafts in Supabase DB across devices & Incognito.'
                          }
                        >
                          {isPrivateDraftSession ? (
                            <>
                              <Cloud className="w-3.5 h-3.5 shrink-0" />
                              <span>Cloud Synced</span>
                            </>
                          ) : (
                            <>
                              <CloudOff className="w-3.5 h-3.5 shrink-0" />
                              <span>Sign in to sync</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsNewDraftModalOpen(true)}
                          className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1 shadow transition cursor-pointer min-h-[34px]"
                          title="Create a new document draft from this template"
                        >
                          <PlusCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>New Document</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <select
                        value={activeDraftId}
                        onChange={(e) => switchDraft(e.target.value)}
                        aria-label="Select document draft"
                        className="flex-1 min-w-0 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-200 text-xs rounded-xl py-2 px-2.5 focus:outline-none focus:border-indigo-500 font-medium truncate cursor-pointer font-marathi min-h-[38px]"
                      >
                        {currentTemplateDrafts.map((d, index) => (
                          <option key={d.id} value={d.id}>
                            {d.name || `Draft #${index + 1}`}
                          </option>
                        ))}
                      </select>

                      {currentTemplateDrafts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteDraft(activeDraftId)}
                          className="p-2 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-900 border border-slate-300 dark:border-slate-700/80 rounded-xl transition cursor-pointer shrink-0 min-h-[38px] min-w-[38px] flex items-center justify-center"
                          title="Delete current document draft"
                          aria-label="Delete current document draft"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {promptSuccessMsg && (
                    <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700/80 rounded-xl text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-2 animate-in fade-in">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{promptSuccessMsg}</span>
                    </div>
                  )}

                  {/* Informational Guidance Banner for Party / Applicant filtering */}
                  <div className="px-3.5 py-2.5 bg-amber-500/10 border border-amber-500/25 rounded-xl text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
                    <span className="text-sm shrink-0">💡</span>
                    <div className="leading-relaxed">
                      <strong>पक्षकार नियम (Party Rule):</strong> केवळ प्रत्यक्ष संबंधित पक्षकार / अर्जदार / वारस / आरोपी यांचीच माहिती भरा. ज्यांची माहिती दिली नसेल, त्यांचे क्रमांक, पत्ते, कोष्टक ओळी व स्वाक्षरी ओळी दस्तऐवजातून आपोआप वगळल्या जातील.
                    </div>
                  </div>

                  {/* Active Reference Court PDF Banner */}
                  {activeTemplate?.referencePdf && (
                    <div className="px-3.5 py-2.5 bg-rose-500/10 border border-rose-500/25 rounded-xl text-rose-900 dark:text-rose-200 text-xs flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span className="truncate">
                          <strong>Reference Court PDF:</strong>{' '}
                          <button
                            type="button"
                            onClick={() => window.open(`/api/templates/${activeTemplate.id}/pdf`, '_blank')}
                            className="underline font-semibold hover:text-rose-950 dark:hover:text-white cursor-pointer"
                            title="Click to view reference PDF"
                          >
                            {activeTemplate.referencePdf.fileName}
                          </button>
                          {' '}— AI will reference this attached pleading when drafting.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => window.open(`/api/templates/${activeTemplate.id}/pdf`, '_blank')}
                        className="px-2.5 py-1 bg-rose-100 hover:bg-rose-200 dark:bg-rose-900/60 dark:hover:bg-rose-800 text-rose-800 dark:text-rose-200 rounded-lg text-xs font-semibold shrink-0 transition"
                      >
                        View PDF
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        <span>{getQuestionnaireForTemplate(activeTemplate).title}:</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          const q = getQuestionnaireForTemplate(activeTemplate);
                          setPromptText(q.blankPrompt);
                        }}
                        className="text-[11px] px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30 font-semibold flex items-center gap-1 transition-all cursor-pointer"
                        title="कोरा प्रश्नावली नमुना पूर्ववत करा (Reset to Blank Questionnaire)"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>कोरा नमुना</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const q = getQuestionnaireForTemplate(activeTemplate);
                          setPromptText(q.samplePrompt);
                        }}
                        className="text-[11px] px-2.5 py-1 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-800 dark:text-blue-300 border border-blue-300 dark:border-blue-500/30 font-semibold flex items-center gap-1 transition-all cursor-pointer"
                        title="प्रात्यक्षिक उदाहरण लोड करा (Load Sample Case)"
                      >
                        <Sparkles className="w-3 h-3 text-blue-500 dark:text-blue-300" />
                        <span>उदाहरणासह भरा</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPromptText('')}
                        className="text-[11px] px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-400 border border-slate-300 dark:border-slate-700 font-semibold transition-all cursor-pointer"
                        title="मजकूर पुसा (Clear Text)"
                      >
                        <span>पुसा</span>
                      </button>

                      <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono">
                        {promptText.length} अक्षरे
                      </span>
                    </div>
                  </div>

                  <textarea
                    rows={16}
                    value={promptText}
                    onChange={(e) => setPromptText(e.target.value)}
                    placeholder="येथे अर्जाची / प्रकरणाची माहिती प्रविष्ट करा किंवा 'उदाहरणासह भरा' वर क्लिक करा..."
                    className="w-full flex-1 p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 text-xs sm:text-sm leading-relaxed focus:bg-white focus:ring-2 focus:ring-amber-500 focus:outline-none placeholder:text-slate-400 dark:bg-slate-950 dark:border-slate-700 dark:text-slate-100 dark:placeholder:text-slate-500 font-marathi resize-y min-h-[380px] sm:min-h-[460px] font-mono leading-relaxed selection:bg-amber-500/30"
                    spellCheck={false}
                  />

                  {/* System Prompt Override Panel (synced with /ailegalstudio) */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowSystemPrompt(v => !v)}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">⚙️ AI System Prompt</span>
                        {systemPromptOverride.trim() !== defaultSystemPrompt.trim() && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 font-semibold">Modified</span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">{showSystemPrompt ? '▲ Close' : '▼ Edit'}</span>
                    </button>

                    {showSystemPrompt && (
                      <div className="p-3 bg-white dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-700 space-y-2">
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          AI Legal Drafting Studio (<code>/ailegalstudio</code>) प्रमाणेच वापरला जाणारा System Prompt येथे सुधारा.
                        </p>
                        <textarea
                          rows={10}
                          value={systemPromptOverride}
                          onChange={e => setSystemPromptOverride(e.target.value)}
                          className="w-full p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-mono leading-relaxed focus:ring-2 focus:ring-amber-400 focus:outline-none resize-y min-h-[180px]"
                          spellCheck={false}
                          placeholder="AI system prompt येथे टाका..."
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] text-slate-400 font-mono">{systemPromptOverride.length.toLocaleString()} chars</span>
                          <button
                            type="button"
                            onClick={() => setSystemPromptOverride(defaultSystemPrompt)}
                            className="text-[10px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-600 font-semibold transition-colors cursor-pointer"
                            title="Default System Prompt वर परत जा"
                          >
                            ↺ Default वर परत जा
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {promptErrorMsg && (
                    <div role="alert" className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                      {promptErrorMsg}
                    </div>
                  )}

                  {promptTokenUsage && (
                    <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 px-3 py-2 text-xs text-indigo-900 dark:text-indigo-200">
                      <div className="font-semibold mb-1">Last AI generation token usage</div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        <span>Input: <strong>{promptTokenUsage.input.toLocaleString()}</strong></span>
                        <span>Output: <strong>{promptTokenUsage.output.toLocaleString()}</strong></span>
                        <span>Total: <strong>{promptTokenUsage.total.toLocaleString()}</strong></span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-3 pt-1">
                    <button
                      type="button"
                      onClick={handleGenerateFromPrompt}
                      disabled={isGeneratingFromPrompt}
                      className="flex-1 py-3.5 px-4 rounded-xl bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 hover:from-amber-500 hover:to-amber-400 text-white font-bold text-xs sm:text-sm shadow-lg shadow-amber-950/30 dark:shadow-amber-950/50 flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50 min-h-[46px] cursor-pointer"
                      title="सक्रिय निवडलेल्या टेम्पलेटनुसार विधि-दस्तावेज तयार करा"
                    >
                      {isGeneratingFromPrompt ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin text-white" />
                          <span>मसुदा तयार होत आहे (Generating Draft)...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4 text-amber-200" />
                          <span>विधि-दस्तावेज तयार करा (Generate Pleading)</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (effectiveDevice !== 'desktop') {
                          setTabletTab('canvas');
                        } else {
                          setViewMode('preview');
                        }
                      }}
                      className="py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[46px] cursor-pointer"
                    >
                      <Eye className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span>दस्तऐवज पहा (View A4)</span>
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: STRUCTURED FORM EDITOR */}
              {activeLeftTab === 'form' && (
                <div className="space-y-6">
                  {/* Active Template Header Info & Multi-Document Draft Manager */}
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-gradient-to-br dark:from-slate-800/80 dark:to-slate-800/40 border border-slate-200 dark:border-slate-700/60 space-y-3 shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-xs uppercase font-semibold tracking-wider text-indigo-600 dark:text-indigo-400">
                        Active Template
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-medium">
                        {activeTemplate?.category.toUpperCase()}
                      </span>
                    </div>
                    <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
                      {activeTemplate?.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {activeTemplate?.description}
                    </p>
                  </div>

                  {/* Form Input Groups */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        Client & Case Particulars
                      </h4>
                      <button
                        type="button"
                        onClick={() => setIsWizardOpen(true)}
                        className="px-2.5 py-1 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
                        title="Fill client & case particulars field-by-field using the interactive Form Wizard"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Step-by-Step Wizard</span>
                      </button>
                    </div>

                    {/* Dynamic Form Input Groups based on activeTemplate.fields */}
                    {fieldGroups.length > 0 ? (
                      fieldGroups.map((group) => {
                        const header = getGroupHeader(group.key);
                        return (
                          <div
                            key={group.key}
                            className="space-y-3 p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800"
                          >
                            <div className="flex items-center justify-between">
                              <h5 className={`text-xs font-semibold ${header.color}`}>
                                {header.title}
                              </h5>
                              {header.titleMr && (
                                <span className="text-[11px] text-slate-500 font-marathi">
                                  {header.titleMr}
                                </span>
                              )}
                            </div>
                            <div className="space-y-2.5">
                              {group.fields.map((field: any) => renderField(field))}
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800/40 text-center text-xs text-slate-500 dark:text-slate-400">
                        No custom fields required for this template.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Draggable Splitter handle for Form Wizard vs Draft Preview */}
        {effectiveDevice === 'desktop' && viewMode === 'split' && (
          <div
            onMouseDown={handleMouseDownFormResize}
            className="no-print w-2 hover:w-2 bg-slate-800 hover:bg-indigo-500/50 cursor-col-resize z-20 flex items-center justify-center group transition-colors shrink-0"
            title="Drag left/right to adjust Form Wizard pane width"
          >
            <div className="w-0.5 h-8 bg-slate-600 group-hover:bg-indigo-300 rounded-full" />
          </div>
        )}

        {/* Center / Right Column: Live Legal Document Draft & Editor */}
        {((effectiveDevice === 'desktop' && (viewMode === 'split' || viewMode === 'preview')) ||
          ((effectiveDevice === 'tablet' || effectiveDevice === 'mobile') && tabletTab === 'canvas')) && (
          <div className="flex-1 flex flex-col bg-slate-100 dark:bg-slate-950 overflow-hidden relative">
            {/* Document Action Toolbar */}
            <div className="no-print border-b border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900/60 px-2.5 sm:px-4 py-2 flex flex-col lg:flex-row lg:flex-wrap lg:items-center lg:justify-between gap-2 shrink-0 min-w-0">
              <div className="flex items-center gap-2 overflow-x-auto scrollbar-none flex-nowrap lg:flex-wrap lg:overflow-visible min-w-0">
                <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[160px] sm:max-w-[260px] lg:max-w-none shrink-0">
                  {activeTemplate?.title || documentTitle}
                </span>
                <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hidden sm:inline border border-slate-200 dark:border-slate-700 shrink-0 whitespace-nowrap">
                  {documentBody.length} chars
                </span>

                {/* View Mode Toggle: TipTap AI / Lexical / Visual Rich Text / Code View */}
                <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-300 dark:border-slate-700 ml-2">
                  <button
                    onClick={() => {
                      if (docEditorMode === 'code' && docRichEditorRef.current) {
                        docRichEditorRef.current.innerHTML = formatDocToHtml(documentBody);
                      }
                      setDocEditorMode('ai');
                    }}
                    className={`flex items-center gap-1 text-[11px] px-2.5 py-1 rounded font-medium transition ${
                      docEditorMode === 'ai'
                        ? 'bg-purple-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                    title="TipTap AI Editor (Copilot autocomplete)"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>TipTap AI</span>
                  </button>

                  <button
                    onClick={() => {
                      if (docEditorMode === 'code' && docRichEditorRef.current) {
                        docRichEditorRef.current.innerHTML = formatDocToHtml(documentBody);
                      }
                      setDocEditorMode('visual');
                    }}
                    className={`flex items-center gap-1 text-[11px] px-2.5 py-1 rounded font-medium transition ${
                      docEditorMode === 'visual'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                    title="Render document draft as Visual Rich Text (HTML formatted)"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Visual</span>
                  </button>
                  <button
                    onClick={() => {
                      if (docEditorMode === 'visual' && docRichEditorRef.current) {
                        setDocumentBody(docRichEditorRef.current.innerHTML);
                      }
                      setDocEditorMode('code');
                    }}
                    className={`flex items-center gap-1 text-[11px] px-2.5 py-1 rounded font-medium transition ${
                      docEditorMode === 'code'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                    title="View and edit raw HTML tags directly"
                  >
                    <Code className="w-3 h-3" />
                    <span>Code</span>
                  </button>
                </div>

                {/* Paper Size Selector: Legal (8.5x14) vs A4 (8.27x11.69) */}
                <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-300 dark:border-slate-700 ml-1.5">
                  <button
                    onClick={() => setPaperSize('legal')}
                    className={`text-[11px] px-2.5 py-1 rounded font-medium transition ${
                      paperSize === 'legal'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                    title="Legal Paper (8.5 x 14 in) - Standard Indian District & High Court Petitions"
                  >
                    Legal (8.5" × 14")
                  </button>
                  <button
                    onClick={() => setPaperSize('a4')}
                    className={`text-[11px] px-2.5 py-1 rounded font-medium transition ${
                      paperSize === 'a4'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                    title="A4 Paper (8.27 x 11.69 in) - Standard Notices & Agreements"
                  >
                    A4 (8.27" × 11.69")
                  </button>
                </div>
                {/* Status Verified Badge (Samrat Legal style) */}
                <span className="hidden xl:inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-100 dark:text-emerald-300 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 px-2.5 py-1 rounded-lg">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>माहिती तपासली (Verified)</span>
                </span>

                {/* Document Font Size controls: A- / 14pt / A+ (Samrat Legal style) */}
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg p-0.5" title="दस्तऐवज फॉन्ट आकार (Font Size)">
                  <button
                    type="button"
                    onClick={() => setCourtDocFontSize((s) => Math.max(10, s - 1))}
                    className="px-2 py-0.5 text-xs font-bold text-slate-700 hover:text-slate-900 hover:bg-slate-200 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-700 rounded cursor-pointer"
                    title="फॉन्ट आकार कमी करा (A-)"
                  >
                    A-
                  </button>
                  <span className="text-xs font-bold text-amber-700 dark:text-amber-400 px-1 font-mono">
                    {courtDocFontSize}pt
                  </span>
                  <button
                    type="button"
                    onClick={() => setCourtDocFontSize((s) => Math.min(24, s + 1))}
                    className="px-2 py-0.5 text-xs font-bold text-slate-700 hover:text-slate-900 hover:bg-slate-200 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-700 rounded cursor-pointer"
                    title="फॉन्ट आकार वाढवा (A+)"
                  >
                    A+
                  </button>
                </div>

                {/* Fit to Mobile vs Original Size */}
                <div className="hidden sm:flex items-center gap-1 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setIsFitToMobile(true)}
                    className={`px-2 py-0.5 text-[11px] font-bold rounded flex items-center gap-1 transition-colors cursor-pointer ${
                      isFitToMobile
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-700 hover:text-slate-900 hover:bg-slate-200 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-700'
                    }`}
                    title="स्क्रीनच्या रुंदीनुसार कागद बसवा (Fit to Screen / Fit to Mobile)"
                  >
                    <Smartphone className="w-3 h-3" />
                    <span>Fit to Mobile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsFitToMobile(false);
                      setZoomLevel(100);
                    }}
                    className={`px-2 py-0.5 text-[11px] font-bold rounded flex items-center gap-1 transition-colors cursor-pointer ${
                      !isFitToMobile && zoomLevel === 100
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-700 hover:text-slate-900 hover:bg-slate-200 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-700'
                    }`}
                    title="मूळ कागद आकार १००% (Original Size)"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Original Size</span>
                  </button>
                </div>

                {/* Zoom Controls */}
                <div className="hidden md:flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsFitToMobile(false);
                      setZoomLevel((z) => Math.max(50, z - 10));
                    }}
                    className="p-1 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded cursor-pointer"
                    title="झूम कमी (Zoom Out)"
                  >
                    <ZoomOut className="w-3 h-3" />
                  </button>
                  <span className="text-[11px] font-mono font-bold text-slate-700 dark:text-slate-300 px-1">
                    {zoomLevel}%
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsFitToMobile(false);
                      setZoomLevel((z) => Math.min(180, z + 10));
                    }}
                    className="p-1 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded cursor-pointer"
                    title="झूम वाढवा (Zoom In)"
                  >
                    <ZoomIn className="w-3 h-3" />
                  </button>
                </div>

                {/* Scroll Top / Bottom */}
                <div className="hidden lg:flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => documentCanvasContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
                    className="p-1 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded cursor-pointer"
                    title="कागदाच्या सुरुवातीला / वर जा (Scroll to Top)"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => documentCanvasContainerRef.current?.scrollTo({ top: documentCanvasContainerRef.current.scrollHeight, behavior: 'smooth' })}
                    className="p-1 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded cursor-pointer"
                    title="कागदाच्या शेवटी / खाली जा (Scroll to Bottom)"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>

                {/* Color Mode / B&W */}
                <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs">
                  <button
                    type="button"
                    onClick={() => setIsColorMode(true)}
                    className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer ${
                      isColorMode ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
                    }`}
                    title="रंगीत मोड (Color Preview)"
                  >
                    <span>🎨 रंगीत</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsColorMode(false)}
                    className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer ${
                      !isColorMode ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
                    }`}
                    title="कृष्णधवल कोर्ट मोड (Black & White Court Standard)"
                  >
                    <span>🖤 B&W</span>
                  </button>
                </div>

                {/* Direct A4 Editing Toggle (✏️ थेट PDF/A4 संपादन) */}
                <button
                  type="button"
                  onClick={() => setIsDirectA4Editing(!isDirectA4Editing)}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer ${
                    isDirectA4Editing
                      ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-200 border border-amber-500/60 ring-1 ring-amber-400/50'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700'
                  }`}
                  title="कागदावरील कोणत्याही मजकुरावर थेट क्लिक करून टाईप करा (Direct A4 Click & Type Editor)"
                >
                  <Edit3 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>✏️ थेट PDF/A4 संपादन</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none flex-nowrap lg:flex-wrap lg:overflow-visible min-w-0">
                {/* Visual Rich Text Formatting Controls */}
                {docEditorMode === 'visual' && (
                  <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg border border-slate-300 dark:border-slate-700/80 mr-2">
                    <button
                      onClick={() => handleDocExecCommand('bold')}
                      className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition"
                      title="Bold Selection (Ctrl+B)"
                    >
                      <Bold className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDocExecCommand('italic')}
                      className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition"
                      title="Italic Selection (Ctrl+I)"
                    >
                      <Italic className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDocExecCommand('underline')}
                      className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition"
                      title="Underline Selection (Ctrl+U)"
                    >
                      <Underline className="w-3.5 h-3.5" />
                    </button>
                    {/* Format Painter (🎨) */}
                    <button
                      type="button"
                      onClick={() => {
                        if (copiedFormat) {
                          const selStr = window.getSelection()?.toString().trim();
                          if (selStr && selStr.length > 0) {
                            handleDocExecCommand('applyFormat');
                          } else {
                            setCopiedFormat(null);
                            setIsFormatSticky(false);
                          }
                        } else {
                          handleDocExecCommand('copyFormat', 'single');
                        }
                      }}
                      onDoubleClick={(e) => {
                        e.preventDefault();
                        handleDocExecCommand('copyFormat', 'sticky');
                      }}
                      className={`flex items-center gap-1 text-[11px] px-2 py-0.5 rounded font-medium transition cursor-pointer select-none ${
                        copiedFormat
                          ? isFormatSticky
                            ? 'bg-amber-400 text-black font-extrabold ring-2 ring-amber-200 shadow-md'
                            : 'bg-amber-500 text-black font-bold ring-2 ring-amber-300 animate-pulse'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-300 dark:border-slate-700'
                      }`}
                      title={
                        copiedFormat
                          ? isFormatSticky
                            ? 'Sticky Format Painter Active! Select text anywhere to format continuously. Click or press Esc to exit.'
                            : 'Click to Apply Format. Double-click Format Painter button to lock sticky for multiple applies.'
                          : 'Format Painter: Single click to copy & apply once. Double-click to lock sticky for multiple applies.'
                      }
                    >
                      <Paintbrush className={`w-3.5 h-3.5 ${copiedFormat ? 'text-slate-950 font-bold' : 'text-amber-500 dark:text-amber-400'}`} />
                      <span>
                        {copiedFormat
                          ? isFormatSticky
                            ? 'Sticky Painter 📌'
                            : 'Apply Format'
                          : 'Format Painter'}
                      </span>
                    </button>
                    <div className="h-3 w-px bg-slate-300 dark:bg-slate-700 mx-0.5" />
                    <button
                      onClick={() => handleDocExecCommand('align', 'left')}
                      className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition"
                      title="Align Left"
                    >
                      <AlignLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDocExecCommand('align', 'center')}
                      className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition"
                      title="Align Center"
                    >
                      <AlignCenter className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDocExecCommand('align', 'right')}
                      className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition"
                      title="Align Right"
                    >
                      <AlignRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDocExecCommand('align', 'justify')}
                      className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition"
                      title="Align Justify"
                    >
                      <AlignJustify className="w-3.5 h-3.5" />
                    </button>
                    <div className="h-3 w-px bg-slate-300 dark:bg-slate-700 mx-0.5" />

                    {/* Font Size Dropdown */}
                    <select
                      title="Font Size"
                      defaultValue=""
                      onMouseDown={() => {
                        const sel = window.getSelection();
                        if (sel && sel.rangeCount > 0 && docRichEditorRef.current) {
                          const r = sel.getRangeAt(0);
                          if (
                            docRichEditorRef.current.contains(r.startContainer) &&
                            docRichEditorRef.current.contains(r.endContainer)
                          ) {
                            savedSelectionRangeRef.current = r.cloneRange();
                            activeTargetRangeRef.current = r.cloneRange();
                          }
                        }
                      }}
                      onChange={(e) => {
                        if (e.target.value) {
                          const targetRange = activeTargetRangeRef.current || savedSelectionRangeRef.current;
                          handleDocExecCommand('fontSizePt', e.target.value, targetRange);
                        }
                      }}
                      className="h-[26px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1 text-xs text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer mr-1"
                    >
                      <option value="" disabled>Size</option>
                      <option value="8">8 pt</option>
                      <option value="9">9 pt</option>
                      <option value="10">10 pt</option>
                      <option value="11">11 pt</option>
                      <option value="12">12 pt</option>
                      <option value="13">13 pt</option>
                      <option value="14">14 pt</option>
                      <option value="16">16 pt</option>
                      <option value="18">18 pt</option>
                      <option value="20">20 pt</option>
                      <option value="22">22 pt</option>
                      <option value="24">24 pt</option>
                      <option value="28">28 pt</option>
                      <option value="32">32 pt</option>
                      <option value="36">36 pt</option>
                      <option value="48">48 pt</option>
                      <option value="72">72 pt</option>
                    </select>

                    {/* Font Size Increase / Decrease buttons Removed as per request */}
                    <div className="h-3 w-px bg-slate-300 dark:bg-slate-700 mx-0.5" />

                    {/* Manual Line Spacing Input */}
                    <div
                      className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 mr-1"
                      title="Type exact Line Spacing (e.g. 1.0, 1.2, 1.5, 1.6, 2.0)"
                      onMouseDown={() => {
                        const sel = window.getSelection();
                        if (sel && sel.rangeCount > 0 && docRichEditorRef.current) {
                          const r = sel.getRangeAt(0);
                          if (
                            docRichEditorRef.current.contains(r.startContainer) &&
                            docRichEditorRef.current.contains(r.endContainer)
                          ) {
                            savedSelectionRangeRef.current = r.cloneRange();
                            activeTargetRangeRef.current = r.cloneRange();
                          }
                        }
                      }}
                    >
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">Line:</span>
                      <input
                        type="number"
                        min="0.5"
                        max="5.0"
                        step="0.1"
                        defaultValue="1.6"
                        onFocus={() => {
                          if (savedSelectionRangeRef.current && docRichEditorRef.current) {
                            if (
                              docRichEditorRef.current.contains(savedSelectionRangeRef.current.startContainer) &&
                              docRichEditorRef.current.contains(savedSelectionRangeRef.current.endContainer)
                            ) {
                              activeTargetRangeRef.current = savedSelectionRangeRef.current.cloneRange();
                            }
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const targetRange = activeTargetRangeRef.current || savedSelectionRangeRef.current;
                            handleDocExecCommand('lineSpacing', (e.target as HTMLInputElement).value, targetRange);
                          }
                        }}
                        onBlur={(e) => {
                          const targetRange = activeTargetRangeRef.current || savedSelectionRangeRef.current;
                          if (e.target.value) {
                            handleDocExecCommand('lineSpacing', e.target.value, targetRange);
                          }
                        }}
                        className="w-9 bg-transparent text-slate-900 dark:text-slate-200 text-xs font-semibold focus:outline-none text-center"
                      />
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">x</span>
                      <select
                        onMouseDown={() => {
                          const sel = window.getSelection();
                          if (sel && sel.rangeCount > 0 && docRichEditorRef.current) {
                            const r = sel.getRangeAt(0);
                            if (
                              docRichEditorRef.current.contains(r.startContainer) &&
                              docRichEditorRef.current.contains(r.endContainer)
                            ) {
                              savedSelectionRangeRef.current = r.cloneRange();
                              activeTargetRangeRef.current = r.cloneRange();
                            }
                          }
                        }}
                        onChange={(e) => {
                          if (e.target.value) {
                            const input = e.target.previousElementSibling?.previousElementSibling as HTMLInputElement;
                            if (input) input.value = e.target.value;
                            const targetRange = activeTargetRangeRef.current || savedSelectionRangeRef.current;
                            handleDocExecCommand('lineSpacing', e.target.value, targetRange);
                          }
                        }}
                        className="bg-transparent text-slate-500 dark:text-slate-400 text-[10px] focus:outline-none cursor-pointer border-l border-slate-300 dark:border-slate-700 pl-0.5"
                        defaultValue=""
                      >
                        <option value="" disabled>▾</option>
                        <option value="1.0">1.0x (Single)</option>
                        <option value="1.15">1.15x</option>
                        <option value="1.5">1.5x</option>
                        <option value="1.6">1.6x (Court Standard)</option>
                        <option value="2.0">2.0x (Double)</option>
                      </select>
                    </div>

                    {/* Increase / Decrease Indent */}
                    <button
                      onClick={() => handleDocExecCommand('outdent')}
                      className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition"
                      title="Decrease Indent / Outdent Left"
                    >
                      <Outdent className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDocExecCommand('indent')}
                      className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition"
                      title="Increase Indent / Tab Right"
                    >
                      <Indent className="w-3.5 h-3.5" />
                    </button>

                    {/* Insert Table */}
                    <button
                      onClick={() => handleDocExecCommand('insertTable')}
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/80 dark:hover:bg-emerald-900 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/60 rounded font-medium transition"
                      title="Insert Legal Table into Document"
                    >
                      <Table className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      <span>Table</span>
                    </button>

                    <div className="h-3 w-px bg-slate-300 dark:bg-slate-700 mx-0.5" />
                    <button
                      onClick={() => handleDocExecCommand('insertPageBreak')}
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/80 dark:hover:bg-indigo-900 text-indigo-800 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700/60 rounded font-medium transition"
                      title="Insert Page Break (Forces Page Break in Screen Preview, Print & Word Exporter)"
                    >
                      <Scissors className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      <span>Page Break</span>
                    </button>
                    <button
                      onClick={() => handleTranslateDocument()}
                      disabled={isTranslating}
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/80 dark:hover:bg-indigo-900 disabled:opacity-50 text-indigo-800 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700/60 rounded font-medium transition"
                      title="Translate active document draft between English and Marathi (Devanagari)"
                    >
                      <Languages className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      <span>{isTranslating ? 'Translating...' : 'Translate'}</span>
                    </button>
                    <button
                      onClick={() => handleGrammarCheck()}
                      disabled={isCheckingGrammar}
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/80 dark:hover:bg-amber-900 disabled:opacity-50 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/60 rounded font-medium transition"
                      title="Check formal Marathi grammar and legal style"
                    >
                      <Sparkles className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                      <span>{isCheckingGrammar ? 'Checking...' : 'Grammar Check'}</span>
                    </button>
                    <button
                      onClick={() => handleClearHighlights()}
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 bg-gray-50 hover:bg-gray-100 dark:bg-gray-800/80 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 border border-gray-300 dark:border-gray-600 rounded font-medium transition"
                      title="Clear all yellow grammar highlights from the document"
                    >
                      <Eraser className="w-3 h-3 text-gray-500 dark:text-gray-400" />
                      <span>Clear Highlights</span>
                    </button>
                    <button
                      onClick={() => handleDraftClause()}
                      disabled={isDraftingClause}
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/80 dark:hover:bg-purple-900 disabled:opacity-50 text-purple-800 dark:text-purple-300 border border-purple-300 dark:border-purple-700/60 rounded font-medium transition"
                      title="Draft a new Marathi clause using AI"
                    >
                      <PlusCircle className="w-3 h-3 text-purple-600 dark:text-purple-400" />
                      <span>{isDraftingClause ? 'Drafting...' : 'AI Clause Drafter'}</span>
                    </button>
                  </div>
                )}

                {/* Standard Clauses Quick Insert */}
                {activeTemplate?.standardClauses && activeTemplate.standardClauses.length > 0 && (
                  <div className="hidden lg:flex items-center gap-1.5">
                    {activeTemplate.standardClauses.map((clause) => (
                      <button
                        key={clause.id}
                        onClick={() => {
                          const textToInsert = clause.contentMr || clause.content;
                          if (docEditorMode === 'visual' && docRichEditorRef.current) {
                            docRichEditorRef.current.focus();
                            document.execCommand('insertHTML', false, `<p>${textToInsert}</p>`);
                            setDocumentBody(docRichEditorRef.current.innerHTML);
                          } else {
                            setDocumentBody((prev) => `${prev}\n\n${textToInsert}`);
                          }
                        }}
                        className="text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-300 border border-slate-300 dark:border-slate-700 transition flex items-center gap-1"
                        title={clause.content}
                      >
                        <PlusCircle className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        {clause.titleMr || clause.title}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  onClick={handleCopy}
                  className="flex items-center gap-1 text-xs px-2.5 py-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg transition"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            {/* Document Content View */}
            <div
              ref={documentCanvasContainerRef}
              className="flex-1 overflow-y-auto overflow-x-auto p-2 sm:p-4 md:p-8 flex flex-col items-center bg-slate-200/80 dark:bg-slate-950/70"
            >
              <div
                style={{
                  transform: effectiveDevice === 'desktop'
                    ? (isFitToMobile ? 'scale(0.85)' : zoomLevel !== 100 ? `scale(${zoomLevel / 100})` : 'none')
                    : (isFitToMobile ? 'none' : zoomLevel !== 100 ? `scale(${zoomLevel / 100})` : 'none'),
                  transformOrigin: 'top center',
                  ['--court-doc-font-size' as any]: `${courtDocFontSize}pt`,
                  fontSize: `${courtDocFontSize}pt`,
                  filter: !isColorMode ? 'grayscale(100%)' : 'none',
                  maxWidth: isFitToMobile ? '100%' : '850px'
                }}
                className={`w-full max-w-3xl document-page paper-${paperSize} rounded-xl border border-slate-300/40 relative h-auto bg-white text-slate-900 font-marathi mb-12 sm:mb-16 shadow-2xl shrink-0 transition-transform duration-150`}
              >
                {/* Dynamic Natural Page Break Indicators (simple dashed line) */}
                {docEditorMode === 'visual' && naturalPageBreaks.map((nb, idx) => (
                  <div
                    key={`nat-break-${idx}`}
                    className="no-print natural-page-indicator"
                    style={{ top: `${nb.y}px` }}
                  >
                    <div className="natural-page-line" />
                  </div>
                ))}

                {docEditorMode === 'ai' ? (
                  <TipTapEditor
                    documentBody={documentBody || ''}
                    onChange={(html) => setDocumentBody(html)}
                    apiKey={apiKey}
                    contextParams={{
                      templateTitle: activeTemplate?.title || documentTitle,
                      clientFacts: facts
                    }}
                  />

                ) : docEditorMode === 'visual' ? (
                  <div
                    ref={docRichEditorRef}
                    contentEditable={isDirectA4Editing}
                    suppressContentEditableWarning
                    onMouseUp={() => {
                      const sel = window.getSelection();
                      if (sel && sel.rangeCount > 0 && docRichEditorRef.current) {
                        const r = sel.getRangeAt(0);
                        if (
                          docRichEditorRef.current.contains(r.startContainer) &&
                          docRichEditorRef.current.contains(r.endContainer)
                        ) {
                          savedSelectionRangeRef.current = r.cloneRange();
                        }
                      }
                      if (isFormatSticky && copiedFormat) {
                        const selStr = window.getSelection()?.toString().trim();
                        if (selStr && selStr.length > 0) {
                          handleDocExecCommand('applyFormat');
                        }
                      }
                    }}
                    onKeyUp={() => {
                      const sel = window.getSelection();
                      if (sel && sel.rangeCount > 0 && docRichEditorRef.current) {
                        const r = sel.getRangeAt(0);
                        if (
                          docRichEditorRef.current.contains(r.startContainer) &&
                          docRichEditorRef.current.contains(r.endContainer)
                        ) {
                          savedSelectionRangeRef.current = r.cloneRange();
                        }
                      }
                    }}
                    onInput={() => {
                      if (docRichEditorRef.current) {
                        isSelfEditingRef.current = true;
                        setDocumentBody(docRichEditorRef.current.innerHTML);
                      }
                    }}
                    onBlur={() => {
                      if (docRichEditorRef.current) {
                        isSelfEditingRef.current = true;
                        setDocumentBody(docRichEditorRef.current.innerHTML);
                      }
                    }}
                    className="w-full h-auto min-h-[850px] outline-none border-none bg-transparent text-slate-900 font-marathi text-sm md:text-base leading-relaxed selection:bg-indigo-100 p-0 overflow-visible"
                  />
                ) : (
                  <CopilotTextarea
                    value={documentBody}
                    onChange={(e) => setDocumentBody(e.target.value)}
                    className="w-full h-auto min-h-[850px] resize-none outline-none border-none bg-transparent text-slate-900 font-mono text-xs md:text-sm leading-relaxed selection:bg-indigo-100 p-0 overflow-visible"
                    placeholder="Raw legal document draft code will appear here... (AI autocomplete enabled: Start typing and Copilot will suggest the rest of the legal clause!)"
                    autosuggestionsConfig={{
                      textareaPurpose: `You are an AI assistant helping a lawyer draft a ${activeTemplate?.title || documentTitle}. Suggest autocomplete completions for the HTML legal clauses based on the client facts.`,
                      chatApiConfigs: {}
                    }}
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <ClientNotesModal
        isOpen={isNotesModalOpen}
        onClose={() => setIsNotesModalOpen(false)}
        onExtract={handleExtractNotes}
        isLoading={isExtracting}
        activeTemplate={activeTemplate}
        facts={facts}
      />

      <FamilyTreeModal
        isOpen={isFamilyTreeModalOpen}
        onClose={() => setIsFamilyTreeModalOpen(false)}
        onInsertTree={handleInsertFamilyTree}
        initialFacts={facts}
        apiKey={apiKey}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        apiKey={apiKey}
        onSaveApiKey={onSaveApiKey}
        advocateName={advocateName}
        onSaveAdvocateName={onSaveAdvocateName}
        theme={theme}
        onToggleTheme={onToggleTheme}
      />

      <TemplateManagerModal
        isOpen={isTemplateManagerOpen}
        onClose={() => setIsTemplateManagerOpen(false)}
        templates={templates}
        onTemplatesChanged={reloadTemplates}
        onSelectTemplate={(tmplId) => setSelectedTemplateId(tmplId)}
      />

      <FormWizardModal
        isOpen={isWizardOpen}
        onClose={() => setIsWizardOpen(false)}
        fields={allWizardFields}
        facts={facts}
        onFactChange={handleFactChange}
        activeTemplateTitle={activeTemplate?.title || documentTitle}
        apiKey={apiKey}
      />

      {/* SLIDE-OVER CLIENT FORM DRAWER FOR TABLET / MOBILE MODE */}
      {isTabletDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-start bg-black/60 backdrop-blur-sm animate-in fade-in duration-200 no-print">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md h-full border-r border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="p-4 bg-indigo-600 dark:bg-indigo-700 text-white flex items-center justify-between shadow">
              <div className="flex items-center gap-2">
                <PanelLeft className="w-5 h-5" />
                <h3 className="font-bold text-sm sm:text-base">Client & Case Particulars Drawer</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsTabletDrawerOpen(false)}
                className="p-1.5 hover:bg-indigo-700 dark:hover:bg-indigo-800 rounded-lg text-white transition cursor-pointer"
                title="Close Drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/60 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-indigo-900 dark:text-indigo-200">Active Template</p>
                  <p className="text-xs text-indigo-700 dark:text-indigo-300 font-medium">{activeTemplate?.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsTabletDrawerOpen(false);
                    setIsNotesModalOpen(true);
                  }}
                  className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1 shadow cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Notes
                </button>
              </div>

              {fieldGroups.length > 0 ? (
                fieldGroups.map((group) => {
                  const header = getGroupHeader(group.key);
                  return (
                    <div
                      key={`drawer-${group.key}`}
                      className="space-y-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700"
                    >
                      <div className="flex items-center justify-between">
                        <h5 className={`text-xs font-bold ${header.color}`}>
                          {header.title}
                        </h5>
                        {header.titleMr && (
                          <span className="text-[11px] text-slate-500 font-marathi">
                            {header.titleMr}
                          </span>
                        )}
                      </div>
                      <div className="space-y-3">
                        {group.fields.map((field: any) => renderField(field))}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800/40 text-center text-xs text-slate-500">
                  No custom form fields for this template.
                </div>
              )}
            </div>

            <div className="p-3 bg-slate-100 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-500 dark:text-slate-400">Updates draft real-time</span>
              <button
                type="button"
                onClick={() => setIsTabletDrawerOpen(false)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl shadow cursor-pointer"
              >
                Done Editing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* NEW DOCUMENT DRAFT MODAL */}
      {isNewDraftModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in duration-150 text-slate-900 dark:text-white">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3.5">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                Create New Document Draft
              </h3>
              <button
                type="button"
                onClick={() => setIsNewDraftModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-normal">
              Select how you want to initialize your new document draft for{' '}
              <span className="font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded-md border border-indigo-200/60 dark:border-indigo-800/60">
                {activeTemplate?.title}
              </span>:
            </p>

            <div className="space-y-3 pt-1">
              {/* Option A: Keep current inputs / Duplicate */}
              <button
                type="button"
                onClick={() => handleCreateNewDraft('duplicate')}
                className="w-full text-left p-4 bg-slate-50 hover:bg-indigo-50/70 dark:bg-slate-800/60 dark:hover:bg-indigo-950/40 border-2 border-indigo-200 hover:border-indigo-500 dark:border-slate-700 dark:hover:border-indigo-500 rounded-xl transition group flex items-start gap-3.5 cursor-pointer shadow-sm"
              >
                <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-900/60 border border-indigo-300 dark:border-indigo-700 flex items-center justify-center text-indigo-700 dark:text-indigo-300 shrink-0 group-hover:bg-indigo-600 group-hover:text-white transition">
                  <Copy className="w-5 h-5" />
                </div>
                <div className="space-y-1 flex-1">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-300">
                      Keep Current Inputs (Duplicate Draft)
                    </h4>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 dark:bg-indigo-900/80 dark:text-indigo-200">
                      Copy Details
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    Spawns a new document copy keeping all entered client details, addresses, and court facts intact. Great for related parties or similar case filings.
                  </p>
                </div>
              </button>

              {/* Option B: Start fresh */}
              <button
                type="button"
                onClick={() => handleCreateNewDraft('fresh')}
                className="w-full text-left p-4 bg-slate-50 hover:bg-purple-50/70 dark:bg-slate-800/60 dark:hover:bg-purple-950/40 border-2 border-purple-200 hover:border-purple-500 dark:border-slate-700 dark:hover:border-purple-500 rounded-xl transition group flex items-start gap-3.5 cursor-pointer shadow-sm"
              >
                <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-900/60 border border-purple-300 dark:border-purple-700 flex items-center justify-center text-purple-700 dark:text-purple-300 shrink-0 group-hover:bg-purple-600 group-hover:text-white transition">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="space-y-1 flex-1">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-purple-600 dark:group-hover:text-purple-300">
                      Start Fresh Draft (Reset Inputs)
                    </h4>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-purple-100 text-purple-800 dark:bg-purple-900/80 dark:text-purple-200">
                      New Client
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    Resets all client form inputs back to template defaults to start drafting for a brand new client case.
                  </p>
                </div>
              </button>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsNewDraftModalOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <AccountAuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        isSignedIn={isPrivateDraftSession}
        userEmail={authEmail}
      />
    </div>
  );
};

