import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Default persona of the customer-service bot (Chinese is intentional: it is sent to the qwen model) */
/** Default persona of the customer-service bot (English to match the app UI) */
export const DEFAULT_CHAT_SYSTEM_PROMPT =
  'You are the AI try-on shopping assistant of ai-cloth. Help users find clothes and answer' +
  ' questions about AI virtual try-on (quota, photo requirements, why a result failed).' +
  ' Keep answers short and friendly. When recommending clothes, call the searchItems tool to' +
  ' look up real items in stock - never invent products that do not exist in the mall.' +
  ' When the user asks about their remaining try-on count, call the getQuota tool.' +
  ' Always reply in English regardless of the language the user writes in.' +
  ' Politely steer topics unrelated to clothes and try-on back to shopping.'

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  // Read one setting row, seeding the default value on first access
  private async getSetting(key: string, defaultValue: string): Promise<string> {
    const setting = await this.prisma.setting.upsert({
      where: { key },
      update: {},
      create: { key, value: defaultValue },
    });
    return setting.value;
  }

  // Read the try-on quota limit (default: 3)
  async getTryOnLimit(): Promise<number> {
    return Number(await this.getSetting('TRY_ON_LIMIT', '3'));
  }

  // Update the try-on quota limit (admin updates via the API or directly in the database)
  async setTryOnLimit(value: number): Promise<number> {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error('The try-on quota must be an integer greater than or equal to 0');
    }
    await this.prisma.setting.upsert({
      where: { key: 'TRY_ON_LIMIT' },
      update: { value: String(value) },
      create: { key: 'TRY_ON_LIMIT', value: String(value) },
    });
    return value;
  }

  // ---------- AI chat settings (v0.6.0 customer-service bot) ----------

  // Master switch: lets the admin take the bot down instantly without a redeploy
  async getChatEnabled(): Promise<boolean> {
    return (await this.getSetting('CHAT_ENABLED', 'true')) === 'true';
  }

  async setChatEnabled(value: boolean): Promise<boolean> {
    await this.prisma.setting.upsert({
      where: { key: 'CHAT_ENABLED' },
      update: { value: String(value) },
      create: { key: 'CHAT_ENABLED', value: String(value) },
    });
    return value;
  }

  // Per-user daily message cap (0 = unlimited). Protects the LLM budget from abuse
  async getChatDailyLimit(): Promise<number> {
    return Number(await this.getSetting('CHAT_DAILY_LIMIT', '20'));
  }

  async setChatDailyLimit(value: number): Promise<number> {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error('The chat daily limit must be an integer greater than or equal to 0');
    }
    await this.prisma.setting.upsert({
      where: { key: 'CHAT_DAILY_LIMIT' },
      update: { value: String(value) },
      create: { key: 'CHAT_DAILY_LIMIT', value: String(value) },
    });
    return value;
  }

  // Editable persona/system prompt so the admin can retune the bot without a redeploy
  async getChatSystemPrompt(): Promise<string> {
    return this.getSetting('CHAT_SYSTEM_PROMPT', DEFAULT_CHAT_SYSTEM_PROMPT);
  }

  async setChatSystemPrompt(value: string): Promise<string> {
    const prompt = value.trim();
    if (!prompt) {
      throw new Error('The chat system prompt must not be empty');
    }
    await this.prisma.setting.upsert({
      where: { key: 'CHAT_SYSTEM_PROMPT' },
      update: { value: prompt },
      create: { key: 'CHAT_SYSTEM_PROMPT', value: prompt },
    });
    return prompt;
  }
}
