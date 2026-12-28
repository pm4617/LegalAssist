import fs from 'fs';
import path from 'path';
import os from 'os';
import { templateService } from './template.service.js';
import { exportService } from './export.service.js';
import { draftStore } from './draft-store.service.js';
import { copilotService } from './copilot.service.js';
import { generateDirectDraftForTelegram } from '../routes/ai-drafting.routes.js';
import mammoth from 'mammoth';
import pdfParse from 'pdf-parse';
import { getMarathiTodayDate } from '../utils/date.utils.js';
import { ClientFacts, LegalTemplate, FieldDefinition } from '../types/index.js';

interface TelegramSession {
  chatId: number;
  state: 'IDLE' | 'SELECTING_TEMPLATE' | 'SELECTING_MODE' | 'IN_WIZARD' | 'AWAITING_NARRATION' | 'GENERATING'
    | 'AILEGAL_AWAITING_TEMPLATE' | 'AILEGAL_AWAITING_FACTS' | 'AILEGAL_AWAITING_FORMAT';
  templateId?: string;
  templateText?: string;
  templateFileName?: string;
  studioFacts?: string;
  studioFormat?: 'docx' | 'pdf' | 'both';
  currentFieldIndex: number;
  facts: ClientFacts;
  updatedAt: number;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export class TelegramBotService {
  private botToken: string = process.env.TELEGRAM_BOT_TOKEN || '';
  private botUsername: string = '';
  private isPolling: boolean = false;
  private offset: number = 0;
  private pollTimer: NodeJS.Timeout | null = null;
  private activePollId: number = 0;
  private sessions: Map<number, TelegramSession> = new Map();

  constructor() {
    this.botToken = this.loadSavedToken();
    if (this.botToken && !process.env.VERCEL) {
      this.startPolling();
    }
  }

  private getStoragePath(): string {
    if (process.env.VERCEL) {
      return path.join(os.tmpdir(), 'telegram-config.json');
    }
    const serverData = path.join(process.cwd(), 'server', 'data', 'telegram-config.json');
    if (fs.existsSync(serverData) || fs.existsSync(path.dirname(serverData))) {
      return serverData;
    }
    const localData = path.join(process.cwd(), 'data', 'telegram-config.json');
    if (fs.existsSync(localData) || fs.existsSync(path.dirname(localData))) {
      return localData;
    }
    return path.join(__dirname, '../../data/telegram-config.json');
  }

  private loadSavedToken(): string {
    if (process.env.TELEGRAM_BOT_TOKEN) return process.env.TELEGRAM_BOT_TOKEN.trim();
    const candidates = [
      this.getStoragePath(),
      path.join(process.cwd(), 'server', 'data', 'telegram-config.json'),
      path.join(process.cwd(), 'data', 'telegram-config.json'),
      path.join(__dirname, '../../data/telegram-config.json'),
    ];
    for (const targetFile of candidates) {
      try {
        if (fs.existsSync(targetFile)) {
          const raw = fs.readFileSync(targetFile, 'utf8');
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.token === 'string' && parsed.token.trim()) {
            return parsed.token.trim();
          }
        }
      } catch {}
    }
    return '';
  }

  private saveTokenToStorage(token: string): void {
    try {
      const targetFile = this.getStoragePath();
      const dir = path.dirname(targetFile);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(targetFile, JSON.stringify({ token }, null, 2), 'utf8');
    } catch (err) {
      console.warn('Failed to save telegram token to storage:', err);
    }
  }

  public setBotToken(token: string) {
    const trimmed = (token || '').trim();
    if (this.botToken === trimmed && (this.isPolling || process.env.VERCEL)) {
      return;
    }
    this.stopPolling();
    this.botToken = trimmed;
    this.saveTokenToStorage(trimmed);

    if (this.botToken && !process.env.VERCEL) {
      this.startPolling();
    }
  }

  public async setWebhook(webhookUrl: string): Promise<{ success: boolean; description?: string }> {
    if (!this.botToken) return { success: false, description: 'No Telegram Bot token configured' };
    try {
      this.stopPolling();
      const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
      if (process.env.VERCEL && !secret) {
        return { success: false, description: 'Set TELEGRAM_WEBHOOK_SECRET before enabling the Telegram webhook on Vercel.' };
      }
      const params = new URLSearchParams({ url: webhookUrl });
      if (secret) params.set('secret_token', secret);
      const url = `https://api.telegram.org/bot${this.botToken}/setWebhook?${params.toString()}`;
      const res = await fetch(url);
      const data: any = await res.json();
      if (data.ok) {
        console.log(`🤖 Telegram Webhook successfully set to: ${webhookUrl}`);
        return { success: true, description: data.description || 'Webhook registered successfully' };
      }
      return { success: false, description: data.description || 'Failed to set Telegram webhook' };
    } catch (err: any) {
      return { success: false, description: err.message || 'Webhook registration error' };
    }
  }

  public getBotToken(): string {
    return this.botToken;
  }

  public getBotUsername(): string {
    return this.botUsername;
  }

  public isBotActive(): boolean {
    return this.isPolling && !!this.botToken;
  }

  public async testConnection(): Promise<{ success: boolean; botName?: string; error?: string }> {
    if (!this.botToken) return { success: false, error: 'No Telegram Bot token configured' };
    try {
      const res = await fetch(`https://api.telegram.org/bot${this.botToken}/getMe`);
      const data: any = await res.json();
      if (data.ok && data.result) {
        this.botUsername = data.result.username || data.result.first_name || '';
        return { success: true, botName: this.botUsername };
      }
      return { success: false, error: data.description || 'Invalid Telegram Bot Token' };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to connect to Telegram API' };
    }
  }

  public async startPolling() {
    if (!this.botToken) return;
    
    // Stop any existing loop and increment poll ID guard
    this.stopPolling();
    this.isPolling = true;
    const currentPollId = ++this.activePollId;

    // Clear any active webhooks so getUpdates polling works cleanly
    try {
      await fetch(`https://api.telegram.org/bot${this.botToken}/deleteWebhook?drop_pending_updates=false`);
    } catch (err) {
      console.error('Failed to delete Telegram webhook:', err);
    }

    // Test token and get bot details
    await this.testConnection();
    console.log(`🤖 Telegram Bot Service started for @${this.botUsername || 'Bot'} (Poll ID: ${currentPollId})`);

    this.pollLoop(currentPollId);
  }

  public stopPolling() {
    this.isPolling = false;
    this.activePollId++;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    console.log('🤖 Telegram Bot Service stopped.');
  }

  private async pollLoop(pollId: number) {
    if (!this.isPolling || pollId !== this.activePollId || !this.botToken) return;

    try {
      const url = `https://api.telegram.org/bot${this.botToken}/getUpdates?offset=${this.offset}&timeout=10`;
      const res = await fetch(url);
      
      if (!this.isPolling || pollId !== this.activePollId) return;

      if (res.ok) {
        const data: any = await res.json();
        if (data.ok && Array.isArray(data.result)) {
          for (const update of data.result) {
            this.offset = Math.max(this.offset, update.update_id + 1);
            await this.handleUpdate(update);
          }
        }
      } else {
        const errJson = await res.json().catch(() => ({}));
        console.error(`Telegram polling HTTP ${res.status} Error:`, errJson);
      }
    } catch (err) {
      console.error('Telegram polling network error:', err);
    } finally {
      if (this.isPolling && pollId === this.activePollId) {
        this.pollTimer = setTimeout(() => this.pollLoop(pollId), 1000);
      }
    }
  }

  public async handleUpdate(update: any) {
    if (update.message) {
      const message = update.message;
      const chatId = message.chat?.id;
      const text = (message.text || '').trim();
      const session = this.sessions.get(chatId);

      if (message.document && session?.state === 'AILEGAL_AWAITING_TEMPLATE') {
        await this.processStudioTemplateDocument(chatId, session, message.document);
        return;
      }

      const trimmed = text.trim();
      const lower = trimmed.toLowerCase();

      // Check for global cancel or help commands
      if (trimmed === '/cancel' || lower === 'cancel') {
        this.sessions.delete(chatId);
        await this.sendMessage(chatId, '❌ <b>सत्र रद्द करण्यात आले आहे (Session cancelled).</b> नवीन मसुदा तयार करण्यासाठी /start दाबा.');
        return;
      }

      if (trimmed === '/help') {
        await this.sendMessage(
          chatId,
          `🏛️ <b>LegalAssist Telegram Bot Help</b>\n\n` +
          `• /start, /new किंवा /templates - सर्व मसुदे पहा व निवडा (Select template & choose format)\n` +
          `• /studio किंवा /ailegalstudio - विद्यमान template निवडा किंवा .docx/.pdf file upload करा, case facts पाठवा आणि DOCX/PDF मिळवा\n` +
          `• ⭐ चिन्हांकित मसुदे - तुमचे स्वतःचे Custom Templates\n` +
          `• /skip - Skip optional question in questionnaire\n` +
          `• /cancel - Cancel current session\n` +
          `• /help - View commands help\n\n` +
          `💡 <i>तुम्ही केसची माहिती थेट कथन (Narration) स्वरूपात पाठवून त्वरित .docx आणि .pdf मिळवू शकता!</i>`
        );
        return;
      }

      if (/^\/(?:studio|ailegalstudio)$/i.test(trimmed)) {
        await this.handleStudio(chatId);
        return;
      }

      // Start/Greeting check: only trigger if explicitly typed or when not actively in narration
      const isStartCmd = /^\/(?:start|new|restart|templates?|list)$/i.test(trimmed);
      const isGreeting = /^(?:hello|hi|hey|namaste|नमस्कार|प्रणाम)$/i.test(lower);

      if (isStartCmd || (!session && isGreeting)) {
        await this.handleStart(chatId);
        return;
      }

      if (!session || session.state === 'IDLE' || session.state === 'SELECTING_TEMPLATE') {
        await this.handleStart(chatId);
        return;
      }

      if (session.state === 'SELECTING_MODE') {
        if (session.templateId) {
          await this.handleTemplateSelected(chatId, session.templateId);
        } else {
          await this.handleStart(chatId);
        }
        return;
      }

      if (session.state === 'AWAITING_NARRATION') {
        await this.processNarrationInput(chatId, session, text);
        return;
      }

      if (session.state === 'AILEGAL_AWAITING_TEMPLATE') {
        await this.sendStudioTemplateChoiceMenu(chatId);
        return;
      }

      if (session.state === 'AILEGAL_AWAITING_FACTS') {
        await this.processStudioFacts(chatId, session, text);
        return;
      }

      if (session.state === 'AILEGAL_AWAITING_FORMAT') {
        const format = lower === 'docx' ? 'docx' : lower === 'pdf' ? 'pdf' : lower === 'both' ? 'both' : '';
        if (format) {
          await this.processStudioFormat(chatId, session, format);
        } else {
          await this.sendStudioFormatKeyboard(chatId);
        }
        return;
      }

      if (session.state === 'GENERATING') {
        await this.sendMessage(chatId, '⏳ <i>कृपया थोडा वेळ थांबा, AI Legal Copilot मसुदा तयार करत आहे...</i>');
        return;
      }

      if (session.state === 'IN_WIZARD') {
        if (trimmed === '/skip' || lower === 'skip') {
          await this.processAnswer(chatId, session, '');
        } else {
          await this.processAnswer(chatId, session, text);
        }
      }
    } else if (update.callback_query) {
      const cb = update.callback_query;
      const chatId = cb.message?.chat?.id;
      const data = cb.data || '';

      if (!chatId) return;

      // Acknowledge button click
      await fetch(`https://api.telegram.org/bot${this.botToken}/answerCallbackQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callback_query_id: cb.id })
      }).catch(() => {});

      if (data.startsWith('tmpl_')) {
        const templateId = data.replace('tmpl_', '');
        await this.handleTemplateSelected(chatId, templateId);
      } else if (data === 'studio_menu') {
        await this.handleStudio(chatId);
      } else if (data === 'studio_upload_tmpl') {
        await this.promptStudioTemplateUpload(chatId);
      } else if (data.startsWith('studio_pg_')) {
        const page = parseInt(data.replace('studio_pg_', ''), 10);
        await this.handleStudioTemplateList(chatId, isNaN(page) ? 0 : page);
      } else if (data.startsWith('st_')) {
        const templateId = data.slice(3);
        await this.handleStudioTemplateSelected(chatId, templateId);
      } else if (data.startsWith('mode_wizard_') || data === 'mode_wizard') {
        const session = this.sessions.get(chatId);
        const templateId = data.startsWith('mode_wizard_') ? data.replace('mode_wizard_', '') : (session?.templateId || '');
        await this.startWizardForTemplate(chatId, templateId);
      } else if (data.startsWith('mode_narration_') || data === 'mode_narration') {
        const session = this.sessions.get(chatId);
        const templateId = data.startsWith('mode_narration_') ? data.replace('mode_narration_', '') : (session?.templateId || '');
        await this.startNarrationMode(chatId, templateId);
      } else if (data.startsWith('studio_format_')) {
        const session = this.sessions.get(chatId);
        const format = data.replace('studio_format_', '') as 'docx' | 'pdf' | 'both';
        if (session?.state === 'AILEGAL_AWAITING_FORMAT') {
          await this.processStudioFormat(chatId, session, format);
        }
      } else if (data.startsWith('ans_')) {
        let value = data.replace('ans_', '');
        const session = this.sessions.get(chatId);
        if (session && session.state === 'IN_WIZARD' && session.templateId) {
          const template = await templateService.getTemplateAsync(session.templateId);
          if (template) {
            const fields = this.getEffectiveFields(template);
            const field = fields[session.currentFieldIndex];
            if (field) {
              if (value === 'default') {
                value = String(session.facts[field.key] ?? field.defaultValue ?? '');
              } else if (value.startsWith('opt_')) {
                const optIdx = parseInt(value.replace('opt_', ''), 10);
                if (Array.isArray(field.options) && field.options[optIdx] !== undefined) {
                  const opt = field.options[optIdx];
                  value = typeof opt === 'string' ? opt : opt.value;
                }
              }
            }
          }
          await this.processAnswer(chatId, session, value);
        }
      } else if (data === 'cmd_skip') {
        const session = this.sessions.get(chatId);
        if (session && session.state === 'IN_WIZARD') {
          await this.processAnswer(chatId, session, '');
        }
      } else if (data === 'cmd_cancel') {
        this.sessions.delete(chatId);
        await this.sendMessage(chatId, '❌ <b>सत्र रद्द करण्यात आले आहे.</b> Type /start anytime to begin again.');
      } else if (data.startsWith('pg_')) {
        // Pagination: pg_N (where N is zero-based page index)
        const page = parseInt(data.replace('pg_', ''), 10);
        if (!isNaN(page)) {
          await this.handleStart(chatId, page);
        }
      }
    }
  }

  private static readonly PAGE_SIZE = 8;

  private async handleStudio(chatId: number) {
    this.sessions.set(chatId, {
      chatId,
      state: 'AILEGAL_AWAITING_TEMPLATE',
      currentFieldIndex: 0,
      facts: {},
      updatedAt: Date.now(),
    });
    await this.sendStudioTemplateChoiceMenu(chatId);
  }

  private async sendStudioTemplateChoiceMenu(chatId: number) {
    await this.sendMessageWithKeyboard(
      chatId,
      `🏛️ <b>AI Legal Drafting Studio</b>\n\n` +
      `१) खालीलपैकी पर्याय निवडा:\n` +
      `• <b>विद्यमान मसुदा निवडा</b> (LegalAssist template list मधून निवडा), किंवा\n` +
      `• <b>Template File Upload करा</b> (थेट <b>.docx</b> किंवा <b>.pdf</b> file attach करा).\n` +
      `२) त्यानंतर case facts / केसचे तपशील पाठवा.\n` +
      `३) DOCX, PDF किंवा दोन्ही निवडा.`,
      {
        inline_keyboard: [
          [{ text: '📚 विद्यमान मसुदा निवडा (Select Template)', callback_data: 'studio_pg_0' }],
          [{ text: '📎 Template File Upload करा (.docx / .pdf)', callback_data: 'studio_upload_tmpl' }],
          [{ text: '❌ रद्द करा (Cancel)', callback_data: 'cmd_cancel' }],
        ],
      }
    );
  }

  private async promptStudioTemplateUpload(chatId: number) {
    const existing = this.sessions.get(chatId);
    this.sessions.set(chatId, {
      chatId,
      state: 'AILEGAL_AWAITING_TEMPLATE',
      currentFieldIndex: 0,
      facts: existing?.facts || {},
      updatedAt: Date.now(),
    });
    await this.sendMessageWithKeyboard(
      chatId,
      `📎 कृपया template ची <b>.docx</b> किंवा <b>.pdf</b> file या चॅटमध्ये attach करून पाठवा (कमाल 3 MB).\n\n<i>किंवा खालील बटनावर क्लिक करून विद्यमान मसुदा निवडा.</i>`,
      {
        inline_keyboard: [
          [{ text: '📚 विद्यमान मसुदा निवडा (Select Template)', callback_data: 'studio_pg_0' }],
          [{ text: '❌ रद्द करा (Cancel)', callback_data: 'cmd_cancel' }],
        ],
      }
    );
  }

  private async getSortedTemplates(): Promise<LegalTemplate[]> {
    const templates = await templateService.getAllTemplatesAsync();
    if (!templates || templates.length === 0) return [];
    // Prioritize custom templates first, then sort by latest updatedAt or createdAt
    return [...templates].sort((a, b) => {
      const isCustomA = !a.isBuiltIn ? 1 : 0;
      const isCustomB = !b.isBuiltIn ? 1 : 0;
      if (isCustomA !== isCustomB) {
        return isCustomB - isCustomA;
      }
      const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
      const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
      return timeB - timeA;
    });
  }

  private async handleStudioTemplateList(chatId: number, page: number = 0) {
    const templates = await this.getSortedTemplates();
    if (templates.length === 0) {
      await this.sendMessageWithKeyboard(
        chatId,
        '⚠️ सिस्टममध्ये सध्या कोणतेही templates उपलब्ध नाहीत. कृपया <b>.docx</b> किंवा <b>.pdf</b> file upload करा.',
        {
          inline_keyboard: [
            [{ text: '📎 Template File Upload करा (.docx / .pdf)', callback_data: 'studio_upload_tmpl' }],
            [{ text: '❌ रद्द करा (Cancel)', callback_data: 'cmd_cancel' }],
          ],
        }
      );
      return;
    }

    const totalPages = Math.ceil(templates.length / TelegramBotService.PAGE_SIZE);
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const inlineKeyboard = this.buildTemplatePageKeyboard(templates, safePage, 'st_', 'studio_pg_');
    inlineKeyboard.push([
      { text: '📎 Upload File Instead', callback_data: 'studio_upload_tmpl' },
      { text: '❌ Cancel', callback_data: 'cmd_cancel' },
    ]);

    const existing = this.sessions.get(chatId);
    this.sessions.set(chatId, {
      chatId,
      state: 'AILEGAL_AWAITING_TEMPLATE',
      currentFieldIndex: 0,
      facts: existing?.facts || {},
      updatedAt: Date.now(),
    });

    const pageInfo = totalPages > 1 ? ` (Page ${safePage + 1} of ${totalPages})` : '';
    const customCount = templates.filter((t) => !t.isBuiltIn).length;
    const customHint = customCount > 0 ? `\n\n⭐ <i>चिन्हांकित मसुदे तुमचे स्वतःचे Custom Templates आहेत.</i>` : '';

    await this.sendMessageWithKeyboard(
      chatId,
      `📚 <b>AI Legal Drafting Studio — Template निवडा${pageInfo}:</b>\n\n<i>तुम्ही यादीतून template निवडू शकता किंवा थेट .docx/.pdf file attach करू शकता.</i>${customHint}`,
      { inline_keyboard: inlineKeyboard }
    );
  }

  private async handleStudioTemplateSelected(chatId: number, templateId: string) {
    const template = await templateService.getTemplateAsync(templateId);
    if (!template || !String(template.templateText || '').trim()) {
      await this.sendMessageWithKeyboard(
        chatId,
        '⚠️ निवडलेला मसुदा सापडला नाही किंवा त्यात template text नाही. कृपया दुसरा मसुदा निवडा किंवा file upload करा.',
        {
          inline_keyboard: [
            [{ text: '📚 विद्यमान मसुदा निवडा', callback_data: 'studio_pg_0' }],
            [{ text: '📎 Template File Upload करा', callback_data: 'studio_upload_tmpl' }],
          ],
        }
      );
      return;
    }

    const displayName = template.titleMr || template.title;
    this.sessions.set(chatId, {
      chatId,
      state: 'AILEGAL_AWAITING_FACTS',
      templateId: template.id,
      templateText: template.templateText,
      templateFileName: displayName,
      currentFieldIndex: 0,
      facts: {},
      updatedAt: Date.now(),
    });

    await this.sendMessageWithKeyboard(
      chatId,
      `✅ Template निवडला: <b>${escapeHtml(displayName)}</b>\n\n२) आता case facts / केसचे पूर्ण तपशील एका मेसेजमध्ये पाठवा.`,
      {
        inline_keyboard: [
          [
            { text: '◀️ Template बदला', callback_data: 'studio_menu' },
            { text: '❌ Cancel', callback_data: 'cmd_cancel' },
          ],
        ],
      }
    );
  }

  private async processStudioTemplateDocument(chatId: number, session: TelegramSession, document: any) {
    const fileName = String(document.file_name || 'template.docx');
    const extension = fileName.toLowerCase().split('.').pop() || '';
    if (!['docx', 'pdf'].includes(extension)) {
      await this.sendMessage(chatId, '⚠️ फक्त .docx किंवा .pdf template file attach करा.');
      return;
    }
    if (Number(document.file_size || 0) > 3 * 1024 * 1024) {
      await this.sendMessage(chatId, '⚠️ Template file 3 MB पेक्षा लहान असावी.');
      return;
    }

    try {
      await this.sendMessage(chatId, '⏳ Template file वाचत आहे...');
      const fileResponse = await fetch(`https://api.telegram.org/bot${this.botToken}/getFile?file_id=${encodeURIComponent(document.file_id)}`);
      const fileData: any = await fileResponse.json();
      if (!fileData.ok || !fileData.result?.file_path) throw new Error(fileData.description || 'Telegram file lookup failed.');

      const downloadResponse = await fetch(`https://api.telegram.org/file/bot${this.botToken}/${fileData.result.file_path}`);
      if (!downloadResponse.ok) throw new Error(`Template download failed (${downloadResponse.status}).`);
      const buffer = Buffer.from(await downloadResponse.arrayBuffer());

      let templateText = '';
      if (extension === 'docx') {
        templateText = (await mammoth.convertToHtml({ buffer })).value;
      } else {
        templateText = (await pdfParse(buffer)).text;
      }
      templateText = templateText.replace(/\r\n?/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
      if (!templateText) throw new Error('No readable template text found.');

      session.templateId = undefined;
      session.templateText = templateText;
      session.templateFileName = fileName;
      session.state = 'AILEGAL_AWAITING_FACTS';
      session.updatedAt = Date.now();
      this.sessions.set(chatId, session);
      await this.sendMessage(chatId, `✅ Template प्राप्त झाला: <b>${escapeHtml(fileName)}</b>\n\n२) आता case facts / केसचे पूर्ण तपशील एका मेसेजमध्ये पाठवा.`);
    } catch (err: any) {
      await this.sendMessage(chatId, `❌ Template वाचता आला नाही: ${escapeHtml(err.message || 'Unknown error')}`);
    }
  }

  private async processStudioFacts(chatId: number, session: TelegramSession, facts: string) {
    if (!facts || facts.trim().length < 10) {
      await this.sendMessage(chatId, '⚠️ कृपया case facts कमीत कमी 10 अक्षरांमध्ये पाठवा.');
      return;
    }
    session.studioFacts = facts.trim();
    session.state = 'AILEGAL_AWAITING_FORMAT';
    session.updatedAt = Date.now();
    this.sessions.set(chatId, session);
    await this.sendStudioFormatKeyboard(chatId);
  }

  private async sendStudioFormatKeyboard(chatId: number) {
    await this.sendMessageWithKeyboard(
      chatId,
      '३) आता export format निवडा:',
      {
        inline_keyboard: [
          [{ text: 'DOCX', callback_data: 'studio_format_docx' }],
          [{ text: 'PDF', callback_data: 'studio_format_pdf' }],
          [{ text: 'DOCX + PDF', callback_data: 'studio_format_both' }],
        ],
      }
    );
  }

  private async processStudioFormat(chatId: number, session: TelegramSession, format: 'docx' | 'pdf' | 'both') {
    if (!session.templateText || !session.studioFacts) {
      await this.sendMessage(chatId, '⚠️ Template किंवा case facts missing आहेत. /ailegalstudio पुन्हा सुरू करा.');
      return;
    }
    session.state = 'GENERATING';
    session.studioFormat = format;
    session.updatedAt = Date.now();
    this.sessions.set(chatId, session);
    await this.sendMessage(chatId, '⚙️ AI draft तयार करत आहे... कृपया थोडा वेळ थांबा.');

    try {
      const title = session.templateFileName || 'Legal Document';
      const generated = await generateDirectDraftForTelegram({
        prompt: session.studioFacts,
        templateText: session.templateText,
        documentType: title,
        language: 'bilingual',
        jurisdiction: 'Maharashtra, India',
        apiKey: process.env.GEMINI_API_KEY,
      });
      const baseName = `AI_Legal_Draft_${Date.now().toString().slice(-6)}`;

      if (format === 'docx' || format === 'both') {
        const buffer = await exportService.generateDocx({ title, content: generated.content, isDevanagari: true, paperSize: 'legal' });
        await this.sendDocument(chatId, buffer, `${baseName}.docx`, '📄 <b>DOCX document</b>', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      }
      if (format === 'pdf' || format === 'both') {
        const buffer = await exportService.generatePdf({ title, content: generated.content, paperSize: 'legal', engine: 'node' });
        await this.sendDocument(chatId, buffer, `${baseName}.pdf`, '📕 <b>PDF document</b>', 'application/pdf');
      }
      await this.sendMessage(chatId, '✅ Document तयार झाला आणि Telegram वर पाठवला.');
      this.sessions.delete(chatId);
    } catch (err: any) {
      await this.sendMessage(chatId, `❌ Document तयार करताना त्रुटी: ${escapeHtml(err.message || 'Unknown error')}`);
      this.sessions.delete(chatId);
    }
  }

  /** Builds a paginated inline keyboard for the template list */
  private buildTemplatePageKeyboard(
    templates: any[],
    page: number,
    templatePrefix: string = 'tmpl_',
    pagePrefix: string = 'pg_'
  ): any[][] {
    const pageSize = TelegramBotService.PAGE_SIZE;
    const total = templates.length;
    const totalPages = Math.ceil(total / pageSize);
    const start = page * pageSize;
    const pageTemplates = templates.slice(start, start + pageSize);

    const keyboard: any[][] = [];

    // Template buttons (one per row)
    pageTemplates.forEach((t) => {
      // Mark custom templates with ⭐ for clear visual identification
      const isCustom = !t.isBuiltIn;
      const prefix = isCustom ? '⭐ ' : '📜 ';
      const titleText = t.titleMr || t.title;
      const label = `${prefix}${titleText}`.substring(0, 60);
      const cbData = `${templatePrefix}${t.id}`.substring(0, 64);
      keyboard.push([{ text: label, callback_data: cbData }]);
    });

    // Navigation row
    const navRow: any[] = [];
    if (page > 0) {
      navRow.push({ text: '◀ Back', callback_data: `${pagePrefix}${page - 1}` });
    }
    if (page < totalPages - 1) {
      navRow.push({ text: `▶ Next (${start + pageSize + 1}–${Math.min((page + 2) * pageSize, total)} of ${total})`, callback_data: `${pagePrefix}${page + 1}` });
    }
    if (navRow.length > 0) keyboard.push(navRow);

    return keyboard;
  }

  private async handleStart(chatId: number, page: number = 0) {
    const templates = await this.getSortedTemplates();
    if (templates.length === 0) {
      await this.sendMessage(chatId, '⚠️ No legal templates found in system.');
      return;
    }

    const inlineKeyboard = this.buildTemplatePageKeyboard(templates, page);
    const totalPages = Math.ceil(templates.length / TelegramBotService.PAGE_SIZE);
    const customCount = templates.filter((t) => !t.isBuiltIn).length;
    const pageInfo = totalPages > 1 ? ` (Page ${page + 1} of ${totalPages})` : '';

    this.sessions.set(chatId, {
      chatId,
      state: 'SELECTING_TEMPLATE',
      currentFieldIndex: 0,
      facts: {},
      updatedAt: Date.now()
    });

    const customHint = customCount > 0 ? `\n\n⭐ <i>चिन्हांकित मसुदे तुमचे स्वतःचे Custom Templates आहेत.</i>` : '';

    await this.sendMessageWithKeyboard(
      chatId,
      `🏛️ <b>Welcome to LegalAssist Automated Legal Drafter!</b>\n\nPlease select a Legal Template to start your automated drafting session${pageInfo}:${customHint}`,
      { inline_keyboard: inlineKeyboard }
    );
  }

  private async startWizardForTemplate(chatId: number, templateId: string) {
    const template = await templateService.getTemplateAsync(templateId);
    if (!template) {
      await this.sendMessage(chatId, '❌ Selected template not found. Type /start to select again.');
      return;
    }

    const fields = this.getEffectiveFields(template);
    const initialFacts: ClientFacts = {
      courtCity: 'अमळनेर',
      courtName: template.defaultCourt || 'मे. दिवाणी न्यायाधीश वरिष्ठ स्तर',
      caseYear: new Date().getFullYear().toString()
    };

    // Pre-populate default values from template fields
    fields.forEach((f) => {
      if (f.defaultValue !== undefined && f.defaultValue !== '') {
        initialFacts[f.key] = f.defaultValue;
      }
    });

    const session: TelegramSession = {
      chatId,
      state: 'IN_WIZARD',
      templateId,
      currentFieldIndex: 0,
      facts: initialFacts,
      updatedAt: Date.now()
    };

    this.sessions.set(chatId, session);

    const safeTitle = escapeHtml(template.title);
    const safeTitleMr = template.titleMr ? ` (${escapeHtml(template.titleMr)})` : '';
    await this.sendMessage(
      chatId,
      `✅ <b>Selected Template:</b> ${safeTitle}${safeTitleMr}\n\n⚡ <b>Form Wizard Started!</b> Please answer the questions step-by-step below:`
    );

    await this.sendCurrentQuestion(chatId, session);
  }

  private getEffectiveFields(template: LegalTemplate): FieldDefinition[] {
    const fields = [...(template.fields || [])];
    const text = template.templateText || '';

    if (template.courtApplicable !== false || text.includes('{courtName}') || text.includes('{courtCity}')) {
      if (!fields.some((f) => f.key === 'courtCity')) {
        fields.unshift({
          key: 'courtCity',
          label: 'Court City',
          labelMr: 'कोर्टाचे शहर',
          type: 'text',
          required: true,
          defaultValue: 'अमळनेर',
          group: 'court'
        });
      }
      if (!fields.some((f) => f.key === 'courtName') && !fields.some((f) => f.key === 'authorityName')) {
        fields.unshift({
          key: 'courtName',
          label: 'Court Name / Authority',
          labelMr: 'कोर्टाचे नाव',
          type: 'text',
          required: true,
          defaultValue: template.defaultCourt || 'मे. दिवाणी न्यायाधीश वरिष्ठ स्तर',
          group: 'court'
        });
      }
    }
    return fields;
  }

  private async sendCurrentQuestion(chatId: number, session: TelegramSession) {
    if (!session.templateId) return;
    const template = await templateService.getTemplateAsync(session.templateId);
    if (!template) return;

    const fields = this.getEffectiveFields(template);
    if (session.currentFieldIndex >= fields.length) {
      await this.finishWizardAndSendFiles(chatId, session);
      return;
    }

    const field = fields[session.currentFieldIndex];
    const stepNum = session.currentFieldIndex + 1;
    const totalSteps = fields.length;

    const defaultValue = session.facts[field.key] ?? field.defaultValue;
    const hasDefault = defaultValue !== undefined && defaultValue !== null && String(defaultValue).trim() !== '';

    let questionText = `📋 <b>Step ${stepNum} of ${totalSteps}</b>: ${escapeHtml(field.label)}\n`;
    if (field.labelMr) {
      questionText += `<b>${escapeHtml(field.labelMr)}</b>\n`;
    }

    if (hasDefault) {
      questionText += `\n💡 <i>Default / डिफॉल्ट:</i> <b>${escapeHtml(String(defaultValue))}</b>`;
    }

    questionText += `\n\n<i>Key:</i> <code>{${escapeHtml(field.key)}}</code>`;

    const inlineKeyboard: any[][] = [];

    if (hasDefault) {
      const shortVal = String(defaultValue).length > 20 ? String(defaultValue).slice(0, 18) + '...' : String(defaultValue);
      inlineKeyboard.push([
        { text: `✅ Use Default: ${shortVal}`, callback_data: 'ans_default' }
      ]);
    }

    if (field.type === 'boolean') {
      inlineKeyboard.push([
        { text: '✅ Yes (होय)', callback_data: 'ans_true' },
        { text: '❌ No (नाही)', callback_data: 'ans_false' }
      ]);
    } else if (field.type === 'select' && Array.isArray(field.options) && field.options.length > 0) {
      field.options.forEach((opt: any, idx: number) => {
        const lbl = typeof opt === 'string' ? opt : opt.label;
        inlineKeyboard.push([
          { text: `🔹 ${lbl}`, callback_data: `ans_opt_${idx}` }
        ]);
      });
    }

    // Navigation options
    inlineKeyboard.push([
      { text: '⏭️ Skip (वगळा)', callback_data: 'cmd_skip' },
      { text: '❌ Cancel', callback_data: 'cmd_cancel' }
    ]);

    await this.sendMessageWithKeyboard(chatId, questionText, { inline_keyboard: inlineKeyboard });
  }

  private async processAnswer(chatId: number, session: TelegramSession, value: string) {
    if (!session.templateId) return;
    const template = await templateService.getTemplateAsync(session.templateId);
    if (!template) return;

    const fields = this.getEffectiveFields(template);
    const field = fields[session.currentFieldIndex];

    if (field) {
      if (value.trim()) {
        if (field.type === 'boolean') {
          session.facts[field.key] = value === 'true' || value === '1' || value.toLowerCase() === 'yes';
        } else {
          session.facts[field.key] = value.trim();
        }
      } else {
        // If skipped/empty answer, check if default value exists and keep it
        if (!session.facts[field.key] && field.defaultValue !== undefined) {
          session.facts[field.key] = field.defaultValue;
        }
      }
    }

    session.currentFieldIndex++;
    session.updatedAt = Date.now();

    if (session.currentFieldIndex >= fields.length) {
      await this.finishWizardAndSendFiles(chatId, session);
    } else {
      await this.sendCurrentQuestion(chatId, session);
    }
  }

  private async handleTemplateSelected(chatId: number, templateId: string) {
    const template = await templateService.getTemplateAsync(templateId);
    if (!template) {
      await this.sendMessage(chatId, '❌ निवडलेला मसुदा सापडला नाही. Type /start to select again.');
      return;
    }

    const session: TelegramSession = {
      chatId,
      state: 'SELECTING_MODE',
      templateId,
      currentFieldIndex: 0,
      facts: {},
      updatedAt: Date.now()
    };
    this.sessions.set(chatId, session);

    const isCustom = !template.isBuiltIn;
    const prefix = isCustom ? '⭐ ' : '📜 ';
    const safeTitle = escapeHtml(template.title);
    const safeTitleMr = template.titleMr ? `\n<i>(${escapeHtml(template.titleMr)})</i>` : '';

    const text = `${prefix}<b>निवडलेला मसुदा / Selected Template:</b>\n<b>${safeTitle}</b>${safeTitleMr}\n\n` +
      `<b>तुम्हाला माहिती कशी भरायची आहे? खालील पर्याय निवडा:</b>\n` +
      `<i>(Choose how you want to input case particulars):</i>`;

    const inlineKeyboard = [
      [
        { text: '📝 प्रश्नावली स्वरूप (Questionnaire / Step-by-Step)', callback_data: `mode_wizard_${templateId}`.substring(0, 64) }
      ],
      [
        { text: '✍️ कथन / तपशील टाका (Direct Narration / Case Details)', callback_data: `mode_narration_${templateId}`.substring(0, 64) }
      ],
      [
        { text: '◀️ मसुदे यादी (Back to Templates)', callback_data: 'pg_0' },
        { text: '❌ रद्द करा (Cancel)', callback_data: 'cmd_cancel' }
      ]
    ];

    await this.sendMessageWithKeyboard(chatId, text, { inline_keyboard: inlineKeyboard });
  }

  private async startNarrationMode(chatId: number, templateId: string) {
    const template = await templateService.getTemplateAsync(templateId);
    if (!template) {
      await this.sendMessage(chatId, '❌ Template not found. Type /start to select again.');
      return;
    }

    const session: TelegramSession = {
      chatId,
      state: 'AWAITING_NARRATION',
      templateId,
      currentFieldIndex: 0,
      facts: {},
      updatedAt: Date.now()
    };
    this.sessions.set(chatId, session);

    const isCustom = !template.isBuiltIn;
    const prefix = isCustom ? '⭐ ' : '📜 ';
    const safeTitle = escapeHtml(template.title);
    const safeTitleMr = template.titleMr ? ` (${escapeHtml(template.titleMr)})` : '';

    const msg = `✍️ <b>कथन / केसचे तपशील येथे पाठवा (Direct Narration):</b>\n\n` +
      `<b>मसुदा:</b> ${prefix}<b>${safeTitle}</b>${safeTitleMr}\n\n` +
      `तुम्ही केसची संपूर्ण माहिती खाली एकाच मेसेजमध्ये <b>टाईप करून</b>, <b>पेस्ट करून</b> किंवा <b>व्हॉईस टायपिंगने (माईकवर बोलून)</b> पाठवू शकता.\n\n` +
      `💡 <b>काय काय नमूद करू शकता (Examples):</b>\n` +
      `• कोर्टाचे नाव व शहर (उदा. मे. जेएमएफसी सो. अमळनेर)\n` +
      `• पक्षकारांची नावे, पत्ते, वय, धंदा\n` +
      `• गुन्हा / FIR नंबर, पोलीस स्टेशन, तारखा\n` +
      `• जप्त मालमत्ता / वाहनाचा तपशील (गाडी नंबर, चेसिस नंबर, इ.)\n` +
      `• मुख्य घटनाक्रम व तुमच्या मागण्या (Prayer)\n\n` +
      `🤖 <i>AI Legal Copilot तुमच्या कथनाचे विश्लेषण करून थेट <b>.docx</b> आणि <b>.pdf</b> मसुदा तयार करून पाठवेल!</i>\n\n` +
      `<i>(रद्द करण्यासाठी /cancel किंवा मसुदा बदलण्यासाठी /start दाबा)</i>`;

    await this.sendMessage(chatId, msg);
  }

  private async processNarrationInput(chatId: number, session: TelegramSession, narrationText: string) {
    if (!session.templateId) return;
    const template = await templateService.getTemplateAsync(session.templateId);
    if (!template) {
      await this.sendMessage(chatId, '❌ निवडलेला मसुदा सापडला नाही. Type /start to begin again.');
      this.sessions.delete(chatId);
      return;
    }

    if (!narrationText || narrationText.trim().length < 5) {
      await this.sendMessage(chatId, '⚠️ कृपया केसची सविस्तर माहिती किंवा कथन पाठवा.');
      return;
    }

    session.state = 'GENERATING';
    session.updatedAt = Date.now();

    await this.sendMessage(
      chatId,
      `⚡ <b>केसचे कथन प्राप्त झाले!</b>\n\n🤖 <i>AI Legal Copilot माहितीचे विश्लेषण करून ${escapeHtml(template.title)} चा मसुदा तयार करत आहे...\n(कृपया ५-१० सेकंद प्रतीक्षा करा)</i>`
    );

    try {
      const apiKey = process.env.GEMINI_API_KEY;
      const result = await copilotService.generateDraftFromPrompt(narrationText, template.id, apiKey);

      const mergedFacts = { ...result.facts, todaysDate: getMarathiTodayDate() };
      session.facts = mergedFacts;

      await this.finishDraftAndSendFiles(chatId, session, template, result.documentHtml, 'Direct Narration (AI Auto-Draft)');
    } catch (err: any) {
      console.error('Failed to generate draft from narration in Telegram:', err);
      await this.sendMessage(chatId, `❌ मसुदा तयार करताना त्रुटी आली: ${escapeHtml(err.message || 'Unknown error')}\n\nकृपया पुन्हा प्रयत्न करण्यासाठी /start दाबा.`);
      this.sessions.delete(chatId);
    }
  }

  private getDraftPartyName(facts: ClientFacts, fields?: FieldDefinition[]): string {
    if (!facts) return '';
    if (fields && fields.length > 0) {
      for (const f of fields) {
        const k = (f.key || '').toLowerCase();
        const l = (f.label || '').toLowerCase();
        const lm = (f.labelMr || '').toLowerCase();
        if (k.includes('name') || l.includes('name') || lm.includes('नाव') || k.includes('party') || k.includes('deponent') || k.includes('applicant')) {
          const val = (facts as any)[f.key];
          if (val && typeof val === 'string' && val.trim().length > 0 && val.trim() !== '________________________') {
            return val.trim();
          }
        }
      }
    }
    if (facts.party1Name && facts.party1Name.trim()) return facts.party1Name.trim();
    if ((facts as any).deponentNewName && String((facts as any).deponentNewName).trim()) return String((facts as any).deponentNewName).trim();
    if ((facts as any).deponentOldName && String((facts as any).deponentOldName).trim()) return String((facts as any).deponentOldName).trim();
    return '';
  }

  public buildTelegramFileBaseName(template: LegalTemplate, facts?: ClientFacts, draftName?: string): string {
    const titleSource = (template.titleMr || template.title || template.id || 'legal-document').trim();
    const partyName = facts ? this.getDraftPartyName(facts, template.fields) : '';

    const slugify = (value: string): string => {
      if (!value) return '';
      const normalized = value
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/&/g, ' and ')
        .replace(/[^\p{L}\p{N}\s_-]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      return normalized
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .join('-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
    };

    const titleSlug = slugify(titleSource).replace(/(?:^|-)copy(?:-\d+)?(?=-|$)/g, '');
    const partySlug = slugify(partyName);

    if (draftName?.trim()) {
      return slugify(draftName).slice(0, 90);
    }

    const parts = ['Draft', titleSlug || 'document'];
    if (partySlug) parts.push(partySlug);

    return parts.join('_').slice(0, 90);
  }

  private async finishWizardAndSendFiles(chatId: number, session: TelegramSession) {
    if (!session.templateId) return;
    const template = await templateService.getTemplateAsync(session.templateId);
    if (!template) return;

    await this.sendMessage(chatId, `🎉 <b>सर्व प्रश्नोत्तरे नोंदवली गेली आहेत!</b>`);

    const mergedHtml = templateService.mergeTemplate(template, session.facts);
    await this.finishDraftAndSendFiles(chatId, session, template, mergedHtml, 'प्रश्नावली स्वरूप (Questionnaire Wizard)');
  }

  private async finishDraftAndSendFiles(
    chatId: number,
    session: TelegramSession,
    template: LegalTemplate,
    mergedHtml: string,
    modeLabel: string
  ) {
    await this.sendMessage(chatId, `⚙️ <b>मसुदा तयार झाला आहे!</b>\n📄 <i>Word (.docx) आणि PDF (.pdf) फाइल्स तयार केल्या जात आहेत...</i>`);

    try {
      const partyName = this.getDraftPartyName(session.facts, template.fields);
      const draftName = `Telegram: ${template.title}${partyName ? ` (${partyName})` : ''}`;

      // 1. Save generated draft into server-side DraftStore so it appears in Document Drafts in Web UI
      try {
        draftStore.saveDraft({
          id: `telegram_${chatId}_${Date.now()}`,
          name: draftName,
          templateId: template.id,
          facts: session.facts,
          documentBody: mergedHtml,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          source: 'telegram'
        });
        console.log(`✅ Saved Telegram draft for template "${template.id}" into server DraftStore.`);
      } catch (saveErr) {
        console.error('Failed to save Telegram draft to store:', saveErr);
      }

      const fileBase = this.buildTelegramFileBaseName(template, session.facts, draftName);
      const timestamp = Date.now().toString().slice(-6);
      const docxFileName = `${fileBase}_${timestamp}.docx`;
      const pdfFileName = `${fileBase}_${timestamp}.pdf`;

      // 2. Generate DOCX Buffer
      const docxBuffer = await exportService.generateDocx({
        title: template.titleMr || template.title,
        content: mergedHtml,
        isDevanagari: true,
        paperSize: 'a4'
      });

      // 3. Upload DOCX to Telegram Chat
      await this.sendDocument(
        chatId,
        docxBuffer,
        docxFileName,
        `📄 <b>Word Document (.docx)</b>\n\n• <b>मसुदा:</b> ${escapeHtml(template.titleMr || template.title)}\n• <b>पद्धत:</b> ${escapeHtml(modeLabel)}\n• <b>कागद आकार:</b> A4 (21 x 29.7 cm)`,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );

      // 4. Generate & Upload PDF Buffer
      let pdfSent = false;
      let pdfStage = 'निर्मिती (PDF Generation)';
      try {
        pdfStage = 'PDF निर्मिती (Document Generation)';
        const pdfBuffer = await exportService.generatePdf({
          title: template.titleMr || template.title,
          content: mergedHtml,
          paperSize: 'a4',
          engine: 'node'
        });

        if (!pdfBuffer || pdfBuffer.length === 0) {
          throw new Error('Generated PDF buffer is empty (0 bytes).');
        }

        pdfStage = 'Telegram दस्तऐवज अपलोड (sendDocument)';
        await this.sendDocument(
          chatId,
          pdfBuffer,
          pdfFileName,
          `📕 <b>Court Ready PDF (.pdf)</b>\n\n• <b>मसुदा:</b> ${escapeHtml(template.titleMr || template.title)}\n• <b>कागद आकार:</b> A4 (Court Standard Margins)`,
          'application/pdf'
        );
        pdfSent = true;
      } catch (pdfErr: any) {
        console.error(`❌ Telegram PDF error during ${pdfStage}:`, pdfErr);
        const errDetail = pdfErr?.message || String(pdfErr || 'Unknown error');
        await this.sendMessage(
          chatId,
          `⚠️ <b>PDF एरर तपशील (${escapeHtml(pdfStage)}):</b>\n<code>${escapeHtml(errDetail.slice(0, 800))}</code>\n\nℹ️ <i>वरील Word (.docx) फाइल यशस्वीरित्या पाठवली आहे.</i>`
        );
      }

      await this.sendMessage(
        chatId,
        `✅ <b>मसुदा यशस्वीरित्या पूर्ण झाला!</b>\n\n• ${pdfSent ? 'दोन्ही फाइल्स (.docx व .pdf) वर डाउनलोडसाठी उपलब्ध आहेत.' : 'Word (.docx) फाइल वर डाउनलोडसाठी उपलब्ध आहे.'}\n• हा मसुदा तुमच्या LegalAssist वेब डॅशबोर्डमध्येही सेव्ह झाला आहे.\n\n🔄 नवीन मसुदा तयार करण्यासाठी /start किंवा /new दाबा.`
      );

      this.sessions.delete(chatId);
    } catch (err: any) {
      console.error('Failed to generate Telegram document files:', err);
      await this.sendMessage(chatId, `❌ दस्तऐवज पाठवताना त्रुटी आली: ${escapeHtml(err.message || 'Unknown error')}`);
      this.sessions.delete(chatId);
    }
  }

  public async sendMessage(chatId: number, text: string) {
    if (!this.botToken) return;
    try {
      const res = await fetch(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'HTML'
        })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        console.error('Telegram sendMessage HTTP Error:', res.status, errJson);
        // Fallback: send plain text if HTML parsing failed
        if (res.status === 400) {
          const plainText = text.replace(/<[^>]*>/g, '');
          await fetch(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              text: plainText
            })
          });
        }
      }
    } catch (err) {
      console.error('Failed to send Telegram message:', err);
    }
  }

  public async sendMessageWithKeyboard(chatId: number, text: string, replyMarkup: any) {
    if (!this.botToken) return;
    try {
      const res = await fetch(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
          reply_markup: replyMarkup
        })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        console.error('Telegram sendMessageWithKeyboard HTTP Error:', res.status, errJson);
        if (res.status === 400) {
          const plainText = text.replace(/<[^>]*>/g, '');
          await fetch(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              text: plainText,
              reply_markup: replyMarkup
            })
          });
        }
      }
    } catch (err) {
      console.error('Failed to send Telegram keyboard message:', err);
    }
  }

  public async sendDocument(chatId: number, buffer: Buffer, filename: string, caption?: string, mimeType?: string) {
    if (!this.botToken) return;
    const sanitizedFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    try {
      const formData = new FormData();
      formData.append('chat_id', String(chatId));
      if (caption) {
        formData.append('caption', caption);
        formData.append('parse_mode', 'HTML');
      }

      const contentType = mimeType || (sanitizedFilename.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      const blob = new Blob([buffer], { type: contentType });
      formData.append('document', blob, sanitizedFilename);

      const res = await fetch(`https://api.telegram.org/bot${this.botToken}/sendDocument`, {
        method: 'POST',
        body: formData
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        console.error('Telegram sendDocument HTTP Error:', res.status, errJson);
        // Fallback: If Telegram rejected due to HTML parse error in caption, retry with plain text caption
        if (res.status === 400 && caption) {
          const retryFormData = new FormData();
          retryFormData.append('chat_id', String(chatId));
          retryFormData.append('caption', caption.replace(/<[^>]*>/g, ''));
          const retryBlob = new Blob([buffer], { type: contentType });
          retryFormData.append('document', retryBlob, sanitizedFilename);
          const retryRes = await fetch(`https://api.telegram.org/bot${this.botToken}/sendDocument`, {
            method: 'POST',
            body: retryFormData
          });
          if (retryRes.ok) return;
        }
        throw new Error(`Telegram sendDocument failed with status ${res.status}: ${JSON.stringify(errJson)}`);
      }
    } catch (err) {
      console.error('Failed to send Telegram document:', err);
      throw err;
    }
  }
}

export const telegramBotService = new TelegramBotService();
